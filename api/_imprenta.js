// api/_imprenta.js (se llama via /api/imprenta -> chart-proxy, ver vercel.json)
// Prepara un PDF para imprenta (Bibliomanager): demasia de 3 mm, marcas de corte,
// TrimBox/BleedBox, como el PDF que se exportaba desde InDesign.
//
// POST JSON:
//   id      : id del archivo en Google Drive (o url: link de descarga directa de Drive)
//   tipo    : "interior" (165 x 233) o "tapa": arma la tapa completa con la contratapa y el lomo
//             fijos (assets/contratapa-premium.jpg) y el frente = paginaTapa (1) del PDF digital
//   lomo    : ancho del lomo en mm (tapa)
//   quitar  : paginas a sacar, desde 1 (ej. [1,2] para la tapa digital del interior)
//   paginas : solo estas paginas, en este orden (opcional)
//   ancho, alto, demasia, margen, rotulo, titulo : opcionales
// Devuelve el PDF (application/pdf) en streaming, para que no aplique el limite de 4,5 MB.

import { prepararImprenta, prepararTapa } from './_imprenta-core.js';
import fs from 'fs';
import path from 'path';

const DRIVE_HOSTS = ['drive.google.com', 'drive.usercontent.google.com', 'docs.google.com'];

function driveUrl(body) {
  if (body.id) {
    const id = String(body.id).replace(/[^A-Za-z0-9_-]/g, '');
    return `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`;
  }
  if (body.url) {
    const u = new URL(String(body.url));
    if (!DRIVE_HOSTS.includes(u.hostname)) throw new Error('Solo se aceptan links de Google Drive');
    const id = u.searchParams.get('id') || (u.pathname.match(/\/d\/([A-Za-z0-9_-]+)/) || [])[1];
    if (id) return `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`;
    return u.toString();
  }
  throw new Error('Falta id o url del PDF');
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') {
      res.status(405).json({ ok: false, error: 'Usar POST con JSON' });
      return;
    }
    const body = await readBody(req);
    const r = await fetch(driveUrl(body), { redirect: 'follow' });
    if (!r.ok) throw new Error(`No se pudo bajar el PDF (HTTP ${r.status})`);
    const src = new Uint8Array(await r.arrayBuffer());
    if (String.fromCharCode(...src.slice(0, 4)) !== '%PDF') {
      throw new Error('El archivo bajado no es un PDF (revisar que el link de Drive sea publico)');
    }
    let out;
    if (body.tipo === 'tapa') {
      const fondo = fs.readFileSync(path.join(process.cwd(), 'assets', 'contratapa-premium.jpg'));
      out = await prepararTapa(src, fondo, body);
    } else {
      out = await prepararImprenta(src, body);
    }
    const nombre = String(body.nombre || body.titulo || 'imprenta').replace(/[^\w .-]/g, '') + '.pdf';
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
    const STEP = 1 << 20;
    for (let i = 0; i < out.length; i += STEP) {
      if (!res.write(Buffer.from(out.buffer, out.byteOffset + i, Math.min(STEP, out.length - i)))) {
        await new Promise(ok => res.once('drain', ok));
      }
    }
    res.end();
  } catch (e) {
    if (!res.headersSent) res.status(400).json({ ok: false, error: e.message });
    else res.end();
  }
}
