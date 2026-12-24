import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { readFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const repositoryRoot = fileURLToPath(new URL("..", import.meta.url));
const fixture = process.env.VOOYA_RUST_FIXTURE_ROOT ?? resolve(repositoryRoot, "tests/fixtures/rust-react");

if (!process.env.VOOYA_RUST_FIXTURE_ROOT) {
  run("npm", ["run", "build", "--workspace", "@vooya/build-core"], repositoryRoot);
  run("npm", ["run", "build", "--workspace", "@vooya/vite"], repositoryRoot);
  run("npm", ["run", "build", "--workspace", "@vooya/react"], repositoryRoot);
}
run(process.execPath, [resolve(process.env.VOOYA_RUST_FIXTURE_ROOT ?? repositoryRoot, process.env.VOOYA_VITE_PLUS ? "node_modules/vite-plus/bin/vp" : "node_modules/vite/bin/vite.js"), "build", "--config", "vite.config.js"], fixture);
run("npm", ["run", "typecheck"], fixture);

await verifyBrowser();
console.log("Verified Rust-file React component and store production behavior.");

async function verifyBrowser() {
  const dist = resolve(fixture, "dist");
  const port = await availablePort();
  const server = createServer((request, response) => {
    const pathname = request.url === "/" ? "index.html" : (request.url ?? "/").slice(1);
    const file = resolve(dist, pathname);
    const path = relative(dist, file);
    if (isAbsolute(path) || path.startsWith("..")) {
      response.writeHead(403).end("forbidden");
      return;
    }
    try {
      const body = readFileSync(file);
      response.setHeader("Content-Type", contentType(file));
      response.end(body);
    } catch {
      response.writeHead(404).end("not found");
    }
  });
  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(port, "127.0.0.1", resolveListen);
  });

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${port}`, { waitUntil: "domcontentloaded" });
    await page.getByText("Selected 0 selected,react", { exact: true }).waitFor();
    // Distinct payloads prove named values cross Rust's input and event boundaries
    // on updates too; waiting for the mount payload again would be a false pass.
    for (const count of [1, 2]) {
      await page.getByRole("button", { name: `Store ${count - 1} / ${count - 1}`, exact: true }).click();
      await page.getByRole("button", { name: `Store ${count} / ${count}`, exact: true }).waitFor();
      await page.getByRole("button", { name: `Count: ${count}`, exact: true }).waitFor();
      await page.getByText(`Selected ${count} selected,react`, { exact: true }).waitFor();
    }
    await page.getByRole("button", { name: "Check action errors", exact: true }).click();
    const actionResult = page.getByTestId("action-result");
    await actionResult.filter({ hasText: "notifications" }).waitFor();
    assert.deepEqual(JSON.parse(await actionResult.textContent()), {
      errors: ["std action failed", "core action failed", "plain action failed"],
      count: 14,
      notifications: 4,
      stable: true,
      successIsVoid: true,
    });
    await page.getByRole("button", { name: "Check listener disposal", exact: true }).click();
    await actionResult.filter({ hasText: "siblingCount" }).waitFor();
    assert.deepEqual(JSON.parse(await actionResult.textContent()), {
      firstDisposed: true,
      siblingCount: 2,
    });
    await page.getByRole("button", { name: "Check action results", exact: true }).click();
    const resultOutput = page.getByTestId("action-result");
    await resultOutput.filter({ hasText: "precise" }).waitFor();
    assert.deepEqual(JSON.parse(await resultOutput.textContent()), {
      unit: true, scalar: 3, named: { item_count: 7, labels: ["receipt"] },
      precise: "9007199254740993",
      buffers: { inverted: [true, 255, 254, 0], halves: [true, 0, 0.5, 1], rejected: "Vooya ABI error: expected Uint8Array" },
      asyncResults: { isPromise: true, before: 0, later: 5, after: 5, touched: true, laterFailure: "later failed", badArgument: "Vooya ABI error: expected number", afterDispose: -1 },
      bumped: [12, 12],
      failure: "receipt failed", count: 8,
      notifications: 4, stable: true, disposed: true,
    });
    await page.getByRole("button", { name: "Check hook result", exact: true }).click();
    await resultOutput.filter({ hasText: "item_count" }).waitFor();
    assert.deepEqual(JSON.parse(await resultOutput.textContent()), { item_count: 2, labels: ["receipt"] });
    if (errors.length > 0) throw new Error(`Rust-file React fixture had browser errors:\n${errors.join("\n")}`);
  } finally {
    try {
      await browser.close();
    } finally {
      await new Promise((resolveClose) => server.close(resolveClose));
    }
  }
}

function contentType(file) {
  if (file.endsWith(".js")) return "text/javascript";
  if (file.endsWith(".css")) return "text/css";
  if (file.endsWith(".wasm")) return "application/wasm";
  return "text/html";
}

function availablePort() {
  return new Promise((resolvePort, rejectPort) => {
    const server = createNetServer();
    server.once("error", rejectPort);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((error) => error ? rejectPort(error) : resolvePort(port));
    });
  });
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: "inherit", shell: process.platform === "win32" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed with exit code ${result.status}.`);
}
