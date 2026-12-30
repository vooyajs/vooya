# 接入已有的 Wasm 发行包

**这项工作还在研究阶段。** Vooya 目前支持通过 [Rust `.rs` 文件](../guide/rust-file-authoring.md)开发组件和 Store，尚未提供公开的预编译 Wasm 加载或 provider 注册接口。

大厅的下载进度到了 **100%**，游戏还在读取存档。玩家什么时候能开始操作，只有游戏自己知道。

做微前端的团队也会遇到类似的问题。用 iframe 就能把页面嵌进来，启动、通信和退出时的清理工作由谁协调？

## 接入第二款游戏，哪些地方需要改？

我们希望游戏团队交付 JavaScript 入口、Wasm 和数据文件后，平台就能接入，无需拿到源码重新编译。只要导出格式相同，理想情况下就只需对接新游戏特有的行为。

- **适配器**负责找到这种格式需要的文件，按引擎的要求启动和关闭运行时。React 和 Vue 页面可以共用这份适配器。
- **宿主应用**沿用进度条、重试按钮和清理逻辑。打开商店时请求游戏暂停，玩家离开时结束这次会话。
- **每款游戏**在场景可玩时通知大厅，并提供暂停、恢复和退出的方式。

[另一次 Draco 解码实验](https://github.com/vooyajs/vooya/issues/183#issuecomment-8195766548)里，React 组件已经卸载，服务器上仍能看到 Wasm 下载连接。适配器主动终止 Worker 后，这次请求才被取消。

## 用两个计数器验证共享初始化

为 [#176](https://github.com/vooyajs/vooya/issues/176) 编写的 Vite 内部测试使用可信的本地文件，包括 JavaScript 加载器、已编译的 Wasm 计数器和配套数据文件。在仓库根目录运行以下命令，测试会用 Chromium 验证开发和生产预览两种环境。

```sh
npm ci
npx playwright install chromium
npm run test:provider-loader
```

禁用 HTTP 缓存后，单独调用同一个加载器两次，Wasm 和数据文件各请求两次，`WebAssembly.compile` 也调用两次。接下来，两个计数器通过 Vooya 共享同一个初始化函数。测试让数据请求返回 HTTP 503，两个计数器都收到错误。**一起重试成功时，两个文件各请求一次，`WebAssembly.compile` 只调用一次。** 失败那次单独统计。

关掉一个计数器，另一个还能继续计数。两个都关掉再挂载，新计数器从初始值开始，两个文件都无需重新请求。

手写代码共享同一个 Promise 也能避免重复初始化。这里只统计请求和 API 调用，无法据此推断浏览器内部做了多少编译工作、用了多长时间或占用了多少内存。

游戏是用来说明需求的例子。更多背景见 [provider 研究（英文）](../../project/language-provider-research.md)和[范围讨论](https://github.com/vooyajs/vooya/issues/245)。
