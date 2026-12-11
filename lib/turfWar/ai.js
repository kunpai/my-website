// Turf War: CPU turn logic. Produces the same control object a human player does.
import { W, findGround } from './terrain.js';
import { grenadeStart, simulateGrenade, rocketStart, simulateRocket, blastDamage, castRay, gunOrigin, inKickRange,
    isCharged, bulletDrop, GUN_BODY, GUN_HEAD, HEADSHOT_RANGE, BLAST_R, ROCKET_BLAST } from './physics.js';

const KILL_BONUS = 40;
const GOOD_ENOUGH = 18;

function bootOption(S, f) {
    let best = null;
    for (const facing of [1, -1]) {
        for (const o of S.fighters) {
            if (o.team === f.team || !inKickRange(f, o, facing)) continue;
            const landing = findGround(S.T, o.x + facing * 70, o.y - 20);
            const drop = landing === -1 || landing - o.y > 90;
            const score = 15 + (o.hp <= 15 ? KILL_BONUS : 0) + (drop ? 45 : 0);
            if (!best || score > best.score) best = { weapon: 2, facing, angle: 0.3, power: 0, score };
        }
    }
    return best;
}

function gunOption(S, f) {
    let best = null;
    for (const o of S.fighters) {
        if (!o.alive || o.team === f.team) continue;
        const facing = o.x >= f.x ? 1 : -1;
        const [ox, oy] = gunOrigin(f, facing);
        for (const ty of [o.y - 42, o.y - 18]) {
            const flat = Math.atan2(oy - ty, Math.abs(o.x - ox));
            if (flat < -0.5 || flat > 1.45) continue;
            const r = castRay(S.T, S.fighters, f, ox, oy, Math.cos(flat) * facing, -Math.sin(flat));
            if (r.hit !== o) continue;
            // Aim a little high to cancel the bullet's drop over that distance.
            const angle = Math.atan2(oy - ty + bulletDrop(r.dist), Math.abs(o.x - ox));
            const dmg = r.head && r.dist <= HEADSHOT_RANGE ? GUN_HEAD : GUN_BODY;
            const score = dmg + (dmg >= o.hp ? KILL_BONUS : 0);
            if (!best || score > best.score) best = { weapon: 1, facing, angle, power: 0, score };
        }
    }
    return best;
}

// Value of an explosion at `end`: damage to enemies, minus heavier weight for damage to its own team.
function blastScore(S, f, end, r, max) {
    let score = 0;
    let nearest = Infinity;
    for (const o of S.fighters) {
        if (!o.alive) continue;
        const dist = Math.hypot(o.x - end.x, o.y - 22 - end.y);
        if (o.team !== f.team) nearest = Math.min(nearest, dist);
        const dmg = blastDamage(dist, r, max);
        if (!dmg) continue;
        const lethal = dmg >= o.hp;
        if (o.team === f.team) score -= dmg * 1.5 + (lethal ? 60 : 0);
        else score += dmg + (lethal ? KILL_BONUS : 0);
    }
    // With no damage on offer, prefer the shot that lands closest to an enemy.
    return score - nearest * 0.01;
}

function rocketOption(S, f) {
    if (S.ammo[f.team][3] <= 0) return null;
    let best = null;
    for (const facing of [1, -1]) {
        for (let angle = -0.3; angle <= 1.21; angle += 0.1) {
            for (let power = 0.2; power <= 1.001; power += 0.2) {
                const end = simulateRocket(S.T, S.fighters, rocketStart(f, facing, angle, power));
                if (!end) continue;
                // Rockets are scarce, so a grenade wins a near tie.
                const score = blastScore(S, f, end, ROCKET_BLAST.r, ROCKET_BLAST.max) - 3;
                if (!best || score > best.score) best = { weapon: 3, facing, angle, power, score };
            }
        }
    }
    return best;
}

function grenadeOption(S, f) {
    let best = null;
    for (const facing of [1, -1]) {
        for (let angle = 0.2; angle <= 1.31; angle += 0.1) {
            for (let power = 0.15; power <= 1.001; power += 0.085) {
                const end = simulateGrenade(S.T, grenadeStart(f, facing, angle, power));
                if (!end) continue;
                const score = blastScore(S, f, end, BLAST_R, 50);
                if (!best || score > best.score) best = { weapon: 0, facing, angle, power, score };
            }
        }
    }
    return best;
}

function bestAttack(S, f) {
    const options = [bootOption(S, f), gunOption(S, f), grenadeOption(S, f), rocketOption(S, f)].filter(Boolean);
    options.sort((a, b) => b.score - a.score);
    const plan = options[0] || { weapon: 0, facing: f.facing, angle: 0.8, power: 0.5, score: 0 };
    const wobble = plan.weapon === 0 ? 0.12 : 0.07;
    plan.angle += (Math.random() - 0.5) * wobble;
    plan.power = Math.max(0.1, Math.min(1, plan.power + (Math.random() - 0.5) * 0.1));
    return plan;
}

function nearestEnemy(S, f) {
    let best = null;
    for (const o of S.fighters) {
        if (!o.alive || o.team === f.team) continue;
        if (!best || Math.abs(o.x - f.x) < Math.abs(best.x - f.x)) best = o;
    }
    return best;
}

export function aiControl(S, dt) {
    const f = S.active;
    const ctl = {};
    if (!S.ai) S.ai = { stage: 'think', t: 0, walked: false, stuckT: 0, lastX: f.x };
    const P = S.ai;
    P.t += dt;

    if (P.stage === 'think') {
        if (P.t < 0.7 || !f.grounded) return ctl;
        P.plan = bestAttack(S, f);
        const target = nearestEnemy(S, f);
        if (P.plan.score < GOOD_ENOUGH && !P.walked && target) {
            // An enemy straight above or below cannot be reached by closing in, so step out from under it.
            const stacked = Math.abs(target.x - f.x) < 26 && Math.abs(target.y - f.y) > 60;
            const dir = stacked ? (Math.random() < 0.5 ? 1 : -1) : target.x >= f.x ? 1 : -1;
            Object.assign(P, { stage: 'walk', t: 0, dir, stacked, lastX: f.x, stuckT: 0 });
        } else {
            P.stage = 'aim';
        }
        return ctl;
    }

    if (P.stage === 'walk') {
        if (!f.grounded) return ctl;
        const target = nearestEnemy(S, f);
        const ahead = f.x + P.dir * 10;
        const mined = S.mines.some((m) => Math.abs(m.x - (f.x + P.dir * 20)) < 22 && Math.abs(m.y - f.y) < 30);
        const safe = !mined && ahead > 12 && ahead < W - 12 && findGround(S.T, ahead, f.y - 20) !== -1;
        if (S.moveLeft <= 8 || P.t > 3 || !safe || !target || (!P.stacked && Math.abs(target.x - f.x) < 26)) {
            Object.assign(P, { stage: 'think', t: 0.4, walked: true });
            return ctl;
        }
        ctl[P.dir < 0 ? 'left' : 'right'] = true;
        if (Math.abs(f.x - P.lastX) < 0.5) {
            P.stuckT += dt;
            if (P.stuckT > 0.25) { ctl.jump = true; P.stuckT = 0; }
        } else {
            P.lastX = f.x;
            P.stuckT = 0;
        }
        return ctl;
    }

    ctl.weapon = P.plan.weapon;
    ctl.face = P.plan.facing;
    if (P.stage === 'aim') {
        const diff = P.plan.angle - S.angle;
        if (Math.abs(diff) > 0.03) {
            ctl[diff > 0 ? 'up' : 'down'] = true;
            return ctl;
        }
        P.stage = 'fire';
        P.fired = false;
    }
    // Gun and boot fire on the press; grenade and rocket are held until the planned power is reached.
    if (isCharged(P.plan.weapon)) ctl.fire = !P.fired || S.power < P.plan.power;
    else ctl.fire = !P.fired;
    P.fired = true;
    return ctl;
}
