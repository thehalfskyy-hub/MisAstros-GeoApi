// api/synastry.js
// Sinastría: calcula las dos cartas, los aspectos entre ellas y en qué casa
// del otro cae cada punto, en el mismo formato que se pegaba desde astro-seek
// en la planilla "Sinastria" › Hoja 1.
//
// POST JSON. Se puede mandar el texto de la tarjeta de Trello (trello_text), con
// "Nombre", "Fecha de nacimiento", "Hora de nacimiento", "Lugar de nacimiento" y lo
// mismo terminado en "pareja" (como vienen las propiedades de Shopify), o bien
//   a: { nombre, fecha, hora, lugar }, b: { nombre, fecha, hora, lugar }
// Para pruebas, a y b aceptan lat, lon y tzone para no llamar a OpenCage y Google.
// salida: "rueda" devuelve la página de la rueda doble en SVG (también por GET con trello_text en la URL).

import {
  extractFromText, parseDate, parseHour, httpError, resolvePlace,
  julianDayUT, computeChart, chartRows, houseOf, signOf, fmtDeg, fmtOrb, sheetBatch, padRows, lugarCorto
} from './_astro-core.js';
import { biRuedaPageSvg } from './_rueda.js';

const LABELS_A = {
  nombre: 'Nombre',
  fecha: 'Fecha de nacimiento',
  hora: 'Hora de nacimiento',
  lugar: 'Lugar de nacimiento'
};
const LABELS_B = {
  nombre: 'Nombre pareja',
  fecha: 'Fecha de nacimiento pareja',
  hora: 'Hora de nacimiento pareja',
  lugar: 'Lugar de nacimiento pareja'
};

// Orbes calibrados contra astro-seek: mayores 7° si hay Sol o Luna, 6° el resto; sextil 5°.
const ASPECTS = [
  ['Conjunction', 0],
  ['Opposition', 180],
  ['Square', 90],
  ['Trine', 120],
  ['Sextile', 60]
];

function orbLimit(aspect, a, b) {
  if (aspect === 'Sextile') return 5;
  const lum = ['Sun', 'Moon'];
  return lum.includes(a) || lum.includes(b) ? 7 : 6;
}

function ordinal(n) {
  return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
}

// Puntos que entran en los aspectos (planetas + ASC + MC)
function aspectPoints(chart) {
  return [
    ...chart.planets.map(p => ({ name: p.name, lon: p.lon })),
    { name: 'Ascendant', lon: chart.asc },
    { name: 'MC', lon: chart.mc }
  ];
}

// Puntos que se ubican en las casas del otro
function housePoints(chart) {
  const byName = Object.fromEntries(chart.points.map(p => [p.name, p]));
  return [
    ...chart.planets.map(p => ({ name: p.name, lon: p.lon })),
    { name: 'North Node', lon: byName.Node.lon },
    { name: 'Lilith', lon: byName.Lilith.lon },
    { name: 'Chiron', lon: byName.Chiron.lon },
    { name: 'Fortune', lon: byName.Fortune.lon },
    { name: 'Vertex', lon: byName.Vertex.lon },
    { name: 'Ascendant', lon: chart.asc },
    { name: 'MC', lon: chart.mc }
  ];
}

async function buildPerson(p, label) {
  const date = parseDate(p.fecha);
  const time = parseHour(p.hora);
  if (!date) throw httpError(400, `Fecha inválida (${label}). Usá AAAA-MM-DD.`, { fecha: p.fecha });
  if (!time) throw httpError(400, `Hora inválida (${label}). Usá HH:mm.`, { hora: p.hora });
  if (!p.lugar && p.lat === undefined) throw httpError(400, `Falta el lugar de nacimiento (${label}).`);

  const place = await resolvePlace({ place: p.lugar, lat: p.lat, lon: p.lon, tzone: p.tzone, date, time });
  const jd = julianDayUT(date.year, date.month, date.day, time.hour, time.min, place.tzone);
  const chart = computeChart(jd, place.lat, place.lon);

  return {
    nombre: p.nombre || '',
    fecha: `${date.day}/${date.month}/${date.year}`,
    hora: `${time.hour}:${String(time.min).padStart(2, '0')}`,
    lugar: p.lugar || '',
    lugar_encontrado: place.formatted,
    lat: place.lat,
    lon: place.lon,
    tzone: place.tzone,
    chart
  };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST' && req.method !== 'GET') return res.status(405).json({ ok: false, error: 'Usá POST o GET.' });

  try {
    // GET con los mismos campos en la URL (lo usa Make para bajar la rueda como archivo).
    const body = req.method === 'GET'
      ? { ...(req.query || {}) }
      : (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}));
    const inA = { ...(body.trello_text ? extractFromText(body.trello_text, LABELS_A) : {}), ...(body.a || {}) };
    const inB = { ...(body.trello_text ? extractFromText(body.trello_text, LABELS_B) : {}), ...(body.b || {}) };

    const [A, B] = await Promise.all([buildPerson(inA, 'persona 1'), buildPerson(inB, 'pareja')]);

    // salida "rueda": devuelve la página de la rueda doble (SVG) en lugar de los datos.
    if ((body.salida || '') === 'rueda') {
      const primero = n => String(n || '').trim().split(/\s+/)[0] || '';
      res.statusCode = 200;
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Disposition', 'inline; filename="rueda-sinastria.svg"');
      return res.end(biRuedaPageSvg(A.chart, B.chart, { nombreA: primero(A.nombre) || 'Persona 1', nombreB: primero(B.nombre) || 'Persona 2' }));
    }

    // Aspectos de A hacia B
    const aspectos = [];
    for (const pa of aspectPoints(A.chart)) {
      for (const pb of aspectPoints(B.chart)) {
        let d = Math.abs(pa.lon - pb.lon);
        if (d > 180) d = 360 - d;
        for (const [name, angle] of ASPECTS) {
          const orb = Math.abs(d - angle);
          const orbMin = Math.round(orb * 60) / 60;
          if (orbMin <= orbLimit(name, pa.name, pb.name)) {
            aspectos.push({
              a: pa.name, aspecto: name, b: pb.name, orbe: orb,
              texto: `${pa.name} in ${signOf(pa.lon)} ${name} ${pb.name} in ${signOf(pb.lon)} (Orb: ${fmtOrb(orb)})`
            });
          }
        }
      }
    }

    // Casas del otro
    const enCasasDe = (from, to, fromLabel, toLabel) =>
      housePoints(from.chart).map(p =>
        `Partner ${fromLabel}'s ${p.name} in the ${ordinal(houseOf(p.lon, to.chart.cusps))} Partner ${toLabel}'s house`);
    const casasAenB = enCasasDe(A, B, 'A', 'B');
    const casasBenA = enCasasDe(B, A, 'B', 'A');

    const rowsA = chartRows(A.chart, fmtDeg);
    const rowsB = chartRows(B.chart, fmtDeg);
    const warnings = [...A.chart.errors, ...B.chart.errors];

    const strip = ({ chart, ...rest }) => ({
      ...rest,
      sol: `${signOf(chart.planets[0].lon)} ${fmtDeg(chart.planets[0].lon)}`,
      ascendente: `${signOf(chart.asc)} ${fmtDeg(chart.asc)}`
    });

    const sheet = {
      C2: A.fecha, C4: A.hora, C6: lugarCorto(A.lugar), J4: A.nombre,
      'E2:I11': rowsA.planetRows,
      'E13:I17': rowsA.pointRows,
      'E18:G18': [rowsA.houseRows[0]],
      C24: B.fecha, C26: B.hora, C28: lugarCorto(B.lugar), J24: B.nombre,
      'E24:I33': rowsB.planetRows,
      'E35:I39': rowsB.pointRows,
      'E40:G40': [rowsB.houseRows[0]],
      // Se rellenan con vacío hasta el final para borrar lo de la sinastría anterior.
      'E45:E110': padRows(aspectos.map(x => [x.texto]), 66),
      'L45:L100': padRows([...casasAenB, '', ...casasBenA].map(x => [x]), 56)
    };
    if (body.orden) sheet.J2 = String(body.orden);

    return res.status(200).json({
      ok: true,
      a: strip(A),
      b: strip(B),
      // Rangos de "Hoja 1", listos para escribir tal cual.
      sheet,
      // Cuerpo para Google Sheets values:batchUpdate (pestaña "hoja", por defecto "Hoja 1").
      sheet_batch_json: sheetBatch(sheet, body.hoja || 'Hoja 1'),
      aspectos,
      texto: {
        aspectos: aspectos.map(x => x.texto).join('\n'),
        casas_a_en_b: casasAenB.join('\n'),
        casas_b_en_a: casasBenA.join('\n')
      },
      warnings
    });
  } catch (error) {
    return res.status(error.status || 500).json({
      ok: false,
      error: error.message || 'Error calculando la sinastría',
      detail: error.detail || null
    });
  }
}
