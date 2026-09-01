/**
 * /api/cupon-big3
 *
 * POST  → crea (o recupera) el cupón personal de quien generó su Big 3.
 * GET   → chequeo: abrir en el navegador para ver si la configuración quedó bien.
 *
 * El token de Shopify lo pide el servidor solo, con el ID y el secreto de la app.
 * Dura 24 h y se renueva automáticamente. No hay que copiar ningún token a mano.
 *
 * Variables de entorno en Vercel:
 *   SHOPIFY_STORE_DOMAIN     ycviy0-zm.myshopify.com
 *   SHOPIFY_CLIENT_ID        ID de cliente de la app "Cupones Big 3"
 *   SHOPIFY_CLIENT_SECRET    Secreto de esa app
 *   BIG3_VARIANT_IDS         49917510549781,49917510582549,49917510615317
 *   BIG3_SALT                una frase larga inventada (no cambiarla nunca)
 *   BIG3_HOURS               24   (opcional)
 *   BIG3_PERCENT             20   (opcional)
 */
 
import crypto from 'node:crypto';
 
const ORIGENES_PERMITIDOS = [
  'https://misastrosargentina.com',
  'https://www.misastrosargentina.com'
];
 
const API_VERSION = process.env.SHOPIFY_API_VERSION || '2026-01';
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin O/0/I/1
 
/* ── token: se pide una vez y se reusa hasta que está por vencer ── */
let tokenCache = { valor: null, vence: 0, scope: '' };
 
async function obtenerToken() {
  if (tokenCache.valor && Date.now() < tokenCache.vence) return tokenCache.valor;
 
  const dominio = process.env.SHOPIFY_STORE_DOMAIN;
  const r = await fetch(`https://${dominio}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: process.env.SHOPIFY_CLIENT_ID || '',
      client_secret: process.env.SHOPIFY_CLIENT_SECRET || ''
    })
  });
 
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    throw new Error('No se pudo obtener el token de Shopify: ' + (j.error_description || j.error || r.status));
  }
 
  tokenCache = {
    valor: j.access_token,
    vence: Date.now() + ((j.expires_in || 86399) - 120) * 1000,
    scope: j.scope || ''
  };
  return tokenCache.valor;
}
 
async function shopify(query, variables) {
  const token = await obtenerToken();
  const r = await fetch(`https://${process.env.SHOPIFY_STORE_DOMAIN}/admin/api/${API_VERSION}/graphql.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
    body: JSON.stringify({ query, variables })
  });
  const j = await r.json();
  if (j.errors) throw new Error('Shopify: ' + JSON.stringify(j.errors));
  return j.data;
}
 
function codigoDesdeMail(mail, salt) {
  const h = crypto.createHmac('sha256', salt).update(mail).digest();
  let out = '';
  for (let i = 0; i < 8; i++) out += ALFABETO[h[i] % ALFABETO.length];
  return 'BIG3-' + out;
}
 
function mailValido(m) {
  return typeof m === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(m) && m.length <= 200;
}
 
const Q_BUSCAR = `
  query ($code: String!) {
    codeDiscountNodeByCode(code: $code) {
      id
      codeDiscount { ... on DiscountCodeBasic { endsAt asyncUsageCount } }
    }
  }`;
 
const M_CREAR = `
  mutation ($input: DiscountCodeBasicInput!) {
    discountCodeBasicCreate(basicCodeDiscount: $input) {
      codeDiscountNode { id }
      userErrors { field message }
    }
  }`;
 
const Q_TIENDA = `{ shop { name myshopifyDomain } }`;
 
/* ── chequeo abrible desde el navegador ── */
async function diagnostico(res) {
  const faltan = ['SHOPIFY_STORE_DOMAIN', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'BIG3_SALT', 'BIG3_VARIANT_IDS']
    .filter((k) => !process.env[k]);
 
  const linea = [];
  if (faltan.length) {
    linea.push('❌ Faltan variables de entorno en Vercel: ' + faltan.join(', '));
    return res.status(200).setHeader('Content-Type', 'text/plain; charset=utf-8').send(linea.join('\n'));
  }
  linea.push('✅ Las variables de entorno están cargadas.');
 
  try {
    await obtenerToken();
    linea.push('✅ Shopify entregó el token.');
    linea.push('   Alcances concedidos: ' + (tokenCache.scope || '(vacío)'));
    if (!/write_discounts/.test(tokenCache.scope)) {
      linea.push('❌ Falta el alcance write_discounts. Hay que lanzar una versión nueva de la app con ese alcance.');
    }
    if (!/read_discounts/.test(tokenCache.scope)) {
      linea.push('❌ Falta el alcance read_discounts.');
    }
  } catch (e) {
    linea.push('❌ ' + e.message);
    return res.status(200).setHeader('Content-Type', 'text/plain; charset=utf-8').send(linea.join('\n'));
  }
 
  try {
    const d = await shopify(Q_TIENDA, {});
    linea.push('✅ Conectado a la tienda: ' + d.shop.name + ' (' + d.shop.myshopifyDomain + ')');
  } catch (e) {
    linea.push('❌ No pude consultar la tienda: ' + e.message);
  }
 
  const variantes = String(process.env.BIG3_VARIANT_IDS || '').split(',').filter(Boolean).length;
  linea.push('✅ Variantes configuradas para el descuento: ' + variantes);
  linea.push('');
  linea.push('Si todas las líneas tienen ✅, está listo. Avisale a Claude.');
 
  return res.status(200).setHeader('Content-Type', 'text/plain; charset=utf-8').send(linea.join('\n'));
}
 
export default async function handler(req, res) {
  const origen = req.headers.origin || '';
  if (ORIGENES_PERMITIDOS.includes(origen)) {
    res.setHeader('Access-Control-Allow-Origin', origen);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
 
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method === 'GET') return diagnostico(res);
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });
 
  if (origen && !ORIGENES_PERMITIDOS.includes(origen)) {
    return res.status(403).json({ error: 'Origen no permitido' });
  }
 
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const mail = String(body.email || '').trim().toLowerCase();
    if (!mailValido(mail)) return res.status(400).json({ error: 'Mail inválido' });
 
    const salt = process.env.BIG3_SALT;
    const horas = Number(process.env.BIG3_HOURS || 24);
    const percent = Number(process.env.BIG3_PERCENT || 20);
    const variantes = String(process.env.BIG3_VARIANT_IDS || '')
      .split(',').map((s) => s.trim()).filter(Boolean)
      .map((id) => (id.startsWith('gid://') ? id : `gid://shopify/ProductVariant/${id}`));
 
    if (!salt || !variantes.length) return res.status(500).json({ error: 'Falta configuración del servidor' });
 
    const code = codigoDesdeMail(mail, salt);
 
    const existente = await shopify(Q_BUSCAR, { code });
    const nodo = existente?.codeDiscountNodeByCode;
    if (nodo) {
      const endsAt = nodo.codeDiscount?.endsAt || null;
      return res.status(200).json({
        code,
        expiresAt: endsAt,
        expired: endsAt ? new Date(endsAt).getTime() <= Date.now() : false,
        used: (nodo.codeDiscount?.asyncUsageCount || 0) > 0,
        percent
      });
    }
 
    const ahora = new Date();
    const vence = new Date(ahora.getTime() + horas * 3600 * 1000);
 
    const creado = await shopify(M_CREAR, {
      input: {
        title: `Big 3 personal — ${code}`,
        code,
        startsAt: ahora.toISOString(),
        endsAt: vence.toISOString(),
        usageLimit: 1,
        appliesOncePerCustomer: true,
        context: { all: 'ALL' },
        customerGets: {
          value: { percentage: percent / 100 },
          items: { products: { productVariantsToAdd: variantes } }
        },
        combinesWith: { orderDiscounts: false, productDiscounts: false, shippingDiscounts: false }
      }
    });
 
    const errores = creado?.discountCodeBasicCreate?.userErrors || [];
    if (errores.length && !errores.some((e) => /taken|exists|ya existe/i.test(e.message || ''))) {
      return res.status(500).json({ error: errores.map((e) => e.message).join('; ') });
    }
 
    return res.status(200).json({ code, expiresAt: vence.toISOString(), expired: false, used: false, percent });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
}
 
