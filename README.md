# KVM-LC

**KVM_LC** = 自有语法的前端翻译层 + **kvm 网页虚拟机**。
仓库里不存在 `.html` / `.css` / `.js` 页面 —— 网页只用三种**自有后缀**：
**`.kvm`**（结构，替身 html）、**`.kvs`**（样式，替身 css）、**`.kvl`**（逻辑，替身 js），
全部写在自己的语法里；浏览器打开站点时**必须先启动 kvm 虚拟机**，
由虚拟机把它们翻译成原生 HTML 节点、CSS 样式表和事件行为，页面才会出现。
小页面一个 `.kvm` 写完；大项目用 `@use` 拆成三后缀多文件（见下文）。
要用浏览器功能（存储/网络/通知/剪贴板…）必须先 **`@need` 声明能力**，
再调用虚拟机提供的 API —— 页面永远接触不到原生接口（见「能力层」）。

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
   （一个空根节点 + 引导脚本，外壳本身没有任何页面内容）。外壳先加载虚拟机
   （`/kvm.js` 门面 + `/kvm/*.js` 内核模块，白名单放行），虚拟机画完 BIOS 后
   `fetch('apps/*.kvm')`（按 `text/plain` 获取，源码无执行权），
   再按 `@use` 依次拉取 `*.kvs` / `*.kvl` 合并，编译成 IR，然后：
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
npm test          # 66 个用例：编译器 / 解释器 / 渲染器 / 故障内核 / 服务器政策
npm run serve     # http://localhost:8080  → 引导外壳 → kvm 虚拟机 → 页面
npm run build     # apps/*.kvm → dist/*.html（原生单文件出口）
npm run kvmc -- apps/todo.kvm -o dist   # 编译单个应用（自动解析 @use）
```

打开 `http://localhost:8080/#/counter.kvm`：先看到 KVM BIOS（核心/分析器/渲染器
三步自检），然后计数器页面才被“翻译”出来。换 `#/todo.kvm`、`#/guide.kvm` 换应用。
**系统性教程见 [TUTORIAL.md](TUTORIAL.md)（使用教学，从第一课到大型项目组织）。**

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
| `.kvm` | ✅ `apps/*.kvm`，`text/plain` | ✅ 页面后缀（替身 html） | 结构，可内嵌样式/逻辑或 `@use` 拆分 |
| `.kvs` | ✅ `apps/*.kvs`，`text/plain` | ✅ 样式后缀（替身 css） | 内容即 `@skin` 段体，由 `@use` 引入 |
| `.kvl` | ✅ `apps/*.kvl`，`text/plain` | ✅ 逻辑后缀（替身 js） | 内容即 `@mind` 段体，由 `@use` 引入 |
| `.html` / `.htm` | ❌ 404「后缀已被接管」 | ❌ 不存在 | 引导外壳由服务器生成，不是文件 |
| `.css` | ❌ 404「后缀已被接管」 | ❌ 不存在 | 样式在 `@skin` 段 / `.kvs` |
| `.js` | ⚠️ 只放行 `/kvm.js` 与 `/kvm/*.js` | ⚠️ 仅内核模块 | 虚拟机本体；逻辑在 `@mind` / `.kvl` |
| `.mjs` | ❌ 不对外提供 | 工具脚本 | 服务器/编译器/测试，不参与网页运行 |

编译器侧同样把关：`@body` 里写原生标签（`div`/`h1`/`input`…）直接报错
「不认原生标签」，选择器里出现原生标签同理 —— 想逃出自有语法，两道门都锁着。

## 仓库结构

```
kvm.js                 内核门面（分层导出，浏览器入口 /kvm.js）
kvm/core.js            错误、词表（标签/样式词/事件）、内核样式、故障内核、URL 消毒
kvm/caps.js            能力层：14 类能力 / 32 个虚拟机 API（浏览器功能唯一通道）
kvm/mind.js            mind 语言词法 + 语法（@mind 段的自有语言）
kvm/parser.js          分段 / @use 解析 / @skin / @body / 整体编译 / 静态检查
kvm/runtime.js         解释器：状态信号 + 依赖收集 + flush + 定时器（DOM 无关）
kvm/render.js          自研渲染器：IR → 原生 DOM（createElement + textContent）
kvm/codegen.js         翻译器：IR → 原生三元组（离线导出通道）
kvm/boot.js            mount / 路由 / boot / KVM 门面对象
server/serve.mjs       零依赖服务器：生成引导外壳、后缀接管、内核模块白名单
apps/counter.kvm       计数器：状态 / 事件 / 双向绑定 / when-else / 标题联动
apps/todo.kvm          待办结构（@use 拆分示范：+ todo.kvs 样式 + todo.kvl 逻辑）
apps/guide.kvm         指南：全部自有标签与样式词展示 + hash 路由跳转
apps/caps.kvm          能力展示：@need 声明 → 存档/通知/剪贴板/视口/声音/分享
scripts/kvmc.mjs       编译 CLI：.kvm → 单文件原生 HTML（自动解析 @use）
scripts/build.mjs      批量构建 + 预检 → dist/
test/run.mjs           测试套件（66 用例）；test/fakedom.mjs 为 Node 端 DOM 桩
SPEC.md                语言规范（词法/语法/语义/翻译表/限制/故障内核）
TUTORIAL.md            使用教学：从第一课到大型项目组织
```

## 内核 API

```js
import { KVM } from './kvm.js';

KVM.parse(src, name)        // .kvm → IR（抛 KvmError，带 行:列）
KVM.verify(src, name)       // 永不抛异常的检查报告 { ok, errors[] }
KVM.resolveUses(src, io)    // 解析 @use：io.read(name) 拉取 .kvs/.kvl 并合并
KVM.mount(src, root, opt)   // 编译 + 渲染进 root → { call, get, set, stats, sweep, faults, dispose }
KVM.boot(root, opt)         // 虚拟机启动：BIOS → 路由 → fetch → @use → 编译 → 页面
KVM.translate(src)          // → { html, css, js } 原生三元组
KVM.assemble(triple)        // → 单文件原生 HTML 字符串
KVM.routePage(hash)         // #/todo.kvm → todo.kvm（拒绝路径穿越与非 .kvm）
KVM.faults                  // 故障内核：report / snapshot / reset / setHook
KVM.CAPS / KVM.CAP_GATE     // 能力表（唯一事实源）与 函数→能力 静态门
```

测试注入点：`mount/boot` 的 `hooks`（`log/toast/title/goto`）、`document`、`fetch`、
`delay`、`maxEffects`、`autoSweep`；服务器 `node server/serve.mjs --port 0`
支持随机端口（测试用）。

## 能力层：浏览器功能的唯一通道（v0.3）

页面源码里**没有任何原生 API 的拼法**：语言没有成员访问宿主、没有 eval、没有全局
对象。想用浏览器功能，两步走：

```text
@need store, net, notice          ← 第一步：声明（可多行，逗号分隔）
…
  fn go { httpGet("/api", 收到, 失败) }   ← 第二步：调用虚拟机 API
  fn 收到(data, status) { … }             ← 回调直接写函数名
```

- **默认拒绝**：未声明就调用 → 编译期报错并提示 `@need 能力名`；运行期也没有该函数；
- **14 类能力 / 32 个 API**：`store` 存储 · `net` 网络 · `clip` 剪贴板 · `notice`
  通知 · `shake` 振动 · `where` 定位 · `full` 全屏 · `share` 分享 · `file` 下载 ·
  `print` 打印 · `view` 视口 · `device` 设备信息 · `sound` 声音 · `socket` 长连接
  （完整词表见 SPEC §2.2 与 TUTORIAL 附录）；
- **单点维护**：全部实现在 `kvm/caps.js` 一个文件，能力表 `CAPS` 是唯一事实源，
  加能力 = 表里加一行 + 两处实现，parity 测试自动卡住遗漏 —— 审计、修漏洞、
  AI 改动都只看这一层；
- **强兼容**：每个调用都做特性检测（含 `webkit` 前缀回退），浏览器没有该 API 时
  受控报错并被错误边界隔离，页面绝不裸崩；
- **带安全约束**：`net` 只许 http/https、`socket` 只许 ws/wss、`store` 按页面
  命名空间隔离；`href`/`src` 全链路 URL 消毒（抗 `java\nscript:` 换行绕过）；
- **导出同语义**：`translate()` 的离线产物携带同一套能力实现（测试卡一致）。

演示：`http://localhost:8080/#/caps.kvm`（存档、通知、剪贴板、视口、声音、分享）。

## 语法大扩容与隔离加固（v0.4）

**语法足够写复杂网页**（虚拟机负责翻译成浏览器认识的原生三元组）：

- **循环与控制**：`while` / `break` / `continue`（写在循环外编译期报错；`while`
  10 000 轮熔断）；
- **内建函数 60+**：字符串（`split replace at startsWith endsWith includes repeat
  slice concat idxOf first last rev`）、数组算法（`sum map filter sortBy`——参数位
  直接写 `fn` 名）、数学类型（`clamp sqrt pow rand fixed type`）、编解码
  （`encode/decode` JSON 互转）、时间（`day clock weekday` 零参数取当前时间）、
  审计（`stats()`）；
- **新标签**：`grid`（网格）、`table / trow / tcell`（表格，`head=1` → `th`）、
  `vid`（视频，`auto/mute`）；
- **新属性**：`tip`(→title) `lines`(→rows) `off`(→disabled) `lock`(→readonly)
  `min max step` `new`（新窗口 + 自动 `rel=noopener`）`head`；
- **新事件**：`on:dbl` 双击、`on:long` 长按（500ms 合成）、`on:over / on:out`；
- **新样式词**：`pos top left right bottom blur trans aspect fit sel cols bgimg`
  ＋ 状态修饰词 `hover / focus / active` 写在选择器最前（如 `hover box flow=col`）。

**隔离同样加固**（再烂的页面也冲不破）：

| 护栏 | 上限 | 拦什么 |
| --- | --- | --- |
| 字符串长度 | 1 000 000 字符 | `s = s + s` 指数膨胀撑爆内存 |
| 数组长度 | 100 000 项 | 无脑 `push` 吃满内存 |
| 页面定时器 | 1 000 个同时在册 | `after` 滥建（触发后自动销账） |
| `while` 轮数 | 10 000 轮 | 条件写错的死循环 |
| 能力审计 | `stats().caps` | 每次浏览器功能调用按函数记账（含被拒绝的尝试），页面可自查 |
| 长按 / 新窗口 | 渲染器合成 | `on:long` 500ms 才触发；`new=1` 强制 `_blank + noopener`，页面拿不到原窗句柄 |

## 原生级表达力与兜底加固（v0.5）

**原生 HTML/CSS/JS 能做的，KVM_LC 也能做**（全部经虚拟机翻译，页面零原生语法）：

| 原生能力 | KVM_LC 写法 |
| --- | --- |
| Canvas 绘图 | `board` 标签 + `boardClr/boardPen/boardLine/boardBox/boardFill/boardDot/boardTxt`（页面拿不到裸 ctx）+ `boardX/boardY` 指针相对坐标 |
| 文件拖放 | `drag=表达式` 载荷 · `on:drag` 拖起 · `on:drop` 放下（自动允许 drop）· `dropped()` 取载荷 · `on:over/out` 拖拽悬停反馈 |
| 快捷键 | `hotkey("ctrl+s", 处理函数)`（虚拟机登记，dispose 全回收）· 元素级 `on:key=fn key="Escape"` |
| 滚动/右键/窗口 | `on:scroll` · `on:right`（自动接管右键菜单）· `on:resize`（挂 window，随页面回收） |
| 指针绘制 | `on:move`（元素内移动）+ `mouseX()/mouseY()` |
| 音频 | `aud` 标签（`auto/mute/loop`） |
| 动画 | `anim=spin/fadein/slidein/slideup/pulse/bounce/shake/pop/zoom` + `dur=2s` `delay` `ease`（keyframes 内核自带） |
| 响应式 | 选择器修饰词 `wide`（≥768px）/ `narrow`（<768px），可与 `hover/focus/active` 叠加 |

**兜底再加固（写烂了、有泄漏、有安全问题也冲不破）**：

| 防线 | 行为 |
| --- | --- |
| 原型链保护 | `__proto__ / constructor / prototype` 在**读、写、字面量、赋值路径**四路拦截（编译期 + 运行期 + 导出通道三层），页面摸不到原型链 |
| DOM 元素上限 | 20 000 个（运行期与导出通道都计数），超限受控报错而非浏览器卡死 |
| 产物转义 | 页面字符串含 `</style> / </script> / <!--` 时产物自动转义，破不了单文件文档结构 |
| 全仓审计加固（v0.5.1） | 服务器错误页反射转义（防 XSS）；样式值禁 `; { } < >` 与换行（防 CSS 注入）；`sourceName` 进产物前转义（防 JS 注入）；`range` 先检查后分配、`join/str/split` 补 100 万/10 万封顶、HTTP 响应体 2MB 上限、结构/语句嵌套 500/300 层上限（全部 KvmError 受控） |
| 网络护栏 | HTTP **15 秒超时自动中止**（悬挂请求不吃内存）+ **32 路并发上限**，失败走受控回调 |
| 指针/快捷键/画笔清理 | window 监听、hotkey、拖放状态、画笔缓存全部登记，页面 dispose 一律回收 |
| 既有兜底 | 故障日志 300 条封顶、字符串 100 万字符、数组 10 万项、定时器 1000 个、`while` 10000 轮、效果 10 万配额（见 v0.4） |

## 故障内核：写得烂也兜底（v0.2）

页面代码可以写得很烂，坏掉的永远只是局部 —— 虚拟机负责兜底：

| 防线 | 行为 |
| --- | --- |
| 事件错误边界 | `on:` 处理器运行期出错 → 隔离上报，页面继续；连错 10 次该处理器熔断停用 |
| 回调错误边界 | 能力异步回调出错 → 隔离上报；连错 10 次该回调熔断停用 |
| 渲染效果边界 | 单个绑定/条件/列表出错 → 隔离上报；连错 8 次该效果熔断回收 |
| 更新风暴熔断 | 依赖自我触发超过 500 轮 → 回收源头效果、清空队列，页面不死循环 |
| 效果配额 | `maxEffects` 默认 100 000，达 80% 预警，超限受控拒绝（错误页而非浏览器卡死） |
| 定时器登记 | `after`/`every` 全部登记，`dispose` 一律清理；连错 5 次熔断停止 |
| 泄漏清扫 | `stats()` 账本（状态/效果/作用域/定时器/节点/故障），`sweep()` 回收孤儿，boot 每 30s 自动清扫 |
| 故障浮层 | `faults` 统一计数留痕，boot 在右下角画 ⚡ 提示（`faultOverlay:false` 可关） |

执行护栏（编译期与运行期双重）：单次事件 200 000 步、`for` 10 000 项、`while` 10 000 轮、
调用深度 100、表达式深度 100、flush 风暴熔断 500 轮、字符串 100 万字符、数组 10 万项、
定时器 1000 个（见上表）。

## 大型项目怎么组织

- **三个后缀拆分**：`.kvm` 只写 `@page + @body`，`@use xxx.kvs` 引样式、
  `@use xxx.kvl` 引逻辑（见 `apps/todo.*`）。文件可以链式引入，循环引入会被拒绝。
- **内核分层**：内核本身按 `core → mind → parser → {runtime, render, codegen} → boot`
  分层在 `kvm/` 目录，单向依赖无环，`kvm.js` 只是门面 —— 改一层不动其他层。
- **应用间共享**：多个 `.kvm` 可以 `@use` 同一个公共 `.kvs`（公共皮肤）或 `.kvl`（公共逻辑）。
- **部署**：`npm run build` 把每个页面连同其 `@use` 一起编译成独立单文件出口。

## 设计约束（v0.2）

- 反应式粒度 = **state 变量**：绑定读到哪个 state，哪个 state 变了就重算；
  对象/数组赋值走 **copy-on-write**（`items[i].done = …` 会换新引用，列表整体重建）。
- 一个元素**要么写文本，要么写子节点**；`field/check/img` 是空元素。
- 无 `eval` / `new Function`：运行期是树遍历解释器，导出期是代码生成
  （字符串拼接出 JS 文本，不回执行）。
- 页面永不直接接触原生 API：DOM 全部由渲染器创建，事件全部经错误边界。

## 致谢

架构灵感来自 [Tyu / JLC Kernel](https://github.com/YiranrumengQAQ/Tyu)：
编译器与虚拟机两段式、`.jlc` 纯文本应用、Bootloader 先行、页面去原生化。
KVM_LC 把这套思路落到自己的语法与「后缀全面接管」上。
