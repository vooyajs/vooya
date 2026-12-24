# 已知限制

本页是 Vooya 当前边界的简要、用户可读地图。它不替代[项目状态](./status.md)、
[兼容性矩阵](./compatibility.md)、包发布记录或具名测试命令。在做出生产或发布决定
前，请先查看这些权威来源。

## 状态图例

| 状态 | 含义 |
| --- | --- |
| **Supported** | 具名公开路径在声明版本与范围内有自动化证据。 |
| **Experimental** | 路径已实现且可用，但证据边界有意更窄或不完整。 |
| **Current-source** | 证据需要从当前源码构建的包；不是已发布 registry 的承诺。 |
| **Not supported** | 项目对该路径没有兼容性声明。 |
| **Research** | 有提案或实验，但不属于产品支持。 |

## 分发与工具链

| 边界 | 状态 | 含义 |
| --- | --- | --- |
| Rust 源码编写 | **Supported** | 应用使用 Cargo、`wasm32-unknown-unknown` 和匹配的 `wasm-bindgen` CLI 编译 `.rs` Component 与 Store。见[工具链参考](../reference/tooling.md)。 |
| 托管的 Rust 工具 | **Experimental** | 可选 preset 有具名 alpha 证据；原生 SDK/linker 要求仍适用。见[下一版本](./next-release.md)。 |
| 预编译组件包构建器 | **Not supported** | 专用构建器已退役。组件作者自行负责包布局、资产和发布。见[退役记录](../../rfcs/0006-precompiled-vue-artifacts.md)。 |
| 当前源码产物组 | **Current-source** | 可选的独立 Rust/WASM 产物只有 Vite 源码证据，不在已发布 registry 图中。见[项目状态](./status.md)。 |

## 框架与打包器

| 边界 | 状态 | 含义 |
| --- | --- | --- |
| 通过 Vite 使用 Vue 3 与 React 19 | **Supported** | 这是主要的具名 Rust-file Component 与 Store 路径。见[兼容性矩阵](./compatibility.md)。 |
| Solid 1.9 与 Svelte 5 | **Experimental** | 有具名 Vite/Chromium fixture，以及 Webpack 5 与 Rspack 2 上的 packed 生产构建。这些 bundler 上的 watch、dev server 与 registry 安装尚未验证。 |
| Rspack/Rsbuild 与 Webpack 5 | **Supported** | Vue/React Rust-file 路径有具名 alpha source-tarball 验收。精确版本、浏览器与框架限制见[兼容性矩阵](./compatibility.md)。 |
| Vite+、Vue Vapor 与 Octane | **Experimental** | 各自有具名、范围更窄的 fixture。Octane 仍为私有，不在公开发布图内。 |
| Rollup、Turbopack、Webpack 4 与未列出的打包器 | **Not supported** | Turbopack 有已记录的 loader 边界复现，但不是源码编写集成。 |

## 浏览器与宿主范围

| 边界 | 状态 | 含义 |
| --- | --- | --- |
| 具名 Chromium fixture | **Supported** | 浏览器声明仅适用于具名的框架、打包器与 fixture 组合。 |
| Firefox | **Experimental** | 证据仅限具名的 Vue 源码路径。 |
| Safari、移动浏览器与 WebView | **Not supported** | 没有一般兼容性声明。 |
| Electron 与 Tauri | **Research** | 它们是宿主环境，需要具名产品证据，而不是替代的 Vooya 运行时。 |

## 渲染与生命周期

| 边界 | 状态 | 含义 |
| --- | --- | --- |
| 客户端挂载的 Rust 岛屿 | **Supported** | 宿主拥有路由与应用外壳；Rust 拥有其声明的子树与 Store 生命周期。 |
| SSR 安全的宿主容器 | **Experimental** | 具名 Nuxt 路径仅在服务器渲染宿主容器，Rust 只在浏览器挂载。见 [SSR 边界](./ssr-roadmap.md)。 |
| 服务端渲染 Rust DOM、hydration、slots 与 portals | **Not supported** | 这些不能由客户端岛屿或 adapter 测试推断。 |
| 保留状态的 Rust HMR | **Not supported** | 成功的 Rust 源码编辑会整页重载并丢失组件状态。 |
| 错误与释放 | **Supported** | load、mount、update、dispose 错误遵循已记录的生命周期边界；见[英文边界说明](../../project/beta-boundary.md)。 |

## ABI 与数据

| 边界 | 状态 | 含义 |
| --- | --- | --- |
| 拥有的 ABI v1 值 | **Supported** | 有限数字、bigint、可空、向量、元组与字符串键 map 有具名映射。 |
| 递归 schema、借用值、任意泛型、非字符串键 map 与零拷贝 TypedArray 视图 | **Not supported** | 不要从 Rust 或 TypeScript 类型语法推断传输支持。见[项目状态](./status.md)。 |
| 带类型的同步 Store 结果与独立产物 | **Current-source** | 需要匹配的源码构建包，且 Vite 证据更窄。见[兼容性矩阵](./compatibility.md)。 |
| Adapter factory `onNotify` | Vue 中 **Not supported** | React、Solid、Svelte 与 Octane 会转发 factory `onNotify`；Vue 的 `useVooyaStore` 没有该选项，并以无参形式调用 factory。见 [#255](https://github.com/vooyajs/vooya/issues/255)。 |

## 研究与安全

| 边界 | 状态 | 含义 |
| --- | --- | --- |
| 额外 provider、Go/Zig、WIT 与 Component Model 映射 | **Research** | Rust 仍是唯一一方源码语言。见[英文 provider 研究](../../project/language-provider-research.md)。 |
| 浏览器 IDE、远程编译与离线语言环境 | **Research** | 当前不提供浏览器内 Rust 编译器或远程构建服务。见 [Issue #181](https://github.com/vooyajs/vooya/issues/181)。 |
| 不受信任代码沙箱、隐式文件系统/网络/原生权限 | **Not supported** | 浏览器 WASM 与 Workers 不构成不受信任代码的安全模型。 |

## 保持准确

支持声明必须链接具名证据，并区分已发布、当前源码、实验与研究边界。Issue
[#230](https://github.com/vooyajs/vooya/issues/230) 跟踪机器可校验的 claim-evidence
索引。兼容性声明变化时更新本页，但版本相关的包细节仍保留在[项目状态](./status.md)与发布记录中。
