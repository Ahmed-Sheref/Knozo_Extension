import "dotenv/config";
import mongoose from "mongoose";
import Content from "../Models/Content.js";
import { backfillEmbeddings } from "../services/embeddingBackfillService.js";

const args = process.argv.slice(2);
if (args.some(arg => arg !== "--apply" && !/^--after=[a-f0-9]{24}$/i.test(arg))) { console.error("Run without arguments for a dry run, or --apply to prepare existing article text."); process.exit(1); }
const apply = args.includes("--apply");
const afterId = args.find(arg => arg.startsWith("--after="))?.slice(8);
try {
    await mongoose.connect(process.env.DATABASE, { dbName: process.env.DATABASE_NAME || undefined, autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 10000 });
    console.log(apply ? "Preparing embedding source text; no articles or timestamps will be deleted." : "Dry run: no database writes.");
    const totals = await backfillEmbeddings(Content, { apply, afterId: afterId ? new mongoose.Types.ObjectId(afterId) : undefined, progress: value => console.log(JSON.stringify(value)) });
    console.log(`${apply ? "Complete" : "Would update"}: ${totals.changed}. Concurrent edits skipped: ${totals.concurrent}; rerun safely to reconcile.`);
} catch { console.error("Backfill stopped. Check database connectivity/permissions, then rerun safely. No article contents were logged."); process.exitCode = 1; }
finally { await mongoose.disconnect(); }
