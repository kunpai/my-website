// Turf War: supply crates. They parachute in between turns and give health or ammo to whoever touches them.
import { W, solid, findGround } from './terrain.js';
import { burst, sfx } from './particles.js';
import { START_AMMO, WEAPONS } from './physics.js';

const DROP_CHANCE = 0.3;
const MAX_CRATES = 3;
const CHUTE_SPEED = 90;
const FREE_FALL = 260;
const HEAL = 30;

// Called at the start of a turn: sometimes drops one crate over solid ground, away from every fighter.
export function maybeDropCrate(S) {
    if (S.turnCount < 2 || S.crates.length >= MAX_CRATES || Math.random() > DROP_CHANCE) return;
    for (let tries = 0; tries < 12; tries++) {
        const x = 30 + Math.floor(Math.random() * (W - 60));
        const ground = findGround(S.T, x, 0);
        if (ground === -1 || ground > S.water - 20) continue;
        if (S.fighters.some((f) => f.alive && Math.abs(f.x - x) < 30)) continue;
        const limited = Object.keys(START_AMMO).map(Number);
        S.crates.push({ x, y: -20, chute: true, kind: Math.random() < 0.5 ? 'health' : 'ammo',
            weapon: limited[Math.floor(Math.random() * limited.length)] });
        S.texts.push({ x: Math.max(60, Math.min(W - 60, x)), y: 120, text: 'SUPPLY DROP', t: 1.6, color: '#fde047' });
        sfx(S, 'drop');
        return;
    }
}

function collect(S, c, f) {
    if (c.kind === 'health') {
        f.hp = Math.min(100, f.hp + HEAL);
        S.texts.push({ x: f.x, y: f.y - 70, text: `+${HEAL} HP`, t: 1.3, color: '#4ade80' });
    } else {
        S.ammo[f.team][c.weapon]++;
        S.texts.push({ x: f.x, y: f.y - 70, text: `+1 ${WEAPONS[c.weapon]}`, t: 1.3, color: '#fde047' });
    }
    burst(S, 'spark', c.x, c.y - 8, 12, { speed: [50, 180], life: [0.2, 0.5] });
    sfx(S, 'pickup');
}

export function stepCrates(S, dt) {
    for (const c of S.crates) {
        if (!solid(S.T, c.x, c.y)) {
            c.y += (c.chute ? CHUTE_SPEED : FREE_FALL) * dt;
            if (solid(S.T, c.x, c.y)) {
                while (solid(S.T, c.x, c.y - 1)) c.y--;
                c.y = Math.floor(c.y);
                c.chute = false;
                burst(S, 'dust', c.x, c.y, 5, { ang: -Math.PI / 2, spread: 2.8, speed: [10, 50], size: [2, 4] });
                sfx(S, 'thud');
            }
        }
        if (c.y > S.water + 6) {
            c.dead = true;
            continue;
        }
        const taker = S.fighters.find((f) => f.alive && Math.abs(f.x - c.x) < 14 && f.y > c.y - 40 && f.y < c.y + 16);
        if (taker) {
            collect(S, c, taker);
            c.dead = true;
        }
    }
    S.crates = S.crates.filter((c) => !c.dead);
}

const INK = '#0f172a';

export function drawCrates(ctx, S) {
    for (const c of S.crates) {
        const health = c.kind === 'health';
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = INK;
        if (c.chute) {
            ctx.beginPath();
            ctx.moveTo(-16, -34);
            ctx.lineTo(-7, -14);
            ctx.moveTo(16, -34);
            ctx.lineTo(7, -14);
            ctx.stroke();
            ctx.fillStyle = health ? '#f8fafc' : '#fde047';
            ctx.beginPath();
            ctx.arc(0, -34, 16, Math.PI, 0);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        }
        ctx.fillStyle = health ? '#f8fafc' : '#65a30d';
        ctx.fillRect(-8, -14, 16, 14);
        ctx.strokeRect(-8, -14, 16, 14);
        if (health) {
            ctx.fillStyle = '#dc2626';
            ctx.fillRect(-1.5, -12, 3, 10);
            ctx.fillRect(-5, -8.5, 10, 3);
        } else {
            ctx.fillStyle = '#fde047';
            ctx.fillRect(-4.5, -11, 2.4, 8);
            ctx.fillRect(-1.2, -11, 2.4, 8);
            ctx.fillRect(2.1, -11, 2.4, 8);
        }
        ctx.restore();
    }
}
