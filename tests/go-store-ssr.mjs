import assert from "node:assert/strict";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";

const configFile = resolve("tests/fixtures/go-store/vite.config.mjs");
const browser = await chromium.launch({ headless: true });
const originalWorker = globalThis.Worker;
let serverWorkers = 0;
globalThis.Worker = class { constructor() { serverWorkers++; throw new Error("Worker created during SSR"); } };
try {
  for (const framework of ["solid", "svelte"]) {
    process.env.VOOYA_GO_FRAMEWORK = framework;
    const server = await createServer({ configFile, server: { host: "127.0.0.1", port: 0 }, appType: "custom" });
    const errors = [];
    let renders = 0;
    server.middlewares.use(async (request, response, next) => {
      if (request.url !== "/ssr") return next();
      try {
        const entry = await server.ssrLoadModule(`/ssr-${framework}.${framework === "solid" ? "tsx" : "ts"}`);
        const rendered = entry.renderApp();
        assert.match(rendered.body, /loading/);
        renders++;
        const html = await server.transformIndexHtml("/ssr", `<!doctype html><html><head>${rendered.head ?? ""}</head><body><div id="app" data-ssr="true">${rendered.body}</div><script type="module" src="/main-${framework}.${framework === "solid" ? "tsx" : "ts"}"></script></body></html>`);
        response.setHeader("Content-Type", "text/html");
        response.end(html);
      } catch (cause) { errors.push(String(cause)); response.statusCode = 500; response.end(String(cause)); }
    });
    try {
      await server.listen();
      const page = await browser.newPage();
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (/hydration.*(mismatch|failed)|mismatch.*hydrat/i.test(message.text())) errors.push(message.text());
      });
      await page.goto(`${server.resolvedUrls.local[0]}ssr`);
      await page.locator("#value").filter({ hasText: /^0$/ }).waitFor();
      await page.locator("#add").click();
      await page.locator("#value").filter({ hasText: /^2$/ }).waitFor();
      assert.ok(renders >= 1, "the page must have been server-rendered");
      assert.equal(serverWorkers, 0);
      await page.locator("#toggle").click();
      await page.waitForFunction(() => !document.querySelector("#value"));
      for (let i = 0; i < 50 && page.workers().length; i++) await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal(page.workers().length, 0);
      await page.locator("#toggle").click();
      await page.locator("#value").filter({ hasText: /^0$/ }).waitFor();
      assert.deepEqual(errors, []);
      await page.close();
      console.log(`Go ${framework}: server render without workers, hydration, actions and unmount/remount passed`);
    } finally { await server.close(); }
  }
} finally {
  await browser.close();
  if (originalWorker === undefined) delete globalThis.Worker; else globalThis.Worker = originalWorker;
  delete process.env.VOOYA_GO_FRAMEWORK;
}
