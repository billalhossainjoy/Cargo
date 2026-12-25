import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { callOllamaExplanation } from "../../src/modules/rescue/rescue-explanation.ollama";

type RequestHandler = (req: IncomingMessage, res: ServerResponse) => void;

/**
 * Unit-style tests for `callOllamaExplanation` itself (BR-40): every
 * failure mode — unreachable, timeout, non-OK status, malformed JSON, and
 * schema-invalid output — must resolve to `null`, never throw. A real local
 * HTTP server stands in for Ollama so the timeout path can be exercised
 * without a real slow model (same approach the fake Ollama server in
 * `rescue-explanation.test.ts` would use, but focused on this function
 * alone rather than the full `maybeGenerateExplanation` orchestration).
 */
describe("callOllamaExplanation (T46-T48, BR-40)", () => {
  let server: ReturnType<typeof createServer> | undefined;

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = undefined;
    }
  });

  async function startServer(handler: RequestHandler): Promise<string> {
    server = createServer(handler);
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    return `http://127.0.0.1:${port}`;
  }

  it("returns the validated summary/reason on a well-formed response", async () => {
    const baseUrl = await startServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          response: JSON.stringify({ summary: "Full plan.", reason: "Reaches soonest." }),
        }),
      );
    });

    const result = await callOllamaExplanation("prompt", {
      baseUrl,
      model: "test-model",
      timeoutMs: 5_000,
    });

    expect(result).toEqual({ summary: "Full plan.", reason: "Reaches soonest." });
  });

  it("returns null when the server is unreachable", async () => {
    // Nothing listens on this port.
    const result = await callOllamaExplanation("prompt", {
      baseUrl: "http://127.0.0.1:1",
      model: "test-model",
      timeoutMs: 1_000,
    });

    expect(result).toBeNull();
  });

  it("returns null when the model takes longer than the timeout", async () => {
    const baseUrl = await startServer((_req, res) => {
      // Never respond within the test's short timeout.
      setTimeout(() => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ response: JSON.stringify({ summary: "x", reason: "y" }) }));
      }, 2_000);
    });

    const result = await callOllamaExplanation("prompt", {
      baseUrl,
      model: "test-model",
      timeoutMs: 100,
    });

    expect(result).toBeNull();
  });

  it("returns null on a non-OK HTTP status", async () => {
    const baseUrl = await startServer((_req, res) => {
      res.writeHead(500);
      res.end("internal error");
    });

    const result = await callOllamaExplanation("prompt", {
      baseUrl,
      model: "test-model",
      timeoutMs: 5_000,
    });

    expect(result).toBeNull();
  });

  it("returns null when the response body isn't Ollama's {response: string} shape", async () => {
    const baseUrl = await startServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ summary: "x", reason: "y" }));
    });

    const result = await callOllamaExplanation("prompt", {
      baseUrl,
      model: "test-model",
      timeoutMs: 5_000,
    });

    expect(result).toBeNull();
  });

  it("returns null when the inner response string isn't valid JSON", async () => {
    const baseUrl = await startServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ response: "not json {" }));
    });

    const result = await callOllamaExplanation("prompt", {
      baseUrl,
      model: "test-model",
      timeoutMs: 5_000,
    });

    expect(result).toBeNull();
  });

  it("returns null when the parsed JSON fails the Zod schema (missing reason)", async () => {
    const baseUrl = await startServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ response: JSON.stringify({ summary: "x" }) }));
    });

    const result = await callOllamaExplanation("prompt", {
      baseUrl,
      model: "test-model",
      timeoutMs: 5_000,
    });

    expect(result).toBeNull();
  });
});
