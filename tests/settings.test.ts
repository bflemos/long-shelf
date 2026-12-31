import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { Settings } from '../src/server/settings.ts';
import { setLanguage } from '../src/shared/i18n.ts';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'longshelf-settings-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); setLanguage('en'); });

it('uses the default until someone chooses, and keeps each choice when another changes', () => {
  const s = new Settings(dir, 48);
  expect([s.language, s.autoSyncHours]).toEqual([null, 48]);
  s.save({ autoSyncHours: 0 });
  new Settings(dir).save({ language: 'es' }); // the installer changes only the language
  new Settings(dir).save({ port: 4180 });
  const again = new Settings(dir, 48);
  expect([again.language, again.autoSyncHours, again.port]).toEqual(['es', 0, 4180]);
});

it('ignores a damaged file and values that make no sense', () => {
  writeFileSync(join(dir, 'settings.json'), '{"language":"xx","autoSyncHours":-5,"port":80}');
  expect([new Settings(dir).language, new Settings(dir).autoSyncHours, new Settings(dir).port]).toEqual([null, 24, 4173]);
  writeFileSync(join(dir, 'settings.json'), '{');
  expect(new Settings(dir).autoSyncHours).toBe(24);
});
