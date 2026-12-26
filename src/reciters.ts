/**
 * Reciters whose per-ayah audio was verified streaming (first ayah,
 * Ayat al-Kursi and last ayah checked) on 2026-12-25.
 *
 * Two free sources, both per-ayah so highlighting, repeat and
 * downloads keep working for every voice:
 *  - `ar.*` ids stream from the same content service as before, at
 *    the bitrate listed (some only exist at 64kbps; asking for 128
 *    returns an error, which is why two of the original five once
 *    silently failed).
 *  - `ea:` ids stream from EveryAyah's free per-ayah archive.
 * One entry per person (97 reciters, 102 voices counting styles).
 * 48 voices are per-ayah; 54 are whole-surah files, labelled
 * "Whole surah" and played as one file per surah in the player.
 * Real licence-safe portraits are used wherever one exists
 * (credited in Credits & Licences); nobody is duplicated.
 */
export type ReciterStyle = { id: string; label: string; bitrate: number };
export type Reciter = {
  id: string; label: string; arabic: string;
  bitrate: number; style?: string; photo?: string;
  /** Horizontal focus for group photos (e.g. '25%'). */
  photoFocus?: string;
  /** Whole-surah files only (no per-ayah files exist for this voice). */
  surahAudio?: boolean;
  /** Same person, other recitation styles — one entry per person. */
  styles?: ReciterStyle[];
};

const WM = 'https://upload.wikimedia.org/wikipedia/commons';
export const RECITERS: Reciter[] = [
  { id: 'ar.alafasy', label: 'Mishary Alafasy', arabic: 'مشاري العفاسي', bitrate: 128, photo: `${WM}/9/98/Mishary_Rashid_Alafasy_portrait_brown_background.jpg` },
  { id: 'ea:Yasser_Ad-Dussary_128kbps', label: 'Yasser Ad-Dosari', arabic: 'ياسر الدوسري', bitrate: 128, photo: `${WM}/8/8b/Yasser_Al-Dosari_(cropped).jpg` },
  { id: 'ea:Abdurrahmaan_As-Sudais_192kbps', label: 'Abdurrahman As-Sudais', arabic: 'عبد الرحمن السديس', bitrate: 192, photo: 'https://upload.wikimedia.org/wikipedia/commons/8/8c/Abdul_Rahman_Al-Sudais_-_Cropped.png' },
  { id: 'ar.mahermuaiqly', label: 'Maher Al-Muaiqly', arabic: 'ماهر المعيقلي', bitrate: 128, photo: `${WM}/9/90/Maher_Al_Mueaqly.png` },
  { id: 'ea:Saood bin Ibraaheem Ash-Shuraym_128kbps', label: 'Saud Ash-Shuraim', arabic: 'سعود الشريم', bitrate: 128, photo: 'https://upload.wikimedia.org/wikipedia/commons/8/8f/Saud_Shuraim.png' },
  { id: 'ea:Abdullaah_3awwaad_Al-Juhaynee_128kbps', label: 'Abdullah Al-Juhani', arabic: 'عبد الله عواد الجهني', bitrate: 128, photo: `${WM}/2/25/Abdullah_Al_Juhany_%28Cropped%29.png` },
  { id: 'ea:Nasser_Alqatami_128kbps', label: 'Nasser Al-Qatami', arabic: 'ناصر القطامي', bitrate: 128, photo: `${WM}/d/de/%D8%A7%D9%84%D8%B4%D9%8A%D8%AE_%D9%86%D8%A7%D8%B5%D8%B1_%D8%A7%D9%84%D9%82%D8%B7%D8%A7%D9%85%D9%8A_%D9%8A%D9%88%D9%82%D8%B9_%D9%83%D8%AA%D8%A8%D9%87.jpg` },
  { id: 'ea:Ghamadi_40kbps', label: 'Saad Al-Ghamdi', arabic: 'سعد الغامدي', bitrate: 40, photo: `${WM}/4/43/Saad_al_Ghamdi.jpg` },
  { id: 'ar.husary', label: 'Mahmoud Al-Husary', arabic: 'محمود خليل الحصري', bitrate: 128, style: 'Murattal', photo: 'https://upload.wikimedia.org/wikipedia/commons/7/70/Hussary.jpg', styles: [{ id: 'ar.husary', label: 'Murattal', bitrate: 128 }, { id: 'ar.husarymujawwad', label: 'Mujawwad', bitrate: 128 }, { id: 'ea:Husary_Muallim_128kbps', label: 'Muallim (teaching)', bitrate: 128 }] },
  { id: 'ar.minshawi', label: 'Mohamed Al-Minshawi', arabic: 'محمد صديق المنشاوي', bitrate: 128, style: 'Murattal', photo: `${WM}/e/ee/Elminshwey.jpg`, styles: [{ id: 'ar.minshawi', label: 'Murattal', bitrate: 128 }, { id: 'ea:Minshawy_Mujawwad_192kbps', label: 'Mujawwad', bitrate: 192 }] },
  { id: 'ea:Abdul_Basit_Murattal_192kbps', label: 'Abdul Basit', arabic: 'عبد الباسط عبد الصمد', bitrate: 192, style: 'Murattal', photo: `${WM}/9/9d/Abdul_Basit_Abdul_Samad_at_Centenary_Celebration_Of_Darul_Uloom_Deoband_1980.jpg`, styles: [{ id: 'ea:Abdul_Basit_Murattal_192kbps', label: 'Murattal', bitrate: 192 }, { id: 'ea:Abdul_Basit_Mujawwad_128kbps', label: 'Mujawwad', bitrate: 128 }, { id: 'ar.abdulsamad', label: 'Murattal (classic)', bitrate: 64 }] },
  { id: 'ar.hudhaify', label: 'Ali Al-Hudhaify', arabic: 'علي الحذيفي', bitrate: 128, photo: `${WM}/d/d7/Huthaify.jpg` },
  { id: 'ar.shaatree', label: 'Abu Bakr Ash-Shatri', arabic: 'أبو بكر الشاطري', bitrate: 128 },
  { id: 'ea:Hani_Rifai_192kbps', label: 'Hani Ar-Rifai', arabic: 'هاني الرفاعي', bitrate: 192 },
  { id: 'ar.ahmedajamy', label: 'Ahmed Al-Ajamy', arabic: 'أحمد بن علي العجمي', bitrate: 128, photo: `${WM}/e/e5/Ahmad_bin_Ali_Al-Ajmi.png` },
  { id: 'ar.muhammadayyoub', label: 'Muhammad Ayyub', arabic: 'محمد أيوب', bitrate: 128 , photo: 'https://upload.wikimedia.org/wikipedia/commons/7/79/Jinazah%28Funeral%29_of_Ali_Abdullah_Jaber_led_by_Muhammad_Ayyub_%28cropped%29.jpg' },
  { id: 'ar.muhammadjibreel', label: 'Muhammad Jibreel', arabic: 'محمد جبريل', bitrate: 128, photo: `${WM}/3/32/Qari_Muhammad_Jebril%2C_Ramadan_2019.png` },
  { id: 'ea:Abdullah_Basfar_192kbps', label: 'Abdullah Basfar', arabic: 'عبد الله بصفر', bitrate: 192 },
  { id: 'ar.aymanswoaid', label: 'Ayman Sowaid', arabic: 'أيمن سويد', bitrate: 64 , photo: `${WM}/e/e2/Aymen_souaid.jpg` },
  { id: 'ea:Fares_Abbad_64kbps', label: 'Fares Abbad', arabic: 'فارس عباد', bitrate: 64 },
  { id: 'ea:Salah_Al_Budair_128kbps', label: 'Salah Al-Budair', arabic: 'صلاح البدير', bitrate: 128, photo: `${WM}/d/df/Salah_Ibn_Mohammed_Al_Budair.jpg` },
  { id: 'ea:Abdullah_Matroud_128kbps', label: 'Abdullah Al-Matrood', arabic: 'عبد الله المطرود', bitrate: 128, photo: `${WM}/4/41/Abdullah_Al_Matroud.jpg` },
  { id: 'ea:Khaalid_Abdullaah_al-Qahtaanee_192kbps', label: 'Khaled Al-Qahtani', arabic: 'خالد القحطاني', bitrate: 192 },
  { id: 'ea:Mohammad_al_Tablaway_128kbps', label: 'Mohamed At-Tablawi', arabic: 'محمد الطبلاوي', bitrate: 128 },
  { id: 'ea:Mustafa_Ismail_48kbps', label: 'Mustafa Ismail', arabic: 'مصطفى إسماعيل', bitrate: 48, photo: `${WM}/5/55/Mostafa_Ismaeel.jpg` },
  { id: 'ea:mahmoud_ali_al_banna_32kbps', label: 'Mahmoud Ali Al-Banna', arabic: 'محمود علي البنا', bitrate: 32, photo: `${WM}/0/0c/President_Sadat_welcomes_Sheikh_Mahmoud_Ali_al-Banna_at_a_religious_celebration_%28cropped%29.jpg` },
  { id: 'ea:Ibrahim_Akhdar_32kbps', label: 'Ibrahim Al-Akhdar', arabic: 'إبراهيم الأخضر', bitrate: 32 },
  { id: 'ea:Ali_Jaber_64kbps', label: 'Ali Jaber', arabic: 'علي جابر', bitrate: 64, photo: `${WM}/d/d3/Ali_Abdullah_Jaber.jpg` },
  { id: 'ea:Ahmed_Neana_128kbps', label: 'Ahmad Neana', arabic: 'أحمد نعينع', bitrate: 128 , photo: `${WM}/a/a9/DrAhmedNeinaa.jpg` },
  { id: 'ea:Akram_AlAlaqimy_128kbps', label: 'Akram Al-Alaqimy', arabic: 'أكرم العلاقمي', bitrate: 128 },
  { id: 'ea:Ali_Hajjaj_AlSuesy_128kbps', label: 'Ali Hajjaj As-Souissi', arabic: 'علي حجاج السويسي', bitrate: 128 },
  { id: 'ea:Karim_Mansoori_40kbps', label: 'Karim Mansoori', arabic: 'كريم منصوري', bitrate: 40 , photo: `${WM}/1/14/%D8%B9%DA%A9%D8%B3_%DA%A9%D8%B1%DB%8C%D9%85_%D9%85%D9%86%D8%B5%D9%88%D8%B1%DB%8C_%D9%82%D8%A7%D8%B1%DB%8C_%D8%A8%DB%8C%D9%86_%D8%A7%D9%84%D9%85%D9%84%D9%84%DB%8C.jpg` },
  { id: 'ea:Muhammad_AbdulKareem_128kbps', label: 'Muhammad Abdul-Kareem', arabic: 'محمد عبد الكريم', bitrate: 128 },
  { id: 'ea:Muhsin_Al_Qasim_192kbps', label: 'Muhsin Al-Qasim', arabic: 'محسن القاسم', bitrate: 192 , photo: `${WM}/d/de/%D8%A7%D9%84%D8%B4%D9%8A%D8%AE_%D8%B9%D8%A8%D8%AF%D8%A7%D9%84%D9%85%D8%AD%D8%B3%D9%86_%D8%A7%D9%84%D9%82%D8%A7%D8%B3%D9%85.jpg` },
  { id: 'ea:Nabil_Rifa3i_48kbps', label: 'Nabil Ar-Rifai', arabic: 'نبيل الرفاعي', bitrate: 48 },
  { id: 'ea:Parhizgar_48kbps', label: 'Shahriar Parhizgar', arabic: 'شهريار پرهیزگار', bitrate: 48 , photo: `${WM}/1/17/%D8%B9%DA%A9%D8%B3_%D8%B4%D9%87%D8%B1%DB%8C%D8%A7%D8%B1_%D9%BE%D8%B1%D9%87%DB%8C%D8%B2%DA%A9%D8%A7%D8%B1.jpg` },
  { id: 'ea:Sahl_Yassin_128kbps', label: 'Sahl Yasin', arabic: 'سهل ياسين', bitrate: 128 },
  { id: 'ea:Salaah_AbdulRahman_Bukhatir_128kbps', label: 'Salah Bukhatir', arabic: 'صلاح بوخاطر', bitrate: 128 },
  { id: 'ea:Yaser_Salamah_128kbps', label: 'Yasser Salamah', arabic: 'ياسر سلامة', bitrate: 128 },
  { id: 'ea:aziz_alili_128kbps', label: 'Aziz Alili', arabic: 'عزيز عليلي', bitrate: 128 },
  { id: 'ea:khalefa_al_tunaiji_64kbps', label: 'Khalifa At-Tunaiji', arabic: 'خليفة الطنيجي', bitrate: 64 },
  { id: 'ea:warsh/warsh_ibrahim_aldosary_128kbps', label: 'Ibrahim ad-Dossari', arabic: 'إبراهيم الدوسري', bitrate: 128, style: 'Warsh' },
  { id: 'ea:warsh/warsh_yassin_al_jazaery_64kbps', label: 'Yassin al-Jazaery', arabic: 'ياسين الجزائري', bitrate: 64, style: 'Warsh' },
  { id: 'ar.adilkalbani', label: 'Adil al-Kalbani', arabic: 'عادل الكلباني', bitrate: 128, style: 'Whole surah', surahAudio: true, photo: `${WM}/8/82/Kalbani.jpg` },
  { id: 'ar.abdulbariaththubaity', label: 'Abdul Bari ath-Thubaity', arabic: 'عبد الباري الثبيتي', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.abdullahkhayat', label: 'Abdullah Khayat', arabic: 'عبد الله خياط', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.khalidaljalil', label: 'Khalid al-Jalil', arabic: 'خالد الجليل', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.tawfeeqassayegh', label: 'Tawfeeq as-Sayegh', arabic: 'توفيق الصايغ', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.muhammadalluhaidan', label: 'Muhammad al-Luhaidan', arabic: 'محمد اللحيدان', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.yasseralmazroyee', label: 'Yasser al-Mazroyee', arabic: 'ياسر المزروعي', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.salahbaothman', label: 'Salah Ba-Othman', arabic: 'صلاح باعثمان', bitrate: 128, style: 'Whole surah', surahAudio: true, photo: `${WM}/e/ef/%D8%B5%D9%84%D8%A7%D8%AD_%D8%A8%D8%A7%D8%B9%D8%AB%D9%85%D8%A7%D9%86.jpg` },
  { id: 'ar.abdulmohsenalharthy', label: 'Abdul Mohsen al-Harthy', arabic: 'عبد المحسن الحارثي', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.abdullahkhulaifi', label: 'Abdullah al-Khulaifi', arabic: 'عبد الله الخليفي', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.abdulazizazzahrani', label: 'Abdul Aziz az-Zahrani', arabic: 'عبد العزيز الزهراني', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.ahmadkhaderaltarabulsi', label: 'Ahmad Khader at-Tarabulsi', arabic: 'أحمد خضر الطرابلسي', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.hassansaleh', label: 'Hassan Saleh', arabic: 'حسن صالح', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.khalidabdulkafi', label: 'Khalid Abdul-Kafi', arabic: 'خالد عبد الكافي', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.mahershakhashiro', label: 'Maher Shakhashiro', arabic: 'ماهر شخاشيرو', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.muhammadalmehysni', label: 'Muhammad al-Mehysni', arabic: 'محمد المحيسني', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.muhammadalsubayyil', label: 'Muhammad as-Subayyil', arabic: 'محمد السبيل', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.omaralkazabri', label: 'Omar al-Kazabri', arabic: 'عمر القزابري', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.yahyahawwa', label: 'Yahya Hawwa', arabic: 'يحيى حوى', bitrate: 128, style: 'Whole surah', surahAudio: true, photo: `${WM}/0/02/%D9%8A%D8%AD%D9%8A%D9%89_%D8%AD%D9%88%D9%89_%D8%A3%D8%AD%D9%85%D8%AF_%D8%B0%D9%88_%D8%A7%D9%84%D8%BA%D9%86%D9%89.jpg`, photoFocus: '25%' },
  { id: 'ar.laayounelkouchi', label: 'Laayoun el-Kouchi', arabic: 'العيون الكوشي', bitrate: 128, style: 'Whole surah', surahAudio: true, photo: `${WM}/5/5e/%D8%B5%D9%88%D8%B1%D8%A9_%D9%84%D9%84%D9%82%D8%A7%D8%B1%D8%A6_%D8%A7%D9%84%D8%B4%D9%8A%D8%AE_%D8%A7%D9%84%D8%B9%D9%8A%D9%88%D9%86_%D8%A7%D9%84%D9%83%D9%88%D8%B4%D9%8A.jpeg` },
  { id: 'ar.abdulwadoodhaneef', label: 'Abdul Wadood Haneef', arabic: 'عبد الودود حنيف', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.abdurrasheedsufiabialhaarithanalkasaaee', label: 'Abdur-Rasheed Sufi', arabic: 'عبد الرشيد صوفي', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.abubakraldhabi', label: 'Abu Bakr adh-Dhabi', arabic: 'أبو بكر الذهبي', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.ahmadalhawashy', label: 'Ahmad al-Hawashy', arabic: 'أحمد الحواشي', bitrate: 128, style: 'Whole surah', surahAudio: true, photo: `${WM}/c/cd/Alhawashi.jpg` },
  { id: 'ar.ahmedalhammad', label: 'Ahmed al-Hammad', arabic: 'أحمد الحماد', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.ahmedamir', label: 'Ahmed Amir', arabic: 'أحمد عامر', bitrate: 128, style: 'Whole surah', surahAudio: true, photo: `${WM}/a/a8/Ahmad_Mohammad_Amer_in_International_Quran_Competition%27s_participants_Meeting_With_Ali_Khamenei_2013_010.jpg` },
  { id: 'ar.alzainmohamedahmed', label: 'Al-Zain Mohamed Ahmed', arabic: 'الزين محمد أحمد', bitrate: 128, style: 'Whole surah', surahAudio: true, photo: `${WM}/9/9e/%D8%A7%D9%84%D8%B2%D9%8A%D9%86_%D9%85%D8%AD%D9%85%D8%AF_%D8%A3%D8%AD%D9%85%D8%AF.png` },
  { id: 'ar.emadalmansary', label: 'Emad al-Mansary', arabic: 'عماد المنصري', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.fouadalkhamiri', label: 'Fouad al-Khamiri', arabic: 'فؤاد الخامري', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.hamadsinan', label: 'Hamad Sinan', arabic: 'حمد سنان', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.hatemfarid', label: 'Hatem Farid', arabic: 'حاتم فريد', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.imadzuhairhafez', label: 'Imad Zuhair Hafez', arabic: 'عماد زهير حافظ', bitrate: 128, style: 'Whole surah', surahAudio: true, photo: `${WM}/7/7d/%D8%A7%D9%84%D8%B4%D9%8A%D8%AE_%D8%B9%D9%85%D8%A7%D8%AF_%D8%B2%D9%87%D9%8A%D8%B1_%D8%AD%D8%A7%D9%81%D8%B8.jpg` },
  { id: 'ar.jamaanalosaimi', label: 'Jamaan al-Osaimi', arabic: 'جمعان العصيمي', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.khaledbarakat', label: 'Khaled Barakat', arabic: 'خالد بركات', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.khalidalmohanna', label: 'Khalid al-Mohanna', arabic: 'خالد المهنا', bitrate: 128, style: 'Whole surah', surahAudio: true, photo: `${WM}/c/ca/Khalid_al-Muhanna.png` },
  { id: 'ar.mahmoudelsheimy', label: 'Mahmoud el-Sheimy', arabic: 'محمود الشيمي', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.mohamedhassan', label: 'Mohamed Hassan', arabic: 'محمد حسان', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.mohammadismaeelalmuqaddim', label: 'Mohammad Ismaeel al-Muqaddim', arabic: 'محمد إسماعيل المقدم', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.musabilal', label: 'Musa Bilal', arabic: 'موسى بلال', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.mustafaallahouni', label: 'Mustafa al-Lahouni', arabic: 'مصطفى اللاهوني', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.neamahalhassan', label: 'Neamah al-Hassan', arabic: 'نعمة الحسن', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.saberabdulhakam', label: 'Saber Abdul-Hakam', arabic: 'صابر عبد الحكم', bitrate: 128, style: 'Whole surah', surahAudio: true, photo: `${WM}/8/89/%D8%A7%D9%84%D9%85%D9%82%D8%B1%D8%A6_%D8%B5%D8%A7%D8%A8%D8%B1_%D8%B9%D8%A8%D8%AF_%D8%A7%D9%84%D8%AD%D9%83%D9%85_%D8%A3%D9%8A%D9%85%D9%86_%D8%B0%D9%88_%D8%A7%D9%84%D8%BA%D9%86%D9%89.jpg`, photoFocus: '25%' },
  { id: 'ar.sadaqatali', label: 'Sadaqat Ali', arabic: 'صداقت علي', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.saidalshaalan', label: 'Said ash-Shaalan', arabic: 'سعيد الشعلان', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.salahalhashem', label: 'Salah al-Hashem', arabic: 'صلاح الهاشم', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.sayedramadan', label: 'Sayed Ramadan', arabic: 'سيد رمضان', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.turkiebeidalmarri', label: 'Turki Ebeid al-Marri', arabic: 'تركي عبيد المري', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.waeldesouky', label: 'Wael ad-Desouky', arabic: 'وائل الدسوقي', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.waleedidreesalmaneese', label: 'Waleed Idrees al-Maneese', arabic: 'وليد إدريس المنيسي', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.yousufalshoaey', label: 'Yousuf ash-Shoaey', arabic: 'يوسف الشويعي', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.abdulkareemalhazmi', label: 'Abdul Kareem al-Hazmi', arabic: 'عبد الكريم الحازمي', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.abdulmunimabdulmubdi', label: 'Abdul Munim Abdul Mubdi', arabic: 'عبد المنعم عبد المبدئ', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.ahmadsulaiman', label: 'Ahmad Sulaiman', arabic: 'أحمد سليمان', bitrate: 128, style: 'Whole surah', surahAudio: true },
  { id: 'ar.ahmedalmisbahi', label: 'Ahmed al-Misbahi', arabic: 'أحمد المصباحي', bitrate: 128, style: 'Whole surah', surahAudio: true },
];

/** Old ids from before the highest-bitrate upgrade — saved choices migrate. */
export const LEGACY_RECITER_IDS: Record<string, string> = {
  'ar.abdurrahmaansudais': 'ea:Abdurrahmaan_As-Sudais_192kbps',
  'ar.saoodshuraym': 'ea:Saood bin Ibraaheem Ash-Shuraym_128kbps',
  'ar.abdulbasitmurattal': 'ea:Abdul_Basit_Murattal_192kbps',
  'ar.minshawimujawwad': 'ea:Minshawy_Mujawwad_192kbps',
  'ar.hanirifai': 'ea:Hani_Rifai_192kbps',
  'ar.abdullahbasfar': 'ea:Abdullah_Basfar_192kbps',
};
export const normalizeReciterId = (id: string): string => LEGACY_RECITER_IDS[id] ?? id;

/** Person behind any reciter/style id. */
export const findReciter = (id: string): Reciter | undefined =>
  RECITERS.find(r => r.id === id || r.styles?.some(st => st.id === id));
export const isReciterId = (id: string): boolean => !!findReciter(id);
export const reciterStyleOf = (id: string): ReciterStyle | undefined =>
  findReciter(id)?.styles?.find(st => st.id === id);

export const reciterBitrate = (id: string): number =>
  reciterStyleOf(id)?.bitrate ?? findReciter(id)?.bitrate ?? 128;

export const reciterLabel = (r: Reciter): string =>
  r.style ? `${r.label} (${r.style})` : r.label;

/** Ayahs per surah — maps a global ayah number to surah:ayah. */
const AYAH_COUNTS = [7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];

export function surahAyahOf(globalAyah: number): { surah: number; ayah: number } {
  let rest = Math.min(6236, Math.max(1, globalAyah));
  for (let s = 0; s < 114; s++) {
    if (rest <= AYAH_COUNTS[s]) return { surah: s + 1, ayah: rest };
    rest -= AYAH_COUNTS[s];
  }
  return { surah: 114, ayah: 6 };
}

/** Per-ayah audio URL for any reciter, from whichever free source. */
export function reciterAudioUrl(reciter: string, globalAyah: number): string {
  const person = findReciter(reciter);
  if (person?.surahAudio) {
    const { surah } = surahAyahOf(globalAyah);
    return `https://cdn.islamic.network/quran/audio-surah/${person.bitrate}/${person.id}/${surah}.mp3`;
  }
  if (reciter.startsWith('ea:')) {
    const { surah, ayah } = surahAyahOf(globalAyah);
    const file = `${String(surah).padStart(3, '0')}${String(ayah).padStart(3, '0')}.mp3`;
    return `https://everyayah.com/data/${encodeURIComponent(reciter.slice(3))}/${file}`;
  }
  return `https://cdn.islamic.network/quran/audio/${reciterBitrate(reciter)}/${reciter}/${globalAyah}.mp3`;
}
