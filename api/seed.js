/** POST /api/seed  — bulk import in one request instead of hundreds. */
const { guard, gasPost, clean } = require('./_proxy');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'method_not_allowed' });
  }
  if (!guard(req, res, { write: true })) return;

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  const list = body && body.bookmarks;
  if (!Array.isArray(list) || !list.length) return res.status(400).json({ ok: false, error: 'empty' });
  if (list.length > 1000) return res.status(400).json({ ok: false, error: 'too_many' });

  const rows = list
    .filter((b) => b && /^https?:\/\//i.test(b.url || ''))
    .map((b) => ({
      id: clean(b.id, 80) || 'b' + Math.random().toString(36).slice(2, 10),
      title: clean(b.title, 300) || 'Untitled',
      url: clean(b.url, 2000),
      domain: clean(b.domain, 200),
      category: clean(b.category, 60) || 'Unsorted',
      tags: Array.isArray(b.tags) ? b.tags.slice(0, 12).map((t) => clean(t, 40)) : [],
      addedAt: b.addedAt || new Date().toISOString(),
      visits: 0,
      notes: clean(b.notes, 2000),
      folder: clean(b.folder, 120),
    }));

  if (!rows.length) return res.status(400).json({ ok: false, error: 'no_valid_urls' });

  try {
    let added = 0;
    for (let i = 0; i < rows.length; i += 200) {
      const out = await gasPost({ action: 'seed', bookmarks: rows.slice(i, i + 200) });
      if (out && out.ok) added += Number(out.added) || 0;
      else return res.status(502).json({ ok: false, error: (out && out.error) || 'seed_failed', added });
    }
    return res.status(201).json({ ok: true, added });
  } catch {
    return res.status(502).json({ ok: false, error: 'upstream_failed' });
  }
};
