// api/klaviyo-big3.js — Vercel Serverless (CommonJS)
// 1) Guarda el Big 3 + datos de nacimiento en el perfil de Klaviyo.  (lo de siempre)
// 2) Crea/recupera el cupón personal de 20% y lo devuelve en la respuesta. (nuevo)
//
// El cupón se hace acá adentro y no en un archivo aparte para no sumar otra
// función serverless: el plan Hobby de Vercel permite 12 y ya estaban las 12.
// Además es el momento justo, porque acá ya tenemos el mail de la persona.
//
// GET a esta misma dirección desde el navegador = chequeo de configuración.
//
// Variables de entorno:
//   KLAVIYO_PRIVATE_KEY      (ya existía)
//   SHOPIFY_STORE_DOMAIN     ycviy0-zm.myshopify.com
//   SHOPIFY_CLIENT_ID        ID de cliente de la app "Cupones Big 3"
//   SHOPIFY_CLIENT_SECRET    Secreto de esa app
//   BIG3_VARIANT_IDS         49917510549781,49917510582549,49917510615317
//   BIG3_SALT                frase larga inventada (no cambiarla nunca)
//   BIG3_HOURS               24  (opcional)
//   BIG3_PERCENT             20  (opcional)

const crypto = require("crypto");

const ALLOWED_ORIGINS = new Set([
  "https://misastros.com",
  "https://www.misastros.com",
  "https://misastrosargentina.com",
  "https://www.misastrosargentina.com",
  "https://jauxxx-v4.myshopify.com",
  "http://localhost:3000",
  "http://localhost:5173",
]);

// El cupón es de la tienda argentina: no se entrega a visitantes de la LLC.
const ORIGENES_CUPON = new Set([
  "https://misastrosargentina.com",
  "https://www.misastrosargentina.com",
]);

// Klaviyo: una cuenta por tienda. Estos dominios usan la cuenta internacional.
const ORIGENES_INTL = new Set([
  "https://misastros.com",
  "https://www.misastros.com",
  "https://jauxxx-v4.myshopify.com",
]);

function klaviyoKeyDe(origin) {
  if (ORIGENES_INTL.has(origin)) {
    return process.env.KLAVIYO_PRIVATE_KEY_INTL || null;
  }
  return process.env.KLAVIYO_PRIVATE_KEY || null;
}

const KLAVIYO_REVISION = "2024-10-15";
const SHOPIFY_API_VERSION = process.env.SHOPIFY_API_VERSION || "2026-01";
const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sin O/0/I/1

function setCors(res, origin) {
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(obj));
}

function sendText(res, texto) {
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end(texto);
}

/* ─────────────── Klaviyo (sin cambios) ─────────────── */

const SIGNO_ES = {
  aries: "Aries", taurus: "Tauro", tauro: "Tauro",
  gemini: "Géminis", geminis: "Géminis", "géminis": "Géminis",
  cancer: "Cáncer", "cáncer": "Cáncer",
  leo: "Leo", virgo: "Virgo", libra: "Libra",
  scorpio: "Escorpio", escorpio: "Escorpio",
  sagittarius: "Sagitario", sagitario: "Sagitario",
  capricorn: "Capricornio", capricornio: "Capricornio",
  aquarius: "Acuario", acuario: "Acuario",
  pisces: "Piscis", piscis: "Piscis",
};

function normalizeSign(raw) {
  if (!raw) return "";
  const key = String(raw).trim().toLowerCase();
  return SIGNO_ES[key] || String(raw).trim();
}

function parseBirthDate(raw) {
  const m = String(raw || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return { fecha: m[0], mesDia: `${m[2]}-${m[3]}` };
}

/* ─────────────── Shopify: token + cupón ─────────────── */

let tokenCache = { valor: null, vence: 0, scope: "" };

async function obtenerToken() {
  if (tokenCache.valor && Date.now() < tokenCache.vence) return tokenCache.valor;

  const r = await fetch(`https://${process.env.SHOPIFY_STORE_DOMAIN}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: process.env.SHOPIFY_CLIENT_ID || "",
      client_secret: process.env.SHOPIFY_CLIENT_SECRET || "",
    }),
  });

  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    throw new Error("Shopify no entregó el token: " + (j.error_description || j.error || r.status));
  }

  tokenCache = {
    valor: j.access_token,
    vence: Date.now() + ((j.expires_in || 86399) - 120) * 1000,
    scope: j.scope || "",
  };
  return tokenCache.valor;
}

async function shopify(query, variables) {
  const token = await obtenerToken();
  const r = await fetch(
    `https://${process.env.SHOPIFY_STORE_DOMAIN}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
      body: JSON.stringify({ query, variables }),
    }
  );
  const j = await r.json();
  if (j.errors) throw new Error("Shopify: " + JSON.stringify(j.errors));
  return j.data;
}

function codigoDesdeMail(mail, salt) {
  const h = crypto.createHmac("sha256", salt).update(mail).digest();
  let out = "";
  for (let i = 0; i < 8; i++) out += ALFABETO[h[i] % ALFABETO.length];
  return "BIG3-" + out;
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

async function obtenerCupon(mail) {
  const salt = process.env.BIG3_SALT;
  const variantes = String(process.env.BIG3_VARIANT_IDS || "")
    .split(",").map((s) => s.trim()).filter(Boolean)
    .map((id) => (id.startsWith("gid://") ? id : `gid://shopify/ProductVariant/${id}`));

  if (!salt || !variantes.length || !process.env.SHOPIFY_CLIENT_ID) return null;

  const horas = Number(process.env.BIG3_HOURS || 24);
  const percent = Number(process.env.BIG3_PERCENT || 20);
  const code = codigoDesdeMail(mail, salt);

  const existente = await shopify(Q_BUSCAR, { code });
  const nodo = existente && existente.codeDiscountNodeByCode;

  if (nodo) {
    const endsAt = (nodo.codeDiscount && nodo.codeDiscount.endsAt) || null;
    return {
      code,
      expiresAt: endsAt,
      expired: endsAt ? new Date(endsAt).getTime() <= Date.now() : false,
      used: ((nodo.codeDiscount && nodo.codeDiscount.asyncUsageCount) || 0) > 0,
      percent,
    };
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
      context: { all: "ALL" },
      customerGets: {
        value: { percentage: percent / 100 },
        items: { products: { productVariantsToAdd: variantes } },
      },
      combinesWith: { orderDiscounts: false, productDiscounts: false, shippingDiscounts: false },
    },
  });

  const errores = (creado && creado.discountCodeBasicCreate && creado.discountCodeBasicCreate.userErrors) || [];
  if (errores.length && !errores.some((e) => /taken|exists|ya existe/i.test(e.message || ""))) {
    throw new Error(errores.map((e) => e.message).join("; "));
  }

  return { code, expiresAt: vence.toISOString(), expired: false, used: false, percent };
}

/* ─────────────── Chequeo desde el navegador ─────────────── */

async function diagnostico(res, probar) {
  const lineas = [];
  const faltan = ["SHOPIFY_STORE_DOMAIN", "SHOPIFY_CLIENT_ID", "SHOPIFY_CLIENT_SECRET", "BIG3_SALT", "BIG3_VARIANT_IDS"]
    .filter((k) => !process.env[k]);

  lineas.push(process.env.KLAVIYO_PRIVATE_KEY ? "✅ Klaviyo Argentina configurado." : "❌ Falta KLAVIYO_PRIVATE_KEY.");
  lineas.push(process.env.KLAVIYO_PRIVATE_KEY_INTL ? "✅ Klaviyo internacional configurado." : "⚠️ Falta KLAVIYO_PRIVATE_KEY_INTL (la tienda internacional no va a guardar mails).");

  if (faltan.length) {
    lineas.push("❌ Faltan variables en Vercel: " + faltan.join(", "));
    return sendText(res, lineas.join("\n"));
  }
  lineas.push("✅ Las variables del cupón están cargadas.");

  try {
    await obtenerToken();
    lineas.push("✅ Shopify entregó el token.");
    lineas.push("   (alcances declarados: " + (tokenCache.scope || "(vacío)") + ")");
  } catch (e) {
    lineas.push("❌ " + e.message);
    return sendText(res, lineas.join("\n"));
  }

  try {
    const d = await shopify(`{ shop { name myshopifyDomain } }`, {});
    lineas.push("✅ Conectado a: " + d.shop.name + " (" + d.shop.myshopifyDomain + ")");
  } catch (e) {
    lineas.push("❌ No pude consultar la tienda: " + e.message);
    return sendText(res, lineas.join("\n"));
  }

  // Lectura real de descuentos. No importa qué diga la lista de alcances:
  // lo único que vale es si Shopify deja leer.
  try {
    await shopify(Q_BUSCAR, { code: "BIG3" });
    lineas.push("✅ Puedo LEER descuentos.");
  } catch (e) {
    lineas.push("❌ No puedo leer descuentos: " + e.message);
    lineas.push("   → hay que agregar read_discounts en una versión nueva de la app.");
    return sendText(res, lineas.join("\n"));
  }

  const n = String(process.env.BIG3_VARIANT_IDS || "").split(",").filter(Boolean).length;
  lineas.push("✅ Variantes alcanzadas por el descuento: " + n);

  if (!probar) {
    lineas.push("");
    lineas.push("Falta probar la escritura. Abrí esta misma dirección agregando  ?probar=1");
    lineas.push("Eso crea UN cupón de prueba (mail test@misastros.com) que vence en 24 h.");
    return sendText(res, lineas.join("\n"));
  }

  try {
    const c = await obtenerCupon("test@misastros.com");
    lineas.push("✅ Puedo CREAR descuentos. Cupón de prueba: " + c.code);
    lineas.push("   vence: " + c.expiresAt + " · " + c.percent + "% · usado: " + (c.used ? "sí" : "no"));
    lineas.push("");
    lineas.push("🎉 Está todo listo. Avisale a Claude.");
  } catch (e) {
    lineas.push("❌ No puedo crear descuentos: " + e.message);
    lineas.push("   → hay que agregar write_discounts en una versión nueva de la app.");
  }

  return sendText(res, lineas.join("\n"));
}

/* ─────────────── Handler ─────────────── */

module.exports = async (req, res) => {
  const origin = req.headers.origin || "";
  setCors(res, origin);

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }
  if (req.method === "GET") return diagnostico(res, /[?&]probar=1/.test(req.url || ""));
  if (req.method !== "POST") {
    return sendJson(res, 405, { ok: false, error: "Use POST" });
  }

  const privateKey = klaviyoKeyDe(origin);
  if (!privateKey) {
    return sendJson(res, 500, {
      ok: false,
      error: ORIGENES_INTL.has(origin)
        ? "Falta KLAVIYO_PRIVATE_KEY_INTL"
        : "Falta KLAVIYO_PRIVATE_KEY",
    });
  }

  let body = {};
  try {
    body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
  } catch {
    return sendJson(res, 400, { ok: false, error: "Body inválido" });
  }

  const {
    email, nombre, sol, luna, ascendente,
    fecha_nacimiento, hora_nacimiento, lugar_nacimiento,
  } = body;

  if (!email) {
    return sendJson(res, 400, { ok: false, error: "Falta email" });
  }

  const mail = String(email).trim().toLowerCase();

  // ── Cupón: si algo falla, no rompe el guardado en Klaviyo ──
  let cupon = null;
  let cuponError = null;
  if (ORIGENES_CUPON.has(origin)) {
    try {
      cupon = await obtenerCupon(mail);
    } catch (e) {
      cuponError = String(e.message || e);
      console.error("Cupon Big3 fail", cuponError);
    }
  }

  // ── Klaviyo: exactamente lo de antes ──
  const birth = parseBirthDate(fecha_nacimiento);

  const properties = {
    big3_sol: normalizeSign(sol),
    big3_luna: normalizeSign(luna),
    big3_ascendente: normalizeSign(ascendente),
    big3_generado: new Date().toISOString(),
  };

  if (birth) {
    properties.fecha_nacimiento = birth.fecha;
    properties.cumple_mes_dia = birth.mesDia;
  }
  if (hora_nacimiento) properties.hora_nacimiento = String(hora_nacimiento);
  if (lugar_nacimiento) properties.lugar_nacimiento = String(lugar_nacimiento);

  if (cupon) {
    properties.big3_cupon = cupon.code;
    properties.big3_cupon_vence = cupon.expiresAt;
  }

  const payload = {
    data: { type: "profile", attributes: { email: mail, properties } },
  };

  if (nombre) payload.data.attributes.first_name = String(nombre).trim();

  try {
    const r = await fetch("https://a.klaviyo.com/api/profile-import/", {
      method: "POST",
      headers: {
        Authorization: `Klaviyo-API-Key ${privateKey}`,
        revision: KLAVIYO_REVISION,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    });

    const text = await r.text();

    if (!r.ok) {
      console.error("Klaviyo error", r.status, text.slice(0, 400));
      // Mismo código de estado que antes; el cupón viaja igual en el cuerpo.
      return sendJson(res, 502, { ok: false, error: "Klaviyo rechazó el perfil", cupon, cuponError });
    }

    return sendJson(res, 200, { ok: true, cupon, cuponError });
  } catch (err) {
    console.error("Klaviyo fetch fail", err);
    return sendJson(res, 500, { ok: false, error: "No se pudo contactar Klaviyo", cupon, cuponError });
  }
};
