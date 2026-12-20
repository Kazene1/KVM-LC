# KVM_LC 使用教学（TUTORIAL）

从零学会用 KVM_LC 写网页。全程只用**自有后缀**（`.kvm` / `.kvs` / `.kvl`）和
**自有词表**——不写一行原生 html / css / js；写出来的东西全部由 **kvm 虚拟机**
翻译成浏览器认识的原生页面。

```bash
npm test          # 先跑测试，看到「全部测试通过」再开始
npm run serve     # 打开 http://localhost:8080
```

---

## 第 1 课：认识虚拟机（页面必须先穿过它）

打开 `http://localhost:8080`，你会依次看到：

1. **引导外壳**：服务器发回的最小空壳（仓库里没有 `.html` 文件，外壳是生成的）；
2. **KVM BIOS**：虚拟机自检画面（核心 / 分析器 / 渲染器三步）；
3. **页面**：虚拟机 `fetch` 到 `apps/counter.kvm`，编译、渲染，页面才诞生。

记住这条铁律：**源码没有执行权**。服务器把 `.kvm` 当纯文本给（`text/plain`），
只有虚拟机有权读它、编译它、把它画成原生 DOM。`.html` / `.css` 后缀在站点上
一律 404「已被接管」，`.js` 只放行虚拟机本体。

---

## 第 2 课：第一个页面

新建 `apps/hello.kvm`（服务器只认 `apps/` 下的纯名字）：

```text
@page hello title="你好，KVM_LC"

@body
  box cls=card
    title lvl=1 "你好，{{ name }}！"
    txt "这一页从 .kvm 翻译而来。"
@done
```

- `@page` 是单行：页面名 + 可选 `title`；
- `@body` 是**缩进树**：一级缩进一个层级（空格，禁 Tab）；
- `{{ name }}` 是插值——现在还没有 `name`，先写死字符串也行：
  把那行改成 `title lvl=1 "你好，KVM_LC！"`；
- 每个段落用 `@done` 收尾。

访问 `http://localhost:8080/#/hello.kvm` 看效果。

**原生标签一律不认**：`div`、`h1`、`input` 写进 `@body` 会直接报错
「不认原生标签」——这是特性，不是 bug。

---

## 第 3 课：样式 @skin（自有样式词）

在 `hello.kvm` 里加一段（放在 `@body` 前后都行）：

```text
@skin
  stage bg=#0f172a fg=#e2e8f0 font=ui-monospace,Menlo,monospace
  box.card pad=28 round=18 bg=#111c2e width=460 shadow="0 12px 32px #00000060"
  title size=26 weight=800 fg=#7dd3fc
  txt fg=#94a3b8 size=14
@done
```

规则：

- 每行 = 选择器 + 一串 `词=值`；词表见附录 A（`pad` `bg` `fg` `size` `round`…）；
- 裸值不能带空格（`width=50%`），带空格要加引号（`shadow="0 2px 8px #0008"`）；
- 纯数字对像素属性自动补 `px`（`pad=28` → `padding:28px`）；
- 选择器也只认自有标签（`box.card`、`.类名`、`#id`、后代 `box .card`）。

这些词最后被翻成原生 CSS 注入 `<style>`——浏览器看到的是标准 CSS，
但你的源码里没有一个 CSS 属性名。

---

## 第 4 课：逻辑 @mind（状态与动作）

```text
@mind
  state name = "世界"
  state count = 0

  fn hello {
    toast("你好，" + name + "！")
  }

  fn add {
    count = count + 1
  }
@done
```

- `state` 只能写在 `@mind` 顶层；它是**信号**——谁读它、谁就随它更新；
- `fn` 是动作；语句**一行一条**（没有分号）；
- 运算词：`and or not is isnt`（`== !=` 是友好别名）；字符串拼接用 `+`；
- 内建函数：`len str num upper trim join push remove has keys values
  min max abs floor ceil range now title toast goto …`（附录 A）；
- `push` / `remove` **返回新数组**（配合 copy-on-write，反应式模型靠新引用触发更新）。

把插值和状态接起来：

```text
@body
  box.cls
    title lvl=1 "你好，{{ name }}！"
    txt "count = {{ count }}"
    btn on:tap=add "点我 +1"
@done
```

---

## 第 5 课：交互（事件、绑定、钩子）

```text
@body
  col cls=card
    field bind=name hint="输入你的名字"
    btn on:tap=hello "打招呼"
    txt "count = {{ count }}"
    btn on:tap=add "+1"
    btn on:tap=reset "清零"
@done

@mind
  state name = "世界"
  state count = 0

  fn hello { toast("你好，" + name + "！") }
  fn add { count = count + 1 }
  fn reset { count = 0 }
@done
```

- 事件词：`on:tap`（点击）、`on:type`（输入）、`on:change`、`on:enter`（回车）、
  `on:focus`、`on:blur`；值是**调用式**，`inc` 等价 `inc()`，也可 `add(2)` 带参；
- `bind=状态名`：输入框 ↔ 状态双向同步（field/area 绑 `value`，check 绑 `checked`）；
- 钩子：`toast("…")` 弹提示、`title("…")` 改标签页标题、`goto("todo.kvm")` 换页面。

---

## 第 6 课：条件与列表（when / for）

```text
@body
  box.cls
    title lvl=2 "待办 {{ doneCount() }}/{{ len(items) }}"
    row cls=input
      field bind=draft hint="要做什么？" on:enter=add
      btn on:tap=add "加入"
    when len(items) == 0
      txt cls=empty "还没有任务"
    else
      list
        for it, i in items
          item
            when it.done
              row
                txt cls="task done" "{{ it.text }}"
                btn on:tap=toggle(i) "恢复"
            else
              row
                txt cls=task "{{ it.text }}"
                btn on:tap=toggle(i) "完成"
                btn on:tap=del(i) "删除"
@done
```

- `when 表达式` + 可换行的 `else`（同缩进）；
- `for 变量, 序号 in 表达式`；`i` 是可选序号变量；
- **copy-on-write**：`items[i].done = not items[i].done` 会换新引用，
  列表随之整体重建——这不是低效，是反应式模型的确定性来源；
- `push(items, x)` / `remove(items, i)` 返回新数组，赋回 `items` 才生效。

---

## 第 7 课：三后缀拆分 @use（大项目第一步）

小页面一个 `.kvm` 写完（结构+样式+逻辑都在里面）；页面变大后拆成三个后缀：

**`apps/shop.kvm`**（结构，替身 html）：

```text
@page shop title="商店"
@use shop.kvs
@use shop.kvl

@body
  box.cls
    title lvl=1 "商店 · {{ len(goods) }} 件"
    list
      for g in goods
        item on:tap=pick(g) "{{ g.name }} — {{ g.price }}"
@done
```

**`apps/shop.kvs`**（样式，替身 css）——**直接写 @skin 段体，不用写标记**：

```text
box.cls pad=24 round=16 bg=#111c2e
list gap=8
item pad=14 round=10 bg=#1e293b fg=#e2e8f0
```

**`apps/shop.kvl`**（逻辑，替身 js）——**直接写 @mind 段体**：

```text
state goods = [
  { name: "键盘", price: 299 },
  { name: "鼠标", price: 99 }
]
state picked = null

fn pick(g) {
  picked = g
  toast("你选了 " + g.name)
}
```

规则：

- `@use 名字.kvs` / `@use 名字.kvl`——只能是**纯名字**（不许带路径），相对页面目录；
- 引入的文件可以再 `@use`（链式）；**循环引入会被拒绝**；最多 5 层；
- 也可以写成带标记的完整文件（`@skin … @done`），虚拟机原样合并；
- 打开页面时虚拟机按引用顺序拉取：`.kvm` → `.kvs` → `.kvl`（测试里可看到这个顺序）；
- `node scripts/build.mjs` / `npm run kvmc` 会自动解析 `@use` 再编译。

多个页面可以 `@use` **同一个** `.kvs`（公共皮肤）或 `.kvl`（公共逻辑）——
这就是 KVM_LC 的“共享组件库”雏形。

---

## 第 8 课：定时器 after / every

```text
@mind
  state tick = 0

  after 1000 {
    toast("一秒钟过去了")
  }

  every 500 {
    tick = tick + 1
  }
@done
```

- `after 毫秒 { … }` 一次性；`every 毫秒 { … }` 节拍；
- **全部登记在虚拟机名下**：页面销毁（换页 / dispose）时一律清理，绝不留后台回调；
- 块内出错被隔离上报；**连续 5 次出错该定时器熔断停止**——写得烂也不会拖垮页面。

---

## 第 9 课：写错了会怎样（故障内核）

KVM_LC 的兜底哲学：**坏掉的永远只是局部，页面本体继续活着。**

| 你写错了… | 虚拟机怎么办 |
| --- | --- |
| 事件里访问 `null` 字段 | 报错隔离，页面继续；右下角 ⚡ 提示；连错 10 次该按钮停用 |
| 绑定里写了个自触发的表达式 | 更新风暴 500 轮熔断：回收源头效果，页面不死循环 |
| 渲染效果反复抛错 | 连错 8 次该效果回收（这一处 UI 停更，别处照常） |
| 定时器里一直报错 | 连错 5 次该定时器停止 |
| 页面结构臃肿到 10 万效果 | 80% 预警；超限**受控拒绝**（清晰错误页），浏览器不会卡死 |
| 页面离场 | dispose 清空状态、效果、作用域、定时器；boot 每 30 秒再自动清扫一次 |

自查账本：

```js
// 浏览器控制台（页面已挂载时）
KVM.faults.snapshot()        // { count, entries[] } 最近故障
document.querySelector('#kvm-root') && window.__kvmHandle?.stats()
// → { states, effectsAlive, scopes, timers, flushes, elementsCreated, domNodes, faults, … }
window.__kvmHandle?.sweep()  // 手动泄漏清扫
```

编译期错误（拼错词、缺 `@done`、原生标签…）永远走**另一条路**：
带 `源名:行:列` 的 `KvmError`，404/编译失败时虚拟机画错误页，页面不出现。

---

## 第 10 课：大型项目组织与可维护性

**1. 页面按三后缀拆**（第 7 课）：结构 / 样式 / 逻辑分离，公共部分抽成共享
`.kvs` / `.kvl` 被多个页面 `@use`。

**2. 应用目录约定**：

```
apps/
  home.kvm  home.kvs  home.kvl      # 首页
  shop.kvm  shop.kvs  shop.kvl      # 商店
  shared/base.kvs                   # 公共皮肤（@use shared/base.kvs —— 名字须纯名，
                                    #  实际放根目录或与页面同级，见下）
```

> `@use` 只收纯名字（防路径穿越），所以共享文件与页面**同放 `apps/` 根**，
> 用前缀区分（`shared-base.kvs`）。

**3. 内核本身也是分层维护的**（改内核时看这里）：

```
kvm/core.js     词表与故障内核         ← 加标签/样式词在这里
kvm/mind.js     语言词法+语法          ← 加语句/运算符在这里
kvm/parser.js   分段/@use/检查         ← 加段落规则在这里
kvm/runtime.js  解释器（DOM 无关）     ← 加运行语义在这里
kvm/render.js   自研渲染器             ← 加渲染行为在这里
kvm/codegen.js  离线翻译器             ← 导出通道，与运行期同 IR 同语义
kvm/boot.js     启动/路由/KVM 门面
kvm.js          门面：只做 re-export
```

依赖单向：`core → mind → parser → {runtime, render, codegen} → boot`，无环。
服务器按**白名单**只放行这 8 个内核文件（`/kvm.js` + `/kvm/*.js`）。

**4. 改语言的正确姿势**：词表（标签/样式词/事件/内建函数）都在 `core.js` 集中
声明；新语法走 mind（解析）→ parser（检查）→ runtime（执行）→ codegen（导出）
四件套，**每加一个语义都有测试位**（`test/run.mjs` 按层分节，直接复制相邻用例）。

**5. 质量闸门**：`npm test`（66 用例）+ `npm run build`（确定性产物，两次逐字节
相同）。CI/提交前跑这两条即可。

---

## 第 11 课：导出与部署

站点运行永远走虚拟机；`dist/` 只是**翻译出口**（真要给别人一个双击即开的
原生 HTML 时用）：

```bash
node scripts/kvmc.mjs apps/shop.kvm -o dist   # 单个页面（自动解析 @use）
npm run build                                  # 全部应用 → dist/
```

产物是真正的原生 html/css/js 单文件（`text/html`），但**仓库与服务器仍然拒绝
一切 `.html`**——出口和站点是两回事。

```js
// 编程接口
import { KVM } from './kvm.js';
const triple = KVM.translate(src);   // { html, css, js } 确定性三元组
const file = KVM.assemble(triple);   // 单文件 HTML 字符串
```

---

## 第 12 课：能力声明与虚拟机 API（浏览器功能唯一通道）

页面**不允许**直接调浏览器的任何功能——语言里根本拼不出来（无成员访问宿主、
无 eval、无全局对象）。所有浏览器功能走两步：**先声明，再调用虚拟机 API**。

### 12.1 声明：@need

```text
@need store, net, notice        // 文件头，可多行，逗号分隔
@page demo
…
```

没声明就调用 → **编译期直接报错**：`调用 save() 需要在文件头声明 @need store`。
声明了但浏览器没有这个 API → 运行期受控报错（右下角 ⚡），页面继续活着。

### 12.2 调用：14 类能力、32 个虚拟机函数

| @need | 函数 | 干什么 |
| --- | --- | --- |
| `store` | `save(k,v)` `load(k)` `drop(k)` `storeKeys()` | 本地存档（按页面命名空间隔离） |
| `net` | `httpGet(url, 收到, 失败)` `httpPost(url, body, 收到, 失败)` | 网络请求（只许 http/https） |
| `clip` | `clipWrite(s)` `clipRead(收到, 失败)` | 剪贴板 |
| `notice` | `notify(标题, 正文)` | 系统通知 |
| `shake` | `shake(毫秒)` | 振动 |
| `where` | `geo(收到, 失败)` | 定位（收到({lat, lon, acc})） |
| `full` | `fullOn()` `fullOff()` | 全屏 |
| `share` | `share(标题, 正文, 收到, 失败)` | 系统分享 |
| `file` | `saveFile(文件名, 内容)` | 下载文件 |
| `print` | `printPage()` | 打印 |
| `view` | `vw()` `vh()` `toTop()` | 视口宽高 / 回顶部 |
| `device` | `lang()` `online()` `platform()` | 语言 / 在线 / 平台 |
| `sound` | `beep(频率, 毫秒)` | 蜂鸣声 |
| `socket` | `sockOpen(url, 收到消息, 已连上)` `sockSend(s)` `sockClose()` | 长连接（只许 ws/wss） |

**回调写法**：异步函数的回调位置直接写函数名（不用引号、不用箭头）——

```text
@need net
@mind
  fn 查天气 {
    httpGet("https://api.example.com/weather", 好了, 糟了)
  }
  fn 好了(data, status) {
    toast("拿到了：" + data)
  }
  fn 糟了(msg) {
    toast("失败：" + msg)
  }
```

回调由虚拟机带错误边界执行：回调里写崩了只坏它自己（连错 10 次该回调停用），
页面和网络能力都不受影响。

### 12.3 安全与兼容（为什么这样设计）

- **默认拒绝**：不声明就没有这个函数——页面对浏览器能力的可见面 = `@need` 清单；
- **单点维护**：全部实现在 `kvm/caps.js` 一个文件；能力表 `CAPS` 是唯一事实源，
  加能力 = 表加一行 + 运行时/导出各一份实现，**parity 测试**自动卡住遗漏；
- **强兼容**：每个调用先特性检测（含 `webkit` 前缀回退），没有就受控报错；
- **带约束**：`net` 仅 http/https、`socket` 仅 ws/wss、`store` 页面级命名空间、
  `href`/`src` 全链路 URL 消毒（编译期 + 渲染期，抗换行绕过）；
- **导出同语义**：`dist/` 单文件产物携带同一套能力实现。

上手就看演示页：`#/caps.kvm`（存档 / 通知 / 剪贴板 / 视口 / 声音 / 分享）。

> 小知识：标识符**支持中文**——`fn 分享好`、`state 数量` 都合法，回调名随便起。

## 第 13 课：循环、高阶函数与隔离护栏（v0.4）

复杂网页离不开三件事：**循环**（算、找、攒）、**高阶工具**（排、筛、映射）、
**护栏**（写烂了也冲不破）。这一课全讲完。

### 13.1 while / break / continue

```text
@mind
  state tip = ""
  fn guess {
    let target = 7
    let i = 0
    while i < 100 {
      i = i + 1
      if i == 3 { continue }     // 跳过本轮
      if i > target { break }    // 提前退出
    }
    tip = "找到 " + str(i)
  }
@done
```

- `break` / `continue` **只能写在 `for` / `while` 里** —— 写在外面编译期直接报错；
- `while` 最多跑 **10 000 轮**：条件写错变成死循环时，虚拟机熔断并报告，
  页面不会卡死浏览器。

### 13.2 字符串与数组工具箱

```text
@mind
  fn demo {
    let line = "kvm-lc,rocks"
    let parts = split(line, ",")        // ["kvm-lc", "rocks"]
    let head = slice(parts[0], 0, 3)    // "kvm"
    let nums = [3, 1, 2]
    let total = sum(nums)               // 6
    let joined = join(rev(parts), "-")  // "rocks-kvm-lc"
    return [len(parts), head, total, joined]
  }
@done
```

常用一批：`split replace at startsWith endsWith includes repeat slice concat
idxOf first last rev sum` —— 语义与直觉一致，完整表见 SPEC §5.3。

### 13.3 map / filter / sortBy：把循环交给内建

```text
@mind
  state ranking = []
  fn double(x) { return x * 2 }
  fn isBig(x) { return x >= 3 }
  fn calc {
    let xs = [1, 2, 3, 4]
    let doubled = map(xs, double)        // [2, 4, 6, 8]
    let big = filter(xs, isBig)          // [3, 4]
    ranking = sortBy(doubled, "-")       // [8, 6, 4, 2] 降序
  }
@done
```

- **参数位直接写 `fn` 名**（`map(xs, double)`）——这是全语言唯一允许函数出现
  在值位置的地方，编译器只在这里放行；
- `sortBy(列表)` 升序、`sortBy(列表, "字段")` 按对象字段、`"-字段"` 降序、
  `sortBy(列表, fn)` 按键函数；`map/filter` 对字符串按字符处理。

### 13.4 表格、网格与视频

```text
@body
  table
    trow
      tcell head=1 "名字"      // head=1 → 表头单元格 th
      tcell head=1 "分数"
    for r in ranking
      trow
        tcell "{{ r.name }}"
        tcell "{{ r.score }}"
  grid cls=gallery             // 配 @skin 的 cols=N 变成真网格
  vid src="intro.mp4" auto=1 mute=1    // autoplay + muted
@done
```

新标签：`grid` `table` `trow` `tcell` `vid`；配套属性 `head` `lines` `min`
`max` `step` `auto` `mute`；`tip="…"` 悬停提示（→title）、`off=1` 禁用、
`lock=1` 只读、`new=1` 链接强制新窗口（自动 `_blank + noopener`）。

### 13.5 新事件：双击 / 长按 / 悬停进出

```text
@body
  box on:dbl=zoom "双击放大"
  box on:long=del "长按删除（500 毫秒）"
  box on:over=preview on:out=hide "悬停预览"
@done
```

`on:long` 由虚拟机合成：**按下不放满 500ms 不触发**，触屏长按与鼠标长按一致。

### 13.6 隔离护栏：写烂了也冲不破

| 护栏 | 上限 | 拦住什么 |
| --- | --- | --- |
| 字符串长度 | 1 000 000 字符 | `s = s + s` 指数膨胀 |
| 数组长度 | 100 000 项 | 无脑 `push` 吃内存 |
| 定时器 | 1 000 个同时在册 | 滥建 `after/every`（after 触发后自动销账） |
| `while` | 10 000 轮 | 死循环 |
| `repeat` | 10 万次 / 100 万字符 | `repeat("x", 999999999)` |
| 能力审计 | `stats().caps` | 每次浏览器功能调用都记账，页面可自查 |

```text
@mind
  fn audit {
    let c = stats().caps            // 如 { save: 3, httpGet: 1 }
    toast("本页浏览器功能调用：" + str(len(keys(c))))
  }
@done
```

**练习**：做一个成绩排行板 —— `field` 输入姓名与分数（`bind` 绑定），
`btn` 点击后 `push` 进 `state` 列表，`table` 里用 `sortBy(list, "-score")`
展示名次；给每行加 `on:long` 长按移除该行；页脚用 `stats().caps` 显示
本页共调用了多少次浏览器功能。

---

## 第 14 课：原生能做的都能做 —— 画板、拖放、快捷键、动画与响应式

原生 HTML/CSS/JS 能干的活，KVM_LC 全都能干 —— 只是全部**经由虚拟机翻译**，
页面里依旧零原生语法、零裸 API。

### 14.1 画板 board：像 canvas 一样画画

```text
@body
  board id="pad" w="480" h="320" on:move=paint
  btn on:tap=wipe "清空"
@done
@mind
  fn paint {
    boardPen("pad", "#4ade80", 2)
    boardDot("pad", boardX("pad"), boardY("pad"), 2)
  }
  fn wipe { boardClr("pad") }
@done
```

- 画笔与图形：`boardPen` 设色设宽 · `boardLine` 线 · `boardBox` 描边矩形 ·
  `boardFill` 填充矩形 · `boardDot` 圆点 · `boardTxt` 文字 · `boardClr` 清空；
- `boardX("pad") / boardY("pad")` = 指针相对画板左上角的坐标 —— 画到哪跟到哪；
- 页面**永远拿不到裸 2d ctx**，所有绘制都是受控内建（找不到画板 = 受控报错）。

### 14.2 拖放：drag 载荷 + dropped() 接收

```text
@body
  box drag="苹果" on:drag=lift "苹果（拖我）"
  box on:over=glow on:out=dim on:drop=take "篮子（放这里）"
@done
@mind
  state msg = ""
  fn lift { msg = "拿起来了" }
  fn glow { }
  fn dim { }
  fn take { msg = "篮子里收到：" + dropped() }
@done
```

- `drag=表达式` 在 **dragstart 时求值**成载荷（可以写 `drag="{{item}}"` 动态载荷）；
- 带 `on:drop` 的元素**自动允许放置**；同元素的 `on:over`/`on:out` 会在拖拽
  悬停/离开时触发，用来做高亮反馈；
- `dropped()` 返回最近一次放下的载荷字符串。

### 14.3 快捷键：hotkey 与 on:key

```text
@mind
  fn save { toast("已保存") }
  fn close { toast("已关闭") }
  hotkey("ctrl+s", save)     // 应用级：写在 @mind 顶层，页面离场自动回收
@done
@body
  box on:key=close key="Escape" "按 Esc 关闭"
@done
```

- `hotkey("ctrl+s", fn)` 支持 `ctrl / alt / shift / meta`（cmd/win）组合，
  命中时自动 `preventDefault`（不会弹浏览器的保存框）；
- 元素级 `on:key=fn key="按键名"` 只在该元素聚焦/事件范围内过滤单键。

### 14.4 滚动 / 右键 / 窗口 / 指针

```text
@body
  list on:scroll=loadMore
  box on:right=menu "右键有自定义菜单"
  box on:resize=relayout "窗口尺寸变化时重排"
@done
@mind
  fn loadMore { toast("到底了，加载下一页…") }
  fn menu { toast("自定义菜单：虚拟机已接管右键") }
  fn relayout { toast("窗口变成了 " + str(mouseX()) + "," + str(mouseY())) }
@done
```

- `on:scroll` 滚动加载；`on:right` **自动接管**原生右键菜单（自己画菜单）；
- `on:resize` 挂在窗口上，随页面 dispose 回收（不会泄漏旧监听）；
- `mouseX()/mouseY()` 随时可读最近指针坐标。

### 14.5 动画与响应式

```text
@skin
  box anim=pulse dur=1.5s
  title anim=slidein dur=0.4s
  wide row flow=row
  narrow row flow=col
  hover wide btn bg=#16a34a
@done
```

- 预设 9 种：`fadein slidein slideup pulse bounce spin shake pop zoom`，
  keyframes **内核自带**（`dur` 纯数字=毫秒，或写 `2s`；配 `ease` 调节奏）；
- `wide`（≥768px）/ `narrow`（<768px）把整条规则包进媒体查询 —— 一行做出
  手机/桌面两套排版，还能与 `hover/focus/active` 叠加。

### 14.6 兜底再加固（写烂了也冲不破）

| 防线 | 行为 |
| --- | --- |
| 原型链保护 | `__proto__ / constructor / prototype` 读、写、字面量、赋值路径全拦截 —— 页面摸不到原型链，`{}.constructor` 这类逃逸写法编译期就报错 |
| 元素上限 | 20 000 个 DOM 元素，超限受控报错（浏览器不卡死） |
| 产物转义 | 页面字符串里的 `</style>` `</script>` 自动转义，破不了单文件产物 |
| 网络护栏 | HTTP 15 秒超时 + 32 路并发上限，悬挂请求被中止、失败走受控回调 |
| 监听回收 | hotkey / 窗口 resize / 指针跟踪 / 画笔缓存全部登记，dispose 一律清干净 |

**练习**：做一个「白板」—— `board` 上 `on:move` 画线（`boardPen` 换色按钮
切换颜色），`drag` 一个色块丢进画板区域 `on:drop` 换笔色（`dropped()` 读色号），
`hotkey("ctrl+z", …)` 暂不支持撤销就换成 `hotkey("ctrl+s", …)` 存档，
页脚显示 `mouseX(), mouseY()` 实时坐标与 `stats().caps` 调用账本。

---

## 附录 A：词表速查

**自有标签**（22）：`stage` `box` `row` `col` `txt` `title` `btn` `field`
`area` `check` `list` `item` `img` `link` `grid` `table` `trow` `tcell` `vid`
＋ `aud` `board`
（→ 原生 `div/span/h1..h6/button/input/textarea/ul/li/img/a/table/tr/video`，
全部带 `.kvm-*` 类；`tcell head=1` → `th`）

**样式词**（39）：`pad` `margin` `gap` `bg` `fg` `size` `weight` `track`
`width` `height` `round` `border` `shadow` `align` `valign` `justify`
`flow` `wrap` `opacity` `z` `cursor` `line` `over` `font` `deco` `rotate`
＋ v0.4：`pos` `top` `left` `right` `bottom` `blur` `trans` `aspect` `fit`
`sel` `cols` `bgimg`
＋ v0.5：`anim` `dur` `delay` `ease`
（状态修饰词写在选择器最前：`hover` `focus` `active`，如 `hover box flow=col`）

**属性**：`id` `cls` `src` `href` `alt` `hint` `type` `lvl` `bind` `show`
＋ `tip` `lines` `off` `lock` `min` `max` `step` `new` `head` `auto` `mute`
＋ v0.5：`drag` `w` `h` `loop` `key`

**事件**：`on:tap` `on:type` `on:change` `on:enter` `on:focus` `on:blur`
＋ `on:dbl` `on:long`（500ms 长按） `on:over` `on:out`
＋ v0.5：`on:move` `on:scroll` `on:right` `on:resize` `on:key` `on:drag` `on:drop`

**语句关键字**：`state` `let` `fn` `if` `else` `for` `in` `while` `break`
`continue` `return` `after` `every`

**修饰词**（@skin 选择器最前，可叠加）：`hover` `focus` `active` `wide` `narrow`

**能力函数**（先 `@need` 声明，见第 12 课）：`save` `load` `drop` `storeKeys`
`httpGet` `httpPost` `clipWrite` `clipRead` `notify` `shake` `geo` `fullOn` `fullOff`
`share` `saveFile` `printPage` `vw` `vh` `toTop` `lang` `online` `platform`
`beep` `sockOpen` `sockSend` `sockClose`

**运算词**：`and` `or` `not` `is` `isnt`（别名 `==` `!=`）+ `+ - * / % < <= > >=`

**内建函数**：`log` `len` `str` `num` `upper` `lower` `trim` `join` `push`
`remove` `has` `keys` `values` `now` `min` `max` `abs` `floor` `ceil` `round`
`range` `title` `toast` `goto`
＋ v0.4 字符串：`split` `replace` `at` `startsWith` `endsWith` `includes`
`repeat` `slice` `concat` `idxOf` `first` `last` `rev`
＋ 数组算法：`sum` `map` `filter` `sortBy`
＋ 数学类型：`clamp` `sqrt` `pow` `rand` `fixed` `type` `encode` `decode`
＋ 时间审计：`day` `clock` `weekday` `stats`
＋ v0.5 交互：`hotkey` `mouseX` `mouseY` `dropped`
＋ v0.5 画板：`boardClr` `boardPen` `boardLine` `boardBox` `boardFill`
`boardDot` `boardTxt` `boardX` `boardY`

**段落标记**：`@page` `@skin` `@body` `@mind` `@use` `@need` `@done`（`//` 注释）

**标识符**：Unicode 字母开头，**支持中文**（`数量`、`分享好` 都是合法名字）

---

## 附录 B：常见错误对照

| 报错/现象 | 原因 | 修法 |
| --- | --- | --- |
| `这里应该以 @use / @page … 开头` | 段外写了内容，或 `.kvs` 裸段体被直接 parse | 检查段落标记与 `@done`；先 `resolveUses` |
| `@use 还没有解析` | 直接 parse 了含 `@use` 的源码 | 用 `KVM.resolveUses(src, {read})`；boot/kvmc 已内置 |
| `@use 只能引入 .kvs 或 .kvl` | 引了 `.js`/`.kvm` 或带路径的名字 | 改成同目录纯名字 `.kvs`/`.kvl` |
| `@use 循环引入` | 文件互相引 | 打破环 |
| `不认原生标签 div` | `@body` 写了原生标签 | 换自有标签（附录 A） |
| `未知样式词` | `@skin` 用了词表外的词 | 查附录 A；原生 CSS 属性名一律不认 |
| `带空格的值要用引号包起来` | `shadow=0 2px …` | `shadow="0 2px …"` |
| `语句之间需要换行` | 一行写了两条语句 | mind 一行一条 |
| `执行超出步数上限` | 死循环/自增风暴 | 检查绑定是否自触发；虚拟机也会熔断兜底 |
| 页面右下角 ⚡ 浮层 | 运行期故障（被兜底了） | 看消息与 `faults.snapshot()` 定位 |
| `调用 xxx() 需要在文件头声明 @need 能力` | 用了没声明的浏览器功能 | 文件头加 `@need 能力名` |
| `未知能力 "yyy"` | @need 拼错能力名 | 对照第 12 课能力表 |
| `只允许 http/https 地址` | httpGet/httpPost 收到危险协议 | 换 http(s) 地址（运行期白名单在把关） |
| `xx 能力不可用` | 浏览器没这个 API 或权限被拒 | 受控报错已被隔离，页面继续；检查权限 |
| `href 只允许白名单协议` | 静态地址写成 javascript: 等 | 换 http/https/mailto 或相对地址 |
| `状态 xxx 不存在` | dispose 后再操作句柄，或拼错状态名 | 换页后旧句柄已失效属设计；检查拼写 |
