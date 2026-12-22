"""All gates at 1 must reproduce the unmodified model token-for-token."""
import pytest

from common import PROMPTS, encode, generate, load
from gates import Gates


@pytest.fixture(scope="module")
def tok_model():
    return load()


@pytest.mark.parametrize("prompt", PROMPTS)
def test_gates_one_matches_unhooked(tok_model, prompt):
    tok, model = tok_model
    ids = encode(tok, prompt)
    baseline = generate(model, tok, ids)
    with Gates(model, [1.0] * 18):
        gated = generate(model, tok, ids)
    assert gated == baseline


def test_gates_zero_changes_output(tok_model):
    """Guards against a hook that silently does nothing."""
    tok, model = tok_model
    ids = encode(tok, PROMPTS[0])
    baseline = generate(model, tok, ids)
    with Gates(model, [0.0] * 18):
        gated = generate(model, tok, ids)
    assert gated != baseline


def test_hooks_removed_on_exit(tok_model):
    tok, model = tok_model
    with Gates(model, [0.0] * 18):
        pass
    assert all(len(l._forward_hooks) == 0 for l in model.model.layers)
