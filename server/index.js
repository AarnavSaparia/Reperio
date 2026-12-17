import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { google } from 'googleapis';

const app = express();
const PORT = process.env.PORT || 3001;
const SHEET_ID = process.env.SHEET_ID;
const RANGE = process.env.SHEET_RANGE || 'Bookmarks!A1:I';
const ORIGIN = (process.env.ALLOWED_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);

app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '32kb' }));
app.use(cors({
  origin(origin, cb) {
    if (!origin || ORIGIN.includes(origin)) return cb(null, true);
    cb(new Error('Origin not allowed'));
  },
  credentials: true,
}));

const writeLimiter = rateLimit({ windowMs: 60_000, max: 30, standardHeaders: true });

const auth = new google.auth.JWT({
  email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
  key: (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
  scopes: ['https://www.googleapis.com/auth/spreadsheets'],
});
const sheets = google.sheets({ version: 'v4', auth });

const COLS = ['id', 'title', 'url', 'domain', 'category', 'tags', 'addedAt', 'visits', 'notes'];
const HEADER = ['id', 'title', 'url', 'domain', 'category', 'tags', 'addedAt', 'visits', 'notes'];

let cache = { at: 0, data: null };
const TTL = 60_000;

const clean = s => String(s ?? '').replace(/[<>]/g, '').slice(0, 2000);

function rowToObj(r) {
  const o = {};
  COLS.forEach((k, i) => { o[k] = r[i] ?? ''; });
  o.tags = o.tags ? String(o.tags).split(',').map(t => t.trim()).filter(Boolean) : [];
  o.visits = Number(o.visits) || 0;
  return o;
}
const objToRow = o => COLS.map(k => Array.isArray(o[k]) ? o[k].join(', ') : (o[k] ?? ''));

app.get('/api/bookmarks', async (req, res) => {
  try {
    if (cache.data && Date.now() - cache.at < TTL) {
      res.set('Cache-Control', 'public, max-age=30');
      return res.json({ bookmarks: cache.data });
    }
    const r = await sheets.spreadsheets.values.get({ spreadsheetId: SHEET_ID, range: RANGE });
    const rows = (r.data.values || []).slice(1).filter(x => x && x[0]);
    cache = { at: Date.now(), data: rows.map(rowToObj) };
    res.set('Cache-Control', 'public, max-age=30');
    res.json({ bookmarks: cache.data });
  } catch (err) {
    console.error('read failed', err.message);
    res.status(500).json({ error: 'sheet_read_failed' });
  }
});

app.post('/api/bookmarks', writeLimiter, async (req, res) => {
  const b = req.body || {};
  if (!/^https?:\/\//i.test(b.url || '')) return res.status(400).json({ error: 'invalid_url' });
  const row = objToRow({
    id: b.id || 'b' + Date.now(),
    title: clean(b.title) || 'Untitled',
    url: clean(b.url),
    domain: clean(b.domain) || '',
    category: clean(b.category) || 'Unsorted',
    tags: (b.tags || []).slice(0, 12).map(clean),
    addedAt: b.addedAt || new Date().toISOString(),
    visits: 0,
    notes: clean(b.notes || ''),
  });
  try {
    await sheets.spreadsheets.values.append({
      spreadsheetId: SHEET_ID, range: RANGE,
      valueInputOption: 'USER_ENTERED', insertDataOption: 'INSERT_ROWS',
      requestBody: { values: [row] },
    });
    cache = { at: 0, data: null };
    res.status(201).json({ ok: true, id: row[0] });
  } catch (err) {
    console.error('write failed', err.message);
    res.status(500).json({ error: 'sheet_write_failed' });
  }
});

app.delete('/api/bookmarks/:id', writeLimiter, async (req, res) => {
  try {
    const r = await sheets.spreadsheets.values.get({ spreadsheetId: SHEET_ID, range: RANGE });
    const rows = r.data.values || [];
    const idx = rows.findIndex(x => x[0] === req.params.id);
    if (idx < 1) return res.status(404).json({ error: 'not_found' });
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SHEET_ID,
      requestBody: { requests: [{
        deleteDimension: { range: { sheetId: 0, dimension: 'ROWS', startIndex: idx, endIndex: idx + 1 } } }] },
    });
    cache = { at: 0, data: null };
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'sheet_delete_failed' });
  }
});

app.get('/health', (_, res) => res.json({ ok: true, sheet: Boolean(SHEET_ID) }));

app.use((err, _req, res, _next) => {
  console.error(err.message);
  res.status(500).json({ error: 'server_error' });
});

app.listen(PORT, () => console.log('reperio api on :' + PORT));
