import assert from "node:assert/strict";
import test from "node:test";

import { compileComponentStyle } from "../dist/index.js";

const component = {
  id: "/app/Counter.rs",
  name: "Counter",
  style: {
    content: `.counter, button { display: flex; }
:host { color: red; }
@media (width < 500px) { .counter { display: block; } }
@keyframes pulse { from { opacity: 0; } to { opacity: 1; } }`,
    scoped: true,
  },
};

test("prefixes component selectors with a stable host scope", () => {
  const css = compileComponentStyle(component);
  assert.match(css, /\[data-voo-scope="voo-[a-f0-9]+"\] \.counter/);
  assert.match(css, /\[data-voo-scope="voo-[a-f0-9]+"\] button/);
  assert.match(css, /\[data-voo-scope="voo-[a-f0-9]+"\] \{ color: red; \}/);
  assert.match(css, /@media[^}]+\[data-voo-scope=/s);
  assert.match(css, /@keyframes pulse \{ from \{ opacity: 0; \} to \{ opacity: 1; \} \}/);
  assert.doesNotMatch(css, /data-voo-scope[^}]+from/);
});

test("leaves unscoped styles unchanged", () => {
  assert.equal(
    compileComponentStyle({
      ...component,
      style: { content: ".counter { display: flex; }", scoped: false },
    }),
    ".counter { display: flex; }",
  );
});

test("compiles functional :host selectors into valid scoped selectors", () => {
  const css = compileComponentStyle({
    ...component,
    style: {
      content: `:host(.active) > button,
:host-context(.dark) p,
:host:hover { color: red; }`,
      scoped: true,
    },
  });

  assert.match(css, /\[data-voo-scope="voo-[a-f0-9]+"\]\.active > button/);
  assert.match(css, /\.dark \[data-voo-scope="voo-[a-f0-9]+"\] p/);
  assert.match(css, /\[data-voo-scope="voo-[a-f0-9]+"\]:hover \{ color: red; \}/);
});

test("scopes selectors that mention :host only inside attribute values", () => {
  const css = compileComponentStyle({
    ...component,
    style: {
      content: `a[href*=":host"] { color: red; }
.x[data-label=":host-context(.dark)"] { color: blue; }`,
      scoped: true,
    },
  });

  assert.match(css, /\[data-voo-scope="voo-[a-f0-9]+"\] a\[href\*=":host"\] \{ color: red; \}/);
  assert.match(
    css,
    /\[data-voo-scope="voo-[a-f0-9]+"\] \.x\[data-label=":host-context\(\.dark\)"\] \{ color: blue; \}/,
  );
});

test("rewrites only actual :host pseudo nodes, not matching attribute text", () => {
  const css = compileComponentStyle({
    ...component,
    style: {
      content: `[data-label=":host"]:host { color: red; }
[data-label=":host(.a)"]:host(.a) { color: blue; }
[data-label=":host-context(.dark)"] :host-context(.dark) .x { color: green; }`,
      scoped: true,
    },
  });

  assert.match(css, /\[data-label=":host"\]\[data-voo-scope="voo-[a-f0-9]+"\] \{ color: red; \}/);
  assert.match(css, /\[data-label=":host\(\.a\)"\]\[data-voo-scope="voo-[a-f0-9]+"\]\.a \{ color: blue; \}/);
  assert.match(
    css,
    /\[data-label=":host-context\(\.dark\)"\] \.dark \[data-voo-scope="voo-[a-f0-9]+"\] \.x \{ color: green; \}/,
  );
  assert.doesNotMatch(css, /data-label="[^"]*data-voo-scope/);
});

test("rejects :host nested inside functional pseudo-classes", () => {
  for (const source of [
    ":not(:host) { color: red; }",
    ":is(:host-context(.dark)) { color: red; }",
  ]) {
    assert.throws(
      () =>
        compileComponentStyle({
          ...component,
          style: { content: source, scoped: true },
        }),
      (error) =>
        error instanceof Error &&
        /Unsupported :host selector/.test(error.message) &&
        /Counter\.rs/.test(error.message),
    );
  }
});

test("rejects multiple host pseudos in one selector", () => {
  for (const selector of [
    ":host(.a):host-context(.dark)",
    ":host:host",
    ":host-context(.dark):host-context(.compact)",
    ":host > :host(.child)",
  ]) {
    assert.throws(
      () =>
        compileComponentStyle({
          ...component,
          style: { content: `.button { color: blue; }\n.other, ${selector} { color: red; }`, scoped: true },
        }),
      (error) =>
        error instanceof Error &&
        error.message === `Unsupported :host selector "${selector}" in /app/Counter.rs:2.`,
    );
  }
});

test("reports the second host pseudo's source line in a multiline selector list", () => {
  for (const [prefix, selector, suffix, line] of [
    ['[data-label=":host:host"],\n', ":host:host", "", 2],
    [".other, /* a\nb */\n", ':host > [data-label=":host"]\n:host-context(.dark)', "", 4],
    [".ok,\n", ":host >\n:host", ",\n:", 3],
    [".ok, /*a\nb*/\n", ":host >\n:host", ",\n:", 4],
    [".a, /* text /* one\n*/", "/* text /* two */:host:host", ",\n:", 2],
    [".ok,\n", ":host:not(\n:host)", "", 3],
  ]) {
    const content = `${prefix}${selector}${suffix} { color: red; }`;
    assert.throws(
      () => compileComponentStyle({ ...component, style: { content, scoped: true } }),
      (error) =>
        error instanceof Error &&
        error.message === `Unsupported :host selector "${selector}" in /app/Counter.rs:${line}.`,
    );
  }
});

test("rejects unsupported :host forms with a source-oriented error", () => {
  for (const source of [
    ":host() { color: red; }",
    ":host-context { color: red; }",
    ":host(.a, .b) { color: red; }",
  ]) {
    assert.throws(
      () =>
        compileComponentStyle({
          ...component,
          style: { content: source, scoped: true },
        }),
      (error) =>
        error instanceof Error &&
        /Unsupported :host selector/.test(error.message) &&
        /Counter\.rs/.test(error.message),
    );
  }
});
