import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import ts from "typescript";

test("Vercel API starts as emitted JavaScript in plain Node ESM", async () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  // Keep output under the checkout so Node resolves its installed dependencies.
  const output = mkdtempSync(join(root, ".esm-startup-test-"));
  try {
    writeFileSync(join(output, "package.json"), '{"type":"module"}');
    for (const file of [
      "api/index.ts", "server/app.ts", "server/api.ts", "server/files.ts",
      "server/provider.ts", "shared/contracts.ts", "shared/uploads.ts",
    ]) {
      const emitted = ts.transpileModule(readFileSync(join(root, file), "utf8"), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      }).outputText;
      const destination = join(output, file.replace(/\.ts$/, ".js"));
      mkdirSync(dirname(destination), { recursive: true });
      writeFileSync(destination, emitted);
    }
    // Deliberately launch Node without tsx or a bundler's extension resolution.
    const { stdout } = await promisify(execFile)(process.execPath, ["--input-type=module", "-e", `
      import app from './api/index.js';
      const server = app.listen(0, '127.0.0.1');
      await new Promise(resolve => server.once('listening', resolve));
      try {
        const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/health');
        if (response.status !== 200) throw new Error('Health endpoint failed');
        const body = await response.json();
        if (typeof body.configured !== 'boolean') throw new Error('Unexpected health response');
        console.log('ESM startup verified');
      } finally { await new Promise(resolve => server.close(resolve)); }
    `], { cwd: output, timeout: 20000 });
    assert.match(stdout, /ESM startup verified/);
  } finally {
    const localPath = relative(root, output);
    if (!localPath.startsWith(".esm-startup-test-") || dirname(localPath) !== ".") {
      throw new Error("Refusing cleanup outside the generated test directory");
    }
    rmSync(output, { recursive: true, force: true });
  }
});
