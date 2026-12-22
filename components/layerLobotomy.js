import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    GLOBAL_LAYERS, G_MAX, G_MIN, MAX_NEW_TOKENS, NUM_LAYERS, STEP,
    clampGate, describeGate, isIdentity, ones, randomGates,
} from '@/lib/layerLobotomy/gates';
import { decodeHash, encodeHash } from '@/lib/layerLobotomy/hash';
import { PRESETS } from '@/lib/layerLobotomy/presets';
import { DOWNLOAD_MB, LobotomyClient, isModelCached } from '@/lib/layerLobotomy/client';
import { unsupportedReason } from '@/lib/layerLobotomy/support';

const HF_REPO = 'https://huggingface.co/guineapig/gemma-3-270m-it-layer-lobotomy-GGUF';

const UNSUPPORTED = {
    mobile: `Layer Lobotomy runs on desktop and laptop browsers only. It downloads a ${DOWNLOAD_MB} MB model and needs about 400 MB of memory while it runs, which phones and tablets can't reliably provide. Open this page on a computer to try it.`,
    simd: 'This browser does not support WebAssembly SIMD, which the model needs. Try a current version of Chrome, Edge, Firefox or Safari.',
    old: 'This browser is missing Web Workers or DecompressionStream, which the page needs. Try a current version of Chrome, Edge, Firefox or Safari.',
};

const gateColor = (g) => (g === 1 ? 'text-body-secondary' : g < 0 ? 'text-danger' : g > 1 ? 'text-warning-emphasis' : 'text-primary');

function GateSlider({ layer, value, onChange }) {
    const id = `gate-${layer}`;
    const label = describeGate(value);
    return (
        <div className="col-12 col-md-6 col-lg-4 mb-2">
            <div className="d-flex justify-content-between small">
                <label htmlFor={id} className="fw-semibold mb-0">
                    Layer {layer}
                    {GLOBAL_LAYERS.has(layer) && <span className="text-body-secondary fw-normal" title="Full-attention layer: sees the whole context"> · global</span>}
                </label>
                <span className={gateColor(value)} aria-hidden="true">
                    {value.toFixed(2)} {label !== 'normal' && label}
                </span>
            </div>
            <input
                id={id}
                type="range"
                className="form-range"
                min={G_MIN}
                max={G_MAX}
                step={STEP}
                value={value}
                aria-valuetext={`${value.toFixed(2)}, ${label}`}
                onChange={(e) => onChange(layer, clampGate(e.target.value))}
            />
        </div>
    );
}

function OutputPane({ title, subtitle, text, live }) {
    return (
        <div className="col-12 col-md-6 mb-3">
            <div className="border rounded-3 p-3 h-100 bg-body-tertiary">
                <h2 className="h6 mb-1">{title}</h2>
                <div className="small text-body-secondary mb-2">{subtitle}</div>
                <div aria-live="polite" style={{ whiteSpace: 'pre-wrap', minHeight: '8rem', fontFamily: 'var(--bs-font-monospace)', fontSize: '0.9rem' }}>
                    {text}
                    {live && <span className="text-body-secondary">▍</span>}
                </div>
            </div>
        </div>
    );
}

export default function LayerLobotomy() {
    const [support, setSupport] = useState(undefined); // undefined until checked on the client
    const [status, setStatus] = useState('idle'); // idle | loading | ready | generating | error
    const [progress, setProgress] = useState(null);
    const [cached, setCached] = useState(false);
    const [error, setError] = useState('');
    const [prompt, setPrompt] = useState(PRESETS[0].prompt);
    const [gates, setGates] = useState(PRESETS[0].gates);
    const [normal, setNormal] = useState('');
    const [broken, setBroken] = useState('');
    const [live, setLive] = useState(null); // 'normal' | 'broken' | null
    const [note, setNote] = useState('');
    const [copied, setCopied] = useState(false);
    const client = useRef(null);
    const normalCache = useRef(new Map());
    const stopping = useRef(false);

    useEffect(() => {
        setSupport(unsupportedReason());
        isModelCached().then(setCached);
        const fromHash = () => {
            const h = decodeHash(window.location.hash);
            if (h.gates) setGates(h.gates);
            if (h.prompt) setPrompt(h.prompt);
        };
        fromHash();
        window.addEventListener('hashchange', fromHash);
        return () => {
            window.removeEventListener('hashchange', fromHash);
            client.current?.terminate();
        };
    }, []);

    const load = async () => {
        setStatus('loading');
        setError('');
        client.current = new LobotomyClient({
            onError: (e) => { setError(e.message); setStatus('error'); },
        });
        try {
            await client.current.load(setProgress);
            setCached(true);
            setStatus('ready');
        } catch (e) {
            setError(e.message);
            setStatus('error');
        }
    };

    const generate = async () => {
        const c = client.current;
        const p = prompt.trim();
        if (!c || !p) return;
        stopping.current = false;
        setStatus('generating');
        setNote('');
        setBroken('');
        const g = [...gates];
        try {
            let base = normalCache.current.get(p);
            if (base === undefined) {
                setNormal('');
                setLive('normal');
                const r = await c.generate({ prompt: p, gates: ones(), maxNew: MAX_NEW_TOKENS, onToken: (t) => setNormal((s) => s + t) });
                if (r.stopped) return;
                base = r.text;
                normalCache.current.set(p, base);
            } else {
                setNormal(base);
            }
            if (stopping.current) return;
            if (isIdentity(g)) {
                setBroken(base);
                setNote('Every gate is at 1, so this is the unmodified model and the output is identical.');
                return;
            }
            setLive('broken');
            await c.generate({ prompt: p, gates: g, maxNew: MAX_NEW_TOKENS, onToken: (t) => setBroken((s) => s + t) });
        } catch (e) {
            setNote(e.message.includes('prompt is') ? `Prompt too long: ${e.message}` : e.message);
        } finally {
            setLive(null);
            setStatus((s) => (s === 'generating' ? 'ready' : s));
        }
    };

    const stop = () => {
        stopping.current = true;
        client.current?.stop();
    };

    const setGate = useCallback((layer, v) => setGates((g) => g.map((x, i) => (i === layer ? v : x))), []);

    const copyLink = async () => {
        const hash = encodeHash({ gates, prompt: prompt.trim() });
        window.history.replaceState(null, '', hash);
        const url = window.location.href;
        try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } catch {
            window.prompt('Copy this link:', url);
        }
    };

    const busy = status === 'generating';
    const ready = status === 'ready' || busy;
    const changed = gates.filter((g) => g !== 1).length;

    return (
        <div className="container py-4" style={{ maxWidth: 1100 }}>
            <h1 className="main-text-regular mb-2">Layer Lobotomy</h1>
            <p className="mb-2">
                Break a small language model one layer at a time. Gemma 3 270M has {NUM_LAYERS} transformer
                layers, and each slider below gates one of them: after layer <em>i</em>, the hidden state
                becomes <code>h + g·(layer(h) − h)</code>. At <strong>0</strong> the layer is removed, <strong>1</strong> is
                normal, <strong>2</strong> doubles its effect and <strong>−1</strong> runs it backwards.
            </p>
            <p className="text-body-secondary small mb-4">
                The model runs entirely in your browser (Rust compiled to WebAssembly, one CPU thread). Nothing you type leaves this page.
            </p>

            {support === undefined && <p className="text-body-secondary">Checking your browser…</p>}

            {support && (
                <div className="alert alert-secondary" role="status">
                    <strong>Not available on this device.</strong> {UNSUPPORTED[support]}
                </div>
            )}

            {support === null && !ready && (
                <div className="border rounded-3 p-3 mb-4">
                    <button type="button" className="btn btn-dark" onClick={load} disabled={status === 'loading'}>
                        {status === 'loading' ? 'Loading…' : cached ? 'Load model (cached)' : `Load model (${DOWNLOAD_MB} MB download)`}
                    </button>
                    <div className="small text-body-secondary mt-2">
                        Downloaded once from Hugging Face, then kept in your browser&apos;s cache. Needs about 400 MB of memory.
                    </div>
                    {status === 'loading' && progress && (
                        <div className="mt-3">
                            <div className="progress" role="progressbar" aria-label="Model download" aria-valuenow={Math.round((100 * progress.loaded) / progress.total)} aria-valuemin={0} aria-valuemax={100}>
                                <div className="progress-bar bg-dark" style={{ width: `${(100 * progress.loaded) / progress.total}%` }} />
                            </div>
                            <div className="small mt-1">
                                {progress.phase === 'init'
                                    ? 'Starting the model…'
                                    : `${(progress.loaded / 1e6).toFixed(0)} / ${(progress.total / 1e6).toFixed(0)} MB`}
                            </div>
                        </div>
                    )}
                    {status === 'error' && <div className="alert alert-danger mt-3 mb-0">Could not load the model: {error}</div>}
                </div>
            )}

            {support === null && ready && (
                <>
                    <div className="mb-3">
                        <label htmlFor="ll-prompt" className="form-label fw-semibold">Prompt</label>
                        <textarea id="ll-prompt" className="form-control" rows={2} maxLength={600} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
                        <div className="d-flex flex-wrap gap-2 mt-2" role="group" aria-label="Presets">
                            {PRESETS.map((p) => (
                                <button key={p.id} type="button" className="btn btn-sm btn-outline-secondary" disabled={busy}
                                    onClick={() => { setPrompt(p.prompt); setGates([...p.gates]); }}>
                                    {p.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="d-flex flex-wrap gap-2 mb-3">
                        <button type="button" className="btn btn-dark" onClick={generate} disabled={busy || !prompt.trim()}>Generate</button>
                        <button type="button" className="btn btn-outline-secondary" onClick={stop} disabled={!busy}>Stop</button>
                        <button type="button" className="btn btn-outline-secondary" onClick={() => setGates(randomGates())}>Randomize</button>
                        <button type="button" className="btn btn-outline-secondary" onClick={() => setGates(ones())}>Reset</button>
                        <button type="button" className="btn btn-outline-secondary" onClick={copyLink}>{copied ? 'Link copied' : 'Copy link'}</button>
                    </div>

                    <div className="row">
                        <OutputPane title="Normal" subtitle="All gates at 1" text={normal} live={live === 'normal'} />
                        <OutputPane title="Lobotomized" subtitle={changed ? `${changed} layer${changed > 1 ? 's' : ''} changed` : 'No layers changed'} text={broken} live={live === 'broken'} />
                    </div>
                    {note && <p className="small text-body-secondary">{note}</p>}

                    <fieldset className="border rounded-3 p-3 mb-4">
                        <legend className="float-none w-auto px-2 h6 mb-0">Gates (−1 to 2)</legend>
                        <div className="row mt-2">
                            {gates.map((g, i) => <GateSlider key={i} layer={i} value={g} onChange={setGate} />)}
                        </div>
                    </fieldset>
                </>
            )}

            <p className="small text-body-secondary mt-4">
                Greedy decoding, up to {MAX_NEW_TOKENS} tokens. Weights: <a href={HF_REPO} target="_blank" rel="noopener noreferrer">gemma-3-270m-it, Q8_0 GGUF</a> (converted and quantized from Google&apos;s release).
                Gemma is provided under and subject to the <a href="https://gemma.ai/resources/terms" target="_blank" rel="noopener noreferrer">Gemma Terms of Use</a>;
                use is subject to the <a href="https://gemma.ai/resources/prohibited-use" target="_blank" rel="noopener noreferrer">Gemma Prohibited Use Policy</a>.
            </p>
        </div>
    );
}
