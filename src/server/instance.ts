import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import { connect, createServer, type Server } from 'node:net';
import { join } from 'node:path';

export interface InstanceInfo { pid: number; version: string; port: number; ready: boolean }

/**
 * One channel per data folder. It is both the lock (the embedded database allows one process only)
 * and the way to find or stop the running app. The system frees it when the process ends, however
 * it ends, so unlike a lock file it cannot go stale and block the next start.
 */
function channel(dataDir: string): string {
  if (process.platform !== 'win32') return join(dataDir, 'app.sock');
  return `\\\\.\\pipe\\longshelf-${createHash('sha256').update(dataDir.toLowerCase()).digest('hex').slice(0, 24)}`;
}

/** Takes the data folder for this process. Returns undefined when another process has it. */
export async function claim(dataDir: string, info: () => InstanceInfo, onStop: () => void): Promise<Server | undefined> {
  const listen = () => new Promise<Server | undefined>((resolve, reject) => {
    const server = createServer((socket) => {
      socket.on('error', () => {});
      socket.once('data', (d) => {
        socket.write(`${JSON.stringify(info())}\n`);
        // A stopping process keeps the line open: the caller sees it close when the process is gone.
        if (String(d).trim() === 'stop') onStop(); else socket.end();
      });
    });
    server.once('error', (e: NodeJS.ErrnoException) => (e.code === 'EADDRINUSE' ? resolve(undefined) : reject(e)));
    server.listen(channel(dataDir), () => { server.unref(); resolve(server); });
  });
  const server = await listen();
  if (server || process.platform === 'win32' || await send(dataDir, 'info')) return server;
  rmSync(channel(dataDir), { force: true }); // Unix leaves the socket file behind after a crash.
  return listen();
}

function send(dataDir: string, command: 'info' | 'stop', timeout = 5_000): Promise<InstanceInfo | undefined> {
  return new Promise((resolve, reject) => {
    let text = '';
    const socket = connect(channel(dataDir), () => socket.write(`${command}\n`));
    socket.setTimeout(timeout, () => socket.destroy(new Error('Longshelf is running but does not answer.')));
    socket.on('data', (d) => { text += d; });
    socket.on('error', (e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT' || e.code === 'ECONNREFUSED') resolve(undefined);
      else if (text) resolve(JSON.parse(text)); // the process ended while we were connected
      else reject(e);
    });
    socket.on('close', () => { if (text) resolve(JSON.parse(text)); else resolve(undefined); });
  });
}

/** The app that has this data folder open, if any. */
export const findRunning = (dataDir: string) => send(dataDir, 'info');
/** Asks the running app to close its database and exit, and waits until it has. */
export const stopRunning = (dataDir: string) => send(dataDir, 'stop', 30_000);
