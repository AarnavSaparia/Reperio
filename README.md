# Reperio

**Every link, remembered.** A bookmark archive that finds things by meaning, not just by keyword.

---

## What's in the box

```
index.html              the app (one page)
assets/css/style.css    all styling, responsive from 320px up
assets/js/app.js        the app logic — no framework, no build step
assets/js/config.js     switch between local mode and the Sheets API
assets/data/sample.json demo bookmarks, used on first run
assets/img/bg.jpg       the only image on the site (138 KB)
sw.js                   service worker — offline support
manifest.webmanifest    installable as an app
404.html  offline.html  error pages
server/                 the Google Sheets API (Node + Express)
```

Total weight of the site itself: **about 250 KB**, background photo included.

## Run it

Open `index.html` in a browser. It works immediately in local mode — bookmarks are saved to
`localStorage`, no server needed.

Serve it properly instead (service worker and fonts behave better over http):

```bash
python3 -m http.server 8000
```

## Modes

`assets/js/config.js`

```js
window.REPERIO_CONFIG = {
  mode: 'local',   // 'local' = this browser only
  apiBase: ''      // 'sheet' = read/write the Google Sheet via the API
};
```

- **local** — zero setup. Good for trying it, and for a personal offline archive.
- **sheet** — every bookmark is a row in a Google Sheet. Set `mode: 'sheet'` and `apiBase`
  to your deployed API URL.

## Connecting Google Sheets

1. Create a spreadsheet named **Bookmarks** with this header row in `A1:I1`:

   ```
   id | title | url | domain | category | tags | addedAt | visits | notes
   ```

2. In Google Cloud: create a project, enable the **Google Sheets API**, create a
   **service account**, and download its JSON key.
3. Share the spreadsheet with the service account's email as **Editor**.
4. In `server/`, copy `.env.example` to `.env` and fill it in:

   ```
   SHEET_ID=...                       # from the sheet URL
   GOOGLE_SERVICE_ACCOUNT_EMAIL=...
   GOOGLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
   ALLOWED_ORIGIN=https://yourname.github.io
   ```

5. `cd server && npm install && npm start`
6. Deploy the server to Vercel or Render, then point `apiBase` at it.

**Never commit `.env`.** It is in `.gitignore`.

## Deploying to Vercel

1. Push the repo to GitHub and import it in Vercel. Framework preset: **Other**.
   No build command, no output directory — it is a static site plus `api/`.
2. **Settings → Environment Variables**, add for Production, Preview and Development:

   ```
   GAS_URL        https://script.google.com/macros/s/.../exec
   REPERIO_TOKEN  the same string as the REPERIO_TOKEN Script Property
   ```

3. Redeploy.

The browser then calls `/api/bookmarks` on your own domain. `api/bookmarks.js`
proxies to Apps Script and attaches the token server-side, so neither the URL
nor the token is ever visible in the page. `vercel.json` adds HSTS, a strict
CSP, frame denial, MIME and referrer protection, and keeps `sw.js` uncached.

`reperio-demo.html` is a single file with inline scripts — useful to open
locally, but do not deploy it, because the CSP blocks inline scripts by design.

## Deploying the site

Push the repo and turn on GitHub Pages (Settings → Pages → branch `main`, folder `/`).
All paths are relative, so it works from a project URL like `https://user.github.io/reperio/`
without any changes.

## API

| Method | Path | What it does |
|---|---|---|
| GET | `/api/bookmarks` | All bookmarks, cached 60s |
| POST | `/api/bookmarks` | Append one row |
| DELETE | `/api/bookmarks/:id` | Delete by id |
| GET | `/health` | Liveness |

Writes are rate-limited to 30/minute per IP. Input is validated and stripped of `<>`.

## Search

Type `kyc`, `fd`, or a phrase like `how to open a demat account`.

Matching runs over tags, title, category, description and domain, with an alias table
(`assets/js/app.js` → `ALIAS`) that expands Indian finance and admin abbreviations —
`fd` → fixed deposit, `emi` → equated monthly instalment, `cibil` → credit score, and so on.
Add your own abbreviations to that object.

Every result shows **why** it matched, so the ranking is never a black box.

## Search behaviour

Typing is live — every keystroke re-filters, no Enter needed.

- **Case never matters.** `kyc`, `KYC`, `KyC` return the same results.
- **Prefixes match.** `zer` finds Zerodha, `grow` finds Groww, `cib` finds CIBIL.
- **Multi-word queries get stricter.** `rbi kyc` ranks the RBI page above a general KYC page;
  a query whose words match nothing returns nothing rather than noise.
- **Typos are not corrected** — there is no fuzzy distance matching, so `zerodhaa` finds nothing.
  Prefix and semantic matching cover most of the gap.

## Bulk import

Press **Import** in the header.

- **Chrome export** — Bookmarks manager → ⋮ → Export bookmarks, then choose that HTML file.
  Folders become tags.
- **Paste** — any list of links, one per line. A line can be `Title - https://...` or just a URL.

Before anything is written you get a preview: how many were found, how many are new, how many
are already saved. Duplicates are dimmed and unchecked; they are matched on the normalised URL,
so `www`, trailing slashes and `utm_*` parameters do not create a second copy. Untick anything
you do not want, then press **Add N bookmarks**.

Tags are assigned automatically by matching each imported title against the titles and tags you
already have — the same nearest-neighbour idea as the AI tagger, without needing the model loaded.
Anything that matches nothing is left untagged rather than guessed at.

## Search: how it actually works
## Search behaviour

Typing is live — every keystroke re-filters, no Enter needed.

- **Case never matters.** `kyc`, `KYC`, `KyC` return the same results.
- **Prefixes match.** `zer` finds Zerodha, `grow` finds Groww, `cib` finds CIBIL.
- **Multi-word queries get stricter.** `rbi kyc` ranks the RBI page above a general KYC page;
  a query whose words match nothing returns nothing rather than noise.
- **Typos are not corrected** — there is no fuzzy distance matching, so `zerodhaa` finds nothing.
  Prefix and semantic matching cover most of the gap.

## Bulk import

Press **Import** in the header.

- **Chrome export** — Bookmarks manager → ⋮ → Export bookmarks, then choose that HTML file.
  Folders become tags.
- **Paste** — any list of links, one per line. A line can be `Title - https://...` or just a URL.

Before anything is written you get a preview: how many were found, how many are new, how many
are already saved. Duplicates are dimmed and unchecked; they are matched on the normalised URL,
so `www`, trailing slashes and `utm_*` parameters do not create a second copy. Untick anything
you do not want, then press **Add N bookmarks**.

Tags are assigned automatically by matching each imported title against the titles and tags you
already have — the same nearest-neighbour idea as the AI tagger, without needing the model loaded.
Anything that matches nothing is left untagged rather than guessed at.

## Search: how it actually works

Two engines run together.

**Keyword + alias (always on, instant).** `search()` in `app.js` scores every bookmark on tags,
title, category, description and domain, after expanding abbreviations through the `ALIAS` table
(`fd` -> fixed deposit, `emi` -> equated monthly instalment, `cibil` -> credit score, and so on).
Every result carries the reason it matched.

**Semantic (local model, optional upgrade).** `ai.js` boots a 23 MB MiniLM model in a Web Worker,
embeds each bookmark once, stores the vectors in IndexedDB, and fuses that ranking with the keyword
ranking using reciprocal rank fusion. It also proposes tags on the add screen by finding the
nearest neighbours among your existing bookmarks.

The two are fused, not switched: keyword catches exact abbreviations the model would miss, and the
model catches paraphrases the keyword list does not cover.

### What ships in the box

```
models/Xenova/all-MiniLM-L6-v2/   the model (23 MB, int8)
assets/js/vendor/transformers.esm.js   transformers.js, patched to load ORT locally
assets/js/vendor/ort.esm.js       onnxruntime-web
assets/js/vendor/ort/ort-wasm-simd.wasm   10 MB, single-threaded SIMD
```

Everything is self-hosted, so the model never comes from a third-party CDN and works offline
after the first load. The model is **not** precached by the service worker — it is cached on
first use, so browsing stays light for anyone who never searches.

### Turning it off

Delete `assets/js/ai.js` and its `<script>` tag. The app falls back to keyword search with no
other changes.

### Cost

First search on a device downloads ~33 MB (model + wasm). After that it is cached and instant.
Peak RAM while the model is loaded is roughly 100–200 MB, so it is skipped on devices reporting
under 4 GB via `navigator.deviceMemory`.

## Adding the on-device AI (optional)

The app currently ships with the keyword + alias engine, which is instant and needs no download.
To add semantic search:

1. Download `Xenova/all-MiniLM-L6-v2` (about 25 MB, quantized) into `/models/`.
2. Load it lazily with transformers.js inside a Web Worker.
3. Embed `title + description + tags` for each bookmark, store the vectors in IndexedDB.
4. Fuse the vector ranking with the keyword ranking before rendering.

The `search()` function in `app.js` is the only place that needs to change.

## Licence

MIT.
