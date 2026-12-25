/**
 * Adhkar & duas, organised the way Hisnul Muslim organises them:
 * by occasion. Every entry is a well-known, widely transmitted text
 * with its source shown — no invented duas, no gradings claimed
 * beyond naming the collection it is reported in.
 */
export type Dhikr = {
  title: string;
  arabic: string;
  transliteration: string;
  translation: string;
  count: number;
  source: string;
};

export type AdhkarCategory = {
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  items: Dhikr[];
};

const AYAT_AL_KURSI: Dhikr = {
  title: 'Ayat al-Kursi',
  arabic: 'اللَّهُ لَا إِلَهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ ۚ لَا تَأْخُذُهُ سِنَةٌ وَلَا نَوْمٌ ۚ لَهُ مَا فِي السَّمَاوَاتِ وَمَا فِي الْأَرْضِ ۗ مَن ذَا الَّذِي يَشْفَعُ عِندَهُ إِلَّا بِإِذْنِهِ ۚ يَعْلَمُ مَا بَيْنَ أَيْدِيهِمْ وَمَا خَلْفَهُمْ ۖ وَلَا يُحِيطُونَ بِشَيْءٍ مِّنْ عِلْمِهِ إِلَّا بِمَا شَاءَ ۚ وَسِعَ كُرْسِيُّهُ السَّمَاوَاتِ وَالْأَرْضَ ۖ وَلَا يَئُودُهُ حِفْظُهُمَا ۚ وَهُوَ الْعَلِيُّ الْعَظِيمُ',
  transliteration: 'Allahu la ilaha illa Huwal-Hayyul-Qayyum. La ta-khudhuhu sinatun wa la nawm. Lahu ma fis-samawati wa ma fil-ard. Man dhal-ladhi yashfa-u indahu illa bi-idhnih. Ya-lamu ma bayna aydihim wa ma khalfahum, wa la yuhituna bi-shay-in min ilmihi illa bima sha-a. Wasi-a kursiyyuhus-samawati wal-ard, wa la ya-uduhu hifdhuhuma, wa Huwal-Aliyyul-Azim.',
  translation: 'Allah — there is no god but He, the Ever-Living, the Sustainer of all. Neither drowsiness nor sleep overtakes Him. To Him belongs whatever is in the heavens and whatever is on the earth. Who can intercede with Him except by His permission? He knows what is before them and what is behind them, and they encompass nothing of His knowledge except what He wills. His Kursi extends over the heavens and the earth, and preserving them does not tire Him. And He is the Most High, the Most Great. (Quran 2:255)',
  count: 1, source: 'Quran 2:255 · An-Nasa’i, Al-Hakim',
};

const IKHLAS: Dhikr = {
  title: 'Surah Al-Ikhlas',
  arabic: 'قُلْ هُوَ اللَّهُ أَحَدٌ ۝ اللَّهُ الصَّمَدُ ۝ لَمْ يَلِدْ وَلَمْ يُولَدْ ۝ وَلَمْ يَكُن لَّهُ كُفُوًا أَحَدٌ',
  transliteration: 'Qul Huwallahu Ahad. Allahus-Samad. Lam yalid wa lam yulad. Wa lam yakun lahu kufuwan ahad.',
  translation: 'Say: He is Allah, the One. Allah, the Eternal Refuge. He neither begets nor is born, and there is nothing like Him. (Quran 112)',
  count: 3, source: 'Quran 112 · Abu Dawud, At-Tirmidhi',
};

const FALAQ: Dhikr = {
  title: 'Surah Al-Falaq',
  arabic: 'قُلْ أَعُوذُ بِرَبِّ الْفَلَقِ ۝ مِن شَرِّ مَا خَلَقَ ۝ وَمِن شَرِّ غَاسِقٍ إِذَا وَقَبَ ۝ وَمِن شَرِّ النَّفَّاثَاتِ فِي الْعُقَدِ ۝ وَمِن شَرِّ حَاسِدٍ إِذَا حَسَدَ',
  transliteration: 'Qul a-udhu bi-Rabbil-falaq, min sharri ma khalaq, wa min sharri ghasiqin idha waqab, wa min sharrin-naffathati fil-uqad, wa min sharri hasidin idha hasad.',
  translation: 'Say: I seek refuge in the Lord of the daybreak, from the evil of what He has created, and from the evil of the darkness when it settles, and from the evil of the blowers in knots, and from the evil of the envier when he envies. (Quran 113)',
  count: 3, source: 'Quran 113 · Abu Dawud, At-Tirmidhi',
};

const NAS: Dhikr = {
  title: 'Surah An-Nas',
  arabic: 'قُلْ أَعُوذُ بِرَبِّ النَّاسِ ۝ مَلِكِ النَّاسِ ۝ إِلَٰهِ النَّاسِ ۝ مِن شَرِّ الْوَسْوَاسِ الْخَنَّاسِ ۝ الَّذِي يُوَسْوِسُ فِي صُدُورِ النَّاسِ ۝ مِنَ الْجِنَّةِ وَالنَّاسِ',
  transliteration: 'Qul a-udhu bi-Rabbin-nas, Malikin-nas, Ilahin-nas, min sharril-waswasil-khannas, alladhi yuwaswisu fi sudurin-nas, minal-jinnati wan-nas.',
  translation: 'Say: I seek refuge in the Lord of mankind, the King of mankind, the God of mankind, from the evil of the retreating whisperer, who whispers into the chests of mankind, from among jinn and mankind. (Quran 114)',
  count: 3, source: 'Quran 114 · Abu Dawud, At-Tirmidhi',
};

const RADITU: Dhikr = {
  title: 'Pleased with Allah as Lord',
  arabic: 'رَضِيتُ بِاللَّهِ رَبًّا، وَبِالْإِسْلَامِ دِينًا، وَبِمُحَمَّدٍ صَلَّى اللَّهُ عَلَيْهِ وَسَلَّمَ نَبِيًّا',
  transliteration: 'Raditu billahi Rabba, wa bil-Islami dina, wa bi-Muhammadin sallallahu alayhi wa sallama Nabiyya.',
  translation: 'I am pleased with Allah as my Lord, Islam as my religion, and Muhammad (peace and blessings of Allah be upon him) as my Prophet.',
  count: 3, source: 'Abu Dawud, At-Tirmidhi',
};

const HASBIYALLAH: Dhikr = {
  title: 'Allah is sufficient for me',
  arabic: 'حَسْبِيَ اللَّهُ لَا إِلَهَ إِلَّا هُوَ، عَلَيْهِ تَوَكَّلْتُ، وَهُوَ رَبُّ الْعَرْشِ الْعَظِيمِ',
  transliteration: 'Hasbiyallahu la ilaha illa Huwa, alayhi tawakkaltu, wa Huwa Rabbul-arshil-azim.',
  translation: 'Allah is sufficient for me. There is none worthy of worship but Him. I place my trust in Him and He is the Lord of the Magnificent Throne.',
  count: 7, source: 'Abu Dawud',
};

const BISMILLAH_HARM: Dhikr = {
  title: 'Protection in Allah’s name',
  arabic: 'بِسْمِ اللَّهِ الَّذِي لَا يَضُرُّ مَعَ اسْمِهِ شَيْءٌ فِي الْأَرْضِ وَلَا فِي السَّمَاءِ، وَهُوَ السَّمِيعُ الْعَلِيمُ',
  transliteration: 'Bismillahilladhi la yadurru ma-asmihi shay-un fil-ardi wa la fis-sama-i, wa Huwas-Sami-ul-Alim.',
  translation: 'In the name of Allah, with whose name nothing on earth or in heaven can cause harm, and He is the All-Hearing, the All-Knowing.',
  count: 3, source: 'Abu Dawud, At-Tirmidhi, Ibn Majah',
};

const SAYYIDUL_ISTIGHFAR: Dhikr = {
  title: 'Sayyidul Istighfar — the chief prayer for forgiveness',
  arabic: 'اللَّهُمَّ أَنْتَ رَبِّي لَا إِلَهَ إِلَّا أَنْتَ، خَلَقْتَنِي وَأَنَا عَبْدُكَ، وَأَنَا عَلَى عَهْدِكَ وَوَعْدِكَ مَا اسْتَطَعْتُ، أَعُوذُ بِكَ مِنْ شَرِّ مَا صَنَعْتُ، أَبُوءُ لَكَ بِنِعْمَتِكَ عَلَيَّ، وَأَبُوءُ لَكَ بِذَنْبِي فَاغْفِرْ لِي، فَإِنَّهُ لَا يَغْفِرُ الذُّنُوبَ إِلَّا أَنْتَ',
  transliteration: 'Allahumma Anta Rabbi la ilaha illa Anta, khalaqtani wa ana abduka, wa ana ala ahdika wa wa-dika mastata-tu. A-udhu bika min sharri ma sana-tu. Abu-u laka bi-ni-matika alayya, wa abu-u laka bi-dhanbi faghfir li, fa-innahu la yaghfirudh-dhunuba illa Anta.',
  translation: 'O Allah, You are my Lord, there is none worthy of worship but You. You created me and I am Your servant, and I keep Your covenant and promise as much as I can. I seek refuge in You from the evil of what I have done. I acknowledge Your blessing upon me and I acknowledge my sin, so forgive me — for none forgives sins but You.',
  count: 1, source: 'Al-Bukhari',
};

const SUBHANALLAH_100: Dhikr = {
  title: 'Glory and praise',
  arabic: 'سُبْحَانَ اللَّهِ وَبِحَمْدِهِ',
  transliteration: 'Subhanallahi wa bihamdihi.',
  translation: 'Glory is to Allah and praise is to Him.',
  count: 100, source: 'Al-Bukhari, Muslim',
};

export const ADHKAR_CATEGORIES: AdhkarCategory[] = [
  {
    id: 'morning', title: 'Morning adhkar', subtitle: 'After Fajr, to begin the day',
    icon: 'sunrise.fill',
    items: [
      AYAT_AL_KURSI, IKHLAS, FALAQ, NAS,
      {
        title: 'We have entered the morning',
        arabic: 'أَصْبَحْنَا وَأَصْبَحَ الْمُلْكُ لِلَّهِ، وَالْحَمْدُ لِلَّهِ، لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ',
        transliteration: 'Asbahna wa asbahal-mulku lillah, walhamdu lillah, la ilaha illallahu wahdahu la sharika lah, lahul-mulku wa lahul-hamdu wa huwa ala kulli shay-in qadir.',
        translation: 'We have entered the morning and the whole kingdom belongs to Allah. All praise is for Allah. None has the right to be worshipped except Allah, alone, without partner. His is the dominion and His is the praise, and He is able to do all things.',
        count: 1, source: 'Muslim',
      },
      {
        title: 'By You we enter the morning',
        arabic: 'اللَّهُمَّ بِكَ أَصْبَحْنَا، وَبِكَ أَمْسَيْنَا، وَبِكَ نَحْيَا، وَبِكَ نَمُوتُ، وَإِلَيْكَ النُّشُورُ',
        transliteration: 'Allahumma bika asbahna, wa bika amsayna, wa bika nahya, wa bika namutu, wa ilaykan-nushur.',
        translation: 'O Allah, by You we enter the morning and by You we enter the evening; by You we live and by You we die, and to You is the resurrection.',
        count: 1, source: 'Abu Dawud, At-Tirmidhi',
      },
      SAYYIDUL_ISTIGHFAR, BISMILLAH_HARM, RADITU, HASBIYALLAH,
      {
        title: 'None worthy of worship but Allah',
        arabic: 'لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ، وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ',
        transliteration: 'La ilaha illallahu wahdahu la sharika lah, lahul-mulku wa lahul-hamdu, wa huwa ala kulli shay-in qadir.',
        translation: 'None has the right to be worshipped except Allah, alone, without partner. His is the dominion and His is the praise, and He is able to do all things.',
        count: 10, source: 'Al-Bukhari, Muslim',
      },
      {
        title: 'Beneficial knowledge',
        arabic: 'اللَّهُمَّ إِنِّي أَسْأَلُكَ عِلْمًا نَافِعًا، وَرِزْقًا طَيِّبًا، وَعَمَلًا مُتَقَبَّلًا',
        transliteration: 'Allahumma inni as-aluka ilman nafi-an, wa rizqan tayyiban, wa amalan mutaqabbala.',
        translation: 'O Allah, I ask You for beneficial knowledge, pure provision, and deeds that are accepted.',
        count: 1, source: 'Ibn Majah',
      },
      SUBHANALLAH_100,
    ],
  },
  {
    id: 'evening', title: 'Evening adhkar', subtitle: 'After Asr or Maghrib, to close the day',
    icon: 'sunset.fill',
    items: [
      AYAT_AL_KURSI, IKHLAS, FALAQ, NAS,
      {
        title: 'We have entered the evening',
        arabic: 'أَمْسَيْنَا وَأَمْسَى الْمُلْكُ لِلَّهِ، وَالْحَمْدُ لِلَّهِ، لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ',
        transliteration: 'Amsayna wa amsal-mulku lillah, walhamdu lillah, la ilaha illallahu wahdahu la sharika lah, lahul-mulku wa lahul-hamdu wa huwa ala kulli shay-in qadir.',
        translation: 'We have entered the evening and the whole kingdom belongs to Allah. All praise is for Allah. None has the right to be worshipped except Allah, alone, without partner. His is the dominion and His is the praise, and He is able to do all things.',
        count: 1, source: 'Muslim',
      },
      {
        title: 'By You we enter the evening',
        arabic: 'اللَّهُمَّ بِكَ أَمْسَيْنَا، وَبِكَ أَصْبَحْنَا، وَبِكَ نَحْيَا، وَبِكَ نَمُوتُ، وَإِلَيْكَ الْمَصِيرُ',
        transliteration: 'Allahumma bika amsayna, wa bika asbahna, wa bika nahya, wa bika namutu, wa ilaykal-masir.',
        translation: 'O Allah, by You we enter the evening and by You we enter the morning; by You we live and by You we die, and to You is the final return.',
        count: 1, source: 'Abu Dawud, At-Tirmidhi',
      },
      SAYYIDUL_ISTIGHFAR, BISMILLAH_HARM, RADITU, HASBIYALLAH,
      {
        title: 'Refuge in Allah’s perfect words',
        arabic: 'أَعُوذُ بِكَلِمَاتِ اللَّهِ التَّامَّاتِ مِنْ شَرِّ مَا خَلَقَ',
        transliteration: 'A-udhu bi-kalimatillahit-tammati min sharri ma khalaq.',
        translation: 'I seek refuge in the perfect words of Allah from the evil of what He has created.',
        count: 3, source: 'Muslim',
      },
      {
        title: 'Calling Allah and His angels to witness',
        arabic: 'اللَّهُمَّ إِنِّي أَمْسَيْتُ أُشْهِدُكَ، وَأُشْهِدُ حَمَلَةَ عَرْشِكَ، وَمَلَائِكَتَكَ، وَجَمِيعَ خَلْقِكَ، أَنَّكَ أَنْتَ اللَّهُ لَا إِلَهَ إِلَّا أَنْتَ وَحْدَكَ لَا شَرِيكَ لَكَ، وَأَنَّ مُحَمَّدًا عَبْدُكَ وَرَسُولُكَ',
        transliteration: 'Allahumma inni amsaytu ushhiduka, wa ushhidu hamalata arshika, wa mala-ikataka, wa jami-a khalqika, annaka Antallahu la ilaha illa Anta wahdaka la sharika lak, wa anna Muhammadan abduka wa rasuluk.',
        translation: 'O Allah, I have entered the evening calling You, the bearers of Your Throne, Your angels and all of Your creation to witness that You are Allah, there is none worthy of worship but You alone, without partner, and that Muhammad is Your servant and Messenger.',
        count: 4, source: 'Abu Dawud',
      },
      {
        title: 'Every blessing is from You',
        arabic: 'اللَّهُمَّ مَا أَمْسَى بِي مِنْ نِعْمَةٍ أَوْ بِأَحَدٍ مِنْ خَلْقِكَ، فَمِنْكَ وَحْدَكَ لَا شَرِيكَ لَكَ، فَلَكَ الْحَمْدُ وَلَكَ الشُّكْرُ',
        transliteration: 'Allahumma ma amsa bi min ni-matin aw bi-ahadin min khalqika, fa-minka wahdaka la sharika lak, fa-lakal-hamdu wa lakash-shukr.',
        translation: 'O Allah, whatever blessing has come to me or to any of Your creation this evening is from You alone, without partner. So to You belongs all praise and to You belongs all thanks.',
        count: 1, source: 'Abu Dawud',
      },
      SUBHANALLAH_100,
    ],
  },
  {
    id: 'after-prayer', title: 'After prayer', subtitle: 'The adhkar that follow every salah',
    icon: 'hands.sparkles.fill',
    items: [
      {
        title: 'Seeking forgiveness',
        arabic: 'أَسْتَغْفِرُ اللَّهَ',
        transliteration: 'Astaghfirullah.',
        translation: 'I seek Allah’s forgiveness.',
        count: 3, source: 'Muslim',
      },
      {
        title: 'You are Peace',
        arabic: 'اللَّهُمَّ أَنْتَ السَّلَامُ، وَمِنْكَ السَّلَامُ، تَبَارَكْتَ يَا ذَا الْجَلَالِ وَالْإِكْرَامِ',
        transliteration: 'Allahumma Antas-Salam, wa minkas-salam, tabarakta ya Dhal-Jalali wal-Ikram.',
        translation: 'O Allah, You are Peace and from You comes all peace. Blessed are You, O Possessor of Majesty and Honour.',
        count: 1, source: 'Muslim',
      },
      {
        title: 'None worthy of worship but Allah',
        arabic: 'لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ، وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ، اللَّهُمَّ لَا مَانِعَ لِمَا أَعْطَيْتَ، وَلَا مُعْطِيَ لِمَا مَنَعْتَ، وَلَا يَنْفَعُ ذَا الْجَدِّ مِنْكَ الْجَدُّ',
        transliteration: 'La ilaha illallahu wahdahu la sharika lah, lahul-mulku wa lahul-hamdu, wa huwa ala kulli shay-in qadir. Allahumma la mani-a lima a-tayta, wa la mu-tiya lima mana-ta, wa la yanfa-u dhal-jaddi minkal-jadd.',
        translation: 'None has the right to be worshipped except Allah, alone, without partner. His is the dominion and His is the praise, and He is able to do all things. O Allah, none can withhold what You give, and none can give what You withhold, and the fortune of the fortunate avails nothing against You.',
        count: 1, source: 'Al-Bukhari, Muslim',
      },
      { title: 'SubhanAllah', arabic: 'سُبْحَانَ اللَّهِ', transliteration: 'Subhanallah.', translation: 'Glory be to Allah.', count: 33, source: 'Muslim' },
      { title: 'Alhamdulillah', arabic: 'الْحَمْدُ لِلَّهِ', transliteration: 'Alhamdulillah.', translation: 'All praise is for Allah.', count: 33, source: 'Muslim' },
      { title: 'Allahu Akbar', arabic: 'اللَّهُ أَكْبَرُ', transliteration: 'Allahu Akbar.', translation: 'Allah is the Greatest.', count: 33, source: 'Muslim' },
      {
        title: 'Completing the hundred',
        arabic: 'لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ، وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ',
        transliteration: 'La ilaha illallahu wahdahu la sharika lah, lahul-mulku wa lahul-hamdu, wa huwa ala kulli shay-in qadir.',
        translation: 'None has the right to be worshipped except Allah, alone, without partner. His is the dominion and His is the praise, and He is able to do all things.',
        count: 1, source: 'Muslim',
      },
      AYAT_AL_KURSI,
      { ...IKHLAS, count: 1 }, { ...FALAQ, count: 1 }, { ...NAS, count: 1 },
      {
        title: 'Help me to remember You',
        arabic: 'اللَّهُمَّ أَعِنِّي عَلَى ذِكْرِكَ، وَشُكْرِكَ، وَحُسْنِ عِبَادَتِكَ',
        transliteration: 'Allahumma a-inni ala dhikrika, wa shukrika, wa husni ibadatik.',
        translation: 'O Allah, help me to remember You, thank You, and worship You excellently.',
        count: 1, source: 'Abu Dawud, An-Nasa’i',
      },
    ],
  },
  {
    id: 'sleep', title: 'Before sleep', subtitle: 'Remembrances for the night',
    icon: 'moon.zzz.fill',
    items: [
      {
        title: 'In Your name I die and live',
        arabic: 'بِاسْمِكَ اللَّهُمَّ أَمُوتُ وَأَحْيَا',
        transliteration: 'Bismika Allahumma amutu wa ahya.',
        translation: 'In Your name, O Allah, I die and I live.',
        count: 1, source: 'Al-Bukhari',
      },
      AYAT_AL_KURSI, IKHLAS, FALAQ, NAS,
      {
        title: 'Protect me from Your punishment',
        arabic: 'اللَّهُمَّ قِنِي عَذَابَكَ يَوْمَ تَبْعَثُ عِبَادَكَ',
        transliteration: 'Allahumma qini adhabaka yawma tab-athu ibadak.',
        translation: 'O Allah, protect me from Your punishment on the Day You resurrect Your servants.',
        count: 3, source: 'Abu Dawud, At-Tirmidhi',
      },
      {
        title: 'I submit myself to You',
        arabic: 'اللَّهُمَّ أَسْلَمْتُ نَفْسِي إِلَيْكَ، وَفَوَّضْتُ أَمْرِي إِلَيْكَ، وَوَجَّهْتُ وَجْهِي إِلَيْكَ، وَأَلْجَأْتُ ظَهْرِي إِلَيْكَ، رَغْبَةً وَرَهْبَةً إِلَيْكَ، لَا مَلْجَأَ وَلَا مَنْجَا مِنْكَ إِلَّا إِلَيْكَ، آمَنْتُ بِكِتَابِكَ الَّذِي أَنْزَلْتَ، وَبِنَبِيِّكَ الَّذِي أَرْسَلْتَ',
        transliteration: 'Allahumma aslamtu nafsi ilayka, wa fawwadtu amri ilayka, wa wajjahtu wajhi ilayka, wa alja-tu dhahri ilayka, raghbatan wa rahbatan ilayka, la malja-a wa la manja minka illa ilayka. Amantu bi-kitabikal-ladhi anzalta, wa bi-nabiyyikal-ladhi arsalta.',
        translation: 'O Allah, I submit myself to You, entrust my affair to You, turn my face to You, and lean my back upon You, in hope and fear of You. There is no refuge and no escape from You except to You. I believe in Your Book which You revealed and in Your Prophet whom You sent.',
        count: 1, source: 'Al-Bukhari, Muslim',
      },
      {
        title: 'Lord of the heavens and the earth',
        arabic: 'اللَّهُمَّ رَبَّ السَّمَاوَاتِ السَّبْعِ، وَرَبَّ الْعَرْشِ الْعَظِيمِ، رَبَّنَا وَرَبَّ كُلِّ شَيْءٍ، فَالِقَ الْحَبِّ وَالنَّوَى، وَمُنْزِلَ التَّوْرَاةِ وَالْإِنْجِيلِ وَالْفُرْقَانِ، أَعُوذُ بِكَ مِنْ شَرِّ كُلِّ شَيْءٍ أَنْتَ آخِذٌ بِنَاصِيَتِهِ، اللَّهُمَّ أَنْتَ الْأَوَّلُ فَلَيْسَ قَبْلَكَ شَيْءٌ، وَأَنْتَ الْآخِرُ فَلَيْسَ بَعْدَكَ شَيْءٌ، وَأَنْتَ الظَّاهِرُ فَلَيْسَ فَوْقَكَ شَيْءٌ، وَأَنْتَ الْبَاطِنُ فَلَيْسَ دُونَكَ شَيْءٌ، اقْضِ عَنَّا الدَّيْنَ وَأَغْنِنَا مِنَ الْفَقْرِ',
        transliteration: 'Allahumma Rabbas-samawatis-sab-i, wa Rabbal-arshil-azim, Rabbana wa Rabba kulli shay, faliqal-habbi wan-nawa, wa munzil-at-Tawrati wal-Injili wal-Furqan, a-udhu bika min sharri kulli shay-in Anta akhidhun bi-nasiyatih. Allahumma Antal-Awwalu fa-laysa qablaka shay, wa Antal-Akhiru fa-laysa ba-daka shay, wa Antadh-Dhahiru fa-laysa fawqaka shay, wa Antal-Batinu fa-laysa dunaka shay, iqdi annad-dayna wa aghnina minal-faqr.',
        translation: 'O Allah, Lord of the seven heavens and Lord of the Magnificent Throne, our Lord and Lord of all things, Splitter of the grain and the seed, Revealer of the Torah, the Gospel and the Criterion: I seek refuge in You from the evil of everything You hold by its forelock. O Allah, You are the First, nothing is before You; You are the Last, nothing is after You; You are the Most High, nothing is above You; You are the Most Near, nothing is nearer than You. Settle our debts and enrich us against poverty.',
        count: 1, source: 'Muslim',
      },
      { title: 'SubhanAllah', arabic: 'سُبْحَانَ اللَّهِ', transliteration: 'Subhanallah.', translation: 'Glory be to Allah.', count: 33, source: 'Al-Bukhari, Muslim' },
      { title: 'Alhamdulillah', arabic: 'الْحَمْدُ لِلَّهِ', transliteration: 'Alhamdulillah.', translation: 'All praise is for Allah.', count: 33, source: 'Al-Bukhari, Muslim' },
      { title: 'Allahu Akbar', arabic: 'اللَّهُ أَكْبَرُ', transliteration: 'Allahu Akbar.', translation: 'Allah is the Greatest.', count: 34, source: 'Al-Bukhari, Muslim' },
    ],
  },
  {
    id: 'waking', title: 'On waking', subtitle: 'The first words of the day',
    icon: 'sun.horizon.fill',
    items: [
      {
        title: 'Praise to the One who gave us life',
        arabic: 'الْحَمْدُ لِلَّهِ الَّذِي أَحْيَانَا بَعْدَ مَا أَمَاتَنَا، وَإِلَيْهِ النُّشُورُ',
        transliteration: 'Alhamdulillahil-ladhi ahyana ba-da ma amatana, wa ilayhin-nushur.',
        translation: 'All praise is for Allah who gave us life after He caused us to die, and to Him is the resurrection.',
        count: 1, source: 'Al-Bukhari',
      },
      {
        title: 'Waking in the night',
        arabic: 'لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ، وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ، الْحَمْدُ لِلَّهِ، وَسُبْحَانَ اللَّهِ، وَلَا إِلَهَ إِلَّا اللَّهُ، وَاللَّهُ أَكْبَرُ، وَلَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ',
        transliteration: 'La ilaha illallahu wahdahu la sharika lah, lahul-mulku wa lahul-hamdu, wa huwa ala kulli shay-in qadir. Alhamdulillah, wa Subhanallah, wa la ilaha illallah, wallahu Akbar, wa la hawla wa la quwwata illa billah.',
        translation: 'None has the right to be worshipped except Allah, alone, without partner. His is the dominion and His is the praise, and He is able to do all things. All praise is for Allah, glory be to Allah, none has the right to be worshipped except Allah, Allah is the Greatest, and there is no might nor power except with Allah.',
        count: 1, source: 'Al-Bukhari',
      },
      {
        title: 'Then ask: O Allah, forgive me',
        arabic: 'اللَّهُمَّ اغْفِرْ لِي',
        transliteration: 'Allahummaghfir li.',
        translation: 'O Allah, forgive me. (Said after the remembrance above when waking at night; whatever you then ask for is answered.)',
        count: 1, source: 'Al-Bukhari',
      },
      {
        title: 'Praise for returning my soul',
        arabic: 'الْحَمْدُ لِلَّهِ الَّذِي عَافَانِي فِي جَسَدِي، وَرَدَّ عَلَيَّ رُوحِي، وَأَذِنَ لِي بِذِكْرِهِ',
        transliteration: 'Alhamdulillahil-ladhi afani fi jasadi, wa radda alayya ruhi, wa adhina li bi-dhikrih.',
        translation: 'All praise is for Allah who restored health to my body, returned my soul to me, and permitted me to remember Him.',
        count: 1, source: 'At-Tirmidhi',
      },
    ],
  },
  {
    id: 'home', title: 'Home', subtitle: 'Entering and leaving the house',
    icon: 'house.fill',
    items: [
      {
        title: 'Entering the home',
        arabic: 'بِسْمِ اللَّهِ وَلَجْنَا، وَبِسْمِ اللَّهِ خَرَجْنَا، وَعَلَى رَبِّنَا تَوَكَّلْنَا',
        transliteration: 'Bismillahi walajna, wa bismillahi kharajna, wa ala Rabbina tawakkalna.',
        translation: 'In the name of Allah we enter, in the name of Allah we leave, and upon our Lord we rely. (Then greet your family with salam.)',
        count: 1, source: 'Abu Dawud',
      },
      {
        title: 'Leaving the home',
        arabic: 'بِسْمِ اللَّهِ، تَوَكَّلْتُ عَلَى اللَّهِ، وَلَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ',
        transliteration: 'Bismillahi, tawakkaltu alallah, wa la hawla wa la quwwata illa billah.',
        translation: 'In the name of Allah, I place my trust in Allah, and there is no might nor power except with Allah.',
        count: 1, source: 'Abu Dawud, At-Tirmidhi',
      },
      {
        title: 'Seeking refuge from misguidance',
        arabic: 'اللَّهُمَّ إِنِّي أَعُوذُ بِكَ أَنْ أَضِلَّ أَوْ أُضَلَّ، أَوْ أَزِلَّ أَوْ أُزَلَّ، أَوْ أَظْلِمَ أَوْ أُظْلَمَ، أَوْ أَجْهَلَ أَوْ يُجْهَلَ عَلَيَّ',
        transliteration: 'Allahumma inni a-udhu bika an adilla aw udall, aw azilla aw uzall, aw adhlima aw udhlam, aw ajhala aw yujhala alayya.',
        translation: 'O Allah, I seek refuge in You from going astray or being led astray, from slipping or being made to slip, from wronging or being wronged, and from behaving ignorantly or being treated ignorantly.',
        count: 1, source: 'Abu Dawud, At-Tirmidhi, Ibn Majah',
      },
    ],
  },
  {
    id: 'masjid', title: 'Masjid & adhan', subtitle: 'Going to, entering and leaving the mosque',
    icon: 'building.columns.fill',
    items: [
      {
        title: 'Going to the masjid',
        arabic: 'اللَّهُمَّ اجْعَلْ فِي قَلْبِي نُورًا، وَفِي لِسَانِي نُورًا، وَاجْعَلْ فِي سَمْعِي نُورًا، وَاجْعَلْ فِي بَصَرِي نُورًا، وَاجْعَلْ مِنْ خَلْفِي نُورًا، وَمِنْ أَمَامِي نُورًا، وَاجْعَلْ مِنْ فَوْقِي نُورًا، وَمِنْ تَحْتِي نُورًا، اللَّهُمَّ أَعْطِنِي نُورًا',
        transliteration: 'Allahumma-j-al fi qalbi nuran, wa fi lisani nuran, wa-j-al fi sam-i nuran, wa-j-al fi basari nuran, wa-j-al min khalfi nuran, wa min amami nuran, wa-j-al min fawqi nuran, wa min tahti nuran. Allahumma a-tini nura.',
        translation: 'O Allah, place light in my heart, light on my tongue, light in my hearing, light in my sight, light behind me, light before me, light above me and light beneath me. O Allah, give me light.',
        count: 1, source: 'Muslim',
      },
      {
        title: 'Entering the masjid',
        arabic: 'أَعُوذُ بِاللَّهِ الْعَظِيمِ، وَبِوَجْهِهِ الْكَرِيمِ، وَسُلْطَانِهِ الْقَدِيمِ، مِنَ الشَّيْطَانِ الرَّجِيمِ',
        transliteration: 'A-udhu billahil-azim, wa bi-wajhihil-karim, wa sultanihil-qadim, minash-shaytanir-rajim.',
        translation: 'I seek refuge in Allah the Magnificent, in His Noble Face and in His eternal authority, from the accursed Shaytan.',
        count: 1, source: 'Abu Dawud',
      },
      {
        title: 'Open for me the doors of Your mercy',
        arabic: 'بِسْمِ اللَّهِ، وَالصَّلَاةُ وَالسَّلَامُ عَلَى رَسُولِ اللَّهِ، اللَّهُمَّ افْتَحْ لِي أَبْوَابَ رَحْمَتِكَ',
        transliteration: 'Bismillahi, was-salatu was-salamu ala Rasulillah. Allahumma-ftah li abwaba rahmatik.',
        translation: 'In the name of Allah, and blessings and peace upon the Messenger of Allah. O Allah, open for me the doors of Your mercy.',
        count: 1, source: 'Muslim, Ibn Majah',
      },
      {
        title: 'Leaving the masjid',
        arabic: 'بِسْمِ اللَّهِ، وَالصَّلَاةُ وَالسَّلَامُ عَلَى رَسُولِ اللَّهِ، اللَّهُمَّ إِنِّي أَسْأَلُكَ مِنْ فَضْلِكَ',
        transliteration: 'Bismillahi, was-salatu was-salamu ala Rasulillah. Allahumma inni as-aluka min fadlik.',
        translation: 'In the name of Allah, and blessings and peace upon the Messenger of Allah. O Allah, I ask You of Your bounty.',
        count: 1, source: 'Muslim, Ibn Majah',
      },
      {
        title: 'After the adhan',
        arabic: 'اللَّهُمَّ رَبَّ هَذِهِ الدَّعْوَةِ التَّامَّةِ، وَالصَّلَاةِ الْقَائِمَةِ، آتِ مُحَمَّدًا الْوَسِيلَةَ وَالْفَضِيلَةَ، وَابْعَثْهُ مَقَامًا مَحْمُودًا الَّذِي وَعَدْتَهُ',
        transliteration: 'Allahumma Rabba hadhihid-da-watit-tammah, was-salatil-qa-imah, ati Muhammadanil-wasilata wal-fadilah, wab-athhu maqaman mahmudanil-ladhi wa-adtah.',
        translation: 'O Allah, Lord of this perfect call and the prayer to be established, grant Muhammad the Wasilah and excellence, and raise him to the praised station You have promised him.',
        count: 1, source: 'Al-Bukhari',
      },
    ],
  },
  {
    id: 'travel', title: 'Travel', subtitle: 'Setting out, stopping and returning',
    icon: 'airplane',
    items: [
      {
        title: 'Setting out on a journey',
        arabic: 'اللَّهُ أَكْبَرُ، اللَّهُ أَكْبَرُ، اللَّهُ أَكْبَرُ، سُبْحَانَ الَّذِي سَخَّرَ لَنَا هَذَا وَمَا كُنَّا لَهُ مُقْرِنِينَ، وَإِنَّا إِلَى رَبِّنَا لَمُنْقَلِبُونَ، اللَّهُمَّ إِنَّا نَسْأَلُكَ فِي سَفَرِنَا هَذَا الْبِرَّ وَالتَّقْوَى، وَمِنَ الْعَمَلِ مَا تَرْضَى، اللَّهُمَّ هَوِّنْ عَلَيْنَا سَفَرَنَا هَذَا، وَاطْوِ عَنَّا بُعْدَهُ، اللَّهُمَّ أَنْتَ الصَّاحِبُ فِي السَّفَرِ، وَالْخَلِيفَةُ فِي الْأَهْلِ',
        transliteration: 'Allahu Akbar, Allahu Akbar, Allahu Akbar. Subhanal-ladhi sakhkhara lana hadha wa ma kunna lahu muqrinin, wa inna ila Rabbina la-munqalibun. Allahumma inna nas-aluka fi safarina hadhal-birra wat-taqwa, wa minal-amali ma tarda. Allahumma hawwin alayna safarana hadha, watwi anna bu-dah. Allahumma Antas-sahibu fis-safar, wal-khalifatu fil-ahl.',
        translation: 'Allah is the Greatest (three times). Glory be to the One who has subjected this to us, and we could never have done so ourselves; and surely to our Lord we shall return. O Allah, we ask You in this journey of ours for righteousness and God-consciousness, and deeds that please You. O Allah, make this journey easy for us and shorten its distance. O Allah, You are the Companion on the journey and the Guardian of those left behind.',
        count: 1, source: 'Muslim',
      },
      {
        title: 'Stopping at a place',
        arabic: 'أَعُوذُ بِكَلِمَاتِ اللَّهِ التَّامَّاتِ مِنْ شَرِّ مَا خَلَقَ',
        transliteration: 'A-udhu bi-kalimatillahit-tammati min sharri ma khalaq.',
        translation: 'I seek refuge in the perfect words of Allah from the evil of what He has created.',
        count: 1, source: 'Muslim',
      },
      {
        title: 'Returning from a journey',
        arabic: 'آيِبُونَ، تَائِبُونَ، عَابِدُونَ، لِرَبِّنَا حَامِدُونَ',
        transliteration: 'Ayibuna, ta-ibuna, abiduna, li-Rabbina hamidun.',
        translation: 'We return, repenting, worshipping, and praising our Lord.',
        count: 1, source: 'Muslim',
      },
      {
        title: 'For the one travelling, from those staying',
        arabic: 'أَسْتَوْدِعُ اللَّهَ دِينَكَ، وَأَمَانَتَكَ، وَخَوَاتِيمَ عَمَلِكَ',
        transliteration: 'Astawdi-ullaha dinaka, wa amanataka, wa khawatima amalik.',
        translation: 'I entrust to Allah your religion, your trust, and the final outcome of your deeds.',
        count: 1, source: 'At-Tirmidhi',
      },
    ],
  },
  {
    id: 'food', title: 'Food & drink', subtitle: 'Before and after eating',
    icon: 'fork.knife',
    items: [
      {
        title: 'Before eating',
        arabic: 'بِسْمِ اللَّهِ',
        transliteration: 'Bismillah.',
        translation: 'In the name of Allah.',
        count: 1, source: 'Al-Bukhari, Muslim',
      },
      {
        title: 'If you forget at the start',
        arabic: 'بِسْمِ اللَّهِ فِي أَوَّلِهِ وَآخِرِهِ',
        transliteration: 'Bismillahi fi awwalihi wa akhirih.',
        translation: 'In the name of Allah, at its beginning and at its end.',
        count: 1, source: 'Abu Dawud, At-Tirmidhi',
      },
      {
        title: 'After eating',
        arabic: 'الْحَمْدُ لِلَّهِ الَّذِي أَطْعَمَنِي هَذَا، وَرَزَقَنِيهِ، مِنْ غَيْرِ حَوْلٍ مِنِّي وَلَا قُوَّةٍ',
        transliteration: 'Alhamdulillahil-ladhi at-amani hadha, wa razaqanihi, min ghayri hawlin minni wa la quwwah.',
        translation: 'All praise is for Allah who fed me this and provided it for me, with no might or power from me.',
        count: 1, source: 'Abu Dawud, At-Tirmidhi, Ibn Majah',
      },
      {
        title: 'Praise for food and drink',
        arabic: 'الْحَمْدُ لِلَّهِ الَّذِي أَطْعَمَنَا، وَسَقَانَا، وَجَعَلَنَا مُسْلِمِينَ',
        transliteration: 'Alhamdulillahil-ladhi at-amana, wa saqana, wa ja-alana muslimin.',
        translation: 'All praise is for Allah who fed us, gave us drink, and made us Muslims.',
        count: 1, source: 'Abu Dawud, At-Tirmidhi',
      },
      {
        title: 'For the host',
        arabic: 'اللَّهُمَّ بَارِكْ لَهُمْ فِيمَا رَزَقْتَهُمْ، وَاغْفِرْ لَهُمْ وَارْحَمْهُمْ',
        transliteration: 'Allahumma barik lahum fima razaqtahum, waghfir lahum warhamhum.',
        translation: 'O Allah, bless them in what You have provided them, forgive them and have mercy on them.',
        count: 1, source: 'Muslim',
      },
      {
        title: 'Breaking the fast',
        arabic: 'ذَهَبَ الظَّمَأُ، وَابْتَلَّتِ الْعُرُوقُ، وَثَبَتَ الْأَجْرُ إِنْ شَاءَ اللَّهُ',
        transliteration: 'Dhahabadh-dhama-u, wabtallatil-uruq, wa thabatal-ajru in sha Allah.',
        translation: 'The thirst is gone, the veins are moistened, and the reward is confirmed, if Allah wills.',
        count: 1, source: 'Abu Dawud',
      },
    ],
  },
  {
    id: 'distress', title: 'Distress & anxiety', subtitle: 'When the heart is heavy',
    icon: 'heart.fill',
    items: [
      {
        title: 'In times of distress',
        arabic: 'لَا إِلَهَ إِلَّا اللَّهُ الْعَظِيمُ الْحَلِيمُ، لَا إِلَهَ إِلَّا اللَّهُ رَبُّ الْعَرْشِ الْعَظِيمِ، لَا إِلَهَ إِلَّا اللَّهُ رَبُّ السَّمَاوَاتِ وَرَبُّ الْأَرْضِ وَرَبُّ الْعَرْشِ الْكَرِيمِ',
        transliteration: 'La ilaha illallahul-Azimul-Halim, la ilaha illallahu Rabbul-arshil-azim, la ilaha illallahu Rabbus-samawati wa Rabbul-ardi wa Rabbul-arshil-karim.',
        translation: 'None has the right to be worshipped except Allah, the Most Great, the Most Forbearing. None has the right to be worshipped except Allah, Lord of the Magnificent Throne. None has the right to be worshipped except Allah, Lord of the heavens, Lord of the earth and Lord of the Noble Throne.',
        count: 1, source: 'Al-Bukhari, Muslim',
      },
      {
        title: 'Against anxiety and grief',
        arabic: 'اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْهَمِّ وَالْحَزَنِ، وَالْعَجْزِ وَالْكَسَلِ، وَالْبُخْلِ وَالْجُبْنِ، وَضَلَعِ الدَّيْنِ، وَغَلَبَةِ الرِّجَالِ',
        transliteration: 'Allahumma inni a-udhu bika minal-hammi wal-hazan, wal-ajzi wal-kasal, wal-bukhli wal-jubn, wa dala-id-dayn, wa ghalabatir-rijal.',
        translation: 'O Allah, I seek refuge in You from anxiety and grief, from incapacity and laziness, from miserliness and cowardice, from the burden of debt and from being overcome by men.',
        count: 1, source: 'Al-Bukhari',
      },
      {
        title: 'Allah is enough for us',
        arabic: 'حَسْبُنَا اللَّهُ وَنِعْمَ الْوَكِيلُ',
        transliteration: 'Hasbunallahu wa ni-mal-wakil.',
        translation: 'Allah is sufficient for us, and He is the best Disposer of affairs.',
        count: 1, source: 'Quran 3:173 · Al-Bukhari',
      },
      {
        title: 'The dua of Yunus (peace be upon him)',
        arabic: 'لَا إِلَهَ إِلَّا أَنْتَ سُبْحَانَكَ، إِنِّي كُنْتُ مِنَ الظَّالِمِينَ',
        transliteration: 'La ilaha illa Anta, subhanaka, inni kuntu minadh-dhalimin.',
        translation: 'There is no god but You; glory be to You. Indeed, I have been of the wrongdoers.',
        count: 1, source: 'Quran 21:87 · At-Tirmidhi',
      },
      {
        title: 'O Ever-Living, O Sustainer',
        arabic: 'يَا حَيُّ يَا قَيُّومُ، بِرَحْمَتِكَ أَسْتَغِيثُ، أَصْلِحْ لِي شَأْنِي كُلَّهُ، وَلَا تَكِلْنِي إِلَى نَفْسِي طَرْفَةَ عَيْنٍ',
        transliteration: 'Ya Hayyu ya Qayyum, bi-rahmatika astaghith, aslih li sha-ni kullah, wa la takilni ila nafsi tarfata ayn.',
        translation: 'O Ever-Living, O Sustainer of all, by Your mercy I seek help: set right all of my affairs, and do not leave me to myself even for the blink of an eye.',
        count: 1, source: 'An-Nasa’i, Al-Hakim',
      },
      {
        title: 'I hope for Your mercy',
        arabic: 'اللَّهُمَّ رَحْمَتَكَ أَرْجُو، فَلَا تَكِلْنِي إِلَى نَفْسِي طَرْفَةَ عَيْنٍ، وَأَصْلِحْ لِي شَأْنِي كُلَّهُ، لَا إِلَهَ إِلَّا أَنْتَ',
        transliteration: 'Allahumma rahmataka arju, fa-la takilni ila nafsi tarfata ayn, wa aslih li sha-ni kullah, la ilaha illa Anta.',
        translation: 'O Allah, I hope for Your mercy, so do not leave me to myself even for the blink of an eye, and set right all of my affairs. There is none worthy of worship but You.',
        count: 1, source: 'Abu Dawud, Ahmad',
      },
    ],
  },
  {
    id: 'illness', title: 'Illness & protection', subtitle: 'Ruqyah and seeking healing',
    icon: 'cross.case.fill',
    items: [
      {
        title: 'Lord of mankind, remove the harm',
        arabic: 'اللَّهُمَّ رَبَّ النَّاسِ، أَذْهِبِ الْبَأْسَ، اشْفِ أَنْتَ الشَّافِي، لَا شِفَاءَ إِلَّا شِفَاؤُكَ، شِفَاءً لَا يُغَادِرُ سَقَمًا',
        transliteration: 'Allahumma Rabban-nas, adh-hibil-ba-s, ishfi Antash-Shafi, la shifa-a illa shifa-uk, shifa-an la yughadiru saqama.',
        translation: 'O Allah, Lord of mankind, remove the harm and heal — You are the Healer; there is no healing except Your healing, a healing that leaves no illness behind.',
        count: 1, source: 'Al-Bukhari, Muslim',
      },
      {
        title: 'Visiting the sick',
        arabic: 'أَسْأَلُ اللَّهَ الْعَظِيمَ، رَبَّ الْعَرْشِ الْعَظِيمِ، أَنْ يَشْفِيَكَ',
        transliteration: 'As-alullahal-Azim, Rabbal-arshil-azim, an yashfiyak.',
        translation: 'I ask Allah the Magnificent, Lord of the Magnificent Throne, to heal you.',
        count: 7, source: 'Abu Dawud, At-Tirmidhi',
      },
      {
        title: 'In the name of Allah I perform ruqyah',
        arabic: 'بِسْمِ اللَّهِ أَرْقِيكَ، مِنْ كُلِّ شَيْءٍ يُؤْذِيكَ، مِنْ شَرِّ كُلِّ نَفْسٍ أَوْ عَيْنِ حَاسِدٍ، اللَّهُ يَشْفِيكَ، بِسْمِ اللَّهِ أَرْقِيكَ',
        transliteration: 'Bismillahi arqik, min kulli shay-in yu-dhik, min sharri kulli nafsin aw ayni hasid, Allahu yashfik, bismillahi arqik.',
        translation: 'In the name of Allah I perform ruqyah for you, from everything that harms you, from the evil of every soul or envious eye. May Allah heal you; in the name of Allah I perform ruqyah for you.',
        count: 1, source: 'Muslim',
      },
      {
        title: 'Hand on the place of pain',
        arabic: 'بِسْمِ اللَّهِ',
        transliteration: 'Bismillah.',
        translation: 'In the name of Allah. (Place your hand where it hurts and say this three times, then the refuge below seven times.)',
        count: 3, source: 'Muslim',
      },
      {
        title: 'Refuge from the pain I feel',
        arabic: 'أَعُوذُ بِاللَّهِ وَقُدْرَتِهِ مِنْ شَرِّ مَا أَجِدُ وَأُحَاذِرُ',
        transliteration: 'A-udhu billahi wa qudratihi min sharri ma ajidu wa uhadhir.',
        translation: 'I seek refuge in Allah and His power from the evil of what I feel and what I fear.',
        count: 7, source: 'Muslim',
      },
    ],
  },
  {
    id: 'istighfar', title: 'Istighfar & salawat', subtitle: 'Forgiveness and blessings on the Prophet ﷺ',
    icon: 'leaf.fill',
    items: [
      {
        title: 'Seeking forgiveness',
        arabic: 'أَسْتَغْفِرُ اللَّهَ وَأَتُوبُ إِلَيْهِ',
        transliteration: 'Astaghfirullaha wa atubu ilayh.',
        translation: 'I seek Allah’s forgiveness and I repent to Him.',
        count: 100, source: 'Al-Bukhari',
      },
      SAYYIDUL_ISTIGHFAR,
      {
        title: 'Blessings on the Prophet ﷺ',
        arabic: 'اللَّهُمَّ صَلِّ وَسَلِّمْ عَلَى نَبِيِّنَا مُحَمَّدٍ',
        transliteration: 'Allahumma salli wa sallim ala nabiyyina Muhammad.',
        translation: 'O Allah, send blessings and peace upon our Prophet Muhammad.',
        count: 10, source: 'Muslim',
      },
      {
        title: 'The Ibrahimiyyah',
        arabic: 'اللَّهُمَّ صَلِّ عَلَى مُحَمَّدٍ وَعَلَى آلِ مُحَمَّدٍ، كَمَا صَلَّيْتَ عَلَى إِبْرَاهِيمَ وَعَلَى آلِ إِبْرَاهِيمَ، إِنَّكَ حَمِيدٌ مَجِيدٌ، اللَّهُمَّ بَارِكْ عَلَى مُحَمَّدٍ وَعَلَى آلِ مُحَمَّدٍ، كَمَا بَارَكْتَ عَلَى إِبْرَاهِيمَ وَعَلَى آلِ إِبْرَاهِيمَ، إِنَّكَ حَمِيدٌ مَجِيدٌ',
        transliteration: 'Allahumma salli ala Muhammadin wa ala ali Muhammad, kama sallayta ala Ibrahima wa ala ali Ibrahim, innaka Hamidun Majid. Allahumma barik ala Muhammadin wa ala ali Muhammad, kama barakta ala Ibrahima wa ala ali Ibrahim, innaka Hamidun Majid.',
        translation: 'O Allah, send blessings upon Muhammad and the family of Muhammad, as You sent blessings upon Ibrahim and the family of Ibrahim; You are Praiseworthy, Glorious. O Allah, bless Muhammad and the family of Muhammad, as You blessed Ibrahim and the family of Ibrahim; You are Praiseworthy, Glorious.',
        count: 1, source: 'Al-Bukhari, Muslim',
      },
      {
        title: 'Two light phrases, heavy on the scale',
        arabic: 'سُبْحَانَ اللَّهِ وَبِحَمْدِهِ، سُبْحَانَ اللَّهِ الْعَظِيمِ',
        transliteration: 'Subhanallahi wa bihamdihi, Subhanallahil-azim.',
        translation: 'Glory is to Allah and praise is to Him; glory is to Allah, the Most Great.',
        count: 100, source: 'Al-Bukhari, Muslim',
      },
      {
        title: 'A treasure of Paradise',
        arabic: 'لَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ',
        transliteration: 'La hawla wa la quwwata illa billah.',
        translation: 'There is no might nor power except with Allah.',
        count: 100, source: 'Al-Bukhari, Muslim',
      },
    ],
  },
  {
    id: 'general', title: 'General duas', subtitle: 'For every day and every need',
    icon: 'sparkles',
    items: [
      {
        title: 'Good in this world and the next',
        arabic: 'رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ',
        transliteration: 'Rabbana atina fid-dunya hasanatan wa fil-akhirati hasanatan wa qina adhaban-nar.',
        translation: 'Our Lord, give us good in this world and good in the Hereafter, and shield us from the punishment of the Fire.',
        count: 1, source: 'Quran 2:201',
      },
      {
        title: 'Pardon and well-being',
        arabic: 'اللَّهُمَّ إِنِّي أَسْأَلُكَ الْعَفْوَ وَالْعَافِيَةَ فِي الدُّنْيَا وَالْآخِرَةِ',
        transliteration: 'Allahumma inni as-alukal-afwa wal-afiyata fid-dunya wal-akhirah.',
        translation: 'O Allah, I ask You for pardon and well-being in this world and the Hereafter.',
        count: 1, source: 'Abu Dawud',
      },
      {
        title: 'Keep my heart firm',
        arabic: 'يَا مُقَلِّبَ الْقُلُوبِ ثَبِّتْ قَلْبِي عَلَى دِينِكَ',
        transliteration: 'Ya muqallibal-qulubi thabbit qalbi ala dinik.',
        translation: 'O Turner of hearts, keep my heart firm upon Your religion.',
        count: 1, source: 'At-Tirmidhi',
      },
      {
        title: 'The dua of Laylatul Qadr',
        arabic: 'اللَّهُمَّ إِنَّكَ عَفُوٌّ تُحِبُّ الْعَفْوَ فَاعْفُ عَنِّي',
        transliteration: 'Allahumma innaka Afuwwun tuhibbul-afwa fa-fu anni.',
        translation: 'O Allah, You are Pardoning and You love pardon, so pardon me.',
        count: 1, source: 'At-Tirmidhi',
      },
      {
        title: 'Help me to remember You',
        arabic: 'اللَّهُمَّ أَعِنِّي عَلَى ذِكْرِكَ، وَشُكْرِكَ، وَحُسْنِ عِبَادَتِكَ',
        transliteration: 'Allahumma a-inni ala dhikrika, wa shukrika, wa husni ibadatik.',
        translation: 'O Allah, help me to remember You, thank You, and worship You excellently.',
        count: 1, source: 'Abu Dawud, An-Nasa’i',
      },
      {
        title: 'For parents',
        arabic: 'رَبِّ ارْحَمْهُمَا كَمَا رَبَّيَانِي صَغِيرًا',
        transliteration: 'Rabbir-hamhuma kama rabbayani saghira.',
        translation: 'My Lord, have mercy on them as they raised me when I was small.',
        count: 1, source: 'Quran 17:24',
      },
      {
        title: 'Wearing new clothes',
        arabic: 'الْحَمْدُ لِلَّهِ الَّذِي كَسَانِي هَذَا وَرَزَقَنِيهِ مِنْ غَيْرِ حَوْلٍ مِنِّي وَلَا قُوَّةٍ',
        transliteration: 'Alhamdu lillahilladhi kasani hadha wa razaqanihi min ghayri hawlin minni wa la quwwah.',
        translation: 'All praise is for Allah who has clothed me with this and provided it for me, with no power or strength from myself.',
        count: 1, source: 'Abu Dawud, At-Tirmidhi, Ibn Majah',
      },
      {
        title: 'Expand my chest',
        arabic: 'رَبِّ اشْرَحْ لِي صَدْرِي، وَيَسِّرْ لِي أَمْرِي',
        transliteration: 'Rabbish-rah li sadri, wa yassir li amri.',
        translation: 'My Lord, expand for me my chest and ease for me my task.',
        count: 1, source: 'Quran 20:25–26',
      },
    ],
  },
  {
    id: 'family', title: 'Family & children', subtitle: 'For parents, spouse and little ones',
    icon: 'person.2.fill',
    items: [
      {
        title: 'For parents',
        arabic: 'رَّبِّ ارْحَمْهُمَا كَمَا رَبَّيَانِي صَغِيرًا',
        transliteration: 'Rabbir-hamhuma kama rabbayani saghira.',
        translation: 'My Lord, have mercy on them as they raised me when I was small.',
        count: 1, source: 'Quran 17:24',
      },
      {
        title: 'Coolness of our eyes',
        arabic: 'رَبَّنَا هَبْ لَنَا مِنْ أَزْوَاجِنَا وَذُرِّيَّاتِنَا قُرَّةَ أَعْيُنٍ وَاجْعَلْنَا لِلْمُتَّقِينَ إِمَامًا',
        transliteration: 'Rabbana hab lana min azwajina wa dhurriyyatina qurrata a-yunin waj-alna lil-muttaqina imama.',
        translation: 'Our Lord, grant us from our spouses and offspring comfort to our eyes, and make us leaders of the righteous.',
        count: 1, source: 'Quran 25:74',
      },
      {
        title: 'Righteous offspring',
        arabic: 'رَبِّ هَبْ لِي مِن لَّدُنكَ ذُرِّيَّةً طَيِّبَةً ۖ إِنَّكَ سَمِيعُ الدُّعَاءِ',
        transliteration: 'Rabbi hab li min ladunka dhurriyyatan tayyibah, innaka Sami-ud-du-a.',
        translation: 'My Lord, grant me from Yourself a good offspring. Indeed, You are the Hearer of supplication.',
        count: 1, source: 'Quran 3:38',
      },
      {
        title: 'Keep us and our children in prayer',
        arabic: 'رَبِّ اجْعَلْنِي مُقِيمَ الصَّلَاةِ وَمِن ذُرِّيَّتِي ۚ رَبَّنَا وَتَقَبَّلْ دُعَاءِ',
        transliteration: 'Rabbij-alni muqimas-salati wa min dhurriyyati, Rabbana wa taqabbal du-a.',
        translation: 'My Lord, make me an establisher of prayer, and many from my descendants. Our Lord, accept my supplication.',
        count: 1, source: 'Quran 14:40',
      },
      {
        title: 'Forgive me and my parents',
        arabic: 'رَبَّنَا اغْفِرْ لِي وَلِوَالِدَيَّ وَلِلْمُؤْمِنِينَ يَوْمَ يَقُومُ الْحِسَابُ',
        transliteration: 'Rabbanagh-fir li wa liwalidayya wa lil-mu-minina yawma yaqumul-hisab.',
        translation: 'Our Lord, forgive me and my parents and the believers on the Day the account is established.',
        count: 1, source: 'Quran 14:41',
      },
      {
        title: 'Protection for children',
        arabic: 'أُعِيذُكُمَا بِكَلِمَاتِ اللَّهِ التَّامَّةِ مِنْ كُلِّ شَيْطَانٍ وَهَامَّةٍ، وَمِنْ كُلِّ عَيْنٍ لَامَّةٍ',
        transliteration: 'U-idhukuma bi-kalimatillahit-tammati min kulli shaytanin wa hammah, wa min kulli aynin lammah.',
        translation: 'I seek protection for you both in the perfect words of Allah from every devil and poisonous creature, and from every harmful eye. (The Prophet ﷺ would say this for Al-Hasan and Al-Husayn.)',
        count: 1, source: 'Al-Bukhari',
      },
    ],
  },
  {
    id: 'provision', title: 'Work & provision', subtitle: 'Halal rizq, debts and honest effort',
    icon: 'briefcase.fill',
    items: [
      {
        title: 'Enough of what You made halal',
        arabic: 'اللَّهُمَّ اكْفِنِي بِحَلَالِكَ عَنْ حَرَامِكَ، وَأَغْنِنِي بِفَضْلِكَ عَمَّنْ سِوَاكَ',
        transliteration: 'Allahummak-fini bi-halalika an haramik, wa aghnini bi-fadlika amman siwak.',
        translation: 'O Allah, suffice me with what You have made halal over what You have made haram, and enrich me by Your bounty over all besides You.',
        count: 1, source: 'At-Tirmidhi',
      },
      {
        title: 'Beneficial knowledge and good provision',
        arabic: 'اللَّهُمَّ إِنِّي أَسْأَلُكَ عِلْمًا نَافِعًا، وَرِزْقًا طَيِّبًا، وَعَمَلًا مُتَقَبَّلًا',
        transliteration: 'Allahumma inni as-aluka ilman nafi-an, wa rizqan tayyiban, wa amalan mutaqabbala.',
        translation: 'O Allah, I ask You for beneficial knowledge, good provision, and deeds that are accepted.',
        count: 1, source: 'Ibn Majah',
      },
      {
        title: 'Blessing in the early morning',
        arabic: 'اللَّهُمَّ بَارِكْ لِأُمَّتِي فِي بُكُورِهَا',
        transliteration: 'Allahumma barik li-ummati fi bukuriha.',
        translation: 'O Allah, bless my ummah in its early mornings.',
        count: 1, source: 'Abu Dawud, At-Tirmidhi, Ibn Majah',
      },
      {
        title: 'Against anxiety, laziness and debt',
        arabic: 'اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْهَمِّ وَالْحَزَنِ، وَالْعَجْزِ وَالْكَسَلِ، وَالْبُخْلِ وَالْجُبْنِ، وَضَلَعِ الدَّيْنِ وَغَلَبَةِ الرِّجَالِ',
        transliteration: 'Allahumma inni a-udhu bika minal-hammi wal-hazan, wal-ajzi wal-kasal, wal-bukhli wal-jubn, wa dala-id-dayni wa ghalabatir-rijal.',
        translation: 'O Allah, I seek refuge in You from anxiety and sorrow, weakness and laziness, miserliness and cowardice, the burden of debt and being overpowered by men.',
        count: 1, source: 'Al-Bukhari',
      },
      {
        title: 'Ease in every matter',
        arabic: 'اللَّهُمَّ لَا سَهْلَ إِلَّا مَا جَعَلْتَهُ سَهْلًا، وَأَنْتَ تَجْعَلُ الْحَزْنَ إِذَا شِئْتَ سَهْلًا',
        transliteration: 'Allahumma la sahla illa ma ja-altahu sahla, wa Anta taj-alul-hazna idha shi-ta sahla.',
        translation: 'O Allah, there is no ease except what You make easy, and You make the difficult easy if You wish.',
        count: 1, source: 'Ibn Hibban',
      },
      {
        title: 'Good of this world and the next',
        arabic: 'رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ',
        transliteration: 'Rabbana atina fid-dunya hasanatan wa fil-akhirati hasanatan wa qina adhaban-nar.',
        translation: 'Our Lord, give us good in this world and good in the Hereafter, and shield us from the punishment of the Fire.',
        count: 1, source: 'Quran 2:201',
      },
    ],
  },
  {
    id: 'gratitude', title: 'Gratitude', subtitle: 'Thanking Allah for every blessing',
    icon: 'gift.fill',
    items: [
      {
        title: 'All praise, always',
        arabic: 'الْحَمْدُ لِلَّهِ الَّذِي بِنِعْمَتِهِ تَتِمُّ الصَّالِحَاتُ',
        transliteration: 'Alhamdu lillahil-ladhi bi-ni-matihi tatimmus-salihat.',
        translation: 'All praise is for Allah, by whose blessing good deeds are completed.',
        count: 1, source: 'Ibn Majah',
      },
      {
        title: 'Help me to thank You',
        arabic: 'اللَّهُمَّ أَعِنِّي عَلَى ذِكْرِكَ وَشُكْرِكَ وَحُسْنِ عِبَادَتِكَ',
        transliteration: 'Allahumma a-inni ala dhikrika wa shukrika wa husni ibadatik.',
        translation: 'O Allah, help me to remember You, thank You, and worship You excellently.',
        count: 1, source: 'Abu Dawud, An-Nasa’i',
      },
      {
        title: 'Praise for food and drink',
        arabic: 'الْحَمْدُ لِلَّهِ الَّذِي أَطْعَمَنِي هَذَا وَرَزَقَنِيهِ مِنْ غَيْرِ حَوْلٍ مِنِّي وَلَا قُوَّةٍ',
        transliteration: 'Alhamdu lillahil-ladhi at-amani hadha wa razaqanihi min ghayri hawlin minni wa la quwwah.',
        translation: 'All praise is for Allah who fed me this and provided it for me, with no power or strength from myself.',
        count: 1, source: 'Abu Dawud, At-Tirmidhi, Ibn Majah',
      },
      {
        title: 'Contentment with what Allah gave',
        arabic: 'اللَّهُمَّ قَنِّعْنِي بِمَا رَزَقْتَنِي، وَبَارِكْ لِي فِيهِ، وَاخْلُفْ عَلَيَّ كُلَّ غَائِبَةٍ لِي بِخَيْرٍ',
        transliteration: 'Allahumma qanni-ni bima razaqtani, wa barik li fih, wakhluf alayya kulla gha-ibatin li bi-khayr.',
        translation: 'O Allah, make me content with what You have provided me, bless it for me, and replace every loss of mine with good.',
        count: 1, source: 'Al-Hakim',
      },
      {
        title: 'Two blessings people waste',
        arabic: 'اللَّهُمَّ إِنِّي أَسْأَلُكَ الْعَفْوَ وَالْعَافِيَةَ فِي الدِّينِ وَالدُّنْيَا وَالْأَهْلِ وَالْمَالِ',
        transliteration: 'Allahumma inni as-alukal-afwa wal-afiyata fid-dini wad-dunya wal-ahli wal-mal.',
        translation: 'O Allah, I ask You for pardon and well-being in my religion, my world, my family and my wealth.',
        count: 1, source: 'Abu Dawud, Ibn Majah',
      },
      {
        title: 'Glory and praise, a hundred times',
        arabic: 'سُبْحَانَ اللَّهِ وَبِحَمْدِهِ',
        transliteration: 'Subhanallahi wa bihamdihi.',
        translation: 'Glory is to Allah and praise is to Him.',
        count: 100, source: 'Al-Bukhari, Muslim',
      },
    ],
  },
];


const byId = (id: string): Dhikr[] =>
  ADHKAR_CATEGORIES.find(c => c.id === id)?.items ?? [];

/** Back-compat exports for older imports. */
export const MORNING = byId('morning');
export const EVENING = byId('evening');
export const DUAS = byId('general');
