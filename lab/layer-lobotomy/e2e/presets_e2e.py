# Usage: next dev -p 3007, then: uv run --with playwright python presets_e2e.py  (needs Google Chrome)
import re, time
from playwright.sync_api import sync_playwright, expect
import os, tempfile
BASE = os.environ.get("BASE", "http://127.0.0.1:3007")
PROFILE = os.environ.get("PROFILE") or tempfile.mkdtemp(prefix="ll-profile-")
SHOTS = os.environ.get("SHOTS") or tempfile.mkdtemp(prefix="ll-shots-")
EXPECT = {"Lose layer 0": "This is a question, and the answer is that the capital market",
          "Overthink the maths": "12 + 7 = 12 + 7 - 12",
          "Fruit salad": "Wallpaper pudding, potentiality, and potentiality"}
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(PROFILE, channel="chrome", headless=True, viewport={"width": 1280, "height": 900})
    pg = ctx.pages[0]
    pg.goto(BASE + "/projects/layer-lobotomy", wait_until="networkidle")
    pg.get_by_role("button", name=re.compile("Load model")).click()
    gen = pg.get_by_role("button", name="Generate"); expect(gen).to_be_visible(timeout=120000)
    panes = pg.locator("[aria-live=polite]")
    for name, want in EXPECT.items():
        pg.get_by_role("button", name=name).click(); gen.click(); expect(gen).to_be_enabled(timeout=120000)
        got = panes.nth(1).inner_text(); assert got.startswith(want), (name, got[:80]); print("PASS preset", name)
    # same prompt again with other gates: normal pane must come from cache (appears at once, not streamed)
    pg.get_by_role("button", name="Randomize").click()
    gen.click(); time.sleep(0.15)
    n = panes.nth(0).inner_text()
    assert n.startswith("Here are three fruits"), n[:60]
    expect(gen).to_be_enabled(timeout=120000); print("PASS normal output reused for the same prompt")
    pg.evaluate("document.documentElement.setAttribute('data-bs-theme', 'dark')"); time.sleep(0.3)
    pg.screenshot(path=f"{SHOTS}/4-dark.png", full_page=False)
    ctx.close()
