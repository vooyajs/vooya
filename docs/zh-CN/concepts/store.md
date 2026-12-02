# Store

Vooya Store 是一个无 DOM 的 Rust/WASM 状态能力。它拥有实例级状态、快照、订阅、
声明的动作和释放语义，但不拥有页面或 DOM 子树。

当前生成的 Store 只发布快照变化，不会从 `#[voo::events]` 生成 Rust 到宿主的类型化
领域通知回调。该后续能力由 [Issue #153](https://github.com/vooyajs/vooya/issues/153)
跟踪。

本文中的“宿主”统一指承载 Vooya 的现有 Web 应用及其渲染器（renderer）。英文资料和 API 名称
中可能仍出现 `host`，但中文正文统一使用“宿主”。宿主负责页面、路由和周围的业务状态；
Store 负责一块可以由 Rust 可靠维护、又能被多个宿主视图消费的状态或计算能力。

## 从 Rust 到宿主

下面用一个购物车说明完整路径：在 Rust 中声明 Store，Vooya 生成可导入的模块，Vue、
React、Solid 或 Svelte adapter 再把同一个 Store 契约接入各自的响应式系统。

### 1. 在 Rust 中编写 Store

将文件保存为 `Cart.rs`：

```rust
use vooya as voo;

#[derive(voo::ToJs, PartialEq, Clone)]
pub struct CartSnapshot {
    pub count: u32,
}

#[derive(Default)]
pub struct Cart {
    count: u32,
}

#[voo::store]
impl Cart {
    #[voo::action]
    pub fn add(&mut self, amount: u32) {
        self.count += amount;
    }

    #[voo::snapshot]
    pub fn snapshot(&self) -> CartSnapshot {
        CartSnapshot { count: self.count }
    }
}
```

`#[voo::store]` 声明 Store 的公开边界，`#[voo::snapshot]` 定义宿主读取的状态形状，
`#[voo::action]` 定义宿主可以调用的同步动作。当前 ABI v1 从 Rust 的 `Default` 创建
实例；构造参数和异步动作暂不属于这一版边界。

### 2. 在 Vue 中使用

将 `.rs` 文件交给 Vooya bundler 适配器后，它会生成 `createCartStore` 和 `useCart`。
各 adapter 都优先使用生成的 `useCart`，并按宿主生命周期管理它创建的实例：

```vue
<script setup lang="ts">
import { useCart } from "./Cart.rs";

const { state, add } = useCart();
</script>

<template>
  <button type="button" @click="add(1)">
    Store {{ state?.count ?? 0 }}
  </button>
</template>
```

`useCart` 的名字来自 Rust Store 类型 `Cart`，不是文件名；如果类型名是
`ShoppingCart`，生成的 hook 就是 `useShoppingCart`。这是普通宿主框架用户的主入口。

### 3. 在 React 中使用

同一个 `Cart.rs` 在 React 中也生成同名、同 shape 的类型化 `useCart` hook。该 hook 通过
React 的 `useSyncExternalStore` 接入渲染：

```tsx
import { useCart } from "./Cart.rs";

export function CartButton() {
  const { state, add } = useCart();
  const count = state?.count ?? 0;

  return (
    <button type="button" onClick={() => add(1)}>
      Store {count}
    </button>
  );
}
```

### 4. 在 Solid 中使用

Solid 保持同名的 `useCart`，但 `state` 是符合 Solid 习惯的 accessor：

```tsx
import { useCart } from "./Cart.rs";

export function CartButton() {
  const { state, add } = useCart();
  return <button onClick={() => add(1)}>Store {state()?.count ?? 0}</button>;
}
```

### 5. 在 Svelte 中使用

Svelte 保持同名 `useCart`，但 `state` 是 `Readable`，模板通过 `$state` 自动订阅：

```svelte
<script>
  import { useCart } from "./Cart.rs";
  const { state, add } = useCart();
</script>

<button onclick={() => add(1)}>Store {$state?.count ?? 0}</button>
```

Vue 的 `state` 是响应式 `Ref`（在 template 中会自动解包），React 的 `state` 是当前
快照值，Solid 的 `state` 是 `Accessor`，Svelte 的 `state` 是 `Readable`；其中的
`undefined` 都表示异步 WASM Store 尚未 ready。这些框架差异不改变生成名称、action、
所有权和错误契约。需要自己管理
实例、共享 Store 或编写 adapter 时，才使用对应 adapter 导出的底层
`useVooyaStore`。

## 稳定契约与框架适配

Vue、React、Solid 和 Svelte 的生成入口保持同一组名称与字段；内部响应式和生命周期
实现可以不同，但四者消费的是同一个 Store 对象、ABI、通知顺序和释放语义。生成器内部只产出
包含 factory 与 actions 的 framework-neutral bridge，再由各 adapter 包装；这避免把
框架条件堆进 Rust/WASM 生成器，也不强迫三种框架使用不自然的同一种响应式容器。

| 层级 | 是否跨框架 | 说明 |
| --- | --- | --- |
| Rust Store schema / ABI | 是 | 快照、订阅、声明动作和 `dispose()` |
| `createCartStore()` | 是 | 返回相同的 Store 对象契约；模块加载可以是异步的 |
| 生成的 `useCart()` | 是（公开字段） | 返回 `state` 和类型化 action；`state` 容器遵循当前框架习惯 |
| `useVooyaStore` | 否（高级 API） | 供自定义集成、共享实例和 adapter 作者管理底层生命周期 |

跨框架真正稳定的边界是：

- `getSnapshot()`：读取当前快照；
- `subscribe(listener)`：监听快照变化并可取消订阅；
- 声明的同步 action：执行 Rust 拥有的状态转换；参数和成功返回值使用 owned ABI v1；
- `dispose()`：释放订阅、listener 和其他由实例拥有的资源。

React、Solid、Svelte 和当前 Vue 源码支持自定义 Store 工厂通过
`onNotify` 发送无类型通知。各适配器的工厂签名见[API 参考](../reference/api.md)。

生成 action 现在保留成功返回值：`()` 返回 `undefined`，`Result<T, JsValue>` 成功时返回
`T`、失败时抛出错误。支持 `Result`、`std::result::Result`、`core::result::Result`
及完整路径的前导 `::`；成功类型可以使用 Rust alias，但整个 `Result` 的 alias 不属于
可识别的失败签名。此能力尚未发布，需要同时更新 core/provider 并重新构建。

factory 与 hook 都保留输出类型。React/Solid hook 未 ready 时可能返回 `undefined`，
非 void action 的声明包含该情况；Vue/Svelte 在未 ready 时抛错，应在 snapshot 可用后调用。
失败不会回滚已发生的状态修改；dispatch 先更新 snapshot 并通知，再返回结果或抛错。
snapshot 没变时保持引用且不通知。返回值使用输出方向的类型元数据；borrowed/递归类型
会报源位置错误，没有元数据的手写转换仍明确标为 `unknown`。

因此，当前设计不是“每个框架各自定义一套 Store”。beta 阶段保持框架特有的消费
层，以保证各自的生命周期语义正确；后续如果需要统一开发者体验，可以在共享 Store
契约之上增加命名一致的生成式便利 API，但不能牺牲框架正确的生命周期处理。

## 类型化领域通知

当前源码允许在同步 action 上用 `#[voo::action(event = "saved")]` 声明事件。
`self` 后的第一个参数为注入的 `&mut StoreEvents<Receipt>`，action 通过
`events.emit(receipt)?` 发送载荷。每个启用通知的 action 声明一个事件名，可以多次
发送。同一个 Store 的事件名必须唯一，以 ASCII 小写字母开头，其余字符可以是字母和数字。
载荷沿用已有的 owned ABI。

由 `createCartStore()` 创建的实例可以通过 `subscribeDomain(listener)` 订阅。
回调收到带 `name` 和 `payload` 的事件，TypeScript 按 `name` 缩窄载荷类型。
调用 action 时只传普通参数。生成的 `useName()` 继续提供 state 与 actions。

`emit` 先编码载荷，Store 更新快照后才同步发送已排队的通知。action 若随后报错，
已成功排队的通知仍会发出。取消订阅或释放实例会结束后续通知。领域通知和快照变化
使用独立订阅，快照未变化时也可以发送领域通知。
完整示例见[英文 Store 文档](../../concepts/store.md#typed-domain-notifications)。

## 所有权与释放

Store 默认是实例级的。一个 Component 或宿主服务可以拥有一个 Store；多个消费者也可以
共享它，但必须由独立的所有者（owner）负责生命周期。Vue 的 `disposeOnUnmount` 是
底层自定义集成的显式选项；四个 adapter 生成的 `useName()` 入口都会随各自的
component/owner 生命周期释放自己创建的实例。

不要把 Store 当作全局 singleton。共享 Store 时先确定所有者，并由所有者在结束时调用
`dispose()`。如果需要 Rust 同时拥有局部渲染树，请使用 [Component](./component.md)；
Store 与 Component 可以组合，但不会隐式共享生命周期。

## ABI v1 边界

快照字段、action 参数和返回值使用共享的 ABI v1 映射，值必须是 owned 且符合声明的
schema。异步 action、borrowed value、任意 generic 和 zero-copy typed array 尚未属于
当前边界。详见 [Rust 编写指南](../guide/rust-file-authoring.md) 与
[API 参考](../reference/api.md)。

## Snapshot 诊断

当前源码会在替换上一次成功构建产物之前，拒绝已解析具名 `ToJs` Store snapshot 中无法
表示的字段和递归引用。错误包含字段路径；作者宏提供位置元数据时，还会标出实际
Rust 源码位置。旧 schema v1 仍可读取；没有位置元数据时只报告已知文件和字段路径，
不编造行号。诊断已随 `@vooya/provider-rust@0.2.0-alpha.1` 发布，源码位置由
`@vooya/core@0.2.0-alpha.0` 提供；见[发布版本图](../project/next-release.md)。

Snapshot 应使用 `String` 等 owned ABI-v1 值，避免借用字段和递归结构。泛型公开
类型继续由 Rust 宏拒绝。快照身份、订阅、动作和释放语义不变。

Schema v2 中，手写转换默认显式标记为 opaque，生成带说明注释的 `unknown`；明确的
命名引用缺少记录则构建失败。旧 v1 无法区分这两种情况，继续以 `unknown` 处理缺失元数据。
仅有 `FromJs` 输入 schema 不会提供手写 `ToJs` 的输出形状；没有输出元数据时 snapshot
保持 `unknown`。详见[英文 schema 设计](../../contribute/rust-schema.md)。
