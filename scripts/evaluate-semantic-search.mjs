// Explicitly opt-in: creates ONLY synthetic records in an owner-configured
// staging database and a fresh collection. Never reads production content.
import 'dotenv/config';
import mongoose from 'mongoose';
import { readFile } from 'node:fs/promises';
import { vectorIndexDefinition, VECTOR_INDEX, VECTOR_MIN_SCORE } from '../config/vectorSearch.js';
import { embeddingText } from '../utils/embeddingText.js';
const fixture = JSON.parse(await readFile(new URL('../tests/fixtures/semantic-evaluation.json', import.meta.url), 'utf8'));
if (!process.argv.includes('--apply')) {
    console.log(JSON.stringify({ action: 'dry-run', articleCount: fixture.articles.length, queries: fixture.queries, requires: 'DATABASE_NAME ending _staging and --apply. Small Atlas embedding/index costs may apply. No feature flag is changed.' }, null, 2));
} else {
    if (!/^[A-Za-z0-9_-]+_staging$/.test(process.env.DATABASE_NAME || '')) throw new Error('Configure an isolated DATABASE_NAME ending _staging');
    let connection;
    try {
        connection = await mongoose.createConnection(process.env.DATABASE, { dbName: process.env.DATABASE_NAME, autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 10000 }).asPromise();
        if (connection.name !== process.env.DATABASE_NAME) throw new Error('Isolation check failed');
        const name = `semantic_eval_${Date.now()}`;
        const collection = await connection.db.createCollection(name);
        await collection.insertMany(fixture.articles.map(article => ({ ...article, userId: article.owner || 'evaluation-owner', semanticText: embeddingText(article) })));
        await collection.createSearchIndex({ name: VECTOR_INDEX, type: 'vectorSearch', definition: vectorIndexDefinition() });
        console.log(JSON.stringify({ database: connection.name, collection: name, syntheticOnly: true }));
        const deadline = Date.now() + 10 * 60 * 1000;
        let ready = false;
        while (Date.now() < deadline) {
            const indexes = await collection.listSearchIndexes(VECTOR_INDEX).toArray();
            if (indexes.some(i => i.status === 'READY' && i.queryable)) {
                const probe = await collection.aggregate([{ $vectorSearch: { index: VECTOR_INDEX, path: 'semanticText', query: { text: 'sleep memory' }, filter: { userId: 'evaluation-owner' }, numCandidates: 100, limit: 5 } }]).toArray();
                if (probe.some(item => item.key === 'memory')) { ready = true; break; }
            }
            console.log('Waiting for synthetic Atlas index and embedding availability…');
            await new Promise(resolve => setTimeout(resolve, 15000));
        }
        if (!ready) throw new Error('Synthetic Atlas index not ready; retain collection for diagnosis');
        let recall = 0, mrr = 0, positives = 0, leaks = 0;
        for (const query of fixture.queries) {
            const results = await collection.aggregate([
                { $vectorSearch: { index: VECTOR_INDEX, path: 'semanticText', query: { text: query.q }, filter: { userId: 'evaluation-owner' }, numCandidates: 100, limit: 5 } },
                { $set: { score: { $meta: 'vectorSearchScore' } } }, { $match: { score: { $gte: VECTOR_MIN_SCORE } } }
            ]).toArray();
            leaks += results.filter(item => item.userId !== 'evaluation-owner').length;
            const rank = results.findIndex(item => query.expected.includes(item.key));
            if (query.expected.length) { positives++; if (rank >= 0) { recall++; mrr += 1 / (rank + 1); } }
            console.log(JSON.stringify({ category: query.category, expected: query.expected, results: results.map(({ key, score }) => ({ key, score })), rank: rank + 1 }));
        }
        console.log(JSON.stringify({ recallAt5: recall / positives, mrrAt5: mrr / positives, crossTenantLeaks: leaks, minimumScore: VECTOR_MIN_SCORE, flagChanged: false }));
        if (leaks) process.exitCode = 1;
        // No drops. Preserve the synthetic fixture and index for owner review.
    } catch {
        console.error('Isolated Atlas evaluation incomplete. No production articles changed; no feature flag enabled.'); process.exitCode = 1;
    } finally { await connection?.close(); }
}
