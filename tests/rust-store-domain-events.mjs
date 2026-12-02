import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { build, preview } from "vite";

const repository = fileURLToPath(new URL("..", import.meta.url));
const fixture = resolve(repository, "tests/fixtures/rust-store-domain-events");
const project = mkdtempSync(resolve(repository, ".rust-store-domain-events-"));
let browser;
try {
  cpSync(fixture, project, { recursive: true });
  run("npm", ["run", "build:core"], repository);
  for (const workspace of ["vite", "vue", "react", "solid", "svelte"]) {
    run("npm", ["run", "build", "--workspace", `@vooya/${workspace}`], repository);
  }
  const { vooya } = await import("../packages/vite/dist/index.js");
  const { buildApplication, indexVooyaSchema, writeRustSchemaDeclarations } = await import("../packages/provider-rust/dist/index.js");

  for (const framework of ["vue", "react", "solid", "svelte"]) {
    const browserFixture = framework === "vue" || framework === "react";
    if (browserFixture) {
      writeFileSync(resolve(project, "index.html"), `<!doctype html>
<html lang="en"><meta charset="UTF-8"><title>Store domain events</title>
<div id="app"></div><script type="module" src="/src/${framework}.ts"></script></html>`);
      await build({ root: project, configFile: false, plugins: [vooya({ framework })] });
    } else {
      const { schema } = buildApplication({ applicationRoot: project, framework });
      const { stores, types } = indexVooyaSchema(schema);
      writeRustSchemaDeclarations({ applicationRoot: project, contracts: [], stores, types, framework });
    }
    const declaration = readFileSync(resolve(project, ".vooya/types/src/Journal.d.rs.ts"), "utf8");
    assert.ok(declaration.includes(`from "@vooya/${framework}"`), `Expected ${framework} declarations`);
    run(process.execPath, [resolve(repository, "node_modules/typescript/bin/tsc"), "--noEmit"], project);
    if (browserFixture) {
      browser ??= await chromium.launch();
      await verifyBrowser(framework);
    }
    console.log(`Verified Store domain events in ${framework} (${browserFixture ? "browser and declarations" : "declarations"}).`);
  }
} finally {
  try {
    await browser?.close();
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
}

async function verifyBrowser(framework) {
  const server = await preview({ root: project, configFile: false, preview: { host: "127.0.0.1", port: 0 } });
  let page;
  try {
    const address = server.httpServer.address();
    assert.ok(address && typeof address === "object");
    page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${address.port}`);
    await page.waitForFunction(() => document.querySelector("#result")?.textContent, null, { timeout: 15_000 })
      .catch(cause => { throw new Error(`${framework} did not return a Store probe result: ${errors.join("\n")}`, { cause }); });
    const { disposedAction, disposedSubscription, ...report } = JSON.parse(await page.locator("#result").textContent());
    assert.deepEqual(report, {
      saveResult: 0,
      stableSnapshot: true,
      saveFailure: "save failed",
      deliveries: [
        { source: "domain", revision: 0, event: { name: "saved", payload: { title: "draft", revision: 0 } } },
        { source: "snapshot", revision: 1 },
        { source: "domain", revision: 1, event: { name: "saved", payload: { title: "revised", revision: 1 } } },
        { source: "domain", revision: 1, event: { name: "discarded", payload: { draft_id: 7 } } },
        { source: "domain", revision: 1, event: { name: "discarded", payload: { draft_id: 9 } } },
      ],
      selfDeliveries: 1,
      siblingDeliveries: 0,
      staleDeliveries: 0,
      plain: { snapshot: 2, deliveries: 1, hasDomainSubscription: false },
    });
    assert.match(disposedAction, /invalid store handle/i);
    assert.match(disposedSubscription, /disposed/i);
    assert.deepEqual(errors, []);
  } finally {
    try {
      await page?.close();
    } finally {
      await server.close();
    }
  }
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: "inherit", shell: process.platform === "win32" && command === "npm" });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${command} ${args.join(" ")} failed`);
}
