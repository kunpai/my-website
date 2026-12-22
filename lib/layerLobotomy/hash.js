// Share state in the URL hash: #g=1,1,0,...&p=<prompt>
import { NUM_LAYERS, clampGate } from './gates.js';

export function encodeHash({ gates, prompt }) {
  // Commas stay literal (valid in a fragment) so shared links stay readable.
  const g = 'g=' + gates.map((x) => String(x)).join(',');
  return '#' + (prompt ? `${g}&p=${encodeURIComponent(prompt)}` : g);
}

export function decodeHash(hash) {
  const q = new URLSearchParams((hash || '').replace(/^#/, ''));
  let gates = null;
  const raw = q.get('g');
  if (raw) {
    const parts = raw.split(',');
    if (parts.length === NUM_LAYERS && parts.every((s) => s.trim() !== '' && Number.isFinite(Number(s)))) {
      gates = parts.map(clampGate);
    }
  }
  const prompt = q.get('p');
  return { gates, prompt: prompt === null || prompt === '' ? null : prompt };
}
