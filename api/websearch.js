/** GET /api/websearch?q=… — internet results for the search box.
 *  Set BRAVE_API_KEY or TAVILY_API_KEY in Vercel. Without one it returns
 *  {ok:false,error:'not_configured'} and the app simply shows no web section. */
const { guard } = require('./_proxy');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'method_not_allowed' });
  }
  if (!guard(req, res, { write: false })) return;

  const q = String(req.query.q || '').trim().slice(0, 200);
  if (!q) return res.status(400).json({ ok: false, error: 'empty_query' });

  const brave = process.env.BRAVE_API_KEY;
  const tavily = process.env.TAVILY_API_KEY;

  try {
    if (brave) {
      const r = await fetch('https://api.search.brave.com/res/v1/web/search?count=5&q=' + encodeURIComponent(q), {
        headers: { Accept: 'application/json', 'X-Subscription-Token': brave },
      });
      const d = await r.json();
      const items = ((d.web && d.web.results) || []).slice(0, 5).map((x) => ({
        title: String(x.title || '').replace(/<[^>]+>/g, ''),
        url: x.url,
        snippet: String(x.description || '').replace(/<[^>]+>/g, '').slice(0, 200),
      }));
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.status(200).json({ ok: true, provider: 'brave', results: items });
    }
    if (tavily) {
      const r = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_key: tavily, query: q, max_results: 5, search_depth: 'basic' }),
      });
      const d = await r.json();
      const items = (d.results || []).slice(0, 5).map((x) => ({
        title: x.title, url: x.url, snippet: String(x.content || '').slice(0, 200),
      }));
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.status(200).json({ ok: true, provider: 'tavily', results: items });
    }
    return res.status(200).json({ ok: false, error: 'not_configured' });
  } catch {
    return res.status(200).json({ ok: false, error: 'search_failed' });
  }
};
