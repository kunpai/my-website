"""Unit tests for the gate arithmetic and tuple handling (no model needed)."""
import torch

from gates import Gates, gate


def test_gate_values():
    h, y = torch.tensor([1.0, 2.0]), torch.tensor([3.0, 6.0])
    assert torch.equal(gate(h, y, 1.0), y)
    assert torch.equal(gate(h, y, 0.0), h)
    assert torch.equal(gate(h, y, 2.0), torch.tensor([5.0, 10.0]))
    assert torch.equal(gate(h, y, -1.0), torch.tensor([-1.0, -2.0]))


class _Layer(torch.nn.Module):
    def __init__(self, as_tuple):
        super().__init__()
        self.as_tuple = as_tuple

    def forward(self, h):
        y = h * 3
        return (y, "extra") if self.as_tuple else y


class _Model(torch.nn.Module):
    def __init__(self, as_tuple):
        super().__init__()
        self.model = torch.nn.Module()
        self.model.layers = torch.nn.ModuleList([_Layer(as_tuple)])


def test_tuple_and_tensor_outputs():
    h = torch.tensor([1.0])
    for as_tuple in (False, True):
        m = _Model(as_tuple)
        with Gates(m, [0.0]):
            out = m.model.layers[0](h)
        y = out[0] if as_tuple else out
        assert torch.equal(y, h)
        if as_tuple:
            assert out[1] == "extra"


def test_rejects_out_of_range():
    import pytest
    with pytest.raises(ValueError):
        Gates(_Model(False), [2.5])
