# KVM_LC 语言规范 v0.5

本文件描述 KVM_LC 内核（`kvm.js` 门面 + `kvm/` 分层模块）当前实现的可执行语义。
关键字区分大小写；标识符为 Unicode 字母开头（**支持中文**：`状态`、`分享好` 都可作名字）；
注释 `// …` 到行尾。三种自有后缀替身原生三件套：`.kvm`（结构/页面，替身 html）、
`.kvs`（样式，替身 css）、`.kvl`（逻辑，替身 js）。

## 1. 翻译阶段

```
.kvm 源码 → @use 解析(resolveUses：拉取 .kvs/.kvl 合并)
        → 分段(@page/@skin/@body/@mind) → 词法(Tokenize) → 语法(Parse)
        → 名字检查(check) → IR{ page, skin, body, mind }
        │
        ├─ 运行期：createRuntime(解释器) + render(自研渲染器)
        │        → 原生 DOM / <style> CSSOM / addEventListener
        └─ 导出期：translate() → { html, css, js } → kvmc 组装单文件原生 HTML
```

- 语法错误抛 `KvmError`，消息带 `源名:行:列`；`KVM.verify()` 把它变成
  永不抛异常的 `{ ok, errors[] }`。
- 同一源码两次 `translate()` 结果逐字节相同（确定性产物）。

## 2. 文件结构与 @use 拆分

```ebnf
file   = { "@use" 文件名 | "@need" 能力表 }, [ "@page" page-line ], section*；
section= ("@skin" | "@body" | "@mind"), 行*, "@done" ;
```

- `@page 名字 [title="…"]` 单行、可省略；`title` 缺省用页面名。
- `@skin/@body/@mind` 段必须以 `@done` 结束；**可以重复出现并按顺序合并**
  （`@use` 拼装后会出现多段）；空段合法。
- 段外只允许空行、`//` 注释与 `@use` 行；出现其他内容报错。

### 2.1 三后缀与 @use

| 后缀 | 角色 | 内容形态 |
| --- | --- | --- |
| `.kvm` | 页面（替身 html） | 完整段落文件：`@page` + `@body`，可内嵌 `@skin`/`@mind`，或用 `@use` 引入另两个 |
| `.kvs` | 样式（替身 css） | **裸段体**（直接写 @skin 段体，无需标记）或带 `@skin…@done` 的完整文件 |
| `.kvl` | 逻辑（替身 js） | **裸段体**（直接写 @mind 段体）或带 `@mind…@done` 的完整文件 |

- `@use 文件名` 只能引入 `纯名字.kvs` / `纯名字.kvl`（禁止路径）；相对页面所在目录。
- 引入文件可以再 `@use`（链式）；**循环引入报错**；层级上限 5。
- 未解析的 `@use` 直接 `parse` 会报错并指向 `resolveUses`；
  `boot`（fetch 适配器）与 `kvmc`/`build`（fs 适配器）已内置解析。

### 2.2 能力声明 @need（浏览器功能唯一通道）

页面**永远拼不出原生 API**（语言无成员访问宿主、无 eval、无全局对象）。要用浏览器
功能，必须在文件头声明能力，再调用虚拟机提供的同名函数：

```text
@need store, net          // 可多行、逗号分隔；能力名小写
@page demo
…
@mind
  fn go { httpGet("/api", 收到, 失败) }   // 未声明 net → 编译期报错
```

- **默认拒绝**：未声明 → 编译期静态报错（提示 `@need 能力名`），运行期也没有该函数；
- 未知能力名报错并列出全部可用能力；
- 回调写法：异步能力的回调位置**直接写函数名**（如 `收到`），响应到达时虚拟机带
  错误边界执行它（参数多退少补，多余参数截断）。

| @need 能力 | 虚拟机 API（自有词） | 代打的浏览器功能 |
| --- | --- | --- |
| `store` | `save(k,v)` `load(k)` `drop(k)` `storeKeys()` | localStorage（按 `kvm:页面:` 命名空间隔离） |
| `net` | `httpGet(url, ok, bad)` `httpPost(url, body, ok, bad)` | fetch（仅 http/https 白名单） |
| `clip` | `clipWrite(s)` `clipRead(ok, bad)` | 剪贴板 |
| `notice` | `notify(title, body)` | 系统通知 |
| `shake` | `shake(ms)` | 振动 |
| `where` | `geo(ok, bad)` | 地理定位（回调收 `{lat, lon, acc}`） |
| `full` | `fullOn()` `fullOff()` | 全屏（含 webkit 前缀兼容） |
| `share` | `share(title, text, ok, bad)` | 系统分享（用户取消不算故障） |
| `file` | `saveFile(name, content)` | Blob 下载 |
| `print` | `printPage()` | window.print |
| `view` | `vw()` `vh()` `toTop()` | 视口尺寸 / 回到顶部 |
| `device` | `lang()` `online()` `platform()` | 语言 / 在线状态 / 平台 |
| `sound` | `beep(freq, ms)` | WebAudio（含 webkit 前缀兼容） |
| `socket` | `sockOpen(url, onMsg, onOpen)` `sockSend(s)` `sockClose()` | WebSocket（仅 ws/wss；每页一条） |

能力层实现集中在 `kvm/caps.js` 单一文件（能力表 `CAPS` 是唯一事实源），
每个调用都做特性检测——浏览器没有该 API 时受控报错（错误边界隔离），页面不崩。
离线产物（translate）携带同一套实现（parity 测试卡住两边一致）。

## 3. @skin —— 样式段

行格式（空格分隔，行尾 `//` 注释）：

```
选择器   prop=value  prop=value …
```

- **选择器**（可多段组成后代链）：
  - 标签段只认自有标签：`box`、`row`… 编译为内核标记类 `.kvm-box`；
  - `.类名`、`#id`、复合 `box.card`、后代 `box .card`；
  - 原生标签（`div`/`h1`…）在选择器里同样被拒绝。
- **属性值**：裸值不能带空格（`width=50%`、`size=1.5rem` 合法）；带空格用引号
  （`shadow="0 2px 8px #0008"`）。纯数字对 px 属性自动补 `px`。
- 未知属性报错并列出可用词表。

### 3.1 自有样式词 → 原生 CSS

| 词 | CSS | 单位 | 词 | CSS | 单位 |
| --- | --- | --- | --- | --- | --- |
| `pad` | padding | px | `align` | text-align | — |
| `margin` | margin | px | `valign` | align-items | — |
| `gap` | gap | px | `justify` | justify-content | — |
| `bg` | background-color | — | `flow` | flex-direction | `row`/`col` | `wrap` | flex-wrap | `wrap`/`nowrap` |
| `fg` | color | — | `opacity` | opacity | — |
| `size` | font-size | px | `z` | z-index | — |
| `weight` | font-weight | — | `cursor` | cursor | — |
| `track` | letter-spacing | px | `line` | line-height | — |
| `width`/`height` | width/height | px | `over` | overflow | — |
| `round` | border-radius | px | `rotate` | transform | `rotate(Ndeg)` |
| `border` | border | 数字→`Npx solid currentColor` | `font` | font-family | — |
| `shadow` | box-shadow | — | `deco` | text-decoration | — |
| `pos` | position | `1`/`abs`→absolute、`rel`/`fixed`/`sticky`/`static` | `top`/`left`/`right`/`bottom` | top/left/right/bottom | px |
| `blur` | filter | 数字→`blur(Npx)` | `trans` | transition | `all <值>`（`none` 原样） |
| `aspect` | aspect-ratio | — | `fit` | object-fit | — |
| `sel` | user-select | — | `cols` | grid-template-columns | 数字→`repeat(N, minmax(0,1fr))` |
| `bgimg` | background-image | 只许 http/https/data:image（消毒后 `url("…")`） | | | |

| `anim` | animation-name | 预设：`fadein slidein slideup pulse bounce spin shake pop zoom`（→ `kvm-名`，keyframes 内核自带） |
| `dur` / `delay` | animation-duration / -delay | 纯数字=毫秒，或带 `ms`/`s` |
| `ease` | animation-timing-function | — |

**修饰词写在选择器最前**（自有写法，可叠加）：

- `hover` / `focus` / `active` → `:hover` / `:focus` / `:active` 后缀，如 `hover box flow=col`；
- `wide` → `@media (min-width: 768px)`，`narrow` → `@media (max-width: 767px)`，
  如 `wide col flow=row`、`hover wide box bg=red`。

内核默认样式（`.kvm-row` 弹性横排等）先于页面 @skin 注入，页面可覆盖。

## 4. @body —— 结构段

**缩进树**（空格，禁 Tab；顶层缩进必须一致；更深一级即为子节点，`}` 不需要）。
行首 token 必须是自有标签或 `when` / `for` / `else`。

```ebnf
element  = tag, { attr | text } ;
text     = "…"（可含 {{ 表达式 }}） | 裸词 | {{ 表达式 }} ;
when     = "when", 表达式, 子行*  [ "else", 子行* ] ;   // else 与 when 同缩进
for      = "for", 名字, [ "," 名字 ], "in", 表达式, 子行* ;
```

约束：
- **一个元素要么写文本，要么写子节点**，不能同时；
- 空元素 `field / check / img` 不能有子节点与文本；
- `stage` 由虚拟机注入，页面里手写报错；
- 属性值含空格必须加引号；引号值里的 `{{ }}` 与文本里的 `{{ }}` 同为插值。

### 4.1 自有标签 → 原生标签

| KVM | 原生 | 说明 | KVM | 原生 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `stage` | `div.kvm-stage` | VM 注入根 | `field` | `input[type=text]` | 空元素 |
| `box` | `div.kvm-box` | 通用容器 | `check` | `input[type=checkbox]` | 空元素 |
| `row` | `div.kvm-row` | 弹性横排 | `area` | `textarea` | 多行输入 |
| `col` | `div.kvm-col` | 弹性纵排 | `img` | `img` | 空元素 |
| `txt` | `span.kvm-txt` | 行内文本 | `link` | `a` | 链接 |
| `title` | `h1..h6` | `lvl=1..6` 定级 | `list` | `ul` | 列表 |
| `btn` | `button[type=button]` | 按钮 | `item` | `li` | 列表项 |
| `grid` | `div.kvm-grid` | 网格容器（配 `cols=N`） | `table` | `table` | 表格 |
| `trow` | `tr` | 表格行 | `tcell` | `td` | 单元格（`head=1`→`th`） |
| `vid` | `video` | 视频（`src` `auto` `mute`） | `aud` | `audio` | 音频（`auto` `mute` `loop`） |
| `board` | `canvas` | 画板（`w`/`h` 像素尺寸；配 `board*` 内建） | | | |

### 4.2 属性

| 写法 | 语义 |
| --- | --- |
| `id=x` `cls="a b"` | 原生 id / class（cls 支持 `{{ }}` 动态拼接） |
| `src=… href=… alt=…` | 原生属性 |
| `hint="…"` | → `placeholder` |
| `type=text` | field 的类型：text/password/number/email/search/date/time/color/range/tel/url/month/week/datetime-local |
| `lvl=1..6` | title 级别（编译期换标签，不写进属性） |
| `bind=状态名` | 双向绑定（field/area→`value`，check→`checked`） |
| `show=表达式` | 真假切换 `display:none` |
| `on:tap=inc` | 事件：值是调用式，`inc` 等价 `inc()` |
| `on:tap=add(2)` | 带参调用；参数在当前作用域求值 |
| `tip="…"` | → `title`（悬停提示） |
| `lines=N` | → `rows`（area 行数） |
| `off=1` | → `disabled`（0/缺省 = 移除） |
| `lock=1` | → `readonly` |
| `min=… max=… step=…` | 数字输入约束 |
| `new=1` | 链接新窗口打开：自动 `target=_blank` + `rel=noopener`（页面拿不到原窗句柄） |
| `auto=1 mute=1` | vid：→ `autoplay` / `muted` |
| `head=1` | tcell 表头：编译为 `th`（仅静态值） |
| `drag=表达式` | 拖动载荷（dragstart 时求值；元素自动 `draggable`） |
| `w=N h=N` | 元素像素尺寸属性（board/vid 常用 → `width`/`height`） |
| `loop=1` | aud/vid 循环播放 |
| `key="…"` | 配 `on:key` 的按键过滤（静态值，如 `key="Escape"`、`key="s"`） |

布尔属性（`off`/`lock` 等）真值写入空串、假值移除；别名在编译期与运行期同表生效。

事件词表：`tap`(click) `type`(input) `change` `enter`(keydown 过滤 Enter)
`focus` `blur` `dbl`(dblclick) `over`(pointerover) `out`(pointerout)
`long`（长按 500ms 合成） `move`(pointermove，画板连续绘制) `scroll`(元素滚动)
`right`(contextmenu，自动接管右键菜单) `resize`(窗口尺寸，挂 window 随页面回收)
`key`(keydown + `key=` 过滤) `drag`(dragstart，配 `drag=` 载荷)
`drop`(放置：自动允许 drop、记录载荷，`dropped()` 取)。

拖放配套：`on:drop` 的元素会把 `dragover` 自动 `preventDefault`；同元素若有
`on:over`/`on:out`，会在拖拽悬停/离开时触发（拖拽期的悬停反馈）。

## 5. @mind —— 逻辑段

语句**一行一条**（块用 `{}`，块内同样一行一条）；`//` 注释。

```ebnf
stmt = "state", 名, "=", 表达式, 换行            // 仅顶层
     | "let", 名, "=", 表达式, 换行              // 仅 fn/if/for 内
     | "fn", 名, ["(" 参数, … ")"], 块
     | "if", 表达式, 块, ["else", ("if"… | 块)]
     | "for", 名, ["," 名], "in", 表达式, 块
     | "while", 表达式, 块                       // 条件循环（10 000 轮熔断）
     | "break" | "continue"                     // 只允许出现在 for / while 里
     | "after", 表达式, 块                       // 一次性定时器（毫秒）
     | "every", 表达式, 块                       // 节拍定时器（毫秒）
     | "return", [表达式], 换行
     | 赋值目标, ("="|"+="|"-="|"*="|"/="|"%="), 表达式, 换行
     | 表达式, 换行 ;
```

`else` 允许换行后出现。`state`/`fn` 不能嵌套；`return`/`let` 只在函数语境；
`break`/`continue` 写在循环外在**编译期**报错。
`after`/`every` 由虚拟机登记（`dispose` 全部清理），块内执行受错误边界保护，
连续 5 次出错熔断停止。

### 5.1 表达式

优先级从低到高：

```
or  <  and  <  not  <  (is isnt == != < <= > >=)  <  (+ -)  <  (* / %)  <  一元 -  <  后缀  <  原子
```

- 逻辑词是 `and / or / not`；相等是 `is / isnt`（`== / !=` 为友好别名，语义
  同 `Object.is`，无隐式类型转换）。
- 原子：数字、字符串（`"…"` `'…'`，支持 `\n \t \\ \" \u{…}`）、`true/false/null`、
  名字、`(...)`、数组 `[a, b]`、对象 `{ k: v }`。
- 后缀：`a.b` 字段、`a[i]` 下标、`f(x)` 调用。**只能按名字调用**（函数不可当值）；
  唯二例外：能力回调参数与高阶内建 `map/filter/sortBy` 的参数位可直接写 `fn` 名。
- 只允许调用：`fn`、内建函数；对象原型方法不可达（无宿主逃逸面）。
- `+` 对字符串是拼接（任一侧为串），其余算术按 JS 数值语义。

### 5.2 赋值语义（copy-on-write）

给 `a.b.c = v` 赋值时沿路径**结构复制**再写回根：`items[i].done = …` 产生新的
`items` 数组引用 → 依赖 `items` 的列表/绑定随之重建。顶层 `state` 是唯一可写根；
局部变量（参数/`let`/循环变量）赋值同样按路径复制，但不回写状态。

### 5.3 内建函数

```
log(…)  len(x)  str(v)  num(v)  upper(s)  lower(s)  trim(s)  join(a, sep)
push(a, x) → 新数组   remove(a, i) → 新数组   has(o, k)  keys(o)  values(o)
now()  min(…)  max(…)  abs  floor  ceil  round  range(a, b)
title(s)  toast(s)  goto(page)

// v0.4 字符串
split(s, sep)  replace(s, from, to)  at(s, i)  startsWith(s, p)  endsWith(s, p)
includes(a, k)  repeat(s, n)  slice(a, from, to)  concat(a, b)  idxOf(a, x)
first(a)  last(a)  rev(a)
// v0.4 数组与算法
sum(a)  sortBy(a) / sortBy(a, "字段") / sortBy(a, "-字段") / sortBy(a, fn)
map(a, fn)  filter(a, fn)          // 参数位直接写 fn 名
// v0.4 数学 / 类型 / 编码 / 时间
clamp(x, lo, hi)  sqrt(x)  pow(x, y)  rand()  fixed(x, n)
type(v) → null/arr/num/str/bool/obj
encode(v) / decode(s)              // JSON 互转（存取复杂值）
day()  clock()  weekday()          // 当前日期 / 时间 / 星期数(0-6)，零参数
// v0.4 隔离审计
stats() → { states, effectsAlive, …, caps: { 每个能力函数的调用次数 } }

// v0.5 交互（虚拟机登记，页面 dispose 全回收）
hotkey("ctrl+s", fn)   // 应用级快捷键（ctrl/alt/shift/meta + 主键）
mouseX()  mouseY()      // 最近一次指针坐标（window 相对）
dropped()               // 最近一次 on:drop 收到的载荷（字符串）

// v0.5 画板（board 标签的绘图通道；页面拿不到裸 2d ctx）
boardClr(id)            // 清空
boardPen(id, color, w)  // 设笔（默认 #16213e / 2px）
boardLine(id, x1,y1,x2,y2)   boardBox(id, x,y,w,h)
boardFill(id, x,y,w,h)       boardDot(id, x,y,r)
boardTxt(id, x,y, text)      // 字号 = 笔宽×6
boardX(id)  boardY(id)       // 指针相对画板左上角坐标（绘制交互用）
```

`push/remove` **返回新数组不改原数组**（配合 copy-on-write 反应式模型）。
`map/filter` 对字符串按字符序列处理；`repeat` 次数封顶 10 万、结果封顶 100 万字符。

## 6. 反应式模型

- 每个 `state` 是一个信号单元；**依赖粒度 = state 变量**（读到 `u.name` 也订阅
  `u` 本身）。
- 渲染效果（文本插值、动态属性、`show`、`when`、`for`、绑定回写）在求值时收集
  读过的 state；state 置脏 → flush 重算。**局部变量不参与收集**。
- 事件处理器执行完同步 flush；输入绑定同步落地；其余变更走微任务批量 flush。
- `when` 只在真假翻转时重建分支（先销毁旧分支作用域再建新的）；`for` 在引用
  变化时整体重建（配合 copy-on-write）。分支作用域销毁时效果、监听器一并回收。

## 7. 运行期限制与故障内核

### 7.1 执行护栏

| 限制 | 值 | 越界表现 |
| --- | --- | --- |
| 单次事件/绑定执行步数 | 200 000 | `KvmError 执行超出步数上限` |
| `for` / `range` 项数 | 10 000 | `KvmError 超过 10 000 项` |
| 函数调用深度 | 100 | `KvmError 调用层数超过 100` |
| 表达式嵌套深度 | 100 | `KvmError 表达式嵌套过深` |
| 一次 flush 自我触发轮数 | 500（熔断） | 回收源头效果、清空队列，页面继续 |
| `while` 轮数 | 10 000 | `KvmError while 超过 10000 轮` |
| 字符串长度（`+` 拼接 / concat / encode） | 1 000 000 字符 | `KvmError 字符串超过上限`（防 `s = s + s` 撑爆内存） |
| 数组长度（push / concat） | 100 000 项 | `KvmError 数组超过上限` |
| 页面定时器（after/every 同时在册） | 1 000 个 | `KvmError 定时器超过上限`（after 触发后自动销账） |
| DOM 元素总量 | 20 000 个 | `KvmError 页面元素超过上限`（运行期与导出通道都计数） |
| 并发网络请求 | 32 路 + 15 秒超时 | 超限/超时走受控回调，悬挂请求被 AbortController 中止 |
| 原型链键 | `__proto__` `constructor` `prototype` | 读/写/字面量/赋值路径四路拦截（编译期 + 运行期 + 导出通道） |

### 7.2 故障内核（写得烂也兜底）

坏掉的永远只是局部，页面本体继续活着。所有故障统一走 `faults.report`
（计数、留痕、可挂钩画浮层）：

| 防线 | 隔离单位 | 熔断阈值 | 熔断动作 |
| --- | --- | --- | --- |
| 事件错误边界 | 单个 `on:` 处理器 | 连续 10 次出错 | 该处理器停用（不再响应） |
| 回调错误边界 | 能力异步回调（按函数名） | 连续 10 次出错 | 该回调停用 |
| 定时器错误边界 | 单个 `after`/`every` | 连续 5 次出错 | 该定时器停止 |
| 渲染效果边界 | 单个绑定/条件/列表效果 | 连续 8 次出错 | 该效果回收（UI 停更但页面活着） |
| 更新风暴熔断 | 一次 flush | 500 轮 | 清空脏队列并回收源头效果 |
| 效果配额 | 页面全部效果 | `maxEffects` 默认 100 000（80% 预警） | 超限抛受控错误 → 错误页 |
| 泄漏清扫 | 孤儿效果/作用域 | `sweep()` 与 boot 每 30 s | 回收订阅残余，`stats()` 可查账 |
| 能力审计 | 每次经虚拟机的浏览器功能调用 | — | `stats().caps` 按函数记账（含被拒绝的尝试），页面可自查 |

### 7.3 URL 消毒（防注入）

`href` / `src` 只放行白名单协议：`href` = http/https/mailto（+ 相对地址、`#` 锚点）；
`src` = http/https + `data:image/*`。判定前先剥掉空白与控制字符——浏览器解析 URL
会忽略 `\t\r\n`，直接判原文会被 `java\nscript:` 绕过，本层已覆盖该绕过面。
静态字面量在编译期拒绝；`{{ }}` 动态地址在渲染期消毒（危险协议置空）。

**产物转义**：单文件产物组装时，CSS 中的 `</style`、JS 中的 `</script` 与
`<!--` 一律转义 —— 页面字符串再怎么写也破不了产物文档结构。

`handle.stats()` 返回 `{ states, effectsAlive, effectsTotal, scopes, timers,
flushes, elementsCreated, domNodes, faults, budgetLeft }`；
`handle.sweep()` 手动清扫；`handle.faults()` 取故障快照。

## 8. 虚拟机启动与站点政策

1. 浏览器请求 `/` → 服务器返回**生成的引导外壳**（仓库无 `.html` 文件；外壳仅含
   空根节点 + 引导脚本 + 失败兜底，零页面内容）。
2. 外壳 `import('./kvm.js')` → `KVM.boot(root)`；失败则显示「虚拟机未启动，页面
   拒绝显示」。
3. BIOS 三步自检（核心 / 分析器 / 渲染器）→ 解析 `location.hash`（`#/名字.kvm`，
   仅允许 `[A-Za-z0-9_-]+.kvm`，拒绝路径穿越与其它后缀）。
4. `fetch('apps/名字.kvm')` 按 `text/plain` 取源码（无执行权）→ 按 `@use`
   依次拉取 `*.kvs` / `*.kvl` 合并 → 编译 → 渲染 →
   **页面在此之后才出现**；404/编译错误显示虚拟机风格错误页。
5. `hashchange` → 卸载旧实例（定时器/效果/作用域全清）→ 重走启动流程
   （每次打开应用都重新穿过虚拟机）。
6. 启动后自动清扫：每 30 s `sweep()` 一次兜底回收；故障在右下角画 ⚡ 浮层。

服务器放行的地址：`/`（外壳）、`/kvm.js` 与 `/kvm/{core,caps,mind,parser,
runtime,render,codegen,boot}.js`（内核白名单）、`/apps/*.{kvm,kvs,kvl}`（文本）；
`.html/.htm/.css` 与其余 `.js` 一律 404 并注明「后缀已被接管」；
`.mjs/.md/.json` 不对外提供；非 GET → 405。

## 9. 导出（离线三元组）

```js
const { html, css, js } = KVM.translate(src);
const file = KVM.assemble({ html, css, js });   // 单文件原生 HTML
```

- `html`：静态骨架（动态文本/属性/条件/列表以 `data-kvm-*` 标记与锚点注释表示）；
- `css`：内核默认样式 + 页面 @skin 的原生 CSS 全文；
- `js`：固定运行时前奏（信号/效果/元素构建/内建）+ 生成的函数表、状态、
  构建器与事件挂接 —— 与运行期解释器**同一 IR、同一语义**（`is`→`Object.is`、
  路径赋值→`setPath`、`for`→`__for`），但它是静态产物，不经 `eval` 执行。
- `node scripts/kvmc.mjs apps/x.kvm` 产出 `dist/x.html`；`dist/` 不被服务器提供，
  站点运行永远走虚拟机。
