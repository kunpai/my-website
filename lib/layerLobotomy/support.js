// Why this page might not run here; null when it can.

// Smallest module using a v128 instruction (same probe as wasm-feature-detect).
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

export function isMobileDevice(nav = navigator) {
  if (nav.userAgentData && typeof nav.userAgentData.mobile === 'boolean' && nav.userAgentData.mobile) return true;
  const ua = nav.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile|Silk|Kindle/i.test(ua)) return true;
  return nav.platform === 'MacIntel' && nav.maxTouchPoints > 1; // iPadOS reports itself as a Mac
}

export function unsupportedReason() {
  if (isMobileDevice()) return 'mobile';
  if (typeof WebAssembly !== 'object' || !WebAssembly.validate(SIMD_PROBE)) return 'simd';
  if (typeof Worker === 'undefined' || typeof DecompressionStream === 'undefined') return 'old';
  return null;
}
