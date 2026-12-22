"""Per-layer residual gates: h_out = h + g * (layer(h) - h).

g = 0 removes a layer, 1 is the stock model, 2 overdrives, -1 inverts.
When g == 1 the layer output is returned untouched: in float32,
h + 1 * (y - h) differs from y by up to ~6e-5 on Gemma 3 270M, which is
enough to flip a greedy token later on. The Rust port uses the same rule.
"""
from __future__ import annotations

from collections.abc import Sequence

import torch

G_MIN, G_MAX = -1.0, 2.0


def gate(h: torch.Tensor, y: torch.Tensor, g: float) -> torch.Tensor:
    """Blend a layer's input h and output y with gate g."""
    if g == 1.0:
        return y
    return h + g * (y - h)


class Gates:
    """Context manager that installs one gate per decoder layer.

    Handles layers that return either a tensor or a tuple whose first
    element is the hidden state.
    """

    def __init__(self, model: torch.nn.Module, gates: Sequence[float]):
        layers = model.model.layers
        if len(gates) != len(layers):
            raise ValueError(f"need {len(layers)} gates, got {len(gates)}")
        bad = [g for g in gates if not G_MIN <= g <= G_MAX]
        if bad:
            raise ValueError(f"gates must be in [{G_MIN}, {G_MAX}], got {bad}")
        self._layers = layers
        self._gates = [float(g) for g in gates]
        self._handles: list = []

    def __enter__(self) -> "Gates":
        for layer, g in zip(self._layers, self._gates):
            if g != 1.0:  # identity: don't even hook
                self._handles.append(layer.register_forward_hook(self._make_hook(g), with_kwargs=True))
        return self

    def __exit__(self, *exc) -> None:
        for h in self._handles:
            h.remove()
        self._handles.clear()

    @staticmethod
    def _make_hook(g: float):
        def hook(module, args, kwargs, output):
            h = args[0] if args else kwargs["hidden_states"]
            if isinstance(output, tuple):
                return (gate(h, output[0], g),) + tuple(output[1:])
            return gate(h, output, g)

        return hook
