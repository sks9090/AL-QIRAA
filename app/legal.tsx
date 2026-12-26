import React, { useEffect, useMemo, useState } from 'react';
import { Text } from '../src/TText';
import {
  ScrollView, StyleSheet, View,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '../src/store';
import { Card, ScreenSub, Segmented } from '../src/ui';
import { space, type as typeScale } from '../src/theme';

const PAGES: Record<string, { title: string; body: string }> = {
  privacy: {
    title: 'Privacy Policy',
    body: `Last updated: 26 December 2026

ALQIRAA is provided by Zakaria, free for the Muslim community. It contains no advertising, no paywall and no tracking. An account is entirely optional — every feature works fully without signing in.

What we collect: if you never sign in, we collect no personal data about you. Signed out, nothing about you is stored by us. The app only makes the content requests described below, and your precise location is never sent to us or used for tracking. There is no advertising, no analytics and no third-party tracking in the app.

Optional account: if you choose to sign in, we store your email address, the phone number if you choose to add one at sign-up, and the data you choose to keep with your account — profile name, bio, reading goal and avatar colour, bookmarks, notes, playlists, reading history, last-read position, settings and reading streak — so they follow you across devices. This account data is held for us by a trusted service provider that processes it only to provide the account and keep your library in step, under contract and only on our instructions. Your profile photo is never uploaded; it stays on your device. That is all: no location history, no reading content beyond your bookmarks, nothing for advertising. Your account data is never sold or shared for ads or marketing. You can delete your account and its data from the Profile screen, and signing out returns the app to fully signed-out use.

What stays on your device: your settings (city, and if you enable “Use my location”, your last detected coordinates and city, translation, reciter, theme), bookmarks, last-read position, reading streak, profile photo and saved Quran, hadith and prayer content are stored only on your phone. Deleting the app, or using "Clear All Data" in the More tab, removes them.

Content requests: to show Quran text, translations, recitation, word meanings, commentary, hadith, calendar and similar content, the app requests that content from trusted content providers, sending only what is needed for the request. Prayer times and the qibla bearing are worked out on your phone when you use your location, so your precise location is not sent for them. If you instead enter a city manually, only that city and country name are sent to look up times for it. Content providers may keep standard technical records of requests (such as IP address) under their own privacy policies. They receive no account information from ALQIRAA.

Location (optional, off unless you turn it on): if you enable “Use my location”, ALQIRAA asks for location permission only while you use the app — never in the background. Your coordinates are used on your device for prayer times and the qibla direction and to show your city name. Only if you open Mosques & Halal nearby are approximate coordinates (rounded, about 100 metres) sent to a map provider to find places near you — never your account information, and never for tracking or advertising. We do not track you, build a location history, store your location with your account, or share it for advertising. Your last detected coordinates and city are kept only on your phone so times stay correct offline, and are removed by “Clear All Data” or deleting the app. You can turn location off at any time in the app or in your phone settings, and everything still works with a manually entered city.

Other permissions: notifications (only if you enable prayer reminders — set on your device), motion/compass sensor (only to point the qibla needle; readings never leave your device), and photo library (only if you tap to choose a profile picture — the picture you pick stays on your device and is never uploaded). The microphone is requested only if you use recitation practice, so you can record yourself and compare; recordings stay on your device. ALQIRAA does not request contacts or camera access.

Your rights: you may ask us to access, correct or delete personal data held with your account, or object to its use, by contacting us as below. Deleting your account in the app deletes its stored data. Account data is used only to provide your account and keep your library in step, and is kept only while your account exists. Our providers may process data in other countries, with appropriate safeguards. If you email us feedback, we receive your email address and anything you choose to include.

Children: ALQIRAA contains religious educational content suitable for all ages and collects no data from anyone who does not create an account, including children.

Contact: via the app store listing for ALQIRAA by Zakaria.`,
  },
  terms: {
    title: 'Terms of Use',
    body: `Last updated: 25 December 2026

ALQIRAA is provided free of charge by Zakaria for personal, non-commercial religious study and practice. By using the app you agree to these terms.

Optional account: signing in is optional and free, and every feature works without an account. If you sign in, your email address and the bookmarks, settings and progress you keep with your account are stored for you so they are available on your other devices; you are responsible for keeping your sign-in details safe, and you can delete your account and its data at any time from the Profile screen. We may suspend accounts used to abuse the service.

Religious content: Quran text is presented in the Uthmani script with published English translations; hadith are presented from well-known collections with references and, where available, gradings. Commentary shown is the abridged Tafsir Ibn Kathir. This content is for learning and reflection. For personal religious rulings, please consult qualified local scholars.

Prayer times and qibla: times are calculated for the city and calculation method you select — or, if you enable “Use my location”, for where you are — and the qibla is a calculated bearing. Local masjid timetables may differ by a few minutes; where they differ, follow your local masjid. Compass readings can be affected by metal and magnets.

No warranty: the app and its content are provided "as is", without warranty of any kind. Zakaria is not liable for any loss arising from reliance on calculated times or content. Always verify time-critical matters (such as fasting start/end) locally.

Acceptable use: do not misuse the app or the services it relies on, attempt to disrupt them, or misrepresent the app or its content. Sharing verses and hadith from the app for good is encouraged, with their references intact.

Changes: these terms may be updated; the version in the app is the current one.`,
  },
  credits: {
    title: 'Credits & Licences',
    body: `ALQIRAA is free forever: no ads, no paywall, no subscriptions. It is provided by Zakaria for the Muslim community, in the spirit of sadaqah jariyah — may it benefit everyone who reads, listens and remembers.

Content: the Quran text is in the public domain. English translations are the work of their translators (Asad, Saheeh International, Pickthall, Yusuf Ali, Hilali & Khan) and recitations are the work of their reciters. Reciter portraits are from Wikimedia Commons under their stated licences (CC BY, CC BY-SA, CC0, public domain and GODL-India). Portrait credits: Mishary Alafasy — Mishary Rashid Alafasy, CC BY-SA 4.0; Yasser Ad-Dosari — MAL MALDIVE, CC BY-SA 4.0; Abdurrahman As-Sudais — Avraham, CC BY-SA 4.0; Maher Al-Muaiqly — وليد أيوب, CC BY-SA 3.0; Saud Ash-Shuraim — Sazwanmisuari, CC0; Abdullah Al-Juhani and Saad Al-Ghamdi — الشيخ هيثم الدخين, CC BY-SA 4.0; Nasser Al-Qatami — Ayman dhū alghiná, CC BY-SA 4.0; Mahmoud Al-Husary — Zubairkhan1, public domain; Mohamed Al-Minshawi and Mahmoud Ali Al-Banna — unknown author, public domain; Abdul Basit — Prasar Bharati, Ministry of Information and Broadcasting, Government of India, GODL-India; Ali Al-Hudhaify — Km.jahiruddin md. Babur, CC BY-SA 4.0; Ahmed Al-Ajamy — أحمد زين, CC BY-SA 3.0; Muhammad Jibreel — Alhidaya Croydon, CC BY 3.0; Salah Al-Budair — Salah Al Budair, CC BY-SA 4.0; Abdullah Al-Matrood — unknown author, CC BY-SA 4.0; Ali Jaber and Muhammad Ayyub — unknown author, CC BY-SA 3.0; Ayman Sowaid — public domain; Ahmad Neana — NeinaaQari, CC BY-SA 4.0; Karim Mansoori and Shahriar Parhizgar — Mostafameraji, CC BY-SA 4.0; Muhsin Al-Qasim — IbrahimRuzi, CC0; Mustafa Ismail — Riad Shehata, public domain; Adil al-Kalbani — I3bdulghani, CC BY-SA 3.0; Laayoun el-Kouchi — Hamdaouiabde, CC BY-SA 4.0. Salah Ba-Othman — Salah.t.s, CC BY-SA 4.0; Ahmad al-Hawashy — aiman_titi, CC BY-SA 2.0; Ahmed Amir — Khamenei.ir, CC BY 4.0; Al-Zain Mohamed Ahmed — Hammam haom, CC BY-SA 4.0; Imad Zuhair Hafez — ESABOM, CC BY-SA 4.0; Khalid al-Mohanna — Lectures from Al-Masjid Al-Haram, CC BY 4.0; Saber Abdul-Hakam — Ayman dhū alghiná, CC BY-SA 4.0. Yahya Hawwa — Ayman dhū alghiná, CC BY-SA 4.0. Reciters without a licence-safe portrait are shown with a plain initial instead of a face — we would rather show an initial than use a photo we have no right to share. Word meanings, transliteration and the abridged Tafsir Ibn Kathir, hadith collections (Bukhari, Muslim, Abu Dawud, Tirmidhi, Nasa'i, Ibn Majah, Muwatta Malik, 40 Nawawi, 40 Qudsi), calendar information and the 99 Names are provided through free public content services, with thanks to those who maintain them. Morning and evening adhkar and duas are well-known remembrances, with their sources shown in the app. Adhan recordings, each shared freely by its maker via Wikimedia Commons and trimmed, cleaned and loudness-matched by us: Madinah — "Call to prayer from the Prophet's Mosque" by ejaz215, CC BY 3.0; Makkah — "Adhan, Great Mosque of Mecca" by Seyfula Islam, CC BY 3.0; Beautiful Adhan by Adam-synagda, CC0; Aaqib Azeez, recorded by Atcovi, CC0; Fajr — "Eid al-Fitr Fajr azan at Malmö Mosque" by Islamic Center Malmö (Besim Azemi), CC BY 3.0.

Licences: ALQIRAA includes open-source components used under their respective licences, and an Arabic typeface used under the SIL Open Font License 1.1 (copyright SIL Global). Required licence notices are retained with those components.

If you are a rights holder and believe content is misattributed, contact Zakaria via the app store listing and it will be corrected.`,
  },
};

export default function Legal() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  // More links straight to the right document: /legal?page=terms etc.
  const params = useLocalSearchParams<{ page?: string }>();
  const [page, setPage] = useState<'privacy' | 'terms' | 'credits'>(
    params.page === 'terms' || params.page === 'credits' ? params.page : 'privacy',
  );
  useEffect(() => {
    if (params.page === 'privacy' || params.page === 'terms' || params.page === 'credits') {
      setPage(params.page);
    }
  }, [params.page]);

  // Split the plain-text policy into a date line, paragraphs and bullet
  // groups so it reads like a document, not a wall of text. Wording is
  // unchanged — only the presentation is structured.
  // Parsing the full policy text on every render (segment taps,
  // theme flips) is waste; it only depends on the page.
  const blocks = useMemo(
    () => PAGES[page].body.split('\n\n').map(b => b.trim()).filter(Boolean), [page]);
  const hasDate = blocks[0]?.startsWith('Last updated:') ?? false;
  const dateLine = hasDate ? blocks[0] : null;
  const rest = hasDate ? blocks.slice(1) : blocks;

  const renderBlock = (block: string, i: number) => {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    const bullets = lines.filter(l => l.startsWith('•'));
    const lead = lines.filter(l => !l.startsWith('•')).join(' ');
    // "What we collect: nothing. ..." -> bold lead-in heading + body.
    const colon = lead.indexOf(': ');
    const hasLeadIn = colon > 0 && colon < 48 && !lead.slice(0, colon).includes('.');
    return (
      <View key={i} style={s.block}>
        {!!lead && (
          <Text style={[s.body, { color: colors.text }]}>
            {hasLeadIn && (
              <Text style={[s.leadIn, { color: colors.text }]}>{lead.slice(0, colon + 1)} </Text>
            )}
            {hasLeadIn ? lead.slice(colon + 2) : lead}
          </Text>
        )}
        {bullets.map((b, j) => (
          <View key={j} style={s.bulletRow}>
            <View style={[s.bulletDot, { backgroundColor: colors.gold }]} />
            <Text style={[s.bulletText, { color: colors.text }]}>{b.replace(/^•\s*/, '')}</Text>
          </View>
        ))}
      </View>
    );
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: space.md, paddingBottom: insets.bottom + 148 }}>
      <ScreenSub text="Privacy, terms and credits" />
      <Segmented
        options={[
          { key: 'privacy', label: 'Privacy' },
          { key: 'terms', label: 'Terms' },
          { key: 'credits', label: 'Credits' },
        ]}
        value={page}
        onChange={k => { setPage(k as 'privacy' | 'terms' | 'credits'); }} />
      <View style={s.measure}>
        <Card style={{ borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, padding: space.xxl }}>
          <Text style={[s.eyebrow, { color: colors.goldLight }]}>ALQIRAA by Zakaria</Text>
          <Text accessibilityRole="header" style={[s.title, { color: colors.text }]}>{PAGES[page].title}</Text>
          {!!dateLine && <Text style={[s.date, { color: colors.muted }]}>{dateLine}</Text>}
          {rest.map(renderBlock)}
        </Card>
        <Text style={[s.footnote, { color: colors.muted }]}>
          Free forever — no ads, no paywall, no tracking.
        </Text>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  measure: { paddingHorizontal: space.gutter, marginTop: space.xl, maxWidth: 720, width: '100%', alignSelf: 'center' },
  eyebrow: { fontSize: 11, fontWeight: '600', letterSpacing: 0.2 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.5, marginTop: space.sm },
  date: { ...typeScale.footnote, fontWeight: '600', marginTop: space.md, fontVariant: ['tabular-nums'] },
  block: { marginTop: space.xl },
  leadIn: { fontWeight: '700' },
  body: { ...typeScale.subhead, lineHeight: 26 },
  bulletRow: { flexDirection: 'row', gap: space.md, marginTop: space.md, paddingLeft: 2 },
  bulletDot: { width: 6, height: 6, borderRadius: 3, marginTop: 10 },
  bulletText: { flex: 1, ...typeScale.subhead, lineHeight: 24 },
  footnote: { textAlign: 'center', ...typeScale.footnote, lineHeight: 19, marginTop: space.xl },
});
