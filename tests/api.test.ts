import { test } from "node:test";
import assert from "node:assert/strict";
import app from "../api/index";
test("all assessment and legacy AI routes reject unauthenticated requests", async () => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const port = (server.address() as { port: number }).port;
  try {
    const health = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(health.status, 200);
    assert.equal(health.headers.get("cache-control"), "no-store");
    for (const [method, path] of [
      ["GET", "/assessments"],
      ["POST", "/assessments"],
      ["POST", "/analyze"],
      ["POST", "/followup"],
      ["POST", "/assessments/5f37cbf7-d026-4226-84b8-109db32c769f/extract"],
      [
        "POST",
        "/assessments/5f37cbf7-d026-4226-84b8-109db32c769f/documents/sign",
      ],
      [
        "POST",
        "/assessments/5f37cbf7-d026-4226-84b8-109db32c769f/documents/finalize",
      ],
    ]) {
      const response = await fetch(`http://127.0.0.1:${port}/api${path}`, {
        method,
      });
      assert.equal(response.status, 401);
    }
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((e) => (e ? reject(e) : resolve())),
    );
  }
});
