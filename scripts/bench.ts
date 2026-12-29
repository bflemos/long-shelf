/** Loads a made-up library in memory and prints timings. Usage: node scripts/bench.ts [games] [--serve] */
import { serve } from '@hono/node-server';
import { createHttp } from '../src/connectors/http.ts';
import { createApp } from '../src/server/app.ts';
import { Vault } from '../src/server/crypto.ts';
import { openDb } from '../src/server/db.ts';
import { applyLibrary, getLibrary } from '../src/server/library.ts';
import { saveMeta } from '../src/server/metadata.ts';
import { connections, users } from '../src/server/schema.ts';
import { SyncService } from '../src/server/sync.ts';

const n = Number(process.argv[2] ?? 5000);
const { db } = await openDb({});
await db.insert(users).values({ id: 'local', name: 'bench' });
const [conn] = await db.insert(connections).values({ userId: 'local', platform: 'steam', accountId: 'b', accountName: 'bench' }).returning();
const items = Array.from({ length: n }, (_, i) => ({ externalId: String(i + 1), title: `Game number ${i + 1}`, playtimeMin: i % 3 ? i : 0 }));
const time = async (label: string, fn: () => Promise<unknown>) => { const t = performance.now(); const r = await fn(); console.log(`${label}: ${Math.round(performance.now() - t)} ms`); return r; };

await time('first sync', () => applyLibrary(db, conn!, items, { complete: true }));
await time('repeat sync', () => applyLibrary(db, conn!, items, { complete: true }));
await saveMeta(db, 'steam', items.map((i) => ({ id: i.externalId, title: i.title, meta: { developer: 'Studio', year: 2000 + (Number(i.externalId) % 25), summary: 'x'.repeat(180), tags: Array.from({ length: 14 }, (_, t) => ({ name: `Tag ${(Number(i.externalId) * (t + 3)) % 300}`, kind: 'tag' as const })) } })));
const lib = await time('read library', () => getLibrary(db, 'local'));
console.log(`payload: ${(JSON.stringify(lib).length / 1e6).toFixed(1)} MB before gzip`);

if (process.argv.includes('--serve')) {
  const offline = createHttp((async () => { throw new Error('offline'); }) as typeof fetch, { retries: 0 });
  const app = createApp({ db, sync: new SyncService(db, new Vault('0'.repeat(64)), offline), userId: 'local', allowedHosts: ['localhost:5173'], webDir: 'dist' });
  serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 5173 });
} else process.exit(0);
