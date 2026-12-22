// Gate values: one per Gemma 3 270M layer. h = h + g * (layer(h) - h).
export const NUM_LAYERS = 18;
export const G_MIN = -1;
export const G_MAX = 2;
export const STEP = 0.05;
export const MAX_NEW_TOKENS = 60;
/** Layers with full (global) attention; the rest use a 512-token sliding window. */
export const GLOBAL_LAYERS = new Set([5, 11, 17]);

export const ones = () => Array(NUM_LAYERS).fill(1);

export function clampGate(v) {
  const x = Number(v);
  if (!Number.isFinite(x)) return 1;
  const r = Math.round(Math.min(G_MAX, Math.max(G_MIN, x)) / STEP) * STEP;
  return Math.round(r * 100) / 100; // drop float noise: 0.35000000000000003 -> 0.35
}

export function describeGate(g) {
  if (g === 1) return 'normal';
  if (g === 0) return 'removed';
  if (g < 0) return 'inverted';
  if (g > 1) return 'overdrive';
  return 'dimmed';
}

export const isIdentity = (gates) => gates.every((g) => g === 1);

/** Perturb 2-4 random layers. Phase 1 showed sparse damage is funnier than all-layer noise. */
export function randomGates(rng = Math.random) {
  const gates = ones();
  const layers = [...Array(NUM_LAYERS).keys()];
  const k = 2 + Math.floor(rng() * 3);
  for (let i = 0; i < k; i++) {
    const [layer] = layers.splice(Math.floor(rng() * layers.length), 1);
    const kind = rng();
    let g;
    if (kind < 0.3) g = 0;
    else if (kind < 0.5) g = 2;
    else if (kind < 0.65) g = -1;
    else g = clampGate(G_MIN + rng() * (G_MAX - G_MIN));
    gates[layer] = g === 1 ? 0 : g;
  }
  return gates;
}
