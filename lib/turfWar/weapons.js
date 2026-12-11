// Turf War: weapon artwork. Each weapon is drawn in local space with +x along the aim direction.
const STEEL = '#22262c';
const WOOD = '#6b4423';
const OLIVE = '#4d5e36';

function poly(ctx, pts, fill) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fill();
}

// Rotate to the aim angle; mirror vertically when facing left so the top of the weapon stays up.
function aimed(ctx, x, y, ang, facing, draw) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    if (facing < 0) ctx.scale(1, -1);
    draw();
    ctx.restore();
}

export function drawRifle(ctx, x, y, ang, facing) {
    aimed(ctx, x, y, ang, facing, () => {
        poly(ctx, [[-10, -1.6], [-2, -1.8], [-2, 2.2], [-10, 4.6], [-11, 3.4]], WOOD);
        poly(ctx, [[-10, -1.6], [-2, -1.8], [-2, -0.6], [-10, -0.3]], '#8a5a30');
        ctx.fillStyle = STEEL;
        ctx.fillRect(-2, -2.3, 10, 4.5);
        poly(ctx, [[-1, 2.2], [1.8, 2.2], [0.6, 6.6], [-2.2, 6.2]], '#15181c');
        poly(ctx, [[3, 2.2], [6.2, 2.2], [5.2, 8], [2.2, 7.6]], '#15181c');
        ctx.fillStyle = WOOD;
        ctx.fillRect(8, -1.9, 7, 3.6);
        ctx.fillStyle = STEEL;
        ctx.fillRect(15, -1.2, 8, 2);
        ctx.fillRect(22.5, -1.7, 2.2, 3);
        ctx.fillRect(21, -3, 0.9, 1.9);
        // Scope with mounts and a lens glint.
        ctx.fillRect(1, -3.2, 1, 1.2);
        ctx.fillRect(6, -3.2, 1, 1.2);
        ctx.fillStyle = '#0d0f12';
        ctx.fillRect(-0.5, -5.4, 9.5, 2.4);
        ctx.fillStyle = '#7dd3fc';
        ctx.fillRect(8.2, -5.1, 0.8, 1.8);
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(-2, -2.3, 25, 0.7);
    });
}

export function drawLauncher(ctx, x, y, ang, facing, loaded) {
    aimed(ctx, x, y, ang, facing, () => {
        if (loaded) {
            poly(ctx, [[15, -2.6], [22, 0], [15, 2.6]], '#b91c1c');
            ctx.fillStyle = '#e5e7eb';
            ctx.fillRect(14, -2.6, 1.6, 5.2);
        }
        const g = ctx.createLinearGradient(0, -3.4, 0, 3.4);
        g.addColorStop(0, '#75895a');
        g.addColorStop(0.5, OLIVE);
        g.addColorStop(1, '#2f3a22');
        ctx.fillStyle = g;
        ctx.fillRect(-12, -3.4, 27, 6.8);
        poly(ctx, [[-12, -3.4], [-17, -5.2], [-17, 5.2], [-12, 3.4]], '#3a4729');
        ctx.fillStyle = '#1c2214';
        ctx.fillRect(13, -4, 2.2, 8);
        ctx.fillRect(-6, -3.8, 1.6, 7.6);
        ctx.fillRect(4, -3.8, 1.6, 7.6);
        poly(ctx, [[0, 3.4], [2.8, 3.4], [1.6, 8.4], [-1.2, 8]], '#15181c');
        poly(ctx, [[7, 3.4], [9.4, 3.4], [8.6, 7], [6.4, 6.8]], '#15181c');
        ctx.fillStyle = '#15181c';
        ctx.fillRect(1.5, -7, 1.2, 3.6);
        ctx.fillRect(0, -8, 4.5, 1.3);
    });
}

export function drawGrenade(ctx, x, y, rot = 0, scale = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(scale, scale);
    const g = ctx.createRadialGradient(-1.4, -1.6, 0.5, 0, 0, 5.4);
    g.addColorStop(0, '#8aa35d');
    g.addColorStop(0.6, '#4d6b2f');
    g.addColorStop(1, '#27381a');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0.6, 4.3, 5.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,30,12,0.55)';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (const gy of [-1.4, 0.8, 3]) { ctx.moveTo(-4, gy); ctx.lineTo(4, gy); }
    for (const gx of [-1.5, 1.5]) { ctx.moveTo(gx, -4); ctx.lineTo(gx, 5.4); }
    ctx.stroke();
    ctx.fillStyle = '#9ca3af';
    ctx.fillRect(-1.9, -6.6, 3.8, 2.6);
    ctx.strokeStyle = '#d1d5db';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(1.6, -5.6);
    ctx.lineTo(5, -3.2);
    ctx.lineTo(5.2, 0.4);
    ctx.stroke();
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(-3.4, -6, 1.7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
}

// Side view of a landmine sitting on the ground at (x, y).
export function drawMine(ctx, x, y, armed, time) {
    ctx.save();
    ctx.translate(x, y);
    const g = ctx.createLinearGradient(0, -6, 0, 0);
    g.addColorStop(0, '#6b7a55');
    g.addColorStop(1, '#2d3624');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-9, 0);
    ctx.lineTo(-8, -4);
    ctx.lineTo(8, -4);
    ctx.lineTo(9, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#4a573a';
    ctx.fillRect(-5.5, -6.2, 11, 2.4);
    ctx.fillStyle = 'rgba(15,20,10,0.6)';
    for (let i = -6; i <= 6; i += 3) ctx.fillRect(i, -3.4, 0.8, 3);
    const lit = armed && Math.sin(time * 10) > 0;
    if (lit) {
        ctx.fillStyle = 'rgba(239,68,68,0.35)';
        ctx.beginPath();
        ctx.arc(0, -7.2, 5, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.fillStyle = lit ? '#ef4444' : '#57534e';
    ctx.beginPath();
    ctx.arc(0, -7.2, 1.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

// A rocket in flight, pointing along its velocity, with a flickering exhaust flame.
export function drawRocket(ctx, x, y, ang, time) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    const len = 9 + 5 * Math.abs(Math.sin(time * 47));
    poly(ctx, [[-8, -2], [-8 - len, 0], [-8, 2]], 'rgba(251,146,60,0.9)');
    poly(ctx, [[-8, -1.1], [-8 - len * 0.55, 0], [-8, 1.1]], '#fef9c3');
    poly(ctx, [[-8, -2.2], [-12, -5.4], [-5, -2.2]], '#7f1d1d');
    poly(ctx, [[-8, 2.2], [-12, 5.4], [-5, 2.2]], '#7f1d1d');
    const g = ctx.createLinearGradient(0, -2.3, 0, 2.3);
    g.addColorStop(0, '#e5e7eb');
    g.addColorStop(1, '#6b7280');
    ctx.fillStyle = g;
    ctx.fillRect(-8, -2.3, 13, 4.6);
    poly(ctx, [[5, -2.3], [11.5, 0], [5, 2.3]], '#b91c1c');
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(-2, -2.3, 1.4, 4.6);
    ctx.restore();
}
