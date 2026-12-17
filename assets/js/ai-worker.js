/* Reperio AI worker — embeds text off the main thread.
   Model: Xenova/all-MiniLM-L6-v2 (int8) served from /models/.
   Single-threaded SIMD wasm: works on GitHub Pages without COOP/COEP headers. */

let pipe = null, loading = null, lib = null;

async function boot() {
  if (pipe) return pipe;
  if (loading) return loading;
  loading = (async () => {
    lib = await import('./vendor/transformers.esm.js');
    const { pipeline, env } = lib;
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    env.useBrowserCache = true;
    env.localModelPath = new URL('../../models/', self.location.href).href;
    env.backends.onnx.wasm.wasmPaths = new URL('vendor/ort/', self.location.href).href;
    env.backends.onnx.wasm.numThreads = 1;
    pipe = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', {
      quantized: true,
      progress_callback: (x) => {
        if (x.status === 'progress' && x.total) {
          self.postMessage({ type: 'progress', pct: Math.round((x.loaded / x.total) * 100) });
        }
      }
    });
    self.postMessage({ type: 'ready' });
    return pipe;
  })().catch((e) => { self.postMessage({ type: 'fatal', message: String((e && e.message) || e) }); throw e; });
  return loading;
}

self.onmessage = async (e) => {
  const { id, type, texts } = e.data || {};
  try {
    if (type === 'init') { await boot(); self.postMessage({ id, type: 'done' }); return; }
    if (type === 'embed') {
      const p = await boot();
      const out = [];
      for (const t of texts) {
        const r = await p(t, { pooling: 'mean', normalize: true });
        out.push(Array.from(r.data));
      }
      self.postMessage({ id, type: 'vectors', vectors: out });
    }
  } catch (err) {
    self.postMessage({ id, type: 'error', message: String((err && err.message) || err) });
  }
};
