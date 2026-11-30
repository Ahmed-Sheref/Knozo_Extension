// Owner-run migration only. Never starts provider jobs or generates old summaries.
import "dotenv/config";
import mongoose from "mongoose";
import Content from "../Models/Content.js";
import UsageCounter from "../Models/UsageCounter.js";
import { normalizedSavedUrl } from "../utils/normalizedSavedUrl.js";
try {
    await mongoose.connect(process.env.DATABASE);
    await UsageCounter.createIndexes();
    let batch = [], total = 0;
    for await (const item of Content.find({ normalizedUrl: null, url: { $type: "string" } }).select("_id url").lean().cursor()) {
        const url = normalizedSavedUrl(item.url);
        if (!url) continue;
        batch.push({ updateOne: { filter: { _id: item._id, normalizedUrl: null }, update: { $set: { normalizedUrl: url } }, timestamps: false } });
        if (batch.length === 50) { await Content.bulkWrite(batch, { timestamps: false }); total += batch.length; batch = []; console.log("Normalized saved URLs:", total); }
    }
    if (batch.length) { await Content.bulkWrite(batch, { timestamps: false }); total += batch.length; }
    await Content.collection.createIndex({ userId: 1, normalizedUrl: 1, createdAt: -1 });
    console.log("Migration complete. Normalized URLs:", total);
} catch { console.error("Plan field migration failed. Check database connectivity and retry."); process.exitCode = 1; }
finally { await mongoose.disconnect(); }
