# 011. Ollama model choice for AI explanations

- Date: 2026-12-26
- Status: accepted
- Approved by: owner (implementer's choice of model, per BR-39: "chosen by a speed test on the development machine")

## Context

BR-39 needs a specific Ollama model picked for phase 6's explanations, by running a short speed test on this development machine - a GeForce GT 1030 (4 GB VRAM) with 15 GB RAM, already flagged in [implementation-plan.md](../implementation-plan.md#risks) as realistically only able to run small models. BR-40 bounds the budget: a 30-second timeout, after which the console shows "explanation unavailable" regardless.

## Options

Three small instruction-tuned models were pulled and timed against the same representative prompt (a stranded-cargo case plus a ranked rescue plan, asking for `{"summary": string, "reason": string}` via Ollama's `format: "json"`), run on the host's CPU - this machine has no `nvidia-container-toolkit` installed, so Docker Compose's `ollama` service (added by this decision) runs CPU-only, the GPU-passthrough risk implementation-plan.md already flagged:

| Model | Size | Wall time | Output |
| --- | --- | --- | --- |
| `qwen2.5:0.5b` | 397 MB | 8.1 s | Valid JSON, but mixed up which truck had which drive time. |
| `smollm2:360m` | 725 MB | 7.3 s | Missing the required `reason` field entirely. |
| `llama3.2:1b` | 1.3 GB | 3.2-14.4 s across three runs | Valid JSON with both fields twice out of three runs; once capitalized the key as `"Reason"` (would fail Zod validation, correctly falling back to "unavailable" per BR-40). Even when schema-valid, its stated reasoning sometimes referenced the wrong figures. |

## Decision

`llama3.2:1b`. It was the only candidate that ever produced a schema-complete `{summary, reason}` object, well within the 30-second budget (worst case 14.4 s observed, on a machine already under heavy memory pressure from unrelated processes). `qwen2.5:0.5b` and `smollm2:360m` are faster but did not reliably return the shape BR-40's Zod validation requires.

## Consequences

- Even `llama3.2:1b` does not reliably get the reasoning right - in testing it sometimes cited numbers that did not match the case, or produced a differently-cased key that Zod would reject. This is expected of a small local model (R-12) and is not a new risk: implementation-plan.md already accepted that local AI on this hardware would often be slow or imperfect. BR-40's Zod validation and timeout are what make this tolerable - malformed output is already treated as unavailable, never shown broken.
- Nothing here checks a schema-valid explanation's *content* for factual accuracy against the real plan data; R-5 and BR-35 already guarantee no AI output ever drives a safety or capacity decision, so a wrong sentence in an explanation cannot cause an unsafe rescue - only a misleading explanation, shown as such.
- First start needs this model pulled inside the `ollama` container's own volume (a separate pull from the host's, used only for this benchmark) - the same one-time, internet-dependent cost implementation-plan.md's "First start" risk already names.
- CPU-only inference in Docker Compose is slower than this benchmark, which ran on the host directly; no GPU passthrough is configured (no `nvidia-container-toolkit` on this machine). Revisit if that changes.
