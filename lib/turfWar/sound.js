// Turf War: sound effects, synthesised with the Web Audio API so the game ships no audio files.
export function createSound() {
    let ac = null;
    let out = null;
    let muted = false;

    // Browsers only allow audio after a key press or tap, so this is called from the input handlers.
    function unlock() {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        if (!ac) {
            ac = new AC();
            out = ac.createGain();
            out.gain.value = 0.5;
            out.connect(ac.destination);
        }
        if (ac.state === 'suspended') ac.resume();
    }

    function envelope(vol, dur, at) {
        const g = ac.createGain();
        g.gain.setValueAtTime(vol, at);
        g.gain.exponentialRampToValueAtTime(0.001, at + dur);
        g.connect(out);
        return g;
    }

    // A pitched voice sliding from f0 to f1 Hz.
    function tone(type, f0, f1, dur, vol, delay = 0) {
        const at = ac.currentTime + delay;
        const osc = ac.createOscillator();
        osc.type = type;
        osc.frequency.setValueAtTime(f0, at);
        osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), at + dur);
        osc.connect(envelope(vol, dur, at));
        osc.start(at);
        osc.stop(at + dur + 0.02);
    }

    // Filtered white noise, with the filter sweeping from f0 to f1 Hz.
    function noise(kind, f0, f1, dur, vol, delay = 0) {
        const at = ac.currentTime + delay;
        const buf = ac.createBuffer(1, Math.ceil(ac.sampleRate * dur), ac.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        const src = ac.createBufferSource();
        src.buffer = buf;
        const filter = ac.createBiquadFilter();
        filter.type = kind;
        filter.frequency.setValueAtTime(f0, at);
        filter.frequency.exponentialRampToValueAtTime(Math.max(20, f1), at + dur);
        src.connect(filter);
        filter.connect(envelope(vol, dur, at));
        src.start(at);
    }

    const SOUNDS = {
        boom: () => { noise('lowpass', 1400, 50, 0.8, 1); tone('sine', 120, 28, 0.55, 0.9); },
        shot: () => { noise('highpass', 900, 2600, 0.12, 0.7); tone('square', 260, 70, 0.1, 0.3); },
        shotgun: () => { noise('lowpass', 3200, 240, 0.3, 1); tone('square', 150, 45, 0.18, 0.4); },
        throw: () => noise('bandpass', 500, 1700, 0.18, 0.3),
        rocket: () => { noise('bandpass', 380, 1500, 0.5, 0.6); tone('sawtooth', 110, 240, 0.35, 0.15); },
        kick: () => { tone('sine', 190, 55, 0.14, 0.9); noise('lowpass', 900, 200, 0.08, 0.5); },
        splash: () => noise('bandpass', 1500, 350, 0.45, 0.6),
        ko: () => tone('triangle', 420, 90, 0.5, 0.4),
        beep: () => { tone('square', 1250, 1250, 0.07, 0.22); tone('square', 1250, 1250, 0.07, 0.22, 0.14); },
        clang: () => { tone('triangle', 640, 610, 0.5, 0.4); tone('square', 1510, 1480, 0.22, 0.1); noise('highpass', 3000, 5000, 0.05, 0.4); },
        thud: () => tone('sine', 130, 50, 0.12, 0.6),
        jump: () => tone('sine', 280, 540, 0.12, 0.2),
        turn: () => { tone('sine', 660, 660, 0.12, 0.2); tone('sine', 880, 880, 0.18, 0.2, 0.1); },
        win: () => [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, 0.28, 0.35, i * 0.13)),
        pickup: () => { tone('sine', 700, 1050, 0.1, 0.3); tone('sine', 1050, 1500, 0.14, 0.3, 0.09); },
        drop: () => tone('sine', 900, 420, 0.4, 0.15),
        teleport: () => { tone('sine', 300, 1900, 0.3, 0.28); noise('bandpass', 700, 4200, 0.3, 0.2); },
        strike: () => tone('sine', 1700, 380, 1, 0.22),
        deny: () => tone('square', 170, 130, 0.14, 0.2),
        menu: () => tone('sine', 520, 520, 0.04, 0.12),
    };

    return {
        unlock,
        play(name) {
            if (muted || !ac || ac.state !== 'running' || !SOUNDS[name]) return;
            SOUNDS[name]();
        },
        // Flip mute and return the new state.
        toggle() {
            muted = !muted;
            return muted;
        },
        close() {
            if (ac) ac.close();
        },
    };
}
