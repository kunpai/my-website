// Turf War: particle data (debris, smoke, sparks, dust, fire, shells, water). Pure data, drawn in fx.js.
const KINDS = {
    debris: { grav: 900, drag: 0.5, grow: 0 },
    smoke: { grav: -45, drag: 1.8, grow: 16 },
    dust: { grav: -18, drag: 2.6, grow: 10 },
    fire: { grav: -70, drag: 2.2, grow: -5 },
    spark: { grav: 520, drag: 1, grow: 0 },
    shell: { grav: 900, drag: 0.3, grow: 0 },
    drop: { grav: 820, drag: 0.3, grow: 0 },
    chip: { grav: 700, drag: 0.8, grow: 0 },
};
const MAX_PARTICLES = 700;

const pick = ([lo, hi]) => lo + Math.random() * (hi - lo);

// Emit n particles of kind k. ang/spread set the direction cone in radians (default: every direction).
export function burst(S, k, x, y, n, opts = {}) {
    const { ang = 0, spread = Math.PI * 2, speed = [20, 120], life = [0.4, 0.9], size = [2, 4], color = null } = opts;
    for (let i = 0; i < n && S.parts.length < MAX_PARTICLES; i++) {
        const a = ang + (Math.random() - 0.5) * spread;
        const v = pick(speed);
        const t = pick(life);
        S.parts.push({ k, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t, life: t, size: pick(size),
            rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 14, color });
    }
}

// Queue a sound for the engine to play. Capped, because headless runs never drain the queue.
export function sfx(S, name) {
    if (S.sounds.length < 24) S.sounds.push(name);
}

export function stepParticles(S, dt) {
    for (const p of S.parts) {
        const kind = KINDS[p.k];
        const damp = Math.max(0, 1 - kind.drag * dt);
        p.vx *= damp;
        p.vy = p.vy * damp + kind.grav * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        p.size = Math.max(0.3, p.size + kind.grow * dt);
        p.t -= dt;
    }
    S.parts = S.parts.filter((p) => p.t > 0);
}
