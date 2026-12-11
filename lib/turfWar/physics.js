// Turf War: fighter movement, grenades, bullets, kicks, and damage.
import { W, H, solid, carve, findGround } from './terrain.js';
import { burst, sfx } from './particles.js';

export const GRAV = 900;
export const WALK_SPEED = 70;
export const MOVE_BUDGET = 150;
export const JUMP_COST = 25;
export const BLAST_R = 75;
export const WEAPONS = ['Grenade', 'Gun', 'Boot', 'Rocket', 'Mine', 'Beam', 'Shotgun', 'Strike', 'Teleport'];
// Limited-use weapons, by weapon index: shots per team per match.
export const START_AMMO = { 3: 3, 4: 2, 5: 2, 7: 1, 8: 2 };
export const ROCKET_BLAST = { r: 60, max: 34, crater: 24 };
export const MINE_BLAST = { r: 65, max: 45, crater: 26 };
// Weapons fired by holding and releasing: grenade, rocket, teleport.
export const isCharged = (weapon) => weapon === 0 || weapon === 3 || weapon === 8;
export const ANGLE_MIN = -0.5;
export const ANGLE_MAX = 1.45;
// Strongest wind, as sideways acceleration on grenades and rockets. S.wind runs from -WIND_MAX to WIND_MAX.
export const WIND_MAX = 70;

const JUMP_VY = -330;
const AIR_VX = 110;
const CRATER_R = 30;
const FUSE = 3;
const STEP_UP = 5;
const BODY_H = 52;
export const GUN_BODY = 20;
export const GUN_HEAD = 50;
export const BULLET_SPEED = 1500;
export const BULLET_RANGE = 620;
// A head hit past this distance only does body damage.
export const HEADSHOT_RANGE = 260;
export const SHOTGUN_RANGE = 170;
export const PELLET_DMG = 8;
const BULLET_GRAV = 0.2;
// Blast knockback speed: KNOCK_BASE at the edge of the blast, plus KNOCK_GAIN more at its centre.
const KNOCK_BASE = 120;
const KNOCK_GAIN = 320;

export function makeFighter(team, name, x, y) {
    return { team, name, x, y, vx: 0, vy: 0, hp: 100, facing: team === 0 ? 1 : -1,
        grounded: true, alive: true, walkT: 0, walkAcc: 0, hurtT: 0, kickT: 0,
        recoilT: 0, throwT: 0, spin: 0, knocked: false, hpShown: 100, moving: false, stride: 0 };
}

// Walk along the surface one pixel at a time, climbing small steps. Returns pixels moved.
export function walk(T, f, dir, dist) {
    f.walkAcc += dist;
    let moved = 0;
    while (f.walkAcc >= 1) {
        f.walkAcc -= 1;
        const nx = f.x + dir;
        if (nx < 3 || nx > W - 4) { f.walkAcc = 0; break; }
        let ny = f.y;
        let up = 0;
        while (solid(T, nx, ny - 1) && up <= STEP_UP) { ny--; up++; }
        if (solid(T, nx, ny - 1)) { f.walkAcc = 0; break; }
        let down = 0;
        while (!solid(T, nx, ny) && down <= STEP_UP) { ny++; down++; }
        f.x = nx;
        moved++;
        if (!solid(T, nx, ny)) {
            f.grounded = false;
            f.vx = dir * 40;
            f.vy = 0;
            f.walkAcc = 0;
            break;
        }
        f.y = ny;
    }
    f.walkT += moved;
    return moved;
}

export function jump(f, dir) {
    f.grounded = false;
    f.vy = JUMP_VY;
    f.vx = dir * AIR_VX;
}

// Advance an airborne fighter; grounded fighters only check that the floor is still there.
export function stepBody(T, f, dt) {
    if (f.grounded) {
        if (solid(T, f.x, f.y)) return;
        f.grounded = false;
    }
    f.vy += GRAV * dt;
    const dx = f.vx * dt;
    const dy = f.vy * dt;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 2));
    for (let i = 0; i < n; i++) {
        const nx = f.x + dx / n;
        // A wall stops a knocked-back fighter dead; a jumper keeps pushing so it can clear a step once high enough.
        if (!solid(T, nx, f.y - 8)) f.x = nx;
        else if (f.knocked) f.vx = 0;
        const ny = f.y + dy / n;
        if (f.vy > 0 && solid(T, f.x, ny)) {
            let yy = Math.floor(ny);
            while (solid(T, f.x, yy - 1)) yy--;
            f.x = Math.round(f.x);
            f.y = yy;
            f.vx = 0;
            f.vy = 0;
            f.grounded = true;
            return;
        }
        if (f.vy < 0 && solid(T, f.x, ny - BODY_H)) { f.vy = 0; return; }
        f.y = ny;
    }
}

export function grenadeStart(f, facing, angle, power) {
    const speed = 180 + 520 * power;
    return { kind: 'grenade', x: f.x + facing * 8, y: f.y - 34, vx: Math.cos(angle) * speed * facing,
        vy: -Math.sin(angle) * speed, fuse: FUSE, spin: 0 };
}

// Returns 'live', 'boom' when the fuse runs out, or 'gone' when it leaves the map.
export function stepGrenade(T, g, dt, wind = 0) {
    g.vx += wind * dt;
    g.vy += GRAV * dt;
    const dx = g.vx * dt;
    const dy = g.vy * dt;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 2));
    for (let i = 0; i < n; i++) {
        const nx = g.x + dx / n;
        if (solid(T, nx, g.y)) { g.vx *= -0.5; break; }
        g.x = nx;
        const ny = g.y + dy / n;
        if (solid(T, g.x, ny)) {
            g.vy *= -0.45;
            g.vx *= 0.75;
            if (Math.abs(g.vy) < 40) g.vy = 0;
            break;
        }
        g.y = ny;
    }
    g.spin += g.vx * dt * 0.05;
    g.fuse -= dt;
    if (g.y > H + 40 || g.x < -60 || g.x > W + 60) return 'gone';
    return g.fuse <= 0 ? 'boom' : 'live';
}

// Where a throw would explode, or null if it leaves the map. Used by the CPU.
export function simulateGrenade(T, start, wind = 0) {
    const g = { ...start };
    for (let i = 0; i < 400; i++) {
        const r = stepGrenade(T, g, 1 / 60, wind);
        if (r === 'gone') return null;
        if (r === 'boom') return g;
    }
    return g;
}

export function rocketStart(f, facing, angle, power) {
    const speed = 320 + 480 * power;
    return { kind: 'rocket', owner: f, age: 0, x: f.x + facing * 12, y: f.y - 32,
        vx: Math.cos(angle) * speed * facing, vy: -Math.sin(angle) * speed };
}

// A rocket flies a flatter arc than a grenade and explodes on the first thing it touches.
export function stepRocket(T, fighters, g, dt, wind = 0) {
    g.vx += wind * dt;
    g.vy += GRAV * 0.45 * dt;
    g.age += dt;
    const dx = g.vx * dt;
    const dy = g.vy * dt;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 2));
    for (let i = 0; i < n; i++) {
        g.x += dx / n;
        g.y += dy / n;
        if (solid(T, g.x, g.y)) return 'boom';
        for (const f of fighters) {
            if (!f.alive || (f === g.owner && g.age < 0.3)) continue;
            if (Math.abs(g.x - f.x) <= 7 && g.y >= f.y - 52 && g.y <= f.y) return 'boom';
        }
    }
    if (g.y > H + 40 || g.y < -600 || g.x < -60 || g.x > W + 60) return 'gone';
    return 'live';
}

// Where a rocket would explode, or null if it leaves the map. Used by the CPU.
export function simulateRocket(T, fighters, start, wind = 0) {
    const g = { ...start };
    for (let i = 0; i < 600; i++) {
        const r = stepRocket(T, fighters, g, 1 / 60, wind);
        if (r === 'gone') return null;
        if (r === 'boom') return g;
    }
    return null;
}

export const blastDamage = (d, r = BLAST_R, max = 50) => (d >= r ? 0 : Math.round(8 + (max - 8) * (1 - d / r)));

export function hurt(S, f, amt, color = '#fff') {
    if (!f.alive || amt <= 0) return;
    f.hp = Math.max(0, f.hp - amt);
    f.hurtT = 0.45;
    S.texts.push({ x: f.x, y: f.y - 62, text: `-${amt}`, t: 1.1, color });
    if (f.hp === 0) kill(S, f, 'KO');
}

export function splash(S, x, n) {
    burst(S, 'drop', x, S.water, n, { ang: -Math.PI / 2, spread: 1.6, speed: [90, 300], life: [0.5, 0.9], size: [1.5, 3] });
    S.rings.push({ x, y: S.water, t: 0.6, life: 0.6, r: 16 + n * 1.4, flat: true });
    sfx(S, 'splash');
}

export function kill(S, f, label) {
    f.alive = false;
    f.hp = 0;
    f.hurtT = 0;
    f.knocked = false;
    if (label === 'fell') {
        splash(S, f.x, 18);
    } else {
        S.corpses.push({ f, t: 1.6, life: 1.6 });
        sfx(S, 'ko');
        burst(S, 'dust', f.x, f.y - 2, 7, { ang: -Math.PI / 2, spread: 3, speed: [10, 50], size: [3, 6] });
    }
    const ty = Math.min(f.y, S.water) - 80;
    S.texts.push({ x: Math.max(40, Math.min(W - 40, f.x)), y: ty, text: `${f.name} ${label}`, t: 1.6, color: '#fde047' });
}

export function explode(S, x, y, blast = { r: BLAST_R, max: 50, crater: CRATER_R }) {
    const { r, max, crater } = blast;
    carve(S.T, x, y, crater);
    S.blasts.push({ x, y, t: 0.5, life: 0.5, r });
    S.rings.push({ x, y, t: 0.35, life: 0.35, r: r * 1.35 });
    S.shake = 0.35;
    S.flash = 0.12;
    sfx(S, 'boom');
    // Crates close to the blast are destroyed.
    S.crates = S.crates.filter((c) => Math.hypot(c.x - x, c.y - 7 - y) > r * 0.6);
    const up = { ang: -Math.PI / 2, spread: 2.6 };
    burst(S, 'fire', x, y, 10, { speed: [20, 110], life: [0.25, 0.55], size: [10, 18] });
    burst(S, 'smoke', x, y, 12, { ...up, speed: [15, 90], life: [0.9, 1.8], size: [7, 13] });
    burst(S, 'debris', x, y, 18, { ...up, speed: [120, 380], life: [0.7, 1.4], size: [2, 5] });
    burst(S, 'spark', x, y, 14, { speed: [150, 420], life: [0.25, 0.6] });
    // A blast sets off any mine it reaches.
    for (const m of S.mines) {
        if (!m.dead && Math.hypot(m.x - x, m.y - y) < r) m.fuse = Math.min(m.fuse ?? 0.25, 0.25);
    }
    for (const f of S.fighters) {
        if (!f.alive) continue;
        const ex = f.x - x;
        const ey = f.y - 22 - y;
        const d = Math.hypot(ex, ey);
        if (d >= r) continue;
        const k = (KNOCK_BASE + KNOCK_GAIN * (1 - d / r)) / (d || 1);
        f.vx = ex * k;
        f.vy = ey * k - 140;
        f.grounded = false;
        f.knocked = true;
        f.y -= 2;
        hurt(S, f, blastDamage(d, r, max), '#fb923c');
    }
}

export function gunOrigin(f, facing) {
    return [f.x + facing * 10, f.y - 30];
}

// What a bullet at (x, y) is touching: { f, head } or null.
function bulletHit(fighters, shooter, x, y) {
    for (const f of fighters) {
        if (!f.alive || f === shooter) continue;
        const hx = x - f.x;
        const hy = y - (f.y - 42);
        if (hx * hx + hy * hy <= 100) return { f, head: true };
        if (Math.abs(hx) <= 5 && y >= f.y - 32 && y <= f.y) return { f, head: false };
    }
    return null;
}

// Straight-line preview of a shot out to the bullet's range. Used by the CPU to pick targets.
export function castRay(T, fighters, shooter, ox, oy, dx, dy) {
    for (let s = 0; s < BULLET_RANGE; s += 2) {
        const x = ox + dx * s;
        const y = oy + dy * s;
        if (x < -20 || x > W + 20 || y < -300 || y > H + 20) return { x, y, hit: null, dist: s };
        if (solid(T, x, y)) return { x, y, hit: null, ground: true, dist: s };
        const h = bulletHit(fighters, shooter, x, y);
        if (h) return { x, y, hit: h.f, head: h.head, dist: s };
    }
    return { x: ox + dx * BULLET_RANGE, y: oy + dy * BULLET_RANGE, hit: null, dist: BULLET_RANGE };
}

// How far a bullet drops below a straight line after travelling dist.
export const bulletDrop = (dist) => 0.5 * GRAV * BULLET_GRAV * (dist / BULLET_SPEED) ** 2;

// Fire the rifle: a fast bullet that drops slightly, dies at BULLET_RANGE, and only earns the
// headshot bonus inside HEADSHOT_RANGE.
export function shoot(S, f, angle) {
    const [ox, oy] = gunOrigin(f, f.facing);
    const dx = Math.cos(angle) * f.facing;
    const dy = -Math.sin(angle);
    f.recoilT = 0.35;
    sfx(S, 'shot');
    S.grenades.push({ kind: 'bullet', owner: f, x: ox + dx * 14, y: oy + dy * 14,
        vx: dx * BULLET_SPEED, vy: dy * BULLET_SPEED, dist: 0 });
    S.muzzles.push({ x: ox + dx * 14, y: oy + dy * 14, ang: Math.atan2(dy, dx), t: 0.08 });
    burst(S, 'shell', ox, oy, 1, { ang: -Math.PI / 2 - f.facing * 0.7, spread: 0.4, speed: [110, 160], life: [0.7, 0.9] });
    burst(S, 'smoke', ox + dx * 16, oy + dy * 16, 3, { ang: Math.atan2(dy, dx), spread: 0.8, speed: [10, 40], life: [0.3, 0.6], size: [2, 4] });
}

// Advance a bullet and resolve what it hits. Returns 'live' or 'gone'.
export function stepBullet(S, g, dt) {
    g.vy += GRAV * BULLET_GRAV * dt;
    const speed = Math.hypot(g.vx, g.vy);
    const ux = g.vx / speed;
    const uy = g.vy / speed;
    const ang = Math.atan2(uy, ux);
    const back = { ang: ang + Math.PI, spread: 1.7 };
    for (let left = speed * dt; left > 0; left -= 2) {
        g.x += ux * 2;
        g.y += uy * 2;
        g.dist += 2;
        if (g.x < -20 || g.x > W + 20 || g.y < -300 || g.y > H + 20) return 'gone';
        if (g.dist >= (g.range || BULLET_RANGE)) {
            burst(S, 'smoke', g.x, g.y, 2, { speed: [5, 20], life: [0.25, 0.45], size: [1.5, 3] });
            return 'gone';
        }
        if (solid(S.T, g.x, g.y)) {
            carve(S.T, g.x, g.y, g.pellet ? 3 : 5);
            burst(S, 'dust', g.x, g.y, 5, { ...back, speed: [15, 60], size: [2, 5] });
            burst(S, 'debris', g.x, g.y, 4, { ...back, speed: [60, 180], life: [0.4, 0.8], size: [1.5, 3] });
            burst(S, 'spark', g.x, g.y, 4, { ...back, speed: [80, 220], life: [0.15, 0.35] });
            return 'gone';
        }
        const h = bulletHit(S.fighters, g.owner, g.x, g.y);
        if (!h) continue;
        const headshot = !g.pellet && h.head && g.dist <= HEADSHOT_RANGE;
        h.f.vx = ux * 130;
        h.f.vy = -90;
        h.f.grounded = false;
        h.f.knocked = true;
        h.f.y -= 2;
        burst(S, 'chip', g.x, g.y, 8, { ang, spread: 1.4, speed: [60, 220], life: [0.3, 0.6], size: [1.5, 3], color: '#f8fafc' });
        burst(S, 'spark', g.x, g.y, 5, { ...back, speed: [60, 180], life: [0.15, 0.3] });
        if (headshot) S.texts.push({ x: h.f.x, y: h.f.y - 84, text: 'HEADSHOT', t: 1.2, color: '#f472b6' });
        hurt(S, h.f, g.pellet ? PELLET_DMG : headshot ? GUN_HEAD : GUN_BODY, '#fde047');
        return 'gone';
    }
    return 'live';
}

export const inKickRange = (f, o, facing) => {
    const reach = (o.x - f.x) * facing;
    return o !== f && o.alive && reach >= 0 && reach <= 30 && Math.abs(o.y - f.y) < 30;
};

export function kick(S, f) {
    f.kickT = 0.3;
    sfx(S, 'kick');
    for (const o of S.fighters) {
        if (!inKickRange(f, o, f.facing)) continue;
        o.vx = f.facing * 300;
        o.vy = -220;
        o.grounded = false;
        o.knocked = true;
        burst(S, 'spark', o.x, o.y - 18, 7, { ang: f.facing > 0 ? 0 : Math.PI, spread: 1.8, speed: [80, 240], life: [0.15, 0.35] });
        S.rings.push({ x: o.x, y: o.y - 18, t: 0.22, life: 0.22, r: 22 });
        o.y -= 2;
        hurt(S, o, 15, '#fde047');
    }
}

// Drop a mine just ahead of the fighter. It arms when the next turn starts.
export function placeMine(S, f) {
    const x = Math.max(4, Math.min(W - 5, f.x + f.facing * 26));
    const ground = findGround(S.T, x, f.y - 30);
    S.mines.push({ x, y: ground === -1 ? f.y : ground, vy: 0, armed: false, fuse: null, dead: false });
}

// Mines fall with the terrain, trip when any fighter steps close, and blow after a short fuse.
export function stepMines(S, dt) {
    for (const m of S.mines) {
        if (m.dead) continue;
        if (!solid(S.T, m.x, m.y)) {
            m.vy += GRAV * dt;
            m.y += Math.min(6, m.vy * dt);
            if (solid(S.T, m.x, m.y)) {
                let y = Math.floor(m.y);
                while (solid(S.T, m.x, y - 1)) y--;
                m.y = y;
                m.vy = 0;
            }
        }
        if (m.y > S.water + 8) {
            m.dead = true;
            continue;
        }
        if (m.armed && m.fuse == null
            && S.fighters.some((f) => f.alive && Math.abs(f.x - m.x) < 16 && Math.abs(f.y - m.y) < 26)) {
            m.fuse = 0.45;
            sfx(S, 'beep');
        }
        if (m.fuse == null) continue;
        m.fuse -= dt;
        if (m.fuse <= 0) {
            m.dead = true;
            explode(S, m.x, m.y - 4, MINE_BLAST);
        }
    }
    S.mines = S.mines.filter((m) => !m.dead);
}
