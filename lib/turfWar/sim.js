// Turf War: match state and the turn loop. No canvas or DOM, so it can run headless.
import { WATER_Y, buildTerrain, findGround } from './terrain.js';
import { makeFighter, walk, jump, stepBody, grenadeStart, stepGrenade, rocketStart, stepRocket, stepBullet, explode, shoot, kick, kill,
    placeMine, stepMines, splash, isCharged, WEAPONS, START_AMMO, ROCKET_BLAST, WALK_SPEED, MOVE_BUDGET, JUMP_COST,
    ANGLE_MIN, ANGLE_MAX, WIND_MAX } from './physics.js';
import { aiControl } from './ai.js';
import { burst, stepParticles, sfx } from './particles.js';
import { placeBeam } from './beam.js';
import { fireShotgun, callStrike, teleport } from './arsenal.js';
import { maybeDropCrate, stepCrates } from './crates.js';

export const TEAMS = [{ name: 'Blue', color: '#38bdf8' }, { name: 'Red', color: '#f87171' }];
export const TURN_TIME = 30;

export const MAX_TEAM = 6;
export const NAMES = [['Ace', 'Bolt', 'Chip', 'Dash', 'Edge', 'Flint'], ['Gus', 'Hex', 'Ivy', 'Jinx', 'Kip', 'Lux']];
const AIM_SPEED = 1.2;
const CHARGE_TIME = 1.4;
const SETTLE_TIME = 0.9;
// Sudden death: after this many turns the water rises every turn until someone wins.
export const suddenDeathTurn = (size) => 20 + 8 * size;
const WATER_RISE = 14;
// A fighter drowns once the water is this far above their feet.
const DROWN_DEPTH = 26;

// cpu[team] is true when the CPU plays that team; size is fighters per team (1 to MAX_TEAM).
// custom, when given, holds the players' chosen names[team][i] and hats[team][i].
// level is the CPU's skill: 0 easy, 1 normal, 2 hard.
export function createState(mapIdx, cpu, size = 3, custom = null, level = 1) {
    const T = buildTerrain(mapIdx);
    const fighters = [];
    T.map.spawns.forEach((list, team) => {
        list.slice(0, size).forEach(([x, yHint], i) => {
            const f = makeFighter(team, custom?.names[team][i] || NAMES[team][i], x, findGround(T, x, yHint));
            f.hat = custom?.hats[team][i] ?? 0;
            fighters.push(f);
        });
    });
    const S = { T, cpu, level, fighters, grenades: [], mines: [], crates: [], sounds: [], wind: 0, texts: [], blasts: [],
        parts: [], rings: [], muzzles: [], corpses: [], flash: 0,
        ammo: [{ ...START_AMMO }, { ...START_AMMO }], water: WATER_Y, waterGoal: WATER_Y, turnCount: 0, size,
        time: 0, shake: 0, phase: 'turn', winner: null, teamTurn: 1, lastIdx: [-1, -1] };
    nextTurn(S);
    return S;
}

const living = (S, team) => S.fighters.filter((f) => f.alive && f.team === team);

function nextTurn(S) {
    const alive = [living(S, 0).length, living(S, 1).length];
    if (!alive[0] || !alive[1]) {
        S.phase = 'over';
        S.active = null;
        S.winner = alive[0] ? 0 : alive[1] ? 1 : -1;
        sfx(S, 'win');
        return;
    }
    const team = 1 - S.teamTurn;
    const squad = S.fighters.filter((f) => f.team === team);
    let idx = S.lastIdx[team];
    do { idx = (idx + 1) % squad.length; } while (!squad[idx].alive);
    S.lastIdx[team] = idx;
    S.turnCount++;
    if (S.turnCount > suddenDeathTurn(S.size)) S.waterGoal -= WATER_RISE;
    for (const m of S.mines) m.armed = true;
    // A fresh wind every turn, in tenths of the maximum.
    S.wind = (Math.round((Math.random() * 2 - 1) * 10) / 10) * WIND_MAX;
    maybeDropCrate(S);
    sfx(S, 'turn');
    Object.assign(S, { teamTurn: team, active: squad[idx], phase: 'turn', moveLeft: MOVE_BUDGET, timeLeft: TURN_TIME,
        weapon: 0, angle: squad[idx].aim ?? 0.5, power: 0, charging: false, prevFire: true, ai: null, settleT: 0, banner: 1.4 });
}

function endTurn(S) {
    // Each fighter keeps their own aim for their next turn.
    if (S.active) S.active.aim = S.angle;
    S.phase = 'resolve';
    S.charging = false;
    S.settleT = 0;
}

// Weapons with limited ammo can only be picked while the team has shots left.
const hasAmmo = (S, team, weapon) => !(weapon in START_AMMO) || S.ammo[team][weapon] > 0;
const spend = (S, team, weapon) => { if (weapon in START_AMMO) S.ammo[team][weapon]--; };

// Release a charged weapon: the grenade, the rocket, or the teleport.
function launch(S, f) {
    if (S.weapon === 8) {
        if (!teleport(S, f, S.angle, S.power)) {
            // Nowhere to land: the turn carries on so the player can aim again.
            S.charging = false;
            S.power = 0;
            sfx(S, 'deny');
            return;
        }
        spend(S, f.team, S.weapon);
        endTurn(S);
        return;
    }
    sfx(S, S.weapon === 3 ? 'rocket' : 'throw');
    const start = S.weapon === 3 ? rocketStart : grenadeStart;
    const shot = start(f, f.facing, S.angle, S.power);
    S.grenades.push(shot);
    if (S.weapon === 3) {
        f.recoilT = 0.35;
        // Backblast out of the rear of the tube.
        burst(S, 'smoke', f.x - f.facing * 14, f.y - 32, 8,
            { ang: Math.atan2(-shot.vy, -shot.vx), spread: 0.9, speed: [40, 160], life: [0.4, 0.9], size: [4, 8] });
        burst(S, 'fire', shot.x, shot.y, 3, { speed: [10, 40], life: [0.12, 0.25], size: [6, 10] });
    } else {
        f.throwT = 0.3;
    }
    spend(S, f.team, S.weapon);
    endTurn(S);
}

// ctl: { left, right, up, down, fire } held; { jump, cycle } pressed this frame; weapon index; face (CPU only).
function control(S, f, ctl, dt) {
    if (ctl.face) f.facing = ctl.face;
    if (!S.charging) {
        if (ctl.weapon != null && hasAmmo(S, f.team, ctl.weapon)) S.weapon = ctl.weapon;
        if (ctl.cycle) {
            do { S.weapon = (S.weapon + 1) % WEAPONS.length; } while (!hasAmmo(S, f.team, S.weapon));
        }
    }
    if (ctl.up) S.angle = Math.min(ANGLE_MAX, S.angle + AIM_SPEED * dt);
    if (ctl.down) S.angle = Math.max(ANGLE_MIN, S.angle - AIM_SPEED * dt);

    const dir = (ctl.right ? 1 : 0) - (ctl.left ? 1 : 0);
    if (f.grounded && !S.charging) {
        if (dir) {
            f.facing = dir;
            if (S.moveLeft > 0) {
                const moved = walk(S.T, f, dir, Math.min(WALK_SPEED * dt, S.moveLeft));
                S.moveLeft -= moved;
                f.moving = true;
                if (moved && Math.random() < 0.12) {
                    burst(S, 'dust', f.x - dir * 4, f.y, 1, { ang: -Math.PI / 2, spread: 1.5, speed: [5, 20], life: [0.3, 0.5], size: [1.5, 3] });
                }
            }
        }
        if (ctl.jump && f.grounded && S.moveLeft > 0) {
            jump(f, dir);
            sfx(S, 'jump');
            S.moveLeft = Math.max(0, S.moveLeft - JUMP_COST);
        }
    }

    const edge = !!ctl.fire && !S.prevFire;
    S.prevFire = !!ctl.fire;
    if (!f.grounded) return;
    if (isCharged(S.weapon)) {
        if (S.charging) {
            if (ctl.fire) S.power = Math.min(1, S.power + dt / CHARGE_TIME);
            if (!ctl.fire || S.power >= 1) launch(S, f);
        } else if (edge) {
            S.charging = true;
            S.power = 0.05;
        }
    } else if (edge) {
        // A beam that does not fit stays in hand; the turn carries on.
        if (S.weapon === 5 && !placeBeam(S, f, S.angle)) {
            sfx(S, 'deny');
            return;
        }
        if (S.weapon === 1) shoot(S, f, S.angle);
        else if (S.weapon === 2) kick(S, f);
        else if (S.weapon === 4) placeMine(S, f);
        else if (S.weapon === 6) fireShotgun(S, f, S.angle);
        else if (S.weapon === 7) callStrike(S, f, S.angle);
        spend(S, f.team, S.weapon);
        endTurn(S);
    }
}

function tickFx(S, dt) {
    S.shake = Math.max(0, S.shake - dt);
    S.flash = Math.max(0, S.flash - dt);
    if (S.banner > 0) S.banner -= dt;
    stepParticles(S, dt);
    S.water = Math.max(S.waterGoal, S.water - 20 * dt);
    for (const key of ['texts', 'blasts', 'rings', 'muzzles', 'corpses']) {
        for (const e of S[key]) e.t -= dt;
        S[key] = S[key].filter((e) => e.t > 0);
    }
    for (const t of S.texts) t.y -= 22 * dt;
}

export function update(S, dt, input) {
    S.time += dt;
    tickFx(S, dt);
    if (S.phase === 'over') return;

    if (S.phase === 'turn') {
        const f = S.active;
        S.timeLeft -= dt;
        control(S, f, S.cpu[f.team] ? aiControl(S, dt) : input, dt);
        if (S.phase === 'turn' && S.timeLeft <= 0) {
            if (S.charging) launch(S, f);
            if (S.phase === 'turn') endTurn(S);
        }
    }

    for (const f of S.fighters) {
        if (!f.alive) continue;
        for (const timer of ['hurtT', 'kickT', 'recoilT', 'throwT']) f[timer] = Math.max(0, f[timer] - dt);
        f.hpShown += (f.hp - f.hpShown) * Math.min(1, dt * 3.5);
        f.stride += ((f.moving ? 1 : 0) - f.stride) * Math.min(1, dt * 12);
        f.moving = false;
        const wasAirborne = !f.grounded;
        stepBody(S.T, f, dt);
        if (!f.grounded && f.knocked) f.spin += dt * 9 * Math.sign(f.vx || 1);
        if (wasAirborne && f.grounded) {
            // Landing: stop tumbling and kick up dust.
            f.knocked = false;
            f.spin = 0;
            burst(S, 'dust', f.x, f.y, 6, { ang: -Math.PI / 2, spread: 2.8, speed: [10, 55], life: [0.3, 0.6], size: [2, 5] });
        }
        if (f.y - DROWN_DEPTH > S.water) kill(S, f, 'fell');
    }
    S.grenades = S.grenades.filter((g) => {
        if (g.kind === 'bullet') return stepBullet(S, g, dt) === 'live';
        // Grenades and rockets that reach the water fizzle out instead of exploding.
        if (g.y > S.water) {
            splash(S, g.x, 8);
            return false;
        }
        if (g.kind === 'rocket') {
            const r = stepRocket(S.T, S.fighters, g, dt, S.wind);
            burst(S, 'smoke', g.x, g.y, 1, { speed: [0, 18], life: [0.4, 0.8], size: [2.5, 4.5] });
            if (r === 'boom') explode(S, g.x, g.y, g.blast || ROCKET_BLAST);
            return r === 'live';
        }
        const r = stepGrenade(S.T, g, dt, S.wind);
        if (r === 'boom') explode(S, g.x, g.y);
        return r === 'live';
    });
    stepMines(S, dt);
    stepCrates(S, dt);

    if (S.phase === 'turn' && !S.active.alive) endTurn(S);
    if (S.phase === 'resolve') {
        const settled = !S.grenades.length && S.mines.every((m) => m.fuse == null)
            && S.fighters.every((f) => !f.alive || f.grounded);
        S.settleT = settled ? S.settleT + dt : 0;
        if (S.settleT > SETTLE_TIME) nextTurn(S);
    }
}
