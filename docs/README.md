# Vooya Documentation

Vooya is a WASM integration layer for existing Web applications. It compiles
ordinary Rust component and store implementations into browser-consumable
WebAssembly and exposes them through host-framework adapters. Current
development accepts ordinary Rust sources only; see the
[format migration guide](project/retired-authoring.md). Vue and React are the supported first-party adapters; Solid and Svelte
are experimental with current evidence on the Vite 7 Rust-file path.

This directory is the source of truth for user-facing documentation and is
published as a VitePress site. Markdown remains the canonical content format;
the site adds navigation, search, version context, and deployable static output
without creating a second documentation repository.

The current npm `beta` channel uses independent package versions:
`@vooya/vite`, `@vooya/react`, `@vooya/solid`, and `@vooya/svelte` are at
`0.1.0-beta.2`, and `@vooya/vue` is at `0.1.0-beta.1`; the other five packages
remain at `0.1.0-beta.0`. See
[project status](project/status.md) for release context. The first beta.0
release remains the historical baseline, not a requirement to keep all packages
at the same version.

## Explore the interactive lab

The [Vooya Lab](https://vooyajs.github.io/vooya-lab/) turns these authoring and
compatibility boundaries into runnable browser cases. Its source lives in the
[vooyajs/vooya-lab](https://github.com/vooyajs/vooya-lab) repository; the lab
links back here for the contracts and guides behind each case. Contributors
should start with the Lab's [case specification standard](https://github.com/vooyajs/vooya-lab/blob/main/docs/case-spec.md)
and [case portfolio strategy](https://github.com/vooyajs/vooya-lab/blob/main/docs/case-portfolio.md):
the Lab owns case metadata, source presentation, and browser evidence, while
this repository owns any compiler, ABI, runtime, adapter, or toolchain fix a
case reveals.

## Related native project

[Vooya FS](https://github.com/vooyajs/fs) continues Rush-FS as a Rust-powered
batch filesystem engine for Node.js. It shares Vooya's boundary-first and
evidence-gated design, but uses native Node-API for direct host filesystem
semantics instead of browser WebAssembly.

## Start here

- [Contributing](https://github.com/vooyajs/vooya/blob/main/CONTRIBUTING.md): project scope, development setup, testing,
  and pull request expectations.
- [Getting started](guide/getting-started.md): install the beta toolchain and
  run a first component through a current Vue, React, Solid, or Svelte adapter path.
- [Rust-file authoring](guide/rust-file-authoring.md): component/store roles,
  schema records, generated bindings, and the current first-party Vite path.
- [API reference](reference/api.md): public package exports, options, and
  current beta boundaries.
- [The component boundary](concepts/component-boundary.md): what the host
  framework owns, what WASM owns, and why that boundary exists.
- [Tooling reference](reference/tooling.md): Vite options, generated files,
  Rust dependencies, and development rebuilds.
- [Release lines and scope freeze](maintainers/release-lines.md): 0.1 backport
  candidates, the proposed 0.2 batch, and the required version/channel rehearsal.
- [Maintainer releases](maintainers/releases.md): release state, prerelease
  publication, and the stable-release lifecycle.
- [Code and test conventions](contribute/code-conventions.md): strict types,
  executable helpers, generated declarations, and language statistics.
- [Project status](project/status.md): what works, what remains experimental,
  and the next milestones.
- [Compatibility matrix](project/compatibility.md): automated framework and
  browser evidence, plus explicit unsupported boundaries.
- [Known limitations](project/known-limitations.md): concise support and
  non-support boundaries with links to their canonical evidence.
- [Benchmarks](benchmarks/data-grid.md): workload-specific measurements and
  the limits of their conclusions.
- [Beta boundary](project/beta-boundary.md): the current product scope,
  authoring decision, and remaining contract gate.
- [Lab self-hosting program](rfcs/0011-lab-self-hosting-program.md): the
  ongoing evidence loop between Vooya Lab and the owning product layers.
- [Language provider research](project/language-provider-research.md): the
  post-beta artifact/provider seam; it does not expand Rust-only beta support.
- [Scatter-plot demo](guide/scatter-plot.md): a repeatable browser check for a
  Rust-owned Canvas rendering surface.

## Design records

The RFCs record decisions and their original stage context. They are not a
substitute for the current guides.

### Proposing an RFC

Open a GitHub issue titled `RFC: <proposal>` first. The issue is where options,
compatibility effects, acceptance gates, and the maintainer decision are
recorded. After a decision, maintainers may add a numbered document here; bugs,
chores, and implementation tasks do not consume RFC numbers. RFC 0014 is the
next available number.

- [RFC 0001: component islands](rfcs/0001-component-islands.md)
- [RFC 0002: reactive component model](rfcs/0002-reactive-component-model.md)
- [RFC 0003: first public alpha](rfcs/0003-production-readiness.md)
- [RFC 0005: island events and lifecycle diagnostics](rfcs/0005-island-events-lifecycle-diagnostics.md)
- [RFC 0006: retired precompiled Vue package experiment](rfcs/0006-precompiled-vue-artifacts.md)
- [RFC 0007: Rust-file authoring and ABI v1](rfcs/0007-rust-file-authoring-and-abi-v1.md)
- [RFC 0008: layer boundary and version roadmap](rfcs/0008-layer-boundary-and-roadmap.md)
- [RFC 0010: opt-in in-place component updates](rfcs/0010-in-place-component-updates.md)
- [RFC 0012: typed buffers](rfcs/0012-typed-buffers.md)
- [RFC 0013: async Store actions](rfcs/0013-async-store-actions.md)
- [RFC 0011: Vooya Lab alpha self-hosting program](rfcs/0011-lab-self-hosting-program.md)

Performance work is recorded separately:

- [Data-grid benchmark plan](benchmarks/data-grid.md)
- [July 2026 data-grid result](benchmarks/2026-07-data-grid.md)

## Naming

- **Vooya** is the product and project name.
- **`@vooya`** is the npm package scope.
- **`vooya`** is the runtime and public API prefix, such as `vooya()` and
  `data-vooya-host`.
- Rust role attributes and the `vooya` prefix describe the current authoring
  and runtime boundary.
- **`voo`** remains a common Rust shorthand (`use vooya as voo`) and appears
  in established ABI symbol names. It does not select a custom source format.

The GitHub repository follows the same convention at `vooyajs/vooya`.
