import React, { memo } from 'react';
import Svg, { Path, G as SvgG } from 'react-native-svg';

/**
 * Android/web rendering of the app's iOS icon set.
 *
 * Zakaria (v48): Android icons must follow the iOS icons exactly —
 * same filled, rounded SF-style glyphs — not the different-looking
 * Material Symbols expo-symbols substituted. SF Symbols themselves
 * are Apple-licensed and cannot ship on Android, so each glyph here
 * is an original filled vector drawn to the same silhouette, weight
 * and optical size as its iOS counterpart. Static SVG also removes
 * the async Material font load expo-symbols did per icon, which
 * blanked/janked Android lists and tab switches.
 *
 * scripts/check-icons.mjs fails if any mapped name lacks a glyph.
 */
type El =
  | { p: string; f?: number; s?: number; o?: number }
  | { c: [number, number, number]; f?: number; s?: number; o?: number }
  | { r: [number, number, number, number, number]; f?: number; s?: number; o?: number };

const F = (p: string, o?: number): El => ({ p, o });
const S = (p: string, s = 2.1, o?: number): El => ({ p, s, o });
const C = (cx: number, cy: number, r: number, o?: number): El => ({ c: [cx, cy, r], o });
const ring = (cx: number, cy: number, r: number, s = 2): El => ({ c: [cx, cy, r], s });
const R = (x: number, y: number, w: number, h: number, rx = 1.5, o?: number): El =>
  ({ r: [x, y, w, h, rx], o });

const play = F('M8 5.2v13.6c0 .9 1 1.5 1.8 1L20 13a1.2 1.2 0 0 0 0-2L9.8 4.2C9 3.7 8 4.3 8 5.2Z');
const pause = [R(6.5, 5, 3.6, 14, 1.2), R(13.9, 5, 3.6, 14, 1.2)];
const check = S('M4.5 12.8 9.6 18 19.5 6.5', 2.6);
const xmark = S('M6 6l12 12M18 6L6 18', 2.6);
const book = [
  F('M12 6.2C10.3 4.7 7.8 4 4.8 4H4v15.2h.8c3 0 5.5.7 7.2 2.2 1.7-1.5 4.2-2.2 7.2-2.2H20V4h-.8c-3 0-5.5.7-7.2 2.2Z'),
  S('M12 7.4v12.8', 1.4, 0),
];
const bookClosed = [
  F('M6 3.5h11.5A2.5 2.5 0 0 1 20 6v14.5H6.8A2.8 2.8 0 0 1 4 17.7V6.3A2.8 2.8 0 0 1 6.8 3.5H6Z'),
  R(7.4, 3.5, 0.9, 17, 0.45, 0),
];
const bookPages = [
  F('M12 6.4C10.2 4.9 7.6 4.2 4.4 4.4v14.4c3.2-.2 5.8.5 7.6 2 1.8-1.5 4.4-2.2 7.6-2V4.4c-3.2-.2-5.8.5-7.6 2Z'),
  S('M12 7.6v12', 1.4, 0),
  S('M6.2 8.8h4M6.2 12.2h4M13.8 8.8h4M13.8 12.2h4', 1.3, 0),
];
const bell = [
  F('M12 3a6.5 6.5 0 0 1 6.5 6.5c0 4 .9 5.6 1.7 6.8.3.5 0 1.2-.6 1.2H4.4c-.6 0-.9-.7-.6-1.2.8-1.2 1.7-2.8 1.7-6.8A6.5 6.5 0 0 1 12 3Z'),
  F('M9.8 19.6a2.3 2.3 0 0 0 4.4 0Z'),
];
const clock = [ring(12, 12, 8.6, 2.2), S('M12 7v5.2l3.6 2.2', 2.2)];
const clockFill = [C(12, 12, 8.8), S('M12 7v5.2l3.6 2.2', 2.0, 0)];
const person = [C(12, 8.2, 4.1), F('M4 20.5c.8-3.6 4-5.5 8-5.5s7.2 1.9 8 5.5Z')];
const lock = [R(5, 10.5, 14, 9.5, 2.4), S('M8.2 10.5V7.8a3.8 3.8 0 0 1 7.6 0v2.7', 2.4), C(12, 15.2, 1.7, 0.0)];
const shield = F('M12 3l7 2.4v5.4c0 4.8-3 8.4-7 10.2-4-1.8-7-5.4-7-10.2V5.4Z');
const moon = F('M20.4 15.2A8.8 8.8 0 1 1 8.8 3.6a7.2 7.2 0 1 0 11.6 11.6Z');
const sun = [C(12, 12, 4.4),
  S('M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8', 2.2)];
const sunMin = [C(12, 12, 3.2),
  S('M12 5.4v1.8M12 16.8v1.8M5.4 12h1.8M16.8 12h1.8M7.3 7.3l1.3 1.3M15.4 15.4l1.3 1.3M16.7 7.3l-1.3 1.3M8.6 15.4l-1.3 1.3', 1.9)];
const trash = [F('M9 4h6l.7 2H20v2.2H4V6h4.3Z'), F('M6 9.4h12l-.9 9.4A2 2 0 0 1 15.1 20.6H8.9a2 2 0 0 1-2-1.8Z')];
const envelope = [R(3.5, 6, 17, 12.5, 2.2), S('M4.5 8 12 13.6 19.5 8', 1.9, 0.0)];
const bubble = [F('M12 4C6.9 4 3 7.4 3 11.6c0 2.4 1.3 4.5 3.3 5.9-.2 1.2-.8 2.6-1.7 3.6 2-.2 3.9-1 5.2-1.9.7.2 1.4.3 2.2.3 5.1 0 9-3.4 9-7.6S17.1 4 12 4Z'),
  C(8.2, 11.6, 1.3, 0), C(12, 11.6, 1.3, 0), C(15.8, 11.6, 1.3, 0)];
const house = F('M12 3.2 3.6 10.6c-.5.4-.2 1.2.5 1.2H6v8.4c0 .6.4 1 1 1h3.6v-6h2.8v6H17c.6 0 1-.4 1-1v-8.4h1.9c.7 0 1-.8.5-1.2Z');
const star = F('m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8Z');
const heart = F('M12 20.4S3.8 15.4 3.8 9.6A4.6 4.6 0 0 1 12 6.7a4.6 4.6 0 0 1 8.2 2.9c0 5.8-8.2 10.8-8.2 10.8Z');
const location = [F('M12 21.4S5 15.7 5 9.9A7 7 0 0 1 19 9.9c0 5.8-7 11.5-7 11.5Z'), C(12, 9.9, 2.7, 0.0)];
const calendar = [R(4, 5.5, 16, 15, 2.4), R(4, 9.4, 16, 0.9, 0.45, 0), R(7.4, 3, 2, 4.4, 1), R(14.6, 3, 2, 4.4, 1)];
const camera = [R(3.5, 7, 17, 12.5, 2.6), F('M8.6 7 10 4.6h4L15.4 7Z'), C(12, 13.2, 3.6, 0.0)];
const photo = [R(3.5, 5, 17, 14.5, 2.4), C(8.6, 9.6, 1.9, 0.0), F('M5 18.2 10 12l3.4 3.6 2.6-2.6 3.5 3.8a2 2 0 0 1-1.5.7H6.5A2 2 0 0 1 5 18.2Z', 0.0)];
const eye = [F('M12 5.5C6.8 5.5 2.9 9.4 2 12c.9 2.6 4.8 6.5 10 6.5s9.1-3.9 10-6.5c-.9-2.6-4.8-6.5-10-6.5Z'), C(12, 12, 3.2, 0.0)];
const doc = [F('M7 3h7l4.5 4.5V20a1 1 0 0 1-1 1h-10.5A1 1 0 0 1 6 20V4a1 1 0 0 1 1-1Z'), S('M9 12h6M9 15.4h6', 1.7, 0.0)];
const sparkles = [F('M11 3l1.4 5.2L17.6 9.6l-5.2 1.4L11 16.2 9.6 11 4.4 9.6l5.2-1.4Z'),
  F('M18.4 13.4l.8 3 3 .8-3 .8-.8 3-.8-3-3-.8 3-.8Z')];
const flame = F('M12.6 2.8c.4 3.4 1.8 5.2 3.2 6.9 1.2 1.5 2.2 3 2.2 5A6.2 6.2 0 0 1 5.6 14.7c0-2.4 1.2-4.2 2.5-6 .4 1.2 1.1 2.1 2.1 2.7-.3-3 .5-6 2.4-8.6Z');
const leaf = F('M20 4C11 4.4 5.4 8.6 4.6 16.6c-.1 1.5.5 2.8 1.4 3.4-.2-4.4 2.2-9.4 7-12.6-3.6 3.9-5.6 8.4-5.4 13 6.8.6 12-4.6 12.4-16.4Z');
const seal = [F('M12 3l2 1.8 2.6-.6 1 2.5 2.6.7-.4 2.7 1.8 2-1.8 2 .4 2.7-2.6.7-1 2.5-2.6-.6-2 1.8-2-1.8-2.6.6-1-2.5-2.6-.7.4-2.7-1.8-2 1.8-2-.4-2.7 2.6-.7 1-2.5 2.6.6Z')];
const globe = [ring(12, 12, 8.6, 2), S('M3.4 12h17.2M12 3.4c2.4 2.4 3.6 5.3 3.6 8.6s-1.2 6.2-3.6 8.6c-2.4-2.4-3.6-5.3-3.6-8.6s1.2-6.2 3.6-8.6Z', 1.7)];
const gift = [R(4, 9.5, 16, 3.4, 1), R(5.5, 13.5, 13, 7.5, 1.2), R(10.9, 9.5, 2.2, 11.5, 0.5, 0.0),
  S('M12 9.5C9 9.5 7 8.2 7 6.4 7 4.9 8.2 4 9.4 4.4c1.7.5 2.6 2.8 2.6 5.1Zm0 0c3 0 5-1.3 5-3.1 0-1.5-1.2-2.4-2.4-2-1.7.5-2.6 2.8-2.6 5.1Z', 1.9)];
const share = [S('M12 3.4v11', 2.3), S('m7.6 7 4.4-4.4L16.4 7', 2.3),
  S('M6 10.5H5a1.5 1.5 0 0 0-1.5 1.5v7.5A1.5 1.5 0 0 0 5 21h14a1.5 1.5 0 0 0 1.5-1.5V12A1.5 1.5 0 0 0 19 10.5h-1', 2.1)];
const download = [S('M12 3.6v10.8', 2.3), S('m7.6 10.2 4.4 4.4 4.4-4.4', 2.3),
  S('M4.5 17.5v2A1.5 1.5 0 0 0 6 21h12a1.5 1.5 0 0 0 1.5-1.5v-2', 2.1)];
const pencil = F('M16.8 3.6a2.2 2.2 0 0 1 3.1 0l.5.5a2.2 2.2 0 0 1 0 3.1L9.2 18.4 4 20l1.6-5.2Z');
const mic = [R(9, 3, 6, 11.5, 3), S('M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.4', 2.1)];
const phone = F('M6.6 3.8c.6-.2 1.3.1 1.6.7l1.6 3.2c.3.6.2 1.3-.3 1.8l-1.2 1.1a13.6 13.6 0 0 0 5.1 5.1l1.1-1.2c.5-.5 1.2-.6 1.8-.3l3.2 1.6c.6.3.9 1 .7 1.6l-.8 2.3c-.2.6-.8 1-1.4 1C10.4 20 4 13.6 3.7 6c0-.6.4-1.2 1-1.4Z');
const bolt = F('M13.2 2.6 5 13.4h5L8.8 21.4 19 10.2h-5.2Z');
const target = [ring(12, 12, 8.4, 2), ring(12, 12, 4.9, 2), C(12, 12, 1.8)];
const waveform = [R(3.4, 9.5, 2, 5, 1), R(7, 6.5, 2, 11, 1), R(10.6, 4, 2, 16, 1),
  R(14.2, 7.5, 2, 9, 1), R(17.8, 10, 2, 4, 1)];
const speaker = [F('M4 9.6v4.8h3.4L13 19V5L7.4 9.6Z'),
  S('M15.8 9.4a3.8 3.8 0 0 1 0 5.2M18.2 7a7 7 0 0 1 0 10', 2)];
const music = [F('M9.5 18.6V6.2L20 4v12.4h-2.2V7L11.7 8.4v10.2Z'), C(7.2, 18.6, 2.7), C(17.7, 16.4, 2.7)];
const repeat = [S('M17.5 5.5A7.5 7.5 0 0 1 19.4 12M6.5 18.5A7.5 7.5 0 0 1 4.6 12', 2.2),
  F('m15.6 2.8 2.4 3.2-3.9.9Z'), F('m8.4 21.2-2.4-3.2 3.9-.9Z')];
const shuffle = [S('M4 6.5h3.4c4.6 0 4.6 11 9.2 11H20M4 17.5h3.4c1.8 0 2.9-1.7 4-3.9M13.4 10.4c1-2.2 2.1-3.9 4-3.9H20', 2.1),
  F('m16.8 3.4 3.7 3.1-3.7 3.1Z'), F('m16.8 14.4 3.7 3.1-3.7 3.1Z')];
const sliders = [S('M5 7.5h14M5 12h14M5 16.5h14', 2), C(9, 7.5, 2.3), C(15.5, 12, 2.3), C(8, 16.5, 2.3)];
const search = [ring(10.8, 10.8, 6.4, 2.5), S('m15.6 15.6 4.9 4.9', 2.7)];
const hands = [F('M7.2 21c-2.5-1.4-4-4-4-7.2V7.4a1.8 1.8 0 0 1 3.6 0v5.2c0 .5.8.5.8 0V5.6a1.8 1.8 0 0 1 3.6 0v6.8c0 .5.8.5.8 0V6.8a1.8 1.8 0 0 1 3.6 0v6.4c0 .5.8.5.8 0V9a1.8 1.8 0 0 1 3.6 0v5.4c0 4-2.6 6.6-6.4 6.6Z'),
  F('M18.8 2l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7Z'),
  F('M5 2l.5 1.3 1.3.5-1.3.5L5 5.6l-.5-1.3-1.3-.5 1.3-.5Z')];
const mosque = [F('M12 3.4c.6 1.9 3.4 3 3.4 6.2H8.6C8.6 6.4 11.4 5.3 12 3.4Z'),
  R(6, 10.4, 12, 10.2, 1), R(3.4, 8, 2.2, 12.6, 1), R(18.4, 8, 2.2, 12.6, 1),
  F('M10 20.6v-4.4a2 2 0 0 1 4 0v4.4Z', 0.0)];
const sunrise = [S('M12 3.4v3M5.6 6.6l2 2M18.4 6.6l-2 2', 2.1),
  F('M6.6 16.4a5.4 5.4 0 0 1 10.8 0Z'), S('M3.4 20h17.2M6 16.4h12', 2.1),
  S('m9.6 10.8 2.4-2.4 2.4 2.4', 2)];
const sunset = [S('M12 6.4v-3M5.6 6.6l2 2M18.4 6.6l-2 2', 2.1),
  F('M6.6 16.4a5.4 5.4 0 0 1 10.8 0Z'), S('M3.4 20h17.2M6 16.4h12', 2.1),
  S('m9.6 8.4 2.4 2.4 2.4-2.4', 2)];

const G: Record<string, El[]> = {
  'play.fill': [play],
  'play.circle.fill': [C(12, 12, 9.4), F('M10 8.2v7.6c0 .7.8 1.1 1.4.7l5.6-3.8a.9.9 0 0 0 0-1.5l-5.6-3.7c-.6-.4-1.4 0-1.4.7Z', 0)],
  'pause.fill': pause,
  'pause.circle.fill': [C(12, 12, 9.4), R(8.6, 8.4, 2.4, 7.2, 0.9, 0), R(13, 8.4, 2.4, 7.2, 0.9, 0)],
  'stop.fill': [R(6, 6, 12, 12, 2)],
  'backward.fill': [F('M11.4 6.2v11.6c0 .8-.9 1.3-1.6.9L3.4 13a1.1 1.1 0 0 1 0-1.9l6.4-5.8c.7-.4 1.6.1 1.6.9Z'), F('M20.6 6.2v11.6c0 .8-.9 1.3-1.6.9L12.6 13a1.1 1.1 0 0 1 0-1.9l6.4-5.8c.7-.4 1.6.1 1.6.9Z')],
  'backward.end.fill': [R(4.6, 5.4, 2.4, 13.2, 1), F('M19.6 6.2v11.6c0 .8-.9 1.3-1.6.9L9.4 13a1.1 1.1 0 0 1 0-1.9l8.6-5.8c.7-.4 1.6.1 1.6.9Z')],
  'forward.fill': [F('M12.6 6.2v11.6c0 .8.9 1.3 1.6.9l6.4-5.7a1.1 1.1 0 0 0 0-1.9l-6.4-5.8c-.7-.4-1.6.1-1.6.9Z'), F('M3.4 6.2v11.6c0 .8.9 1.3 1.6.9l6.4-5.7a1.1 1.1 0 0 0 0-1.9L5 5.3c-.7-.4-1.6.1-1.6.9Z')],
  'forward.end.fill': [R(17, 5.4, 2.4, 13.2, 1), F('M4.4 6.2v11.6c0 .8.9 1.3 1.6.9L14.6 13a1.1 1.1 0 0 0 0-1.9L6 5.3c-.7-.4-1.6.1-1.6.9Z')],
  'speaker.wave.2': speaker, 'speaker.wave.2.fill': speaker,
  waveform, repeat, shuffle,
  'music.note': music,
  'music.note.list': [S('M3.5 6.5h5M3.5 11h5M3.5 15.5h4', 2.2), ...music.map(e => e)],
  photo, 'photo.fill': photo,
  'list.bullet': [C(4.6, 6.5, 1.5), C(4.6, 12, 1.5), C(4.6, 17.5, 1.5),
    S('M8.5 6.5H20M8.5 12H20M8.5 17.5H20', 2.2)],
  'arrow.down': [S('M12 4v15M6.4 13.6 12 19.2l5.6-5.6', 2.5)],
  'arrow.up': [S('M12 20V5M6.4 10.4 12 4.8l5.6 5.6', 2.5)],
  'line.3.horizontal': [S('M4 7h16M4 12h16M4 17h16', 2.4)],
  'chevron.left': [S('m14.8 4.8-7.2 7.2 7.2 7.2', 2.7)],
  'chevron.right': [S('m9.2 4.8 7.2 7.2-7.2 7.2', 2.7)],
  'chevron.down': [S('m4.8 9.2 7.2 7.2 7.2-7.2', 2.7)],
  'chevron.up': [S('m4.8 14.8 7.2-7.2 7.2 7.2', 2.7)],
  'arrow.right': [S('M4 12h15M13.6 6.4 19.2 12l-5.6 5.6', 2.5)],
  'arrow.right.circle.fill': [C(12, 12, 9.4), F('M8.2 10.9h5V8.4l4.6 3.6-4.6 3.6v-2.5h-5Z', 0)],
  'arrow.up.circle.fill': [C(12, 12, 9.4), F('M10.9 15.8v-5H8.4L12 6.2l3.6 4.6h-2.5v5Z', 0)],
  'arrow.up.right': [S('M6 18 18 6M9 5.4h9.6V15', 2.5)],
  'arrow.down.circle': [ring(12, 12, 8.8, 2.1), S('M12 7.4v8M8.8 12.4l3.2 3.2 3.2-3.2', 2.1)],
  'arrow.down.circle.fill': [C(12, 12, 9.4), F('M10.9 8.2v5H8.4L12 17.8l3.6-4.6h-2.5v-5Z', 0)],
  'arrow.clockwise': [S('M19.4 12a7.4 7.4 0 1 1-2.2-5.2', 2.3), F('m13.8 3.2 3.6 3.4-4.6 1Z')],
  'arrow.counterclockwise': [S('M4.6 12a7.4 7.4 0 1 0 2.2-5.2', 2.3), F('m10.2 3.2-3.6 3.4 4.6 1Z')],
  'arrow.triangle.2.circlepath': repeat,
  'arrow.uturn.backward.circle.fill': [C(12, 12, 9.4), F('M7.2 9l4.2-2.8v2.6h1.2l1.8 1.1 1.2 2.7v3.2h-2v-3l-.9-2-1.3-.8v1.8Z', 0)],
  globe, 'bolt.fill': [bolt],
  ellipsis: [C(5, 12, 1.9), C(12, 12, 1.9), C(19, 12, 1.9)],
  'ellipsis.circle': [ring(12, 12, 8.8, 2), C(7.6, 12, 1.5), C(12, 12, 1.5), C(16.4, 12, 1.5)],
  'ellipsis.circle.fill': [C(12, 12, 8.8), C(7.9, 12, 1.4, 0), C(12, 12, 1.4, 0), C(16.1, 12, 1.4, 0)],
  xmark: [xmark],
  'xmark.circle.fill': [C(12, 12, 9.4), F('M9.8 8.2 12 10.4l2.2-2.2 1.6 1.6L13.6 12l2.2 2.2-1.6 1.6L12 13.6l-2.2 2.2-1.6-1.6L10.4 12 8.2 9.8Z', 0)],
  magnifyingglass: search,
  'slider.horizontal.3': sliders,
  'square.and.arrow.up': share,
  'square.and.arrow.down': download,
  'rectangle.portrait.and.arrow.right': [S('M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4', 2.2),
    S('M11 12h9M16.6 8.2 20.4 12l-3.8 3.8', 2.3)],
  book, 'book.fill': book, 'book.closed': bookClosed, 'book.closed.fill': bookClosed,
  'book.pages.fill': bookPages, 'text.book.closed': bookClosed, 'text.book.closed.fill': bookClosed,
  'character.book.closed.fill': bookClosed,
  character: [S('M5 6h9M9.5 4.5c0 4-1.8 7.4-4.7 9.6M7 9.6c1.6 2.4 3.9 4.2 6.4 5', 2),
    S('m14.5 19.5 3-7 3 7M15.7 17h3.6', 2)],
  bookmark: [S('M7 4.5h10v15.6l-5-3.6-5 3.6Z', 2.1)],
  'bookmark.fill': [F('M7 3.8h10a1 1 0 0 1 1 1v15.4l-6-4.3-6 4.3V4.8a1 1 0 0 1 1-1Z')],
  'note.text': doc, 'doc.text.fill': doc,
  textformat: [S('M5 18.5 12 5l7 13.5M7.8 14h8.4', 2.3)],
  'textformat.size': [S('M3.6 17.5 8 8l4.4 9.5M5.2 14.4h5.6', 2),
    S('M13.8 17.5 18.2 5l2.4 12.5M15.2 13.6h5', 2)],
  target, pencil: [pencil],
  trash, 'trash.fill': trash,
  'camera.fill': camera,
  checkmark: [check],
  'checkmark.circle': [ring(12, 12, 8.8, 2.1), S('m8 12.6 2.8 2.8L16.4 9.6', 2.2)],
  'checkmark.circle.fill': [C(12, 12, 9.4), S('m8 12.6 2.8 2.8L16.4 9.6', 2.2, 0)],
  'checkmark.seal.fill': [...seal, S('m8.4 12.4 2.5 2.5 4.8-5.4', 2.1, 0)],
  'checkmark.shield.fill': [shield, S('m8.6 12.2 2.4 2.4 4.6-5', 2.1, 0)],
  seal,
  'exclamationmark.circle.fill': [C(12, 12, 9.4), R(11, 7, 2, 7.4, 1, 0), C(12, 17.2, 1.3, 0)],
  'info.circle.fill': [C(12, 12, 9.4), C(12, 8, 1.4, 0), R(11, 11, 2, 6.4, 1, 0)],
  circle: [ring(12, 12, 8.6, 2.1)],
  'circle.dashed': [ring(12, 12, 8.6, 2.1)],
  'circle.dotted': [ring(12, 12, 8.6, 2.1)],
  'circle.lefthalf.filled': [ring(12, 12, 8.6, 2.1), F('M12 3.8a8.2 8.2 0 0 0 0 16.4Z')],
  minus: [S('M5 12h14', 2.6)],
  'minus.circle': [ring(12, 12, 8.8, 2.1), S('M8 12h8', 2.3)],
  plus: [S('M12 5v14M5 12h14', 2.6)],
  'mic.fill': mic,
  'wifi.slash': [S('M3.6 9.6a13 13 0 0 1 16.8 0M6.4 13.2a8.6 8.6 0 0 1 11.2 0', 2.2),
    C(12, 17.8, 1.7), S('m4 4 16 16', 2.3)],
  'app.badge': [R(4, 4, 7.4, 7.4, 2), R(12.6, 4, 7.4, 7.4, 2), R(4, 12.6, 7.4, 7.4, 2), R(12.6, 12.6, 7.4, 7.4, 2)],
  'person.fill': person,
  'person.2.fill': [C(9, 8.6, 3.7), F('M2.4 20.2c.7-3.3 3.4-5 6.6-5s5.9 1.7 6.6 5Z'),
    C(16.8, 9.4, 3, 0.55), F('M15.4 15.4c2.8-.3 5.4 1.3 6.1 4.4h-4.4c-.3-1.8-.9-3.3-1.7-4.4Z', 0.55)],
  'person.crop.circle': [ring(12, 12, 8.8, 2), C(12, 10, 3.1), F('M5.8 18.6c1.2-2.4 3.6-3.6 6.2-3.6s5 1.2 6.2 3.6a8.8 8.8 0 0 1-12.4 0Z')],
  'person.crop.circle.fill': [C(12, 12, 9.4), C(12, 10, 3.1, 0), F('M5.4 19a9.4 9.4 0 0 1 13.2 0c-1.6-2.7-3.9-4-6.6-4s-5 1.3-6.6 4Z', 0)],
  'person.crop.circle.badge.plus': [C(11, 11, 8.6), C(11, 9.4, 2.9, 0),
    F('M4.9 17.4a8.6 8.6 0 0 1 12.2 0c-1.4-2.4-3.6-3.6-6.1-3.6s-4.7 1.2-6.1 3.6Z', 0),
    C(18.4, 18.4, 4.6), F('M17.5 16h1.8v1.5h1.5v1.8h-1.5v1.5h-1.8v-1.5H16v-1.8h1.5Z', 0)],
  'person.crop.circle.badge.clock': [C(11, 11, 8.6), C(11, 9.4, 2.9, 0),
    F('M4.9 17.4a8.6 8.6 0 0 1 12.2 0c-1.4-2.4-3.6-3.6-6.1-3.6s-4.7 1.2-6.1 3.6Z', 0),
    C(18.4, 18.4, 4.6), S('M18.4 16.2v2.4l1.7 1', 1.7, 0)],
  'square.and.pencil': [S('M14 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-8', 2.1), pencil],
  'lock.shield': [shield], 'lock.shield.fill': [shield],
  'lock.rotation': lock, 'lock.fill': lock,
  'phone.fill': [phone],
  eye, 'eye.fill': eye,
  'eye.slash.fill': [...eye, S('m4 4 16 16', 2.3)],
  'envelope.fill': envelope,
  'envelope.badge.fill': [...envelope, C(18.6, 5.6, 4.2)],
  clock, 'clock.fill': clockFill,
  'clock.arrow.circlepath': [...clock, F('m6.4 3.4 3.2 2.4-4 .8Z')],
  calendar,
  bell, 'bell.fill': bell,
  'bell.badge.fill': [...bell, C(18.4, 5.4, 4)],
  'bell.slash': [...bell, S('m4 4 16 16', 2.3)],
  'bell.slash.fill': [...bell, S('m4 4 16 16', 2.3)],
  'location.fill': location,
  'location.north.fill': [F('M12 3l5.4 17.4c.2.7-.6 1.2-1.2.8L12 18.6l-4.2 2.6c-.6.4-1.4-.1-1.2-.8Z')],
  'location.north.line.fill': [F('M12 3l5.4 17.4c.2.7-.6 1.2-1.2.8L12 18.6l-4.2 2.6c-.6.4-1.4-.1-1.2-.8Z')],
  'location.slash.fill': [...location, S('m4 4 16 16', 2.3)],
  'mappin.and.ellipse': location,
  'sun.horizon': sunrise, 'sun.horizon.fill': sunrise,
  'sunrise.fill': sunrise, 'sunset.fill': sunset,
  'sun.max.fill': sun, 'sun.min.fill': sunMin,
  'moon.fill': [moon],
  'moon.stars.fill': [moon, F('M18.6 3.4l.7 2.4 2.4.7-2.4.7-.7 2.4-.7-2.4-2.4-.7 2.4-.7Z'),
    F('M20.6 10.4l.5 1.7 1.7.5-1.7.5-.5 1.7-.5-1.7-1.7-.5 1.7-.5Z')],
  'moon.zzz.fill': [moon, S('M16.4 4h4l-4 4.4h4', 1.9)],
  'hands.sparkles': hands, 'hands.sparkles.fill': hands,
  house: [house], 'house.fill': [house],
  'building.columns.fill': mosque,
  airplane: [F('M21.4 12.8 3.6 20.6c-.7.3-1.4-.4-1.2-1.1L4.2 13 2.4 6.5c-.2-.7.5-1.4 1.2-1.1l17.8 5.4c1 .3 1 1.7 0 2Z')],
  'fork.knife': [S('M7.4 3.4v6.2M5 3.4v3.8a2.4 2.4 0 0 0 4.8 0V3.4M7.4 12v8.6', 2),
    F('M16.8 3.4c1.6 2 2.2 4.6 1.6 7-.3 1.2-1.2 1.9-2.4 2v8.2h-2.2V3.4Z')],
  'heart.fill': [heart],
  'flame.fill': [flame],
  'cross.case.fill': [R(4, 7, 16, 12.6, 2.6), S('M9.4 7V5.4A1.4 1.4 0 0 1 10.8 4h2.4a1.4 1.4 0 0 1 1.4 1.4V7', 2),
    F('M10.9 10.4h2.2v2.1h2.1v2.2h-2.1v2.1h-2.2v-2.1H8.8v-2.2h2.1Z', 0)],
  'leaf.fill': [leaf],
  sparkles,
  'text.bubble': bubble, 'text.bubble.fill': bubble,
  'questionmark.circle.fill': [C(12, 12, 9.4),
    S('M9.7 9.3l.7-1.4 1.5-.7 1.5.6.9 1.4-.7 1.6-1.4 1.2v1.9', 2.1, 0), C(12, 17.2, 1.3, 0)],
  'star.fill': [star],
  'graduationcap.fill': [F('M12 5 22 9.6 12 14.2 2 9.6Z'),
    F('M6.4 11.8v4.6c0 1.5 2.5 2.8 5.6 2.8s5.6-1.3 5.6-2.8v-4.6L12 14.4Z'),
    S('M20.6 10.4v5.4', 2), C(20.6, 17.4, 1.5)],
  'briefcase.fill': [R(3.5, 7.6, 17, 12.4, 2.4), S('M9 7.6V5.8A1.8 1.8 0 0 1 10.8 4h2.4A1.8 1.8 0 0 1 15 5.8v1.8', 2.1),
    R(10.2, 12.4, 3.6, 2.6, 0.8, 0)],
  'gift.fill': gift,
  'brain.fill': [F('M9.4 4.4A3.6 3.6 0 0 0 5.8 8c-1.7.7-2.8 2.3-2.8 4.2 0 1.2.5 2.3 1.3 3.1-.2 2.6 1.7 4.7 4.2 4.7h1.9V6.6c0-1-.4-1.8-1-2.2Z'),
    F('M14.6 4.4A3.6 3.6 0 0 1 18.2 8c1.7.7 2.8 2.3 2.8 4.2 0 1.2-.5 2.3-1.3 3.1.2 2.6-1.7 4.7-4.2 4.7h-1.9V6.6c0-1 .4-1.8 1-2.2Z', 0.6)],
};

export const IOS_GLYPH_NAMES = Object.keys(G);

/**
 * v52: NO SVG mask. Knockout glyphs (o===0 detail: check/x/arrow in
 * a filled circle, eye, location, person.crop, ellipsis.circle...)
 * used an SVG mask offscreen pass. On Android react-native-svg
 * masks render broken (blank/black/inverted detail — Zakaria:
 * "Android icons are kind of broken") and cost an offscreen layer
 * per icon in lists. Now each knockout is merged into the filled
 * shape beneath it as an even-odd subpath, so the hole is real
 * geometry: every icon is plain filled/stroked paths, no mask,
 * no offscreen pass. Stroke knockouts are outlined to filled
 * polygons first. Groups are precomputed once per glyph.
 */
type Group = { d: string; stroke?: number; opacity: number; knockout?: boolean; n: number };

const circleD = (cx: number, cy: number, r: number) =>
  `M${cx - r} ${cy}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0Z`;
const rectD = (x: number, y: number, w: number, h: number, rx: number) => {
  const r = Math.min(rx, w / 2, h / 2);
  return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}` +
    `a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}` +
    `v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
};
const filledD = (e: El): string =>
  'c' in e ? circleD(e.c[0], e.c[1], e.c[2])
  : 'r' in e ? rectD(e.r[0], e.r[1], e.r[2], e.r[3], e.r[4])
  : e.p;

/** Outline a straight-segment stroke path for knockout merging.
 *  v53: ONE simple polygon per polyline — left-side offsets forward,
 *  sampled semicircle cap, right-side offsets backward, start cap.
 *  The old per-segment quads + joint circles overlapped each other,
 *  and under even-odd those overlaps re-filled (filled joints in
 *  checkmark/arrow discs on Android). A single non-self-overlapping
 *  outline cuts cleanly. Interior vertices use a clamped miter. */
function strokeOutlineD(d: string, w: number): string {
  const toks = d.match(/[MmLlHhVv]|-?\d*\.?\d+/g) ?? [];
  const pts: [number, number][][] = [];
  let cur: [number, number][] = [];
  let x = 0, y = 0, cmd = '';
  for (let i = 0; i < toks.length;) {
    const t = toks[i];
    if (/[MmLlHhVv]/.test(t)) { cmd = t; i++; continue; }
    const n = () => parseFloat(toks[i++]);
    if (cmd === 'M' || cmd === 'm') {
      if (cur.length) pts.push(cur);
      const nx = n(), ny = n();
      x = cmd === 'm' ? x + nx : nx; y = cmd === 'm' ? y + ny : ny;
      cur = [[x, y]]; cmd = cmd === 'm' ? 'l' : 'L';
    } else if (cmd === 'L' || cmd === 'l') {
      const nx = n(), ny = n();
      x = cmd === 'l' ? x + nx : nx; y = cmd === 'l' ? y + ny : ny;
      cur.push([x, y]);
    } else if (cmd === 'H' || cmd === 'h') {
      const nx = n(); x = cmd === 'h' ? x + nx : nx; cur.push([x, y]);
    } else if (cmd === 'V' || cmd === 'v') {
      const ny = n(); y = cmd === 'v' ? y + ny : ny; cur.push([x, y]);
    } else i++;
  }
  if (cur.length) pts.push(cur);
  const half = w / 2;
  const f = (v: number) => Math.round(v * 100) / 100;
  let out = '';
  for (const raw of pts) {
    const line = raw.filter((pt, i) => i === 0 || pt[0] !== raw[i - 1][0] || pt[1] !== raw[i - 1][1]);
    if (line.length < 2) {
      if (line.length === 1) out += circleD(line[0][0], line[0][1], half);
      continue;
    }
    const dirs: [number, number][] = [], norms: [number, number][] = [];
    for (let i = 0; i + 1 < line.length; i++) {
      const dx = line[i + 1][0] - line[i][0], dy = line[i + 1][1] - line[i][1];
      const len = Math.hypot(dx, dy) || 1;
      dirs.push([dx / len, dy / len]); norms.push([-dy / len, dx / len]);
    }
    const left: [number, number][] = [], right: [number, number][] = [];
    for (let i = 0; i < line.length; i++) {
      let nx: number, ny: number, miter = 1;
      if (i === 0) { [nx, ny] = norms[0]; }
      else if (i === line.length - 1) { [nx, ny] = norms[norms.length - 1]; }
      else {
        const sx = norms[i - 1][0] + norms[i][0], sy = norms[i - 1][1] + norms[i][1];
        const sl = Math.hypot(sx, sy) || 1;
        nx = sx / sl; ny = sy / sl;
        miter = Math.min(1 / Math.max(nx * norms[i - 1][0] + ny * norms[i - 1][1], 0.4), 2.5);
      }
      left.push([line[i][0] + nx * half * miter, line[i][1] + ny * half * miter]);
      right.push([line[i][0] - nx * half * miter, line[i][1] - ny * half * miter]);
    }
    // Semicircle cap interior points, +normal side -> -normal side
    // around `sign * dir` (end cap sign=+1, start cap sign=-1, where
    // the traversal runs -normal -> +normal so inputs are negated).
    const cap = (c: [number, number], dir: [number, number], nrm: [number, number], sign: number) => {
      const capPts: [number, number][] = [];
      for (let k = 1; k < 4; k++) {
        const th = (k * Math.PI) / 4, co = Math.cos(th), si = Math.sin(th);
        capPts.push([c[0] + half * (nrm[0] * co + sign * dir[0] * si),
                     c[1] + half * (nrm[1] * co + sign * dir[1] * si)]);
      }
      return capPts;
    };
    const last = line.length - 1;
    const poly = [...left,
      ...cap(line[last], dirs[dirs.length - 1], norms[norms.length - 1], 1),
      ...right.reverse(),
      ...cap(line[0], dirs[0], [-norms[0][0], -norms[0][1]] as [number, number], -1)];
    out += 'M' + poly.map(pt => `${f(pt[0])} ${f(pt[1])}`).join('L') + 'Z';
  }
  return out;
}

function groupsFor(els: El[]): Group[] {
  const groups: Group[] = [];
  for (const e of els) {
    if (e.o === 0) {
      // Knockout: cut into the most recent filled group — not just
      // the last group. v52 required the group directly beneath, so
      // a knockout after a stroke (lock keyhole after its shackle,
      // briefcase/cross.case detail after the handle) or after
      // sibling fills (camera lens, mosque door, photo mountains,
      // gift ribbon) never cut anything and the glyph was a blob.
      let target: Group | undefined;
      for (let i = groups.length - 1; i >= 0; i--) {
        if (!groups[i].stroke && groups[i].opacity === 1) { target = groups[i]; break; }
      }
      if (target) {
        target.d += e.s ? strokeOutlineD('p' in e ? e.p : filledD(e), e.s) : filledD(e);
        target.knockout = true;
        continue;
      }
    }
    if (e.s) {
      groups.push({ d: 'p' in e ? e.p : circleD((e as any).c[0], (e as any).c[1], (e as any).c[2]), stroke: e.s, opacity: e.o ?? 1, n: 1 });
    } else if ((e.o ?? 1) === 1 && groups.length
        && !groups[groups.length - 1].stroke
        && groups[groups.length - 1].opacity === 1
        && !groups[groups.length - 1].knockout) {
      // Merge consecutive plain fills into one Path: fewer SVG host
      // views recreated on tab unfreeze. Same-colour fills union
      // under nonzero: circleD is clockwise to match rects and most
      // filled paths (music heads, badge discs overlap their base),
      // and the few counter-clockwise paths only ever merge with
      // same-winding or non-overlapping siblings (forward pair,
      // moon + stars in its hollow). A fill after a knockout group
      // starts a new group
      // so it can paint over the hole (badge discs). Strokes and
      // opacity<1 stay separate, preserving draw order.
      const lastG = groups[groups.length - 1];
      lastG.d += filledD(e); lastG.n++;
    } else {
      groups.push({ d: filledD(e), opacity: e.o ?? 1, n: 1 });
    }
  }
  return groups;
}

const GROUP_CACHE = new Map<string, Group[]>();
function cachedGroups(name: string): Group[] {
  let g = GROUP_CACHE.get(name);
  if (!g) { g = groupsFor(G[name] ?? G.circle); GROUP_CACHE.set(name, g); }
  return g;
}

/**
 * v53 optical normalization. Glyph ink bounds in the 24-unit box
 * vary: graduationcap/bell.badge/hands.sparkles span ~20 units and
 * dwarf neighbours in tiles, badge glyphs reach x/y 23, while the
 * tab glyphs house/book/bubble span only 16-18 beside 17.6-unit
 * filled circles (clock.fill/ellipsis.circle.fill). Scale outliers
 * about the centre; default 1 (no wrapper view) for everything else.
 */
const OPTICAL_SCALE: Record<string, number> = {
  'graduationcap.fill': 0.88, 'bell.badge.fill': 0.88,
  'hands.sparkles': 0.88, 'hands.sparkles.fill': 0.88,
  'envelope.badge.fill': 0.9,
  'person.crop.circle.badge.plus': 0.9, 'person.crop.circle.badge.clock': 0.9,
  house: 1.05, 'house.fill': 1.05,
  book: 1.05, 'book.fill': 1.05, 'book.pages.fill': 1.05,
  'text.bubble': 1.05, 'text.bubble.fill': 1.05,
};

export const IosGlyph = memo(function IosGlyph({
  name, size, color,
}: { name: string; size: number; color: string }) {
  const scale = OPTICAL_SCALE[name] ?? 1;
  const paths = cachedGroups(name).map((g, i) => g.stroke
    ? <Path key={i} d={g.d} fill="none" stroke={color} strokeWidth={g.stroke}
        strokeLinecap="round" strokeLinejoin="round" opacity={g.opacity} />
    // Knockout groups cut with even-odd; merged plain fills union
    // with nonzero; a lone fill keeps even-odd (leaf vein slit).
    : <Path key={i} d={g.d} fill={color} opacity={g.opacity}
        fillRule={g.knockout || g.n === 1 ? 'evenodd' : 'nonzero'} />);
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24"
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {scale === 1 ? paths
        : <SvgG transform={`translate(12 12) scale(${scale}) translate(-12 -12)`}>{paths}</SvgG>}
    </Svg>
  );
});
