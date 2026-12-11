// Turf War: effects rendering (particles, explosions, shockwaves, muzzle flashes, projectiles, text).
import { drawGrenade, drawMine, drawRocket } from './weapons.js';

const INK = '#0f172a';
const DIRT = ['#7a5230', '#5f3f24', '#8d6239'];

function drawParticle(ctx, p) {
    const k = p.t / p.life;
    if (p.k === 'smoke' || p.k === 'dust') {
        const tone = p.k === 'smoke' ? '75,75,80' : '196,164,120';
        ctx.fillStyle = `rgba(${tone},${(p.k === 'smoke' ? 0.5 : 0.42) * k})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
    } else if (p.k === 'fire') {
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
        g.addColorStop(0, `rgba(255,247,200,${k})`);
        g.addColorStop(0.45, `rgba(251,146,60,${0.85 * k})`);
        g.addColorStop(1, 'rgba(220,38,38,0)');
        ctx.fillStyle = g;
        ctx.fillRect(p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
    } else if (p.k === 'spark') {
        ctx.strokeStyle = `rgba(254,240,138,${k})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
        ctx.stroke();
    } else if (p.k === 'drop') {
        ctx.fillStyle = `rgba(186,230,253,${Math.min(1, k * 2)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
    } else {
        // debris, shell casings, and hit chips are small tumbling rectangles.
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = Math.min(1, k * 3);
        ctx.fillStyle = p.color || (p.k === 'shell' ? '#d4a017' : DIRT[Math.floor(p.life * 97) % 3]);
        const w = p.k === 'shell' ? 3.4 : p.size;
        const h = p.k === 'shell' ? 1.6 : p.size * 0.8;
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.restore();
    }
}

function drawBlast(ctx, b) {
    const k = 1 - b.t / b.life;
    const r = b.r * (0.35 + 0.75 * Math.sqrt(k));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, r);
    g.addColorStop(0, `rgba(255,255,235,${1 - k})`);
    g.addColorStop(0.3, `rgba(253,224,71,${0.95 * (1 - k)})`);
    g.addColorStop(0.65, `rgba(249,115,22,${0.8 * (1 - k)})`);
    g.addColorStop(1, 'rgba(127,29,29,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

function drawRing(ctx, r) {
    const k = 1 - r.t / r.life;
    ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - k)})`;
    ctx.lineWidth = 3 * (1 - k) + 0.5;
    ctx.beginPath();
    ctx.ellipse(r.x, r.y, r.r * k, r.r * k * (r.flat ? 0.25 : 1), 0, 0, Math.PI * 2);
    ctx.stroke();
}

function drawMuzzle(ctx, m) {
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.rotate(m.ang);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(253,224,71,0.95)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(7, -6);
    ctx.lineTo(9, -1.5);
    ctx.lineTo(22, 0);
    ctx.lineTo(9, 1.5);
    ctx.lineTo(7, 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fffbeb';
    ctx.beginPath();
    ctx.ellipse(6, 0, 6, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

// A bullet is a bright streak trailing back along its path.
function drawBullet(ctx, g) {
    const speed = Math.hypot(g.vx, g.vy);
    const tail = Math.min(46, g.dist);
    const tx = g.x - (g.vx / speed) * tail;
    const ty = g.y - (g.vy / speed) * tail;
    const grad = ctx.createLinearGradient(tx, ty, g.x, g.y);
    grad.addColorStop(0, 'rgba(253,224,71,0)');
    grad.addColorStop(1, 'rgba(255,251,235,1)');
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(253,224,71,0.35)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(g.x, g.y);
    ctx.stroke();
    ctx.strokeStyle = grad;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
}

export function drawProjectiles(ctx, S) {
    for (const m of S.mines) drawMine(ctx, m.x, m.y, m.armed, m.fuse == null ? S.time : S.time * 4);
    for (const g of S.grenades) {
        if (g.kind === 'bullet') {
            drawBullet(ctx, g);
            continue;
        }
        if (g.kind === 'rocket') {
            drawRocket(ctx, g.x, g.y, Math.atan2(g.vy, g.vx), S.time);
            continue;
        }
        drawGrenade(ctx, g.x, g.y - 5, g.spin);
        const hot = g.fuse < 1;
        ctx.font = 'bold 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = 'rgba(248,250,252,0.9)';
        ctx.strokeText(Math.ceil(g.fuse), g.x, g.y - 18);
        ctx.fillStyle = hot ? '#dc2626' : INK;
        ctx.fillText(Math.ceil(g.fuse), g.x, g.y - 18);
    }
}

export function drawEffects(ctx, S) {
    for (const p of S.parts) drawParticle(ctx, p);
    for (const m of S.muzzles) drawMuzzle(ctx, m);
    for (const b of S.blasts) drawBlast(ctx, b);
    for (const r of S.rings) drawRing(ctx, r);
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const t of S.texts) {
        ctx.globalAlpha = Math.min(1, t.t * 2);
        ctx.lineWidth = 3;
        ctx.strokeStyle = INK;
        ctx.strokeText(t.text, t.x, t.y);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
}
