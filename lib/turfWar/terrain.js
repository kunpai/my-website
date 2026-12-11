// Turf War: maps, the solid-pixel terrain mask, and terrain rendering.
export const W = 960;
export const H = 540;

// Starting water surface. The live level is S.water, which rises during sudden death.
export const WATER_Y = H - 30;

const VOID = H + 200;
const terrace = (y, step) => Math.round(y / step) * step;
// Broken Isles: [fromX, toX, surfaceY] for each island; the gaps between them drop into the water.
const ISLES = [[20, 210, 340], [270, 430, 372], [500, 690, 352], [750, 940, 320]];

// height(x) is the y of the ground surface; platforms are floating slabs.
// spawns[team] lists six [x, yHint] points; each fighter drops to the first ground below yHint.
// A match uses the first N of them, where N is the chosen team size.
export const MAPS = [
    {
        name: 'Terrace Hills',
        // A water pit splits the valley floor.
        height: (x) => (x > 452 && x < 508 ? VOID : terrace(345 - 85 * Math.cos((x / W) * Math.PI * 2), 24)),
        platforms: [],
        spawns: [[[110, 0], [250, 0], [400, 0], [180, 0], [330, 0], [50, 0]],
            [[850, 0], [710, 0], [560, 0], [780, 0], [630, 0], [910, 0]]],
    },
    {
        name: 'Split Canyon',
        height: (x) => (x > 400 && x < 560 ? VOID : 310 + 18 * Math.sin(x / 55)),
        platforms: [
            { x: 450, y: 305, w: 60, h: 18 },
            { x: 150, y: 190, w: 130, h: 16 },
            { x: 680, y: 190, w: 130, h: 16 },
        ],
        spawns: [[[90, 0], [215, 0], [350, 0], [160, 250], [300, 0], [40, 0]],
            [[870, 0], [745, 0], [610, 0], [800, 250], [660, 0], [920, 0]]],
    },
    {
        name: 'Broken Isles',
        height: (x) => {
            const isle = ISLES.find(([from, to]) => x >= from && x <= to);
            return isle ? isle[2] + 6 * Math.sin(x / 30) : VOID;
        },
        platforms: [
            { x: 300, y: 250, w: 100, h: 16 },
            { x: 560, y: 230, w: 100, h: 16 },
        ],
        spawns: [[[60, 0], [160, 0], [350, 0], [110, 0], [290, 300], [415, 0]],
            [[900, 0], [800, 0], [610, 0], [850, 0], [680, 0], [520, 0]]],
    },
    {
        name: 'Sky Ledges',
        height: (x) => (x < 130 || x > 830 ? VOID : 465 + 8 * Math.sin(x / 45)),
        platforms: [
            { x: 70, y: 345, w: 190, h: 18 },
            { x: 700, y: 345, w: 190, h: 18 },
            { x: 340, y: 255, w: 280, h: 18 },
            { x: 190, y: 165, w: 150, h: 16 },
            { x: 620, y: 165, w: 150, h: 16 },
        ],
        spawns: [[[265, 0], [120, 200], [400, 300], [210, 0], [200, 300], [300, 400]],
            [[695, 0], [840, 200], [560, 300], [750, 0], [760, 300], [660, 400]]],
    },
];

// Mask values: 0 empty, 1 solid, 2 solid and scorched by a blast, 3 steel beam.
export function buildTerrain(mapIdx) {
    const map = MAPS[mapIdx];
    const mask = new Uint8Array(W * H);
    for (let x = 0; x < W; x++) {
        const top = Math.max(0, Math.round(map.height(x)));
        for (let y = top; y < H; y++) mask[y * W + x] = 1;
    }
    for (const p of map.platforms) {
        for (let y = p.y; y < p.y + p.h; y++) {
            for (let x = p.x; x < p.x + p.w; x++) mask[y * W + x] = 1;
        }
    }
    return { map, mask, dirty: true };
}

export function solid(T, x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (xi < 0 || xi >= W || yi < 0 || yi >= H) return false;
    return T.mask[yi * W + xi] !== 0;
}

// First solid y at or below y0 in column x, or -1 when the column is open to the void.
export function findGround(T, x, y0) {
    for (let y = Math.max(0, Math.floor(y0)); y < H; y++) {
        if (solid(T, x, y)) return y;
    }
    return -1;
}

// Remove a disc of terrain and scorch the rim around it. Steel is left untouched.
export function carve(T, cx, cy, r) {
    const rim = r + 4;
    const x0 = Math.max(0, Math.floor(cx - rim));
    const x1 = Math.min(W - 1, Math.ceil(cx + rim));
    const y0 = Math.max(0, Math.floor(cy - rim));
    const y1 = Math.min(H - 1, Math.ceil(cy + rim));
    for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
            const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
            const i = y * W + x;
            // Steel beams survive every blast and bullet.
            if (T.mask[i] === 3) continue;
            if (d2 <= r * r) T.mask[i] = 0;
            else if (d2 <= rim * rim && T.mask[i] === 1) T.mask[i] = 2;
        }
    }
    T.dirty = true;
}

const hash = (x, y) => ((((x * 73856093) ^ (y * 19349663)) >>> 0) % 1000) / 1000;

// Smooth value noise at cell size s, for soil mottling and wavy strata.
function smooth(x, y, s) {
    const xi = Math.floor(x / s);
    const yi = Math.floor(y / s);
    const fx = x / s - xi;
    const fy = y / s - yi;
    const a = hash(xi, yi);
    const b = hash(xi + 1, yi);
    const c = hash(xi, yi + 1);
    const e = hash(xi + 1, yi + 1);
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    return a + (b - a) * u + (c - a) * v + (a - b - c + e) * u * v;
}

// Paint the mask into a canvas context: a grass cap with blades, dark topsoil fading to banded clay
// with pebbles, shaded cliff faces and undersides, and charred rims around craters.
export function renderTerrain(T, ctx) {
    const img = ctx.createImageData(W, H);
    const d = img.data;
    const m = T.mask;
    const tufts = [];
    for (let x = 0; x < W; x++) {
        const grass = 4 + Math.floor(hash(x, 7) * 3);
        const warp = 14 * smooth(x, 0, 70);
        let depth = 0;
        for (let y = 0; y < H; y++) {
            const i = y * W + x;
            if (!m[i]) { depth = 0; continue; }
            if (m[i] === 3) {
                // Steel beam: bright top edge, dark underside, diagonal bracing and rivets between.
                const edge = m[i - W] !== 3 ? 1.28 : m[i + W] !== 3 ? 0.55 : (x + y) % 9 === 0 ? 0.78 : hash(x >> 1, y >> 1) > 0.97 ? 1.2 : 1;
                const v = (112 + 22 * hash(x, y)) * edge;
                const o = i * 4;
                d[o] = v * 0.94; d[o + 1] = v; d[o + 2] = v * 1.1; d[o + 3] = 255;
                depth = 0;
                continue;
            }
            const n = smooth(x, y, 9) * 0.6 + hash(x, y) * 0.4;
            let r;
            let g;
            let b;
            if (m[i] === 2) {
                r = 44 + n * 26; g = 36 + n * 20; b = 32 + n * 14;
                depth = Math.max(depth, 12);
            } else if (depth < grass) {
                const t = depth / grass;
                r = 86 + 50 * n - 30 * t; g = 176 + 40 * n - 50 * t; b = 60 + 20 * n - 20 * t;
                if (depth === 0 && x % 3 === 0 && y > 6) tufts.push(x, y);
            } else if (hash(x >> 1, y >> 1) > 0.996) {
                r = 122 + 30 * n; g = 114 + 30 * n; b = 104 + 30 * n;
            } else {
                const soil = Math.min(1, (depth - grass) / 26);
                const band = 0.5 + 0.5 * Math.sin((y + warp) * 0.13);
                r = 78 + 52 * soil + 26 * n + 10 * band;
                g = 52 + 34 * soil + 20 * n + 6 * band;
                b = 34 + 20 * soil + 12 * n;
            }
            let k = 1;
            if (depth >= grass && x > 2 && x < W - 3 && (!m[i - 3] || !m[i + 3])) k = 0.74;
            if (y < H - 4 && !m[i + 3 * W]) k *= 0.7;
            const o = i * 4;
            d[o] = r * k; d[o + 1] = g * k; d[o + 2] = b * k; d[o + 3] = 255;
            depth++;
        }
    }
    ctx.putImageData(img, 0, 0);
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    for (let j = 0; j < tufts.length; j += 2) {
        const x = tufts[j];
        const y = tufts[j + 1];
        const h = hash(x, y * 3);
        ctx.strokeStyle = h > 0.5 ? '#5fae3c' : '#86cf55';
        ctx.beginPath();
        ctx.moveTo(x, y + 1);
        ctx.lineTo(x + (h - 0.5) * 5, y - 2 - h * 4);
        ctx.stroke();
    }
    T.dirty = false;
}
