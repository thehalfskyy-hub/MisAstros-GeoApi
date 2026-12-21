// api/solar-return.js
// Revolución Solar: calcula la carta natal y la de la revolución (momento exacto
// en que el Sol vuelve a su grado natal, en el lugar de la revolución) y devuelve
// las filas listas para la planilla "Prueba Rev Solar" › uno.
//
// POST JSON. Se puede mandar el texto de la tarjeta de Trello (trello_text) o los campos sueltos:
//   nombre, fecha_nacimiento (AAAA-MM-DD), hora_nacimiento (HH:mm), lugar_nacimiento,
//   anio_rs ("2026-2027" o 2026), lugar_rs (si falta, se usa el lugar de nacimiento).
//   salida: "rueda" devuelve la página de la rueda en SVG (también ?salida=rueda).
// Para pruebas: lat/lon/tzone del nacimiento y lat_rs/lon_rs evitan llamar a OpenCage y Google.

import sweph from 'sweph';
import {
  extractFromText, parseDate, parseHour, httpError, resolvePlace, googleTimeZone,
  julianDayUT, jdToUtcParts, computeChart, chartRows, houseOf, signOf,
  fmtDeg, fmtComa, sheetBatch, lugarCorto
} from './_astro-core.js';
import { ruedaPageSvg } from './_rueda.js';

const LABELS = {
  nombre: 'Nombre',
  fecha_nacimiento: 'Fecha de nacimiento',
  hora_nacimiento: 'Hora de nacimiento',
  lugar_nacimiento: 'Lugar de nacimiento',
  anio_rs: 'A[ñn]o de (?:la )?revoluci[óo]n solar',
  lugar_rs: 'Lugar de (?:la )?revoluci[óo]n solar'
};

function pad2(n) {
  return String(n).padStart(2, '0');
}

function fmtLocal(date, tzone) {
  const d = new Date(date.getTime() + tzone * 3600000);
  return `${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST' && req.method !== 'GET') return res.status(405).json({ ok: false, error: 'Usá POST o GET.' });

  const warnings = [];

  try {
    // GET con los mismos campos en la URL (lo usa Make para bajar la rueda como archivo).
    const body = req.method === 'GET'
      ? { ...(req.query || {}) }
      : (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}));
    const fromText = body.trello_text ? extractFromText(body.trello_text, LABELS) : {};
    const get = k => (body[k] !== undefined && body[k] !== '' ? body[k] : fromText[k] || '');

    const nombre = get('nombre');
    const fechaRaw = get('fecha_nacimiento');
    const horaRaw = get('hora_nacimiento');
    const lugarNac = get('lugar_nacimiento');
    const anioRaw = String(get('anio_rs') || '');
    let lugarRs = get('lugar_rs');

    const date = parseDate(fechaRaw);
    const time = parseHour(horaRaw);
    if (!date) throw httpError(400, 'Fecha de nacimiento inválida. Usá AAAA-MM-DD.', { fechaRaw });
    if (!time) throw httpError(400, 'Hora de nacimiento inválida. Usá HH:mm.', { horaRaw });
    if (!lugarNac && body.lat === undefined) throw httpError(400, 'Falta el lugar de nacimiento.');

    const yearMatch = anioRaw.match(/(\d{4})/);
    if (!yearMatch) throw httpError(400, 'Falta el año de la revolución solar (ej. 2026-2027).', { anioRaw });
    const rsYear = Number(yearMatch[1]);

    if (!lugarRs) {
      lugarRs = lugarNac;
      warnings.push('No vino lugar de revolución: se usó el lugar de nacimiento.');
    }

    // Natal
    const natalPlace = await resolvePlace({
      place: lugarNac, lat: body.lat, lon: body.lon, tzone: body.tzone, date, time
    });
    const jdNatal = julianDayUT(date.year, date.month, date.day, time.hour, time.min, natalPlace.tzone);
    const natal = computeChart(jdNatal, natalPlace.lat, natalPlace.lon);
    const natalSun = natal.planets[0].lon;

    // Momento de la revolución: primer cruce del Sol por su grado natal
    // a partir de 3 días antes del cumpleaños de ese año.
    const C = sweph.constants || {};
    const jdStart = sweph.julday(rsYear, date.month, date.day, 0, C.SE_GREG_CAL ?? 1) - 3;
    const cross = sweph.solcross_ut(natalSun, jdStart, C.SEFLG_SWIEPH ?? 2);
    const jdRs = cross.date ?? cross.jx ?? cross;
    if (!Number.isFinite(jdRs)) throw httpError(500, 'No se pudo calcular el momento de la revolución.', cross);
    const rsUtc = jdToUtcParts(jdRs);

    // Lugar de la revolución
    const rsPlace = await resolvePlace({ place: lugarRs, lat: body.lat_rs ?? (lugarRs === lugarNac ? body.lat : undefined), lon: body.lon_rs ?? (lugarRs === lugarNac ? body.lon : undefined), tzone: '' });
    const rs = computeChart(jdRs, rsPlace.lat, rsPlace.lon);

    // salida "rueda": devuelve la página de la rueda (SVG) en lugar de los datos.
    const salida = body.salida || (req.query && req.query.salida) || '';
    if (salida === 'rueda') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Disposition', 'inline; filename="rueda-revolucion.svg"');
      return res.end(ruedaPageSvg(rs));
    }

    let rsLocal = '';
    try {
      const tz = body.tzone_rs !== undefined
        ? { tzone: Number(body.tzone_rs) }
        : await googleTimeZone(rsPlace.lat, rsPlace.lon, rsUtc.getUTCFullYear(), rsUtc.getUTCMonth() + 1, rsUtc.getUTCDate(), rsUtc.getUTCHours(), rsUtc.getUTCMinutes());
      rsLocal = fmtLocal(rsUtc, tz.tzone);
    } catch (e) {
      warnings.push('No se pudo calcular la hora local de la revolución: ' + e.message);
    }

    // En qué casa natal cae cada cúspide de la revolución
    const rsEnNatal = rs.cusps.map((c, i) => [i + 1, houseOf(c, natal.cusps)]);

    const fmt = body.formato === 'grados' ? fmtDeg : fmtComa;
    const n = chartRows(natal, fmt);
    const r = chartRows(rs, fmt);

    const errors = [...natal.errors, ...rs.errors];
    if (errors.length) warnings.push('Avisos de efemérides: ' + errors.join('; '));

    const fechaSheet = `${date.day}/${date.month}/${date.year}`;
    const horaSheet = `${time.hour}:${pad2(time.min)}`;
    const anioSheet = /\d{4}\s*-\s*\d{4}/.test(anioRaw) ? anioRaw.replace(/\s/g, '') : `${rsYear}-${rsYear + 1}`;

    const sheet = {
      C2: fechaSheet,
      C4: horaSheet,
      C6: lugarCorto(lugarNac),
      J4: nombre,
      'E2:I11': n.planetRows,
      'E13:I17': n.pointRows,
      'E18:G29': n.houseRows,
      C34: anioSheet,
      C38: lugarCorto(lugarRs),
      'E34:I43': r.planetRows,
      'E45:I49': r.pointRows,
      'E50:G61': r.houseRows,
      'N67:O78': rsEnNatal
    };
    if (body.orden) sheet.J2 = String(body.orden);

    return res.status(200).json({
      ok: true,
      nombre,
      natal: {
        fecha: fechaSheet,
        hora: horaSheet,
        lugar: lugarNac,
        lugar_encontrado: natalPlace.formatted,
        lat: natalPlace.lat,
        lon: natalPlace.lon,
        tzone: natalPlace.tzone,
        sol: `${signOf(natalSun)} ${fmtDeg(natalSun)}`,
        ascendente: `${signOf(natal.asc)} ${fmtDeg(natal.asc)}`
      },
      revolucion: {
        anio: anioSheet,
        lugar: lugarRs,
        lugar_encontrado: rsPlace.formatted,
        lat: rsPlace.lat,
        lon: rsPlace.lon,
        momento_utc: rsUtc.toISOString().slice(0, 16).replace('T', ' '),
        momento_local: rsLocal,
        ascendente: `${signOf(rs.asc)} ${fmtDeg(rs.asc)}`
      },
      // Rangos de la pestaña "uno", listos para escribir tal cual.
      sheet,
      // Cuerpo para Google Sheets values:batchUpdate (pestaña "hoja", por defecto "uno").
      sheet_batch_json: sheetBatch(sheet, body.hoja || 'uno'),
      // Lo mismo en texto, por si se quiere pasar directo a GPT.
      texto: {
        natal: [...n.planetRows, ...n.pointRows].map(x => x.join(' ')).join('\n') + '\n' + n.houseRows.map(x => x.join(' ')).join('\n'),
        revolucion: [...r.planetRows, ...r.pointRows].map(x => x.join(' ')).join('\n') + '\n' + r.houseRows.map(x => x.join(' ')).join('\n'),
        casas_rs_en_natal: rsEnNatal.map(([a, b]) => `Casa ${a} de la revolución cae en la casa ${b} natal`).join('\n')
      },
      warnings
    });
  } catch (error) {
    return res.status(error.status || 500).json({
      ok: false,
      error: error.message || 'Error calculando la revolución solar',
      detail: error.detail || null,
      warnings
    });
  }
}
