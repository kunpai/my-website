// Turf War: world rendering. Composes the backdrop, terrain, fighters, water, and effects.
import { W, H, findGround } from './terrain.js';
import { isCharged, gunOrigin, castRay, grenadeStart, stepGrenade, rocketStart, stepRocket, HEADSHOT_RANGE, SHOTGUN_RANGE } from './physics.js';
import { strikeX, teleportTarget, STRIKE_OFFSETS, PELLET_SPREAD } from './arsenal.js';
import { drawCrates } from './crates.js';
import { drawFigure, drawNameplate } from './figure.js';
import { drawEffects, drawProjectiles } from './fx.js';
import { beamShape, beamBlocked } from './beam.js';


const ridge = (x, seed) => Math.sin(x / 170 + seed) + 0.5 * Math.sin(x / 61 + seed * 2.3) + 0.25 * Math.sin(x / 23 + seed * 5.1);

// The static part of the sky (gradient, sun, mountain layers), painted once into its own canvas.
export function makeBackdrop() {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#2f7fd1');
    sky.addColorStop(0.45, '#8cc8f2');
    sky.addColorStop(0.8, '#e3f0f5');
    sky.addColorStop(1, '#f8e7c0');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    const glow = ctx.createRadialGradient(780, 96, 10, 780, 96, 230);
    glow.addColorStop(0, 'rgba(255,250,225,0.95)');
    glow.addColorStop(0.12, 'rgba(255,244,200,0.7)');
    glow.addColorStop(1, 'rgba(255,244,200,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fffdf2';
    ctx.beginPath();
    ctx.arc(780, 96, 30, 0, Math.PI * 2);
    ctx.fill();

    // Far to near: paler and bluer with distance.
    const layers = [
        { base: 330, amp: 46, seed: 1.3, top: '#a9c4dc', bottom: '#c9dbe8' },
        { base: 385, amp: 38, seed: 4.1, top: '#7fa3b8', bottom: '#b5cdd6' },
        { base: 440, amp: 30, seed: 7.7, top: '#5d8a78', bottom: '#9dbba6' },
    ];
    for (const l of layers) {
        const g = ctx.createLinearGradient(0, l.base - l.amp * 1.8, 0, H);
        g.addColorStop(0, l.top);
        g.addColorStop(1, l.bottom);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, H);
        for (let x = 0; x <= W; x += 6) ctx.lineTo(x, l.base + l.amp * ridge(x, l.seed));
        ctx.lineTo(W, H);
        ctx.fill();
    }
    return canvas;
}

function drawClouds(ctx, time) {
    for (let i = 0; i < 5; i++) {
        const x = ((i * 233 + time * (5 + i * 1.7)) % (W + 300)) - 150;
        const y = 48 + ((i * 53) % 120);
        const s = 0.8 + (i % 3) * 0.25;
        for (const [ox, oy, r] of [[-34, 4, 22], [-10, -6, 28], [18, -2, 25], [42, 6, 18], [4, 8, 30]]) {
            const g = ctx.createRadialGradient(x + ox * s, y + oy * s, 0, x + ox * s, y + oy * s, r * s);
            g.addColorStop(0, 'rgba(255,255,255,0.85)');
            g.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = g;
            ctx.fillRect(x + (ox - r) * s, y + (oy - r) * s, r * 2 * s, r * 2 * s);
        }
    }
}

function drawWater(ctx, time, level) {
    const top = level - 4;
    const wave = (x) => top + 3 * Math.sin(x / 38 + time * 1.6) + 2 * Math.sin(x / 17 - time * 2.3);
    const g = ctx.createLinearGradient(0, top, 0, H);
    g.addColorStop(0, 'rgba(34,140,170,0.72)');
    g.addColorStop(1, 'rgba(8,47,73,0.96)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 10) ctx.lineTo(x, wave(x));
    ctx.lineTo(W, H);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 10) ctx.lineTo(x, wave(x));
    ctx.stroke();
}

// A fallen fighter tips over where they stood and fades out.
function drawCorpse(ctx, S, c, faceImg) {
    const k = 1 - c.t / c.life;
    const fall = Math.min(1, k * 2.4);
    const { f } = c;
    ctx.save();
    ctx.globalAlpha = Math.min(1, c.t / 0.5);
    ctx.translate(f.x, f.y);
    ctx.rotate(-f.facing * (Math.PI / 2) * fall * (2 - fall));
    ctx.translate(-f.x, -f.y);
    drawFigure(ctx, S, f, faceImg, false);
    ctx.restore();
}

// Rifle sight line. It stops at whatever the shot would hit first: solid pink inside the headshot
// range, faint beyond it, with a target ring on a fighter (red when that fighter is a teammate).
function drawRifleRange(ctx, S, f, dx, dy) {
    const [ox, oy] = gunOrigin(f, f.facing);
    const r = castRay(S.T, S.fighters, f, ox, oy, dx, dy);
    const at = (dist) => [ox + dx * dist, oy + dy * dist];
    const near = Math.min(HEADSHOT_RANGE, r.dist);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.6;
    for (const [from, to, style, dash] of [[30, near, 'rgba(244,114,182,0.9)', [6, 5]], [near, r.dist, 'rgba(255,255,255,0.45)', [2, 7]]]) {
        if (to <= from) continue;
        ctx.setLineDash(dash);
        ctx.strokeStyle = style;
        ctx.beginPath();
        ctx.moveTo(...at(from));
        ctx.lineTo(...at(to));
        ctx.stroke();
    }
    ctx.setLineDash([]);
    if (r.dist > HEADSHOT_RANGE) {
        const [hx, hy] = at(HEADSHOT_RANGE);
        ctx.strokeStyle = 'rgba(244,114,182,0.95)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(hx - dy * 7, hy + dx * 7);
        ctx.lineTo(hx + dy * 7, hy - dx * 7);
        ctx.stroke();
    }
    if (r.hit) {
        const friendly = r.hit.team === f.team;
        ctx.strokeStyle = friendly ? '#ef4444' : '#fde047';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(r.x, r.y, 8, 0, Math.PI * 2);
        ctx.stroke();
        if (friendly) {
            ctx.font = 'bold 11px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillStyle = '#ef4444';
            ctx.fillText('TEAMMATE', r.x, r.y + 22);
        }
    } else {
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.beginPath();
        ctx.arc(r.x, r.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.restore();
}

// While a grenade or rocket is charging, show the first stretch of its flight at the current power.
function drawArcPreview(ctx, S, f) {
    const rocket = S.weapon === 3;
    const g = (rocket ? rocketStart : grenadeStart)(f, f.facing, S.angle, S.power);
    const steps = rocket ? 30 : 48;
    for (let i = 1; i <= steps; i++) {
        const r = rocket ? stepRocket(S.T, S.fighters, g, 1 / 60, S.wind) : stepGrenade(S.T, g, 1 / 60, S.wind);
        if (r !== 'live') break;
        if (i % 4) continue;
        ctx.fillStyle = `rgba(255,255,255,${0.95 * (1 - i / (steps + 8))})`;
        ctx.strokeStyle = 'rgba(15,23,42,0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(g.x, g.y, 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
    }
}

// Outline of where the steel beam would go: green when it fits, red when it is blocked.
function drawBeamGhost(ctx, S, f) {
    const b = beamShape(f, S.angle);
    const blocked = beamBlocked(S, f, S.angle);
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(Math.atan2(b.dy, b.dx));
    ctx.fillStyle = blocked ? 'rgba(239,68,68,0.4)' : 'rgba(226,232,240,0.6)';
    ctx.strokeStyle = blocked ? '#ef4444' : '#4ade80';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.fillRect(0, -b.half, b.len, b.half * 2);
    ctx.strokeRect(0, -b.half, b.len, b.half * 2);
    ctx.restore();
}

// The shotgun's fan of fire, out to its short range.
function drawShotgunCone(ctx, S, f) {
    const [ox, oy] = gunOrigin(f, f.facing);
    const edge = (a) => [ox + Math.cos(a) * f.facing * SHOTGUN_RANGE, oy - Math.sin(a) * SHOTGUN_RANGE];
    ctx.save();
    ctx.fillStyle = 'rgba(253,224,71,0.16)';
    ctx.strokeStyle = 'rgba(253,224,71,0.8)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(...edge(S.angle + PELLET_SPREAD));
    ctx.lineTo(...edge(S.angle - PELLET_SPREAD));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
}

// Air strike marker: a line down from the sky and a bracket as wide as the row of missiles.
function drawStrikeMarker(ctx, S, f) {
    const x = strikeX(f, S.angle);
    const ground = findGround(S.T, x, 0);
    const y = ground === -1 ? S.water : ground;
    const half = STRIKE_OFFSETS[STRIKE_OFFSETS.length - 1];
    ctx.save();
    ctx.strokeStyle = 'rgba(239,68,68,0.9)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - half, y - 12);
    ctx.lineTo(x - half, y - 4);
    ctx.lineTo(x + half, y - 4);
    ctx.lineTo(x + half, y - 12);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y - 4, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
}

// Outline of where a teleport would land at the current charge: cyan when clear, red when blocked.
function drawTeleportGhost(ctx, S, f) {
    const to = teleportTarget(S, f, S.angle, S.power);
    ctx.save();
    ctx.strokeStyle = to.ok ? '#22d3ee' : '#ef4444';
    ctx.fillStyle = to.ok ? 'rgba(34,211,238,0.2)' : 'rgba(239,68,68,0.2)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(to.x, to.y - 42, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(to.x, to.y - 32);
    ctx.lineTo(to.x, to.y - 14);
    ctx.lineTo(to.x - 6, to.y);
    ctx.moveTo(to.x, to.y - 14);
    ctx.lineTo(to.x + 6, to.y);
    ctx.stroke();
    ctx.restore();
}

// Aim dots, and the power bar while a grenade or rocket is charging.
function drawAim(ctx, S) {
    const f = S.active;
    if (S.phase !== 'turn' || !f || S.weapon === 2 || S.weapon === 4) return;
    if (S.weapon === 5) {
        if (f.grounded && !S.cpu[f.team]) drawBeamGhost(ctx, S, f);
        return;
    }
    if (S.weapon === 6) {
        drawShotgunCone(ctx, S, f);
        return;
    }
    if (S.weapon === 7) {
        drawStrikeMarker(ctx, S, f);
        return;
    }
    const dx = Math.cos(S.angle) * f.facing;
    const dy = -Math.sin(S.angle);
    if (S.weapon === 1) {
        drawRifleRange(ctx, S, f, dx, dy);
        return;
    }
    if (S.charging && S.weapon === 8) drawTeleportGhost(ctx, S, f);
    else if (S.charging && isCharged(S.weapon)) drawArcPreview(ctx, S, f);
    for (let i = 3; i <= 8 && !S.charging; i++) {
        ctx.fillStyle = `rgba(255,255,255,${0.95 - i * 0.09})`;
        ctx.strokeStyle = 'rgba(15,23,42,0.6)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(f.x + dx * i * 10, f.y - 30 + dy * i * 10, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
    }
    if (!S.charging || !isCharged(S.weapon)) return;
    ctx.fillStyle = 'rgba(15,23,42,0.85)';
    ctx.fillRect(f.x - 27, f.y + 8, 54, 9);
    const g = ctx.createLinearGradient(f.x - 25, 0, f.x + 25, 0);
    g.addColorStop(0, '#facc15');
    g.addColorStop(1, '#ef4444');
    ctx.fillStyle = g;
    ctx.fillRect(f.x - 25, f.y + 10, 50 * S.power, 5);
}

export function drawWorld(ctx, S, faceImg, terrainCanvas, backdrop) {
    const posing = (f) => S.active === f && (S.phase === 'turn' || f.recoilT > 0 || f.throwT > 0 || f.kickT > 0);
    ctx.save();
    if (S.shake > 0) ctx.translate((Math.random() - 0.5) * 18 * S.shake, (Math.random() - 0.5) * 18 * S.shake);
    ctx.drawImage(backdrop, 0, 0);
    drawClouds(ctx, S.time);
    ctx.drawImage(terrainCanvas, 0, 0);
    for (const c of S.corpses) drawCorpse(ctx, S, c, faceImg);
    drawCrates(ctx, S);
    drawProjectiles(ctx, S);
    for (const f of S.fighters) if (f.alive && f !== S.active) drawFigure(ctx, S, f, faceImg, false);
    if (S.active && S.active.alive) drawFigure(ctx, S, S.active, faceImg, posing(S.active));
    drawWater(ctx, S.time, S.water);
    for (const f of S.fighters) if (f.alive) drawNameplate(ctx, S, f, S.active === f && S.phase === 'turn');
    drawAim(ctx, S);
    drawEffects(ctx, S);
    ctx.restore();
    if (S.flash > 0) {
        ctx.fillStyle = `rgba(255,250,235,${Math.min(0.5, S.flash * 3)})`;
        ctx.fillRect(0, 0, W, H);
    }
}
