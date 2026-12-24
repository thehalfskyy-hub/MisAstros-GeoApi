// _imprenta-core.js
// Convierte un PDF "digital" (paginas sin demasia, como las que exporta Google Slides)
// en un PDF listo para imprenta: agrega demasia (sangrado), marcas de corte y
// define TrimBox / BleedBox, igual que un PDF exportado desde InDesign.
//
// La demasia se rellena dibujando la misma pagina un poco agrandada por detras,
// recortada al area de demasia; encima va la pagina original al tamaño exacto de corte.
// Asi el area que queda despues del corte es identica al original.

import { PDFDocument, rgb, pushGraphicsState, popGraphicsState, rectangle, clip, endPath } from 'pdf-lib';

const MM = 72 / 25.4;

/**
 * @param {Uint8Array|ArrayBuffer} srcBytes PDF de origen
 * @param {object} o
 *   tipo: 'interior' | 'tapa'
 *   ancho, alto: medida final de corte en mm (interior 165 x 233; tapa 165*2+lomo x 233)
 *   lomo: ancho del lomo en mm (solo tapa, para las marcas de plegado)
 *   demasia: mm de sangrado por lado (3)
 *   margen: mm extra fuera de la demasia para las marcas (7.41, como InDesign)
 *   quitar: numeros de pagina (desde 1) a sacar, ej. [1,2] para la tapa digital
 *   paginas: si se pasa, solo esas paginas (desde 1), en ese orden
 *   rotulo: texto chico abajo de cada pagina (ej. "1953 INT"), opcional
 */
export async function prepararImprenta(srcBytes, o = {}) {
  const tipo = o.tipo === 'tapa' ? 'tapa' : 'interior';
  const lomo = Number(o.lomo) || 0;
  const anchoMm = Number(o.ancho) || (tipo === 'tapa' ? 165 * 2 + lomo : 165);
  const altoMm = Number(o.alto) || 233;
  const demMm = o.demasia == null ? 3 : Number(o.demasia);
  const margenMm = o.margen == null ? 7.41 : Number(o.margen);

  const src = await PDFDocument.load(srcBytes, { ignoreEncryption: true, updateMetadata: false });
  const total = src.getPageCount();
  let idx;
  if (Array.isArray(o.paginas) && o.paginas.length) {
    idx = o.paginas.map(n => Number(n) - 1).filter(i => i >= 0 && i < total);
  } else {
    const fuera = new Set((o.quitar || []).map(n => Number(n) - 1));
    idx = [...Array(total).keys()].filter(i => !fuera.has(i));
  }
  if (!idx.length) throw new Error('No quedan paginas para procesar');

  const out = await PDFDocument.create();
  const emb = await out.embedPdf(src, idx);

  const W = anchoMm * MM, H = altoMm * MM, D = demMm * MM, M = margenMm * MM;
  const off = D + M;                       // de borde de hoja a linea de corte
  const pw = W + 2 * off, ph = H + 2 * off;
  const bx = M, by = M, bw = W + 2 * D, bh = H + 2 * D;  // area de demasia

  emb.forEach((ep, k) => {
    const page = out.addPage([pw, ph]);

    // 1) Fondo para la demasia: pagina agrandada hasta cubrir el area de demasia.
    const s = Math.max(bw / ep.width, bh / ep.height);
    const cw = ep.width * s, chh = ep.height * s;
    page.pushOperators(pushGraphicsState(), rectangle(bx, by, bw, bh), clip(), endPath());
    page.drawPage(ep, { x: bx + (bw - cw) / 2, y: by + (bh - chh) / 2, width: cw, height: chh });
    page.pushOperators(popGraphicsState());

    // 2) Pagina original exacta en el area de corte.
    page.pushOperators(pushGraphicsState(), rectangle(off, off, W, H), clip(), endPath());
    page.drawPage(ep, { x: off, y: off, width: W, height: H });
    page.pushOperators(popGraphicsState());

    // 3) Marcas de corte (fuera de la demasia, como InDesign).
    marcasCorte(page, off, W, H, D, M);
    if (tipo === 'tapa' && lomo > 0) {
      const xl = off + (W - lomo * MM) / 2, xr = xl + lomo * MM;
      for (const x of [xl, xr]) marcaVertical(page, x, off, H, D, M);
    }
    if (o.rotulo) {
      page.drawText(`${o.rotulo}  ${k + 1}`, { x: off, y: Math.max(2, M / 2 - 2), size: 5, color: rgb(0, 0, 0) });
    }

    page.setBleedBox(bx, by, bw, bh);
    page.setTrimBox(off, off, W, H);
  });

  out.setTitle(o.titulo || 'Imprenta');
  out.setProducer('Mis Astros imprenta');
  return out.save({ useObjectStreams: true });
}

function linea(page, x1, y1, x2, y2) {
  page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.25, color: rgb(0, 0, 0) });
}

// Marcas en las 4 esquinas: empiezan en el borde de la demasia y salen hacia afuera.
function marcasCorte(page, off, W, H, D, M) {
  const largo = Math.max(2 * MM, M - 1 * MM);
  const xs = [off, off + W], ys = [off, off + H];
  for (const x of xs) {
    linea(page, x, off - D, x, off - D - largo);            // abajo
    linea(page, x, off + H + D, x, off + H + D + largo);    // arriba
  }
  for (const y of ys) {
    linea(page, off - D, y, off - D - largo, y);            // izquierda
    linea(page, off + W + D, y, off + W + D + largo, y);    // derecha
  }
}

// Marca de plegado del lomo (arriba y abajo).
function marcaVertical(page, x, off, H, D, M) {
  const largo = Math.max(2 * MM, M - 1 * MM);
  linea(page, x, off - D, x, off - D - largo);
  linea(page, x, off + H + D, x, off + H + D + largo);
}
