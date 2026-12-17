/**
 * Reperio — Vercel proxy to the Apps Script backend.
 *
 * Why this exists: the Apps Script URL and its token cannot be secret in a
 * static site. Here they live only in Vercel Environment Variables, so the
 * browser never sees either. The site talks to /api/* on its own domain.
 *
 * Vercel env vars required:
 *   GAS_URL          https://script.google.com/macros/s/.../exec
 *   REPERIO_TOKEN    same string as the REPERIO_TOKEN Script Property
 *
 * Files starting with _ are not exposed as routes by Vercel.
 */

const GAS = process.env.GAS_URL;
const TOKEN = process.env.REPERIO_TOKEN || '';
const ORIGIN_HOST = process.env.ALLOWED_HOST || '';

/* --- naive per-instance rate limiting (Vercel runs several instances) --- */
const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const rec = hits.get(key);
  if (!rec || now - rec.start > windowMs) {
    hits.set(key, { start: now, n: 1 });
    return false;
  }
  rec.n += 1;
  if (hits.size > 5000) hits.clear();
  return rec.n > max;
}

function clientIp(req) {
  const f = req.headers['x-forwarded-for'];
  return (Array.isArray(f) ? f[0] : (f || '').split(',')[0]).trim() || 'unknown';
}

/** Reject cross-site calls: the Origin host must match the request host. */
function sameSite(req) {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (!origin) return true;                      // curl / same-origin form posts
  try {
    const o = new URL(origin).host;
    return o === host || (ORIGIN_HOST && o === ORIGIN_HOST);
  } catch {
    return false;
  }
}

function guard(req, res, { write }) {
  if (!GAS) {
    res.status(500).json({ ok: false, error: 'not_configured' });
    return false;
  }
  if (!sameSite(req)) {
    res.status(403).json({ ok: false, error: 'bad_origin' });
    return false;
  }
  const max = write ? 30 : 240;
  if (limited(clientIp(req) + (write ? ':w' : ':r'), max, 60_000)) {
    res.status(429).json({ ok: false, error: 'rate_limited' });
    return false;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return true;
}

async function gas(params) {
  const url = new URL(GAS);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const r = await fetch(url, { redirect: 'follow' });
  const text = await r.text();
  try {
    return JSON.parse(text);
  } catch {
    return { ok: false, error: 'bad_upstream_response' };
  }
}

async function gasPost(payload) {
  const r = await fetch(GAS, {
    method: 'POST',
    redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ ...payload, token: TOKEN }),
  });
  const text = await r.text();
  try {
    return JSON.parse(text);
  } catch {
    return { ok: false, error: 'bad_upstream_response' };
  }
}

function clean(v, max = 2000) {
  return String(v ?? '').replace(/[<>]/g, '').slice(0, max);
}

module.exports = { guard, gas, gasPost, clean, sameSite, limited, clientIp };
