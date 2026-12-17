/**
 * Reperio — Google Apps Script backend
 * ===================================
 * Turns a Google Sheet into the bookmark database, with no server to host.
 * The sheet and its header row are created automatically — nothing to run by hand.
 *
 * SETUP
 *  1. Create a Google Sheet (or open an existing one).
 *  2. Extensions > Apps Script. Paste this file as Code.gs.
 *  3. Deploy > New deployment > Web app
 *       Execute as: Me
 *       Who has access: Anyone
 *     Copy the /exec URL.
 *  4. In assets/js/config.js of the site:
 *       mode: 'sheet',
 *       apiBase: 'https://script.google.com/macros/s/AKfy.../exec'
 *  5. Optional: Project Settings > Script properties > add
 *       REPERIO_TOKEN = some-long-random-string
 *     and put the same string in config.js as token.
 *
 *  The first request — even just opening the deployed URL in a browser — creates
 *  the "Bookmarks" sheet, writes the header row, freezes it and sets column widths.
 *  Running setup() is only needed if you want to wipe and start over.
 *
 * ENDPOINTS
 *   GET  ?action=list                 -> { ok, bookmarks: [...] }
 *   GET  ?action=ping                 -> { ok, version, sheet }
 *   GET  ?action=list&callback=fn     -> JSONP, for browsers that block CORS
 *   POST { action:'create', bookmark:{...}, token }
 *   POST { action:'update', id, bookmark:{...}, token }
 *   POST { action:'delete', id, token }
 *   POST { action:'seed', bookmarks:[...], token }   bulk import
 *
 * NOTE ON CORS
 *  Apps Script cannot answer OPTIONS preflight. The site therefore posts with a
 *  plain-text body (no Content-Type header), which browsers treat as a "simple
 *  request" and send without preflight. Do not add a JSON content type.
 */

var VERSION = '1.1.0';
var SHEET_NAME = 'Bookmarks';
var HEADER = ['id', 'title', 'url', 'domain', 'category', 'tags', 'addedAt', 'visits', 'notes'];
var CACHE_KEY = 'reperio_bookmarks_v1';
var CACHE_SECONDS = 60;

/* ------------------------------------------------------------------ setup */

/** Wipe and rebuild. Only needed if you want a clean sheet. */
function setup() {
  var sh = ensureSheet_();
  sh.clear();
  ensureHeader_(sh);
  CacheService.getScriptCache().remove(CACHE_KEY);
  return 'ready — sheet "' + SHEET_NAME + '" with ' + HEADER.length + ' columns';
}

/**
 * Returns the Bookmarks sheet, creating it if needed, with a correct header row.
 * Safe to call on every request: the header check costs one 1x9 read.
 */
function ensureSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    var id = props_('SPREADSHEET_ID');
    if (!id) throw new Error('No bound spreadsheet. Bind this script to a sheet, or set SPREADSHEET_ID in Script properties.');
    ss = SpreadsheetApp.openById(id);
  }

  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    // reuse an untouched default sheet instead of leaving an empty one behind
    var sheets = ss.getSheets();
    if (sheets.length === 1 && sheets[0].getLastRow() === 0 && sheets[0].getName() !== SHEET_NAME) {
      sh = sheets[0].setName(SHEET_NAME);
    } else {
      sh = ss.insertSheet(SHEET_NAME);
    }
  }

  ensureHeader_(sh);
  return sh;
}

/**
 * Makes row 1 the header.
 *  - empty row        -> write the header
 *  - looks like data  -> insert a row above it, then write the header (data is kept)
 *  - looks like header-> overwrite in place, so renamed columns get fixed
 * Returns true when the header was written.
 */
function ensureHeader_(sh) {
  var last = sh.getLastRow();
  var row1 = last >= 1 ? sh.getRange(1, 1, 1, HEADER.length).getValues()[0] : [];
  var filled = row1.filter(function (v) { return String(v).trim() !== ''; }).length;

  var same = filled === HEADER.length;
  if (same) {
    for (var i = 0; i < HEADER.length; i++) {
      if (String(row1[i]).trim().toLowerCase() !== HEADER[i].toLowerCase()) { same = false; break; }
    }
  }
  if (same) {
    if (sh.getFrozenRows() !== 1) styleHeader_(sh);   // header fine, just not styled yet
    return false;
  }

  if (filled > 0 && !looksLikeHeader_(row1)) sh.insertRowBefore(1);

  sh.getRange(1, 1, 1, HEADER.length).setValues([HEADER]);
  styleHeader_(sh);
  return true;
}

/** A first row of short, word-like cells that mentions a known column is a header. */
function looksLikeHeader_(row) {
  var known = 0, words = 0;
  for (var i = 0; i < row.length; i++) {
    var v = String(row[i]).trim();
    if (!v) continue;
    if (/^[A-Za-z][A-Za-z ]{0,15}$/.test(v)) words++;
    if (HEADER.indexOf(v.toLowerCase()) > -1) known++;
  }
  return known >= 2 || (words >= 3 && known >= 1);
}

function styleHeader_(sh) {
  sh.getRange(1, 1, 1, HEADER.length)
    .setFontWeight('bold')
    .setBackground('#0a0a0b')
    .setFontColor('#e8e3d9')
    .setVerticalAlignment('middle');
  sh.setFrozenRows(1);
  sh.setColumnWidth(1, 90);
  sh.setColumnWidth(2, 280);
  sh.setColumnWidth(3, 320);
  sh.setColumnWidth(6, 200);
}

function props_(k) { return PropertiesService.getScriptProperties().getProperty(k); }

/* -------------------------------------------------------------------- http */

function doGet(e) {
  var p = (e && e.parameter) || {};
  var action = p.action || 'list';
  var out;
  try {
    if (action === 'list') out = { ok: true, bookmarks: listBookmarks_() };
    else if (action === 'ping') out = { ok: true, version: VERSION, sheet: ensureSheet_().getName(), columns: HEADER };
    else out = { ok: false, error: 'unknown_action' };
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  return respond_(out, p.callback);
}

function doPost(e) {
  var body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return respond_({ ok: false, error: 'bad_json' });
  }
  if (!authorised_(body.token)) return respond_({ ok: false, error: 'unauthorised' });

  var action = body.action || 'create';
  var out;
  try {
    if (action === 'create') out = create_(body.bookmark || body);
    else if (action === 'update') out = update_(body.id, body.bookmark || body);
    else if (action === 'delete') out = remove_(body.id);
    else if (action === 'seed') out = seed_(body.bookmarks || []);
    else out = { ok: false, error: 'unknown_action' };
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  return respond_(out);
}

function respond_(obj, callback) {
  var body = JSON.stringify(obj);
  if (callback) {
    return ContentService.createTextOutput(callback + '(' + body + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(body).setMimeType(ContentService.MimeType.JSON);
}

function authorised_(token) {
  var want = props_('REPERIO_TOKEN');
  if (!want) return true;               // no token configured: open
  return String(token || '') === String(want);
}

/* ------------------------------------------------------------------- data */

function listBookmarks_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get(CACHE_KEY);
  if (hit) return JSON.parse(hit);

  var sh = ensureSheet_();
  var last = sh.getLastRow();
  var out = [];
  if (last > 1) {
    var rows = sh.getRange(2, 1, last - 1, HEADER.length).getValues();
    for (var i = 0; i < rows.length; i++) {
      if (!rows[i][0]) continue;
      out.push(rowToObject_(rows[i]));
    }
  }
  cache.put(CACHE_KEY, JSON.stringify(out), CACHE_SECONDS);
  return out;
}

function rowToObject_(r) {
  var o = {};
  for (var i = 0; i < HEADER.length; i++) o[HEADER[i]] = r[i];
  o.tags = o.tags ? String(o.tags).split(',').map(function (t) { return t.trim(); }).filter(Boolean) : [];
  o.visits = Number(o.visits) || 0;
  if (o.addedAt instanceof Date) o.addedAt = o.addedAt.toISOString();
  return o;
}

function objectToRow_(b) {
  return [
    clean_(b.id) || 'b' + Date.now(),
    clean_(b.title) || 'Untitled',
    clean_(b.url),
    clean_(b.domain) || domainOf_(b.url),
    clean_(b.category) || 'Unsorted',
    (b.tags || []).slice(0, 12).map(clean_).join(', '),
    b.addedAt || new Date().toISOString(),
    Number(b.visits) || 0,
    clean_(b.notes)
  ];
}

function create_(b) {
  if (!/^https?:\/\//i.test(b.url || '')) return { ok: false, error: 'invalid_url' };

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = ensureSheet_();
    var dup = findDuplicate_(sh, b.url);
    if (dup) return { ok: false, error: 'duplicate', existing: dup };

    var row = objectToRow_(b);
    sh.appendRow(row);
    CacheService.getScriptCache().remove(CACHE_KEY);
    return { ok: true, id: row[0] };
  } finally {
    lock.releaseLock();
  }
}

function update_(id, b) {
  if (!id) return { ok: false, error: 'missing_id' };
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = ensureSheet_();
    var idx = findRow_(sh, id);
    if (idx < 0) return { ok: false, error: 'not_found' };
    var cur = rowToObject_(sh.getRange(idx, 1, 1, HEADER.length).getValues()[0]);
    var merged = {};
    for (var k in cur) merged[k] = cur[k];
    for (var j in b) if (b[j] !== undefined && b[j] !== null) merged[j] = b[j];
    merged.id = id;
    sh.getRange(idx, 1, 1, HEADER.length).setValues([objectToRow_(merged)]);
    CacheService.getScriptCache().remove(CACHE_KEY);
    return { ok: true, id: id };
  } finally {
    lock.releaseLock();
  }
}

function remove_(id) {
  if (!id) return { ok: false, error: 'missing_id' };
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = ensureSheet_();
    var idx = findRow_(sh, id);
    if (idx < 0) return { ok: false, error: 'not_found' };
    sh.deleteRow(idx);
    CacheService.getScriptCache().remove(CACHE_KEY);
    return { ok: true, id: id };
  } finally {
    lock.releaseLock();
  }
}

function seed_(list) {
  if (!list.length) return { ok: true, added: 0 };
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = ensureSheet_();
    var rows = [];
    var seen = {};
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      if (!b || !/^https?:\/\//i.test(b.url || '')) continue;
      var key = normaliseUrl_(b.url);
      if (seen[key]) continue;
      seen[key] = 1;
      rows.push(objectToRow_(b));
    }
    if (rows.length) {
      sh.getRange(sh.getLastRow() + 1, 1, rows.length, HEADER.length).setValues(rows);
    }
    CacheService.getScriptCache().remove(CACHE_KEY);
    return { ok: true, added: rows.length };
  } finally {
    lock.releaseLock();
  }
}

/* ----------------------------------------------------------------- helpers */

function findRow_(sh, id) {
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

function findDuplicate_(sh, url) {
  var last = sh.getLastRow();
  if (last < 2) return null;
  var key = normaliseUrl_(url);
  var rows = sh.getRange(2, 1, last - 1, HEADER.length).getValues();
  for (var i = 0; i < rows.length; i++) {
    if (normaliseUrl_(rows[i][2]) === key) return rowToObject_(rows[i]);
  }
  return null;
}

/** Same rules as the site: ignore www, trailing slash, fragment and tracking params. */
function normaliseUrl_(u) {
  try {
    var s = String(u || '').trim();
    var m = s.match(/^(https?):\/\/([^\/?#]+)([^?#]*)/i);
    if (!m) return s.toLowerCase();
    var host = m[2].toLowerCase().replace(/^www\./, '');
    var path = (m[3] || '/').replace(/\/+$/, '') || '/';
    var qs = s.split('?')[1];
    var keep = [];
    if (qs) {
      qs = qs.split('#')[0].split('&');
      for (var i = 0; i < qs.length; i++) {
        if (!qs[i]) continue;
        var k = qs[i].split('=')[0];
        if (/^(utm_|gclid$|fbclid$|mc_cid$|mc_eid$|igshid$|spm$|si$|ref_src$|_ga$|gclsrc$)/i.test(k)) continue;
        keep.push(qs[i]);
      }
      keep.sort();
    }
    return host + path + (keep.length ? '?' + keep.join('&') : '');
  } catch (e) {
    return String(u || '').toLowerCase();
  }
}

function domainOf_(u) {
  var m = String(u || '').match(/^https?:\/\/([^\/?#]+)/i);
  return m ? m[1].toLowerCase().replace(/^www\./, '') : '';
}

function clean_(v) {
  return String(v === undefined || v === null ? '' : v)
    .replace(/[<>]/g, '')
    .substring(0, 2000);
}
