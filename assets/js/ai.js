/* Reperio AI — semantic search layer.
   Runs entirely in the browser: a 23 MB MiniLM model in a Web Worker,
   vectors cached in IndexedDB, fused with the keyword engine.
   If anything fails, the app silently keeps using keywords. */

window.AI = (function () {
  'use strict';

  var STATUS = 'idle';           // idle | loading | ready | failed
  var progress = 0;
  var listeners = [];
  var worker = null;
  var pending = {};
  var seq = 0;
  var vectors = {};              // id -> Float32Array
  var indexBuilt = false;

  function emit() {
    listeners.forEach(function (f) { try { f(STATUS, progress); } catch (e) {} });
  }
  function onStatus(fn) { listeners.push(fn); fn(STATUS, progress); }

  /* ---------------- IndexedDB ---------------- */
  var DB = 'reperio-ai', STORE = 'vec', dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      var r = indexedDB.open(DB, 1);
      r.onupgradeneeded = function () {
        var d = r.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'id' });
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    return dbp;
  }
  function dbGet(id) {
    return db().then(function (d) {
      return new Promise(function (res) {
        var t = d.transaction(STORE, 'readonly').objectStore(STORE).get(id);
        t.onsuccess = function () { res(t.result || null); };
        t.onerror = function () { res(null); };
      });
    }).catch(function () { return null; });
  }
  function dbPut(rec) {
    return db().then(function (d) {
      return new Promise(function (res) {
        var t = d.transaction(STORE, 'readwrite').objectStore(STORE).put(rec);
        t.onsuccess = function () { res(true); };
        t.onerror = function () { res(false); };
      });
    }).catch(function () { return false; });
  }

  /* ---------------- hashing ---------------- */
  function hash(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(36);
  }
  function itemText(b) {
    return [b.title, b.description || '', (b.tags || []).join(' '), b.category || '', b.domain || ''].join(' ').trim();
  }

  /* ---------------- worker ---------------- */
  function ensureWorker() {
    if (worker) return true;
    try {
      worker = new Worker('assets/js/ai-worker.js', { type: 'module' });
      worker.onmessage = function (e) {
        var d = e.data || {};
        if (d.type === 'fatal') { window.__aiFatal = d.message; STATUS = 'failed'; emit(); }
        if (d.type === 'ready') { STATUS = 'ready'; emit(); }
        if (d.type === 'progress') { progress = d.pct; emit(); }
        if (d.id && pending[d.id]) {
          var p = pending[d.id]; delete pending[d.id];
          if (d.type === 'error') p.rej(new Error(d.message || 'worker error'));
          else p.res(d.vectors || []);
        }
      };
      worker.onerror = function (ev) {
        window.__aiFatal = (ev && (ev.message || ev.type)) || 'worker error';
        STATUS = 'failed'; emit();
      };
      return true;
    } catch (e) { STATUS = 'failed'; emit(); return false; }
  }
  function call(type, texts) {
    return new Promise(function (res, rej) {
      var id = ++seq;
      pending[id] = { res: res, rej: rej };
      worker.postMessage({ id: id, type: type, texts: texts || [] });
      setTimeout(function () {
        if (pending[id]) { delete pending[id]; rej(new Error('timeout')); }
      }, 120000);
    });
  }
  function embed(texts) {
    if (!ensureWorker()) return Promise.reject(new Error('no worker'));
    return call('embed', texts).catch(function (e) { STATUS = 'failed'; emit(); throw e; });
  }

  /* ---------------- index ---------------- */
  function boot(items) {
    if (STATUS === 'loading' || STATUS === 'ready') return Promise.resolve();
    if (navigator.deviceMemory && navigator.deviceMemory < 2) {
      STATUS = 'failed'; emit();
      return Promise.reject(new Error('device memory too low'));
    }
    if (STATUS === 'failed') return Promise.reject(new Error('failed'));
    STATUS = 'loading'; emit();
    if (!ensureWorker()) return Promise.reject(new Error('no worker'));
    return buildIndex(items);
  }

  function buildIndex(items) {
    var todo = [];
    return Promise.all(items.map(function (b) {
      var txt = itemText(b), h = hash(txt);
      return dbGet(b.id).then(function (rec) {
        if (rec && rec.hash === h) { vectors[b.id] = new Float32Array(rec.v); return; }
        todo.push({ b: b, txt: txt, h: h });
      });
    })).then(function () {
      indexBuilt = true;
      if (!todo.length) { STATUS = 'ready'; emit(); return; }
      return runBatches(todo);
    }).then(function () {
      STATUS = 'ready'; progress = 100; emit();
    }).catch(function () { STATUS = 'failed'; emit(); });
  }

  function runBatches(todo, size) {
    size = size || 8;
    if (!todo.length) return Promise.resolve();
    var batch = todo.splice(0, size);
    return embed(batch.map(function (x) { return x.txt; })).then(function (vecs) {
      vecs.forEach(function (v, i) {
        var it = batch[i];
        vectors[it.b.id] = new Float32Array(v);
        dbPut({ id: it.b.id, hash: it.h, v: Array.from(v) });
      });
      progress = Math.min(99, Math.round(((todo.length === 0 ? 1 : 0.5)) * 100));
      emit();
      return runBatches(todo, size);
    });
  }

  function addOne(b) {
    if (STATUS !== 'ready') return Promise.resolve();
    var txt = itemText(b);
    return embed([txt]).then(function (v) {
      vectors[b.id] = new Float32Array(v[0]);
      return dbPut({ id: b.id, hash: hash(txt), v: v[0] });
    }).catch(function () {});
  }

  function drop(id) { delete vectors[id]; }

  /* ---------------- retrieval ---------------- */
  function tokenize(s) {
    return String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  }
  function bm25(items, q) {
    var qt = tokenize(q);
    if (!qt.length) return [];
    var docs = items.map(function (b) { return tokenize(itemText(b)); });
    var N = docs.length, avg = docs.reduce(function (a, d) { return a + d.length; }, 0) / (N || 1);
    var df = {};
    docs.forEach(function (d) {
      var seen = {};
      d.forEach(function (t) { if (!seen[t]) { seen[t] = 1; df[t] = (df[t] || 0) + 1; } });
    });
    var k1 = 1.5, b = 0.75;
    return items.map(function (it, i) {
      var d = docs[i], tf = {}, s = 0;
      d.forEach(function (t) { tf[t] = (tf[t] || 0) + 1; });
      qt.forEach(function (t) {
        var f = tf[t] || 0;
        if (!f) return;
        var idf = Math.log(1 + (N - (df[t] || 0) + 0.5) / ((df[t] || 0) + 0.5));
        s += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * (d.length / (avg || 1))));
      });
      return { it: it, score: s };
    }).filter(function (r) { return r.score > 0; }).sort(function (a, b) { return b.score - a.score; });
  }

  function cosine(a, b) {
    var s = 0, n = Math.min(a.length, b.length);
    for (var i = 0; i < n; i++) s += a[i] * b[i];
    return s;
  }

  function rrf(lists, k) {
    k = k || 60;
    var score = {}, seen = {};
    lists.forEach(function (list) {
      list.forEach(function (r, i) {
        var id = r.it.id;
        score[id] = (score[id] || 0) + 1 / (k + i + 1);
        if (!seen[id]) seen[id] = { it: r.it, why: r.why || null, kw: 0, sem: 0 };
        if (r.kind === 'kw') seen[id].kw = r.score;
        if (r.kind === 'sem') seen[id].sem = r.score;
        if (r.why && !seen[id].why) seen[id].why = r.why;
      });
    });
    return Object.keys(score).map(function (id) {
      return { it: seen[id].it, score: score[id], why: seen[id].why, kw: seen[id].kw, sem: seen[id].sem };
    }).sort(function (a, b) { return b.score - a.score; });
  }

  function search(items, q, keywordResults, aliasTerms) {
    if (STATUS !== 'ready') return Promise.resolve(null);
    var withVec = items.filter(function (b) { return vectors[b.id]; });
    if (!withVec.length) return Promise.resolve(null);
    return embed([q]).then(function (v) {
      var qv = new Float32Array(v[0]);
      var sem = withVec.map(function (b) {
        return { it: b, score: cosine(qv, vectors[b.id]), kind: 'sem' };
      }).sort(function (a, b) { return b.score - a.score; }).slice(0, 25);
      if (!sem.length) return null;
      var top = sem[0].score, second = sem.length > 1 ? sem[1].score : 0;
      var strong = top >= 0.22;                                  // clearly on topic
      var stands = top >= 0.10 && second > 0 && (top / second) >= 1.25;  // weak but clearly ahead
      if (!strong && !stands) return null;
      if (!strong) sem = sem.slice(0, 3);                         // less sure: keep the list short   // nothing is close enough to be useful
      var best = sem[0];
      var kw = (keywordResults || []).map(function (r) { return { it: r.it, score: r.score, why: r.why, kind: 'kw' }; });
      var fused = rrf([kw, sem]).filter(function (r) {
        return r.kw > 0 || r.sem >= best.score * 0.45;
      });
      return fused.slice(0, 24).map(function (r) {
        var why = r.why;
        if (!why) why = (r.sem >= best.score * 0.92 && r.sem > 0) ? 'closest match by meaning' : 'related by meaning';
        return { it: r.it, score: r.score, why: why, sem: r.sem };
      });
    }).catch(function () { return null; });
  }

  /* nearest neighbours -> tags */
  function suggestTags(items, text, k) {
    k = k || 5;
    if (STATUS !== 'ready') return Promise.resolve(null);
    var withVec = items.filter(function (b) { return vectors[b.id] && (b.tags || []).length; });
    if (withVec.length < 2) return Promise.resolve(null);
    return embed([text]).then(function (v) {
      var qv = new Float32Array(v[0]);
      var near = withVec.map(function (b) { return { b: b, s: cosine(qv, vectors[b.id]) }; })
        .filter(function (x) { return x.s >= 0.30; })
        .sort(function (a, b) { return b.s - a.s; }).slice(0, k);
      if (near.length < 2) return null;
      var tally = {};
      near.forEach(function (n) {
        (n.b.tags || []).forEach(function (t) { tally[t] = (tally[t] || 0) + n.s; });
      });
      var tags = Object.keys(tally).sort(function (a, b) { return tally[b] - tally[a]; }).slice(0, 4);
      return { tags: tags, near: near.length, top: near[0] ? near[0].b : null };
    }).catch(function () { return null; });
  }

  return {
    boot: boot, search: search, suggestTags: suggestTags, addOne: addOne, drop: drop,
    onStatus: onStatus,
    status: function () { return STATUS; },
    ready: function () { return STATUS === 'ready'; },
    count: function () { return Object.keys(vectors).length; }
  };
})();
