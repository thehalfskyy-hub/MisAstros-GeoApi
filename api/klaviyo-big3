// api/klaviyo-big3.js — Vercel Serverless (CommonJS)
// Guarda el Big 3 + datos de nacimiento en el perfil de Klaviyo.
// NO calcula nada: recibe los signos que ya devolvió /api/chart.
// Si falla, no rompe nada del informe: es "fire and forget" desde el front.

const ALLOWED_ORIGINS = new Set([
  "https://misastros.com",
  "https://www.misastros.com",
  "https://misastrosargentina.com",
  "https://www.misastrosargentina.com",
  "https://jauxxx-v4.myshopify.com",
  "http://localhost:3000",
  "http://localhost:5173",
]);

const KLAVIYO_REVISION = "2024-10-15";

function setCors(res, origin) {
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(obj));
}

// Normaliza signos a español, por si vienen en inglés desde la API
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

// "1999-01-01" -> { fecha: "1999-01-01", mesDia: "01-01" }
function parseBirthDate(raw) {
  const m = String(raw || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return { fecha: m[0], mesDia: `${m[2]}-${m[3]}` };
}

module.exports = async (req, res) => {
  const origin = req.headers.origin || "";
  setCors(res, origin);

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== "POST") {
    return sendJson(res, 405, { ok: false, error: "Use POST" });
  }

  const privateKey = process.env.KLAVIYO_PRIVATE_KEY;
  if (!privateKey) {
    return sendJson(res, 500, { ok: false, error: "Falta KLAVIYO_PRIVATE_KEY" });
  }

  let body = {};
  try {
    body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
  } catch {
    return sendJson(res, 400, { ok: false, error: "Body inválido" });
  }

  const {
    email,
    nombre,
    sol,
    luna,
    ascendente,
    fecha_nacimiento,
    hora_nacimiento,
    lugar_nacimiento,
  } = body;

  if (!email) {
    return sendJson(res, 400, { ok: false, error: "Falta email" });
  }

  const birth = parseBirthDate(fecha_nacimiento);

  const properties = {
    big3_sol: normalizeSign(sol),
    big3_luna: normalizeSign(luna),
    big3_ascendente: normalizeSign(ascendente),
    big3_generado: new Date().toISOString(),
  };

  if (birth) {
    properties.fecha_nacimiento = birth.fecha;   // para Revolución Solar
    properties.cumple_mes_dia = birth.mesDia;    // para el flow de cumpleaños
  }
  if (hora_nacimiento) properties.hora_nacimiento = String(hora_nacimiento);
  if (lugar_nacimiento) properties.lugar_nacimiento = String(lugar_nacimiento);

  const payload = {
    data: {
      type: "profile",
      attributes: {
        email: String(email).trim().toLowerCase(),
        properties,
      },
    },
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
      return sendJson(res, 502, { ok: false, error: "Klaviyo rechazó el perfil" });
    }

    return sendJson(res, 200, { ok: true });
  } catch (err) {
    console.error("Klaviyo fetch fail", err);
    return sendJson(res, 500, { ok: false, error: "No se pudo contactar Klaviyo" });
  }
};
