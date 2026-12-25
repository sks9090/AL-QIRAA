/** App UI languages (v16). Core navigation/settings strings in 8
 *  languages; Quran translation language is separate (30 editions).
 *  Missing keys fall back to English — never blank. */
export type UiLanguage = 'en'|'ar'|'ur'|'fr'|'es'|'tr'|'id'|'ms';
export const UI_LANGUAGES: {id:UiLanguage;label:string;native:string}[] = [
  {id:'en',label:'English',native:'English'},
  {id:'ar',label:'Arabic',native:'العربية'},
  {id:'ur',label:'Urdu',native:'اردو'},
  {id:'fr',label:'French',native:'Français'},
  {id:'es',label:'Spanish',native:'Español'},
  {id:'tr',label:'Turkish',native:'Türkçe'},
  {id:'id',label:'Indonesian',native:'Bahasa Indonesia'},
  {id:'ms',label:'Malay',native:'Bahasa Melayu'},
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
};
export const t = (lang: UiLanguage|undefined, key: Key): string =>
  (lang && S[lang]?.[key]) || S.en[key];
export const isUiLanguage = (v: unknown): v is UiLanguage =>
  typeof v==='string' && UI_LANGUAGES.some(l=>l.id===v);
