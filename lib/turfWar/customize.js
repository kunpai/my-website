// Turf War: the customize screen, where each fighter gets a name and a hat. Choices are kept in localStorage.
import { W, H } from './terrain.js';
import { TEAMS, NAMES } from './sim.js';
import { makeFighter } from './physics.js';
import { drawFigure } from './figure.js';
import { HATS } from './hats.js';

const STORE_KEY = 'turfWarCustom';
const NAME_MAX = 8;
const NAME_CHAR = /^[A-Za-z0-9 _-]$/;
const NAME_OK = /^[A-Za-z0-9 _-]{1,8}$/;
// Letters offered when a name is spelled with the arrow keys or the touch buttons.
const WHEEL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const FONT = 'system-ui, sans-serif';

export const defaultCustom = () => ({ names: NAMES.map((row) => [...row]), hats: NAMES.map((row) => row.map(() => 0)) });

// Read saved choices, keeping only values that are still valid.
export function loadCustom() {
    const custom = defaultCustom();
    try {
        const raw = JSON.parse(window.localStorage.getItem(STORE_KEY) || 'null');
        custom.names.forEach((row, t) => row.forEach((_, i) => {
            const name = raw?.names?.[t]?.[i];
            const hat = raw?.hats?.[t]?.[i];
            if (typeof name === 'string' && NAME_OK.test(name)) custom.names[t][i] = name;
            if (Number.isInteger(hat) && hat >= 0 && hat < HATS.length) custom.hats[t][i] = hat;
        }));
    } catch (err) {
        // Storage is unavailable or holds something unreadable: play with the defaults.
    }
    return custom;
}

function saveCustom(custom) {
    try {
        window.localStorage.setItem(STORE_KEY, JSON.stringify(custom));
    } catch (err) {
        // Storage is unavailable: the choices still last until the page closes.
    }
}

// Rows run down the Blue team, then the Red team, then the Done button.
const slot = (G) => [Math.floor(G.cz.row / G.size), G.cz.row % G.size];

function commitName(G) {
    const [t, i] = slot(G);
    G.custom.names[t][i] = G.cz.buffer.trim() || NAMES[t][i];
    G.cz.editing = false;
    saveCustom(G.custom);
}

// Step the last letter of the name forwards or backwards through the wheel.
function spin(buffer, step) {
    if (!buffer) return WHEEL[0];
    const at = WHEEL.indexOf(buffer.slice(-1).toUpperCase());
    return buffer.slice(0, -1) + WHEEL[(Math.max(0, at) + step + WHEEL.length) % WHEEL.length];
}

// A key press while a name is being edited. Letters type directly; the arrows spell it without a keyboard.
// Returns true when the key was used.
export function typeName(G, key) {
    const z = G.cz;
    if (key === 'Enter') commitName(G);
    else if (key === 'Escape') z.editing = false;
    else if (key === 'Backspace' || key === 'ArrowLeft') z.buffer = z.buffer.slice(0, -1);
    else if (key === 'ArrowUp' || key === 'ArrowDown') z.buffer = spin(z.buffer, key === 'ArrowUp' ? 1 : -1);
    else if (key === 'ArrowRight') z.buffer = (z.buffer + WHEEL[0]).slice(0, NAME_MAX);
    else if (NAME_CHAR.test(key)) z.buffer = (z.buffer + key).slice(0, NAME_MAX);
    else return false;
    return true;
}

// One frame of menu input. hit(...keys) is true when any was pressed this frame. Returns true to leave.
export function tickCustomize(G, hit) {
    const z = G.cz;
    const done = G.size * 2;
    if (z.editing) {
        // Only the touch buttons reach here; a real keyboard is handled key by key in typeName.
        for (const [k, name] of [['arrowup', 'ArrowUp'], ['arrowdown', 'ArrowDown'], ['arrowleft', 'ArrowLeft'], ['arrowright', 'ArrowRight'], ['enter', 'Enter']]) {
            if (hit(k)) typeName(G, name);
        }
        return false;
    }
    if (hit('escape')) return true;
    const step = (hit('arrowdown', 's') ? 1 : 0) - (hit('arrowup', 'w') ? 1 : 0);
    z.row = (z.row + step + done + 1) % (done + 1);
    if (z.row === done) return hit('enter', ' ');
    if (hit('q')) z.row = (z.row + G.size) % done;
    const [t, i] = slot(G);
    const turn = (hit('arrowright', 'd') ? 1 : 0) - (hit('arrowleft', 'a') ? 1 : 0);
    if (turn) {
        G.custom.hats[t][i] = (G.custom.hats[t][i] + turn + HATS.length) % HATS.length;
        saveCustom(G.custom);
    }
    if (hit('enter')) {
        z.editing = true;
        z.buffer = G.custom.names[t][i];
    }
    return false;
}

function drawRow(ctx, G, faceImg, t, i) {
    const x = t === 0 ? 60 : 500;
    const top = 96 + i * 64;
    const on = G.cz.row === t * G.size + i;
    const typing = on && G.cz.editing;
    ctx.fillStyle = on ? 'rgba(56,189,248,0.22)' : 'rgba(248,250,252,0.07)';
    ctx.fillRect(x, top, 400, 58);
    if (on) {
        ctx.strokeStyle = TEAMS[t].color;
        ctx.lineWidth = 2;
        ctx.strokeRect(x, top, 400, 58);
    }
    const puppet = { ...makeFighter(t, '', 0, 0), facing: 1, hat: G.custom.hats[t][i] };
    ctx.save();
    ctx.translate(x + 36, top + 55);
    ctx.scale(0.78, 0.78);
    drawFigure(ctx, G.S, puppet, faceImg, false);
    ctx.restore();

    ctx.textAlign = 'left';
    ctx.font = `bold 17px ${FONT}`;
    if (typing) {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(x + 70, top + 14, 120, 30);
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x + 70, top + 14, 120, 30);
    }
    ctx.fillStyle = typing ? '#fde047' : '#f8fafc';
    const caret = typing && Date.now() % 800 < 400 ? '|' : '';
    ctx.fillText(typing ? G.cz.buffer + caret : G.custom.names[t][i], x + 78, top + 35);
    ctx.textAlign = 'center';
    ctx.font = `14px ${FONT}`;
    ctx.fillStyle = on && !typing ? '#f8fafc' : '#cbd5e1';
    const hat = HATS[G.custom.hats[t][i]];
    ctx.fillText(on && !typing ? `◀  ${hat}  ▶` : hat, x + 300, top + 34);
}

export function drawCustomize(ctx, G, faceImg) {
    ctx.fillStyle = 'rgba(15,23,42,0.94)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.font = `bold 32px ${FONT}`;
    ctx.fillStyle = '#fde047';
    ctx.fillText('CUSTOMIZE', W / 2, 46);
    TEAMS.forEach((team, t) => {
        ctx.textAlign = 'center';
        ctx.font = `bold 15px ${FONT}`;
        ctx.fillStyle = team.color;
        ctx.fillText(`${team.name} team`, (t === 0 ? 60 : 500) + 200, 84);
        for (let i = 0; i < G.size; i++) drawRow(ctx, G, faceImg, t, i);
    });
    const on = G.cz.row === G.size * 2;
    ctx.fillStyle = on ? '#38bdf8' : 'rgba(248,250,252,0.12)';
    ctx.fillRect(W / 2 - 70, 486, 140, 28);
    ctx.textAlign = 'center';
    ctx.font = `bold 14px ${FONT}`;
    ctx.fillStyle = on ? '#0f172a' : '#f8fafc';
    ctx.fillText('Done', W / 2, 505);
    ctx.font = `12px ${FONT}`;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(G.cz.editing ? 'Type, or ↑↓ change letter · → add · ← delete · ENTER save · ESC cancel'
        : '↑↓ fighter · ←→ hat · ENTER rename · Q other team · ESC back', W / 2, 532);
}
