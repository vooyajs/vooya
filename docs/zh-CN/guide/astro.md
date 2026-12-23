# Astro 客户端岛屿

Vooya 复用 Astro 官方的 Vue 集成，不需要自定义 Astro 渲染器。已验证路径为
Astro 7.3.2、`@astrojs/vue` 7.0.2、`@vooya/vue` 和 `@vooya/vite`。

```js
import vue from "@astrojs/vue";
import { vooya } from "@vooya/vite";
import { defineConfig } from "astro/config";

export default defineConfig({
  integrations: [vue()],
  vite: { plugins: [vooya({ framework: "vue" })] },
});
```

在 Vue 包装组件中导入普通 `.rs` 组件，并用 `client:only="vue"` 挂载该包装组件，
在其 fallback 槽中提供可读 HTML。当前证据覆盖客户端挂载、基础类型 props、
带类型的自定义事件、scoped CSS、共享 WASM 初始化、销毁/重新挂载以及静态输出。
不承诺 SSR 或 hydration 支持。

Astro 会使用多个 Vite 环境。Vooya 让初始 Rust 构建在每个插件实例上幂等，并在
HMR 中忽略其生成的 `.vooya` 工作区。发布验证会先在 dev 中挂载，再在干净 consumer
中依次运行 `astro check` 和 `astro build`。

参见完整的 [Math Plot Astro 示例](https://github.com/vooyajs/vooya/tree/main/examples/math-plot-astro)。
