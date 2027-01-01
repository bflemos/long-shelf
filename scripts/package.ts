/** Builds release/longshelf-windows-x64.zip: the app, its libraries and Node itself. Run `npm run build` first. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Run this on 64-bit Windows: the package contains the Node program that runs this script.');
const root = resolve(import.meta.dirname, '..');
const release = join(root, 'release');
const app = join(release, 'app');
const zip = join(release, 'longshelf-windows-x64.zip');
if (!existsSync(join(root, 'dist', 'index.html'))) throw new Error('Run npm run build first.');

rmSync(release, { recursive: true, force: true });
mkdirSync(app, { recursive: true });
for (const f of ['package.json', 'package-lock.json', 'LICENSE.md', 'README.md', 'src', 'dist', 'drizzle']) cpSync(join(root, f), join(app, f), { recursive: true });
execFileSync('npm ci --omit=dev --ignore-scripts --no-audit --no-fund', { cwd: app, stdio: 'inherit', shell: true });

// Every library in the package, including those built into dist, with its license text.
const modules = join(app, 'node_modules');
const lock = JSON.parse(readFileSync(join(modules, '.package-lock.json'), 'utf8')) as { packages: Record<string, { version: string; license?: string }> };
const notices = Object.entries(lock.packages).flatMap(([path, { version, license }]) => {
  const dir = join(app, path);
  if (!existsSync(dir)) return [];
  const texts = readdirSync(dir).filter((f) => /^(licen[cs]e|notice|copying)/i.test(f)).map((f) => readFileSync(join(dir, f), 'utf8').trim());
  if (!texts.length) {
    // The author left the file out of the package: name them and where the terms are.
    const { author, repository } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    texts.push(`Copyright ${author?.name ?? author ?? 'the authors'}. No license file in the package. Source and terms: ${repository?.url ?? repository ?? `https://www.npmjs.com/package/${path.replace(/^.*node_modules\//, '')}`}`);
  }
  return [`${path.replace(/^.*node_modules\//, '')} ${version} (${license ?? 'see below'})\n\n${texts.join('\n\n')}`];
});
const nodeLicense = await fetch(`https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`);
if (!nodeLicense.ok) throw new Error(`Could not get the Node license: ${nodeLicense.status}`);
notices.unshift(`Node.js ${process.version}\n\n${(await nodeLicense.text()).trim()}`);
writeFileSync(join(app, 'THIRD-PARTY-LICENSES.txt'), notices.join(`\n\n${'='.repeat(80)}\n\n`));

// These are already built into dist.
for (const name of ['react', 'react-dom', 'scheduler', '@tanstack', '@fontsource-variable', '@types']) rmSync(join(modules, name), { recursive: true, force: true });
rmSync(join(app, 'src', 'web'), { recursive: true });
copyFileSync(process.execPath, join(app, 'node.exe'));
copyFileSync(join(root, 'public', 'icon.ico'), join(app, 'icon.ico'));
for (const f of ['uninstall.ps1', 'launch.js', 'fix-shortcuts.ps1']) copyFileSync(join(root, 'installer', f), join(app, f));

execFileSync(join(process.env.SystemRoot!, 'System32', 'tar.exe'), ['-a', '-c', '-f', zip, '-C', app, '.'], { stdio: 'inherit' });
const bytes = readFileSync(zip);
writeFileSync(`${zip}.sha256`, `${createHash('sha256').update(bytes).digest('hex')}  longshelf-windows-x64.zip\n`);
copyFileSync(join(root, 'installer', 'install.ps1'), join(release, 'install.ps1'));
console.log(`${zip}: ${(bytes.length / 1e6).toFixed(1)} MB`);
