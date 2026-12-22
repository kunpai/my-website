"""Run every prompt under every gate setting; write outputs/grid.json, grid.html and fixtures."""
from __future__ import annotations

import html
import json
import logging
import time
from pathlib import Path

from common import MAX_NEW_TOKENS, MODEL_ID, PROMPTS, encode, generate, load
from gates import Gates
from settings import FIXTURE_NAMES, all_settings

logger = logging.getLogger(__name__)
HERE = Path(__file__).parent
OUT = HERE / "outputs"
FIX = HERE / "fixtures"


def run() -> dict:
    tok, model = load()
    eos = model.generation_config.eos_token_id
    inputs = [encode(tok, p) for p in PROMPTS]
    rows = []
    t0 = time.time()
    for name, gates in all_settings():
        with Gates(model, gates):
            ids = [generate(model, tok, x) for x in inputs]
        rows.append({"name": name, "gates": gates, "ids": ids,
                     "text": [tok.decode(i, skip_special_tokens=True) for i in ids]})
        logger.info("%-18s %.0fs", name, time.time() - t0)
    return {"model": MODEL_ID, "dtype": "float32", "max_new_tokens": MAX_NEW_TOKENS,
            "eos_token_ids": eos, "prompts": PROMPTS, "input_ids": inputs, "rows": rows}


def write_fixtures(data: dict) -> None:
    FIX.mkdir(exist_ok=True)
    by_name = {r["name"]: r for r in data["rows"]}
    for name in FIXTURE_NAMES:
        r = by_name[name]
        fx = {k: data[k] for k in ("model", "dtype", "max_new_tokens", "eos_token_ids", "prompts", "input_ids")}
        fx.update(name=name, gates=r["gates"], output_ids=r["ids"])
        (FIX / f"{name}.json").write_text(json.dumps(fx, indent=1))


def _gates_str(g: list[float]) -> str:
    return " ".join(f"{x:g}" for x in g)


def write_html(data: dict) -> None:
    base = data["rows"][0]["text"]
    head = "".join(f"<th>{html.escape(p)}</th>" for p in data["prompts"])
    body = []
    for r in data["rows"]:
        cells = []
        for j, t in enumerate(r["text"]):
            same = r["name"] != "baseline" and t == base[j]
            cls = "same" if same else ("base" if r["name"] == "baseline" else "")
            cells.append(f'<td class="{cls}">{html.escape(t) or "<i>(empty)</i>"}</td>')
        changed = sum(t != base[j] for j, t in enumerate(r["text"]))
        label = (f'<th class="row"><b>{r["name"]}</b><br><code>{_gates_str(r["gates"])}</code>'
                 f'<br><small>{changed}/8 changed</small></th>')
        body.append(f'<tr data-changed="{changed}">{label}{"".join(cells)}</tr>')
    page = f"""<!DOCTYPE html><html><head><meta charset="utf-8"><title>Layer Lobotomy: Phase 1 grid</title>
<style>
body{{font:13px/1.35 system-ui,sans-serif;margin:0;background:#0b0d12;color:#e5e7eb}}
header{{padding:12px 16px}} h1{{margin:0 0 4px;font-size:18px}}
table{{border-collapse:collapse}} th,td{{border:1px solid #273042;padding:6px 8px;vertical-align:top}}
thead th{{position:sticky;top:0;background:#151a24;z-index:2;min-width:220px;max-width:280px}}
th.row{{position:sticky;left:0;background:#151a24;text-align:left;min-width:170px;z-index:1}}
code{{font-size:10px;color:#94a3b8;word-break:break-all}}
td{{white-space:pre-wrap;max-width:280px}} td.same{{color:#4b5563}} td.base{{background:#10261a}}
body.hide tr[data-changed="0"]{{display:none}}
</style></head><body>
<header><h1>Layer Lobotomy: Phase 1</h1>
{data["model"]}, float32, greedy decoding, {data["max_new_tokens"]} new tokens. Gate rule: h + g·(layer(h) − h).
Grey cells are identical to the baseline (green row).
<label><input type="checkbox" onchange="document.body.classList.toggle('hide',this.checked)"> hide rows with no change</label>
</header>
<table><thead><tr><th class="row">setting / gates L0…L17</th>{head}</tr></thead><tbody>{"".join(body)}</tbody></table>
</body></html>"""
    (OUT / "grid.html").write_text(page)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    OUT.mkdir(exist_ok=True)
    data = run()
    (OUT / "grid.json").write_text(json.dumps(data))
    write_html(data)
    write_fixtures(data)
    logger.info("wrote %s and %d fixtures", OUT / "grid.html", len(FIXTURE_NAMES))


if __name__ == "__main__":
    main()
