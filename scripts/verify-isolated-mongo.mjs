// Starts an empty loopback-only replica set. Never loads .env or DATABASE.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { startDisposableSearchMongo } from "../tests/helpers/disposableSearchMongo.js";

const mongo = await startDisposableSearchMongo({ replicaSet: true });
try
{
    const root = `mongodb://127.0.0.1:${mongo.port}`;
    const env = {
        ...process.env,
        IMAGE_TEST_MONGODB_URI: `${root}/knowvia_image_test_${randomUUID().replaceAll("-", "")}?replicaSet=knozo_audit`,
        NOTION_LINK_TEST_MONGODB_URI: `${root}/notion_test?replicaSet=knozo_audit`,
        TICKTICK_LINK_TEST_MONGODB_URI: `${root}/ticktick_test?replicaSet=knozo_audit`
    };
    const files = ["imageMongo", "notionContent", "notionLinking", "ticktickCredentialIndex"]
        .map(name => `tests/${name}.integration.test.js`);
    const child = spawn(process.execPath, ["--test", ...files], {
        cwd: fileURLToPath(new URL("../", import.meta.url)), env, stdio: "inherit", windowsHide: true
    });
    const code = await new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("exit", (code, signal) => resolve(signal ? 1 : code));
    });
    process.exitCode = code ?? 1;
}
finally
{
    await mongo.close();
}
