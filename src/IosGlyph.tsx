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

const play = F('M7.9 6.2Q7.9 4.9 9 5.55L18.7 11.15Q20.1 12 18.7 12.85L9 18.45Q7.9 19.1 7.9 17.8Z');
const pause = [R(6.4, 5.2, 3.8, 13.6, 1.3), R(13.8, 5.2, 3.8, 13.6, 1.3)];
const check = S('M4.3 12.6 9.5 17.8 19.7 6', 2.9);
const xmark = S('M5.4 5.4l13.2 13.2M18.6 5.4L5.4 18.6', 2.9);
const book = [
  F('M12 5.6C10.2 4.3 7.8 3.7 5.2 3.7c-1.05 0-1.9.85-1.9 1.9v11.9c0 1.15.95 2.05 2.1 2 2.2-.1 4.4.3 6.6 1.05 2.2-.75 4.4-1.15 6.6-1.05 1.15.05 2.1-.85 2.1-2V5.6c0-1.05-.85-1.9-1.9-1.9C16.2 3.7 13.8 4.3 12 5.6Z'),
  F('M11.15 7.7a.85.85 0 0 1 1.7 0v11.15l-.85 1.7-.85-1.7Z', 0),
];
const bookClosed = [
  F('M7 3.1h10a2.6 2.6 0 0 1 2.6 2.6v12.6a2.6 2.6 0 0 1-2.6 2.6H7a2.6 2.6 0 0 1-2.6-2.6V5.7A2.6 2.6 0 0 1 7 3.1Z'),
  R(7.3, 5, 1.7, 14, 0.85, 0),
];
const bookPages = [
  F('M12 5.6C10.2 4.3 7.8 3.7 5.2 3.7c-1.05 0-1.9.85-1.9 1.9v11.9c0 1.15.95 2.05 2.1 2 2.2-.1 4.4.3 6.6 1.05 2.2-.75 4.4-1.15 6.6-1.05 1.15.05 2.1-.85 2.1-2V5.6c0-1.05-.85-1.9-1.9-1.9C16.2 3.7 13.8 4.3 12 5.6Z'),
  F('M11.15 7.7a.85.85 0 0 1 1.7 0v11.15l-.85 1.7-.85-1.7Z', 0),
  R(5.6, 8.2, 4.2, 1.65, 0.82, 0), R(5.6, 11.9, 4.2, 1.65, 0.82, 0),
  R(14.2, 8.2, 4.2, 1.65, 0.82, 0), R(14.2, 11.9, 4.2, 1.65, 0.82, 0),
];
const bell = [
  F('M10.5 4.2a1.5 1.5 0 0 1 3 0A6.2 6.2 0 0 1 18.2 10c0 3.7.8 5.2 1.6 6.4.3.5 0 1.1-.6 1.1H4.8c-.6 0-.9-.6-.6-1.1.8-1.2 1.6-2.7 1.6-6.4A6.2 6.2 0 0 1 10.5 4.2Z'),
  F('M9.9 18.7a2.1 2.1 0 0 0 4.2 0Z'),
];
const clock = [ring(12, 12, 7.85, 2.1), S('M12 6.8v5.3l3.8 2.35', 2.2)];
const clockFill = [C(12, 12, 8.9), S('M12 6.8v5.3l3.8 2.35', 2.35, 0)];
const person = [C(12, 8, 4.3), F('M3.4 20.8c.8-3.9 4.3-5.9 8.6-5.9s7.8 2 8.6 5.9Z')];
const lock = [R(4.8, 10.6, 14.4, 9.6, 2.6), S('M8 10.6V7.6a4 4 0 0 1 8 0v3', 2.5),
  F('M10.4 15.2a1.9 1.9 0 1 1 3.2 0l.5 2.6a.8.8 0 0 1-.8.8h-2.6a.8.8 0 0 1-.8-.8Z', 0)];
const shield = F('M12 3l7 2.4v5.4c0 4.8-3 8.4-7 10.2-4-1.8-7-5.4-7-10.2V5.4Z');
const moon = F('M20.4 15.2A8.8 8.8 0 1 1 8.8 3.6a7.2 7.2 0 1 0 11.6 11.6Z');
const sun = [C(12, 12, 4.9),
  S('M12 3.8v2M12 18.2v2M3.8 12h2M18.2 12h2M6.2 6.2l1.4 1.4M16.4 16.4l1.4 1.4M17.8 6.2l-1.4 1.4M7.6 16.4l-1.4 1.4', 2.2)];
const sunMin = [C(12, 12, 4),
  S('M12 5v1.6M12 17.4v1.6M5 12h1.6M17.4 12h1.6M7.1 7.1l1.1 1.1M15.8 15.8l1.1 1.1M16.9 7.1l-1.1 1.1M8.2 15.8l-1.1 1.1', 2)];
const trash = [
  F('M10.1 3.2h3.8l.8 1.9h4.7a.9.9 0 0 1 .9.9v1.3a.9.9 0 0 1-.9.9H4.6a.9.9 0 0 1-.9-.9V6a.9.9 0 0 1 .9-.9h4.7Z'),
  F('M5.7 10.1h12.6l-.7 8.7a2.1 2.1 0 0 1-2.1 1.9h-7a2.1 2.1 0 0 1-2.1-1.9Z'),
  R(8.9, 12.3, 1.7, 5.9, 0.85, 0), R(13.4, 12.3, 1.7, 5.9, 0.85, 0),
];
const envelope = [R(3.2, 5.8, 17.6, 12.8, 2.4), S('M4.4 8.1 12 13.9 19.6 8.1', 2.2, 0.0)];
const bubble = [
  F('M8.2 4h7.6a4.8 4.8 0 0 1 4.8 4.8v3.6a4.8 4.8 0 0 1-4.8 4.8H8.2a4.8 4.8 0 0 1-4.8-4.8V8.8A4.8 4.8 0 0 1 8.2 4Z'),
  F('M5 20.5c.9-1.15 1.3-2.45 1.2-3.9l4 1.45c-1.55 1.35-3.3 2.15-5.2 2.45Z'),
  R(7, 7, 10, 1.65, 0.82, 0), R(7, 9.85, 10, 1.65, 0.82, 0),
  R(7, 12.7, 6.4, 1.65, 0.82, 0),
];
const house = [
  F('M12 3q.7 0 1.3.55l7 6.15q.6.55.25 1.25t-1.05.55H18.4v7.7q0 1.7-1.7 1.7H7.3q-1.7 0-1.7-1.7V11.5H4.5q-.7 0-1.05-.55T3.7 9.7l7-6.15Q11.3 3 12 3Z'),
  R(10.05, 14.4, 3.9, 6.9, 1.95, 0),
];
const star = F('M12 2.9l2.65 5.66 6.19.77-4.56 4.26 1.19 6.13L12 16.7l-5.47 3.02 1.19-6.13L3.16 9.33l6.19-.77Z');
const heart = F('M12 20.6S3.4 15.2 3.4 9.4A4.9 4.9 0 0 1 12 6.4a4.9 4.9 0 0 1 8.6 3c0 5.8-8.6 11.2-8.6 11.2Z');
const location = [F('M19.8 3.4c.8-.3 1.6.5 1.3 1.3l-6.4 15.5c-.3.8-1.4.9-1.9.2l-3-5.9-5.9-3c-.7-.5-.6-1.6.2-1.9Z'),
  S('M11.2 13.4 17.8 6.2', 1.8, 0)];
const calendar = [R(3.8, 5.4, 16.4, 15.2, 2.6), R(6.4, 11.6, 11.2, 6.4, 1.2, 0),
  R(7.2, 2.8, 2.2, 4.8, 1.1), R(14.6, 2.8, 2.2, 4.8, 1.1)];
const camera = [R(3.2, 7, 17.6, 12.6, 3), F('M8.1 7.5 9.45 5.1A1.7 1.7 0 0 1 10.9 4.4h2.2a1.7 1.7 0 0 1 1.45.7L15.9 7.5Z'), C(12, 13.3, 3.4, 0.0)];
const photo = [S('M7.05 5.95h9.9a2.8 2.8 0 0 1 2.8 2.8v6.5a2.8 2.8 0 0 1-2.8 2.8h-9.9a2.8 2.8 0 0 1-2.8-2.8v-6.5a2.8 2.8 0 0 1 2.8-2.8Z', 2.1),
  C(8.2, 9.1, 1.7), F('M5.3 17.6 9.9 12.2l3.3 3.5 2.5-2.4 2.9 4.3c.3.5-.1 1-.7 1H6c-.6 0-1-.5-.7-1Z')];
const eye = [F('M12 5.6C7.4 5.6 3.9 9.2 3 12c.9 2.8 4.4 6.4 9 6.4s8.1-3.6 9-6.4c-.9-2.8-4.4-6.4-9-6.4Z'), C(12, 12, 3, 0.0)];
const doc = [
  F('M6.7 3.1h7.6l4.5 4.5v11.8a1.5 1.5 0 0 1-1.5 1.5H6.7a1.5 1.5 0 0 1-1.5-1.5V4.6a1.5 1.5 0 0 1 1.5-1.5Z'),
  F('M13.45 3.1h.85l4.5 4.5v.85h-5.35Z', 0),
  R(8.2, 10.6, 7.6, 1.65, 0.82, 0), R(8.2, 13.9, 7.6, 1.65, 0.82, 0),
  R(8.2, 17.2, 4.8, 1.65, 0.82, 0),
  F('M15.2 4 18 6.8h-2.8Z'),
];
const sparkles = [F('M10.8 2.8Q12.2 8.4 17.8 9.8Q12.2 11.2 10.8 16.8Q9.4 11.2 3.8 9.8Q9.4 8.4 10.8 2.8Z'),
  F('M18.4 13.8Q19.1 16.9 22 17.6Q19.1 18.3 18.4 21.4Q17.7 18.3 14.8 17.6Q17.7 16.9 18.4 13.8Z')];
const flame = F('M12.7 3.1c.5 3.3 2.1 5 3.8 6.6 1.4 1.5 2.6 2.9 2.6 4.9A7.3 6 0 0 1 4.5 14.6c0-2.3 1.4-4 3-5.8.4 1.2 1.3 2 2.5 2.6-.4-2.9.6-5.8 2.7-8.3Z');
const leaf = F('M20.4 3.6C11.4 3.8 5 8.2 4 16.8c-.2 1.6.4 3 1.4 3.8.2-5 3-10.2 8.2-13.6-4 4-6.2 8.8-6 13.4 7 .8 12.4-5 12.8-16.8Z');
const sealFill = F('M14.07 4.27A2.35 2.35 0 0 1 17.66 6.34A2.35 2.35 0 0 1 19.73 9.93A2.35 2.35 0 0 1 19.73 14.07A2.35 2.35 0 0 1 17.66 17.66A2.35 2.35 0 0 1 14.07 19.73A2.35 2.35 0 0 1 9.93 19.73A2.35 2.35 0 0 1 6.34 17.66A2.35 2.35 0 0 1 4.27 14.07A2.35 2.35 0 0 1 4.27 9.93A2.35 2.35 0 0 1 6.34 6.34A2.35 2.35 0 0 1 9.93 4.27A2.35 2.35 0 0 1 14.07 4.27Z');
const seal = [sealFill, C(12, 12, 6.5, 0)];
const globe = [ring(12, 12, 7.8, 2.2), S('M4.3 12h15.4M12 4.3c2.4 2.2 3.6 4.8 3.6 7.7s-1.2 5.5-3.6 7.7c-2.4-2.2-3.6-4.8-3.6-7.7s1.2-5.5 3.6-7.7Z', 2)];
const gift = [F('M11.2 9.6C8.4 9.6 5.8 8.2 5.8 6.2c0-1.7 1.5-2.8 3.1-2.3 1.8.6 2.7 2.9 2.3 5.7Z'),
  F('M12.8 9.6c2.8 0 5.4-1.4 5.4-3.4 0-1.7-1.5-2.8-3.1-2.3-1.8.6-2.7 2.9-2.3 5.7Z'),
  C(8.3, 6.7, 1.05, 0), C(15.7, 6.7, 1.05, 0),
  R(3.8, 9.8, 16.4, 3.6, 1.4), R(5.2, 14.3, 13.6, 6.7, 1.6),
  R(10.7, 9.8, 2.6, 11.2, 0.6, 0), C(12, 8.4, 1.7)];
const share = [S('M12 13.6V4.6M8.5 8.1 12 4.6l3.5 3.5', 2.4),
  S('M5 10.8v6.6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6.6', 2.4)];
const download = [S('M12 4.6v9.4M8.5 10.5 12 14l3.5-3.5', 2.4),
  S('M5 10.8v6.6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6.6', 2.4)];
const pencil = F('M4.8 19.2 6.37 14.37 15.87 4.87a2.3 2.3 0 0 1 3.26 3.26L9.63 17.63Z');
const mic = [R(8.7, 2.7, 6.6, 11.2, 3.3),
  S('M5.6 10.5a6.4 6.4 0 0 0 12.8 0M12 16.9v2.5', 2.5), R(8.6, 19.4, 6.8, 1.9, 0.95)];
const phone = F('M6.6 3.8c.6-.2 1.3.1 1.6.7l1.6 3.2c.3.6.2 1.3-.3 1.8l-1.2 1.1a13.6 13.6 0 0 0 5.1 5.1l1.1-1.2c.5-.5 1.2-.6 1.8-.3l3.2 1.6c.6.3.9 1 .7 1.6l-.8 2.3c-.2.6-.8 1-1.4 1C10.4 20 4 13.6 3.7 6c0-.6.4-1.2 1-1.4Z');
const bolt = F('M13.6 2.4 4.6 13.6h5.4L8.4 21.6 19.4 10h-5.6Z');
const target = [ring(12, 12, 7.82, 2.15), ring(12, 12, 4.55, 2.15), C(12, 12, 1.85)];
const waveform = [R(3.45, 8.25, 2.3, 7.5, 1.15), R(7.15, 5.75, 2.3, 12.5, 1.15),
  R(10.85, 4, 2.3, 16, 1.15), R(14.55, 6.5, 2.3, 11, 1.15), R(18.25, 8.75, 2.3, 6.5, 1.15)];
const speakerWaves = S('M15.9 9.5a3.4 3.4 0 0 1 0 5M18.7 6.7a8.5 8.5 0 0 1 0 10.6', 2.3);
const speaker = [F('M3.8 10v4a1.2 1.2 0 0 0 1.2 1.2h2.2l5 4a1.2 1.2 0 0 0 1.9-.9V5.7a1.2 1.2 0 0 0-1.9-.9l-5 4H5A1.2 1.2 0 0 0 3.8 10Z'),
  speakerWaves];
const music = [F('M9.3 17.9V5.7L19.8 3.8v11.9h-2.1V6.7L11.4 8v9.9Z'), C(6.9, 17.9, 2.6), C(17.6, 15.7, 2.6)];
const repeat = [S('M17.4 8H8.4a3.6 3.6 0 0 0-3.6 3.6v.8', 2.3),
  S('M6.6 16h9a3.6 3.6 0 0 0 3.6-3.6v-.8', 2.3),
  F('M16.7 5.1Q16.7 4.4 17.4 4.9L19.9 7.1Q20.6 8 19.9 8.9L17.4 11.1Q16.7 11.6 16.7 10.9Z'),
  F('M7.3 18.9Q7.3 19.6 6.6 19.1L4.1 16.9Q3.4 16 4.1 15.1L6.6 12.9Q7.3 12.4 7.3 13.1Z')];
const shuffle = [S('M4.2 7.4h2.8c4.2 0 4.2 9.2 8.4 9.2h3M4.2 16.6h2.8c1.6 0 2.7-1.4 3.7-3.3M13.3 10.7c1-1.9 2.1-3.3 3.7-3.3h3', 2.3),
  S('M17.1 4.8 20 7.4l-2.9 2.6M17.1 14l2.9 2.6-2.9 2.6', 2.3)];
const sliders = [S('M4.6 6.4h14.8M4.6 12h14.8M4.6 17.6h14.8', 2.1),
  C(9, 6.4, 2.45), C(15.5, 12, 2.45), C(8, 17.6, 2.45)];
const search = [ring(10.8, 10.8, 6.2, 2.5), S('M15.6 15.6 19.5 19.5', 2.9)];
const hands = [F('M2.6 20.6c-.9-1-1.3-2.4-1.3-4.2V10a1.15 1.15 0 0 1 2.3 0v2.4c0 .45.85.45.85 0V7.8a1.15 1.15 0 0 1 2.3 0v4.6c0 .45.85.45.85 0V9a1.15 1.15 0 0 1 2.3 0v5.6c0 3.2-2 5.8-5 6.2-1 .1-1.9-.1-2.6-.2Z'),
  F('M21.4 20.6c.9-1 1.3-2.4 1.3-4.2V10a1.15 1.15 0 0 0-2.3 0v2.4c0 .45-.85.45-.85 0V7.8a1.15 1.15 0 0 0-2.3 0v4.6c0 .45-.85.45-.85 0V9a1.15 1.15 0 0 0-2.3 0v5.6c0 3.2 2 5.8 5 6.2 1 .1 1.9-.1 2.6-.2Z'),
  F('M12 1.4Q12.6 4.4 15.6 5Q12.6 5.6 12 8.6Q11.4 5.6 8.4 5Q11.4 4.4 12 1.4Z')];
const mosque = [F('M7 20V9.6h1.4c0-3.1 3-4.5 3.6-6.1.6 1.6 3.6 3 3.6 6.1H17V20Z'),
  F('M3.6 20V7.2l1.1-3 1.1 3V20Z'), F('M18.2 20V7.2l1.1-3 1.1 3V20Z'),
  F('M10.2 20v-4.2a1.8 1.8 0 0 1 3.6 0V20Z', 0),
  C(8.6, 12.6, 1, 0), C(15.4, 12.6, 1, 0),
  C(12, 3, 0.8), R(3.1, 9.8, 3.2, 1.2, 0.6), R(17.7, 9.8, 3.2, 1.2, 0.6),
  R(3.1, 20, 17.8, 1.2, 0.6)];
const horizonDome = F('M6.2 16.4a5.8 5.8 0 0 1 11.6 0Z');
const horizonLine = S('M4 19.8h16', 2.2);
const sunrise = [S('M12 9.2V4.4M8.8 7.6l3.2-3.2 3.2 3.2', 2.3),
  horizonDome, horizonLine];
const sunset = [S('M12 3.6v5.6M8.8 6l3.2 3.2L15.2 6', 2.3),
  horizonDome, horizonLine];

const speakerOutline = [
  S('M4.9 10.2v3.6a.6.6 0 0 0 .6.6h1.8l4.6 3.7a.6.6 0 0 0 1-.5V6.4a.6.6 0 0 0-1-.5L7.3 9.6H5.5a.6.6 0 0 0-.6.6Z', 2.2),
  speakerWaves];
const circlepath = [S('M5.1 10.8A7 7 0 0 1 16.5 6.6M18.9 13.2A7 7 0 0 1 7.5 17.4', 2.4),
  F('M18.2 4.7Q18.9 4.5 19 5.4L19.2 8.2Q19.2 9.3 18.1 8.9L15.2 8.3Q14.3 8 14.9 7.2Z'),
  F('M5.8 19.3Q5.1 19.5 5 18.6L4.8 15.8Q4.8 14.7 5.9 15.1L8.8 15.7Q9.7 16 9.1 16.8Z')];
const lockShieldFill = [shield,
  F('M9.5 11.7V9.7a2.5 2.5 0 0 1 5 0v2h-1.7V9.7a.8.8 0 0 0-1.6 0v2Z', 0),
  R(8.7, 11.7, 6.6, 5.1, 1.3, 0),
  F('M11.05 14a1.1 1.1 0 1 1 1.9 0l.3 1.7a.55.55 0 0 1-.55.55h-1.4a.55.55 0 0 1-.55-.55Z')];
const lockShield = [S('M12 4l6 2v4.6c0 4.1-2.6 7.2-6 8.7-3.4-1.5-6-4.6-6-8.7V6L12 4Z', 2.1),
  F('M9.5 11.7V9.7a2.5 2.5 0 0 1 5 0v2h-1.7V9.7a.8.8 0 0 0-1.6 0v2Z'),
  R(8.7, 11.7, 6.6, 5.1, 1.3),
  F('M11.05 14a1.1 1.1 0 1 1 1.9 0l.3 1.7a.55.55 0 0 1-.55.55h-1.4a.55.55 0 0 1-.55-.55Z', 0)];
const eyeOutline = [S('M12 6.5C7.9 6.5 4.7 9.5 3.9 12c.8 2.5 4 5.5 8.1 5.5s7.3-3 8.1-5.5c-.8-2.5-4-5.5-8.1-5.5Z', 2.1), ring(12, 12, 2.6, 2.1)];
const bellOutline = [C(12, 4.3, 1.25),
  S('M5.2 17.4h13.6c-.9-1.5-1.9-3.4-1.9-6.1a4.9 4.9 0 0 0-9.8 0c0 2.7-1 4.6-1.9 6.1Z', 2.1),
  F('M9.9 18.9a2.1 2.1 0 0 0 4.2 0Z')];
const sunHorizon = [S('M12 3.8v2.6M5 6.4l1.9 1.9M19 6.4l-1.9 1.9M3.6 11.8h2.4M18 11.8h2.4', 2.2),
  horizonDome, horizonLine];
const photoFill = [R(3.2, 4.9, 17.6, 14.2, 2.8), C(8.2, 9.1, 1.7, 0.0),
  F('M4.6 20.6 9.9 12.2l3.3 3.5 2.5-2.4 3 7.3Z', 0.0)];
const G: Record<string, El[]> = {
  'play.fill': [play],
  'play.circle.fill': [C(12, 12, 8.9),
    F('M10 7.9Q10 6.9 10.9 7.4L15.9 11Q16.9 12 15.9 13L10.9 16.6Q10 17.1 10 16.1Z', 0)],
  'pause.fill': pause,
  'pause.circle.fill': [C(12, 12, 8.9), R(8.1, 8, 2.9, 8, 1, 0), R(13, 8, 2.9, 8, 1, 0)],
  'stop.fill': [R(5.2, 5.2, 13.6, 13.6, 2.6)],
  'backward.fill': [F('M11 6.7Q11 5.4 9.9 6.05L4.7 11.1Q3.5 12 4.7 12.9L9.9 17.95Q11 18.6 11 17.3Z'),
    F('M20.4 6.7Q20.4 5.4 19.3 6.05L14.1 11.1Q12.9 12 14.1 12.9L19.3 17.95Q20.4 18.6 20.4 17.3Z')],
  'backward.end.fill': [R(4.2, 5.4, 2.7, 13.2, 1.2),
    F('M19.8 6.7Q19.8 5.4 18.6 6.1L10.7 11.15Q9.4 12 10.7 12.85L18.6 17.9Q19.8 18.6 19.8 17.3Z')],
  'forward.fill': [F('M3.6 6.7Q3.6 5.4 4.7 6.05L9.9 11.1Q11.1 12 9.9 12.9L4.7 17.95Q3.6 18.6 3.6 17.3Z'),
    F('M13 6.7Q13 5.4 14.1 6.05L19.3 11.1Q20.5 12 19.3 12.9L14.1 17.95Q13 18.6 13 17.3Z')],
  'forward.end.fill': [R(17.1, 5.4, 2.7, 13.2, 1.2),
    F('M4.2 6.7Q4.2 5.4 5.4 6.1L13.3 11.15Q14.6 12 13.3 12.85L5.4 17.9Q4.2 18.6 4.2 17.3Z')],
  'speaker.wave.2': speakerOutline, 'speaker.wave.2.fill': speaker,
  waveform, repeat, shuffle,
  'music.note': music,
  'music.note.list': [S('M3.8 7.4h3.4M3.8 12h3.4M3.8 16.6h3.4', 2.3),
    F('M13.4 17.2V7l6.9-1.7v10.2h-1.8V8l-3.3.8v8.4Z'), C(11.5, 17.2, 2.15), C(18.6, 15.5, 2.15)],
  photo, 'photo.fill': photoFill,
  'list.bullet': [C(4.4, 6.6, 1.65), C(4.4, 12, 1.65), C(4.4, 17.4, 1.65),
    S('M9.6 6.6H19.8M9.6 12H19.8M9.6 17.4H19.8', 2.4)],
  'arrow.down': [S('M12 4.6v14.8M7.2 14.6 12 19.4l4.8-4.8', 2.5)],
  'arrow.up': [S('M12 19.4V4.6M7.2 9.4 12 4.6l4.8 4.8', 2.5)],
  'line.3.horizontal': [S('M4.6 7.2h14.8M4.6 12h14.8M4.6 16.8h14.8', 2.5)],
  'chevron.left': [S('M14.9 5.1 9 12l5.9 6.9', 2.5)],
  'chevron.right': [S('M9.1 5.1 15 12l-5.9 6.9', 2.5)],
  'chevron.down': [S('M5.1 9.1 12 15l6.9-5.9', 2.5)],
  'chevron.up': [S('M5.1 14.9 12 9l6.9 5.9', 2.5)],
  'arrow.right': [S('M4.6 12h14.8M14.6 7.2 19.4 12l-4.8 4.8', 2.5)],
  'arrow.right.circle.fill': [C(12, 12, 8.9),
    F('M7.25 10.8H13.85L11.7 8.65A1.2 1.2 0 0 1 13.4 6.95L17.6 11.15A1.2 1.2 0 0 1 17.6 12.85L13.4 17.05A1.2 1.2 0 0 1 11.7 15.35L13.85 13.2H7.25A1.2 1.2 0 0 1 7.25 10.8Z', 0)],
  'arrow.up.circle.fill': [C(12, 12, 8.9),
    F('M10.8 16.75V10.15L8.65 12.3A1.2 1.2 0 0 1 6.95 10.6L11.15 6.4A1.2 1.2 0 0 1 12.85 6.4L17.05 10.6A1.2 1.2 0 0 1 15.35 12.3L13.2 10.15V16.75A1.2 1.2 0 0 1 10.8 16.75Z', 0)],
  'arrow.up.right': [S('M6.6 17.4 17 7M9.8 6.6h7.6v7.6', 2.5)],
  'arrow.down.circle': [ring(12, 12, 7.8, 2.2), S('M12 7.8v8.4M8.4 12.6 12 16.2l3.6-3.6', 2.4)],
  'arrow.down.circle.fill': [C(12, 12, 8.9),
    F('M13.2 7.25V13.85L15.35 11.7A1.2 1.2 0 0 1 17.05 13.4L12.85 17.6A1.2 1.2 0 0 1 11.15 17.6L6.95 13.4A1.2 1.2 0 0 1 8.65 11.7L10.8 13.85V7.25A1.2 1.2 0 0 1 13.2 7.25Z', 0)],
  'arrow.clockwise': [S('M18.88 9.74A7.1 7.1 0 1 1 11.44 5.36', 2.5),
    F('M16.5 5.05 12.6 7.7Q11.7 8.2 11.7 7.2V4.1Q11.7 3.1 12.6 3.6Z')],
  'arrow.counterclockwise': [S('M5.12 9.74A7.1 7.1 0 1 0 12.56 5.36', 2.5),
    F('M7.5 5.05 11.4 7.7Q12.3 8.2 12.3 7.2V4.1Q12.3 3.1 11.4 3.6Z')],
  'arrow.triangle.2.circlepath': circlepath,
  'arrow.uturn.backward.circle.fill': [C(12, 12, 8.9),
    F('M9.9 9.71H13.76A4.09 4.09 0 0 1 17.85 13.8v3.08A1.1 1.1 0 0 1 15.65 16.88V13.8A1.89 1.89 0 0 0 13.76 11.91H9.9l1.82 1.82A1.1 1.1 0 0 1 10.17 15.28L6.47 11.59A1.1 1.1 0 0 1 6.47 10.04L10.17 6.34A1.1 1.1 0 0 1 11.72 7.89Z', 0)],
  globe, 'bolt.fill': [bolt],
  ellipsis: [C(5, 12, 1.9), C(12, 12, 1.9), C(19, 12, 1.9)],
  'ellipsis.circle': [ring(12, 12, 7.85, 2.1), C(7.75, 12, 1.55), C(12, 12, 1.55), C(16.25, 12, 1.55)],
  'ellipsis.circle.fill': [C(12, 12, 8.9), C(7.75, 12, 1.55, 0), C(12, 12, 1.55, 0), C(16.25, 12, 1.55, 0)],
  xmark: [xmark],
  'xmark.circle.fill': [C(12, 12, 8.9), F('M12 10.09L14.75 7.35A1.35 1.35 0 0 1 16.65 9.25L13.91 12L16.65 14.75A1.35 1.35 0 0 1 14.75 16.65L12 13.91L9.25 16.65A1.35 1.35 0 0 1 7.35 14.75L10.09 12L7.35 9.25A1.35 1.35 0 0 1 9.25 7.35Z', 0)],
  magnifyingglass: search,
  'slider.horizontal.3': sliders,
  'square.and.arrow.up': share,
  'square.and.arrow.down': download,
  'rectangle.portrait.and.arrow.right': [
    S('M13.8 5H6.2a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h7.6M13.8 5v3.2M13.8 15.8V19', 2.4),
    S('M10 12h9.2M16.4 8.6 19.8 12l-3.4 3.4', 2.4)],
  book, 'book.fill': book, 'book.closed': bookClosed, 'book.closed.fill': bookClosed,
  'book.pages.fill': bookPages, 'text.book.closed': [...bookClosed,
    R(10.6, 7.2, 6.4, 1.7, 0.85, 0), R(10.6, 10.85, 6.4, 1.7, 0.85, 0),
    R(10.6, 14.5, 4.4, 1.7, 0.85, 0)], 'text.book.closed.fill': [...bookClosed,
    R(10.6, 7.2, 6.4, 1.7, 0.85, 0), R(10.6, 10.85, 6.4, 1.7, 0.85, 0),
    R(10.6, 14.5, 4.4, 1.7, 0.85, 0)],
  'character.book.closed.fill': [...bookClosed,
    F('M14.3 7.4 17.7 16.8h-2.15l-.6-1.9h-2.3l-.6 1.9H10.9Z M14.3 11.1l.75 2.2h-1.5Z', 0)],
  character: [S('M4.2 6.6h8.4M8.4 4.3v2.3M8.4 8.6C7.7 11.1 6 13.4 4.2 14.9M8.4 8.6c.8 2.5 2.4 4.6 4.5 6M13.6 19.8l3-6.8 3 6.8M15.3 17.2h2.6', 2.3)],
  bookmark: [S('M7.05 4.25h9.9v15.35l-4.95-3.57-4.95 3.57L7.05 4.25', 2.3)],
  'bookmark.fill': [F('M7.1 3.1h9.8a1.2 1.2 0 0 1 1.2 1.2v16.6l-6.1-4.4-6.1 4.4V4.3a1.2 1.2 0 0 1 1.2-1.2Z')],
  'note.text': [R(5.2, 3.1, 13.6, 17.8, 1.8),
    R(8.2, 6.6, 7.6, 1.65, 0.82, 0), R(8.2, 10.1, 7.6, 1.65, 0.82, 0),
    R(8.2, 13.6, 7.6, 1.65, 0.82, 0), R(8.2, 17.1, 4.8, 1.65, 0.82, 0)], 'doc.text.fill': doc,
  textformat: [S('M5.4 19.2 12 5.2l6.6 14M8.2 15.2h7.6', 2.5)],
  'textformat.size': [S('M3.8 18.4 6.7 10l2.9 8.4M5.4 15.8h2.6', 2.2),
    S('M13.4 18.4 16.5 5.4l3.1 13M15.1 14.6h2.8', 2.3)],
  target, pencil: [pencil, S('M7.04 15.04 8.96 16.96', 1.7, 0), S('M13.94 8.14 15.86 9.66', 1.7, 0)],
  trash, 'trash.fill': trash,
  'camera.fill': camera,
  checkmark: [check],
  'checkmark.circle': [ring(12, 12, 7.8, 2.2), S('M7.4 12.5 10.6 15.7 16.6 9.2', 2.5)],
  'checkmark.circle.fill': [C(12, 12, 8.9), S('M7.1 12.6 10.5 16 17.1 8.8', 2.7, 0)],
  'checkmark.seal.fill': [sealFill, S('M7.6 12.5 10.7 15.6 16.6 9.2', 2.6, 0)],
  'checkmark.shield.fill': [shield, S('M8.1 12.3 10.9 15.1 16.1 9.4', 2.5, 0)],
  seal,
  'exclamationmark.circle.fill': [C(12, 12, 8.9), R(10.7, 6.3, 2.6, 6.7, 1.3, 0), C(12, 16.2, 1.5, 0)],
  'info.circle.fill': [C(12, 12, 8.9), C(12, 7.8, 1.5, 0), R(10.7, 11, 2.6, 6.7, 1.3, 0)],
  circle: [ring(12, 12, 7.8, 2.2)],
  'circle.dashed': [S('M10.91 4.28A7.8 7.8 0 0 1 13.09 4.28M16.69 5.77A7.8 7.8 0 0 1 18.23 7.31M19.72 10.91A7.8 7.8 0 0 1 19.72 13.09M18.23 16.69A7.8 7.8 0 0 1 16.69 18.23M13.09 19.72A7.8 7.8 0 0 1 10.91 19.72M7.31 18.23A7.8 7.8 0 0 1 5.77 16.69M4.28 13.09A7.8 7.8 0 0 1 4.28 10.91M5.77 7.31A7.8 7.8 0 0 1 7.31 5.77', 2.2)],
  'circle.dotted': [C(12, 4.45, 1.35), C(15.77, 5.46, 1.35), C(18.54, 8.22, 1.35), C(19.55, 12, 1.35), C(18.54, 15.77, 1.35), C(15.77, 18.54, 1.35), C(12, 19.55, 1.35), C(8.22, 18.54, 1.35), C(5.46, 15.78, 1.35), C(4.45, 12, 1.35), C(5.46, 8.22, 1.35), C(8.22, 5.46, 1.35)],
  'circle.lefthalf.filled': [ring(12, 12, 7.8, 2.2), F('M12 4.2a7.8 7.8 0 0 0 0 15.6Z')],
  minus: [S('M4.6 12h14.8', 2.9)],
  'minus.circle': [ring(12, 12, 7.8, 2.2), S('M8.1 12h7.8', 2.6)],
  plus: [S('M12 4.6v14.8M4.6 12h14.8', 2.9)],
  'mic.fill': mic,
  'wifi.slash': [F('M3.23 8.83A12.4 12.4 0 0 1 20.77 8.83L19.35 10.25A10.4 10.4 0 0 0 4.65 10.25Z'),
    F('M5.71 11.31A8.9 8.9 0 0 1 18.29 11.31L16.88 12.72A6.9 6.9 0 0 0 7.12 12.72Z'),
    F('M8.18 13.78A5.4 5.4 0 0 1 15.82 13.78L14.4 15.2A3.4 3.4 0 0 0 9.6 15.2Z'),
    C(12, 17.6, 1.7), S('M5.2 5.2 18.8 18.8', 3.6, 0), S('M5.2 5.2 18.8 18.8', 2.2)],
  'app.badge': [R(3.2, 6.8, 14, 14, 3.3), C(17.5, 6.4, 4.2, 0), C(17.5, 6.4, 3.4)],
  'person.fill': person,
  'person.2.fill': [C(8.6, 8.4, 3.7), F('M2 20.4c.7-3.5 3.4-5.3 6.6-5.3s5.9 1.8 6.6 5.3Z'),
    C(16.6, 9.3, 2.9), F('M15.9 20.4c.1-2.8 1.1-4.8 2.9-5.1 1.6-.2 2.8 1.9 2.9 5.1Z')],
  'person.crop.circle': [ring(12, 12, 7.9, 2), C(12, 10, 2.9),
    F('M6.2 18.2c1.1-2.5 3.3-3.8 5.8-3.8s4.7 1.3 5.8 3.8c-1.7 1.3-3.7 2-5.8 2s-4.1-.7-5.8-2Z')],
  'person.crop.circle.fill': [C(12, 12, 8.9), C(12, 9.4, 3.3, 0),
    F('M6.38 18.9a8.9 8.9 0 0 0 11.24 0c-1.3-2.9-3.3-4.5-5.62-4.5s-4.32 1.6-5.62 4.5Z', 0)],
  'person.crop.circle.badge.plus': [C(10.3, 10.3, 8.6), C(10.3, 8.7, 2.9, 0),
    F('M4.91 17a8.6 8.6 0 0 0 7.37 1.66A5.5 5.5 0 0 1 13.81 13.81c-1.2-.5-2.5-.71-3.51-.71s-4.1 1.3-5.39 3.9Z', 0),
    F('M12.28 18.66A5.5 5.5 0 0 1 18.66 12.28A8.6 8.6 0 0 1 12.28 18.66Z', 0), C(17.7, 17.7, 4.6),
    F('M16.8 15.2h1.8v1.6h1.6v1.8h-1.6v1.6h-1.8v-1.6h-1.6v-1.8h1.6Z', 0)],
  'person.crop.circle.badge.clock': [C(10.3, 10.3, 8.6), C(10.3, 8.7, 2.9, 0),
    F('M4.91 17a8.6 8.6 0 0 0 7.37 1.66A5.5 5.5 0 0 1 13.81 13.81c-1.2-.5-2.5-.71-3.51-.71s-4.1 1.3-5.39 3.9Z', 0),
    F('M12.28 18.66A5.5 5.5 0 0 1 18.66 12.28A8.6 8.6 0 0 1 12.28 18.66Z', 0), C(17.7, 17.7, 4.6),
    S('M17.7 15.3v2.5l1.8 1.05', 2.0, 0)],
  'square.and.pencil': [S('M13.8 4.8H6.2a2 2 0 0 0-2 2v10.4a2 2 0 0 0 2 2h10.4a2 2 0 0 0 2-2V11', 2.2),
    F('M8.8 15.2 11.49 14.77 17.43 8.83 15.17 6.57 9.23 12.51Z'),
    F('M15.87 5.87 17.22 4.52A1.6 1.6 0 0 1 19.48 6.78L18.13 8.13Z')],
  'lock.shield': lockShield, 'lock.shield.fill': lockShieldFill,
  'lock.rotation': [S('M18.8 7A8.2 8.2 0 0 0 7.4 4.7', 2.1), F('M5.1 2.4 7.9 5.2 4.2 6Z'),
    S('M5.2 17A8.2 8.2 0 0 0 16.6 19.3', 2.1), F('M18.9 21.6 16.1 18.8 19.8 18Z'),
    R(7.2, 11.2, 9.6, 7.2, 1.9), S('M9.5 11.2V9a2.5 2.5 0 0 1 5 0v2.2', 2.1), C(12, 14.7, 1.25, 0)], 'lock.fill': lock,
  'phone.fill': [phone],
  eye: eyeOutline, 'eye.fill': eye,
  'eye.slash.fill': [...eye, F('M9.1 6 10.86 7.74 7.74 10.86 5.3 8.4 6.6 7.4 8.3 6.4Z', 0),
    F('M14.9 18 13.14 16.26 16.26 13.14 18.7 15.6 17.4 16.6 15.7 17.6Z', 0),
    S('M4.2 4.2 19.8 19.8', 2.3)],
  'envelope.fill': envelope,
  'envelope.badge.fill': [R(2.25, 7.75, 17.6, 12.8, 2.4),
    S('M3.45 10.05 11.05 15.85 14.25 13.45', 2.2, 0),
    F('M12.55 7.75A5.1 5.1 0 0 0 19.85 12.15L19.85 7.75Z', 0), C(17.65, 7.55, 4.1)],
  clock, 'clock.fill': clockFill,
  'clock.arrow.circlepath': [S('M4.3 10.2A7.9 7.9 0 1 0 7.5 5.5', 2.2),
    S('M12 7.6v4.6l3.2 2', 2.2), F('M4.2 6.6 9 6 6.7 2.6Z')],
  calendar,
  bell: bellOutline, 'bell.fill': bell,
  'bell.badge.fill': [/* badge-gap */F('M10.2 4.4a5.4 5.4 0 0 1 5.4 5.4c0 3.2.7 4.6 1.4 5.7.3.4 0 1-.5 1H3.9c-.5 0-.8-.6-.5-1 .7-1.1 1.4-2.5 1.4-5.7a5.4 5.4 0 0 1 5.4-5.4Z'),
    F('M8.5 18.2a1.7 1.7 0 0 0 3.4 0Z'), C(18.8, 5.2, 3.6)],
  'bell.slash': [...bellOutline, S('M5 5l14 14', 2.3)],
  'bell.slash.fill': [...bell, S('M8.4 8.4l7.4 7.4', 4, 0), S('M5 5l14 14', 2.3)],
  'location.fill': location,
  'location.north.fill': [F('M12 2.8l6.4 17.6c.2.7-.6 1.2-1.2.8L12 18.4l-5.2 2.8c-.6.4-1.4-.1-1.2-.8Z')],
  'location.north.line.fill': [F('M12 2.6l5.8 15.8c.2.7-.6 1.2-1.2.8L12 16.4l-4.6 2.8c-.6.4-1.4-.1-1.2-.8Z'),
    R(8.8, 19.8, 6.4, 2.1, 1.05)],
  'location.slash.fill': [location[0], S('M10 10l3.8 3.8', 3.6, 0), S('M5 5l14 14', 2.3)],
  'mappin.and.ellipse': [F('M12 16.8S6.4 12.8 6.4 8.6A5.6 5.6 0 0 1 17.6 8.6c0 4.2-5.6 8.2-5.6 8.2Z'),
    C(12, 8.6, 2.3, 0),
    F('M5 19.6a7 2.1 0 1 0 14 0a7 2.1 0 1 0-14 0ZM7.4 19.6a4.6 0.9 0 1 1 9.2 0a4.6 0.9 0 1 1-9.2 0Z')],
  'sun.horizon': sunHorizon, 'sun.horizon.fill': sunHorizon,
  'sunrise.fill': sunrise, 'sunset.fill': sunset,
  'sun.max.fill': sun, 'sun.min.fill': sunMin,
  'moon.fill': [moon],
  'moon.stars.fill': [moon, F('M18.6 3.4l.7 2.4 2.4.7-2.4.7-.7 2.4-.7-2.4-2.4-.7 2.4-.7Z'),
    F('M20.6 10.4l.5 1.7 1.7.5-1.7.5-.5 1.7-.5-1.7-1.7-.5 1.7-.5Z')],
  'moon.zzz.fill': [moon, S('M16.2 3.8h4.2l-4.2 4.6h4.2', 2.1)],
  'hands.sparkles': hands, 'hands.sparkles.fill': hands,
  house, 'house.fill': house,
  'building.columns.fill': mosque,
  airplane: [F('M20.84 3.16L17.98 8.28L16.99 9.27L19.71 17.32L18.18 18.85L12.4 13.86L10.01 15.99L11.27 19.64L10.07 20.84L6.88 17.12L3.16 13.93L4.36 12.73L8.01 13.99L10.14 11.6L5.15 5.82L6.68 4.29L14.73 7.01L15.72 6.02Z')],
  'fork.knife': [S('M7.2 3.2v6.6M4.2 3.2v3.8a3 3 0 0 0 6 0V3.2M7.2 12.4v8.4', 2.2),
    F('M17.2 3.2c1.7 2.1 2.3 4.8 1.7 7.3-.3 1.3-1.3 2-2.6 2.1v8.2h-2.5V3.2Z')],
  'heart.fill': [heart],
  'flame.fill': [flame],
  'cross.case.fill': [R(3.2, 7, 17.6, 13.2, 2.8), S('M9.2 7V5.2A1.6 1.6 0 0 1 10.8 3.6h2.4a1.6 1.6 0 0 1 1.6 1.6V7', 2.2),
    F('M10.7 10.2h2.6v2.3h2.3v2.6h-2.3v2.3h-2.6v-2.3H8.4v-2.6h2.3Z', 0)],
  'leaf.fill': [leaf],
  sparkles,
  'text.bubble': bubble, 'text.bubble.fill': bubble,
  'questionmark.circle.fill': [C(12, 12, 8.9),
    S('M9.43 10.41L9.42 9.77L9.56 9.14L9.86 8.57L10.29 8.09L10.83 7.73L11.44 7.51L12.08 7.45L12.72 7.55L13.31 7.80L13.82 8.20L14.22 8.70L14.49 9.29L14.60 9.93L14.55 10.57L14.34 11.18L13.99 11.72L13.44 12.02L12.91 12.25L12.44 12.50L12.12 12.83L12.00 13.30', 2.5, 0), C(12, 16.2, 1.5, 0)],
  'star.fill': [star],
  'graduationcap.fill': [F('M12 4.8 21.2 9.4 12 14 2.8 9.4Z'),
    F('M6.6 11.6v4.8c0 1.6 2.4 2.9 5.4 2.9s5.4-1.3 5.4-2.9v-4.8L12 14.2Z'),
    S('M19.8 9.8v6.2', 2.3), C(19.8, 17.7, 1.75)],
  'briefcase.fill': [S('M9 8.2V6.2A1.8 1.8 0 0 1 10.8 4.4h2.4A1.8 1.8 0 0 1 15 6.2v2', 2.1),
    R(2.6, 8.2, 18.8, 12.2, 2.4), R(2.6, 12.7, 18.8, 1.1, 0, 0), R(10, 11.7, 4, 3.1, 0.8)],
  'gift.fill': gift,
  'brain.fill': [F('M11.3 5.2C10.6 4 9.3 3.4 7.9 3.7 6.2 4.1 5 5.4 4.8 7.1 3.4 7.9 2.7 9.4 3 11c-.9 1.5-.6 3.5.7 4.7-.2 2.2 1.4 4.1 3.6 4.3.6 1 1.8 1.6 3 1.4l.9-.1V6.4c0-.5 0-.9.1-1.2Z'),
    S('M6 8.4 7.4 9.2 7.2 10.7M9.6 12.9l-1.6.9.2 1.7', 1.9, 0),
    F('M12.7 5.2C13.4 4 14.7 3.4 16.1 3.7c1.7.4 2.9 1.7 3.1 3.4 1.4.8 2.1 2.3 1.8 3.9.9 1.5.6 3.5-.7 4.7.2 2.2-1.4 4.1-3.6 4.3-.6 1-1.8 1.6-3 1.4l-.9-.1V6.4c0-.5 0-.9-.1-1.2Z'),
    S('M18 8.4l-1.4.8.2 1.5M14.4 12.9l1.6.9-.2 1.7', 1.9, 0)],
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
// A fill starting with relative 'm' is fine alone but lands relative
// to the previous subpath once merged into a group (v54: repeat /
// shuffle second arrowheads landed outside the box). Absolutise the
// first moveto (relative to origin = same point) before merging.
const absM = (d: string): string =>
  d.replace(/^m\s*(-?[\d.]+)[ ,](-?[\d.]+)/, 'M$1 $2');
const filledD = (e: El): string =>
  'c' in e ? circleD(e.c[0], e.c[1], e.c[2])
  : 'r' in e ? rectD(e.r[0], e.r[1], e.r[2], e.r[3], e.r[4])
  : absM(e.p);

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

function groupsFor(els: El[], weightScale = 1): Group[] {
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
        target.d += e.s ? strokeOutlineD('p' in e ? e.p : filledD(e), e.s * weightScale) : filledD(e);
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
function cachedGroups(name: string, weight: string): Group[] {
  const key = `${name}|${weight}`;
  let g = GROUP_CACHE.get(key);
  if (!g) {
    g = groupsFor(G[name] ?? G.circle, WEIGHT_SCALE[weight] ?? 1);
    GROUP_CACHE.set(key, g);
  }
  return g;
}

/**
 * v54: Android now honours Icon weight like iOS SF Symbols do.
 * Glyphs are designed at semibold (the app default); regular/medium
 * stroke glyphs (chevrons, arrows, search…) were rendering at full
 * semibold thickness everywhere, which read heavy/messy beside iOS.
 * Filled glyphs are unaffected, exactly as on iOS.
 */
const WEIGHT_SCALE: Record<string, number> = {
  regular: 0.82, medium: 0.91, semibold: 1, bold: 1.14,
};

/**
 * v54 optical normalization, re-measured on the redrawn glyphs.
 * Every glyph now inks ~17.4-18.2 units centred ~(12,12) (the
 * filled-disc system: discs r8.9, outline rings outer edge 17.8);
 * entries below are the remaining outliers (sparse marks lifted,
 * wide/tall glyphs pulled back, badge/sparkle/play translates
 * where bbox centre != optical centre). No entry = already in
 * range, no wrapper view, flat render cost.
 */
type Optical = { s: number; dx?: number; dy?: number };
const OPTICAL_SCALE: Record<string, Optical> = {
  'app.badge': { s: 0.96, dx: -0.2, dy: 0.3 },
  'arrow.triangle.2.circlepath': { s: 1.06 }, 'arrow.up.right': { s: 1.15 },
  'backward.end.fill': { s: 1.08 }, 'backward.fill': { s: 1.05, dx: -0.15 },
  'bell.badge.fill': { s: 0.92, dx: -0.5, dy: 0.6 },
  'bolt.fill': { s: 0.93 }, 'brain.fill': { s: 0.94, dy: -0.3 },
  'briefcase.fill': { s: 0.95 }, 'building.columns.fill': { s: 0.94, dy: 0.2 },
  'checkmark.shield.fill': { s: 1.04 }, 'lock.shield': { s: 1.04 },
  'lock.shield.fill': { s: 1.04 },
  'chevron.down': { s: 1.06 }, 'chevron.left': { s: 1.06 },
  'chevron.right': { s: 1.06 }, 'chevron.up': { s: 1.06 },
  'cross.case.fill': { s: 1, dy: 0.4 },
  'envelope.badge.fill': { s: 0.9 },
  'fork.knife': { s: 0.92, dx: 0.5 }, 'forward.end.fill': { s: 1.08 },
  'forward.fill': { s: 1.05, dx: 0.15 }, 'graduationcap.fill': { s: 0.97 },
  'hands.sparkles': { s: 0.86, dy: 0.55 },
  'hands.sparkles.fill': { s: 0.86, dy: 0.55 },
  'heart.fill': { s: 1, dy: -0.4 }, 'leaf.fill': { s: 1.04 },
  'location.north.fill': { s: 0.97 },
  'location.north.line.fill': { s: 0.94, dy: -0.15 },
  'lock.fill': { s: 1, dy: 0.5 }, 'lock.rotation': { s: 0.94 },
  'mappin.and.ellipse': { s: 0.95, dy: -0.2 }, 'mic.fill': { s: 0.96 },
  'moon.fill': { s: 1.04 }, 'moon.stars.fill': { s: 0.94, dx: -0.6 },
  'moon.zzz.fill': { s: 1, dx: -0.3, dy: 0.25 },
  'music.note': { s: 1.05, dx: -0.15, dy: -0.1 },
  'pause.fill': { s: 1.1 }, 'pencil': { s: 1.12, dx: -0.25, dy: 0.25 },
  'person.2.fill': { s: 0.92, dy: -0.4 },
  'person.crop.circle.badge.clock': { s: 0.88 },
  'person.crop.circle.badge.plus': { s: 0.88 },
  'phone.fill': { s: 1.03 }, 'photo.fill': { s: 1, dy: -0.5 },
  'play.fill': { s: 1.1, dx: -1.15 }, 'repeat': { s: 1.07 },
  'slider.horizontal.3': { s: 1.06 }, 'sparkles': { s: 0.96, dx: -0.55 },
  'speaker.wave.2': { s: 0.99, dx: -0.5 },
  'speaker.wave.2.fill': { s: 0.99, dx: -0.5 },
  'square.and.pencil': { s: 1.05, dx: 0.35 }, 'star.fill': { s: 1, dy: 0.45 },
  'stop.fill': { s: 1.12 }, 'sun.horizon': { s: 0.95, dy: 0.15 },
  'sun.horizon.fill': { s: 0.95, dy: 0.15 }, 'sun.max.fill': { s: 0.96 },
  'sun.min.fill': { s: 1.02 }, 'sunset.fill': { s: 0.97, dy: 0.2 },
  textformat: { s: 1.07 }, waveform: { s: 1.04 },
  'wifi.slash': { s: 0.94 }, xmark: { s: 1.08 },
};

export const IosGlyph = memo(function IosGlyph({
  name, size, color, weight = 'semibold',
}: { name: string; size: number; color: string;
     weight?: 'regular' | 'medium' | 'semibold' | 'bold' }) {
  const o = OPTICAL_SCALE[name];
  const weightScale = WEIGHT_SCALE[weight] ?? 1;
  const paths = cachedGroups(name, weight).map((g, i) => g.stroke
    ? <Path key={i} d={g.d} fill="none" stroke={color} strokeWidth={g.stroke * weightScale}
        strokeLinecap="round" strokeLinejoin="round" opacity={g.opacity} />
    // Knockout groups cut with even-odd; merged plain fills union
    // with nonzero; a lone fill keeps even-odd (leaf vein slit).
    : <Path key={i} d={g.d} fill={color} opacity={g.opacity}
        fillRule={g.knockout || g.n === 1 ? 'evenodd' : 'nonzero'} />);
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24"
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {!o ? paths
        : <SvgG transform={`translate(${12 + (o.dx ?? 0)} ${12 + (o.dy ?? 0)}) scale(${o.s}) translate(-12 -12)`}>{paths}</SvgG>}
    </Svg>
  );
});
