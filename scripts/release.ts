/**
 * Signs and publishes a release. The key never goes to GitHub, so nobody with only the GitHub account can ship an update.
 *   node scripts/release.ts keygen      once: makes the key and the public half that ships with the app
 *   node scripts/release.ts v0.2.0      checks, signs and publishes the draft that GitHub Actions built
 */
import { execFileSync } from 'node:child_process';
import { createHash, createPrivateKey, generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { publicKeyOf, readRelease, signRelease } from '../src/server/release.ts';

const root = resolve(import.meta.dirname, '..');
const keyFile = process.env.LONGSHELF_SIGNING_KEY ?? join(homedir(), '.longshelf', 'release-key.pem');
const publicFile = join(root, 'src', 'server', 'release-key.pem');
const FILE = 'longshelf-windows-x64.zip';

/** Reads a line without showing it. */
function secret(question: string): Promise<string> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) throw new Error('Run this in a terminal: it asks for the passphrase.');
  stdout.write(question);
  stdin.setRawMode(true);
  stdin.setEncoding('utf8');
  stdin.resume();
  return new Promise((done) => {
    let text = '';
    const read = (chunk: string) => {
      for (const c of chunk) {
        if (c === '\u0003') { stdout.write('\n'); process.exit(130); }
        if (c === '\r' || c === '\n') { stdin.off('data', read); stdin.setRawMode(false); stdin.pause(); stdout.write('\n'); done(text); return; }
        text = c === '\u007f' || c === '\b' ? text.slice(0, -1) : text + c;
      }
    };
    stdin.on('data', read);
  });
}

async function keygen() {
  for (const f of [keyFile, publicFile]) if (existsSync(f)) throw new Error(`${f} already exists. Installed copies trust only the key they came with, so a new key would cut them off from updates.`);
  const passphrase = await secret('Choose a passphrase for the signing key: ');
  if (passphrase.length < 12) throw new Error('Use at least 12 characters.');
  if (await secret('Repeat it: ') !== passphrase) throw new Error('The passphrases differ.');
  const { privateKey } = generateKeyPairSync('ed25519');
  mkdirSync(dirname(keyFile), { recursive: true });
  writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase }), { mode: 0o600, flag: 'wx' });
  writeFileSync(publicFile, publicKeyOf(privateKey), { flag: 'wx' });
  console.log(`\nSigning key: ${keyFile}\nKeep a copy and the passphrase somewhere safe, such as a password manager. Without them you cannot ship updates.\n\nPublic key: ${publicFile}\nCommit this one.`);
}

async function publish(tag: string) {
  const gh = (...args: string[]) => execFileSync('gh', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  const release = JSON.parse(gh('release', 'view', tag, '--json', 'isDraft,body')) as { isDraft: boolean; body: string };
  if (!release.isDraft) throw new Error(`${tag} is already published.`);
  const dir = mkdtempSync(join(tmpdir(), 'longshelf-release-'));
  try {
    console.log('Downloading the draft...');
    gh('release', 'download', tag, '--pattern', `${FILE}*`, '--dir', dir);
    const bytes = readFileSync(join(dir, FILE));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (readFileSync(join(dir, `${FILE}.sha256`), 'utf8').split(/\s/)[0] !== sha256) throw new Error('The package does not match its checksum.');
    const tar = process.platform === 'win32' ? join(process.env.SystemRoot!, 'System32', 'tar.exe') : 'tar';
    const inside = (f: string) => execFileSync(tar, ['-x', '-O', '-f', join(dir, FILE), `./${f}`], { encoding: 'utf8' });
    const { version } = JSON.parse(inside('package.json')) as { version: string };
    if (`v${version}` !== tag) throw new Error(`The package holds version ${version}, not ${tag}.`);
    const publicKey = readFileSync(publicFile, 'utf8');
    // Otherwise everyone who takes this update could never take another.
    if (inside('src/server/release-key.pem').replaceAll('\r', '') !== publicKey.replaceAll('\r', '')) throw new Error('The package holds another public key.');

    // The app shows notes as plain text.
    const notes = release.body.replaceAll('\r', '').replace(/^#+ +/gm, '').replaceAll('**', '').trim();
    console.log(`\nLongshelf ${version}, ${(bytes.length / 1e6).toFixed(1)} MB\nSHA-256 ${sha256}\n\n${notes}\n`);
    const key = createPrivateKey({ key: readFileSync(keyFile), passphrase: await secret('Passphrase, to sign and publish: ') });
    const { manifest, signature } = signRelease({ version, file: FILE, size: bytes.length, sha256, notes }, key);
    readRelease(manifest, signature, publicKey);
    writeFileSync(join(dir, 'release.json'), manifest);
    writeFileSync(join(dir, 'release.json.sig'), signature);
    gh('release', 'upload', tag, join(dir, 'release.json'), join(dir, 'release.json.sig'), '--clobber');
    gh('release', 'edit', tag, '--draft=false', '--latest');
    console.log(`Published ${tag}. Installed copies will offer it within a day.`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const arg = process.argv[2];
try {
  if (arg === 'keygen') await keygen();
  else if (arg && /^v\d+\.\d+\.\d+$/.test(arg)) await publish(arg);
  else throw new Error('Usage: node scripts/release.ts keygen | v1.2.3');
} catch (e) { console.error((e as Error).message); process.exitCode = 1; }
