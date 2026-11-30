import "dotenv/config";
import mongoose from "mongoose";
import Content from "../Models/Content.js";
import { VECTOR_INDEX, vectorIndexDefinition } from "../config/vectorSearch.js";

const args = process.argv.slice(2);
if (args.some(arg => !["--print", "--apply"].includes(arg))) { console.error("Use --print to view JSON or --apply to create the index."); process.exit(1); }
const index = { name: VECTOR_INDEX, type: "vectorSearch", definition: vectorIndexDefinition() };
if (args.includes("--print") || !args.includes("--apply")) console.log(JSON.stringify(index, null, 2));
if (args.includes("--apply")) {
    try {
        await mongoose.connect(process.env.DATABASE, { dbName: process.env.DATABASE_NAME || undefined, autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 10000 });
        const existing = await Content.collection.listSearchIndexes(VECTOR_INDEX).toArray();
        if (existing.length) {
            const current = existing[0];
            const fields = current.latestDefinition?.fields || [];
            const matches = fields.length === index.definition.fields.length && index.definition.fields.every(expected => fields.some(actual => Object.entries(expected).every(([key, value]) => actual[key] === value)));
            if (current.type !== "vectorSearch" || !matches) throw new Error("Index configuration differs");
            console.log("Matching index already exists. No changes made.");
        } else {
            await Content.collection.createSearchIndex(index);
            console.log("Index creation requested. Wait for READY/queryable in Atlas before enabling meaning search.");
        }
    } catch { console.error("Index creation did not complete. Check Atlas Automated Embedding, index permissions and existing definition. No index was replaced."); process.exitCode = 1; }
    finally { await mongoose.disconnect(); }
}
