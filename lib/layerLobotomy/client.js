// Main-thread wrapper around public/layer-lobotomy-wasm/worker.js.
// One generation at a time; callers await generate() before starting another.

const WORKER_URL = '/layer-lobotomy-wasm/worker.js';
export const CACHE_NAME = 'layer-lobotomy-v1';
export const DOWNLOAD_MB = 290;

export class LobotomyClient {
  constructor({ onError } = {}) {
    this.worker = new Worker(WORKER_URL, { type: 'module' });
    this.nextId = 1;
    this.pending = new Map(); // id -> {resolve, reject, onToken}
    this.loadWaiter = null;
    this.onError = onError;
    this.worker.onmessage = ({ data }) => this.handle(data);
    this.worker.onerror = (e) => this.fail(new Error(e.message || 'The model worker crashed.'));
  }

  handle(m) {
    if (m.type === 'progress') this.loadWaiter?.onProgress?.(m);
    else if (m.type === 'ready') {
      this.loadWaiter?.resolve({ cached: m.cached });
      this.loadWaiter = null;
    } else if (m.type === 'token') this.pending.get(m.id)?.onToken(m.text);
    else if (m.type === 'done') {
      const p = this.pending.get(m.id);
      this.pending.delete(m.id);
      p?.resolve({ text: m.text, stopped: m.stopped });
    } else if (m.type === 'error') {
      const err = new Error(m.message);
      const p = m.id != null && this.pending.get(m.id);
      if (p) {
        this.pending.delete(m.id);
        p.reject(err);
      } else this.fail(err);
    }
  }

  fail(err) {
    this.loadWaiter?.reject(err);
    this.loadWaiter = null;
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
    this.onError?.(err);
  }

  load(onProgress) {
    return new Promise((resolve, reject) => {
      this.loadWaiter = { resolve, reject, onProgress };
      this.worker.postMessage({ type: 'load' });
    });
  }

  generate({ prompt, gates, maxNew, onToken }) {
    const id = this.nextId++;
    this.current = id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onToken });
      this.worker.postMessage({ type: 'generate', id, prompt, gates, maxNew });
    });
  }

  stop() {
    if (this.current != null) this.worker.postMessage({ type: 'stop', id: this.current });
  }

  terminate() {
    this.worker.terminate();
    this.fail(new Error('stopped'));
  }
}

/** True if this browser already has both model files cached. */
export async function isModelCached() {
  try {
    const cache = await caches.open(CACHE_NAME);
    return (await cache.keys()).length >= 2;
  } catch {
    return false;
  }
}
