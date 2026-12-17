/** DELETE /api/bookmarks/:id */
const { guard, gasPost, clean } = require('../_proxy');

module.exports = async function handler(req, res) {
  if (req.method !== 'DELETE') {
    res.setHeader('Allow', 'DELETE');
    return res.status(405).json({ ok: false, error: 'method_not_allowed' });
  }
  if (!guard(req, res, { write: true })) return;

  const id = clean(req.query.id, 80);
  if (!id) return res.status(400).json({ ok: false, error: 'missing_id' });

  try {
    const out = await gasPost({ action: 'delete', id });
    return res.status(out.ok ? 200 : 404).json(out);
  } catch {
    return res.status(502).json({ ok: false, error: 'upstream_failed' });
  }
};
