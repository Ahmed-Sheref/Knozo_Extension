import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, join, relative, isAbsolute } from 'node:path';
export async function buildExtension(mode, output, env = process.env) {
    if (!['development', 'prelaunch', 'production'].includes(mode)) throw new Error('Choose development, prelaunch or production');
    const deployed = mode !== 'development';
    const api = env.API_ORIGIN || (deployed ? 'https://knozo.tech' : 'http://localhost:3000');
    const dashboard = env.WEB_ORIGIN || (deployed ? 'https://knozo.tech' : 'http://localhost:3000');
    for (const value of [api, dashboard]) {
        const url = new URL(value);
        if (url.origin !== value || url.username || url.password || (deployed ?
            url.protocol !== 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) :
            !['http:', 'https:'].includes(url.protocol))) throw new Error('Invalid public build origin');
    }
    const source = fileURLToPath(new URL('../extension/', import.meta.url));
    const target = resolve(output || `.tmp/artifacts/extension-${mode}`);
    const rel = relative(resolve('.tmp/artifacts'), target);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error('Output must be inside .tmp/artifacts');
    await mkdir('.tmp/artifacts', { recursive: true });
    await mkdir(target, { recursive: false }); // Refuse to overwrite an existing artifact.
    await cp(source, target, { recursive: true, filter: path => !path.endsWith('.bak') });
    await writeFile(join(target, 'api-config.js'), `/* Generated public configuration; no credentials. */\nglobalThis.KNOZO_API_BASE = ${JSON.stringify(api + '/api/v1')};\nglobalThis.KNOZO_DASHBOARD_ORIGIN = ${JSON.stringify(dashboard)};\n`);
    const manifest = JSON.parse(await readFile(join(target, 'manifest.json'), 'utf8'));
    manifest.host_permissions = [...new Set(manifest.host_permissions.filter(value =>
        !value.includes('ondigitalocean.app') && !value.includes('localhost:3000')).concat(`${api}/*`))];
    await writeFile(join(target, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    const html = await readFile(join(target, 'popup.html'), 'utf8');
    await writeFile(join(target, 'popup.html'), html.replaceAll('http://localhost:3000/web/', dashboard + '/web/').replaceAll('https://knozo.tech/web/', dashboard + '/web/'));
    return target;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    console.log(await buildExtension(process.argv[2] || 'development', process.argv[3]));
}
