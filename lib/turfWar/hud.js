// Turf War: heads-up display, title screen, and result screen.
import { W, H, MAPS } from './terrain.js';
import { TEAMS, TURN_TIME, suddenDeathTurn } from './sim.js';
import { WEAPONS, MOVE_BUDGET, START_AMMO, WIND_MAX } from './physics.js';

const PANEL = 'rgba(15,23,42,0.78)';
const FONT = 'system-ui, sans-serif';
export const LEVEL_NAMES = ['Easy', 'Normal', 'Hard'];
const HINTS = [
    'Hold SPACE to charge, release to throw',
    'SPACE to shoot · pink line = headshot range',
    'Face a target · SPACE to kick',
    'Hold SPACE to charge, release to fire',
    'SPACE drops it ahead · arms next turn',
    '↑↓ tilt · SPACE to place · red = blocked',
    'SPACE to blast · five pellets, short range',
    '↑↓ move the target · SPACE to call it in',
    '↑↓ aim · hold SPACE for distance, release to jump',
];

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
    const who = S.cpu[team] ? `CPU · ${LEVEL_NAMES[S.level]}` : S.cpu[1 - team] ? 'You' : `Player ${team + 1}`;
    ctx.fillText(`${TEAMS[team].name} · ${who}`, x + 6, 24);
    ctx.textAlign = 'right';
    ctx.fillText(`${squad.filter((f) => f.alive).length} left`, x + 214, 24);
}

// Wind gauge: the bar grows from the centre toward the side the wind blows to.
function windGauge(ctx, S) {
    const x = W / 2 - 190;
    const k = S.wind / WIND_MAX;
    ctx.fillStyle = PANEL;
    ctx.fillRect(x, 10, 100, 30);
    ctx.font = `bold 10px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(k === 0 ? 'WIND calm' : k > 0 ? 'WIND ▶' : '◀ WIND', x + 50, 22);
    ctx.fillStyle = 'rgba(248,250,252,0.2)';
    ctx.fillRect(x + 6, 28, 88, 6);
    ctx.fillStyle = '#7dd3fc';
    ctx.fillRect(x + 50, 28, 44 * k, 6);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(x + 49.5, 26, 1, 10);
}

function weaponBar(ctx, S, f) {
    WEAPONS.forEach((name, i) => {
        const x = 10 + i * 62;
        const left = i in START_AMMO ? S.ammo[f.team][i] : null;
        const on = S.weapon === i;
        ctx.fillStyle = on ? TEAMS[f.team].color : PANEL;
        ctx.fillRect(x, H - 38, 58, 28);
        ctx.fillStyle = on ? '#0f172a' : left === 0 ? '#64748b' : '#f8fafc';
        ctx.font = `bold 10px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(name, x + 29, H - 15);
        ctx.font = `9px ${FONT}`;
        ctx.textAlign = 'left';
        ctx.fillText(`${i + 1}`, x + 4, H - 28);
        if (left !== null) {
            ctx.textAlign = 'right';
            ctx.fillText(`×${left}`, x + 54, H - 28);
        }
    });
    const mx = 10 + WEAPONS.length * 62;
    ctx.fillStyle = PANEL;
    ctx.fillRect(mx, H - 38, 76, 28);
    ctx.fillStyle = '#a3e635';
    ctx.fillRect(mx + 4, H - 20, 68 * Math.max(0, S.moveLeft / MOVE_BUDGET), 6);
    ctx.font = `bold 10px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('MOVE', mx + 4, H - 26);

    ctx.font = `11px ${FONT}`;
    ctx.textAlign = 'right';
    const hint = S.cpu[f.team] ? 'CPU is thinking...' : HINTS[S.weapon];
    const w = ctx.measureText(hint).width;
    ctx.fillStyle = PANEL;
    ctx.fillRect(W - 18 - w, H - 38, w + 12, 28);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(hint, W - 12, H - 20);
}

// Where the sound button sits on the canvas; a click or tap inside it toggles mute.
export const MUTE_BOX = { x: W / 2 + 90, y: 10, w: 100, h: 30 };

// The sound button, shown on every screen: a speaker with waves when on, crossed out when off.
export function drawMuteButton(ctx, muted) {
    const { x, y, w, h } = MUTE_BOX;
    ctx.fillStyle = muted ? 'rgba(127,29,29,0.85)' : PANEL;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(248,250,252,0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    const cx = x + 16;
    const cy = y + h / 2;
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(cx - 7, cy - 3);
    ctx.lineTo(cx - 3, cy - 3);
    ctx.lineTo(cx + 2, cy - 7);
    ctx.lineTo(cx + 2, cy + 7);
    ctx.lineTo(cx - 3, cy + 3);
    ctx.lineTo(cx - 7, cy + 3);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    if (muted) {
        ctx.moveTo(cx + 5, cy - 4);
        ctx.lineTo(cx + 12, cy + 4);
        ctx.moveTo(cx + 12, cy - 4);
        ctx.lineTo(cx + 5, cy + 4);
    } else {
        ctx.arc(cx + 2, cy, 5, -0.9, 0.9);
        ctx.moveTo(cx + 8.2, cy - 7.4);
        ctx.arc(cx + 2, cy, 9.5, -0.9, 0.9);
    }
    ctx.stroke();
    ctx.font = `bold 10px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(muted ? 'OFF · M' : 'ON · M', x + 36, y + 19);
}

export function drawHud(ctx, S) {
    teamBar(ctx, S, 0, 10);
    teamBar(ctx, S, 1, W - 230);
    if (S.phase === 'over') return;

    const f = S.active;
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
    windGauge(ctx, S);
    weaponBar(ctx, S, f);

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
        ctx.strokeText(label, W / 2, 96);
        ctx.fillStyle = TEAMS[f.team].color;
        ctx.fillText(label, W / 2, 96);
        ctx.globalAlpha = 1;
    }
}

function overlay(ctx) {
    ctx.fillStyle = 'rgba(15,23,42,0.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
}

// The last title row opens the customize screen; the rows above it are settings changed with left and right.
export const TITLE_ROWS = 5;

export function drawTitle(ctx, G) {
    overlay(ctx);
    ctx.font = `bold 58px ${FONT}`;
    ctx.fillStyle = '#fde047';
    ctx.fillText('TURF WAR', W / 2, 140);
    ctx.font = `16px ${FONT}`;
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText('Take turns. Walk, aim, and knock the other team off the map.', W / 2, 172);

    const rows = [
        `Mode: ${G.mode === 0 ? '1 Player vs CPU' : '2 Players, one keyboard'}`,
        `CPU level: ${G.mode === 0 ? LEVEL_NAMES[G.level] : 'not used'}`,
        `Team size: ${G.size} vs ${G.size}`,
        `Map: ${MAPS[G.map].name}`,
        'Customize names and hats',
    ];
    rows.forEach((label, i) => {
        const y = 222 + i * 40;
        const on = G.row === i;
        ctx.fillStyle = on ? '#38bdf8' : 'rgba(248,250,252,0.12)';
        ctx.fillRect(W / 2 - 170, y - 23, 340, 34);
        ctx.font = `bold 16px ${FONT}`;
        ctx.fillStyle = on ? '#0f172a' : '#f8fafc';
        ctx.fillText(on && i < TITLE_ROWS - 1 ? `◀  ${label}  ▶` : label, W / 2, y);
    });
    ctx.font = `14px ${FONT}`;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(G.row === TITLE_ROWS - 1 ? '↑↓ choose a row · ENTER or click to open'
        : '↑↓ choose a row · ←→ change it · ENTER or click to start', W / 2, 426);
    ctx.fillText('In a match: ←→ walk · ↑↓ aim · J jump · 1-9 or Q weapon · SPACE fire · ESC menu', W / 2, 450);
    ctx.fillText('M or the speaker button at the top turns sound on and off', W / 2, 474);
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
