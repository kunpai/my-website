"""Gate settings explored in Phase 1 and the subset saved as fixtures."""
from __future__ import annotations

import random

from common import NUM_LAYERS

SEED = 1234
STEP = 0.05  # matches the page's slider step


def _round(x: float) -> float:
    return round(round(x / STEP) * STEP, 2)


def one_layer(i: int, g: float) -> list[float]:
    gates = [1.0] * NUM_LAYERS
    gates[i] = g
    return gates


def random_settings(n: int = 20, seed: int = SEED) -> list[tuple[str, list[float]]]:
    """First half: every layer uniform in [-1, 2]. Second half: 3 random layers perturbed."""
    rng = random.Random(seed)
    out = []
    for k in range(n):
        if k < n // 2:
            gates = [_round(rng.uniform(-1, 2)) for _ in range(NUM_LAYERS)]
            out.append((f"random-dense-{k}", gates))
        else:
            gates = [1.0] * NUM_LAYERS
            for i in rng.sample(range(NUM_LAYERS), 3):
                gates[i] = _round(rng.uniform(-1, 2))
            out.append((f"random-sparse-{k}", gates))
    return out


def all_settings() -> list[tuple[str, list[float]]]:
    """Baseline, each layer at 0 / 2 / -1, then 20 random settings."""
    out = [("baseline", [1.0] * NUM_LAYERS)]
    for g, name in ((0.0, "remove"), (2.0, "overdrive"), (-1.0, "invert")):
        out += [(f"L{i}-{name}", one_layer(i, g)) for i in range(NUM_LAYERS)]
    return out + random_settings()


FIXTURE_NAMES = ["baseline", "L3-remove", "L9-overdrive", "L14-invert", "random-dense-0", "random-sparse-10"]
