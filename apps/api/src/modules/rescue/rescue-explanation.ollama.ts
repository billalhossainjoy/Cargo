import { z } from "zod";

/**
 * The shape Ollama's JSON output must validate against before it is ever
 * stored or shown (BR-40). Not `.strict()`: a small local model occasionally
 * adds harmless extra whitespace/fields (decision 011), and rejecting those
 * outright would throw away otherwise-usable text for no reason tied to a
 * written rule.
 */
export const ollamaExplanationOutputSchema = z.object({
  summary: z.string().min(1).max(400),
  reason: z.string().min(1).max(400),
});
export type OllamaExplanationOutput = z.infer<typeof ollamaExplanationOutputSchema>;

export interface OllamaCallConfig {
  baseUrl: string;
  model: string;
  timeoutMs: number;
}

/**
 * Calls Ollama's `/api/generate` with `format: "json"` and validates the
 * result against {@link ollamaExplanationOutputSchema}. BR-40: every failure
 * mode — network error, non-OK status, timeout/abort, malformed JSON, or a
 * schema-invalid shape — is swallowed here and reported as `null`; this
 * function never throws, so a caller never has to choose between awaiting it
 * and risking an unhandled rejection blocking plan generation/display.
 *
 * `fetchImpl` defaults to the global `fetch` and exists purely so tests can
 * inject a fake implementation (a hung promise for the timeout path, or one
 * that resolves with malformed output) without a real slow server.
 */
export async function callOllamaExplanation(
  prompt: string,
  config: OllamaCallConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<OllamaExplanationOutput | null> {
  try {
    const response = await fetchImpl(`${config.baseUrl}/api/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: config.model,
        prompt,
        format: "json",
        stream: false,
      }),
      signal: AbortSignal.timeout(config.timeoutMs),
    });
    if (!response.ok) {
      return null;
    }
    const body: unknown = await response.json();
    if (typeof body !== "object" || body === null || !("response" in body)) {
      return null;
    }
    const rawResponse = (body as { response: unknown }).response;
    if (typeof rawResponse !== "string") {
      return null;
    }
    const parsed: unknown = JSON.parse(rawResponse);
    const result = ollamaExplanationOutputSchema.safeParse(parsed);
    if (!result.success) {
      return null;
    }
    return result.data;
  } catch {
    // Network error, abort/timeout, or JSON.parse failure — all treated the
    // same as "unavailable" (BR-40).
    return null;
  }
}
