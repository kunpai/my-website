// node --test lib/layerLobotomy/__tests__/
import test from 'node:test';
import assert from 'node:assert/strict';
import { NUM_LAYERS, clampGate, describeGate, randomGates, isIdentity, ones } from '../gates.js';
import { encodeHash, decodeHash } from '../hash.js';
import { PRESETS } from '../presets.js';

test('clampGate rounds to 0.05 and clamps to [-1, 2]', () => {
  assert.equal(clampGate(0.33), 0.35);
  assert.equal(clampGate(5), 2);
  assert.equal(clampGate(-3), -1);
  assert.equal(clampGate(NaN), 1);
  assert.equal(clampGate('0.5'), 0.5);
});

test('describeGate names each regime', () => {
  assert.equal(describeGate(0), 'removed');
  assert.equal(describeGate(1), 'normal');
  assert.equal(describeGate(2), 'overdrive');
  assert.equal(describeGate(-1), 'inverted');
  assert.equal(describeGate(0.5), 'dimmed');
});

test('randomGates changes 2 to 4 layers, all in range', () => {
  let seed = 7;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 200; i++) {
    const g = randomGates(rng);
    assert.equal(g.length, NUM_LAYERS);
    const changed = g.filter((x) => x !== 1).length;
    assert.ok(changed >= 2 && changed <= 4, `changed ${changed}`);
    assert.ok(g.every((x) => x >= -1 && x <= 2 && clampGate(x) === x));
  }
});

test('hash round-trips gates and prompt, including unicode and &', () => {
  const gates = ones();
  gates[3] = 0; gates[9] = 2; gates[16] = -1; gates[4] = 0.35;
  const prompt = 'Tom & Jerry: café? #1 100%';
  const h = encodeHash({ gates, prompt });
  assert.ok(h.startsWith('#g=1,1,1,0,0.35,'), h);
  assert.deepEqual(decodeHash(h), { gates, prompt });
});

test('decodeHash rejects bad gate lists and clamps values', () => {
  assert.equal(decodeHash('#g=1,2,3').gates, null);
  assert.equal(decodeHash('#g=' + Array(18).fill('x').join(',')).gates, null);
  assert.equal(decodeHash('').gates, null);
  assert.equal(decodeHash('').prompt, null);
  const g = decodeHash('#g=' + Array(18).fill('9').join(',')).gates;
  assert.ok(g.every((x) => x === 2));
});

test('identity detection', () => {
  assert.ok(isIdentity(ones()));
  const g = ones(); g[0] = 0.95;
  assert.ok(!isIdentity(g));
});

test('presets are well formed', () => {
  assert.equal(PRESETS.length, 4);
  for (const p of PRESETS) {
    assert.equal(p.gates.length, NUM_LAYERS);
    assert.ok(p.prompt && p.label && !isIdentity(p.gates));
  }
});

import { isMobileDevice } from '../support.js';

test('mobile detection: phones, tablets and iPadOS are blocked, desktops pass', () => {
  const nav = (o) => ({ userAgent: '', platform: '', maxTouchPoints: 0, ...o });
  assert.ok(isMobileDevice(nav({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' })));
  assert.ok(isMobileDevice(nav({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9)' })));
  assert.ok(isMobileDevice(nav({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 })));
  assert.ok(isMobileDevice(nav({ userAgentData: { mobile: true } })));
  assert.ok(!isMobileDevice(nav({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel' })));
  assert.ok(!isMobileDevice(nav({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', platform: 'Win32', maxTouchPoints: 10 })));
});

test('SIMD probe module is valid in this runtime', async () => {
  const { unsupportedReason } = await import('../support.js');
  // Node has no Worker global, so only check that the SIMD probe passes.
  assert.notEqual(unsupportedReason(), 'simd');
});
