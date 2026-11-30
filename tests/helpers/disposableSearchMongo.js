// Dedicated local mongod only: no .env, inherited database URI or production data.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, lstat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
import { createServer } from "node:net";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";

export function searchMongoBinary()
{
    return ["C:/Program Files/MongoDB/Server/8.3/bin/mongod.exe", "C:/Program Files/MongoDB/Server/8.2/bin/mongod.exe", "/usr/bin/mongod", "/usr/local/bin/mongod"]
        .find(path => existsSync(path));
}

export async function startDisposableSearchMongo({ replicaSet = false } = {})
{
    const binary = searchMongoBinary();
    if (!binary) throw new Error("No dedicated local mongod binary is available");
    const temporaryRoot = resolve(tmpdir());
    const directory = await mkdtemp(join(temporaryRoot, "knowvia-search-test-"));
    const reservation = createServer();
    await new Promise((resolve, reject) => { reservation.once("error", reject); reservation.listen(0, "127.0.0.1", resolve); });
    const port = reservation.address().port;
    await new Promise(resolve => reservation.close(resolve));
    const child = spawn(binary, ["--bind_ip", "127.0.0.1", "--port", String(port), "--dbpath", directory,
        "--logpath", join(directory, "mongod.log"), "--setParameter", "diagnosticDataCollectionEnabled=false", "--quiet",
        ...(replicaSet ? ["--replSet", "knozo_audit"] : [])],
    { windowsHide: true, stdio: "ignore" });
    let spawnError;
    child.on("error", error => { spawnError = error; });
    let connection;
    const close = async () => {
        await connection?.close();
        if (child.exitCode === null && !spawnError) {
            await new Promise(resolve => { child.once("exit", resolve); child.kill(); });
        }
        // Delete only this helper's stopped, generated database. Opt in to keeping
        // it when diagnosing a failure; repeated suites must not fill the drive.
        if (process.env.KNOZO_KEEP_TEST_DB !== 'true') {
            const target = resolve(directory);
            if (dirname(target) !== temporaryRoot || !/^knowvia-search-test-[A-Za-z0-9_-]+$/.test(basename(target)) || (await lstat(target)).isSymbolicLink()) throw new Error('Unsafe generated test directory');
            await rm(target, { recursive: true, force: false, maxRetries: 3, retryDelay: 100 });
        }
    };
    try
    {
        for (let attempt = 0; attempt < 20; attempt++) {
            if (spawnError || child.exitCode !== null) throw new Error("Dedicated local mongod did not start");
            const candidate = mongoose.createConnection(`mongodb://127.0.0.1:${port}/knowvia_search_test_${randomUUID().replaceAll("-", "")}`,
                { serverSelectionTimeoutMS: 1000, autoIndex: false, directConnection: true });
            try { connection = await candidate.asPromise(); break; }
            catch { await candidate.close().catch(() => {}); }
        }
        if (!connection) throw new Error("Dedicated local mongod was not ready");
        if (replicaSet) {
            await connection.db.admin().command({ replSetInitiate: { _id: "knozo_audit", members: [{ _id: 0, host: `127.0.0.1:${port}` }] } });
            let ready = false;
            for (let attempt = 0; attempt < 100; attempt++) {
                if ((await connection.db.admin().command({ hello: 1 })).isWritablePrimary) { ready = true; break; }
                await new Promise(resolve => setTimeout(resolve, 100));
            }
            if (!ready) throw new Error("Dedicated local replica set was not ready");
        }
        return { connection, close, port };
    }
    catch (error) { await close(); throw error; }
}
