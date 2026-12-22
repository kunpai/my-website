# Usage: next dev -p 3007, then: uv run --with playwright python e2e.py  (needs Google Chrome)
import re, sys, time
from playwright.sync_api import sync_playwright, expect

import os, tempfile
BASE = os.environ.get("BASE", "http://127.0.0.1:3007")
PROFILE = os.environ.get("PROFILE") or tempfile.mkdtemp(prefix="ll-profile-")
SHOTS = os.environ.get("SHOTS") or tempfile.mkdtemp(prefix="ll-shots-")
ok = lambda m: print("PASS", m, flush=True)

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", headless=True)  # for the device-emulation contexts
    # persistent profile = a normal browser window (incognito-like contexts refuse a 285 MB cache entry)
    ctx = p.chromium.launch_persistent_context(PROFILE,
                                               channel="chrome", headless=True, viewport={"width": 1280, "height": 900})
    pg = ctx.pages[0] if ctx.pages else ctx.new_page()
    reqs = []
    pg.on("request", lambda r: reqs.append(r.url))
    pg.on("pageerror", lambda e: print("PAGEERROR", e, flush=True))

    # 0. other page: homepage must not touch the model
    resp = pg.goto(BASE + "/", wait_until="networkidle")
    bad = [u for u in reqs if "lobotomy-wasm" in u or "huggingface" in u or u.endswith(".wasm")]
    assert not bad, bad
    ok("homepage loads no WASM, worker or weights")

    # 1. page, before click
    reqs.clear()
    resp = pg.goto(BASE + "/projects/layer-lobotomy", wait_until="networkidle")
    h = {k.lower(): v for k, v in resp.headers.items()}
    assert "cross-origin-opener-policy" not in h and "cross-origin-embedder-policy" not in h
    ok("no COOP/COEP headers")
    btn = pg.get_by_role("button", name=re.compile(r"Load model"))
    expect(btn).to_be_visible()
    assert not [u for u in reqs if "huggingface" in u or u.endswith(".wasm")], "downloaded before click"
    ok("nothing downloaded before click; button: " + btn.inner_text())
    pg.screenshot(path=f"{SHOTS}/1-before-load.png", full_page=True)

    # 2. load
    t = time.time()
    btn.click()
    expect(pg.get_by_role("button", name="Generate")).to_be_visible(timeout=300000)
    ok(f"model loaded in {time.time() - t:.1f}s (download + init)")

    # 3. preset + generate
    pg.get_by_role("button", name="Penguin brain").click()
    assert pg.locator("#ll-prompt").input_value() == "Give me a fun fact about penguins."
    assert pg.locator("#gate-13").input_value() == "0"
    gen = pg.get_by_role("button", name="Generate")
    t = time.time(); gen.click()
    expect(gen).to_be_enabled(timeout=120000)
    panes = pg.locator("[aria-live=polite]")
    normal, broken = panes.nth(0).inner_text(), panes.nth(1).inner_text()
    print("  normal:", repr(normal[:100])); print("  broken:", repr(broken[:100]))
    assert broken.startswith("Pengip penguins are penguins with penguin-like bebygd"), broken[:80]
    ok(f"preset output matches native Q8_0 run ({time.time() - t:.1f}s for both panes)")
    pg.screenshot(path=f"{SHOTS}/2-generated.png", full_page=True)

    # 4. keyboard slider
    s = pg.locator("#gate-3"); s.focus(); pg.keyboard.press("ArrowLeft"); pg.keyboard.press("ArrowLeft")
    assert s.input_value() == "0.9", s.input_value()
    assert s.get_attribute("aria-valuetext") == "0.90, dimmed"
    pg.keyboard.press("Home"); assert s.input_value() == "-1"
    pg.keyboard.press("End"); assert s.input_value() == "2"
    ok("slider works by keyboard (arrows, Home, End) with aria-valuetext")
    pg.get_by_role("button", name="Reset").click()
    assert all(pg.locator(f"#gate-{i}").input_value() == "1" for i in range(18))
    ok("Reset sets all gates to 1")

    # 5. normal output cached per prompt; stop mid-generation
    pg.locator("#ll-prompt").fill("Tell me a short story about a cat who learns to fly.")
    pg.get_by_role("button", name="Randomize").click()
    changed = sum(pg.locator(f"#gate-{i}").input_value() != "1" for i in range(18))
    assert 2 <= changed <= 4, changed
    ok(f"Randomize changed {changed} layers")
    gen.click(); time.sleep(0.6)
    pg.get_by_role("button", name="Stop").click()
    expect(gen).to_be_enabled(timeout=10000)
    partial = panes.nth(0).inner_text()
    assert 0 < len(partial) and len(panes.nth(1).inner_text()) == 0, (len(partial),)
    ok(f"Stop halts generation ({len(partial)} chars in normal pane, broken pane empty)")

    # 6. copy link -> hash -> reload restores state; model served from cache
    ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=BASE)
    pg.get_by_role("button", name="Penguin brain").click()
    pg.get_by_role("button", name="Copy link").click()
    expect(pg.get_by_role("button", name="Link copied")).to_be_visible()
    url = pg.evaluate("navigator.clipboard.readText()")
    assert "#g=1,1,1,1,1,1,1,1,1,1,1,1,1,0," in url and "p=Give%20me%20a%20fun%20fact" in url, url
    ok("Copy link: " + url[len(BASE):][:90] + "...")
    reqs.clear()
    pg.goto(BASE + "/"); pg.goto(url, wait_until="networkidle")
    lb = pg.get_by_role("button", name=re.compile(r"Load model"))
    assert "cached" in lb.inner_text(), lb.inner_text()
    t = time.time(); lb.click()
    expect(pg.get_by_role("button", name="Generate")).to_be_visible(timeout=120000)
    hf = [u for u in reqs if "huggingface" in u or "hf.co" in u]
    assert not hf, hf
    assert pg.locator("#gate-13").input_value() == "0" and pg.locator("#ll-prompt").input_value().startswith("Give me a fun fact")
    ok(f"reload from link restores gates and prompt; model loaded from cache in {time.time() - t:.1f}s with no network")
    ctx.close()

    # 7. phone / tablet: blocked with a message, nothing downloaded
    for dev in ["iPhone 15", "iPad Pro 11", "Pixel 7"]:
        mctx = b.new_context(**p.devices[dev])
        mp = mctx.new_page(); mreqs = []
        mp.on("request", lambda r: mreqs.append(r.url))
        mp.goto(BASE + "/projects/layer-lobotomy", wait_until="networkidle")
        expect(mp.get_by_text("Not available on this device.")).to_be_visible()
        assert mp.get_by_role("button", name=re.compile("Load model")).count() == 0
        assert not [u for u in mreqs if "huggingface" in u or u.endswith(".wasm")]
        if dev == "iPhone 15": mp.screenshot(path=f"{SHOTS}/3-iphone.png", full_page=True)
        mctx.close()
    ok("iPhone, iPad and Pixel get the unsupported message and download nothing")
    b.close()
print("ALL PASS")
