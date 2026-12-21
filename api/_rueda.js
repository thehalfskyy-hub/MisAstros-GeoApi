// api/_rueda.js
// Dibuja la página de la rueda de la Revolución Solar en SVG vectorial:
// rueda con signos, casas, planetas y aspectos, y abajo la tabla de planetas.
// Todo el texto va como trazos (sin depender de fuentes), así CloudConvert lo pasa a PDF igual.

import G from './_glyphs.js';
import FONDO from './_rs-fondo.js';
import { norm360 } from './_astro-core.js';

const W = 396.75;
const H = 560.25;

const COLORS = {
  ink: '#2b2622',
  soft: '#8f857d',
  faint: '#c9beb4',
  rust: '#b5643c',
  cream: '#f6efea'
};

const SIGNOS_ES = ['ARIES', 'TAURO', 'GÉMINIS', 'CÁNCER', 'LEO', 'VIRGO', 'LIBRA', 'ESCORPIO', 'SAGITARIO', 'CAPRICORNIO', 'ACUARIO', 'PISCIS'];
const SIGNOS_TXT = ['Aries', 'Tauro', 'Géminis', 'Cáncer', 'Leo', 'Virgo', 'Libra', 'Escorpio', 'Sagitario', 'Capricornio', 'Acuario', 'Piscis'];
const PLANETAS_ES = {
  Sun: 'Sol', Moon: 'Luna', Mercury: 'Mercurio', Venus: 'Venus', Mars: 'Marte',
  Jupiter: 'Júpiter', Saturn: 'Saturno', Uranus: 'Urano', Neptune: 'Neptuno', Pluto: 'Plutón'
};
const SIMBOLO = {
  Moon: '☽', Mercury: '☿', Venus: '♀', Mars: '♂', Jupiter: '♃', Saturn: '♄',
  Uranus: '♅', Neptune: '♆', Pluto: '♇', Node: '☊', Chiron: '⚷', Lilith: '⚸'
};

// Aspectos: color, ángulo y orbe máximo. El grosor de la línea crece cuanto más exacto es.
const ASPECTOS = [
  { nombre: 'Oposición', ang: 180, orbe: 8, color: '#e8c547' },
  { nombre: 'Cuadratura', ang: 90, orbe: 7, color: '#e2706a' },
  { nombre: 'Trígono', ang: 120, orbe: 7, color: '#6dba84' },
  { nombre: 'Sextil', ang: 60, orbe: 5, color: '#4f8ee6' },
  { nombre: 'Quincuncio', ang: 150, orbe: 3, color: '#a77be6' }
];

const f2 = n => Number(n).toFixed(2);

/* ───────────── Texto como trazos ───────────── */

function textWidth(font, str, size, spacing = 0) {
  const F = G[font];
  let w = 0;
  for (const ch of str) {
    const g = F.g[ch] || F.g[' '];
    w += (g[0] / F.upm) * size + spacing;
  }
  return w - spacing;
}

// anchor: 'start' | 'middle' | 'end'. y es la línea de base.
function text(font, str, size, x, y, { fill = COLORS.ink, anchor = 'start', spacing = 0, rotate = 0, middleY = false } = {}) {
  const F = G[font];
  const s = size / F.upm;
  const w = textWidth(font, str, size, spacing);
  let x0 = anchor === 'middle' ? -w / 2 : anchor === 'end' ? -w : 0;
  const y0 = middleY ? size * 0.35 : 0;
  let parts = '';
  for (const ch of str) {
    const g = F.g[ch] || F.g[' '];
    if (g[1]) parts += `<path transform="translate(${f2(x0)} ${f2(y0)}) scale(${s.toFixed(5)})" d="${g[1]}"/>`;
    x0 += (g[0] / F.upm) * size + spacing;
  }
  const rot = rotate ? ` rotate(${f2(rotate)})` : '';
  return `<g transform="translate(${f2(x)} ${f2(y)})${rot}" fill="${fill}">${parts}</g>`;
}

// Símbolo de planeta centrado en (x, y)
function glyph(name, x, y, size, fill = COLORS.ink) {
  if (name === 'Sun') {
    const r = size * 0.36;
    return `<g fill="none" stroke="${fill}" stroke-width="${f2(size * 0.07)}"><circle cx="${f2(x)}" cy="${f2(y)}" r="${f2(r)}"/></g>` +
      `<circle cx="${f2(x)}" cy="${f2(y)}" r="${f2(size * 0.08)}" fill="${fill}"/>`;
  }
  if (name === 'Pluto') {
    // Plutón astrológico: círculo sobre una copa, con cruz abajo.
    const sw = f2(size * 0.07);
    const r = size * 0.13;
    const cyc = y - size * 0.2;
    const cw = size * 0.3;
    return `<g fill="none" stroke="${fill}" stroke-width="${sw}" stroke-linecap="round">` +
      `<circle cx="${f2(x)}" cy="${f2(cyc)}" r="${f2(r)}"/>` +
      `<path d="M ${f2(x - cw)} ${f2(cyc - size * 0.08)} A ${f2(cw)} ${f2(cw)} 0 0 0 ${f2(x + cw)} ${f2(cyc - size * 0.08)}"/>` +
      `<line x1="${f2(x)}" y1="${f2(cyc + cw - size * 0.08)}" x2="${f2(x)}" y2="${f2(y + size * 0.42)}"/>` +
      `<line x1="${f2(x - size * 0.16)}" y1="${f2(y + size * 0.27)}" x2="${f2(x + size * 0.16)}" y2="${f2(y + size * 0.27)}"/></g>`;
  }
  const ch = SIMBOLO[name];
  if (!ch || !G.sym.g[ch]) return '';
  const g = G.sym.g[ch];
  const s = size / G.sym.upm;
  const w = g[0] * s;
  return `<path fill="${fill}" transform="translate(${f2(x - w / 2)} ${f2(y + size * 0.36)}) scale(${s.toFixed(5)})" d="${g[1]}"/>`;
}

/* ───────────── Geometría ───────────── */

function polar(cx, cy, r, theta) {
  const t = (theta * Math.PI) / 180;
  return [cx + r * Math.cos(t), cy - r * Math.sin(t)];
}

// Separa los símbolos que quedan muy juntos, manteniendo el orden.
function spread(items, minGap) {
  const arr = items.map(it => ({ ...it, pos: it.lon })).sort((a, b) => a.lon - b.lon);
  for (let iter = 0; iter < 60; iter++) {
    let moved = false;
    for (let i = 0; i < arr.length; i++) {
      const a = arr[i];
      const b = arr[(i + 1) % arr.length];
      let gap = norm360(b.pos - a.pos);
      if (arr.length > 1 && gap < minGap) {
        const push = (minGap - gap) / 2 + 0.01;
        a.pos = norm360(a.pos - push);
        b.pos = norm360(b.pos + push);
        moved = true;
      }
    }
    if (!moved) break;
  }
  return arr;
}

function fmtGradoTabla(lon) {
  const inSign = norm360(lon) % 30;
  let d = Math.floor(inSign);
  let m = Math.round((inSign - d) * 60);
  if (m === 60) { m = 0; d += 1; }
  return `${d}° ${String(m).padStart(2, '0')}’`;
}

/* ───────────── Página ───────────── */

export function ruedaPageSvg(chart, { titulo = '' } = {}) {
  const cx = W / 2;
  const cy = 198;
  const R0 = 168;   // borde exterior
  const R1 = 146;   // borde interior del anillo de signos
  const RG = 126;   // donde van los símbolos
  const RA = 104;   // círculo de aspectos
  const RN = 58;    // números de casas

  const asc = chart.asc;
  const theta = lon => 180 + (norm360(lon) - asc);

  let out = '';

  // Círculos
  out += `<circle cx="${cx}" cy="${cy}" r="${R0}" fill="none" stroke="${COLORS.ink}" stroke-width="1.1"/>`;
  out += `<circle cx="${cx}" cy="${cy}" r="${R1}" fill="none" stroke="${COLORS.ink}" stroke-width="0.6"/>`;
  out += `<circle cx="${cx}" cy="${cy}" r="${RA}" fill="none" stroke="${COLORS.faint}" stroke-width="0.5"/>`;

  // Divisiones y nombres de signos
  for (let i = 0; i < 12; i++) {
    const [x1, y1] = polar(cx, cy, R1, theta(i * 30));
    const [x2, y2] = polar(cx, cy, R0, theta(i * 30));
    out += `<line x1="${f2(x1)}" y1="${f2(y1)}" x2="${f2(x2)}" y2="${f2(y2)}" stroke="${COLORS.ink}" stroke-width="0.6"/>`;
    const th = theta(i * 30 + 15);
    const [tx, ty] = polar(cx, cy, (R0 + R1) / 2, th);
    let rot = 90 - th;
    const thn = norm360(th);
    if (thn > 180 && thn < 360) rot += 180;
    out += text('mono', SIGNOS_ES[i], 7.8, tx, ty, { anchor: 'middle', spacing: 1.2, rotate: rot, middleY: true });
  }

  // Marcas de grados cada 5° sobre el anillo interior
  for (let d = 0; d < 360; d += 5) {
    if (d % 30 === 0) continue;
    const [x1, y1] = polar(cx, cy, R1, theta(d));
    const [x2, y2] = polar(cx, cy, R1 - (d % 10 === 0 ? 3 : 1.8), theta(d));
    out += `<line x1="${f2(x1)}" y1="${f2(y1)}" x2="${f2(x2)}" y2="${f2(y2)}" stroke="${COLORS.soft}" stroke-width="0.35"/>`;
  }

  // Casas: líneas punteadas; ASC y MC más marcadas
  chart.cusps.forEach((c, i) => {
    const eje = i === 0 || i === 3 || i === 6 || i === 9;
    const [x1, y1] = polar(cx, cy, eje ? R1 : RA, theta(c));
    const [x2, y2] = polar(cx, cy, eje ? 0 : 14, theta(c));
    out += `<line x1="${f2(x1)}" y1="${f2(y1)}" x2="${f2(x2)}" y2="${f2(y2)}" stroke="${eje ? COLORS.ink : COLORS.soft}" stroke-width="${eje ? 0.6 : 0.4}" stroke-dasharray="${eje ? '3 2' : '1.6 1.8'}"/>`;
    const next = chart.cusps[(i + 1) % 12];
    const mid = c + norm360(next - c) / 2;
    const [nx, ny] = polar(cx, cy, RN, theta(mid));
    out += text('mono', String(i + 1), 6.2, nx, ny, { anchor: 'middle', fill: COLORS.soft, middleY: true });
  });

  // Etiquetas ASC y MC: pegadas al anillo de signos, al costado del eje, para no tapar planetas
  {
    const [ax, ay] = polar(cx, cy, R1 - 9, theta(asc) - 3.2);
    out += text('mono', 'ASC', 6.2, ax, ay, { anchor: 'middle', middleY: true });
    const [mx, my] = polar(cx, cy, R1 - 9, theta(chart.mc) - 3.2);
    out += text('mono', 'MC', 6.2, mx, my, { anchor: 'middle', middleY: true });
  }

  // Planetas y puntos
  const puntos = [
    ...chart.planets.map(p => ({ name: p.name, lon: p.lon })),
    ...chart.points.filter(p => ['Node', 'Chiron', 'Lilith'].includes(p.name)).map(p => ({ name: p.name, lon: p.lon }))
  ];
  const ubicados = spread(puntos, 7.5);
  for (const p of ubicados) {
    const [px, py] = polar(cx, cy, RA, theta(p.lon));
    const [qx, qy] = polar(cx, cy, RA + 4, theta(p.lon));
    out += `<line x1="${f2(px)}" y1="${f2(py)}" x2="${f2(qx)}" y2="${f2(qy)}" stroke="${COLORS.ink}" stroke-width="0.7"/>`;
    const [gx, gy] = polar(cx, cy, RG, theta(p.pos));
    if (Math.abs(norm360(p.pos - p.lon + 180) - 180) > 1.5) {
      const [lx, ly] = polar(cx, cy, RG - 8, theta(p.pos));
      out += `<line x1="${f2(qx)}" y1="${f2(qy)}" x2="${f2(lx)}" y2="${f2(ly)}" stroke="${COLORS.faint}" stroke-width="0.4"/>`;
    }
    out += glyph(p.name, gx, gy, 12.5);
  }

  // Aspectos entre planetas, ASC y MC
  const pa = [...chart.planets.map(p => ({ name: p.name, lon: p.lon })), { name: 'ASC', lon: asc }, { name: 'MC', lon: chart.mc }];
  const lineas = [];
  for (let i = 0; i < pa.length; i++) {
    for (let j = i + 1; j < pa.length; j++) {
      if (pa[i].name === 'ASC' && pa[j].name === 'MC') continue;
      let d = Math.abs(pa[i].lon - pa[j].lon);
      if (d > 180) d = 360 - d;
      for (const a of ASPECTOS) {
        const orb = Math.abs(d - a.ang);
        if (orb <= a.orbe) {
          lineas.push({ a: pa[i], b: pa[j], asp: a, orb });
          break;
        }
      }
    }
  }
  lineas.sort((x, y) => y.orb - x.orb);
  let lineasSvg = '';
  for (const l of lineas) {
    const [x1, y1] = polar(cx, cy, RA - 1, theta(l.a.lon));
    const [x2, y2] = polar(cx, cy, RA - 1, theta(l.b.lon));
    const w = 0.45 + 1.5 * (1 - l.orb / l.asp.orbe);
    lineasSvg += `<line x1="${f2(x1)}" y1="${f2(y1)}" x2="${f2(x2)}" y2="${f2(y2)}" stroke="${l.asp.color}" stroke-width="${f2(w)}" stroke-linecap="round" opacity="0.92"/>`;
  }

  // Centro
  const centro = `<circle cx="${cx}" cy="${cy}" r="8" fill="#ead7cb" stroke="${COLORS.rust}" stroke-width="0.8"/>` +
    `<circle cx="${cx}" cy="${cy}" r="1.6" fill="${COLORS.ink}"/>`;

  // Tabla de planetas
  let tabla = '';
  const top = 398;
  const fila = 24.5;
  chart.planets.forEach((p, i) => {
    const col = i < 5 ? 0 : 1;
    const row = i % 5;
    const x = col === 0 ? 26 : 210;
    const y = top + row * fila;
    tabla += glyph(p.name, x + 4, y - 3, 8.5, COLORS.ink);
    const nom = PLANETAS_ES[p.name];
    const signo = SIGNOS_TXT[Math.floor(norm360(p.lon) / 30)];
    tabla += text('serif', nom, 8.6, x + 16, y, {});
    const w1 = textWidth('serif', nom + ' ', 8.6);
    tabla += text('serif', 'en', 8.6, x + 16 + w1, y, { fill: COLORS.soft });
    const w2 = textWidth('serif', 'en ', 8.6);
    tabla += text('serif', signo, 8.6, x + 16 + w1 + w2, y, {});
    const xr = col === 0 ? 182 : 366;
    tabla += text('mono', fmtGradoTabla(p.lon), 6.4, xr - 8, y, { anchor: 'end', fill: COLORS.soft });
    if (p.motion === 'Retrograde') tabla += text('mono', 'R', 6.6, xr, y, { anchor: 'end', fill: COLORS.rust });
    tabla += `<line x1="${x}" y1="${f2(y + 9)}" x2="${xr}" y2="${f2(y + 9)}" stroke="${COLORS.faint}" stroke-width="0.4"/>`;
  });

  const tit = titulo ? text('mono', titulo, 6.2, cx, 548, { anchor: 'middle', fill: COLORS.soft, spacing: 0.8 }) : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}pt" height="${H}pt" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="${COLORS.cream}"/>
<svg x="0" y="0" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${FONDO}</svg>
<g>${lineasSvg}</g>
<g>${out}</g>
<g>${centro}</g>
<g>${tabla}</g>
${tit}
</svg>`;
}

/* ───────────── Rueda doble (Sinastría) ───────────── */

const COLOR_B = '#9a4f6b';

// Persona 1 adentro (sus casas y planetas), persona 2 en el anillo de afuera,
// y en el centro los aspectos entre las dos cartas.
export function biRuedaPageSvg(chartA, chartB, { nombreA = 'Persona 1', nombreB = 'Persona 2' } = {}) {
  const cx = W / 2;
  const cy = 198;
  const R0 = 168;   // borde exterior
  const R1 = 146;   // borde interior del anillo de signos
  const RB = 122;   // límite del anillo de la persona 2
  const GB = 134;   // símbolos de la persona 2
  const GA = 108;   // símbolos de la persona 1
  const RA = 90;    // círculo de aspectos
  const RN = 48;    // números de casas

  const asc = chartA.asc;
  const theta = lon => 180 + (norm360(lon) - asc);
  let out = '';

  out += `<circle cx="${cx}" cy="${cy}" r="${R0}" fill="none" stroke="${COLORS.ink}" stroke-width="1.1"/>`;
  out += `<circle cx="${cx}" cy="${cy}" r="${R1}" fill="none" stroke="${COLORS.ink}" stroke-width="0.6"/>`;
  out += `<circle cx="${cx}" cy="${cy}" r="${RB}" fill="none" stroke="${COLORS.ink}" stroke-width="0.45"/>`;
  out += `<circle cx="${cx}" cy="${cy}" r="${RA}" fill="none" stroke="${COLORS.faint}" stroke-width="0.5"/>`;

  // Signos
  for (let i = 0; i < 12; i++) {
    const [x1, y1] = polar(cx, cy, R1, theta(i * 30));
    const [x2, y2] = polar(cx, cy, R0, theta(i * 30));
    out += `<line x1="${f2(x1)}" y1="${f2(y1)}" x2="${f2(x2)}" y2="${f2(y2)}" stroke="${COLORS.ink}" stroke-width="0.6"/>`;
    const th = theta(i * 30 + 15);
    const [tx, ty] = polar(cx, cy, (R0 + R1) / 2, th);
    let rot = 90 - th;
    const thn = norm360(th);
    if (thn > 180 && thn < 360) rot += 180;
    out += text('mono', SIGNOS_ES[i], 7.8, tx, ty, { anchor: 'middle', spacing: 1.2, rotate: rot, middleY: true });
  }
  for (let d = 0; d < 360; d += 5) {
    if (d % 30 === 0) continue;
    const [x1, y1] = polar(cx, cy, R1, theta(d));
    const [x2, y2] = polar(cx, cy, R1 - (d % 10 === 0 ? 3 : 1.8), theta(d));
    out += `<line x1="${f2(x1)}" y1="${f2(y1)}" x2="${f2(x2)}" y2="${f2(y2)}" stroke="${COLORS.soft}" stroke-width="0.35"/>`;
  }

  // Casas de la persona 1
  chartA.cusps.forEach((c, i) => {
    const eje = i === 0 || i === 3 || i === 6 || i === 9;
    const [x1, y1] = polar(cx, cy, eje ? RB : RA, theta(c));
    const [x2, y2] = polar(cx, cy, eje ? 0 : 14, theta(c));
    out += `<line x1="${f2(x1)}" y1="${f2(y1)}" x2="${f2(x2)}" y2="${f2(y2)}" stroke="${eje ? COLORS.ink : COLORS.soft}" stroke-width="${eje ? 0.6 : 0.4}" stroke-dasharray="${eje ? '3 2' : '1.6 1.8'}"/>`;
    const next = chartA.cusps[(i + 1) % 12];
    const mid = c + norm360(next - c) / 2;
    const [nx, ny] = polar(cx, cy, RN, theta(mid));
    out += text('mono', String(i + 1), 6.2, nx, ny, { anchor: 'middle', fill: COLORS.soft, middleY: true });
  });
  {
    const [ax, ay] = polar(cx, cy, RB - 8, theta(asc) - 3.6);
    out += text('mono', 'ASC', 6, ax, ay, { anchor: 'middle', middleY: true });
    const [mx, my] = polar(cx, cy, RB - 8, theta(chartA.mc) - 3.6);
    out += text('mono', 'MC', 6, mx, my, { anchor: 'middle', middleY: true });
  }

  const puntos = chart => [
    ...chart.planets.map(p => ({ name: p.name, lon: p.lon })),
    ...chart.points.filter(p => ['Node', 'Chiron', 'Lilith'].includes(p.name)).map(p => ({ name: p.name, lon: p.lon }))
  ];

  // Planetas de la persona 1 (adentro) y de la persona 2 (afuera)
  const dibujar = (lista, rTick, rGlyph, dir, color, minGap) => {
    for (const p of spread(lista, minGap)) {
      const [px, py] = polar(cx, cy, rTick, theta(p.lon));
      const [qx, qy] = polar(cx, cy, rTick + 4 * dir, theta(p.lon));
      out += `<line x1="${f2(px)}" y1="${f2(py)}" x2="${f2(qx)}" y2="${f2(qy)}" stroke="${color}" stroke-width="0.7"/>`;
      const [gx, gy] = polar(cx, cy, rGlyph, theta(p.pos));
      if (Math.abs(norm360(p.pos - p.lon + 180) - 180) > 1.5) {
        const [lx, ly] = polar(cx, cy, rGlyph - 7 * dir, theta(p.pos));
        out += `<line x1="${f2(qx)}" y1="${f2(qy)}" x2="${f2(lx)}" y2="${f2(ly)}" stroke="${COLORS.faint}" stroke-width="0.4"/>`;
      }
      out += glyph(p.name, gx, gy, 11.5, color);
    }
  };
  dibujar(puntos(chartA), RA, GA, 1, COLORS.ink, 7.5);
  dibujar(puntos(chartB), RB, GB, 1, COLOR_B, 6.8);

  // Aspectos entre las dos cartas (mismos orbes que la sinastría de la API)
  const pa = [...chartA.planets.map(p => ({ name: p.name, lon: p.lon })), { name: 'ASC', lon: chartA.asc }, { name: 'MC', lon: chartA.mc }];
  const pb = [...chartB.planets.map(p => ({ name: p.name, lon: p.lon })), { name: 'ASC', lon: chartB.asc }, { name: 'MC', lon: chartB.mc }];
  const lineas = [];
  for (const a of pa) {
    for (const b of pb) {
      let d = Math.abs(a.lon - b.lon);
      if (d > 180) d = 360 - d;
      for (const asp of ASPECTOS) {
        if (asp.ang === 150) continue;
        const orb = Math.abs(d - asp.ang);
        const lum = ['Sun', 'Moon'].includes(a.name) || ['Sun', 'Moon'].includes(b.name);
        const lim = asp.ang === 60 ? 5 : lum ? 7 : 6;
        if (Math.round(orb * 60) / 60 <= lim) { lineas.push({ a, b, asp, orb, lim }); break; }
      }
    }
  }
  lineas.sort((x, y) => y.orb - x.orb);
  let lineasSvg = '';
  for (const l of lineas) {
    const [x1, y1] = polar(cx, cy, RA - 1, theta(l.a.lon));
    const [x2, y2] = polar(cx, cy, RA - 1, theta(l.b.lon));
    const w = 0.45 + 1.5 * (1 - l.orb / l.lim);
    lineasSvg += `<line x1="${f2(x1)}" y1="${f2(y1)}" x2="${f2(x2)}" y2="${f2(y2)}" stroke="${l.asp.color}" stroke-width="${f2(w)}" stroke-linecap="round" opacity="0.92"/>`;
  }
  const centro = `<circle cx="${cx}" cy="${cy}" r="8" fill="#ead7cb" stroke="${COLORS.rust}" stroke-width="0.8"/>` +
    `<circle cx="${cx}" cy="${cy}" r="1.6" fill="${COLORS.ink}"/>`;

  // Tabla: persona 1 a la izquierda, persona 2 a la derecha
  let tabla = '';
  const top = 400;
  const fila = 14.2;
  const cols = [
    { chart: chartA, nombre: nombreA, x: 26, xr: 186, color: COLORS.ink },
    { chart: chartB, nombre: nombreB, x: 210, xr: 370, color: COLOR_B }
  ];
  for (const c of cols) {
    tabla += `<circle cx="${c.x + 4}" cy="${top - 18}" r="3" fill="${c.color}"/>`;
    tabla += text('serif', c.nombre, 9.6, c.x + 13, top - 14.6, { fill: c.color });
    tabla += `<line x1="${c.x}" y1="${top - 9}" x2="${c.xr}" y2="${top - 9}" stroke="${COLORS.faint}" stroke-width="0.5"/>`;
    c.chart.planets.forEach((p, i) => {
      const y = top + 4 + i * fila;
      tabla += glyph(p.name, c.x + 4, y - 2.8, 7.6, c.color);
      const nom = PLANETAS_ES[p.name];
      const signo = SIGNOS_TXT[Math.floor(norm360(p.lon) / 30)];
      tabla += text('serif', nom, 7.8, c.x + 14, y, {});
      const w1 = textWidth('serif', nom + ' ', 7.8);
      tabla += text('serif', 'en', 7.8, c.x + 14 + w1, y, { fill: COLORS.soft });
      tabla += text('serif', signo, 7.8, c.x + 14 + w1 + textWidth('serif', 'en ', 7.8), y, {});
      tabla += text('mono', fmtGradoTabla(p.lon), 5.9, c.xr - 8, y, { anchor: 'end', fill: COLORS.soft });
      if (p.motion === 'Retrograde') tabla += text('mono', 'R', 6, c.xr, y, { anchor: 'end', fill: COLORS.rust });
    });
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}pt" height="${H}pt" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="${COLORS.cream}"/>
<svg x="0" y="0" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${FONDO}</svg>
<g>${lineasSvg}</g>
<g>${out}</g>
<g>${centro}</g>
<g>${tabla}</g>
</svg>`;
}
