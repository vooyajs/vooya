import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const repositoryRoot = fileURLToPath(new URL("..", import.meta.url));
const fixture = process.env.VOOYA_RUST_FIXTURE_ROOT ?? resolve(repositoryRoot, "tests/fixtures/rust-vue");

if (!process.env.VOOYA_RUST_FIXTURE_ROOT) {
  run("npm", ["run", "build", "--workspace", "@vooya/build-core"], repositoryRoot);
  run("npm", ["run", "build", "--workspace", "@vooya/vite"], repositoryRoot);
  run("npm", ["run", "build", "--workspace", "@vooya/vue"], repositoryRoot);
}
run(process.execPath, [resolve(process.env.VOOYA_RUST_FIXTURE_ROOT ?? repositoryRoot, process.env.VOOYA_VITE_PLUS ? "node_modules/vite-plus/bin/vp" : "node_modules/vite/bin/vite.js"), "build", "--config", "vite.config.js"], fixture);
run("npm", ["run", "typecheck"], fixture);

await verifyBrowser();
console.log("Verified Rust-file Vue component and store production behavior.");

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
      response.setHeader(
        "Content-Type",
        file.endsWith(".wasm")
          ? "application/wasm"
          : file.endsWith(".js")
            ? "text/javascript"
            : file.endsWith(".css")
              ? "text/css"
              : "text/html",
      );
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
    await page.getByText("Selected 0 selected,vue", { exact: true }).waitFor();
    await page.getByRole("button", { name: /ABI 3 9007199254740993 none 7 2/ }).waitFor();
    await page.getByText("ABI payload 9007199254740993").waitFor();
    // Check fresh events after two updates, not only the initial mount payload.
    for (const count of [1, 2]) {
      await page.getByRole("button", { name: `Store ${count - 1} / ${count - 1}`, exact: true }).click();
      await page.getByRole("button", { name: `Store ${count} / ${count}`, exact: true }).waitFor();
      await page.getByRole("button", { name: `Count: ${count}`, exact: true }).waitFor();
      await page.getByText(`Selected ${count} selected,vue`, { exact: true }).waitFor();
    }
    const counter = page.getByRole("button", { name: "Count: 2", exact: true });
    if (await counter.evaluate((element) => getComputedStyle(element).display) !== "flex") {
      throw new Error("Rust-file scoped CSS was not applied to the component root.");
    }
    await page.getByRole("button", { name: "Check action results", exact: true }).click();
    const resultOutput = page.getByTestId("action-result");
    await resultOutput.filter({ hasText: "precise" }).waitFor();
    assert.deepEqual(JSON.parse(await resultOutput.textContent()), {
      unit: true, scalar: 3, named: { item_count: 7, labels: ["receipt"] },
      precise: "9007199254740993", failure: "receipt failed", count: 8,
      notifications: 4, stable: true, disposed: true,
    });
    await page.getByRole("button", { name: "Check hook result", exact: true }).click();
    await resultOutput.filter({ hasText: "item_count" }).waitFor();
    assert.deepEqual(JSON.parse(await resultOutput.textContent()), { item_count: 2, labels: ["receipt"] });
    // Refresh the live Store's snapshot after the action-result probe disposed its own Store.
    await page.getByRole("button", { name: "Store 2 / 2", exact: true }).click();
    await page.getByRole("button", { name: "Count: 3", exact: true }).waitFor();
    const disposedCarts = page.getByTestId("disposed-carts");
    const beforeUnmount = Number(await disposedCarts.textContent());
    await page.getByRole("button", { name: "Unmount island", exact: true }).click();
    await disposedCarts.waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Mount island", exact: true }).click();
    await page.getByRole("button", { name: "Count: 0", exact: true }).waitFor();
    await page.getByText("Selected 0 selected,vue", { exact: true }).waitFor();
    await disposedCarts.filter({ hasText: new RegExp(`^${beforeUnmount + 1}$`) }).waitFor();
    if (errors.length > 0) throw new Error(`Rust-file Vue fixture had browser errors:\n${errors.join("\n")}`);
  } finally {
    try {
      await browser.close();
    } finally {
      await new Promise((resolveClose) => server.close(resolveClose));
    }
  }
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
