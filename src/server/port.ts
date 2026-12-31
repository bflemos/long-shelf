import { connect, createServer } from 'node:net';

/** Ports that browsers refuse to open. */
const BLOCKED = new Set([1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080]);

/** Below 1024, some systems need administrator rights. */
export const isPort = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1024 && (n as number) <= 65535 && !BLOCKED.has(n as number);

const answers = (host: string, port: number) => new Promise<boolean>((resolve) => {
  const socket = connect({ host, port });
  const done = (yes: boolean) => { socket.destroy(); resolve(yes); };
  // Windows takes two seconds to report a closed port, but an open one on this computer answers at once.
  socket.setTimeout(300, () => done(false));
  socket.on('connect', () => done(true));
  socket.on('error', () => done(false));
});
const canListen = (port: number) => new Promise<boolean>((resolve) => {
  const server = createServer().on('error', () => resolve(false));
  server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
});

/**
 * Listening alone is not enough. Windows allows it beside a program that listens on all addresses, and the
 * browser may open "localhost" on ::1, where another program can have the same number.
 * Connecting alone misses the ranges that Windows reserves.
 */
export async function isFree(port: number): Promise<boolean> {
  const taken = await Promise.all(['127.0.0.1', '::1'].map((host) => answers(host, port)));
  return !taken.includes(true) && canListen(port);
}

/** The next free port after this one. */
export async function suggestPort(after: number): Promise<number | undefined> {
  // Windows reserves ports in blocks of 100, so look past a few of those.
  for (let port = after + 1; port <= after + 1000; port++) if (isPort(port) && await isFree(port)) return port;
}
