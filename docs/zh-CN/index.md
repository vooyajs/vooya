---
layout: home

hero:
  name: Vooya
  text: 面向现有 Web 应用的 WASM 集成层
  tagline: 在保留传统 Web 宿主 renderer 的前提下，把浏览器可运行的 Rust 能力接入一个边界清晰的组件岛。
  actions:
    - theme: brand
      text: 快速开始
      link: /zh-CN/guide/getting-started
    - theme: alt
      text: 先理解边界
      link: /zh-CN/concepts/component-boundary

features:
  - title: 保留宿主应用
    details: 页面树、路由、业务状态和周围 DOM 仍由现有 Web renderer 管理。
  - title: 只拥有局部能力
    details: Rust 组件岛通过 props、events、生命周期和 dispose 与宿主通信。
  - title: 接入 Web 工具链
    details: Vooya 连接 Rust/WASM、框架适配器和 bundler，而不是替换它们。
---

## Vooya 在技术栈中的位置

前端框架管理应用，bundler 负责构建。Vooya 通过语言 provider、类型绑定和框架
适配器，把 Rust/WASM 接入这套已有的技术栈。

<a href="/architecture.svg"><img src="/architecture.svg" width="1448" height="1086" alt="Vooya 架构：构建阶段连接 bundler、语言 provider 和原生工具链；运行阶段连接框架适配器、WASM 与浏览器 API。"></a>

已发布的源码 provider 使用 Rust。图中的 Go、TinyGo、C、C++ 和 Zig 有了[可运行的 Store 示例](../project/language-provider-research.md#browser-store-examples)，可以在 Vue 和 React 中切换语言并独立更新状态。星号表示实验性集成。
可选的 preset 准备的是原生构建工具，浏览器执行的是生成的 JavaScript 和 WASM。
具体支持组合见[兼容性矩阵](project/compatibility.md)。

## 为什么会有 Vooya

传统 Web 应用往往只想把一个局部能力交给 Rust，却不想重写页面、路由、
状态和设计系统，也不想每个项目重新手写 WASM wrapper、生命周期、事件、类型
和 bundler glue。Vooya 把“宿主应用 + 一个 Rust/WASM 能力岛”的重复集成工作
标准化。它是面向传统 Web ↔ WASM 的 framework-agnostic 集成层，不是某个
特定框架的替代品。Vue、React 是当前 supported first-party adapter；Solid、Svelte
是 experimental adapter，目前证据集中在 Vite 7 Rust-file 路径。

Vooya 的工作方式可以概括为：**保留 JavaScript，只移动昂贵的部分**。JavaScript
继续拥有应用表面，Rust/WASM 只接管一个边界清晰的能力岛；这也是“驶向岛屿”这个
名字所表达的含义。我们希望把这条集成路径做成可复用的工具，而不是再造一个
要求全栈迁移的 Rust UI framework。

同一套“先找清楚边界，再决定运行时”的原则也用于
[Vooya FS](https://github.com/vooyajs/fs)：它是 Rush-FS 的延续，通过 Node-API
把有规模的批量文件系统任务交给原生 Rust。浏览器 Vooya 使用 WASM，Vooya FS
保持原生，两者不会混淆宿主能力和性能承诺。可运行的边界实验集中在
[Vooya Lab](https://vooyajs.github.io/vooya-lab/)。

先读[为什么是 Vooya](why-vooya.md)和[组件边界](concepts/component-boundary.md)，
再开始[快速开始](guide/getting-started.md)。

## 为什么选择 Vooya？

如果传统 Web 应用需要加入 Rust/WASM 能力，Vooya 可以把 WASM 加载、typed ABI、
framework adapter、生命周期、事件、dispose、diagnostics、声明文件和 bundler
产物这些重复工作标准化，让自定义 WASM wrapper 变成可以测试、维护并跨项目演进
的工具链表面，而不是每个项目重新拼一套 glue。

Canvas/WebGL、编辑器、解析器、数据密集型控件、局部 store，以及其他边界清晰的
能力都适合作为起点。当前 beta 聚焦于能力岛边界，普通页面布局、路由、表单和
全局状态继续由宿主 renderer 管理。

SSR、hydration 和 standalone Rust renderer 尚未进入当前 beta 路径，但它们是未来
可以继续评估和建设的层，不是永久排除项。Vooya 也不承诺 WASM 自动更快，具体
workload 仍应与真实宿主基线测量。

首个 Beta 的十个公开包均为 `0.1.0-beta.0`。当前 npm `beta` 渠道中，
`@vooya/vite`、`@vooya/react`、`@vooya/solid`、`@vooya/svelte` 已为
`0.1.0-beta.2`，`@vooya/vue` 为 `0.1.0-beta.1`，其余五个仍为 beta.0。请按包使用 `beta` 标签，不要强制同版。Vite Rust-file 路径是主要 source-authoring
路径，Rspack 与 Webpack 也正式支持 Vue/React；组件作者自行组织包入口和 npm 发布。
请从[快速开始](guide/getting-started.md)开始，再看[项目状态](project/status.md)。

托管工具链、具名 SSR/Nuxt 与 Rust-file bundler 路径现可通过[可选的 0.2 Alpha](project/next-release.md)使用；默认快速开始仍用 Beta，Octane 仍是延期的私有实验。
请先核对[发布线与功能批次](project/release-lines.md)，不要把源码用例视为 npm Beta 能力。
