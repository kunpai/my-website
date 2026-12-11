// Turf War: the hats a fighter can wear. Hat 0 (the team helmet) is painted inside the head by figure.js.
export const HATS = ['Helmet', 'No hat', 'Cap', 'Top hat', 'Cowboy', 'Beanie', 'Crown', 'Wizard', 'Party hat', 'Bandana'];
// How far each hat rises above the head, so the nameplate can move out of its way.
const RISE = [0, 0, 0, 10, 5, 6, 5, 16, 12, 0];
export const hatRise = (hat) => RISE[hat] || 0;

const INK = '#0f172a';

// Scale a #rrggbb colour's brightness by k.
export function shade(hex, k) {
    const n = parseInt(hex.slice(1), 16);
    const c = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
    return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

function shape(ctx, fill, build) {
    ctx.beginPath();
    build();
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.stroke();
}

const poly = (ctx, fill, pts) => shape(ctx, fill, () => pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))));
const dome = (ctx, fill, y, rx, ry) => shape(ctx, fill, () => ctx.ellipse(0, y, rx, ry, 0, Math.PI, Math.PI * 2));
const oval = (ctx, fill, x, y, rx, ry) => shape(ctx, fill, () => ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2));

// Each hat is drawn facing right around (0, 0), which sits on the hairline at the top of the head.
const DRAW = {
    2: (ctx, team) => {
        poly(ctx, shade(team, 0.6), [[5, -2], [18, -1], [18, 1.5], [5, 1.5]]);
        dome(ctx, team, 1, 10.5, 9);
    },
    3: (ctx, team) => {
        poly(ctx, '#1e293b', [[-8, -1], [-8, -17], [8, -17], [8, -1]]);
        poly(ctx, team, [[-8, -1], [-8, -5], [8, -5], [8, -1]]);
        poly(ctx, '#1e293b', [[-13, -1], [13, -1], [13, 2], [-13, 2]]);
    },
    4: (ctx) => {
        oval(ctx, '#92400e', 0, 0, 17, 3.4);
        poly(ctx, '#b45309', [[-8, 0], [-7, -10], [-2, -12], [0, -9.5], [2, -12], [7, -10], [8, 0]]);
        poly(ctx, '#451a03', [[-8, 0], [-7.7, -3], [7.7, -3], [8, 0]]);
    },
    5: (ctx, team) => {
        oval(ctx, '#f8fafc', 0, -10, 3.2, 3.2);
        dome(ctx, team, 1, 10.5, 10);
        poly(ctx, shade(team, 0.6), [[-11, -1.5], [11, -1.5], [11, 2.5], [-11, 2.5]]);
    },
    6: (ctx) => {
        poly(ctx, '#facc15', [[-9, 2], [-9, -9], [-4.5, -3.5], [0, -11], [4.5, -3.5], [9, -9], [9, 2]]);
        oval(ctx, '#ef4444', 0, -1.5, 1.8, 1.8);
    },
    7: (ctx) => {
        poly(ctx, '#7c3aed', [[-10, 0], [4, -22], [10, 0]]);
        oval(ctx, '#6d28d9', 0, 0, 15, 3);
        oval(ctx, '#fde047', 1, -8, 1.8, 1.8);
    },
    8: (ctx, team) => {
        poly(ctx, '#fde047', [[-6.5, 1], [0, -17], [6.5, 1]]);
        poly(ctx, team, [[-4.4, -5], [-2.4, -10.5], [2.4, -10.5], [4.4, -5]]);
        oval(ctx, '#f472b6', 0, -17.5, 2.6, 2.6);
    },
    9: (ctx, team) => {
        poly(ctx, shade(team, 0.8), [[-10, 4], [-17, 2], [-16, 6]]);
        poly(ctx, shade(team, 0.8), [[-10, 5], [-16, 9], [-13, 11]]);
        poly(ctx, team, [[-10.5, 2.5], [10.5, 2.5], [10.5, 6.5], [-10.5, 6.5]]);
    },
};

// c is the head centre and r its radius; team is the team colour.
export function drawHat(ctx, hat, c, r, team, facing) {
    const draw = DRAW[hat];
    if (!draw) return;
    ctx.save();
    ctx.translate(c[0], c[1] - r + 3);
    ctx.scale(facing, 1);
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    draw(ctx, team);
    ctx.restore();
}
