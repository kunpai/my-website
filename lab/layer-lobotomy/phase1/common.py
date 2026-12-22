"""Shared model loading, prompts and greedy generation for Phase 1."""
from __future__ import annotations

import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

MODEL_ID = "google/gemma-3-270m-it"
NUM_LAYERS = 18
MAX_NEW_TOKENS = 40

PROMPTS: list[str] = [
    "What is the capital of France?",
    "Write a haiku about the ocean.",
    "List three fruits that are red.",
    "Explain what a rainbow is in one sentence.",
    "Tell me a short story about a cat who learns to fly.",
    "What is 12 plus 7?",
    "Give me a fun fact about penguins.",
    "Describe the color blue to someone who has never seen it.",
]


def load(dtype: torch.dtype = torch.float32):
    """Load tokenizer and model on CPU in the given dtype, in eval mode."""
    tok = AutoTokenizer.from_pretrained(MODEL_ID)
    model = AutoModelForCausalLM.from_pretrained(MODEL_ID, dtype=dtype)
    model.eval()
    n = model.config.num_hidden_layers
    if n != NUM_LAYERS:
        raise RuntimeError(f"expected {NUM_LAYERS} layers, config says {n}")
    return tok, model


def encode(tok, prompt: str) -> list[int]:
    """Chat-templated input ids, generation prompt appended."""
    msgs = [{"role": "user", "content": prompt}]
    out = tok.apply_chat_template(msgs, add_generation_prompt=True, tokenize=True)
    if hasattr(out, "keys"):  # BatchEncoding in newer transformers
        out = out["input_ids"]
    return list(out)


@torch.no_grad()
def generate(model, tok, input_ids: list[int], max_new_tokens: int = MAX_NEW_TOKENS) -> list[int]:
    """Greedy decoding; returns only the new token ids (stops at EOS / end_of_turn)."""
    ids = torch.tensor([input_ids])
    out = model.generate(
        ids,
        attention_mask=torch.ones_like(ids),
        max_new_tokens=max_new_tokens,
        do_sample=False,
        top_p=None,
        top_k=None,
        temperature=None,
    )
    return out[0, len(input_ids):].tolist()
