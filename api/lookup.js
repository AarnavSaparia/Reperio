/** GET /api/lookup?url=… — fetch a page and return what it says about itself. */
const { guard } = require('./_proxy');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'method_not_allowed' });
  }
  if (!guard(req, res, { write: false })) return;

  const raw = String(req.query.url || '');
  let target;
  try { target = new URL(raw); } catch { return res.status(400).json({ ok: false, error: 'bad_url' }); }
  if (!/^https?:$/.test(target.protocol)) return res.status(400).json({ ok: false, error: 'bad_scheme' });

  // never let this become an open proxy for private addresses
  const host = target.hostname.toLowerCase();
  if (/^(localhost|127\.|0\.|10\.|192\.168\.|169\.254\.|\[?::1\]?)/.test(host) || /\.(local|internal)$/.test(host)) {
    return res.status(400).json({ ok: false, error: 'blocked_host' });
  }

  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    const r = await fetch(target.href, {
      redirect: 'follow',
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Reperio/1.0 (+bookmark lookup)', Accept: 'text/html' },
    });
    clearTimeout(t);
    if (!r.ok) return res.status(200).json({ ok: false, error: 'http_' + r.status, domain: host });
    const html = (await r.text()).slice(0, 200000);

    const pick = (re) => { const m = html.match(re); return m ? m[1].replace(/\s+/g, ' ').trim().slice(0, 300) : ''; };
    const out = {
      ok: true,
      domain: host,
      title: pick(/<title[^>]*>([\s\S]*?)<\/title>/i),
      description: pick(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)/i) ||
                   pick(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)/i),
      site: pick(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']*)/i),
    };
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.status(200).json(out);
  } catch {
    return res.status(200).json({ ok: false, error: 'unreachable', domain: host });
  }
};
