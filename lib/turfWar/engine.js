// Turf War: canvas setup, keyboard input, menus, and the main loop.
import { W, H, MAPS, renderTerrain } from './terrain.js';
import { createState, update, MAX_TEAM } from './sim.js';
import { drawWorld, makeBackdrop } from './draw.js';
import { drawHud, drawTitle, drawOver, drawMuteButton, TITLE_ROWS, LEVEL_NAMES, MUTE_BOX } from './hud.js';
import { createSound } from './sound.js';
import { loadCustom, tickCustomize, typeName, drawCustomize } from './customize.js';

export { W, H, MUTE_BOX };

const GAME_KEYS = new Set(['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'a', 'd', 'w', 's',
    'j', 'q', 'm', '1', '2', '3', '4', '5', '6', '7', '8', '9', ' ', 'shift', 'enter', 'escape']);

export function createGame(canvas, faceImg) {
    const ctx = canvas.getContext('2d');
    const terrainCanvas = document.createElement('canvas');
    terrainCanvas.width = W;
    terrainCanvas.height = H;
    const terrainCtx = terrainCanvas.getContext('2d');
    const backdrop = makeBackdrop();
    const keys = new Set();
    const pressed = new Set();
    const sound = createSound();
    const G = { screen: 'title', row: 0, mode: 0, level: 1, size: 3, map: 0, muted: false, S: null, custom: loadCustom(), cz: { row: 0, editing: false, buffer: '' } };

    const hit = (...ks) => ks.some((k) => pressed.has(k));
    const held = (...ks) => ks.some((k) => keys.has(k));
    // The title screen shows the selected map behind the menu.
    const toTitle = () => { G.screen = 'title'; G.S = createState(G.map, [true, true], G.size, G.custom); };
    toTitle();

    function readInput() {
        const picked = ['1', '2', '3', '4', '5', '6', '7', '8', '9'].findIndex((k) => pressed.has(k));
        const weapon = picked === -1 ? null : picked;
        return { left: held('arrowleft', 'a'), right: held('arrowright', 'd'), up: held('arrowup', 'w'),
            down: held('arrowdown', 's'), fire: held(' ') || hit(' '), jump: hit('j', 'shift'), cycle: hit('q'), weapon };
    }

    function tick(dt) {
        if (hit('m')) G.muted = sound.toggle();
        if (G.screen !== 'play' && hit('arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd', 'enter')) sound.play('menu');
        if (G.screen === 'custom') {
            if (tickCustomize(G, hit)) toTitle();
            return;
        }
        if (G.screen === 'title') {
            const rowStep = (hit('arrowdown', 's') ? 1 : 0) - (hit('arrowup', 'w') ? 1 : 0);
            G.row = (G.row + rowStep + TITLE_ROWS) % TITLE_ROWS;
            const step = (hit('arrowright', 'd') ? 1 : 0) - (hit('arrowleft', 'a') ? 1 : 0);
            if (step) {
                if (G.row === 0) G.mode = 1 - G.mode;
                if (G.row === 1) G.level = (G.level + step + LEVEL_NAMES.length) % LEVEL_NAMES.length;
                if (G.row === 2) G.size = ((G.size - 1 + step + MAX_TEAM) % MAX_TEAM) + 1;
                if (G.row === 3) G.map = (G.map + step + MAPS.length) % MAPS.length;
                toTitle();
            }
            if (!hit('enter', ' ')) return;
            if (G.row === TITLE_ROWS - 1) {
                G.screen = 'custom';
                G.cz = { row: 0, editing: false, buffer: '' };
            } else {
                G.S = createState(G.map, [false, G.mode === 0], G.size, G.custom, G.level);
                G.screen = 'play';
            }
            return;
        }
        if (hit('escape') || (G.S.phase === 'over' && hit('enter'))) { toTitle(); return; }
        update(G.S, dt, readInput());
        for (const name of new Set(G.S.sounds)) sound.play(name);
        G.S.sounds.length = 0;
    }

    function render() {
        paint();
        drawMuteButton(ctx, G.muted);
    }

    function paint() {
        const S = G.S;
        if (S.T.dirty) renderTerrain(S.T, terrainCtx);
        drawWorld(ctx, S, faceImg, terrainCanvas, backdrop);
        if (G.screen === 'title') { drawTitle(ctx, G); return; }
        if (G.screen === 'custom') { drawCustomize(ctx, G, faceImg); return; }
        drawHud(ctx, S);
        if (S.phase === 'over') drawOver(ctx, S);
    }

    let last = performance.now();
    let raf = 0;
    function frame(now) {
        const dt = Math.min(0.033, (now - last) / 1000);
        last = now;
        tick(dt);
        render();
        pressed.clear();
        raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);

    function setKey(key, down) {
        if (down) {
            sound.unlock();
            if (!keys.has(key)) pressed.add(key);
            keys.add(key);
        } else {
            keys.delete(key);
        }
    }
    const typing = (ev) => ['INPUT', 'TEXTAREA', 'SELECT'].includes(ev.target.tagName);
    const onDown = (ev) => {
        const key = ev.key.toLowerCase();
        if (typing(ev) || ev.metaKey || ev.ctrlKey) return;
        // While a name is being typed, keys go to the name field instead of the game.
        if (G.screen === 'custom' && G.cz.editing) {
            // A held ENTER repeats; without this the press that opens the field would also close it.
            if (!(ev.repeat && ev.key === 'Enter') && typeName(G, ev.key)) ev.preventDefault();
            return;
        }
        if (!GAME_KEYS.has(key)) return;
        ev.preventDefault();
        setKey(key, true);
    };
    const onUp = (ev) => setKey(ev.key.toLowerCase(), false);
    const onBlur = () => keys.clear();
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);

    return {
        state: G,
        setKey,
        destroy() {
            cancelAnimationFrame(raf);
            sound.close();
            window.removeEventListener('keydown', onDown);
            window.removeEventListener('keyup', onUp);
            window.removeEventListener('blur', onBlur);
        },
    };
}
