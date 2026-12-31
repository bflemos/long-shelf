/** What the shortcuts run: starts Longshelf in the background if needed, then opens it. `--no-open` only starts it. */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config.ts';
import { t } from '../shared/i18n.ts';
import { findRunning } from './instance.ts';
import { Settings } from './settings.ts';

new Settings(config.dataDir); // sets the language of the message box
const LOG_LIMIT = 5 * 1024 * 1024;
const log = join(config.dataDir, 'longshelf.log');
const running = () => findRunning(config.dataDir).catch(() => undefined);

function start() {
  mkdirSync(config.dataDir, { recursive: true });
  if (existsSync(log) && statSync(log).size > LOG_LIMIT) renameSync(log, `${log}.old`);
  const from = existsSync(log) ? statSync(log).size : 0;
  const out = openSync(log, 'a');
  const child = spawn(process.execPath, [join(import.meta.dirname, 'main.ts')], { cwd: config.root, detached: true, windowsHide: true, stdio: ['ignore', out, out] });
  let ended = false;
  child.on('exit', () => { ended = true; });
  child.on('error', () => { ended = true; });
  child.unref();
  return { ended: () => ended, output: () => readFileSync(log).subarray(from).toString('utf8').trim() };
}

function open(url: string) {
  const [command, args] = process.platform === 'win32' ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]] as const
    : process.platform === 'darwin' ? ['open', [url]] as const : ['xdg-open', [url]] as const;
  spawn(command, args, { detached: true, stdio: 'ignore' }).on('error', () => console.log(`Open ${url}`)).unref();
}

/** A shortcut has no console, so on Windows the reason goes in a message box as well. */
async function report(message: string) {
  console.error(message);
  if (process.platform !== 'win32' || process.stderr.isTTY || process.argv.includes('--quiet')) return;
  const script = "Add-Type -AssemblyName System.Windows.Forms; [void][Windows.Forms.MessageBox]::Show($env:LONGSHELF_MESSAGE, 'Longshelf')";
  const box = spawn('powershell.exe', ['-NoProfile', '-Command', script], { windowsHide: true, stdio: 'ignore', env: { ...process.env, LONGSHELF_MESSAGE: message } });
  await new Promise((done) => { box.on('exit', done); box.on('error', done); });
}

let info = await running();
const started = info ? undefined : start();
const deadline = Date.now() + 90_000;
while (!info?.ready && Date.now() < deadline) {
  // Checked before asking: when two shortcuts race, the loser's process ends but the app is there.
  const ended = started?.ended();
  info = await running();
  if (ended && !info) break;
  if (!info?.ready) await new Promise((r) => setTimeout(r, 200));
}
if (!info?.ready) {
  await report(`${t('Longshelf could not start.')}\n\n${started?.output().split('\n').slice(-8).join('\n') ?? ''}\n\nLog: ${log}`);
  process.exit(1);
}
const url = `http://localhost:${info.port}`;
console.log(`Longshelf ${info.version} is running at ${url}`);
if (!process.argv.includes('--no-open')) open(url);
