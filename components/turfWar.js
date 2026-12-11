import React, { useEffect, useRef, useState } from 'react';
import 'bootstrap/dist/css/bootstrap.min.css';
import { createGame, W, H, MUTE_BOX } from '@/lib/turfWar/engine';

const TOUCH = [
    { key: 'arrowleft', label: '◀' },
    { key: 'arrowright', label: '▶' },
    { key: 'arrowup', label: '▲' },
    { key: 'arrowdown', label: '▼' },
    { key: 'j', label: 'JUMP' },
    { key: 'q', label: 'WEAPON' },
    { key: ' ', label: 'FIRE' },
    { key: 'enter', label: 'START' },
];

const btn = {
    flex: '1 1 22%',
    minWidth: 0,
    padding: '14px 0',
    border: '1px solid #38bdf8',
    borderRadius: 10,
    background: '#0f172a',
    color: '#f8fafc',
    fontWeight: 700,
    touchAction: 'none',
    userSelect: 'none',
};

export default function TurfWar() {
    const canvasRef = useRef(null);
    const gameRef = useRef(null);
    const [touch, setTouch] = useState(false);

    useEffect(() => {
        const img = new Image();
        img.src = '/images/game/hero-face.png';
        gameRef.current = createGame(canvasRef.current, img);
        if (process.env.NODE_ENV !== 'production') window.__turfWar = gameRef.current;
        setTouch(window.matchMedia('(pointer: coarse)').matches);
        return () => gameRef.current && gameRef.current.destroy();
    }, []);

    const press = (key, down) => (ev) => {
        ev.preventDefault();
        if (gameRef.current) gameRef.current.setKey(key, down);
    };

    // A click or tap on the canvas starts or continues, except on the sound button, which toggles mute.
    const canvasDown = (ev) => {
        const r = ev.currentTarget.getBoundingClientRect();
        const x = ((ev.clientX - r.left) * W) / r.width;
        const y = ((ev.clientY - r.top) * H) / r.height;
        const onMute = x >= MUTE_BOX.x && x <= MUTE_BOX.x + MUTE_BOX.w && y >= MUTE_BOX.y && y <= MUTE_BOX.y + MUTE_BOX.h;
        press(onMute ? 'm' : 'enter', true)(ev);
    };
    const canvasUp = (ev) => {
        press('m', false)(ev);
        press('enter', false)(ev);
    };

    return (
        <div className="container py-4" style={{ maxWidth: W + 32 }}>
            <h1 className="main-text-regular text-center mb-1">Turf War</h1>
            <p className="text-center text-muted mb-3">
                A turn-based stick-figure skirmish. Walk into position, then lob a grenade, take a shot, or boot someone off a ledge.
            </p>
            <canvas
                ref={canvasRef}
                width={W}
                height={H}
                onPointerDown={canvasDown}
                onPointerUp={canvasUp}
                onPointerLeave={canvasUp}
                style={{ width: '100%', height: 'auto', display: 'block', borderRadius: 12, background: '#38bdf8', boxShadow: '0 0 30px rgba(56,189,248,0.25)' }}
                aria-label="Turf War game canvas"
            />
            {touch && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
                    {TOUCH.map((b) => (
                        <button
                            key={b.label}
                            type="button"
                            style={{ ...btn, fontSize: b.label.length > 2 ? 12 : 16 }}
                            onPointerDown={press(b.key, true)}
                            onPointerUp={press(b.key, false)}
                            onPointerLeave={press(b.key, false)}
                            onPointerCancel={press(b.key, false)}
                        >
                            {b.label}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
