// Reports paths/names only. Never prints secret values or matching source lines.
import { readFile, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import dotenv from 'dotenv';
let secrets = [];
try {
    const env = dotenv.parse(await readFile('.env'));
    secrets = Object.entries(env).filter(([name, value]) => /SECRET|API_KEY|ACCESS_TOKEN|DATABASE|PROVIDER_TOKEN_KEYS/.test(name) && value.length >= 16);
} catch { /* Heuristic scan remains available without local credentials. */ }
const findings = [];
async function scan(file) {
    let bytes;
    try { bytes = await readFile(file); } catch { return; }
    if (bytes.includes(0)) return;
    const text = bytes.toString('utf8');
    for (const [name, value] of secrets) if (text.includes(value)) findings.push({ file, credentialName: name });
    if (/(?:gsk_|polar_oat_|SG\.)[A-Za-z0-9._-]{25,}/.test(text)) findings.push({ file, credentialName: 'provider-token-pattern' });
}
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8', windowsHide: true }).split('\0').filter(Boolean);
for (const file of files) await scan(file);
const artifact = process.argv[2];
if (artifact) {
    async function walk(dir) { for (const file of await readdir(dir, { withFileTypes: true })) {
        const path = join(dir, file.name); if (file.isDirectory()) await walk(path); else await scan(path);
    } }
    await walk(artifact);
}
const trackedEnv = files.filter(file => /(?:^|\/)(?:\.env(?:\..*)?|config\.env)$/.test(file) && file !== '.env.example');
console.log(JSON.stringify({ checkedFiles: files.length, trackedEnvironmentFiles: trackedEnv, findings }));
if (findings.length || trackedEnv.length) process.exitCode = 1;
// Historical keys no longer present in .env cannot be conclusively ruled out.
