import { createServer, type AddressInfo, type Server } from 'node:net';
import { afterEach, expect, it } from 'vitest';
import { isFree, isPort, suggestPort } from '../src/server/port.ts';

const open: Server[] = [];
const listen = (host: string) => new Promise<number>((resolve, reject) => {
  const s = createServer().on('error', reject);
  open.push(s);
  s.listen(0, host, () => resolve((s.address() as AddressInfo).port));
});
afterEach(() => { for (const s of open.splice(0)) s.close(); });

it('sees a program on either local address, and suggests a port that is free', async () => {
  const port = await listen('127.0.0.1');
  expect(await isFree(port)).toBe(false);
  const next = (await suggestPort(port))!;
  expect(next).toBeGreaterThan(port);
  expect(await isFree(next)).toBe(true);
  const v6 = await listen('::1').catch(() => undefined); // some computers have no IPv6
  if (v6) expect(await isFree(v6)).toBe(false);
});

it('refuses numbers that are not usable ports', () => {
  expect([4173, 80, 4190, 70000, 1.5, NaN, '4173'].map(isPort)).toEqual([true, false, false, false, false, false, false]);
});
