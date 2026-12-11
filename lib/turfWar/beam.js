// Turf War: the steel beam. A placeable slab of solid ground that works as a bridge, ramp, or wall.
import { W, H, solid } from './terrain.js';
import { burst, sfx } from './particles.js';

export const BEAM_LEN = 96;
export const STEEL = 3;
const HALF = 4;
const STEP = 0.5;

// The beam starts under the fighter's feet and runs out along the aim angle.
export function beamShape(f, angle) {
    return { x: f.x + f.facing * 4, y: f.y + HALF, dx: Math.cos(angle) * f.facing, dy: -Math.sin(angle), len: BEAM_LEN, half: HALF };
}

// Visit every sample point inside the beam's rectangle.
function eachCell(b, visit) {
    for (let s = 0; s <= b.len; s += STEP) {
        for (let t = -b.half; t <= b.half; t += STEP) visit(b.x + b.dx * s - b.dy * t, b.y + b.dy * s + b.dx * t);
    }
}

const inBody = (o, x, y, halfW) => Math.abs(x - o.x) <= halfW && y < o.y && y >= o.y - 54;

// A beam cannot stick out of the map, pass through a fighter, or sit almost wholly inside the ground.
export function beamBlocked(S, f, angle) {
    const b = beamShape(f, angle);
    const ex = b.x + b.dx * b.len;
    const ey = b.y + b.dy * b.len;
    if (ex < 2 || ex > W - 3 || ey < 2 || ey > H - 2) return true;
    const others = S.fighters.filter((o) => o.alive && o !== f);
    let free = 0;
    let total = 0;
    let hit = false;
    eachCell(b, (x, y) => {
        total++;
        if (others.some((o) => inBody(o, x, y, 8))) hit = true;
        if (!solid(S.T, x, y) && !inBody(f, x, y, 6)) free++;
    });
    return hit || free < total * 0.25;
}

// Weld the beam into the terrain mask. Returns false, changing nothing, when the spot is blocked.
export function placeBeam(S, f, angle) {
    if (beamBlocked(S, f, angle)) return false;
    const b = beamShape(f, angle);
    const { mask } = S.T;
    eachCell(b, (x, y) => {
        const xi = Math.floor(x);
        const yi = Math.floor(y);
        if (xi < 0 || xi >= W || yi < 0 || yi >= H || inBody(f, x, y, 6)) return;
        if (!mask[yi * W + xi]) mask[yi * W + xi] = STEEL;
    });
    S.T.dirty = true;
    sfx(S, 'clang');
    S.shake = Math.max(S.shake, 0.12);
    for (const s of [0, 0.5, 1]) {
        burst(S, 'spark', b.x + b.dx * b.len * s, b.y + b.dy * b.len * s, 6, { speed: [60, 200], life: [0.15, 0.4] });
    }
    S.texts.push({ x: b.x + b.dx * b.len * 0.5, y: b.y + b.dy * b.len * 0.5 - 16, text: 'CLANG', t: 0.8, color: '#cbd5e1' });
    return true;
}
