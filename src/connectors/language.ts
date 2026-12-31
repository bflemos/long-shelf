/** The language a store account is set to. Each store writes it its own way: "pt-br", "br", "zh-Hans". */
export function contentLanguage(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const v = raw.trim().replace('_', '-').toLowerCase();
  const special: Record<string, string> = { br: 'pt-BR', cn: 'zh-CN', 'zh-hans': 'zh-CN', 'zh-hant': 'zh-TW', 'pt-pt': 'pt', 'es-es': 'es' };
  if (special[v]) return special[v];
  if (!/^[a-z]{2}(-[a-z0-9]{2,3})?$/.test(v)) return undefined;
  const [base, region] = v.split('-');
  if (base === 'en') return 'en';
  if (base === 'es' && region) return 'es-419';
  return region ? `${base}-${region.toUpperCase()}` : base;
}

const STEAM: Record<string, string> = {
  en: 'english', 'pt-BR': 'brazilian', pt: 'portuguese', es: 'spanish', 'es-419': 'latam', fr: 'french', de: 'german', it: 'italian', nl: 'dutch', pl: 'polish',
  ru: 'russian', uk: 'ukrainian', ja: 'japanese', ko: 'koreana', 'zh-CN': 'schinese', 'zh-TW': 'tchinese', tr: 'turkish', cs: 'czech', da: 'danish', fi: 'finnish',
  no: 'norwegian', sv: 'swedish', hu: 'hungarian', ro: 'romanian', el: 'greek', bg: 'bulgarian', th: 'thai', vi: 'vietnamese', id: 'indonesian', ar: 'arabic',
};
export const steamLanguage = (l: string): string | undefined => STEAM[l] ?? STEAM[l.split('-')[0]!];
export const epicLocale = (l: string) => ({ es: 'es-ES', 'es-419': 'es-MX' })[l] ?? l;
