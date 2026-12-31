import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { contentLanguage, epicLocale, steamLanguage } from '../src/connectors/language.ts';
import { closestLanguage, count, num, setLanguage, t } from '../src/shared/i18n.ts';
import { es } from '../src/shared/i18n/es.ts';
import { ptBR } from '../src/shared/i18n/pt-BR.ts';

const src = join(import.meta.dirname, '..', 'src');
const LITERAL = String.raw`('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")`;
/** Every text the code marks: t('…'), tr('…'), and both forms of count(n, '…', '…'). */
export function texts(): Set<string> {
  const found = new Set<string>();
  const add = (literal: string) => found.add(literal.slice(1, -1).replace(/\\(.)/g, '$1'));
  for (const f of readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((x) => /\.tsx?$/.test(x) && !x.includes('i18n'))) {
    const code = readFileSync(join(src, f), 'utf8');
    for (const m of code.matchAll(new RegExp(String.raw`\b(?:t|say|tr)\(\s*${LITERAL}`, 'g'))) add(m[1]!);
    for (const m of code.matchAll(new RegExp(String.raw`\b(?:count|plural)\([^'"\n]*?,\s*${LITERAL},\s*${LITERAL}`, 'g'))) { add(m[1]!); add(m[2]!); }
  }
  return found;
}
const holes = (s: string) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();

afterEach(() => setLanguage('en'));

describe('translations', () => {
  for (const [name, table] of Object.entries({ 'pt-BR': ptBR, es })) {
    it(`${name} has every text, with the same placeholders, and nothing left over`, () => {
      const wanted = [...texts()];
      expect(wanted.length).toBeGreaterThan(250);
      expect(wanted.filter((k) => !table[k])).toEqual([]);
      expect(Object.keys(table).filter((k) => !wanted.includes(k))).toEqual([]);
      expect(wanted.filter((k) => String(holes(k)) !== String(holes(table[k]!)))).toEqual([]);
      expect(wanted.filter((k) => k.split('`').length !== table[k]!.split('`').length)).toEqual([]);
    });
  }

  it('fills in values, writes numbers the local way and falls back to English', () => {
    setLanguage('pt-BR');
    expect(count(1693, '{n} game', '{n} games')).toBe('1.693 jogos');
    expect(count(1, '{n} game', '{n} games')).toBe('1 jogo');
    expect(num(2.5)).toBe('2,5');
    expect(t('No such text {x}', { x: 'constructor' })).toBe('No such text constructor');
    expect(t('constructor')).toBe('constructor');
  });

  it('picks the closest language', () => {
    expect(closestLanguage(['pt-PT', 'en'])).toBe('pt-BR');
    expect(closestLanguage(['fr-FR', 'es-MX'])).toBe('es');
    expect(closestLanguage(['ja'])).toBe('en');
  });
});

describe('store languages', () => {
  it('reads each way a store writes a language', () => {
    expect(['pt-br', 'br', 'pt_BR', 'en-US', 'es-419', 'es-ES', 'zh-Hans', 'de', '', '<b>', null].map(contentLanguage))
      .toEqual(['pt-BR', 'pt-BR', 'pt-BR', 'en', 'es-419', 'es', 'zh-CN', 'de', undefined, undefined, undefined]);
  });
  it('writes them the way Steam and Epic do', () => {
    expect(['pt-BR', 'es-419', 'es', 'de-AT', 'xx'].map(steamLanguage)).toEqual(['brazilian', 'latam', 'spanish', 'german', undefined]);
    expect(['pt-BR', 'es-419', 'es'].map(epicLocale)).toEqual(['pt-BR', 'es-MX', 'es-ES']);
  });
});
