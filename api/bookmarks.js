/** GET /api/bookmarks  -> list    POST /api/bookmarks -> create */
const { guard, gas, gasPost, clean } = require('./_proxy');

module.exports = async function handler(req, res) {
  if (req.method === 'GET') {
    if (!guard(req, res, { write: false })) return;
    try {
      const out = await gas({ action: 'list' });
      res.setHeader('Cache-Control', 'public, max-age=20, s-maxage=40, stale-while-revalidate=60');
      return res.status(200).json({ bookmarks: out.bookmarks || [] });
    } catch (e) {
      return res.status(502).json({ ok: false, error: 'upstream_failed' });
    }
  }

  if (req.method === 'POST') {
    if (!guard(req, res, { write: true })) return;
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
    if (!body || typeof body !== 'object') return res.status(400).json({ ok: false, error: 'bad_json' });
    if (!/^https?:\/\//i.test(body.url || '')) return res.status(400).json({ ok: false, error: 'invalid_url' });

    const bookmark = {
      id: clean(body.id, 80) || 'b' + Date.now(),
      title: clean(body.title, 300) || 'Untitled',
      url: clean(body.url, 2000),
      domain: clean(body.domain, 200),
      category: clean(body.category, 60) || 'Unsorted',
      tags: Array.isArray(body.tags) ? body.tags.slice(0, 12).map((t) => clean(t, 40)) : [],
      addedAt: body.addedAt || new Date().toISOString(),
      visits: 0,
      notes: clean(body.notes, 2000),
      folder: clean(body.folder, 120),
    };
    try {
      const out = await gasPost({ action: 'create', bookmark });
      return res.status(out.ok ? 201 : 200).json(out);
    } catch {
      return res.status(502).json({ ok: false, error: 'upstream_failed' });
    }
  }

  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ ok: false, error: 'method_not_allowed' });
};
