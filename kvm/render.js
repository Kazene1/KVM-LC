/* =====================================================================
 * KVM_LC · 自研渲染器：IR → 原生 DOM（createElement + textContent，不用 innerHTML）
 * 从内核单文件按层拆出；公共 API 统一经 kvm.js 门面导出。
 * ================================================================== */
import { fail, TAGS, EVENTS, strOf, ATTR_ALIAS, BOOL_ATTRS, nativeTagOf, safeUrl } from './core.js';

/* ==================================================================
 * 自研渲染器：把 IR 画成原生 DOM（不使用 innerHTML，页面内容一律
 * createElement + textContent —— 浏览器看到的全是原生节点）。
 * ================================================================== */
export function render(prog, rootEl, runtime, doc = globalThis.document) {
  if (!doc) fail('渲染需要 document 环境', 0, 0, prog.sourceName);
  const styleEl = doc.createElement('style');
  styleEl.setAttribute('data-kvm-style', prog.page.name);
  styleEl.textContent = prog.css;
  (doc.head || doc.documentElement).appendChild(styleEl);

  const stage = doc.createElement('div');
  stage.className = 'kvm-stage';
  stage.setAttribute('data-kvm-app', prog.page.name);
  rootEl.appendChild(stage);

  const pageScope = runtime.rootScope;
  const ctx = { runtime, doc, pageScope };

  buildChildren(prog.body.children, stage, { locals: new Map() }, pageScope, ctx, null);

  const titleText = prog.page.title || prog.page.name;
  if (titleText) doc.title = titleText;

  return {
    stage,
    styleEl,
    dispose() {
      if (styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
      if (stage.parentNode) stage.parentNode.removeChild(stage);
      pageScope.kill();
    },
  };
}


function buildChildren(nodes, parent, env, scope, ctx, before) {
  for (const n of nodes) buildNode(n, parent, env, scope, ctx, before);
}

function buildNode(node, parent, env, scope, ctx, before) {
  const { runtime, doc } = ctx;
  if (node.kind === 'when') return buildWhen(node, parent, env, scope, ctx, before);
  if (node.kind === 'for') return buildFor(node, parent, env, scope, ctx, before);
  if (node.kind !== 'el') fail(`未知结构节点 ${node.kind}`, node.line, 1, ctx.runtime.prog.sourceName);

  const meta = TAGS[node.tag];
  const el = doc.createElement(nativeTagOf(node));
  runtime.counters.elements++;
  el.className = meta.cls;
  if (meta.init) for (const k of Object.keys(meta.init)) el.setAttribute(k, meta.init[k]);

  /* 第一遍：静态属性（含静态 cls） */
  const staticCls = [];
  for (const a of node.attrs) {
    if (a.kind !== 'static') continue;
    if (a.name === 'cls') { if (a.value) staticCls.push(a.value); continue; }
    if (a.name === 'lvl') continue; // lvl 只决定标签级别
    if (a.name === 'new') {
      /* new=1 → 安全新窗口：target=_blank + rel=noopener（页面永远拿不到原窗句柄） */
      if (a.value == 1) {
        el.setAttribute('target', '_blank');
        el.setAttribute('rel', 'noopener');
      }
      continue;
    }
    const attrName = ATTR_ALIAS[a.name] || (a.name === 'hint' ? 'placeholder' : a.name);
    if (BOOL_ATTRS.has(a.name)) {
      if (a.value) el.setAttribute(attrName, ''); // off → disabled；lock → readonly
      continue;
    }
    const attrVal = (attrName === 'href' || attrName === 'src') ? safeUrl(a.value, attrName) : a.value;
    el.setAttribute(attrName, attrVal);
  }
  if (staticCls.length) el.className = `${meta.cls} ${staticCls.join(' ')}`;
  const baseCls = () => `${meta.cls}${staticCls.length ? ' ' + staticCls.join(' ') : ''}`;

  /* 第二遍：动态属性 / 显示 / 绑定 / 事件 */
  for (const a of node.attrs) {
    if (a.kind === 'dyn') {
      const name = ATTR_ALIAS[a.name] || (a.name === 'hint' ? 'placeholder' : a.name);
      const isBool = BOOL_ATTRS.has(a.name);
      const isNew = a.name === 'new';
      runtime.effect(
        () => compose(a.parts, env, runtime),
        (v) => {
          if (isNew) {
            if (v == 1) {
              el.setAttribute('target', '_blank');
              el.setAttribute('rel', 'noopener');
            } else {
              el.removeAttribute('target');
              el.removeAttribute('rel');
            }
          } else if (name === 'cls') el.className = v ? `${baseCls()} ${v}` : baseCls();
          else if (isBool) {
            if (v) el.setAttribute(name, ''); else el.removeAttribute(name);
          } else if (name === 'href' || name === 'src') el.setAttribute(name, safeUrl(v, name));
          else el.setAttribute(name, v);
        },
        scope,
      );
    } else if (a.kind === 'show') {
      runtime.effect(
        () => !!runtime.evalExpr(a.test, env),
        (v) => { el.style.display = v ? '' : 'none'; },
        scope,
      );
    } else if (a.kind === 'bind') {
      const cell = runtime.cells.get(a.state);
      if (!cell) fail(`bind 的状态 ${a.state} 不存在`, a.line, 1, runtime.prog.sourceName);
      const isCheck = node.tag === 'check';
      runtime.effect(
        () => cell.get(),
        (v) => {
          if (isCheck) el.checked = !!v;
          else {
            const s = strOf(v);
            if (el.value !== s) el.value = s;
          }
        },
        scope,
      );
      const handler = () => {
        cell.set(isCheck ? !!el.checked : el.value);
        runtime.flush(); // 输入绑定同步落地（不等微任务）
      };
      el.addEventListener(isCheck ? 'change' : 'input', handler);
    } else if (a.kind === 'on') {
      if (a.ev === 'long') {
        /* long：按下不放满 500ms 才触发（触屏 / 桌面长按通用） */
        let timer = null;
        const clear = () => { if (timer) { clearTimeout(timer); timer = null; } };
        const fire = () => {
          if (!el.isConnected) return; // 元素已移除：不再触发
          if (runtime.isTripped(a.call)) return; // 已熔断的处理器不再响应
          runtime.runCall(a.call, env);
        };
        el.addEventListener('pointerdown', () => { clear(); timer = setTimeout(() => { timer = null; fire(); }, 500); });
        el.addEventListener('pointerup', clear);
        el.addEventListener('pointercancel', clear);
        el.addEventListener('pointerleave', clear);
        continue; // long 不再走普通事件绑定
      }
      const native = EVENTS[a.ev];
      const listener = () => {
        if (runtime.isTripped(a.call)) return; // 已熔断的处理器不再响应
        runtime.runCall(a.call, env);
      };
      if (native === '__enter__') {
        el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') listener(); });
      } else {
        el.addEventListener(native, listener);
      }
    }
  }

  /* 文本 */
  if (node.text.length) {
    if (node.text.every((t) => t.lit !== undefined)) {
      el.textContent = node.text.map((t) => t.lit).join('');
    } else {
      runtime.effect(
        () => compose(node.text, env, runtime),
        (v) => { el.textContent = v; },
        scope,
      );
    }
  }

  if (before) parent.insertBefore(el, before);
  else parent.appendChild(el);

  /* 子节点 */
  if (node.children.length) {
    if (meta.void) fail(`${node.tag} 不能有子节点`, node.line, 1, runtime.prog.sourceName);
    buildChildren(node.children, el, env, scope, ctx, null);
  }
}

function compose(parts, env, runtime) {
  let out = '';
  for (const p of parts) {
    if (p.lit !== undefined) out += p.lit;
    else out += strOf(runtime.evalExpr(p.expr, env));
  }
  return out;
}

/** when/else：真假切换时销毁旧分支作用域并重建。 */
function buildWhen(node, parent, env, scope, ctx, before) {
  const { runtime, doc } = ctx;
  const a = doc.createComment('kvm:when');
  const z = doc.createComment('kvm:/when');
  runtime.counters.elements += 2;
  if (before) { parent.insertBefore(a, before); parent.insertBefore(z, before); }
  else { parent.appendChild(a); parent.appendChild(z); }

  let branchScope = null;
  let last = undefined;

  runtime.effect(
    () => !!runtime.evalExpr(node.test, env),
    (t) => {
      if (t === last) return;
      last = t;
      if (branchScope) { branchScope.kill(); branchScope = null; }
      clearBetween(a, z);
      if (!t && !node.else) return;
      branchScope = runtime.newScope(scope);
      const kids = t ? node.then.children : (node.else ? node.else.children : []);
      buildChildren(kids, parent, env, branchScope, ctx, z);
    },
    scope,
  );
}

/** for：依赖变化时整体重建（配合 copy-on-write 的状态语义）。 */
function buildFor(node, parent, env, scope, ctx, before) {
  const { runtime, doc } = ctx;
  const a = doc.createComment('kvm:for');
  const z = doc.createComment('kvm:/for');
  runtime.counters.elements += 2;
  if (before) { parent.insertBefore(a, before); parent.insertBefore(z, before); }
  else { parent.appendChild(a); parent.appendChild(z); }

  let itemScope = null;
  let lastArr;

  runtime.effect(
    () => {
      const it = runtime.evalExpr(node.iter, env);
      if (it == null) return null;
      if (Array.isArray(it)) return it;
      if (typeof it === 'string') return it;
      fail('for 需要数组或字符串', node.line, 1, runtime.prog.sourceName);
    },
    (arr) => {
      if (arr === lastArr) return;
      lastArr = arr;
      if (itemScope) { itemScope.kill(); itemScope = null; }
      clearBetween(a, z);
      if (!arr) return;
      if (arr.length > 10000) fail('for 超过 10000 项', node.line, 1, runtime.prog.sourceName);
      itemScope = runtime.newScope(scope);
      for (let i = 0; i < arr.length; i++) {
        const inner = { locals: new Map(env.locals) };
        inner.locals.set(node.varName, runtime.localCell(`$${node.varName}`, arr[i]));
        if (node.idxName) inner.locals.set(node.idxName, runtime.localCell(`$${node.idxName}`, i));
        buildChildren(node.then.children, parent, inner, itemScope, ctx, z);
      }
    },
    scope,
  );
}

function clearBetween(a, z) {
  let n = a.nextSibling;
  while (n && n !== z) {
    const next = n.nextSibling;
    if (n.parentNode) n.parentNode.removeChild(n);
    n = next;
  }
}

