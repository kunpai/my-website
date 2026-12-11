// Turf War: heads-up display, title screen, and result screen.
import { W, H, MAPS } from './terrain.js';
import { TEAMS, TURN_TIME, suddenDeathTurn } from './sim.js';
import { WEAPONS, MOVE_BUDGET, START_AMMO } from './physics.js';

const PANEL = 'rgba(15,23,42,0.78)';
const FONT = 'system-ui, sans-serif';

function teamBar(ctx, S, team, x) {
    const squad = S.fighters.filter((f) => f.team === team);
    const hp = squad.reduce((sum, f) => sum + f.hp, 0);
    ctx.fillStyle = PANEL;
    ctx.fillRect(x, 10, 220, 30);
    ctx.fillStyle = TEAMS[team].color;
    ctx.fillRect(x + 4, 28, 212 * (hp / (squad.length * 100)), 8);
    ctx.font = `bold 13px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    const who = S.cpu[team] ? 'CPU' : S.cpu[1 - team] ? 'You' : `Player ${team + 1}`;
    ctx.fillText(`${TEAMS[team].name} · ${who}`, x + 6, 24);
    ctx.textAlign = 'right';
    ctx.fillText(`${squad.filter((f) => f.alive).length} left`, x + 214, 24);
}

export function drawHud(ctx, S) {
    teamBar(ctx, S, 0, 10);
    teamBar(ctx, S, 1, W - 230);
    if (S.phase === 'over') return;

    const f = S.active;
    const cpuTurn = S.cpu[f.team];
    ctx.fillStyle = PANEL;
    ctx.fillRect(W / 2 - 80, 10, 160, 30);
    ctx.font = `bold 14px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = TEAMS[f.team].color;
    const clock = S.phase === 'turn' ? `${Math.max(0, Math.ceil(S.timeLeft))}s` : '...';
    ctx.fillText(`${f.name}  ${clock}`, W / 2, 30);
    if (S.phase === 'turn') {
        ctx.fillStyle = S.timeLeft < 8 ? '#ef4444' : '#f8fafc';
        ctx.fillRect(W / 2 - 76, 36, 152 * Math.max(0, S.timeLeft / TURN_TIME), 2);
    }

    // Weapon slots and the movement left this turn.
    WEAPONS.forEach((name, i) => {
        const x = 10 + i * 76;
        const left = i in START_AMMO ? S.ammo[f.team][i] : null;
        ctx.fillStyle = S.weapon === i ? TEAMS[f.team].color : PANEL;
        ctx.fillRect(x, H - 38, 72, 28);
        ctx.font = `bold 11px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillStyle = S.weapon === i ? '#0f172a' : left === 0 ? '#64748b' : '#f8fafc';
        ctx.fillText(`${i + 1} ${name}${left === null ? '' : ` ×${left}`}`, x + 36, H - 20);
    });
    const mx = 10 + WEAPONS.length * 76;
    ctx.fillStyle = PANEL;
    ctx.fillRect(mx, H - 38, 80, 28);
    ctx.fillStyle = '#a3e635';
    ctx.fillRect(mx + 4, H - 20, 72 * Math.max(0, S.moveLeft / MOVE_BUDGET), 6);
    ctx.font = `bold 11px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('MOVE', mx + 4, H - 25);

    ctx.font = `12px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#f8fafc';
    const hint = cpuTurn ? 'CPU is thinking...'
        : ['↑↓ aim · hold SPACE, release to throw', '↑↓ aim · SPACE to shoot · headshot bonus on the pink line',
            'Face a target · SPACE to kick', '↑↓ aim · hold SPACE, release to fire',
            'SPACE drops it ahead · arms next turn', '↑↓ tilt · SPACE to place · red means blocked'][S.weapon];
    ctx.fillStyle = PANEL;
    ctx.fillRect(W - 16 - ctx.measureText(hint).width - 8, H - 38, ctx.measureText(hint).width + 16, 28);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(hint, W - 16, H - 20);

    const overtime = S.turnCount - suddenDeathTurn(S.size);
    if (overtime > 0 || overtime >= -3) {
        ctx.font = `bold 12px ${FONT}`;
        ctx.textAlign = 'center';
        const label = overtime > 0 ? 'SUDDEN DEATH · WATER RISING' : `Sudden death in ${1 - overtime} turn${overtime === 0 ? '' : 's'}`;
        const w = ctx.measureText(label).width + 16;
        ctx.fillStyle = overtime > 0 ? 'rgba(185,28,28,0.9)' : PANEL;
        ctx.fillRect(W / 2 - w / 2, 44, w, 20);
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(label, W / 2, 58);
    }

    if (S.banner > 0 && S.phase === 'turn') {
        ctx.globalAlpha = Math.min(1, S.banner * 2);
        ctx.font = `bold 26px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#0f172a';
        const label = `${TEAMS[f.team].name}: ${f.name}'s turn`;
        ctx.strokeText(label, W / 2, 86);
        ctx.fillStyle = TEAMS[f.team].color;
        ctx.fillText(label, W / 2, 86);
        ctx.globalAlpha = 1;
    }
}

function overlay(ctx) {
    ctx.fillStyle = 'rgba(15,23,42,0.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
}

export function drawTitle(ctx, G) {
    overlay(ctx);
    ctx.font = `bold 58px ${FONT}`;
    ctx.fillStyle = '#fde047';
    ctx.fillText('TURF WAR', W / 2, 150);
    ctx.font = `16px ${FONT}`;
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText('Take turns. Walk, aim, and knock the other team off the map.', W / 2, 184);

    const rows = [
        `Mode: ${G.mode === 0 ? '1 Player vs CPU' : '2 Players, one keyboard'}`,
        `Team size: ${G.size} vs ${G.size}`,
        `Map: ${MAPS[G.map].name}`,
        'Customize names and hats',
    ];
    rows.forEach((label, i) => {
        const y = 232 + i * 42;
        const on = G.row === i;
        ctx.fillStyle = on ? '#38bdf8' : 'rgba(248,250,252,0.12)';
        ctx.fillRect(W / 2 - 170, y - 24, 340, 36);
        ctx.font = `bold 17px ${FONT}`;
        ctx.fillStyle = on ? '#0f172a' : '#f8fafc';
        ctx.fillText(on && i < 3 ? `◀  ${label}  ▶` : label, W / 2, y);
    });
    ctx.font = `14px ${FONT}`;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(G.row === 3 ? '↑↓ choose a row · ENTER or click to open' : '↑↓ choose a row · ←→ change it · ENTER or click to start', W / 2, 410);
    ctx.fillText('In a match: ←→ walk · ↑↓ aim · J jump · 1-6 or Q weapon · SPACE fire · ESC menu', W / 2, 434);
}

export function drawOver(ctx, S) {
    overlay(ctx);
    ctx.font = `bold 52px ${FONT}`;
    ctx.fillStyle = S.winner < 0 ? '#f8fafc' : TEAMS[S.winner].color;
    ctx.fillText(S.winner < 0 ? 'DRAW' : `${TEAMS[S.winner].name.toUpperCase()} TEAM WINS`, W / 2, 230);
    ctx.font = `16px ${FONT}`;
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText('ENTER or click to play again', W / 2, 280);
}
