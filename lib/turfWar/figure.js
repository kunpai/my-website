// Turf War: jointed fighter rendering. Poses come from the fighter's state (walk, aim, throw, recoil, kick, hurt, tumble).
import { TEAMS } from './sim.js';
import { drawRifle, drawLauncher, drawGrenade, drawMine } from './weapons.js';
import { drawHat, hatRise, shade } from './hats.js';

const INK = '#0f172a';
const ARM = 8.6;
const LEG = 9.6;
const HEAD_R = 10.5;

// Two-bone IK: returns [joint, end], clamping the end to what the limb can reach.
function ik(a, b, len, bend) {
    let dx = b[0] - a[0];
    let dy = b[1] - a[1];
    let d = Math.hypot(dx, dy) || 0.001;
    const max = len * 2 - 0.01;
    if (d > max) {
        dx = (dx / d) * max;
        dy = (dy / d) * max;
        d = max;
    }
    const h = Math.sqrt(Math.max(0, len * len - (d * d) / 4));
    const ux = dx / d;
    const uy = dy / d;
    return [[a[0] + dx / 2 - uy * h * bend, a[1] + dy / 2 + ux * h * bend], [a[0] + dx, a[1] + dy]];
}

function limb(ctx, pts, color, width) {
    for (const [w, style] of [[width + 3, INK], [width, color]]) {
        ctx.lineWidth = w;
        ctx.strokeStyle = style;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.stroke();
    }
}

function boot(ctx, foot, facing) {
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(foot[0] + facing * 2.2, foot[1] - 1.6, 5.2, 2.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#334155';
    ctx.fillRect(foot[0] - 2.4, foot[1] - 5.4, 4.8, 3);
}

function hand(ctx, p, color) {
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(p[0], p[1], 3.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(p[0], p[1], 2, 0, Math.PI * 2);
    ctx.fill();
}

function drawHead(ctx, f, c, base, faceImg, flash) {
    const r = HEAD_R;
    ctx.save();
    ctx.beginPath();
    ctx.arc(c[0], c[1], r, 0, Math.PI * 2);
    ctx.clip();
    if (faceImg && faceImg.complete && faceImg.naturalWidth) {
        ctx.save();
        if (f.facing < 0) {
            ctx.translate(c[0] * 2, 0);
            ctx.scale(-1, 1);
        }
        ctx.drawImage(faceImg, c[0] - r, c[1] - r + 2, r * 2, r * 2);
        ctx.restore();
    } else {
        ctx.fillStyle = '#e8b98a';
        ctx.fillRect(c[0] - r, c[1] - r, r * 2, r * 2);
    }
    if (!f.hat) {
        // Team helmet over the top of the head, with a highlight and a brim.
        ctx.fillStyle = shade(base, 0.72);
        ctx.fillRect(c[0] - r, c[1] - r, r * 2, r * 0.62);
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.fillRect(c[0] - r, c[1] - r, r * 2, r * 0.2);
        ctx.fillStyle = shade(base, 0.45);
        ctx.fillRect(c[0] - r, c[1] - r * 0.44, r * 2, 1.6);
    }
    const g = ctx.createRadialGradient(c[0] - 3, c[1] - 4, 2, c[0], c[1], r);
    g.addColorStop(0.5, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.38)');
    ctx.fillStyle = g;
    ctx.fillRect(c[0] - r, c[1] - r, r * 2, r * 2);
    if (flash) {
        ctx.fillStyle = 'rgba(254,202,202,0.6)';
        ctx.fillRect(c[0] - r, c[1] - r, r * 2, r * 2);
    }
    ctx.restore();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = INK;
    ctx.beginPath();
    ctx.arc(c[0], c[1], r, 0, Math.PI * 2);
    ctx.stroke();
    drawHat(ctx, f.hat, c, r, base, f.facing);
}

// Hand targets and the weapon to draw for the fighter whose turn it is.
function weaponPose(ctx, S, f, A) {
    const d = f.facing;
    const ax = Math.cos(S.angle) * d;
    const ay = -Math.sin(S.angle);
    const ang = Math.atan2(ay, ax);
    const rec = Math.max(0, f.recoilT) / 0.35;
    if (S.weapon === 1 || S.weapon === 6) {
        const o = [A[0] + ax * (5 - 5 * rec), A[1] + 1 + ay * (5 - 5 * rec) - 2 * rec];
        return { back: [o[0] + ax, o[1] + ay + 3], front: [o[0] + ax * 11, o[1] + ay * 11 + 2],
            draw: () => drawRifle(ctx, o[0], o[1], ang - d * 0.18 * rec, d) };
    }
    if (S.weapon === 3) {
        const o = [A[0] + ax * (2 - 4 * rec), A[1] - 3 + ay * (2 - 4 * rec)];
        return { back: [o[0] + ax, o[1] + ay + 6], front: [o[0] + ax * 9, o[1] + ay * 9 + 5],
            draw: () => drawLauncher(ctx, o[0], o[1], ang, d, S.phase === 'turn') };
    }
    if (S.weapon === 0) {
        // Wind the arm back while charging, then snap it forward on release.
        const p = f.throwT > 0 ? 0 : S.charging ? S.power : 0;
        const reach = f.throwT > 0 ? 17 : 11;
        const fwd = [A[0] + ax * reach, A[1] + ay * reach];
        const wound = [A[0] - ax * 10, A[1] - ay * 10 - 6];
        const front = [fwd[0] + (wound[0] - fwd[0]) * p, fwd[1] + (wound[1] - fwd[1]) * p];
        return { back: [A[0] + ax * 8, A[1] + ay * 8 + 5], front,
            draw: () => { if (f.throwT <= 0) drawGrenade(ctx, front[0], front[1] - 2, 0, 0.9); } };
    }
    if (S.weapon === 4) {
        const at = [A[0] + d * 9, A[1] + 10];
        return { back: at, front: [at[0] + d * 3, at[1]], draw: () => drawMine(ctx, at[0] + d * 2, at[1] + 5, false, 0) };
    }
    return { back: [A[0] + d * 4, A[1] + 4], front: [A[0] + d * 9, A[1] - 2], draw: null };
}

export function drawFigure(ctx, S, f, faceImg, holding) {
    const d = f.facing;
    const { x, y } = f;
    const base = TEAMS[f.team].color;
    const hurt = Math.min(1, Math.max(0, f.hurtT) / 0.45);
    const flash = hurt > 0 && Math.floor(f.hurtT * 22) % 2 === 0;
    const color = flash ? '#fecaca' : base;
    const dark = shade(color, 0.62);
    const air = !f.grounded;
    const tumbling = air && f.knocked;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (f.grounded) {
        ctx.fillStyle = 'rgba(15,23,42,0.28)';
        ctx.beginPath();
        ctx.ellipse(x, y + 1, 11, 2.6, 0, 0, Math.PI * 2);
        ctx.fill();
    }
    if (tumbling) {
        ctx.translate(x, y - 24);
        ctx.rotate(f.spin);
        ctx.translate(-x, -(y - 24));
    }

    const bob = f.grounded ? Math.sin(S.time * 2.2 + x * 0.05) * 0.7 : 0;
    const lean = -d * 5 * hurt - (holding && S.charging ? d * 2.5 * S.power : 0) + (f.throwT > 0 ? d * 3 : 0);
    const hip = [x - d * 1.5 * hurt, y - 17 + bob * 0.3];
    const sh = [hip[0] + lean, y - 31 + bob];
    const head = [sh[0] + lean * 0.4, sh[1] - 11];

    let frontFoot;
    let backFoot;
    if (air) {
        const s = tumbling ? 10 : 5;
        frontFoot = [x + d * s, y - (tumbling ? 2 : 6)];
        backFoot = [x - d * s, y - (tumbling ? 7 : 3)];
    } else {
        // stride is 1 while walking and eases to 0, which settles the feet into a standing stance.
        const p = f.walkT * 0.22;
        const s = f.stride;
        frontFoot = [x + d * 3.5 * (1 - s) + Math.sin(p) * 7 * s, y - Math.max(0, Math.cos(p)) * 3.5 * s];
        backFoot = [x - d * 3.5 * (1 - s) - Math.sin(p) * 7 * s, y - Math.max(0, -Math.cos(p)) * 3.5 * s];
    }
    if (f.kickT > 0) {
        const e = Math.sin(Math.PI * (1 - f.kickT / 0.3));
        frontFoot = [x + d * (4 + 18 * e), y - 15 * e];
    }
    const backLeg = ik(hip, backFoot, LEG, -d);
    const frontLeg = ik(hip, frontFoot, LEG, -d);

    const A = [sh[0], sh[1] + 2];
    let pose;
    if (holding) {
        pose = weaponPose(ctx, S, f, A);
    } else if (air) {
        pose = { back: [A[0] - d * 9, A[1] - 6], front: [A[0] + d * 9, A[1] - 8], draw: null };
    } else {
        const swing = Math.sin(f.walkT * 0.22) * 4 * f.stride;
        pose = { back: [A[0] + swing - d, A[1] + 15], front: [A[0] - swing + d, A[1] + 15], draw: null };
    }
    const backArm = ik(A, pose.back, ARM, d);
    const frontArm = ik(A, pose.front, ARM, d);

    limb(ctx, [A, ...backArm], dark, 3.4);
    hand(ctx, backArm[1], dark);
    limb(ctx, [hip, ...backLeg], dark, 4);
    boot(ctx, backLeg[1], d);
    limb(ctx, [hip, ...frontLeg], color, 4);
    boot(ctx, frontLeg[1], d);
    limb(ctx, [hip, sh], color, 6.4);
    limb(ctx, [sh, [head[0], head[1] + HEAD_R - 2]], dark, 3);
    drawHead(ctx, f, head, base, faceImg, flash);
    if (pose.draw) pose.draw();
    limb(ctx, [A, ...frontArm], color, 3.4);
    hand(ctx, frontArm[1], color);
    ctx.restore();
}

// Name, health bar with a trailing "damage" segment, and the turn marker.
export function drawNameplate(ctx, S, f, active) {
    const { x } = f;
    // A tall hat pushes the plate up so the two do not overlap.
    const y = f.y - hatRise(f.hat);
    const base = TEAMS[f.team].color;
    ctx.fillStyle = 'rgba(15,23,42,0.8)';
    ctx.fillRect(x - 18, y - 68, 36, 7);
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(x - 17, y - 67, 34 * Math.max(0, f.hpShown / 100), 5);
    ctx.fillStyle = base;
    ctx.fillRect(x - 17, y - 67, 34 * (f.hp / 100), 5);
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillRect(x - 17, y - 67, 34 * (f.hp / 100), 1.5);
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(248,250,252,0.85)';
    ctx.strokeText(`${f.name} ${f.hp}`, x, y - 72);
    ctx.fillStyle = INK;
    ctx.fillText(`${f.name} ${f.hp}`, x, y - 72);
    if (!active) return;
    const bob = Math.sin(S.time * 6) * 3;
    ctx.fillStyle = '#fde047';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x - 7, y - 96 + bob);
    ctx.lineTo(x + 7, y - 96 + bob);
    ctx.lineTo(x, y - 86 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
}
