// Exhaustive qibla/compass checks. The pure helpers below mirror
// src/qibla.tsx (norm360, roundDeg, point16, selectTrueHeading,
// tiltCompensatedHeading, circular smoothing) — keep them in sync.
// Covers: great-circle bearing vs known cities + an independent 3D
// vector method on a world grid, declination sign/magnitude, heading
// source selection (true vs magnetic, no double declination, Android
// negative-remainder wrap), dial rotation / marker screen angle /
// turn direction for every heading, flat + tilt-compensated
// magnetometer math against synthetic fields, smoothing wrap-around.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { magvar } = require('magvar');
const { Qibla, Coordinates } = require('adhan');

let checks = 0;
const fail = msg => { console.error('FAIL:', msg); process.exit(1); };
const ok = (cond, msg) => { checks++; if (!cond) fail(msg); };
const near = (a, b, tol, msg) =>
  ok(Math.abs(((a - b + 540) % 360) - 180) <= tol, `${msg}: got ${a}, want ${b} ±${tol}`);

const norm360 = deg => ((deg % 360) + 360) % 360;
const roundDeg = deg => Math.round(norm360(deg)) % 360;
const POINTS16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const point16 = deg => POINTS16[Math.round(norm360(deg) / 22.5) % 16];
const signedDiff = (to, from) => ((to - from + 540) % 360) - 180;

/* ---- Bearing: known cities (published qibla directions) ---- */
const cities = [
  ['Dublin', 53.3498, -6.2603, 114.1], ['London', 51.5074, -0.1278, 119.0],
  ['Reykjavik', 64.1466, -21.9426, 106.1], ['New York', 40.7128, -74.006, 58.5],
  ['Toronto', 43.6532, -79.3832, 54.6], ['Chicago', 41.8781, -87.6298, 48.7],
  ['Los Angeles', 34.0522, -118.2437, 23.9], ['Anchorage', 61.2181, -149.9003, 350.9],
  ['Buenos Aires', -34.6037, -58.3816, 76.3], ['Cape Town', -33.9249, 18.4241, 23.4],
  ['Lagos', 6.5244, 3.3792, 63.3], ['Cairo', 30.0444, 31.2357, 136.1],
  ['Istanbul', 41.0082, 28.9784, 151.6], ['Karachi', 24.8608, 67.0011, 267.7],
  ['Delhi', 28.6139, 77.209, 266.6], ['Kuala Lumpur', 3.139, 101.6869, 292.5],
  ['Jakarta', -6.2088, 106.8456, 295.2], ['Tokyo', 35.6762, 139.6503, 293.0],
  ['Sydney', -33.8688, 151.2093, 277.5], ['Auckland', -36.8485, 174.7633, 261.2],
];
for (const [name, la, lo, exp] of cities) {
  const b = Qibla(new Coordinates(la, lo));
  near(b, exp, 0.6, `${name} bearing`);
  console.log(name, b.toFixed(1), point16(b), 'decl', magvar(la, lo).toFixed(2));
}

/* ---- Bearing: independent 3D-vector method on a world grid ---- */
const r = Math.PI / 180;
const KAABA = { latitude: 21.4225, longitude: 39.8262 };
const unit = (la, lo) => [Math.cos(la * r) * Math.cos(lo * r),
  Math.cos(la * r) * Math.sin(lo * r), Math.sin(la * r)];
function vectorBearing(la, lo) {
  const o = unit(la, lo), k = unit(KAABA.latitude, KAABA.longitude);
  const east = [-Math.sin(lo * r), Math.cos(lo * r), 0];
  const north = [-Math.sin(la * r) * Math.cos(lo * r),
    -Math.sin(la * r) * Math.sin(lo * r), Math.cos(la * r)];
  const dot = k[0] * o[0] + k[1] * o[1] + k[2] * o[2];
  const d = k.map((v, i) => v - dot * o[i]); // tangent direction to Kaaba
  return norm360(Math.atan2(
    d[0] * east[0] + d[1] * east[1] + d[2] * east[2],
    d[0] * north[0] + d[1] * north[1] + d[2] * north[2]) / r);
}
for (let la = -80; la <= 80; la += 8) {
  for (let lo = -180; lo < 180; lo += 12) {
    const o = unit(la, lo), k = unit(KAABA.latitude, KAABA.longitude);
    const angDist = Math.acos(Math.max(-1, Math.min(1,
      o[0] * k[0] + o[1] * k[1] + o[2] * k[2]))) / r;
    if (angDist < 5 || angDist > 175) continue; // at Kaaba/antipode: undefined
    near(Qibla(new Coordinates(la, lo)), vectorBearing(la, lo), 0.01,
      `grid bearing ${la},${lo}`);
  }
}

/* ---- Distance (haversine, as in qibla.tsx) ---- */
function distanceKm(a) {
  const dLat = (KAABA.latitude - a.latitude) * r;
  const dLng = (KAABA.longitude - a.longitude) * r;
  const s = Math.sin(dLat / 2) ** 2
    + Math.cos(a.latitude * r) * Math.cos(KAABA.latitude * r) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, s))));
}
const distCases = [['Dublin', 53.3498, -6.2603, 4900, 5300],
  ['London', 51.5074, -0.1278, 4650, 4950], ['New York', 40.7128, -74.006, 10100, 10600],
  ['Jakarta', -6.2088, 106.8456, 7800, 8150]];
for (const [n, la, lo, loKm, hiKm] of distCases) {
  const d = distanceKm({ latitude: la, longitude: lo });
  ok(d > loKm && d < hiKm, `${n} distance ${d.toFixed(0)}km outside ${loKm}-${hiKm}`);
}

/* ---- Declination: sign convention (true = magnetic + declination,
        east positive) and magnitudes from WMM via magvar ---- */
const declCases = [['Dublin', 53.3498, -6.2603, -2, 0], ['London', 51.5074, -0.1278, 0, 2.5],
  ['New York', 40.7128, -74.006, -14, -11], ['Sydney', -33.8688, 151.2093, 11, 14],
  ['Cape Town', -33.9249, 18.4241, -28, -25], ['Auckland', -36.8485, 174.7633, 19, 22]];
for (const [n, la, lo, loD, hiD] of declCases) {
  const d = magvar(la, lo);
  ok(d > loD && d < hiD, `${n} declination ${d.toFixed(2)} outside ${loD}..${hiD}`);
}

/* ---- Heading selection (mirror of selectTrueHeading) ---- */
function selectTrueHeading(trueHeading, magHeading, declination) {
  if (Number.isFinite(trueHeading) && trueHeading >= 0) {
    return { deg: norm360(trueHeading), source: 'true' };
  }
  if (Number.isFinite(magHeading) && magHeading >= 0) {
    return { deg: norm360(magHeading + declination), source: 'magnetic' };
  }
  if (Number.isFinite(trueHeading) && trueHeading < 0
    && trueHeading !== -1 && trueHeading > -360) {
    return { deg: norm360(trueHeading), source: 'true' };
  }
  return null;
}
// Valid trueHeading is already declination-corrected: never add ours.
let p = selectTrueHeading(350, 2.46, -12.46);
ok(p.deg === 350 && p.source === 'true', `double-correction guard: ${JSON.stringify(p)}`);
p = selectTrueHeading(0, 12, -1.11); // 0 is a valid heading, not "missing"
ok(p.deg === 0 && p.source === 'true', `trueHeading 0: ${JSON.stringify(p)}`);
// Sentinel -1: fall back to magnetic + declination, normalised.
near(selectTrueHeading(-1, 2, -12.46).deg, 349.54, 0.001, 'mag fallback wraps past north (W decl)');
near(selectTrueHeading(-1, 358, 12.83).deg, 10.83, 0.001, 'mag fallback wraps past north (E decl)');
near(selectTrueHeading(-1, 116.2, -1.11).deg, 115.09, 0.001, 'Dublin magnetic->true');
// Android expo-location: (mag + decl) % 360 in Kotlin goes negative
// near north with west declination; must not be dropped.
near(selectTrueHeading(-10.46, 2, -12.46).deg, 349.54, 0.001, 'Android negative trueHeading via mag');
near(selectTrueHeading(-10.46, -1, -12.46).deg, 349.54, 0.001, 'Android negative trueHeading alone');
ok(selectTrueHeading(-1, -1, 0) === null, 'both invalid -> null');
ok(selectTrueHeading(NaN, NaN, 0) === null, 'NaN -> null');
near(selectTrueHeading(NaN, 90, 1.24).deg, 91.24, 0.001, 'NaN true, valid mag');

/* ---- Dial rotation, marker screen angle, turn direction:
        every heading x several qiblas. Dial rotates -heading, Kaaba
        drawn at bearing q, so marker screen angle = q - heading. ---- */
const polar = (deg, rad) => {
  const a = (deg - 90) * r;
  return { x: 150 + rad * Math.cos(a), y: 150 + rad * Math.sin(a) };
};
// Dublin facing north: marker ESE = right and BELOW centre, never NE.
const dub = polar(114.1, 102);
ok(dub.x > 150 && dub.y > 150, `Dublin marker facing north should be down-right, got ${dub.x},${dub.y}`);
ok(polar(0, 100).y < 150 && Math.abs(polar(0, 100).x - 150) < 0.001, 'polar 0 = top');
ok(polar(90, 100).x > 150 && Math.abs(polar(90, 100).y - 150) < 0.001, 'polar 90 = right');
for (const q of [0, 23.4, 58.5, 114.1, 180, 261.2, 293, 350.9]) {
  for (let h = 0; h < 360; h++) {
    const screen = norm360(q - h);
    const turn = signedDiff(q, h); // + = turn right, as in qibla.tsx
    ok(Math.abs(screen - norm360(turn)) < 0.001, `screen vs turn q=${q} h=${h}`);
    ok((turn > 0) === (screen > 0 && screen < 180), `turn-right sign q=${q} h=${h}`);
    // Exactly opposite (screen 180) is turn -180: left, arbitrarily.
    ok((turn < 0) === (screen >= 180), `turn-left sign q=${q} h=${h}`);
    const aligned = Math.abs(turn) < 5; // enter threshold in qibla.tsx
    ok(aligned === (screen < 5 || screen > 355), `aligned q=${q} h=${h}`);
    near(norm360(h + turn), q, 0.001, `turning by turnDeg reaches qibla q=${q} h=${h}`);
    // North cardinal on screen: facing east it sits at 270 (left).
    ok(Math.abs(norm360(-h) - norm360(360 - h)) < 0.001, `north screen angle h=${h}`);
  }
}
ok(norm360(-90) === 270 && norm360(-180) === 180, 'N left when facing E, bottom when facing S');

/* ---- Display helpers ---- */
ok(roundDeg(359.6) === 0 && roundDeg(114.1) === 114 && roundDeg(-1) === 359, 'roundDeg');
ok(point16(114.1) === 'ESE' && point16(45) === 'NE' && point16(0) === 'N'
  && point16(359) === 'N' && point16(293) === 'WNW' && point16(350.9) === 'N', 'point16');

/* ---- Magnetometer fallback: synthetic fields.
        World ENU field (0, B cos dip, -B sin dip); device axes built
        from heading, then pitch (top edge down), then roll. ---- */
function deviceVectors(heading, pitch, roll, dip) {
  const h = heading * r;
  let x = [Math.cos(h), -Math.sin(h), 0];        // right
  let y = [Math.sin(h), Math.cos(h), 0];         // toward top edge
  let z = [0, 0, 1];                             // out of screen
  const rot = (v, axis, a) => {                 // Rodrigues
    const c = Math.cos(a), s = Math.sin(a);
    const cr = [axis[1] * v[2] - axis[2] * v[1],
      axis[2] * v[0] - axis[0] * v[2], axis[0] * v[1] - axis[1] * v[0]];
    const d = axis[0] * v[0] + axis[1] * v[1] + axis[2] * v[2];
    return v.map((vi, i) => vi * c + cr[i] * s + axis[i] * d * (1 - c));
  };
  y = rot(y, x, -pitch * r); z = rot(z, x, -pitch * r);   // top edge down
  x = rot(x, y, roll * r); z = rot(z, y, roll * r);
  const B = [0, 48 * Math.cos(dip * r), -48 * Math.sin(dip * r)];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return {
    m: { x: dot(B, x), y: dot(B, y), z: dot(B, z) },
    up: { x: dot([0, 0, 1], x), y: dot([0, 0, 1], y), z: dot([0, 0, 1], z) },
  };
}
function tiltCompensatedHeading(m, accel, accelUpSign) {
  const am = Math.hypot(accel.x, accel.y, accel.z);
  if (!Number.isFinite(am) || am < 0.5 || am > 1.5) return null;
  const ux = accelUpSign * accel.x / am;
  const uy = accelUpSign * accel.y / am;
  const uz = accelUpSign * accel.z / am;
  let ex = m.y * uz - m.z * uy, ey = m.z * ux - m.x * uz, ez = m.x * uy - m.y * ux;
  const em = Math.hypot(ex, ey, ez);
  if (!Number.isFinite(em) || em < 1) return null;
  ex /= em; ey /= em; ez /= em;
  const ny = uz * ex - ux * ez;
  return norm360(Math.atan2(ey, ny) * (180 / Math.PI));
}
const flatHeading = m => norm360(Math.atan2(-m.x, m.y) / r);
for (const dip of [66, 0, -60]) {              // Dublin, equator, Sydney-ish
  for (let h = 0; h < 360; h += 5) {
    const { m, up } = deviceVectors(h, 0, 0, dip);
    near(flatHeading(m), h, 0.01, `flat magnetometer dip=${dip} h=${h}`);
    near(tiltCompensatedHeading(m, up, 1), h, 0.01, `tilt-comp flat (Android accel) dip=${dip} h=${h}`);
    const iosAccel = { x: -up.x, y: -up.y, z: -up.z };
    near(tiltCompensatedHeading(m, iosAccel, -1), h, 0.01, `tilt-comp flat (iOS accel) dip=${dip} h=${h}`);
    for (const [pitch, roll] of [[40, 0], [0, 35], [45, 25], [-30, -20], [60, 0]]) {
      const v = deviceVectors(h, pitch, roll, dip);
      near(tiltCompensatedHeading(v.m, v.up, 1), h, 0.01,
        `tilt-comp dip=${dip} h=${h} pitch=${pitch} roll=${roll}`);
      near(tiltCompensatedHeading(v.m, { x: -v.up.x, y: -v.up.y, z: -v.up.z }, -1), h, 0.01,
        `tilt-comp iOS dip=${dip} h=${h} pitch=${pitch} roll=${roll}`);
    }
  }
}
// Evidence for the old failure: flat-only formula at a reading tilt
// in Dublin is tens of degrees out (compass appears to point NE).
const tilted = deviceVectors(90, 40, 0, 66);
const flatErr = Math.abs(signedDiff(flatHeading(tilted.m), 90));
ok(flatErr > 20, `flat-only formula should be badly wrong tilted, err=${flatErr.toFixed(1)}`);
console.log(`flat-only heading error at 40° pitch facing E in Dublin: ${flatErr.toFixed(1)}° (tilt-compensated: ~0°)`);
ok(tiltCompensatedHeading({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 1) === null, 'no field -> null');
ok(tiltCompensatedHeading({ x: 0, y: 20, z: -40 }, { x: 0, y: 0, z: 0 }, 1) === null, 'no gravity -> null');

/* ---- Circular smoothing wrap-around (mirror of onHeading) ---- */
function makeSmoother(tau = 140) {
  let s = null;
  return (deg, dt = 33) => {
    const rad = deg * r, ux = Math.sin(rad), uy = Math.cos(rad);
    if (!s) s = { x: ux, y: uy };
    else {
      const a = 1 - Math.exp(-dt / tau);
      const sx = s.x + (ux - s.x) * a, sy = s.y + (uy - s.y) * a;
      const m = Math.hypot(sx, sy) || 1;
      s = { x: sx / m, y: sy / m };
    }
    return norm360(Math.atan2(s.x, s.y) / r);
  };
}
const sm = makeSmoother();
let out;
for (const d of [355, 357, 359, 1, 3, 5, 3, 1, 359, 357]) {
  out = sm(d);
  ok(Math.abs(signedDiff(out, d)) < 8, `smoothing across north: in ${d} out ${out.toFixed(1)}`);
}
const sm2 = makeSmoother();
sm2(0);
for (let i = 0; i < 30; i++) out = sm2(90);     // ~1s of ticks
near(out, 90, 2, 'smoothing converges on a 90° turn within 1s');

console.log(`check:qibla OK (${checks} assertions)`);
