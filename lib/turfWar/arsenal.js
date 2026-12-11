// Turf War: the specialist weapons. Shotgun, air strike, and teleport.
import { W, solid } from './terrain.js';
import { burst, sfx } from './particles.js';
import { gunOrigin, BULLET_SPEED, SHOTGUN_RANGE, ANGLE_MIN, ANGLE_MAX } from './physics.js';

export const STRIKE_BLAST = { r: 52, max: 30, crater: 20 };
// The strike lands STRIKE_NEAR to STRIKE_NEAR + STRIKE_SPAN pixels ahead, set by the aim angle.
export const STRIKE_NEAR = 60;
export const STRIKE_SPAN = 540;
export const STRIKE_OFFSETS = [-45, -15, 15, 45];
export const PELLET_SPREAD = 0.11;
const PELLETS = 5;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Five pellets in a narrow fan: strong up close, useless past SHOTGUN_RANGE.
export function fireShotgun(S, f, angle) {
    const [ox, oy] = gunOrigin(f, f.facing);
    f.recoilT = 0.35;
    for (let i = 0; i < PELLETS; i++) {
        const a = angle + ((i / (PELLETS - 1)) * 2 - 1) * PELLET_SPREAD + (Math.random() - 0.5) * 0.03;
        const dx = Math.cos(a) * f.facing;
        const dy = -Math.sin(a);
        S.grenades.push({ kind: 'bullet', owner: f, pellet: true, range: SHOTGUN_RANGE, x: ox + dx * 14, y: oy + dy * 14,
            vx: dx * BULLET_SPEED, vy: dy * BULLET_SPEED, dist: 0 });
    }
    const dx = Math.cos(angle) * f.facing;
    const dy = -Math.sin(angle);
    S.muzzles.push({ x: ox + dx * 14, y: oy + dy * 14, ang: Math.atan2(dy, dx), t: 0.1 });
    burst(S, 'shell', ox, oy, 1, { ang: -Math.PI / 2 - f.facing * 0.7, spread: 0.4, speed: [110, 160], life: [0.7, 0.9] });
    burst(S, 'smoke', ox + dx * 16, oy + dy * 16, 6, { ang: Math.atan2(dy, dx), spread: 1, speed: [20, 70], life: [0.3, 0.7], size: [3, 5] });
    sfx(S, 'shotgun');
}

export function strikeX(f, angle) {
    const k = (angle - ANGLE_MIN) / (ANGLE_MAX - ANGLE_MIN);
    return clamp(f.x + f.facing * (STRIKE_NEAR + k * STRIKE_SPAN), 10, W - 10);
}

// Four missiles fall from the sky in a row around the target. Wind pushes them like any rocket.
export function callStrike(S, f, angle) {
    const x = strikeX(f, angle);
    STRIKE_OFFSETS.forEach((off, i) => {
        S.grenades.push({ kind: 'rocket', owner: null, age: 1, blast: STRIKE_BLAST, x: x + off, y: -30 - i * 70, vx: 0, vy: 260 });
    });
    S.texts.push({ x, y: 70, text: 'AIR STRIKE', t: 1.6, color: '#fb923c' });
    sfx(S, 'strike');
}

const roomFor = (T, x, y) => ![2, 14, 26, 38, 50].some((h) => solid(T, x, y - h)) && !solid(T, x - 5, y - 20) && !solid(T, x + 5, y - 20);

// Where a teleport at this aim and charge would put the fighter's feet. ok is false when nothing nearby is clear.
export function teleportTarget(S, f, angle, power) {
    const dist = 40 + 460 * power;
    const x = Math.round(clamp(f.x + Math.cos(angle) * f.facing * dist, 8, W - 9));
    const y = clamp(f.y - Math.sin(angle) * dist, 60, S.water - 6);
    for (let up = 0; up <= 70; up += 2) {
        if (roomFor(S.T, x, y - up)) return { x, y: y - up, ok: true };
    }
    return { x, y, ok: false };
}

function flare(S, x, y) {
    burst(S, 'spark', x, y - 26, 16, { speed: [60, 220], life: [0.2, 0.5] });
    S.rings.push({ x, y: y - 26, t: 0.3, life: 0.3, r: 34 });
}

// Move the fighter to the target and let them drop from there. Returns false when the spot is blocked.
export function teleport(S, f, angle, power) {
    const to = teleportTarget(S, f, angle, power);
    if (!to.ok) return false;
    flare(S, f.x, f.y);
    Object.assign(f, { x: to.x, y: to.y, vx: 0, vy: 0, grounded: false, knocked: false, spin: 0 });
    flare(S, f.x, f.y);
    sfx(S, 'teleport');
    return true;
}
