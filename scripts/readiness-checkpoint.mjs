// Local recovery only. Never included in a release artifact; never loads .env.
import { mkdtemp, mkdir, copyFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
const phase = process.argv[2] || 'manual';
if (!/^[a-z0-9-]+$/.test(phase)) throw new Error('Invalid phase');
const target = await mkdtemp(join(tmpdir(), `knozo-${phase}-`));
const git = args => execFileSync('git', args, { encoding: 'utf8', windowsHide: true });
await writeFile(join(target, 'status.txt'), git(['status', '--short', '--branch']));
await writeFile(join(target, 'HEAD.txt'), git(['rev-parse', 'HEAD']));
git(['diff', '--binary', `--output=${join(target, 'working.patch')}`]);
git(['diff', '--cached', '--binary', `--output=${join(target, 'staged.patch')}`]);
for (const file of git(['ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean)) {
    const dest = join(target, 'untracked', file);
    await mkdir(dirname(dest), { recursive: true });
    await copyFile(file, dest);
}
console.log(target);
