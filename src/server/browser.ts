import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import type { Cookie, SignInPage } from '../connectors/types.ts';

/** A browser window that this app opened for one sign-in. */
export interface SignInWindow {
  /** The open tabs, or null once the user has closed the window. */
  pages(): Promise<SignInPage[] | null>;
  /** Closes the window and deletes its temporary profile. */
  close(): Promise<void>;
}

/** An ordinary window that nothing controls. What it left behind can be read once the user has closed it. */
export interface OrdinaryWindow {
  closed(): boolean;
  /** The cookies this address would receive. Only after the window has closed. */
  cookies(url: string): Promise<Cookie[]>;
  /** Closes the window if it is still open, and deletes its temporary profile. */
  close(): Promise<void>;
}

const PROFILE = 'sign-in-';

/** Browsers built on Chromium, best known first. Firefox has no compatible way to be watched. */
const BROWSERS = [
  { win: ['Google/Chrome/Application/chrome.exe'], mac: 'Google Chrome', linux: ['google-chrome', 'google-chrome-stable'] },
  { win: ['Microsoft/Edge/Application/msedge.exe'], mac: 'Microsoft Edge', linux: ['microsoft-edge', 'microsoft-edge-stable'] },
  { win: ['BraveSoftware/Brave-Browser/Application/brave.exe'], mac: 'Brave Browser', linux: ['brave-browser', 'brave'] },
  { win: ['Vivaldi/Application/vivaldi.exe'], mac: 'Vivaldi', linux: ['vivaldi', 'vivaldi-stable'] },
  { win: ['Programs/Opera/opera.exe', 'Opera/opera.exe', 'Programs/Opera GX/opera.exe', 'Opera GX/opera.exe'], mac: 'Opera', linux: ['opera'] },
  { win: ['Chromium/Application/chrome.exe'], mac: 'Chromium', linux: ['chromium', 'chromium-browser'] },
];

export function findBrowser(platform: string = process.platform, env: NodeJS.ProcessEnv = process.env, exists: (p: string) => boolean = existsSync): string | undefined {
  const at = (dirs: (string | undefined)[], paths: string[]) => paths.flatMap((p) => dirs.filter((d) => d).map((d) => join(d!, p)));
  return BROWSERS.flatMap(({ win, mac, linux }) => (
    platform === 'win32' ? at([env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA], win)
      : platform === 'darwin' ? [`/Applications/${mac}.app/Contents/MacOS/${mac}`]
        : at((env.PATH ?? '').split(delimiter), linux)
  )).find(exists);
}

/** Each browser has its own word for a private window. */
export const privateFlag = (exe: string) => (/edge[^/\\]*$/i.test(exe) ? '--inprivate' : /opera[^/\\]*$/i.test(exe) ? '--private' : '--incognito');

/** Removes profiles left behind by a crash. */
export async function removeOldProfiles(dataDir: string): Promise<void> {
  for (const name of readdirSync(dataDir)) if (name.startsWith(PROFILE)) await removeProfile(join(dataDir, name));
}
const removeProfile = (dir: string) => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => { /* removed at the next start */ });

// Edge signs a new profile in with the Windows account. Without sync, no passwords or history go in or out.
const profileFlags = (profile: string) => [`--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-sync'];
const startControlled = (exe: string, flags: string[]) => control(spawn(exe, ['--remote-debugging-pipe', ...flags], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] }));

/** Sends commands to a browser that was started with a debugging pipe. */
function control(child: ChildProcess) {
  let ended = false;
  const waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  const exited = new Promise<void>((resolve) => {
    const end = () => {
      ended = true;
      for (const w of waiting.values()) w.reject(new Error('The browser closed.'));
      waiting.clear();
      resolve();
    };
    child.once('exit', end);
    child.once('error', end);
  });
  const input = child.stdio[3] as NodeJS.WritableStream;
  const output = child.stdio[4] as NodeJS.ReadableStream;
  input.on('error', () => { /* the exit handler reports it */ });
  output.on('error', () => {});
  output.setEncoding('utf8');
  // Messages are JSON, each ended by a zero character.
  let buffer = '';
  output.on('data', (chunk: string) => {
    const parts = (buffer + chunk).split('\0');
    buffer = parts.pop()!;
    for (const part of parts) {
      const m = JSON.parse(part);
      const w = waiting.get(m.id);
      if (!w) continue;
      waiting.delete(m.id);
      if (m.error) w.reject(new Error(m.error.message)); else w.resolve(m.result);
    }
  });

  let lastId = 0;
  const send = (method: string, params: object = {}, sessionId?: string) => new Promise<any>((resolve, reject) => {
    if (ended) { reject(new Error('The browser closed.')); return; }
    const id = ++lastId;
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error(`The browser did not answer ${method}.`)); }, 20_000);
    waiting.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
    input.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  });

  const quit = async () => {
    if (ended) return;
    await Promise.race([send('Browser.close').catch(() => {}), exited]);
    const timer = setTimeout(() => child.kill(), 5_000);
    await exited;
    clearTimeout(timer);
  };
  return { send, quit, ended: () => ended, kill: () => child.kill() };
}

/**
 * Opens a private window with an empty profile, so nothing of the user's own browser is read or changed.
 * It is watched through a pipe that only this process holds; a debugging port would be open to every program.
 * The browser tells sites that it is controlled by an app. That is deliberate: a site may refuse it.
 */
export async function openWindow(exe: string, dataDir: string, url: string): Promise<SignInWindow> {
  const profile = mkdtempSync(join(dataDir, PROFILE));
  const browser = startControlled(exe, [...profileFlags(profile), privateFlag(exe), '--disable-extensions', '--new-window', url]);
  const { send } = browser;
  const close = async () => { await browser.quit(); await removeProfile(profile); };

  const sessions = new Map<string, Promise<string>>();
  const session = (targetId: string) => {
    let s = sessions.get(targetId);
    if (!s) sessions.set(targetId, s = send('Target.attachToTarget', { targetId, flatten: true }).then((r) => r.sessionId));
    return s;
  };
  /** Reads from the page only while it still shows the address that was checked. */
  const read = async (targetId: string, url: string, expression: string): Promise<string> => {
    const r = await send('Runtime.evaluate', { expression: `location.href === ${JSON.stringify(url)} ? ${expression} : ''`, returnByValue: true }, await session(targetId));
    return typeof r.result?.value === 'string' ? r.result.value : '';
  };

  let opened = false;
  const pages = async () => {
    if (browser.ended()) return null;
    let targets: { type: string; targetId: string; url: string }[];
    try { targets = (await send('Target.getTargets')).targetInfos; } catch (e) { if (browser.ended()) return null; throw e; }
    const tabs = targets.filter((t) => t.type === 'page');
    // Some browsers keep running without a window.
    if (!tabs.length && opened) return null;
    opened ||= tabs.length > 0;
    return tabs.filter((t) => URL.canParse(t.url)).map((t): SignInPage => ({
      url: new URL(t.url),
      text: () => read(t.targetId, t.url, 'document.body.innerText'),
      html: () => read(t.targetId, t.url, 'document.documentElement.outerHTML'),
    }));
  };

  try { await send('Browser.getVersion'); } catch (e) { browser.kill(); await close(); throw e; }
  return { pages, close };
}

/**
 * Opens an ordinary window with an empty profile of its own, for stores that refuse a controlled one.
 * Nothing watches it. After the user closes it, the same browser opens that profile once more, without a window
 * and without visiting any site, to say which cookies it holds: the files themselves are encrypted.
 */
export function openOrdinaryWindow(exe: string, dataDir: string, url: string): OrdinaryWindow {
  const profile = mkdtempSync(join(dataDir, PROFILE));
  // Without the last flag, some browsers stay in the background after their window closes.
  const child = spawn(exe, [...profileFlags(profile), '--disable-background-mode', '--new-window', url], { stdio: 'ignore' });
  let ended = false;
  const exited = new Promise<void>((resolve) => {
    const end = () => { ended = true; resolve(); };
    child.once('exit', end);
    child.once('error', end);
  });
  let deleted: Promise<void> | undefined;
  return {
    closed: () => ended,
    async cookies(address) {
      const browser = startControlled(exe, [...profileFlags(profile), '--headless=new', 'about:blank']);
      try {
        const { hostname: host } = new URL(address);
        const { cookies } = await browser.send('Storage.getCookies') as { cookies: (Cookie & { domain: string })[] };
        return cookies.filter((c) => c.domain === host || (c.domain.startsWith('.') && `.${host}`.endsWith(c.domain))).map(({ name, value }) => ({ name, value }));
      } finally { await browser.quit(); }
    },
    close: () => deleted ??= (async () => {
      if (!ended) {
        // The first request is polite; what is still there after five seconds is ended.
        if (process.platform === 'win32') spawn('taskkill', ['/PID', String(child.pid)], { stdio: 'ignore', windowsHide: true }).on('error', () => {}); else child.kill();
        const timer = setTimeout(() => child.kill('SIGKILL'), 5_000);
        await exited;
        clearTimeout(timer);
      }
      await removeProfile(profile);
    })(),
  };
}
