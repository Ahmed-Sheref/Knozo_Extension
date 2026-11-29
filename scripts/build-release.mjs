// Produce an allowlisted directory; no deployment, network access or .env loading.
import { cp, mkdir, mkdtemp, readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { buildExtension } from './build-extension.mjs';
const mode = process.argv[2] || 'prelaunch';
if (!['prelaunch', 'production'].includes(mode)) throw new Error('Choose prelaunch or production');
await mkdir('.tmp/artifacts', { recursive: true });
const target = await mkdtemp(`.tmp/artifacts/release-${mode}-`);
const directories = ['ai', 'auth', 'config', 'Controllers', 'integrations', 'jobs', 'mail', 'middleware', 'Models', 'Routes', 'services', 'swagger', 'utils', 'validators', 'web', 'deploy'];
const files = ['index.js', 'Server.js', 'api-docs.js', 'package.json', 'package-lock.json'];
for (const dir of directories) await cp(dir, join(target, dir), { recursive: true, filter: path => !path.endsWith('.bak') });
for (const file of files) await cp(file, join(target, file));
await mkdir(join(target, 'scripts'), { recursive: true });
await cp('scripts/report-weekly-reading.mjs', join(target, 'scripts/report-weekly-reading.mjs'));
await cp('scripts/backup-database.mjs', join(target, 'scripts/backup-database.mjs'));
await cp('scripts/check-production-health.mjs', join(target, 'scripts/check-production-health.mjs'));
await cp('scripts/record-ops-failure.mjs', join(target, 'scripts/record-ops-failure.mjs'));
await buildExtension(mode, join(target, 'extension'));
const manifest = [];
async function walk(dir, prefix = '') {
    for (const file of await readdir(dir, { withFileTypes: true })) {
        const relative = prefix + file.name;
        if (file.isDirectory()) await walk(join(dir, file.name), relative + '/');
        else {
            const data = await readFile(join(dir, file.name));
            manifest.push({ file: relative, sha256: createHash('sha256').update(data).digest('hex'), bytes: data.length });
        }
    }
}
await walk(target);
if (manifest.some(item => /(?:^|\/)(?:\.env|node_modules|\.git|\.tmp|repomix-output)|\.bak$/.test(item.file))) throw new Error('Unexpected deployment file');
await writeFile(join(target, 'artifact-manifest.json'), JSON.stringify({ mode, files: manifest }, null, 2));
console.log(target);
