/* KVM_LC 测试套件：node test/run.mjs （零依赖，node:assert） */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

import {
  parse, verify, translate, assemble, createRuntime, mount, boot, routePage,
  KvmError, VERSION, DEFAULT_PAGE, TAGS, SKIN_PROPS,
} from '../kvm.js';
import { makeDoc, walk, findText, findTag, findTags } from './fakedom.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    failures.push({ name, err });
    console.log(`  ✗ ${name}`);
    console.log(`      ${String(err && err.message || err).split('\n')[0]}`);
  }
}
async function testAsync(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    failures.push({ name, err });
    console.log(`  ✗ ${name}`);
    console.log(`      ${String(err && err.message || err).split('\n')[0]}`);
  }
}

const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const hooks = { log() {}, toast() {}, title() {}, goto() {} };

/* ================================================================ 词法/语法 */
console.log('\n[1] 分段与词法');

test('@page 解析（名字 + title，单行无需 @done）', () => {
  const p = parse('@page home title="主页"\n', 'a.kvm');
  assert.equal(p.page.name, 'home');
  assert.equal(p.page.title, '主页');
});

test('缺 @done 报错并指向段落起始行', () => {
  assert.throws(() => parse('@skin\n  box pad=1\n', 'a.kvm'), (e) => e instanceof KvmError && e.line === 1 && /@done/.test(e.msg));
});

test('未知段落标记报错', () => {
  assert.throws(() => parse('@style\n@done\n', 'a.kvm'), (e) => e instanceof KvmError && /@page/.test(e.msg));
});

test('mind 分词：关键字 / 运算符 / 字符串', () => {
  const src = 'state x = 1\nfn f(a) {\n  if a is not 2 { return "hi" }\n}\n';
  const p = parse(`@mind\n${src}@done\n`, 'a.kvm');
  assert.equal(p.states.length, 1);
  assert.equal(p.fns.length, 1);
  assert.deepEqual(p.fns[0].params, ['a']);
});

console.log('\n[2] @body 结构');

test('缩进树 + 属性 + 文本插值', () => {
  const p = parse(`
@body
  col cls=wrap
    title lvl=2 "你好 {{ name }}"
    btn on:tap=go "走"
@done
@mind
  state name = "KVM"
  fn go { name = "clicked" }
@done
`, 'a.kvm');
  const col = p.body.children[0];
  assert.equal(col.kind, 'el');
  assert.equal(col.tag, 'col');
  assert.equal(col.children.length, 2);
  assert.equal(col.children[0].tag, 'title');
  assert.equal(col.children[0].text.length, 2);
  assert.equal(col.children[0].text[1].expr.k, 'ident');
});

test('原生标签被拒绝（div/h1/input…）', () => {
  for (const tag of ['div', 'h1', 'input', 'span']) {
    assert.throws(
      () => parse(`@body\n  ${tag} "x"\n@done\n`, 'a.kvm'),
      (e) => e instanceof KvmError && /不认原生标签/.test(e.msg),
      tag,
    );
  }
});

test('手写 stage 被拒绝', () => {
  assert.throws(() => parse('@body\n  stage "x"\n@done\n', 'a.kvm'), /虚拟机自动注入/);
});

test('未知属性 / 未知事件被拒绝', () => {
  assert.throws(() => parse('@body\n  box onclick=x\n@done\n', 'a.kvm'), /未知属性/);
  assert.throws(() => parse('@body\n  btn on:dblclick=f\n@done\n', 'a.kvm'), /未知事件/);
});

test('bind 只能用在 field/area/check', () => {
  assert.throws(() => parse('@body\n  box bind=x\n@done\n', 'a.kvm'), /bind 只能用在/);
});

test('元素不能同时有文本和子节点', () => {
  assert.throws(() => parse('@body\n  box "hi"\n    txt "x"\n@done\n', 'a.kvm'), /不能同时写/);
});

test('when / else 配对校验', () => {
  assert.throws(() => parse('@body\n  txt "a"\n  else\n    txt "b"\n@done\n', 'a.kvm'), /else 必须紧跟/);
  const p = parse('@body\n  when true\n    txt "y"\n  else\n    txt "n"\n@done\n', 'a.kvm');
  assert.ok(p.body.children[0].else);
});

test('for 语法：var / var, idx in expr', () => {
  const p = parse('@body\n  for it, i in items\n    txt "{{ it }}"\n@done\n@mind\n  state items = []\n@done\n', 'a.kvm');
  const f = p.body.children[0];
  assert.equal(f.kind, 'for');
  assert.equal(f.varName, 'it');
  assert.equal(f.idxName, 'i');
});

test('Tab 缩进被拒绝', () => {
  assert.throws(() => parse('@body\n\tbox\n@done\n', 'a.kvm'), /空格缩进/);
});

console.log('\n[3] @skin 样式');

test('自有属性 → 原生 CSS（含 px 规则）', () => {
  const p = parse('@skin\n  box.card pad=12 size=1.5rem bg=#ff0000 weight=700\n@done\n', 'a.kvm');
  const css = p.css;
  assert.ok(css.includes('.kvm-box.card{'));
  assert.ok(css.includes('padding:12px'));
  assert.ok(css.includes('font-size:1.5rem'));
  assert.ok(css.includes('background-color:#ff0000'));
  assert.ok(css.includes('font-weight:700'));
});

test('带空格的值必须加引号；后代选择器可用', () => {
  const p = parse('@skin\n  box.card shadow="0 2px 8px #0008"\n  .a btn bg=#000\n@done\n', 'a.kvm');
  assert.ok(p.css.includes('box-shadow:0 2px 8px #0008'));
  assert.ok(p.css.includes('.a .kvm-btn{'));
});

test('未知属性 / 原生选择器被拒绝', () => {
  assert.throws(() => parse('@skin\n  box color=red\n@done\n', 'a.kvm'), /未知样式属性/);
  assert.throws(() => parse('@skin\n  div pad=1\n@done\n', 'a.kvm'), /不认原生标签/);
});

test('flow / border / rotate 特殊值', () => {
  const p = parse('@skin\n  col flow=col border=2 rotate=15\n@done\n', 'a.kvm');
  assert.ok(p.css.includes('flex-direction:column'));
  assert.ok(p.css.includes('border:2px solid currentColor'));
  assert.ok(p.css.includes('transform:rotate(15deg)'));
});

/* ================================================================ 解释器 */
console.log('\n[4] 解释器（@mind 执行）');

function rt(src) {
  return createRuntime(parse(src, 't.kvm'), hooks);
}

test('状态读写与动作调用', () => {
  const r = rt('@mind\n  state n = 0\n  fn add { n = n + 2 }\n@done\n');
  assert.equal(r.get('n'), 0);
  r.call('add');
  r.call('add');
  assert.equal(r.get('n'), 4);
});

test('运算优先级 / is / and or not', () => {
  const r = rt(`@mind
  state a = 0
  fn t1 { return 2 + 3 * 4 }
  fn t2 { return (2 + 3) * 4 }
  fn t3 { return 1 is 1 }
  fn t4 { return 1 isnt 2 }
  fn t5 { return not false and true }
  fn t6 { return 1 > 2 or 3 >= 3 }
  fn t7 { return "a" + 1 + true }
@done
`);
  assert.equal(r.call('t1'), 14);
  assert.equal(r.call('t2'), 20);
  assert.equal(r.call('t3'), true);
  assert.equal(r.call('t4'), true);
  assert.equal(r.call('t5'), true);
  assert.equal(r.call('t6'), true);
  assert.equal(r.call('t7'), 'a1true');
});

test('if / else / 提前 return', () => {
  const r = rt(`@mind
  state x = 5
  fn grade {
    if x >= 10 { return "big" }
    else if x >= 5 { return "mid" }
    return "small"
  }
  fn none { return }
@done
`);
  assert.equal(r.call('grade'), 'mid');
  r.set('x', 99);
  assert.equal(r.call('grade'), 'big');
  assert.equal(r.call('none'), null);
});

test('for + idx + 累加', () => {
  const r = rt(`@mind
  state xs = [1, 2, 3]
  fn sum {
    let s = 0
    for v, i in xs { s = s + v * (i + 1) }
    return s
  }
@done
`);
  assert.equal(r.call('sum'), 1 * 1 + 2 * 2 + 3 * 3);
});

test('数组/对象字面量、下标与字段', () => {
  const r = rt(`@mind
  state u = { name: "a", tags: ["x"] }
  fn peek { return u.tags[0] + "/" + u.name }
@done
`);
  assert.equal(r.call('peek'), 'x/a');
});

test('路径赋值 copy-on-write（改字段 → 根状态换新引用）', () => {
  const r = rt(`@mind
  state u = { name: "old" }
  fn rename { u.name = "new" }
@done
`);
  const before = r.get('u');
  r.call('rename');
  const after = r.get('u');
  assert.equal(after.name, 'new');
  assert.notEqual(before, after);
  assert.equal(before.name, 'old');
});

test('复合赋值 += 与路径 +=', () => {
  const r = rt(`@mind
  state n = 10
  state u = { score: 1 }
  fn bump { n += 5 }
  fn score { u.score += 2 }
@done
`);
  r.call('bump');
  r.call('score');
  assert.equal(r.get('n'), 15);
  assert.equal(r.get('u').score, 3);
});

test('内建函数：len/push/remove/join/upper/range/str', () => {
  const r = rt(`@mind
  state a = [1, 2]
  fn t1 { return len(a) }
  fn t2 { return len(push(a, 3)) }
  fn t3 { return len(a) }
  fn t4 { return join(push(a, 9), "-") }
  fn t5 { return upper("hi") + trim("  x  ") }
  fn t6 { return len(range(0, 5)) }
  fn t7 { return str(42) + num("3") }
@done
`);
  assert.equal(r.call('t1'), 2);
  assert.equal(r.call('t2'), 3);
  assert.equal(r.call('t3'), 2); // push 不改原数组
  assert.equal(r.call('t4'), '1-2-9');
  assert.equal(r.call('t5'), 'HIx');
  assert.equal(r.call('t6'), 5);
  assert.equal(r.call('t7'), '423');
});

test('remove 返回新数组', () => {
  const r = rt('@mind\n  state a = [1, 2, 3]\n  fn rm { a = remove(a, 1) }\n@done\n');
  r.call('rm');
  assert.deepEqual(r.get('a'), [1, 3]);
});

test('title / toast 走注入钩子', () => {
  let t = ''; let s = '';
  const r = createRuntime(parse('@mind\n  state x = 1\n  fn go {\n    title("页面" + str(x))\n    toast("嗨")\n  }\n@done\n', 't.kvm'), {
    ...hooks,
    title: (v) => { t = v; },
    toast: (v) => { s = v; },
  });
  r.call('go');
  assert.equal(t, '页面1');
  assert.equal(s, '嗨');
});

test('未定义名字 / 未定义函数报错', () => {
  const r = rt('@mind\n  state x = 1\n  fn f { return y }\n@done\n');
  assert.throws(() => r.call('f'), /未定义的名字 y/);
  const r2 = rt('@mind\n  state x = 1\n  fn f { return nope() }\n@done\n');
  assert.throws(() => r2.call('f'), /未定义的函数 nope/);
});

test('递归深度与步数护栏', () => {
  const r = rt('@mind\n  state x = 1\n  fn loop { return loop() }\n@done\n');
  assert.throws(() => r.call('loop'), /100|递归|层数/);
});

test('verify 永不抛异常', () => {
  const bad = verify('@body\n  div\n@done\n', 'x.kvm');
  assert.equal(bad.ok, false);
  assert.ok(bad.errors[0].line >= 1);
  assert.equal(verify('@body\n  txt "ok"\n@done\n', 'x.kvm').ok, true);
});

/* ================================================================ 渲染器 */
console.log('\n[5] 自研渲染器（fake DOM）');

const COUNTER = read('apps/counter.kvm');
const TODO = read('apps/todo.kvm');
const GUIDE = read('apps/guide.kvm');

test('mount counter：创建原生节点 + 注入样式', () => {
  const doc = makeDoc();
  const root = doc.createElement('div');
  const h = mount(COUNTER, root, { document: doc, hooks });
  assert.ok(findTag(root, 'h1'));
  assert.ok(findTag(root, 'button'));
  assert.ok(doc.head.childNodes.some((n) => n.tagName === 'style'));
  assert.equal(h.get('count'), 0);
  assert.equal(doc.title, 'KVM_LC · 计数器');
  h.dispose();
  assert.ok(!doc.head.childNodes.some((n) => n.tagName === 'style'));
  assert.equal(root.childNodes.length, 0);
});

test('事件：点击按钮 → 状态与文本同步更新', () => {
  const doc = makeDoc();
  const root = doc.createElement('div');
  const h = mount(COUNTER, root, { document: doc, hooks });
  const btns = findTags(root, 'button');
  const inc = btns.find((b) => b.textContent === '加一');
  const dec = btns.find((b) => b.textContent === '减一');
  assert.ok(inc, '找到加一按钮');
  inc.fire('click');
  inc.fire('click');
  inc.fire('click');
  assert.equal(h.get('count'), 3);
  const countEl = findText(root, '3');
  assert.ok(countEl, '计数文本已更新为 3');
  dec.fire('click');
  assert.equal(h.get('count'), 2);
  /* 归零 */
  btns.find((b) => b.textContent === '归零').fire('click');
  assert.equal(h.get('count'), 0);
  h.dispose();
});

test('when / else 分支切换', () => {
  const doc = makeDoc();
  const root = doc.createElement('div');
  const h = mount(COUNTER, root, { document: doc, hooks });
  assert.ok(findText(root, 'when 分支') === null, '初始不到 10，else 文案在');
  assert.ok(findText(root, '继续点'), 'else 分支渲染了');
  h.set('count', 10);
  assert.ok(findText(root, '已经到 10'), 'then 分支渲染了');
  assert.ok(findText(root, '继续点') === null, 'else 分支已移除');
  h.set('count', -1);
  assert.ok(findText(root, '负数了'), '第二个 when 生效');
  h.dispose();
});

test('bind 双向绑定：输入 → 状态 → 文案', () => {
  const doc = makeDoc();
  const root = doc.createElement('div');
  const h = mount(COUNTER, root, { document: doc, hooks });
  const field = findTags(root, 'input').find((i) => i.getAttribute('placeholder') === '写下你的名字');
  assert.ok(field, '找到绑定输入框');
  field.value = 'Ada';
  field.fire('input');
  assert.equal(h.get('who'), 'Ada');
  assert.ok(findText(root, '「Ada」'), 'greet() 文案更新');
  /* 程序改状态 → 输入框回写 */
  h.set('who', 'Bob');
  assert.equal(field.value, 'Bob');
  h.dispose();
});

test('check 双向绑定 + toast 钩子（guide）', () => {
  const doc = makeDoc();
  const root = doc.createElement('div');
  const toasts = [];
  const h = mount(GUIDE, root, { document: doc, hooks: { ...hooks, toast: (m) => toasts.push(m) } });
  const chk = findTag(root, 'input');
  assert.equal(chk.getAttribute('type'), 'checkbox');
  const goBtn = findTags(root, 'button').find((b) => b.textContent === '提交看看');
  goBtn.fire('click');
  assert.equal(toasts[0], '请先勾选「我已阅读指南」');
  chk.checked = true;
  chk.fire('change');
  assert.equal(h.get('agree'), true);
  const area = findTag(root, 'textarea');
  area.value = '备注内容';
  area.fire('input');
  goBtn.fire('click');
  assert.equal(toasts[1], '收到：备注内容');
  h.dispose();
});

test('todo：add / toggle / del 驱动 for 列表重建', () => {
  const doc = makeDoc();
  const root = doc.createElement('div');
  const toasts = [];
  const h = mount(TODO, root, { document: doc, hooks: { ...hooks, toast: (m) => toasts.push(m) } });
  const field = findTags(root, 'input').find((i) => i.getAttribute('placeholder') === '要做什么？');
  const addBtn = findTags(root, 'button').find((b) => b.textContent === '加入');

  field.value = '写测试';
  field.fire('input');
  addBtn.fire('click');
  assert.equal(h.get('items').length, 1);
  assert.equal(h.get('draft'), '');
  assert.ok(findText(root, '写测试'), '列表出现任务');

  field.value = '写文档';
  field.fire('input');
  addBtn.fire('click');
  assert.equal(h.get('items').length, 2);
  assert.equal(findTags(root, 'li').length, 2, 'for 重建了两个 item');

  h.call('toggle', 0);
  assert.equal(h.get('items')[0].done, true);
  assert.ok(findText(root, '恢复'), 'done 分支按钮出现');

  h.call('del', 1);
  assert.equal(h.get('items').length, 1);
  assert.equal(findTags(root, 'li').length, 1);

  /* 空列表 else 分支 */
  h.call('del', 0);
  assert.equal(h.get('items').length, 0);
  assert.ok(findText(root, '还没有任务'), '空态分支出现');
  h.dispose();
});

test('dispose 后效果全部销毁、无残留节点', () => {
  const doc = makeDoc();
  const root = doc.createElement('div');
  const h = mount(COUNTER, root, { document: doc, hooks });
  h.dispose();
  assert.equal(root.childNodes.length, 0);
  /* dispose 后状态表已清空：再访问会得到明确报错而不是幽灵更新 */
  assert.throws(() => h.set('count', 77), /状态 count 不存在/);
  assert.equal(root.childNodes.length, 0);
});

/* ================================================================ 翻译器 */
console.log('\n[6] 翻译成原生 html / css / js');

test('translate(counter) 三元组内容', () => {
  const t = translate(COUNTER, { sourceName: 'counter.kvm' });
  assert.ok(t.html.includes('<div class="kvm-stage"'), '原生骨架');
  assert.ok(t.html.includes('<button'), '原生 button');
  assert.ok(t.html.includes('data-kvm-on="tap"'), '事件标记');
  assert.ok(t.html.includes('<!--kvm:when-->'), 'when 锚点');
  assert.ok(t.css.includes('.kvm-box.card{'), '原生 CSS 规则');
  assert.ok(t.css.includes('padding:28px'), '自有属性已翻译');
  assert.ok(t.js.includes('function sig('), '信号核心');
  assert.ok(t.js.includes('F.inc'), '函数表');
  assert.ok(t.js.includes('G.count = sig('), '状态信号');
  assert.ok(t.js.includes('ON('), '事件挂接');
  assert.ok(!t.js.includes('innerHTML'), '全程不用 innerHTML');
});

test('translate(todo)：for / 路径赋值 / 双向绑定', () => {
  const t = translate(TODO, { sourceName: 'todo.kvm' });
  assert.ok(t.js.includes('__for('), 'for 翻译成 __for');
  assert.ok(t.js.includes('setPath('), '路径赋值 copy-on-write');
  assert.ok(t.js.includes('__bind('), '双向绑定');
  assert.ok(t.js.includes('remove('), 'remove 内建');
  assert.ok(t.html.includes('<!--kvm:for-->'), 'for 骨架锚点');
});

test('assemble：单文件原生产物', () => {
  const t = translate(COUNTER, { sourceName: 'counter.kvm' });
  const html = assemble(t);
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(html.includes('<div id="kvm-root"></div>'));
  assert.ok(html.includes(t.css.slice(0, 60)), '内联 css');
  assert.ok(html.includes(t.js.slice(0, 60)), '内联 js');
  assert.ok(html.includes('<title>KVM_LC · 计数器</title>'));
});

test('三个演示应用全部可翻译', () => {
  for (const [name, src] of [['counter', COUNTER], ['todo', TODO], ['guide', GUIDE]]) {
    const t = translate(src, { sourceName: `${name}.kvm` });
    assert.ok(t.html.length > 200 && t.js.length > 2000 && t.css.length > 500, name);
  }
});

test('翻译产物是确定性的（两次逐字节相同）', () => {
  const a = translate(COUNTER, { sourceName: 'counter.kvm' });
  const b = translate(COUNTER, { sourceName: 'counter.kvm' });
  assert.equal(a.html, b.html);
  assert.equal(a.css, b.css);
  assert.equal(a.js, b.js);
});

/* ================================================================ 路由 */
console.log('\n[7] 路由与政策');

test('routePage：hash → .kvm 应用名', () => {
  assert.equal(routePage('#/todo.kvm', {}), 'todo.kvm');
  assert.equal(routePage('#todo.kvm', {}), 'todo.kvm');
  assert.equal(routePage('', {}), DEFAULT_PAGE);
  assert.ok(routePage('#/evil.html', {}).startsWith('__invalid__'));
  assert.ok(routePage('#/a/b.kvm', {}).startsWith('__invalid__'));
  assert.ok(routePage('#/../kvm.js', {}).startsWith('__invalid__'));
  assert.equal(routePage('', { page: 'guide.kvm' }), 'guide.kvm');
});

test('版本与词表导出', () => {
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
  assert.ok(TAGS.box && TAGS.btn && !TAGS.div);
  assert.ok(SKIN_PROPS.pad && !SKIN_PROPS.color);
});

/* ================================================================ 启动链路 */
console.log('\n[8] 虚拟机启动（boot：BIOS → fetch → 编译 → 页面）');

await testAsync('boot 成功：先 BIOS 后页面，fetch 打到 apps/*.kvm', async () => {
  const doc = makeDoc();
  const root = doc.createElement('div');
  const calls = [];
  const handle = await boot(root, {
    document: doc,
    delay: 0,
    page: 'counter.kvm',
    fetch: async (url) => {
      calls.push(url);
      return { ok: true, status: 200, text: async () => COUNTER };
    },
    hooks,
  });
  assert.ok(handle, '返回挂载句柄');
  assert.deepEqual(calls, ['apps/counter.kvm'], '按 text/plain 路径取应用');
  /* 页面出现，BIOS 已退场 */
  assert.ok(findTag(root, 'h1'), '页面渲染出来了');
  assert.equal(root.childNodes.filter((n) => n.nodeType === 1).length, 1, '只剩页面根');
  assert.ok(!root.textContent.includes('核心 kvm.js'), 'BIOS 已移除');
  assert.ok(root.textContent.includes('KVM_LC 计数器'), '页面文案在');
  handle.dispose();
});

await testAsync('boot 失败：应用 404 → 虚拟机错误页，页面不出现', async () => {
  const doc = makeDoc();
  const root = doc.createElement('div');
  const handle = await boot(root, {
    document: doc,
    delay: 0,
    page: 'ghost.kvm',
    fetch: async () => ({ ok: false, status: 404, text: async () => '' }),
    hooks,
  });
  assert.equal(handle, null);
  assert.ok(root.textContent.includes('应用不存在'), '显示 404 说明');
  assert.ok(!findTag(root, 'h1'), '没有任何页面内容');
});

await testAsync('boot 失败：编译错误 → 显示行号，页面不出现', async () => {
  const doc = makeDoc();
  const root = doc.createElement('div');
  const handle = await boot(root, {
    document: doc,
    delay: 0,
    page: 'bad.kvm',
    fetch: async () => ({ ok: true, status: 200, text: async () => '@body\n  div "x"\n@done\n' }),
    hooks,
  });
  assert.equal(handle, null);
  assert.ok(root.textContent.includes('编译失败'), '显示编译失败');
  assert.ok(root.textContent.includes('不认原生标签'), '带出具体错误');
  assert.ok(!findTag(root, 'h1'), '页面没出现');
});

/* ================================================================ 服务器 */
console.log('\n[9] 服务器：后缀接管');

async function withServer(fn) {
  const child = spawn(process.execPath, ['server/serve.mjs', '--port', '0'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server 启动超时: ' + out)), 8000);
    child.stdout.on('data', (d) => {
      out += d.toString();
      const m = out.match(/LISTENING (\d+)/);
      if (m) { clearTimeout(timer); resolve(Number(m[1])); }
    });
    child.on('exit', (code) => reject(new Error('server 提前退出 ' + code + ': ' + out)));
  });
  try {
    await fn(port);
  } finally {
    child.kill('SIGTERM');
  }
}

await testAsync('GET / 返回引导外壳（无页面内容）', async () => {
  await withServer(async (port) => {
    const res = await fetch(`http://localhost:${port}/`);
    assert.equal(res.status, 200);
    const body = await res.text();
    assert.ok(body.includes('id="kvm-root"'), '有根节点');
    assert.ok(body.includes('./kvm.js'), '引导虚拟机');
    assert.ok(!body.includes('计数器'), '外壳里没有任何页面内容');
    assert.ok(!body.includes('@page'), '外壳里没有 .kvm 源码');
  });
});

await testAsync('GET /kvm.js 放行（虚拟机本体）', async () => {
  await withServer(async (port) => {
    const res = await fetch(`http://localhost:${port}/kvm.js`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /javascript/);
    const body = await res.text();
    assert.ok(body.includes('KVM_LC'));
    assert.ok(body.includes('boot'));
  });
});

await testAsync('GET /apps/counter.kvm 以 text/plain 提供（无执行权）', async () => {
  await withServer(async (port) => {
    const res = await fetch(`http://localhost:${port}/apps/counter.kvm`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/plain/);
    const body = await res.text();
    assert.ok(body.startsWith('@page counter'));
  });
});

await testAsync('.html / .css / 其余 .js 全部被接管（404 + 说明）', async () => {
  await withServer(async (port) => {
    for (const p of ['/index.html', '/page.html', '/style.css', '/app.js', '/x.htm']) {
      const res = await fetch(`http://localhost:${port}${p}`);
      assert.equal(res.status, 404, p);
      const body = await res.text();
      assert.ok(body.includes('接管'), `${p} 应说明后缀被接管`);
    }
  });
});

await testAsync('不存在的 .kvm 应用 → 404；方法限制 → 405', async () => {
  await withServer(async (port) => {
    const res = await fetch(`http://localhost:${port}/apps/nope.kvm`);
    assert.equal(res.status, 404);
    assert.ok((await res.text()).includes('应用不存在'));
    const post = await fetch(`http://localhost:${port}/`, { method: 'POST' });
    assert.equal(post.status, 405);
  });
});

/* ================================================================ 汇总 */
console.log(`\n========================================`);
console.log(`通过 ${passed} · 失败 ${failed} · 合计 ${passed + failed}`);
if (failed) {
  console.log('\n失败详情：');
  for (const f of failures) {
    console.log(`\n✗ ${f.name}`);
    console.log(String(f.err && f.err.stack || f.err));
  }
  process.exit(1);
}
console.log('KVM_LC 全部测试通过 ✓');
