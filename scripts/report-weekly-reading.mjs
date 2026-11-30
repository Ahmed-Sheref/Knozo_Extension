// Owner-only read-only aggregate report. No user IDs, emails or article text printed.
import 'dotenv/config';
import mongoose from 'mongoose';
import { weeklyReadingReport } from '../services/weeklyReadingReportService.js';
const [from, until] = process.argv.slice(2).map(value => new Date(value));
if (!from || !until || !Number.isFinite(+from) || !Number.isFinite(+until)) throw new Error('Usage: node scripts/report-weekly-reading.mjs FROM_ISO UNTIL_ISO');
try {
    await mongoose.connect(process.env.DATABASE, { dbName: process.env.DATABASE_NAME || undefined, autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 10000 });
    console.log(JSON.stringify(await weeklyReadingReport({ from, until }), null, 2));
} catch { console.error('Reading report unavailable. No data changed.'); process.exitCode = 1; }
finally { await mongoose.disconnect(); }
