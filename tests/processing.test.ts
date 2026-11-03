import { test } from "node:test";
import assert from "node:assert/strict";
import pdf from "pdf-parse/lib/pdf-parse.js";
import { GeminiProvider } from "../server/provider";
test("corrupt PDF fails extraction instead of silently inventing content", async () => {
  await assert.rejects(() => pdf(Buffer.from("%PDF-1.7\nnot a PDF document")));
});
test("missing provider configuration fails without a fabricated analysis", async () => {
  const previous = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    await assert.rejects(
      () => new GeminiProvider().json("extract", {}),
      /not configured/,
    );
  } finally {
    if (previous !== undefined) process.env.GEMINI_API_KEY = previous;
  }
});
