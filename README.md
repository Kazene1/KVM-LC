# KVM-LC

**KVM_LC** = 自有语法的前端翻译层 + **kvm 网页虚拟机**。
仓库里不存在 `.html` / `.css` / `.js` 页面 —— 一切网页只用一种后缀 **`.kvm`**，
结构 / 样式 / 逻辑全部写在自己的语法里；浏览器打开站点时**必须先启动 kvm 虚拟机**，
由虚拟机把 `.kvm` 翻译成原生 HTML 节点、CSS 样式表和事件行为，页面才会出现。

```
.kvm 源码 ──► 分段(@page/@skin/@body/@mind) ──► 词法 ──► 语法 ──► IR
                                                                    │
              ┌─────────────────────────────────────────────────────┤
              ▼ 运行期（站点强制）                                  ▼ 离线出口
   kvm 虚拟机：解释器 + 自研渲染器                    KVM.translate() → {html, css, js}
   → 原生 DOM / CSSOM / addEventListener              → kvmc 生成单文件原生 HTML
```

> 语法设计参考了 [YiranrumengQAQ/Tyu](https://github.com/YiranrumengQAQ/Tyu)（JLC 内核）的思路：
> 语言/字节码/虚拟机分离、页面去 `.html` 化、Bootloader 先行。KVM_LC 在其上换了
> 一整套**更简单的自有词表**（自有标签、自有样式词、自有逻辑词），并把「后缀接管」
> 做成了服务器 + 编译器双重强制。

## 浏览器怎么认识 KVM_LC？—— 翻译机制

浏览器只认识原生 html/css/js，**永远不会直接认识 `.kvm`**。KVM_LC 用两条通路完成翻译：

1. **运行期翻译（站点强制走这条）**：`server/serve.mjs` 只发出一个最小引导外壳
   （一个空根节点 + 引导脚本，外壳本身没有任何页面内容）。外壳先加载 `kvm.js`，
   虚拟机画完 BIOS 后 `fetch('apps/*.kvm')`（按 `text/plain` 获取，源码无执行权），
   编译成 IR，然后：
   - `@skin` → 拼成原生 CSS 文本，注入 `<style>`（CSSOM）；
   - `@body` → `document.createElement` 逐个建**原生节点**（全程不用 `innerHTML`）；
   - `@mind` → 解释器执行；状态是信号，绑定/条件/列表是依赖追踪的渲染效果，
     事件挂在原生 `click` / `input` / `keydown` 上。
   浏览器最终看到的全是原生 DOM —— 但**源码里一行原生语法都没有**。
2. **离线翻译（出口形态）**：`KVM.translate(src)` 直接产出原生三元组
   `{ html, css, js }`；`node scripts/kvmc.mjs apps/counter.kvm` 把它组装成
   单文件 `dist/counter.html`（真正的原生 HTML，双击即开）。`dist/` 只是翻译出口，
   **不参与站点运行** —— 站点上服务器仍然拒绝一切 `.html`。

## 30 秒上手

```bash
npm test          # 49 个用例：编译器 / 解释器 / 渲染器 / 翻译器 / 服务器政策
npm run serve     # http://localhost:8080  → 引导外壳 → kvm 虚拟机 → 页面
npm run build     # apps/*.kvm → dist/*.html（原生单文件出口）
npm run kvmc -- apps/todo.kvm -o dist   # 编译单个应用
```

打开 `http://localhost:8080/#/counter.kvm`：先看到 KVM BIOS（核心/分析器/渲染器
三步自检），然后计数器页面才被“翻译”出来。换 `#/todo.kvm`、`#/guide.kvm` 换应用。

## 一个 .kvm 长什么样

```text
@page counter title="KVM 计数器"

@skin
  box.card pad=28 round=18 bg=#111c2e          // 自有样式词 → 原生 CSS
  btn pad=12 bg=#2563eb fg=#fff
@done

@body
  col cls=card                                  // 自有标签 → 原生节点
    title lvl=1 "计数 {{ count }}"
    btn on:tap=inc "+1"                         // 自有事件 → 原生监听器
    when count >= 10
      txt "到 10 了！"
    else
      txt "继续点"
@done

@mind
  state count = 0                               // 自有逻辑词 → 信号 + 解释执行
  fn inc { count = count + 1 }
@done
```

## 后缀接管政策（双重强制）

| 后缀 | 站点（服务器） | 仓库 | 说明 |
| --- | --- | --- | --- |
| `.kvm` | ✅ `apps/*.kvm`，按 `text/plain` 提供 | ✅ 唯一的页面后缀 | 结构+样式+逻辑合一 |
| `.html` / `.htm` | ❌ 404「后缀已被接管」 | ❌ 不存在 | 引导外壳由服务器生成，不是文件 |
| `.css` | ❌ 404「后缀已被接管」 | ❌ 不存在 | 样式在 `@skin` 段 |
| `.js` | ⚠️ 只放行 `/kvm.js` | ⚠️ 仅内核 `kvm.js` | 虚拟机本体；逻辑在 `@mind` 段 |
| `.mjs` | ❌ 不对外提供 | 工具脚本 | 服务器/编译器/测试，不参与网页运行 |

编译器侧同样把关：`@body` 里写原生标签（`div`/`h1`/`input`…）直接报错
「不认原生标签」，选择器里出现原生标签同理 —— 想逃出自有语法，两道门都锁着。

## 仓库结构

```
kvm.js                 虚拟机内核（编译器 + 解释器 + 自研渲染器 + 翻译器），唯一 .js
server/serve.mjs       零依赖服务器：生成引导外壳、执行后缀接管、提供 apps/*.kvm
apps/counter.kvm       计数器：状态 / 事件 / 双向绑定 / when-else / 标题联动
apps/todo.kvm          待办：for 列表 / 路径赋值 copy-on-write / 回车提交 / 空态分支
apps/guide.kvm         指南：全部自有标签与样式词展示 + hash 路由跳转
scripts/kvmc.mjs       编译 CLI：.kvm → 单文件原生 HTML
scripts/build.mjs      批量构建 + 预检 → dist/
test/run.mjs           测试套件（49 用例）；test/fakedom.mjs 为 Node 端 DOM 桩
SPEC.md                语言规范（词法/语法/语义/翻译表/限制）
```

## 内核 API

```js
import { KVM } from './kvm.js';

KVM.parse(src, name)        // .kvm → IR（抛 KvmError，带 行:列）
KVM.verify(src, name)       // 永不抛异常的检查报告 { ok, errors[] }
KVM.mount(src, root, opt)   // 编译 + 渲染进 root，返回 { call, get, set, dispose }
KVM.boot(root, opt)         // 虚拟机启动：BIOS → 路由 → fetch → 编译 → 页面出现
KVM.translate(src)          // → { html, css, js } 原生三元组
KVM.assemble(triple)        // → 单文件原生 HTML 字符串
KVM.routePage(hash)         // #/todo.kvm → todo.kvm（拒绝路径穿越与非 .kvm）
```

测试注入点：`mount/boot` 的 `hooks`（`log/toast/title/goto`）、`document`、`fetch`、
`delay`；服务器 `node server/serve.mjs --port 0` 支持随机端口（测试用）。

## 设计约束（v0.1）

- 反应式粒度 = **state 变量**：绑定读到哪个 state，哪个 state 变了就重算；
  对象/数组赋值走 **copy-on-write**（`items[i].done = …` 会换新引用，列表整体重建）。
- 一个元素**要么写文本，要么写子节点**；`field/check/img` 是空元素。
- 执行护栏：单次事件 20 0000 步、`for` 10 000 项、调用深度 100、flush 10 000 轮。
- 无 `eval` / `new Function`：运行期是树遍历解释器，导出期是代码生成（字符串拼接出 JS 文本，不回执行）。

## 致谢

架构灵感来自 [Tyu / JLC Kernel](https://github.com/YiranrumengQAQ/Tyu)：
编译器与虚拟机两段式、`.jlc` 纯文本应用、Bootloader 先行、页面去原生化。
KVM_LC 把这套思路落到自己的语法与「后缀全面接管」上。
