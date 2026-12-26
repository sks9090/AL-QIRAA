import { DICT } from './i18nDict';
/** App UI languages (v16). Full app language (v37): every UI string translates via
 *  translate() below; Quran translation language is separate
 *  (30 editions). Missing keys fall back to English — never blank. */
export type UiLanguage = 'en'|'ar'|'ur'|'fr'|'es'|'tr'|'id'|'ms'|'so';
export const UI_LANGUAGES: {id:UiLanguage;label:string;native:string}[] = [
  {id:'en',label:'English',native:'English'},
  {id:'ar',label:'Arabic',native:'العربية'},
  {id:'ur',label:'Urdu',native:'اردو'},
  {id:'fr',label:'French',native:'Français'},
  {id:'es',label:'Spanish',native:'Español'},
  {id:'tr',label:'Turkish',native:'Türkçe'},
  {id:'id',label:'Indonesian',native:'Bahasa Indonesia'},
  {id:'ms',label:'Malay',native:'Bahasa Melayu'},
  {id:'so',label:'Somali',native:'Soomaali'},
];
type Key='home'|'quran'|'ask'|'prayer'|'adhkar'|'more'|'appearance'|'language'|'settings'|'search'|'continueReading'|'freeForever';
const S: Record<UiLanguage,Record<Key,string>> = {
  en:{home:'Home',quran:'Quran',ask:'Ask',prayer:'Prayer',adhkar:'Adhkar',more:'More',appearance:'Appearance',language:'App language',settings:'Settings',search:'Search',continueReading:'Continue reading',freeForever:'Free forever · No ads · No paywall'},
  ar:{home:'الرئيسية',quran:'القرآن',ask:'اسأل',prayer:'الصلاة',adhkar:'الأذكار',more:'المزيد',appearance:'المظهر',language:'لغة التطبيق',settings:'الإعدادات',search:'بحث',continueReading:'متابعة القراءة',freeForever:'مجاني دائمًا · بلا إعلانات'},
  ur:{home:'ہوم',quran:'قرآن',ask:'پوچھیں',prayer:'نماز',adhkar:'اذکار',more:'مزید',appearance:'ظاہری شکل',language:'ایپ کی زبان',settings:'ترتیبات',search:'تلاش',continueReading:'پڑھنا جاری رکھیں',freeForever:'ہمیشہ مفت · کوئی اشتہار نہیں'},
  fr:{home:'Accueil',quran:'Coran',ask:'Demander',prayer:'Prière',adhkar:'Adhkar',more:'Plus',appearance:'Apparence',language:"Langue de l'app",settings:'Réglages',search:'Rechercher',continueReading:'Continuer la lecture',freeForever:'Gratuit pour toujours · Sans pub'},
  es:{home:'Inicio',quran:'Corán',ask:'Preguntar',prayer:'Oración',adhkar:'Adhkar',more:'Más',appearance:'Apariencia',language:'Idioma de la app',settings:'Ajustes',search:'Buscar',continueReading:'Seguir leyendo',freeForever:'Gratis para siempre · Sin anuncios'},
  tr:{home:'Ana Sayfa',quran:"Kur'an",ask:'Sor',prayer:'Namaz',adhkar:'Zikirler',more:'Diğer',appearance:'Görünüm',language:'Uygulama dili',settings:'Ayarlar',search:'Ara',continueReading:'Okumaya devam et',freeForever:'Sonsuza dek ücretsiz · Reklamsız'},
  id:{home:'Beranda',quran:"Al-Qur'an",ask:'Tanya',prayer:'Shalat',adhkar:'Dzikir',more:'Lainnya',appearance:'Tampilan',language:'Bahasa aplikasi',settings:'Pengaturan',search:'Cari',continueReading:'Lanjut membaca',freeForever:'Gratis selamanya · Tanpa iklan'},
  ms:{home:'Laman Utama',quran:'Al-Quran',ask:'Tanya',prayer:'Solat',adhkar:'Zikir',more:'Lagi',appearance:'Penampilan',language:'Bahasa aplikasi',settings:'Tetapan',search:'Cari',continueReading:'Teruskan bacaan',freeForever:'Percuma selamanya · Tiada iklan'},
  so:{home:'Hoyga',quran:"Qur'aanka",ask:'Weydii',prayer:'Salaadda',adhkar:'Adhkaar',more:'Wax kale',appearance:'Muuqaalka',language:'Luqadda app-ka',settings:'Dejinta',search:'Raadi',continueReading:'Sii wad akhriska',freeForever:'Bilaash weligeed · Xayaysiis ma jiro · Lacag ma jirto'},
};
export const t = (lang: UiLanguage|undefined, key: Key): string =>
  (lang && S[lang]?.[key]) || S.en[key];
export const isUiLanguage = (v: unknown): v is UiLanguage =>
  typeof v==='string' && UI_LANGUAGES.some(l=>l.id===v);

/* ------------------------------------------------------------------ */
/* v37: full app language. Every UI string in the app is keyed by its
 * exact English source text in src/i18nDict/* (UI, settings,
 * calculation methods, policies/legal, errors, notifications).
 * translate() resolves exact matches first, then substitutes known
 * phrases inside interpolated strings ("Ayah 3 of 10", "5 min before
 * Fajr in Dublin · 05:12") so dynamic text localises too. Proper
 * names (surahs, reciters, cities) and Quran/hadith content are not
 * in the dictionary and pass through untouched. */

export const isRTL = (lang: UiLanguage | undefined): boolean =>
  lang === 'ar' || lang === 'ur';

/** BCP-47 tag for Intl date/number formatting per UI language. */
export const localeTag = (lang: UiLanguage | undefined): string =>
  ({ en: 'en-GB', ar: 'ar', ur: 'ur', fr: 'fr', es: 'es', tr: 'tr', id: 'id', ms: 'ms', so: 'so' } as const)[lang ?? 'en'];

/* Current language for non-React callers (Alert, notifications,
 * share sheets). StoreProvider keeps this in sync. */
let current: UiLanguage = 'en';
export const setCurrentLanguage = (lang: UiLanguage) => { current = lang; };
export const currentLanguage = (): UiLanguage => current;

const phraseCache = new Map<string, [string, string][]>();
function phrases(lang: UiLanguage): [string, string][] {
  let list = phraseCache.get(lang);
  if (!list) {
    list = Object.entries(DICT[lang] ?? {})
      .filter(([en]) => en.length >= 3 && /[A-Za-z]/.test(en))
      .sort((a, b) => b[0].length - a[0].length);
    phraseCache.set(lang, list);
  }
  return list;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const translateCache = new Map<string, string>();
export function translate(lang: UiLanguage | undefined, text: string): string {
  if (!lang || lang === 'en' || !text || !/[A-Za-z]/.test(text)) return text;
  // Exact dictionary hits always translate, however long the UI
  // string (What's New bodies). Quoted source text is never a
  // dictionary key, so this cannot corrupt a quotation.
  const exact = DICT[lang]?.[text.trim()];
  if (exact) return exact;
  // Quoted source text (Quran/hadith translations) is long; UI strings
  // are short. Never phrase-substitute inside a quotation.
  if (text.length > 160) return text;
  const cacheKey = lang + '\u0000' + text;
  const cached = translateCache.get(cacheKey);
  if (cached !== undefined) return cached;
  const result = translateUncached(lang, text);
  if (translateCache.size > 4000) translateCache.clear();
  translateCache.set(cacheKey, result);
  return result;
}
function translateUncached(lang: UiLanguage, text: string): string {
  const dict = DICT[lang];
  if (!dict) return text;
  const lead = text.match(/^\s*/)?.[0] ?? '';
  const trail = text.match(/\s*$/)?.[0] ?? '';
  const core = text.trim();
  const exact = dict[core];
  if (exact) return lead + exact + trail;
  // Section headers are upper-cased in the UI layer; match Title case.
  if (core === core.toUpperCase() && /[A-Z]/.test(core)) {
    const titled = core.toLowerCase().replace(/(^|\s|·\s*)([a-z])/g,
      (_m, p: string, c: string) => p + c.toUpperCase());
    const hit = dict[titled] ?? dict[core.toLowerCase()];
    if (hit) return lead + hit.toUpperCase() + trail;
  }
  // Interpolated string: substitute known phrases, longest first,
  // on word boundaries so names/numbers stay intact.
  let out = core;
  for (const [en, translated] of phrases(lang)) {
    if (en.length > out.length || !out.includes(en)) continue;
    out = out.replace(new RegExp(`(?<![A-Za-z])${escapeRe(en)}(?![A-Za-z])`, 'g'), translated);
  }
  return lead + out + trail;
}

/** Translate with the current app language (non-React callers). */
export const tr = (text: string): string => translate(current, text);
