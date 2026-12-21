// api/_astro-core.js
// Funciones compartidas por solar-return.js y synastry.js.
// Vercel no publica como endpoint los archivos de /api que empiezan con "_".
// Todo el cálculo se hace con Swiss Ephemeris (sweph) y los archivos de /ephe,
// así que no gasta llamadas a astrologyapi. Solo OpenCage (lugar) y Google (zona horaria).

import sweph from 'sweph';
import path from 'path';

export const SIGNS = [
  'Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo',
  'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces'
];

const C = sweph.constants || {};
const FLAGS = (C.SEFLG_SWIEPH ?? 2) | (C.SEFLG_SPEED ?? 256);

const BODIES = [
  ['Sun', C.SE_SUN ?? 0],
  ['Moon', C.SE_MOON ?? 1],
  ['Mercury', C.SE_MERCURY ?? 2],
  ['Venus', C.SE_VENUS ?? 3],
  ['Mars', C.SE_MARS ?? 4],
  ['Jupiter', C.SE_JUPITER ?? 5],
  ['Saturn', C.SE_SATURN ?? 6],
  ['Uranus', C.SE_URANUS ?? 7],
  ['Neptune', C.SE_NEPTUNE ?? 8],
  ['Pluto', C.SE_PLUTO ?? 9]
];

let ephePathSet = false;
function ensureEphe() {
  if (!ephePathSet) {
    sweph.set_ephe_path(path.join(process.cwd(), 'ephe'));
    ephePathSet = true;
  }
}

/* ───────────── Formatos ───────────── */

export function norm360(x) {
  return ((Number(x) % 360) + 360) % 360;
}

export function signOf(lon) {
  return SIGNS[Math.floor(norm360(lon) / 30)];
}

function splitDms(lon) {
  const inSign = norm360(lon) % 30;
  let totalSec = Math.round(inSign * 3600);
  if (totalSec >= 30 * 3600) totalSec = 30 * 3600 - 1;
  const d = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return { d, m, s };
}

const p2 = n => String(n).padStart(2, '0');

// 29°00’52’’ (como lo pega astro-seek en la planilla de Sinastría)
export function fmtDeg(lon) {
  const { d, m, s } = splitDms(lon);
  return `${d}°${p2(m)}’${p2(s)}’’`;
}

// 22,2546 (grados,MMSS: como quedó en la planilla de Revolución Solar)
export function fmtComa(lon) {
  const { d, m, s } = splitDms(lon);
  return `${d},${p2(m)}${p2(s)}`;
}

export function fmtOrb(x) {
  const totalMin = Math.round(Math.abs(x) * 60);
  return `${Math.floor(totalMin / 60)}°${p2(totalMin % 60)}’`;
}

/* ───────────── Entrada ───────────── */

export function extractFromText(text, labels) {
  const safe = String(text || '');
  const out = {};
  for (const [key, label] of Object.entries(labels)) {
    const re = new RegExp(`${label}:\\s*(.+)`, 'i');
    const m = safe.match(re);
    out[key] = m ? m[1].trim() : '';
  }
  return out;
}

// Acepta 1997-09-15, 15/09/1997 o 15-09-1997
export function parseDate(raw) {
  const s = String(raw || '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return { year: +m[1], month: +m[2], day: +m[3] };
  m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);
  if (m) return { year: +m[3], month: +m[2], day: +m[1] };
  return null;
}

// Acepta 21:30, 21.30, 9:05
export function parseHour(raw) {
  const m = String(raw || '').trim().match(/^(\d{1,2})[:.](\d{1,2})/);
  if (!m) return null;
  const hour = +m[1];
  const min = +m[2];
  if (hour > 23 || min > 59) return null;
  return { hour, min };
}

export function httpError(status, message, detail) {
  const e = new Error(message);
  e.status = status;
  if (detail) e.detail = detail;
  return e;
}

/* ───────────── Lugar y zona horaria ───────────── */

export async function ocGeocode(place) {
  const key = process.env.OPENCAGE_KEY;
  if (!key) throw httpError(500, 'Falta OPENCAGE_KEY en Vercel.');

  const url =
    'https://api.opencagedata.com/geocode/v1/json?q=' +
    encodeURIComponent(place) +
    `&key=${key}&limit=1&language=es&no_annotations=1`;

  const r = await fetch(url);
  if (!r.ok) throw httpError(r.status, `OpenCage error ${r.status}`);

  const data = await r.json();
  const g = data.results && data.results[0];
  if (!g) throw httpError(400, `Lugar no encontrado: ${place}`);

  return {
    lat: g.geometry.lat,
    lon: g.geometry.lng,
    formatted: g.formatted || place
  };
}

// Offset (horas) del lugar en esa fecha y hora local, con horario de verano.
export async function googleTimeZone(lat, lon, year, month, day, hour, min) {
  const key = process.env.GOOGLE_API_KEY || process.env.GOOGLE_TZ_KEY;
  if (!key) throw httpError(500, 'Falta GOOGLE_API_KEY o GOOGLE_TZ_KEY en Vercel.');

  const timestamp = Math.floor(Date.UTC(year, month - 1, day, hour || 12, min || 0) / 1000);
  const url =
    `https://maps.googleapis.com/maps/api/timezone/json?location=${lat},${lon}` +
    `&timestamp=${timestamp}&key=${key}`;

  const r = await fetch(url);
  if (!r.ok) throw httpError(r.status, `Google Time Zone error ${r.status}`);

  const data = await r.json();
  if (data.status !== 'OK') throw httpError(502, `Google Time Zone status: ${data.status}`, data);

  return {
    tzone: ((data.rawOffset || 0) + (data.dstOffset || 0)) / 3600,
    timezoneId: data.timeZoneId || ''
  };
}

// Para probar sin APIs externas: lat, lon y tzone pueden venir en el body.
export async function resolvePlace({ place, lat, lon, tzone, date, time }) {
  let geo;
  if (lat !== undefined && lon !== undefined && lat !== '' && lon !== '') {
    geo = { lat: Number(lat), lon: Number(lon), formatted: place || '' };
  } else {
    if (!place) throw httpError(400, 'Falta el lugar.');
    try {
      geo = await ocGeocode(place);
    } catch (e) {
      // Si no lo encuentra (ej. "Rocha, Departamento de Rocha, Uruguay"), reintenta con la versión corta.
      const corto = lugarCorto(place);
      if (e.status !== 400 || !corto || corto === place) throw e;
      geo = await ocGeocode(corto);
    }
  }

  let tz = null;
  if (tzone !== undefined && tzone !== '') {
    tz = { tzone: Number(tzone), timezoneId: '' };
  } else if (date) {
    tz = await googleTimeZone(geo.lat, geo.lon, date.year, date.month, date.day, time?.hour, time?.min);
  }

  return { ...geo, ...(tz || {}) };
}

/* ───────────── Cálculo ───────────── */

export function julianDayUT(year, month, day, hour, min, tzone) {
  ensureEphe();
  return sweph.julday(year, month, day, hour + min / 60 - tzone, C.SE_GREG_CAL ?? 1);
}

export function jdToUtcParts(jd) {
  const r = sweph.revjul(jd, C.SE_GREG_CAL ?? 1);
  const ms = Date.UTC(r.year, r.month - 1, r.day) + Math.round(r.hour * 3600000);
  return new Date(ms);
}

function calc(jd, id) {
  const r = sweph.calc_ut(jd, id, FLAGS);
  const data = r.data || r.xx || r;
  return { lon: norm360(data[0]), speed: Number(data[3]) || 0, error: r.error || '' };
}

// Casa (1-12) en la que cae una longitud, según las 12 cúspides.
export function houseOf(lon, cusps) {
  const x = norm360(lon);
  for (let i = 0; i < 12; i++) {
    const a = norm360(cusps[i]);
    const b = norm360(cusps[(i + 1) % 12]);
    const span = norm360(b - a);
    if (norm360(x - a) < span) return i + 1;
  }
  return 1;
}

// Carta completa: 10 planetas, Nodo (medio), Lilith (media), Quirón,
// Parte de la Fortuna, Vértice y casas Placidus.
// Coincide con astro-seek, que es de donde se pegaban las posiciones a mano.
export function computeChart(jd, lat, lon) {
  ensureEphe();
  const h = sweph.houses_ex2(jd, 0, lat, lon, 'P');
  const cusps = h.data.houses.slice(0, 12).map(norm360);
  const asc = norm360(h.data.points[0]);
  const mc = norm360(h.data.points[1]);
  const vertex = norm360(h.data.points[3]);

  const bodies = {};
  for (const [name, id] of BODIES) bodies[name] = calc(jd, id);

  const node = calc(jd, C.SE_MEAN_NODE ?? 10);
  const lilith = calc(jd, C.SE_MEAN_APOG ?? 12);
  const chiron = calc(jd, C.SE_CHIRON ?? 15);

  // Fortuna: de día ASC + Luna − Sol, de noche ASC + Sol − Luna.
  const sunHouse = houseOf(bodies.Sun.lon, cusps);
  const isDay = sunHouse >= 7;
  const fortune = isDay
    ? norm360(asc + bodies.Moon.lon - bodies.Sun.lon)
    : norm360(asc + bodies.Sun.lon - bodies.Moon.lon);

  const motion = sp => (sp < 0 ? 'Retrograde' : 'Direct');

  const planets = BODIES.map(([name]) => ({
    name,
    lon: bodies[name].lon,
    sign: signOf(bodies[name].lon),
    house: houseOf(bodies[name].lon, cusps),
    motion: motion(bodies[name].speed)
  }));

  const points = [
    { name: 'Node', lon: node.lon, motion: motion(node.speed) },
    { name: 'Lilith', lon: lilith.lon, motion: 'Direct' },
    { name: 'Chiron', lon: chiron.lon, motion: motion(chiron.speed) },
    { name: 'Fortune', lon: fortune, motion: '-' },
    { name: 'Vertex', lon: vertex, motion: '-' }
  ].map(p => ({ ...p, sign: signOf(p.lon), house: houseOf(p.lon, cusps) }));

  const errors = [
    ...Object.entries(bodies).filter(([, v]) => v.error).map(([k, v]) => `${k}: ${v.error}`),
    ...[['Node', node], ['Lilith', lilith], ['Chiron', chiron]]
      .filter(([, v]) => v.error).map(([k, v]) => `${k}: ${v.error}`)
  ];

  return { jd, cusps, asc, mc, vertex, planets, points, isDay, errors };
}

const ANGLE_TAG = { 1: ' (ASC)', 4: ' (IC)', 7: ' (DESC)', 10: ' (MC)' };

// Filas para la planilla: E:I = Planeta, Signo, Grado, Casa, Movimiento.
export function chartRows(chart, fmt = fmtDeg) {
  const planetRows = chart.planets.map(p => [`${p.name}:`, p.sign, fmt(p.lon), p.house, p.motion]);
  const pointRows = chart.points.map(p => [`${p.name}:`, p.sign, fmt(p.lon), p.house, p.motion]);
  const houseRows = chart.cusps.map((c, i) => [`${i + 1}:`, `${signOf(c)}${ANGLE_TAG[i + 1] || ''}`, fmt(c)]);
  return { planetRows, pointRows, houseRows };
}

// Arma el cuerpo de values:batchUpdate de Google Sheets para escribir todos los
// rangos de una vez: Make lo manda tal cual con "Make an API Call".
// RAW: se escribe el texto tal cual ("22,2546"), sin que Sheets lo convierta.
export function sheetBatch(sheet, hoja) {
  const tab = `'${String(hoja || '').replace(/'/g, "''")}'`;
  const data = Object.entries(sheet).map(([range, v]) => ({
    range: `${tab}!${range}`,
    values: Array.isArray(v) ? v.map(r => (Array.isArray(r) ? r : [r])) : [[v]]
  }));
  return JSON.stringify({ valueInputOption: 'RAW', data });
}

// Rellena una lista de filas de una columna hasta n filas (para borrar lo viejo).
export function padRows(rows, n) {
  const out = rows.slice(0, n).map(r => (Array.isArray(r) ? r : [r]));
  while (out.length < n) out.push(['']);
  return out;
}

// Acorta un lugar para que entre en la página de datos:
// "Departamento Godoy Cruz, Provincia de Mendoza, Argentina" -> "Godoy Cruz, Mendoza, Argentina".
export function lugarCorto(raw, max = 34) {
  const quitar = /^(departamento( de)?|provincia( de)?|municipio( de)?|partido( de)?|estado( de)?|regi[oó]n( de)?|comuna( de)?|distrito( de)?|condado( de)?|ciudad( de)?)\s+/i;
  let partes = String(raw || '').split(',').map(p => p.trim().replace(quitar, '').trim()).filter(Boolean);
  partes = partes.filter((p, i) => i === 0 || p.toLowerCase() !== partes[i - 1].toLowerCase());
  if (partes.length > 3) partes = [partes[0], ...partes.slice(-2)];
  let s = partes.join(', ');
  if (s.length > max && partes.length > 2) s = `${partes[0]}, ${partes[partes.length - 1]}`;
  return s || String(raw || '');
}
