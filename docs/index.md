---
layout: home

hero:
  name: Vooya
  text: WASM integration for existing Web applications
  tagline: Bring browser-compatible Rust capabilities into traditional Web applications without replacing the host renderer.
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: Read the layer boundary
      link: /rfcs/0008-layer-boundary-and-roadmap

features:
  - title: Keep your host application
    details: The existing Web renderer keeps the page tree, routing, application state, and surrounding DOM.
  - title: Own one bounded capability
    details: Rust owns a component island with typed props, events, lifecycle, and disposal.
  - title: Use the Web ecosystem
    details: Vooya connects Rust and WebAssembly to existing bundlers and framework adapters.
---

## How Vooya fits into your stack

Your framework owns the application. Your bundler owns the build. Vooya connects
them to Rust/WASM through language providers, typed bindings, and framework
adapters.

<a href="/architecture.svg"><img src="/architecture.svg" width="1448" height="1086" alt="Vooya architecture: bundlers, language providers, and native tools at build time; framework adapters, WASM, and browser APIs at runtime."></a>

Rust is the published source provider. The [language Store examples](project/language-provider-research.md#browser-store-examples)
run standard Go, TinyGo, C, C++, and Zig in Vue and React. Asterisks mark experimental integrations. The optional preset prepares native build tools;
the browser runs the generated JavaScript and WASM. See the
[compatibility matrix](project/compatibility.md) for supported combinations.

## Start with the integration layer

An existing traditional Web application may have one capability that belongs in
Rust, but no team wants to rewrite its page tree, router, business state, or
design system—or hand-write another WASM wrapper for every project. Vooya
standardizes the boundary between that host application and one Rust/WASM
capability island.

Vooya is not a replacement for the host renderer or a full Rust application
framework. It is a framework-agnostic integration layer for the build and
runtime work around that island. Vue and React are the supported first-party
adapters. Solid and Svelte are experimental first-party adapters with current
evidence on the Vite 7 Rust-file path; other hosts require their own adapter
and evidence.

The short version is: **keep JavaScript, move only the expensive part**. The
application remains the familiar surface, while one focused workload travels
to a Rust/WASM island. That “voyage to island” idea also guides
[Vooya FS](https://github.com/vooyajs/fs), the continuation of Rush-FS: it keeps a
Node-style API while moving measured batch filesystem work to native Rust through
Node-API. Browser Vooya uses WASM; Vooya FS stays native because their host
capabilities and performance boundaries differ.

Read [why Vooya](why-vooya.md) for the design context, then the
[component boundary](concepts/component-boundary.md) and [getting started guide](guide/getting-started.md).

After the first run, check the [toolchain reference](reference/tooling.md) and
[compatibility matrix](project/compatibility.md) before choosing a bundler.

For adjacent projects, see [Vooya FS](https://github.com/vooyajs/fs) for native
Node.js batch filesystem operations and
[Vooya Lab](https://vooyajs.github.io/vooya-lab/) for runnable boundary evidence.

## Why choose Vooya?

Choose Vooya when a traditional Web application needs a Rust/WASM capability and
the team wants a maintained integration contract instead of another one-off
wrapper. Vooya standardizes the recurring work around WASM loading, typed ABI,
framework adapters, lifecycle, events, disposal, diagnostics, declarations, and
bundler assets. It makes custom WASM wrappers a repeatable toolchain surface that
can be tested and evolved across projects.

Canvas, WebGL, editors, parsers, data-heavy widgets, local stores, and other
bounded capabilities are reasonable starting points. Keep ordinary page layout,
routing, forms, and application state in the host renderer while the beta
focuses on the island boundary.

SSR, hydration, and a standalone Rust renderer are not implemented in the
current beta path. They remain possible future layers, not permanent exclusions.
Vooya also does not imply that moving code to WASM makes it faster; measure a
real workload against a real host baseline.

## Current state

Vooya first published all ten packages at `0.1.0-beta.0`. The npm `beta` channel
now has `@vooya/vite`, `@vooya/react`, `@vooya/solid`, and `@vooya/svelte` at
`0.1.0-beta.2`, and `@vooya/vue` at `0.1.0-beta.1`; the other five remain at beta.0. Use each package's `beta` tag,
not a forced shared version. The Vite Rust-file path is the primary source
authoring route. The older non-Vite beta packages do not implement ordinary
Rust source integration. Their Rust-file integration and other [0.2 additions](project/next-release.md)
are available through the opt-in 0.2 alpha package graph. Beta remains the default
quickstart. Source authors use system Rust/WASM tools or the optional alpha preset;
host SDK/linker prerequisites still apply. Component authors own their package
entry points and npm publication. Read [Project status](project/status.md) for the evidence
behind these statements.
