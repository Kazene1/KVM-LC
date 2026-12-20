/* =====================================================================
 * KVM_LC —— 网页虚拟机 kvm 的内核（编译器 + 运行时 + 渲染器 + 翻译器）
 * ---------------------------------------------------------------------
 * 仓库政策：
 *   - 一切“网页”只允许 .kvm 后缀（结构 / 样式 / 逻辑合一）；
 *   - 仓库里不存在 .html / .css 页面文件；.js 只有本内核（虚拟机本体）；
 *   - 浏览器只认原生 html/css/js —— 由本虚拟机在运行期把 .kvm 翻译成
 *     原生 DOM / CSSOM / 事件行为；也可以用 KVM.translate() 导出原生三元组。
 *
 * 管线：
 *   .kvm 源码 → 分段(@page/@skin/@body/@mind) → 词法 → 语法 → IR
 *        ├─ 运行期：kvm 解释器 + 自研渲染器 → 原生 DOM / 样式表 / 监听器
 *        └─ 导出  ：KVM.translate() → { html, css, js } 原生产物
 * ===================================================================== */

export const VERSION = '0.1.0';

/* ------------------------------------------------------------------ 错误 */
export class KvmError extends Error {
  constructor(msg, line = 0, col = 0, sourceName = '') {
    super(`${sourceName || '<kvm>'}:${line}:${col} ${msg}`);
    this.name = 'KvmError';
    this.kvm = true;
    this.line = line;
    this.col = col;
    this.msg = msg;
  }
}

/* ---------------------------------------------------- 自有标签 → 原生标签 */
/* 页面里不许出现任何原生标签名（div/h1/input…一律拒绝），只认这套自有词表。 */
export const TAGS = {
  stage: { native: 'div', cls: 'kvm-stage' },
  box:   { native: 'div', cls: 'kvm-box' },
  row:   { native: 'div', cls: 'kvm-row' },
  col:   { native: 'div', cls: 'kvm-col' },
  txt:   { native: 'span', cls: 'kvm-txt' },
  title: { native: 'h1', cls: 'kvm-title', lvl: 1 },
  btn:   { native: 'button', cls: 'kvm-btn', init: { type: 'button' } },
  field: { native: 'input', cls: 'kvm-field', void: true, init: { type: 'text' } },
  check: { native: 'input', cls: 'kvm-check', void: true, init: { type: 'checkbox' } },
  area:  { native: 'textarea', cls: 'kvm-area' },
  img:   { native: 'img', cls: 'kvm-img', void: true },
  link:  { native: 'a', cls: 'kvm-link' },
  list:  { native: 'ul', cls: 'kvm-list' },
  item:  { native: 'li', cls: 'kvm-item' },
};

const NATIVE_TAG_HINT = new Set([
  'div', 'span', 'p', 'a', 'img', 'input', 'button', 'ul', 'ol', 'li', 'h1', 'h2',
  'h3', 'h4', 'h5', 'h6', 'table', 'tr', 'td', 'th', 'form', 'label', 'select',
  'option', 'textarea', 'script', 'style', 'link', 'meta', 'body', 'html', 'head',
  'section', 'header', 'footer', 'nav', 'main', 'article', 'aside', 'strong', 'em',
  'pre', 'code', 'br', 'hr', 'video', 'audio', 'canvas', 'iframe',
]);

/* -------------------------------------------------- 自有样式属性 → 原生 CSS */
export const SKIN_PROPS = {
  pad:     { css: 'padding', unit: 'px' },
  margin:  { css: 'margin', unit: 'px' },
  gap:     { css: 'gap', unit: 'px' },
  bg:      { css: 'background-color' },
  fg:      { css: 'color' },
  size:    { css: 'font-size', unit: 'px' },
  weight:  { css: 'font-weight' },
  track:   { css: 'letter-spacing', unit: 'px' },
  width:   { css: 'width', unit: 'px' },
  height:  { css: 'height', unit: 'px' },
  round:   { css: 'border-radius', unit: 'px' },
  border:  { css: 'border', special: 'border' },
  shadow:  { css: 'box-shadow' },
  align:   { css: 'text-align' },
  valign:  { css: 'align-items' },
  justify: { css: 'justify-content' },
  flow:    { css: 'flex-direction', special: 'flow' },
  opacity: { css: 'opacity' },
  z:       { css: 'z-index' },
  cursor:  { css: 'cursor' },
  line:    { css: 'line-height' },
  over:    { css: 'overflow' },
  rotate:  { css: 'transform', special: 'rotate' },
  font:    { css: 'font-family' },
  deco:    { css: 'text-decoration' },
};

/* 事件词表：自有事件名 → 原生事件名 */
export const EVENTS = {
  tap: 'click',
  type: 'input',
  change: 'change',
  enter: '__enter__',   // keydown 过滤 Enter
  focus: 'focus',
  blur: 'blur',
};

/* 内核默认样式（VM 注入，先于页面 @skin） */
export const KERNEL_CSS = `
.kvm-stage{min-height:100vh;box-sizing:border-box}
.kvm-box{box-sizing:border-box}
.kvm-row{display:flex;flex-direction:row;gap:8px;align-items:center;box-sizing:border-box}
.kvm-col{display:flex;flex-direction:column;gap:8px;box-sizing:border-box}
.kvm-txt{display:inline}
.kvm-title{margin:0;font-weight:800}
.kvm-btn{font:inherit;cursor:pointer;border:0;background:#2563eb;color:#fff;padding:8px 14px;border-radius:8px}
.kvm-btn:hover{filter:brightness(1.08)}
.kvm-field,.kvm-area{font:inherit;padding:8px 10px;border:1px solid #334155;border-radius:8px;background:#0f172a;color:#e2e8f0;outline:none}
.kvm-field:focus,.kvm-area:focus{border-color:#2563eb}
.kvm-check{accent-color:#2563eb}
.kvm-list{list-style:none;margin:0;padding:0}
.kvm-link{color:#60a5fa}
.kvm-img{max-width:100%}
`.trim();

/* ------------------------------------------------------------------ 工具 */
function fail(msg, line, col, src) { throw new KvmError(msg, line, col, src); }
const isIdentStart = (c) => /[A-Za-z_]/.test(c);
const isIdentPart = (c) => /[A-Za-z0-9_]/.test(c);

export function strOf(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'object') { try { return JSON.stringify(v); } catch { return String(v); } }
  return String(v);
}

/* ================================================================== 词法
 * mind 段（逻辑段）使用完整词法器：NEWLINE 是语句分隔符。
 * ================================================================== */
const KEYWORDS = new Set([
  'state', 'let', 'fn', 'if', 'else', 'for', 'in', 'return',
  'and', 'or', 'not', 'is', 'isnt', 'true', 'false', 'null',
]);

export function tokenizeMind(src, sourceName = '') {
  const toks = [];
  let i = 0, line = 1, col = 1;
  const n = src.length;
  const push = (type, value, ln, cl) => toks.push({ type, value, line: ln, col: cl });
  while (i < n) {
    const c = src[i];
    if (c === '\n') { push('nl', '\n', line, col); i++; line++; col = 1; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; col++; continue; }
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const sl = line, sc = col; i += 2; col += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') { line++; col = 1; } else col++;
        i++;
      }
      if (i >= n) fail('块注释没有结束', sl, sc, sourceName);
      i += 2; col += 2;
      continue;
    }
    const sl = line, sc = col;
    if (c >= '0' && c <= '9') {
      let j = i;
      while (j < n && /[0-9]/.test(src[j])) j++;
      if (src[j] === '.' && /[0-9]/.test(src[j + 1] || '')) { j++; while (j < n && /[0-9]/.test(src[j])) j++; }
      const raw = src.slice(i, j);
      push('num', Number(raw), sl, sc);
      col += raw.length; i = j;
      continue;
    }
    if (c === '"' || c === "'") {
      const quote = c; i++; col++;
      let out = '';
      while (i < n && src[i] !== quote) {
        if (src[i] === '\\') {
          const e = src[i + 1];
          if (e === 'n') out += '\n';
          else if (e === 't') out += '\t';
          else if (e === '\\') out += '\\';
          else if (e === quote) out += quote;
          else if (e === 'u' && src[i + 2] === '{') {
            const end = src.indexOf('}', i + 2);
            if (end < 0) fail('非法的 \\u{...} 转义', line, col, sourceName);
            out += String.fromCodePoint(parseInt(src.slice(i + 2, end), 16));
            col += end - i + 1; i = end + 1; continue;
          } else out += e;
          i += 2; col += 2; continue;
        }
        if (src[i] === '\n') fail('字符串不能跨行（需要跨行用 @body 的文本或拆分）', line, col, sourceName);
        out += src[i]; i++; col++;
      }
      if (i >= n) fail('字符串没有闭合', sl, sc, sourceName);
      i++; col++;
      push('str', out, sl, sc);
      continue;
    }
    if (isIdentStart(c)) {
      let j = i;
      while (j < n && isIdentPart(src[j])) j++;
      const raw = src.slice(i, j);
      push(KEYWORDS.has(raw) ? 'kw' : 'ident', raw, sl, sc);
      col += raw.length; i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    const three = src.slice(i, i + 3);
    if (three === '...') { push('op', '...', sl, sc); i += 3; col += 3; continue; }
    if (['==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '%='].includes(two)) {
      push('op', two, sl, sc); i += 2; col += 2; continue;
    }
    if ('+-*/%=<>!()[]{},.:'.includes(c)) {
      push('op', c, sl, sc); i++; col++; continue;
    }
    fail(`无法识别的字符 ${JSON.stringify(c)}`, sl, sc, sourceName);
  }
  push('eof', null, line, col);
  return toks;
}

/* ================================================================== 语法
 * 表达式优先级（低 → 高）：
 *   or < and < not < (is isnt < <= > >=) < (+ -) < (* / %) < 一元 - < 后缀 < 原子
 * ================================================================== */
class MindParser {
  constructor(toks, sourceName = '') {
    this.toks = toks;
    this.src = sourceName;
    this.p = 0;
  }
  peek(k = 0) { return this.toks[Math.min(this.p + k, this.toks.length - 1)]; }
  next() { return this.toks[this.p++]; }
  at(type, value) {
    const t = this.peek();
    return t.type === type && (value === undefined || t.value === value);
  }
  eat(type, value) { if (this.at(type, value)) { this.p++; return true; } return false; }
  expect(type, value, what) {
    if (!this.at(type, value)) {
      const t = this.peek();
      fail(`期望 ${what || value || type}，实际是 ${t.type === 'eof' ? '文件结束' : JSON.stringify(t.value)}`, t.line, t.col, this.src);
    }
    return this.next();
  }
  skipNls() { while (this.at('nl')) this.p++; }

  /* ---- 程序：语句列表 ---- */
  program() {
    const stmts = [];
    this.skipNls();
    while (!this.at('eof')) {
      stmts.push(this.statement());
      if (this.at('nl') || this.at('eof')) this.skipNls();
      else {
        const t = this.peek();
        fail(`语句之间需要换行（实际是 ${JSON.stringify(t.value)}）`, t.line, t.col, this.src);
      }
    }
    return stmts;
  }

  block() {
    this.expect('op', '{', "'{'");
    const stmts = [];
    this.skipNls();
    while (!this.at('op', '}')) {
      if (this.at('eof')) fail("块没有用 '}' 结束", this.peek().line, this.peek().col, this.src);
      stmts.push(this.statement());
      if (this.at('nl')) this.skipNls();
      else if (!this.at('op', '}')) {
        const t = this.peek();
        fail(`语句之间需要换行（实际是 ${JSON.stringify(t.value)}）`, t.line, t.col, this.src);
      }
    }
    this.expect('op', '}');
    return stmts;
  }

  statement() {
    const t = this.peek();
    if (t.type === 'kw' && t.value === 'state') {
      this.next();
      const name = this.expect('ident', undefined, '状态名').value;
      this.expect('op', '=', "'='");
      const init = this.expr();
      return { k: 'state', name, init, line: t.line };
    }
    if (t.type === 'kw' && t.value === 'let') {
      this.next();
      const name = this.expect('ident', undefined, '变量名').value;
      this.expect('op', '=', "'='");
      const init = this.expr();
      return { k: 'let', name, init, line: t.line };
    }
    if (t.type === 'kw' && t.value === 'fn') {
      this.next();
      const name = this.expect('ident', undefined, '函数名').value;
      const params = [];
      if (this.eat('op', '(')) {
        if (!this.at('op', ')')) {
          do {
            params.push(this.expect('ident', undefined, '参数名').value);
          } while (this.eat('op', ','));
        }
        this.expect('op', ')', "')'");
      }
      const body = this.block();
      return { k: 'fn', name, params, body, line: t.line };
    }
    if (t.type === 'kw' && t.value === 'if') return this.ifStmt();
    if (t.type === 'kw' && t.value === 'for') {
      this.next();
      const varName = this.expect('ident', undefined, '循环变量').value;
      let idxName = null;
      if (this.eat('op', ',')) idxName = this.expect('ident', undefined, '序号变量').value;
      const kw = this.expect('kw', 'in', "'in'");
      void kw;
      const iter = this.expr();
      const body = this.block();
      return { k: 'for', varName, idxName, iter, body, line: t.line };
    }
    if (t.type === 'kw' && t.value === 'return') {
      this.next();
      let value = null;
      if (!this.at('nl') && !this.at('eof') && !this.at('op', '}')) value = this.expr();
      return { k: 'return', value, line: t.line };
    }
    /* 赋值 或 表达式语句 */
    const e = this.expr();
    const op = this.peek();
    if (op.type === 'op' && ['=', '+=', '-=', '*=', '/=', '%='].includes(op.value)) {
      if (!isLvalue(e)) {
        fail('赋值目标必须是名字或字段/下标路径', op.line, op.col, this.src);
      }
      this.next();
      const value = this.expr();
      return { k: 'assign', target: e, op: op.value, value, line: t.line };
    }
    return { k: 'expr', expr: e, line: t.line };
  }

  ifStmt() {
    const t = this.expect('kw', 'if');
    const test = this.expr();
    const then = this.block();
    let alt = null;
    /* else 允许写在下一行：先回溯跳过换行再看 */
    const elseIdx = this.afterNls();
    if (elseIdx >= 0) {
      this.p = elseIdx + 1;
      if (this.at('kw', 'if')) alt = [this.ifStmt()];
      else alt = this.block();
    }
    return { k: 'if', test, then, alt, line: t.line };
  }

  /** 跳过换行后第一个 token 的下标；不是目标则返回 -1（不移动指针）。 */
  afterNls() {
    let k = this.p;
    while (this.toks[k] && this.toks[k].type === 'nl') k++;
    const t = this.toks[k];
    if (t && t.type === 'kw' && t.value === 'else') return k;
    return -1;
  }

  /* ---- 表达式 ---- */
  expr() { return this.orExpr(); }
  orExpr() {
    let l = this.andExpr();
    while (this.at('kw', 'or')) { this.next(); l = { k: 'bin', op: 'or', l, r: this.andExpr(), line: l.line }; }
    return l;
  }
  andExpr() {
    let l = this.notExpr();
    while (this.at('kw', 'and')) { this.next(); l = { k: 'bin', op: 'and', l, r: this.notExpr(), line: l.line }; }
    return l;
  }
  notExpr() {
    if (this.at('kw', 'not')) {
      const t = this.next();
      return { k: 'un', op: 'not', x: this.notExpr(), line: t.line };
    }
    return this.cmpExpr();
  }
  cmpExpr() {
    let l = this.addExpr();
    for (;;) {
      const t = this.peek();
      if (t.type === 'kw' && (t.value === 'is' || t.value === 'isnt')) {
        this.next(); l = { k: 'bin', op: t.value, l, r: this.addExpr(), line: t.line };
      } else if (t.type === 'op' && (t.value === '==' || t.value === '!=')) {
        /* == / != 是 is / isnt 的友好别名 */
        this.next(); l = { k: 'bin', op: t.value === '==' ? 'is' : 'isnt', l, r: this.addExpr(), line: t.line };
      } else if (t.type === 'op' && ['<', '<=', '>', '>='].includes(t.value)) {
        this.next(); l = { k: 'bin', op: t.value, l, r: this.addExpr(), line: t.line };
      } else return l;
    }
  }
  addExpr() {
    let l = this.mulExpr();
    for (;;) {
      const t = this.peek();
      if (t.type === 'op' && (t.value === '+' || t.value === '-')) {
        this.next(); l = { k: 'bin', op: t.value, l, r: this.mulExpr(), line: t.line };
      } else return l;
    }
  }
  mulExpr() {
    let l = this.unaryExpr();
    for (;;) {
      const t = this.peek();
      if (t.type === 'op' && (t.value === '*' || t.value === '/' || t.value === '%')) {
        this.next(); l = { k: 'bin', op: t.value, l, r: this.unaryExpr(), line: t.line };
      } else return l;
    }
  }
  unaryExpr() {
    if (this.at('op', '-')) {
      const t = this.next();
      return { k: 'un', op: '-', x: this.unaryExpr(), line: t.line };
    }
    return this.postfix();
  }
  postfix() {
    let e = this.atom();
    for (;;) {
      if (this.at('op', '.')) {
        this.next();
        const id = this.expect('ident', undefined, '字段名');
        e = { k: 'mem', obj: e, key: id.value, line: id.line };
      } else if (this.at('op', '[')) {
        this.next();
        const idx = this.expr();
        this.expect('op', ']', "']'");
        e = { k: 'idx', obj: e, idx, line: e.line };
      } else if (this.at('op', '(')) {
        this.next();
        const args = [];
        if (!this.at('op', ')')) {
          do { args.push(this.expr()); } while (this.eat('op', ','));
        }
        this.expect('op', ')', "')'");
        if (e.k !== 'ident') fail('只能通过名字调用函数', e.line, e.col ?? 0, this.src);
        e = { k: 'call', name: e.name, args, line: e.line };
      } else return e;
    }
  }
  atom() {
    const t = this.peek();
    if (t.type === 'num') { this.next(); return { k: 'num', v: t.value, line: t.line }; }
    if (t.type === 'str') { this.next(); return { k: 'str', v: t.value, line: t.line }; }
    if (t.type === 'kw') {
      if (t.value === 'true' || t.value === 'false') { this.next(); return { k: 'bool', v: t.value === 'true', line: t.line }; }
      if (t.value === 'null') { this.next(); return { k: 'null', line: t.line }; }
      if (t.value === 'not') return this.notExpr();
      fail(`表达式里不能出现关键字 ${t.value}`, t.line, t.col, this.src);
    }
    if (t.type === 'ident') { this.next(); return { k: 'ident', name: t.value, line: t.line }; }
    if (t.type === 'op' && t.value === '(') {
      this.next();
      const e = this.expr();
      this.expect('op', ')', "')'");
      return e;
    }
    if (t.type === 'op' && t.value === '[') {
      this.next();
      const items = [];
      if (!this.at('op', ']')) {
        do { items.push(this.expr()); } while (this.eat('op', ','));
      }
      this.expect('op', ']', "']'");
      return { k: 'arr', items, line: t.line };
    }
    if (t.type === 'op' && t.value === '{') {
      this.next();
      const pairs = [];
      if (!this.at('op', '}')) {
        do {
          const keyTok = this.peek();
          let key;
          if (keyTok.type === 'ident' || keyTok.type === 'kw') { key = String(keyTok.value); this.next(); }
          else if (keyTok.type === 'str') { key = keyTok.value; this.next(); }
          else fail('对象键必须是名字或字符串', keyTok.line, keyTok.col, this.src);
          this.expect('op', ':', "':'");
          pairs.push([key, this.expr()]);
        } while (this.eat('op', ','));
      }
      this.expect('op', '}', "'}'");
      return { k: 'obj', pairs, line: t.line };
    }
    fail(`这里应该是一个表达式，实际是 ${t.type === 'eof' ? '文件结束' : JSON.stringify(t.value)}`, t.line, t.col, this.src);
  }
}

function isLvalue(e) {
  if (e.k === 'ident') return true;
  if (e.k === 'mem') return isLvalue(e.obj);
  if (e.k === 'idx') return isLvalue(e.obj);
  return false;
}

/** 解析一段表达式源码（用于 @body 的 {{...}}、属性值）。 */
export function parseExprSource(src, line = 1, col = 1, sourceName = '') {
  const toks = tokenizeMind(src, sourceName);
  if (toks.length === 2 && toks[0].type === 'nl') toks.splice(0, 1); // 空行
  const p = new MindParser(toks, sourceName);
  p.skipNls();
  if (p.at('eof')) fail('表达式为空', line, col, sourceName);
  const e = p.expr();
  p.skipNls();
  if (!p.at('eof')) {
    const t = p.peek();
    fail(`表达式后面有多余内容 ${JSON.stringify(t.value)}`, t.line + line - 1, t.col, sourceName);
  }
  return e;
}

/* ================================================================ 分段
 * 文件 = 可选 @page 行 + @skin/@body/@mind 三段（各最多一次，顺序任意）
 * 段以 @done 结束。
 * ================================================================== */
export function splitSections(source, sourceName = '') {
  const rawLines = source.split(/\r?\n/);
  const out = { page: null, skin: null, body: null, mind: null };
  let cur = null; // {kind, lines:[]}
  const closeCur = () => {
    if (!cur) return;
    out[cur.kind] = cur.lines;
    cur = null;
  };
  for (let i = 0; i < rawLines.length; i++) {
    const ln = i + 1;
    const trimmed = rawLines[i].trim();
    if (cur) {
      if (trimmed === '@done') { closeCur(); continue; }
      cur.lines.push({ text: rawLines[i], ln });
      continue;
    }
    if (!trimmed || trimmed.startsWith('//')) continue;
    const m = trimmed.match(/^@(page|skin|body|mind)\b(.*)$/);
    if (!m) fail(`这里应该以 @page / @skin / @body / @mind 开头（或写 // 注释），实际是 ${JSON.stringify(trimmed.slice(0, 24))}`, ln, 1, sourceName);
    const kind = m[1];
    const rest = m[2].trim();
    if (kind === 'page') {
      if (out.page) fail('@page 只能写一次', ln, 1, sourceName);
      out.page = parsePageLine(rest, ln, sourceName);
      continue;
    }
    if (out[kind]) fail(`@${kind} 段只能写一次`, ln, 1, sourceName);
    cur = { kind, lines: [], startLine: ln };
  }
  if (cur) fail(`@${cur.kind} 段没有用 @done 结束`, cur.startLine, 1, sourceName);
  return out;
}

function parsePageLine(rest, ln, sourceName) {
  if (!rest) fail('@page 后面要写页面名，例如 @page counter', ln, 1, sourceName);
  const m = rest.match(/^([A-Za-z_][A-Za-z0-9_-]*)(.*)$/);
  if (!m) fail('@page 页面名不合法', ln, 1, sourceName);
  const name = m[1];
  const tail = m[2].trim();
  let title = null;
  if (tail) {
    const tm = tail.match(/^title=(?:"([^"]*)"|'([^']*)'|(\S+))\s*(\/\/.*)?$/);
    if (!tm) fail(`@page 只支持 title=... 属性，多余内容：${JSON.stringify(tail)}`, ln, 1, sourceName);
    title = tm[1] ?? tm[2] ?? tm[3];
  }
  return { name, title, line: ln };
}

/* ================================================================ @skin
 * 行格式：selector   prop=value  prop=value ...
 * ================================================================== */
export function parseSkin(lines, sourceName = '') {
  const rules = [];
  for (const { text, ln } of lines) {
    const trimmed = text.trim();
    if (!trimmed || trimmed.startsWith('//')) continue;
    const toks = tokenizeSkinLine(trimmed, ln, sourceName);
    if (!toks.length) continue;
    /* 第一个带 = 的 token 之前的选择器 token 组成后代链；之后全部是属性 */
    const firstProp = toks.findIndex((t) => t.kind === 'prop');
    if (firstProp === 0) fail('样式规则缺少选择器（写在最前面，例如 box pad=12）', ln, 1, sourceName);
    const selToks = firstProp === -1 ? toks : toks.slice(0, firstProp);
    const props = firstProp === -1 ? [] : toks.slice(firstProp);
    if (!props.length) fail('样式规则至少要有一个属性，例如 box pad=12', ln, 1, sourceName);
    for (const p of props) {
      if (p.kind !== 'prop') fail(`属性的值不能带空格（用引号包起来）：${JSON.stringify(p.raw)}`, ln, 1, sourceName);
    }
    const selCss = selToks.map((t) => compileSelector(t.raw, ln, sourceName)).join(' ');
    const decls = [];
    for (const { name, value } of props) {
      decls.push({ name, value, css: compileSkinProp(name, value, ln, sourceName) });
    }
    rules.push({ selector: selToks.map((t) => t.raw).join(' '), selCss, decls, line: ln });
  }
  return rules;
}

function tokenizeSkinLine(line, ln, sourceName) {
  const toks = [];
  let i = 0;
  const n = line.length;
  while (i < n) {
    while (i < n && /\s/.test(line[i])) i++;
    if (i >= n) break;
    if (line[i] === '/' && line[i + 1] === '/') break; // 行尾注释
    const sl = ln;
    /* 尝试读一个 name=value 属性 token（value 可带引号含空格） */
    let j = i;
    while (j < n && !/\s/.test(line[j]) && line[j] !== '=') j++;
    if (j < n && line[j] === '=') {
      const name = line.slice(i, j);
      j++; // 跳过 =
      let value;
      if (j < n && (line[j] === '"' || line[j] === "'")) {
        const q = line[j]; j++;
        let out = '';
        while (j < n && line[j] !== q) { out += line[j]; j++; }
        if (j >= n) fail(`属性 ${name} 的引号没有闭合`, sl, 1, sourceName);
        j++;
        value = out;
      } else {
        let k = j;
        while (k < n && !/\s/.test(line[k])) k++;
        value = line.slice(j, k);
        j = k;
      }
      if (!value) fail(`属性 ${name} 缺少值`, sl, 1, sourceName);
      if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(name)) fail(`样式属性名不合法：${JSON.stringify(name)}`, sl, 1, sourceName);
      toks.push({ kind: 'prop', name, value });
      i = j;
    } else {
      /* 选择器 token（到空格 / 行尾注释为止） */
      let k = i;
      while (k < n && !/\s/.test(line[k])) {
        if (line[k] === '/' && line[k + 1] === '/') break;
        k++;
      }
      const raw = line.slice(i, k);
      if (!raw) { i = k + 1; continue; }
      toks.push({ kind: 'sel', raw });
      i = k;
    }
  }
  return toks;
}

/** 编译单段选择器：tag / .cls / #id / tag.cls / .a.b —— tag 必须在最前。 */
function compileSelector(raw, ln, sourceName) {
  if (!raw) fail('选择器为空', ln, 1, sourceName);
  let idPart = '';
  let body = raw;
  const h = raw.indexOf('#');
  if (h >= 0) {
    const rest = raw.slice(h + 1);
    const m = rest.match(/^[A-Za-z_][A-Za-z0-9_-]*/);
    if (!m) fail(`id 选择器不合法：#${rest.slice(0, 8)}`, ln, 1, sourceName);
    idPart = m[0];
    body = raw.slice(0, h) + rest.slice(m[0].length);
    if (body.includes('#')) fail('一个选择器只能写一个 #id', ln, 1, sourceName);
  }
  if (!body && !idPart) fail(`选择器不合法：${JSON.stringify(raw)}`, ln, 1, sourceName);
  let out = '';
  if (body) {
    const dot = body.indexOf('.');
    const tagPart = dot >= 0 ? body.slice(0, dot) : body;
    const clsPart = dot >= 0 ? body.slice(dot) : '';
    if (tagPart) {
      if (!TAGS[tagPart]) {
        if (NATIVE_TAG_HINT.has(tagPart)) fail(`不认原生标签 ${JSON.stringify(tagPart)} —— KVM_LC 只认自有标签（box/row/txt/btn…）`, ln, 1, sourceName);
        fail(`未知标签 ${JSON.stringify(tagPart)}`, ln, 1, sourceName);
      }
      out = `.${TAGS[tagPart].cls}`;
    }
    if (clsPart) {
      for (const seg of clsPart.slice(1).split('.')) {
        if (!seg) fail(`选择器段不合法：${JSON.stringify(raw)}`, ln, 1, sourceName);
        if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(seg)) fail(`类名不合法：${JSON.stringify(seg)}`, ln, 1, sourceName);
        out += `.${seg}`;
      }
    }
  }
  if (idPart) out += `#${idPart}`;
  if (!out) fail(`选择器不合法：${JSON.stringify(raw)}`, ln, 1, sourceName);
  return out;
}

function compileSkinProp(name, value, ln, sourceName) {
  const meta = SKIN_PROPS[name];
  if (!meta) {
    fail(`未知样式属性 ${JSON.stringify(name)}（可用：${Object.keys(SKIN_PROPS).join(' ')}）`, ln, 1, sourceName);
  }
  let cssValue = value;
  if (meta.special === 'flow') {
    if (value === 'row' || value === 'col') cssValue = value === 'row' ? 'row' : 'column';
    else if (value === 'column') cssValue = 'column';
    else fail(`flow 只接受 row / col，实际是 ${JSON.stringify(value)}`, ln, 1, sourceName);
  } else if (meta.special === 'border') {
    if (/^-?\d+(\.\d+)?$/.test(value)) cssValue = `${value}px solid currentColor`;
  } else if (meta.special === 'rotate') {
    if (/^-?\d+(\.\d+)?$/.test(value)) cssValue = `rotate(${value}deg)`;
    else if (value.includes('rotate(')) cssValue = value;
    else fail(`rotate 接受角度数字，例如 rotate=12，实际是 ${JSON.stringify(value)}`, ln, 1, sourceName);
  } else if (meta.unit === 'px') {
    if (/^-?\d+(\.\d+)?$/.test(value)) cssValue = `${value}px`;
    /* 带单位的原样通过：width=50%、size=1.5rem 都合法 */
  }
  return `${meta.css}:${cssValue}`;
}

/* ================================================================ @body
 * 缩进树；行 = 标签/指令 + 属性 + 文本；块由缩进结束。
 * ================================================================== */
export function parseBody(lines, sourceName = '') {
  const items = [];
  for (const { text, ln } of lines) {
    if (!text.trim() || text.trim().startsWith('//')) continue;
    if (/\t/.test(text.match(/^\s*/)[0])) fail('请使用空格缩进（不支持 Tab）', ln, 1, sourceName);
    items.push({ indent: (text.match(/^ */)[0]).length, text: text.trim(), raw: text, ln });
  }
  if (!items.length) return { kind: 'block', children: [], line: 1 };

  const rootIndent = items[0].indent;
  const stack = [{ indent: -1, node: { kind: 'block', children: [], line: items[0].ln } }];
  let lastWhen = null; // 最近打开的 when（供 else 挂靠）

  for (const it of items) {
    while (stack.length > 1 && stack[stack.length - 1].indent >= it.indent) {
      stack.pop();
      if (stack[stack.length - 1].indent < it.indent) break;
    }
    const parent = stack[stack.length - 1].node;
    const node = parseBodyLine(it, sourceName);
    if (node.kind === 'else') {
      /* else 挂到同缩进的 when 上 */
      const sib = parent.children;
      const w = sib.length ? sib[sib.length - 1] : null;
      if (!w || w.kind !== 'when' || w.else || w.indent !== it.indent) {
        fail('else 必须紧跟在同层的 when 后面', it.ln, 1, sourceName);
      }
      w.else = { kind: 'block', children: [], line: it.ln };
      w.elseIndent = it.indent;
      stack.push({ indent: it.indent, node: w.else, isElse: true });
      lastWhen = null;
      continue;
    }
    if (stack.length === 1 && it.indent !== rootIndent) {
      fail('顶层缩进不一致', it.ln, 1, sourceName);
    }
    node.indent = it.indent;
    parent.children.push(node);
    if (node.kind !== 'block') stack.push({ indent: it.indent, node: node.kind === 'when' || node.kind === 'for' ? node.then : node });
    if (node.kind === 'when') { node.thenIndent = it.indent; lastWhen = node; }
    else if (node.kind !== 'else') lastWhen = null;
    void lastWhen;
  }
  const root = stack[0].node;
  validateBodyTree(root, sourceName);
  return root;
}

/** 结构树整体校验（子节点是后挂上去的，所以统一在建树后走一遍）。 */
function validateBodyTree(node, sourceName) {
  if (node.kind === 'el') {
    const meta = TAGS[node.tag];
    if (meta.void && node.children.length) fail(`${node.tag} 是空元素，不能有子节点`, node.line, 1, sourceName);
    if (node.text.length && node.children.length) fail('一个元素要么写文本，要么写子节点，不能同时写', node.line, 1, sourceName);
    for (const c of node.children) validateBodyTree(c, sourceName);
    return;
  }
  if (node.kind === 'when') {
    validateBodyTree(node.then, sourceName);
    if (node.else) validateBodyTree(node.else, sourceName);
    return;
  }
  if (node.kind === 'for') {
    validateBodyTree(node.then, sourceName);
    return;
  }
  if (node.kind === 'block') {
    for (const c of node.children) validateBodyTree(c, sourceName);
  }
}

function parseBodyLine(it, sourceName) {
  const { text, ln } = it;
  const toks = tokenizeBodyLine(text, ln, sourceName);
  if (!toks.length) fail('空的结构行', ln, 1, sourceName);
  const head = toks[0];
  if (head.kind !== 'word') fail('行首必须是标签名或 when/for/else', ln, 1, sourceName);
  const rest = toks.slice(1);

  if (head.value === 'when') {
    if (!rest.length) fail('when 后面要写条件', ln, 1, sourceName);
    const src = rest.map((t) => t.raw).join(' ');
    const test = parseExprSource(src, ln, 1, sourceName);
    return { kind: 'when', test, then: { kind: 'block', children: [], line: ln }, else: null, line: ln };
  }
  if (head.value === 'for') {
    const src = rest.map((t) => t.raw).join(' ');
    const m = src.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*(?:,\s*([A-Za-z_][A-Za-z0-9_]*))?\s+in\s+([\s\S]+)$/);
    if (!m) fail('for 写法：for item in 表达式  或  for item, i in 表达式', ln, 1, sourceName);
    const iter = parseExprSource(m[3], ln, 1, sourceName);
    return { kind: 'for', varName: m[1], idxName: m[2] || null, iter, then: { kind: 'block', children: [], line: ln }, line: ln };
  }
  if (head.value === 'else') {
    if (rest.length) fail('else 后面不能写内容', ln, 1, sourceName);
    return { kind: 'else', line: ln };
  }
  /* 元素行 */
  const tag = head.value;
  if (tag === 'stage') fail('stage 由虚拟机自动注入，页面里不要手写', ln, 1, sourceName);
  if (!TAGS[tag]) {
    if (NATIVE_TAG_HINT.has(tag)) fail(`不认原生标签 ${JSON.stringify(tag)} —— KVM_LC 页面里只能用自有标签（box/row/col/txt/title/btn/field/check/area/img/link/list/item）`, ln, 1, sourceName);
    fail(`未知标签 ${JSON.stringify(tag)}（可用：${Object.keys(TAGS).join(' ')}）`, ln, 1, sourceName);
  }
  const attrs = [];
  const textToks = [];
  for (const t of rest) {
    if (t.kind === 'attr') attrs.push(parseBodyAttr(t, tag, ln, sourceName));
    else textToks.push(t);
  }
  const textParts = [];
  for (const t of textToks) {
    if (t.kind === 'text') textParts.push(...splitInterp(t.value, ln, sourceName));
    else if (t.kind === 'interp') textParts.push({ expr: t.expr });
    else if (t.kind === 'word') textParts.push({ lit: t.raw }); // 裸词 = 字面文本
  }
  const node = { kind: 'el', tag, attrs, text: textParts, children: [], line: ln };
  if (TAGS[tag].void && textParts.length) fail(`${tag} 是空元素，不能带文本`, ln, 1, sourceName);
  return node;
}

function parseBodyAttr(t, tag, ln, sourceName) {
  const eq = t.raw.indexOf('=');
  const name = t.raw.slice(0, eq);
  let value = t.raw.slice(eq + 1);
  if (!/^[A-Za-z][A-Za-z0-9_]*(:[A-Za-z][A-Za-z0-9_]*)*$/.test(name)) {
    fail(`属性名不合法：${JSON.stringify(name)}`, ln, 1, sourceName);
  }
  if (name.startsWith('on:')) {
    const ev = name.slice(3);
    if (!EVENTS[ev]) fail(`未知事件 on:${ev}（可用：${Object.keys(EVENTS).map((e) => 'on:' + e).join(' ')}）`, ln, 1, sourceName);
    const isQuoted = /^["']/.test(value);
    let src = value;
    if (isQuoted) {
      src = value.slice(1, -1);
      if (value.slice(-1) !== value[0]) fail(`属性 ${name} 引号没有闭合`, ln, 1, sourceName);
    }
    if (!src) fail(`${name} 后面要写调用，例如 ${name}=inc 或 ${name}=add(2)`, ln, 1, sourceName);
    const ast = parseExprSource(src, ln, 1, sourceName);
    let call = ast;
    if (ast.k === 'ident') call = { k: 'call', name: ast.name, args: [], line: ast.line };
    if (call.k !== 'call') fail(`${name} 的值必须是函数调用（如 inc 或 add(2)）`, ln, 1, sourceName);
    return { name, kind: 'on', ev, call, line: ln };
  }
  if (name === 'bind') {
    if (!['field', 'area', 'check'].includes(tag)) fail('bind 只能用在 field / area / check 上', ln, 1, sourceName);
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) fail('bind 后面只写状态名，例如 bind=draft', ln, 1, sourceName);
    return { name, kind: 'bind', state: value, line: ln };
  }
  if (name === 'show') {
    const src = /^["']/.test(value) ? value.slice(1, -1) : value;
    const ast = parseExprSource(src, ln, 1, sourceName);
    return { name, kind: 'show', test: ast, line: ln };
  }
  /* 结构属性：id cls src href alt hint lvl type —— 值可含 {{ }} 插值 */
  const STRUCT = new Set(['id', 'cls', 'src', 'href', 'alt', 'hint', 'lvl', 'type']);
  if (!STRUCT.has(name)) {
    fail(`未知属性 ${JSON.stringify(name)}（可用：${[...STRUCT].join(' ')} bind show ${Object.keys(EVENTS).map((e) => 'on:' + e).join(' ')}）`, ln, 1, sourceName);
  }
  if (name === 'lvl') {
    if (!/^[1-6]$/.test(value)) fail('lvl 只接受 1-6（标题级别）', ln, 1, sourceName);
    return { name, kind: 'static', value, line: ln };
  }
  if (name === 'type') {
    if (!['text', 'password', 'number', 'email', 'search'].includes(value)) {
      fail('field 的 type 只接受 text/password/number/email/search', ln, 1, sourceName);
    }
    return { name, kind: 'static', value, line: ln };
  }
  if (name === 'cls' && /^["']/.test(value) && value.slice(-1) !== value[0]) {
    fail('cls 引号没有闭合', ln, 1, sourceName);
  }
  const unquoted = /^["']/.test(value) ? value.slice(1, -1) : value;
  if (unquoted.includes('{{')) {
    return { name, kind: 'dyn', parts: splitInterp(unquoted, ln, sourceName), line: ln };
  }
  return { name, kind: 'static', value: unquoted, line: ln };
}

function tokenizeBodyLine(text, ln, sourceName) {
  const toks = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    while (i < n && /\s/.test(text[i])) i++;
    if (i >= n) break;
    if (text[i] === '/' && text[i + 1] === '/') break;
    const sl = ln;
    if (text[i] === '"') {
      let j = i + 1, out = '';
      while (j < n && text[j] !== '"') {
        if (text[j] === '\\' && j + 1 < n) { out += text[j + 1] === 'n' ? '\n' : text[j + 1]; j += 2; continue; }
        out += text[j]; j++;
      }
      if (j >= n) fail('文本引号没有闭合', sl, 1, sourceName);
      toks.push({ kind: 'text', value: out, raw: text.slice(i, j + 1) });
      i = j + 1;
      continue;
    }
    if (text[i] === '{' && text[i + 1] === '{') {
      const end = text.indexOf('}}', i + 2);
      if (end < 0) fail('{{ 插值没有用 }} 闭合', sl, 1, sourceName);
      const src = text.slice(i + 2, end).trim();
      const ast = parseExprSource(src, sl, 1, sourceName);
      toks.push({ kind: 'interp', expr: ast, raw: text.slice(i, end + 2) });
      i = end + 2;
      continue;
    }
    /* 单词（可能是 attr：name=value，value 可带引号） */
    let j = i;
    while (j < n && !/\s/.test(text[j])) {
      if (text[j] === '=' && j > i) break;
      if (text[j] === '"' && j > i && text[j - 1] === '=') break;
      j++;
    }
    if (j < n && text[j] === '=') {
      /* attr：继续读 value（可带引号含空格） */
      let k = j + 1;
      if (k < n && (text[k] === '"' || text[k] === "'")) {
        const q = text[k]; k++;
        while (k < n && text[k] !== q) k++;
        if (k >= n) fail('属性值引号没有闭合', sl, 1, sourceName);
        k++;
      } else {
        while (k < n && !/\s/.test(text[k])) k++;
      }
      toks.push({ kind: 'attr', raw: text.slice(i, k) });
      i = k;
      continue;
    }
    /* 裸词 = 文本 */
    let k = i;
    while (k < n && !/\s/.test(text[k])) k++;
    const word = text.slice(i, k);
    if (word === 'in' || /^[0-9]/.test(word)) toks.push({ kind: 'text', value: word, raw: word });
    else toks.push({ kind: 'word', value: word, raw: word });
    i = k;
  }
  return toks;
}

/** 把含 {{ }} 的字符串切成 {lit} / {expr} 部件 */
function splitInterp(str, ln, sourceName) {
  const parts = [];
  const re = /\{\{([\s\S]*?)\}\}/g;
  let last = 0, m;
  while ((m = re.exec(str))) {
    if (m.index > last) parts.push({ lit: str.slice(last, m.index) });
    const src = m[1].trim();
    if (!src) fail('{{ }} 里不能为空', ln, 1, sourceName);
    parts.push({ expr: parseExprSource(src, ln, 1, sourceName) });
    last = m.index + m[0].length;
  }
  if (last < str.length) parts.push({ lit: str.slice(last) });
  return parts;
}

/* ============================================================ 整体编译 */
export function parse(source, sourceName = '') {
  const secs = splitSections(source, sourceName);
  const page = secs.page || { name: 'page', title: null, line: 1 };
  const skin = secs.skin ? parseSkin(secs.skin, sourceName) : [];
  const body = secs.body ? parseBody(secs.body, sourceName) : { kind: 'block', children: [], line: 1 };
  let mind = [];
  if (secs.mind) {
    const src = secs.mind.map((l) => l.text).join('\n');
    const baseLine = secs.mind.length ? secs.mind[0].ln : 1;
    const toks = tokenizeMind(src, sourceName);
    const p = new MindParser(toks, sourceName);
    mind = p.program().map((s) => shiftLine(s, baseLine - 1));
    void baseLine;
  }
  const prog = {
    page, skin, body, mind,
    states: [], fns: [],
    css: compileSkinRules(skin, sourceName),
    sourceName,
  };
  indexMind(prog, sourceName);
  checkBody(prog, sourceName);
  return prog;
}

function shiftLine(node, delta) {
  if (!delta || typeof node !== 'object') return node;
  if (Array.isArray(node)) { for (const x of node) shiftLine(x, delta); return node; }
  if (typeof node.line === 'number') node.line += delta;
  for (const k of Object.keys(node)) {
    if (k === 'line') continue;
    const v = node[k];
    if (v && typeof v === 'object') shiftLine(v, delta);
  }
  return node;
}

export function compileSkinRules(rules, sourceName = '') {
  void sourceName;
  const out = [KERNEL_CSS];
  for (const r of rules) {
    out.push(`${r.selCss}{${r.decls.map((d) => d.css).join(';')}}`);
  }
  return out.join('\n');
}

/** 收集 state / fn 声明，检查重复。 */
function indexMind(prog, sourceName) {
  const states = new Set();
  const fns = new Set();
  const walk = (stmts) => {
    for (const s of stmts) {
      if (s.k === 'state') {
        if (states.has(s.name)) fail(`状态 ${s.name} 重复声明`, s.line, 1, sourceName);
        if (fns.has(s.name)) fail(`${s.name} 已经是函数名`, s.line, 1, sourceName);
        states.add(s.name);
        prog.states.push({ name: s.name, init: s.init, line: s.line });
      } else if (s.k === 'fn') {
        if (fns.has(s.name)) fail(`函数 ${s.name} 重复声明`, s.line, 1, sourceName);
        if (states.has(s.name)) fail(`${s.name} 已经是状态名`, s.line, 1, sourceName);
        fns.add(s.name);
        prog.fns.push({ name: s.name, params: s.params, body: s.body, line: s.line });
      } else if (s.k === 'if') {
        walk(s.then); if (s.alt) walk(s.alt);
      } else if (s.k === 'for') {
        walk(s.body);
      }
    }
  };
  walk(prog.mind);
  prog.stateSet = states;
  prog.fnSet = fns;
}

/* 表达式名字检查：locals（参数/let/循环变量）→ fn → state → 内建 */
const BUILTINS = new Set([
  'log', 'len', 'str', 'num', 'upper', 'lower', 'trim', 'join',
  'push', 'remove', 'has', 'keys', 'values',
  'now', 'min', 'max', 'abs', 'floor', 'ceil', 'round',
  'range', 'title', 'toast', 'goto',
]);

export function isBuiltin(name) { return BUILTINS.has(name); }

function checkExpr(ast, scope, prog, errs, sourceName, line) {
  const walk = (e, sc) => {
    switch (e.k) {
      case 'ident':
        if (sc.has(e.name)) return;
        if (prog.fnSet.has(e.name)) {
          errs.push({ line: e.line || line, col: 1, msg: `函数 ${e.name} 不能当值使用`, sourceName });
          return;
        }
        if (prog.stateSet.has(e.name)) return;
        if (BUILTINS.has(e.name)) {
          errs.push({ line: e.line || line, col: 1, msg: `内建函数 ${e.name} 不能当值使用`, sourceName });
          return;
        }
        errs.push({ line: e.line || line, col: 1, msg: `未定义的名字 ${e.name}`, sourceName });
        return;
      case 'call': {
        const inFn = prog.fnSet.has(e.name) || BUILTINS.has(e.name) || sc.has(e.name);
        if (!inFn) errs.push({ line: e.line || line, col: 1, msg: `未定义的函数 ${e.name}()`, sourceName });
        else if (sc.has(e.name)) errs.push({ line: e.line || line, col: 1, msg: `${e.name} 是变量，不能当函数调用`, sourceName });
        for (const a of e.args) walk(a, sc);
        return;
      }
      case 'bin': walk(e.l, sc); walk(e.r, sc); return;
      case 'un': walk(e.x, sc); return;
      case 'mem': walk(e.obj, sc); return;
      case 'idx': walk(e.obj, sc); walk(e.idx, sc); return;
      case 'arr': for (const x of e.items) walk(x, sc); return;
      case 'obj': for (const [, v] of e.pairs) walk(v, sc); return;
      default: return;
    }
  };
  walk(ast, scope);
}

function checkStmts(stmts, scope, prog, errs, sourceName, inFn) {
  for (const s of stmts) {
    switch (s.k) {
      case 'state':
        if (inFn) errs.push({ line: s.line, col: 1, msg: 'state 只能写在 @mind 顶层', sourceName });
        checkExpr(s.init, scope, prog, errs, sourceName, s.line);
        break;
      case 'let':
        if (!inFn) errs.push({ line: s.line, col: 1, msg: 'let 只能写在 fn / if / for 里面', sourceName });
        checkExpr(s.init, scope, prog, errs, sourceName, s.line);
        scope.add(s.name);
        break;
      case 'fn':
        if (inFn) errs.push({ line: s.line, col: 1, msg: 'fn 不能嵌套声明', sourceName });
        {
        const inner = new Set(scope);
        for (const p of s.params) {
          if (inner.has(p)) errs.push({ line: s.line, col: 1, msg: `参数 ${p} 重复`, sourceName });
          inner.add(p);
        }
        checkStmts(s.body, inner, prog, errs, sourceName, true);
        break;
      }
      case 'if':
        checkExpr(s.test, scope, prog, errs, sourceName, s.line);
        checkStmts(s.then, new Set(scope), prog, errs, sourceName, inFn);
        if (s.alt) checkStmts(s.alt, new Set(scope), prog, errs, sourceName, inFn);
        break;
      case 'for': {
        checkExpr(s.iter, scope, prog, errs, sourceName, s.line);
        const inner = new Set(scope);
        inner.add(s.varName);
        if (s.idxName) inner.add(s.idxName);
        checkStmts(s.body, inner, prog, errs, sourceName, inFn);
        break;
      }
      case 'return':
        if (!inFn) errs.push({ line: s.line, col: 1, msg: 'return 只能写在 fn 里面', sourceName });
        if (s.value) checkExpr(s.value, scope, prog, errs, sourceName, s.line);
        break;
      case 'assign': {
        const root = lvalueRoot(s.target);
        const isLocal = scope.has(root);
        if (!isLocal && !prog.stateSet.has(root)) {
          errs.push({ line: s.line, col: 1, msg: `只能给状态或局部变量赋值：${root}`, sourceName });
        }
        if (isLocal && prog.stateSet.has(root)) {
          /* 局部遮蔽状态：允许，但提示？保持静默 */
        }
        checkExpr(s.value, scope, prog, errs, sourceName, s.line);
        /* 目标路径上的下标表达式也要查 */
        const path = lvaluePath(s.target);
        for (const p of path) if (p && typeof p === 'object') checkExpr(p, scope, prog, errs, sourceName, s.line);
        break;
      }
      case 'expr':
        checkExpr(s.expr, scope, prog, errs, sourceName, s.line);
        break;
      default:
        errs.push({ line: s.line || 0, col: 1, msg: `未知语句 ${s.k}`, sourceName });
    }
  }
}

function lvalueRoot(e) {
  if (e.k === 'ident') return e.name;
  return lvalueRoot(e.obj);
}
function lvaluePath(e) {
  if (e.k === 'ident') return [];
  if (e.k === 'mem') return [...lvaluePath(e.obj), e.key];
  if (e.k === 'idx') return [...lvaluePath(e.obj), e.idx];
  return [];
}

/** 检查 @body 里用到的名字（绑定、事件、when/for）。 */
function checkBody(prog, sourceName) {
  const errs = [];
  const base = new Set();
  const walk = (node, scope) => {
    if (node.kind === 'block') { for (const c of node.children) walk(c, scope); return; }
    if (node.kind === 'when') {
      checkExpr(node.test, scope, prog, errs, sourceName, node.line);
      walk(node.then, new Set(scope));
      if (node.else) walk(node.else, new Set(scope));
      return;
    }
    if (node.kind === 'for') {
      checkExpr(node.iter, scope, prog, errs, sourceName, node.line);
      const inner = new Set(scope);
      inner.add(node.varName);
      if (node.idxName) inner.add(node.idxName);
      walk(node.then, inner);
      return;
    }
    if (node.kind === 'el') {
      for (const t of node.text) if (t.expr) checkExpr(t.expr, scope, prog, errs, sourceName, node.line);
      for (const a of node.attrs) {
        if (a.kind === 'on') checkExpr(a.call, scope, prog, errs, sourceName, a.line);
        else if (a.kind === 'show') checkExpr(a.test, scope, prog, errs, sourceName, a.line);
        else if (a.kind === 'dyn') for (const p of a.parts) if (p.expr) checkExpr(p.expr, scope, prog, errs, sourceName, a.line);
        else if (a.kind === 'bind') {
          if (!prog.stateSet.has(a.state)) errs.push({ line: a.line, col: 1, msg: `bind 指向的状态 ${a.state} 不存在`, sourceName });
        }
      }
      for (const c of node.children) walk(c, scope);
      return;
    }
  };
  walk(prog.body, base);
  if (errs.length) {
    const e = errs[0];
    fail(e.msg, e.line, e.col, e.sourceName || sourceName);
  }
}

/** 语法检查（不抛异常，返回报告）。 */
export function verify(source, sourceName = '') {
  try {
    parse(source, sourceName);
    return { ok: true, errors: [] };
  } catch (err) {
    if (err instanceof KvmError) return { ok: false, errors: [{ line: err.line, col: err.col, msg: err.msg }] };
    return { ok: false, errors: [{ line: 0, col: 0, msg: String(err && err.message || err) }] };
  }
}

/* ==================================================================
 * 运行时解释器：状态信号 + 依赖收集 + 脏队列 flush + 语句执行
 * 完全 DOM 无关，可在 Node 里直接测试。
 * ================================================================== */
export function createRuntime(prog, hooks = {}) {
  const cells = new Map();      // name -> cell
  const fnTable = new Map();    // name -> {params, body}
  let collector = null;         // 正在收集依赖的 effect
  const dirty = new Set();
  let flushScheduled = false;
  let alive = true;
  const MAX_STEPS = 200000;
  let budget = MAX_STEPS;
  const MAX_CALL_DEPTH = 100;
  const MAX_LOOP = 10000;
  let callDepth = 0;

  const log = hooks.log || ((...a) => { if (typeof console !== 'undefined') console.log(...a); });
  const toast = hooks.toast || ((m) => { if (typeof console !== 'undefined') console.log('[toast]', strOf(m)); });
  const setTitle = hooks.title || ((s) => { if (typeof document !== 'undefined') document.title = strOf(s); });
  const gotoPage = hooks.goto || ((p) => { if (typeof location !== 'undefined') location.hash = '#/' + p; });

  function step() {
    if (--budget < 0) fail('执行超出步数上限（防止死循环）', 0, 0, prog.sourceName);
  }

  /* ---- 信号 ----
   * track=false 的单元是「局部变量」（参数 / let / 循环变量）：
   * 它们的读写绝不进入依赖收集 —— 否则渲染效果会订阅临时局部单元，
   * 在函数执行中被写一次就自我脏化，造成无限重算。 */
  function makeCell(name, value, track = true) {
    const cell = { name, value, subs: new Set(), track };
    cell.get = () => {
      if (collector && cell.track) { collector.deps.add(cell); cell.subs.add(collector); }
      return cell.value;
    };
    cell.set = (v) => {
      if (Object.is(cell.value, v)) return;
      cell.value = v;
      for (const e of cell.subs) dirty.add(e);
      schedule();
    };
    return cell;
  }

  function schedule() {
    if (flushScheduled || !alive) return;
    flushScheduled = true;
    queueMicrotask(() => { flushScheduled = false; flush(); });
  }

  function flush() {
    budget = MAX_STEPS;
    let guard = 0;
    while (dirty.size) {
      if (++guard > 10000) fail('更新风暴：依赖图在一次 flush 里跑了 10000 轮', 0, 0, prog.sourceName);
      const batch = [...dirty];
      dirty.clear();
      for (const e of batch) if (e.alive) runEffect(e);
    }
  }

  function runEffect(e) {
    for (const d of e.deps) d.subs.delete(e);
    e.deps.clear();
    const prev = collector;
    collector = e;
    try {
      e.apply(e.read());
    } finally {
      collector = prev;
    }
  }

  /** 注册一个“读取依赖 → 写出结果”的渲染效果。scope 为 null 表示页面级。 */
  function effect(read, apply, scope) {
    const e = { deps: new Set(), alive: true, read, apply };
    e.kill = () => {
      e.alive = false;
      for (const d of e.deps) d.subs.delete(e);
      e.deps.clear();
      dirty.delete(e);
    };
    if (scope) scope.effects.push(e);
    budget = MAX_STEPS;
    runEffect(e);
    return e;
  }

  function newScope(parent) {
    const sc = { effects: [], parent: parent || null, alive: true };
    sc.kill = () => {
      sc.alive = false;
      for (const e of sc.effects) e.kill();
      sc.effects.length = 0;
      if (sc.children) for (const c of sc.children) c.kill();
      if (sc.parent && sc.parent.children) {
        const i = sc.parent.children.indexOf(sc);
        if (i >= 0) sc.parent.children.splice(i, 1);
      }
    };
    sc.children = [];
    if (sc.parent) sc.parent.children.push(sc);
    return sc;
  }

  /* ---- 内建函数 ---- */
  const builtins = {
    log: (...a) => { log(...a); return null; },
    len: (x) => (x == null ? 0 : x.length),
    str: (v) => strOf(v),
    num: (v) => { const n = Number(v); return Number.isNaN(n) ? 0 : n; },
    upper: (s) => String(s ?? '').toUpperCase(),
    lower: (s) => String(s ?? '').toLowerCase(),
    trim: (s) => String(s ?? '').trim(),
    join: (a, sep) => (a || []).map(strOf).join(sep === undefined ? ',' : strOf(sep)),
    push: (a, x) => (Array.isArray(a) ? a.concat([x]) : [...String(a), x]),
    remove: (a, i) => {
      if (Array.isArray(a)) { const n = a.slice(); n.splice(Number(i), 1); return n; }
      fail('remove 需要数组', 0, 0, prog.sourceName);
    },
    has: (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k),
    keys: (o) => (o == null ? [] : Object.keys(o)),
    values: (o) => (o == null ? [] : Object.keys(o).map((k) => o[k])),
    now: () => Date.now(),
    min: (...v) => Math.min(...v),
    max: (...v) => Math.max(...v),
    abs: Math.abs,
    floor: Math.floor,
    ceil: Math.ceil,
    round: Math.round,
    range: (a, b) => { const r = []; for (let i = a; i < b; i++) r.push(i); if (r.length > MAX_LOOP) fail('range 超过 10000 项', 0, 0, prog.sourceName); return r; },
    title: (s) => { setTitle(strOf(s)); return null; },
    toast: (s) => { toast(strOf(s)); return null; },
    goto: (p) => { gotoPage(strOf(p)); return null; },
  };

  /* ---- 名字解析 ---- */
  function lookup(name, env) {
    if (env && env.locals.has(name)) return { kind: 'local', cell: env.locals.get(name) };
    if (fnTable.has(name)) return { kind: 'fn' };
    if (cells.has(name)) return { kind: 'state', cell: cells.get(name) };
    if (builtins[name]) return { kind: 'builtin' };
    fail(`未定义的名字 ${name}`, 0, 0, prog.sourceName);
  }

  /* ---- 表达式求值 ---- */
  function evalExpr(e, env) {
    step();
    switch (e.k) {
      case 'num': return e.v;
      case 'str': return e.v;
      case 'bool': return e.v;
      case 'null': return null;
      case 'ident': {
        const r = lookup(e.name, env);
        if (r.kind === 'state' || r.kind === 'local') return r.cell.get();
        fail(`${e.name} 是${r.kind === 'fn' ? '函数' : '内建函数'}，不能当值使用`, e.line, 1, prog.sourceName);
      }
      case 'call': return callByName(e.name, e.args.map((a) => evalExpr(a, env)), env, e.line);
      case 'bin': {
        const op = e.op;
        if (op === 'and') { const l = evalExpr(e.l, env); return l ? evalExpr(e.r, env) : l; }
        if (op === 'or') { const l = evalExpr(e.l, env); return l ? l : evalExpr(e.r, env); }
        const l = evalExpr(e.l, env);
        const r = evalExpr(e.r, env);
        switch (op) {
          case '+': return l + r;
          case '-': return l - r;
          case '*': return l * r;
          case '/': return l / r;
          case '%': return l % r;
          case 'is': return Object.is(l, r);
          case 'isnt': return !Object.is(l, r);
          case '<': return l < r;
          case '<=': return l <= r;
          case '>': return l > r;
          case '>=': return l >= r;
          default: fail(`未知运算符 ${op}`, e.line, 1, prog.sourceName);
        }
        break;
      }
      case 'un': {
        const x = evalExpr(e.x, env);
        if (e.op === 'not') return !x;
        if (e.op === '-') return -x;
        fail(`未知一元运算 ${e.op}`, e.line, 1, prog.sourceName);
      }
      case 'mem': {
        const obj = evalExpr(e.obj, env);
        if (obj == null) fail(`读取字段 ${e.key} 失败：值是 ${obj === null ? 'null' : 'undefined'}`, e.line, 1, prog.sourceName);
        return obj[e.key];
      }
      case 'idx': {
        const obj = evalExpr(e.obj, env);
        const i = evalExpr(e.idx, env);
        if (obj == null) fail('下标读取失败：值是 null/undefined', e.line, 1, prog.sourceName);
        return obj[i];
      }
      case 'arr': return e.items.map((x) => evalExpr(x, env));
      case 'obj': {
        const o = {};
        for (const [k, v] of e.pairs) o[k] = evalExpr(v, env);
        return o;
      }
      default:
        fail(`未知表达式节点 ${e.k}`, e.line || 0, 1, prog.sourceName);
    }
    fail('不可达', e.line || 0, 1, prog.sourceName);
  }

  function callByName(name, args, env, line) {
    if (fnTable.has(name)) {
      const fn = fnTable.get(name);
      if (args.length !== fn.params.length) {
        fail(`${name}() 需要 ${fn.params.length} 个参数，收到 ${args.length}`, line || fn.line, 1, prog.sourceName);
      }
      if (callDepth >= MAX_CALL_DEPTH) fail('函数调用层数超过 100（可能无限递归）', line || fn.line, 1, prog.sourceName);
      const locals = new Map();
      fn.params.forEach((p, i) => locals.set(p, makeCell(`$${p}`, args[i], false)));
      callDepth++;
      try {
        return execStmts(fn.body, { locals, ret: { done: false, value: null } }, true);
      } finally {
        callDepth--;
      }
    }
    if (builtins[name]) {
      if (env && env.budgetHook) env.budgetHook();
      return builtins[name](...args);
    }
    fail(`未定义的函数 ${name}()`, line || 0, 1, prog.sourceName);
  }

  /* 事件入口：执行一个调用表达式并同步 flush。 */
  function runCall(callAst, env) {
    const prevBudget = budget;
    budget = MAX_STEPS;
    try {
      const args = callAst.args.map((a) => evalExpr(a, env));
      const r = callByName(callAst.name, args, env, callAst.line);
      flush();
      return r;
    } finally {
      budget = prevBudget;
      flush();
    }
  }

  /* ---- 语句执行 ---- */
  function execStmts(stmts, env, inFn) {
    for (const s of stmts) {
      step();
      switch (s.k) {
        case 'state':
        case 'fn':
          fail('函数体里不能声明 state / fn', s.line, 1, prog.sourceName);
          break;
        case 'let': {
          const v = evalExpr(s.init, env);
          if (env.locals.has(s.name)) fail(`变量 ${s.name} 重复声明`, s.line, 1, prog.sourceName);
          env.locals.set(s.name, makeCell(`$${s.name}`, v, false));
          break;
        }
        case 'if': {
          const t = evalExpr(s.test, env);
          if (t) execStmts(s.then, env, inFn);
          else if (s.alt) execStmts(s.alt, env, inFn);
          break;
        }
        case 'for': {
          const it = evalExpr(s.iter, env);
          if (it == null) fail('for 的表达式结果是 null', s.line, 1, prog.sourceName);
          const arr = Array.isArray(it) ? it : (typeof it === 'string' ? it : fail('for 需要数组或字符串', s.line, 1, prog.sourceName));
          if (arr.length > MAX_LOOP) fail(`for 超过 ${MAX_LOOP} 项`, s.line, 1, prog.sourceName);
          for (let i = 0; i < arr.length; i++) {
            step();
            const inner = { locals: new Map(env.locals), ret: env.ret };
            inner.locals.set(s.varName, makeCell(`$${s.varName}`, arr[i], false));
            if (s.idxName) inner.locals.set(s.idxName, makeCell(`$${s.idxName}`, i, false));
            execStmts(s.body, inner, inFn);
            if (env.ret && env.ret.done) return env.ret.value;
          }
          break;
        }
        case 'return': {
          if (!inFn) fail('return 只能写在 fn 里面', s.line, 1, prog.sourceName);
          env.ret.done = true;
          env.ret.value = s.value ? evalExpr(s.value, env) : null;
          return env.ret.value;
        }
        case 'assign': {
          const v = evalAssignValue(s, env); // 复合赋值在这里算出最终值
          applyAssign(s.target, v, env, s.line);
          break;
        }
        case 'expr':
          evalExpr(s.expr, env);
          break;
        default:
          fail(`未知语句 ${s.k}`, s.line, 1, prog.sourceName);
      }
      if (env.ret && env.ret.done) return env.ret.value;
    }
    return inFn ? null : undefined;
  }

  function evalAssignValue(s, env) {
    if (s.op === '=') return evalExpr(s.value, env);
    const cur = evalLvalue(s.target, env);
    const rhs = evalExpr(s.value, env);
    switch (s.op) {
      case '+=': return cur + rhs;
      case '-=': return cur - rhs;
      case '*=': return cur * rhs;
      case '/=': return cur / rhs;
      case '%=': return cur % rhs;
      default: fail(`未知赋值运算 ${s.op}`, s.line, 1, prog.sourceName);
    }
  }

  function evalLvalue(target, env) {
    const rootName = lvalueRoot(target);
    const path = lvaluePath(target);
    const r = lookup(rootName, env);
    if (r.kind !== 'state' && r.kind !== 'local') {
      fail(`${rootName} 不能被赋值`, 0, 0, prog.sourceName);
    }
    let cur = r.cell.get();
    for (const key of path) {
      const k = typeof key === 'object' ? evalExpr(key, env) : key;
      if (cur == null) fail(`赋值路径经过 null：${rootName}`, 0, 0, prog.sourceName);
      cur = cur[k];
    }
    return cur;
  }

  /** 路径赋值：value 必须是最终值；沿路径结构复制（copy-on-write）后写回根。 */
  function applyAssign(target, value, env, line) {
    const rootName = lvalueRoot(target);
    const path = lvaluePath(target);
    const r = lookup(rootName, env, line);
    if (r.kind !== 'state' && r.kind !== 'local') fail(`${rootName} 不能被赋值`, line, 1, prog.sourceName);
    if (path.length === 0) {
      r.cell.set(value);
      return;
    }
    const keys = path.map((k) => (typeof k === 'object' ? evalExpr(k, env) : k));
    const root = r.cell.get();
    r.cell.set(setPathCopy(root, keys, value, line));
  }

  function setPathCopy(root, keys, val, line) {
    if (!keys.length) return val;
    const k = keys[0];
    if (root == null || typeof root !== 'object') {
      fail(`赋值路径经过非对象值（${String(root)}）`, line, 1, prog.sourceName);
    }
    const copy = Array.isArray(root) ? root.slice() : Object.assign(Object.create(null), root);
    copy[k] = setPathCopy(root[k], keys.slice(1), val, line);
    return copy;
  }

  /* ---- 装载程序 ---- */
  const rootScope = newScope(null);
  const topEnv = { locals: new Map(), ret: { done: false, value: null } };

  for (const st of prog.states) {
    const v = evalExpr(st.init, topEnv);
    cells.set(st.name, makeCell(st.name, v));
  }
  for (const fn of prog.fns) fnTable.set(fn.name, { params: fn.params, body: fn.body, line: fn.line });
  /* 顶层其余语句执行一次（如 log 调试） */
  const topLevelRest = prog.mind.filter((s) => s.k !== 'state' && s.k !== 'fn');
  if (topLevelRest.length) execStmts(topLevelRest, topEnv, false);

  return {
    prog,
    cells,
    fnTable,
    rootScope,
    evalExpr,
    runCall,
    flush,
    effect,
    newScope,
    localCell: (name, value) => makeCell(name, value, false),
    get(name) { const c = cells.get(name); if (!c) fail(`状态 ${name} 不存在`, 0, 0, prog.sourceName); return c.value; },
    set(name, v) { const c = cells.get(name); if (!c) fail(`状态 ${name} 不存在`, 0, 0, prog.sourceName); c.set(v); flush(); },
    call(name, ...args) {
      const prev = budget; budget = MAX_STEPS;
      try {
        const r = callByName(name, args, null, 0);
        flush();
        return r;
      } finally { budget = prev; }
    },
    dispose() {
      alive = false;
      dirty.clear();
      rootScope.kill();
      cells.clear();
      fnTable.clear();
    },
    inspect() {
      const out = {};
      for (const [k, c] of cells) out[k] = c.value;
      return out;
    },
  };
}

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

function nativeTagOf(node) {
  const meta = TAGS[node.tag];
  let tag = meta.native;
  if (node.tag === 'title') {
    const lvlAttr = node.attrs.find((a) => a.name === 'lvl');
    const lvl = lvlAttr && lvlAttr.kind === 'static' ? Number(lvlAttr.value) : 1;
    tag = `h${Math.min(6, Math.max(1, lvl))}`;
  }
  return tag;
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
  el.className = meta.cls;
  if (meta.init) for (const k of Object.keys(meta.init)) el.setAttribute(k, meta.init[k]);

  /* 第一遍：静态属性（含静态 cls） */
  const staticCls = [];
  for (const a of node.attrs) {
    if (a.kind !== 'static') continue;
    if (a.name === 'cls') { if (a.value) staticCls.push(a.value); continue; }
    if (a.name === 'lvl') continue; // lvl 只决定标签级别
    const attrName = a.name === 'hint' ? 'placeholder' : a.name;
    el.setAttribute(attrName, a.value);
  }
  if (staticCls.length) el.className = `${meta.cls} ${staticCls.join(' ')}`;
  const baseCls = () => `${meta.cls}${staticCls.length ? ' ' + staticCls.join(' ') : ''}`;

  /* 第二遍：动态属性 / 显示 / 绑定 / 事件 */
  for (const a of node.attrs) {
    if (a.kind === 'dyn') {
      const name = a.name === 'hint' ? 'placeholder' : a.name;
      runtime.effect(
        () => compose(a.parts, env, runtime),
        (v) => {
          if (name === 'cls') el.className = v ? `${baseCls()} ${v}` : baseCls();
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
      const native = EVENTS[a.ev];
      const listener = () => { runtime.runCall(a.call, env); };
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

/* ==================================================================
 * 翻译器：把同一份 IR 翻译成原生三元组 { html, css, js }
 * —— 这就是“浏览器如何认识 KVM_LC”的答案：
 *    运行期由虚拟机直接构造原生 DOM/CSSOM/监听器；
 *    离线可用 translate()/kvmc 导出真正的原生 html/css/js 文件。
 * ================================================================== */

function q(s) { return JSON.stringify(s); }

function staticInfo(node) {
  const meta = TAGS[node.tag];
  const attrs = { ...(meta.init || {}) };
  let cls = meta.cls;
  for (const a of node.attrs) {
    if (a.kind !== 'static') continue;
    if (a.name === 'cls') { if (a.value) cls += ' ' + a.value; continue; }
    if (a.name === 'lvl') continue; // lvl 只决定标签级别，不写进属性
    attrs[a.name === 'hint' ? 'placeholder' : a.name] = a.value;
  }
  return { native: nativeTagOf(node), cls, attrs };
}

function objLit(obj) {
  const keys = Object.keys(obj);
  if (!keys.length) return '{}';
  return `{${keys.map((k) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : q(k)}: ${q(obj[k])}`).join(', ')}}`;
}

function escHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ---------------------------------------------------------- html 骨架 */
function genHtml(prog) {
  const out = [];
  const walk = (nodes, depth) => {
    for (const n of nodes) walkNode(n, depth);
  };
  const walkNode = (n, depth) => {
    const pad = '  '.repeat(depth);
    if (n.kind === 'when') {
      out.push(`${pad}<!--kvm:when-->`);
      walk(n.then.children, depth + 1);
      if (n.else) { out.push(`${pad}<!--kvm:else-->`); walk(n.else.children, depth + 1); }
      out.push(`${pad}<!--kvm:/when-->`);
      return;
    }
    if (n.kind === 'for') {
      out.push(`${pad}<!--kvm:for-->`);
      walk(n.then.children, depth + 1);
      out.push(`${pad}<!--kvm:/for-->`);
      return;
    }
    if (n.kind !== 'el') return;
    const info = staticInfo(n);
    const flags = [];
    let hasDynText = false;
    for (const a of n.attrs) {
      if (a.kind === 'dyn') flags.push(`data-kvm-dyn="${escHtml(a.name)}"`);
      else if (a.kind === 'show') flags.push('data-kvm-show="1"');
      else if (a.kind === 'bind') flags.push(`data-kvm-bind="${escHtml(a.state)}"`);
      else if (a.kind === 'on') flags.push(`data-kvm-on="${escHtml(a.ev)}"`);
    }
    const attrPairs = Object.entries(info.attrs).map(([k, v]) => `${k}="${escHtml(v)}"`);
    attrPairs.push(`class="${escHtml(info.cls)}"`);
    attrPairs.push(...flags);
    const attrStr = attrPairs.length ? ' ' + attrPairs.join(' ') : '';
    const isVoid = !!TAGS[n.tag].void;
    const textStatic = n.text.length && n.text.every((t) => t.lit !== undefined);
    const textDyn = n.text.length && !textStatic;
    if (textDyn) hasDynText = true;
    const textStr = n.text.length
      ? escHtml(n.text.map((t) => (t.lit !== undefined ? t.lit : '')).join(''))
      : '';
    const open = `<${info.native}${attrStr}${textDyn ? ' data-kvm-text="1"' : ''}>`;
    if (isVoid) { out.push(`${pad}${open}`); return; }
    if (textStatic || !n.children.length) {
      out.push(`${pad}${open}${textStr}</${info.native}>`);
      return;
    }
    out.push(`${pad}${open}`);
    walk(n.children, depth + 1);
    out.push(`${pad}</${info.native}>`);
    void hasDynText;
  };
  out.push(`<div class="kvm-stage" data-kvm-app="${escHtml(prog.page.name)}">`);
  walk(prog.body.children, 1);
  out.push('</div>');
  return out.join('\n');
}

/* ------------------------------------------------------------ js 产物 */
function withLocals(g, names) {
  const locals = new Set(g.locals);
  for (const n of names) locals.add(n);
  return { ...g, locals };
}
function tmp(g) { g.ctr.n += 1; return `t${g.ctr.n}`; }

function genCompose(parts, g) {
  if (!parts.length) return '""';
  return parts
    .map((p) => (p.lit !== undefined ? q(p.lit) : `S(${genExpr(p.expr, g)})`))
    .join(' + ');
}

function genExpr(e, g) {
  switch (e.k) {
    case 'num': return String(e.v);
    case 'str': return q(e.v);
    case 'bool': return e.v ? 'true' : 'false';
    case 'null': return 'null';
    case 'ident': {
      if (g.locals.has(e.name)) return `$${e.name}`;
      if (g.prog.stateSet.has(e.name)) return `G.${e.name}.get()`;
      if (g.prog.fnSet.has(e.name)) fail(`函数 ${e.name} 不能当值使用`, e.line, 1, g.prog.sourceName);
      if (isBuiltin(e.name)) fail(`内建函数 ${e.name} 不能当值使用`, e.line, 1, g.prog.sourceName);
      fail(`未定义的名字 ${e.name}`, e.line, 1, g.prog.sourceName);
      break;
    }
    case 'call': {
      const args = e.args.map((a) => genExpr(a, g)).join(', ');
      if (g.prog.fnSet.has(e.name)) {
        if (g.locals.has(e.name)) fail(`${e.name} 是变量，不能当函数调用`, e.line, 1, g.prog.sourceName);
        return `F.${e.name}(${args})`;
      }
      if (isBuiltin(e.name)) return `${e.name}(${args})`;
      fail(`未定义的函数 ${e.name}()`, e.line, 1, g.prog.sourceName);
      break;
    }
    case 'bin': {
      const opMap = {
        '+': '+', '-': '-', '*': '*', '/': '/', '%': '%',
        '<': '<', '<=': '<=', '>': '>', '>=': '>=',
        and: '&&', or: '||',
      };
      const l = genExpr(e.l, g);
      const r = genExpr(e.r, g);
      if (e.op === 'is') return `Object.is(${l}, ${r})`;
      if (e.op === 'isnt') return `!Object.is(${l}, ${r})`;
      return `(${l} ${opMap[e.op]} ${r})`;
    }
    case 'un': {
      const x = genExpr(e.x, g);
      if (e.op === 'not') return `(!${x})`;
      if (e.op === '-') return `(-${x})`;
      fail(`未知一元运算 ${e.op}`, e.line, 1, g.prog.sourceName);
      break;
    }
    case 'mem': return `(${genExpr(e.obj, g)}).${e.key}`;
    case 'idx': return `(${genExpr(e.obj, g)})[${genExpr(e.idx, g)}]`;
    case 'arr': return `[${e.items.map((x) => genExpr(x, g)).join(', ')}]`;
    case 'obj': return `({${e.pairs.map(([k, v]) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : q(k)}: ${genExpr(v, g)}`).join(', ')}})`;
    default:
      fail(`未知表达式节点 ${e.k}`, e.line || 0, 1, g.prog.sourceName);
  }
  fail('不可达', e.line || 0, 1, g.prog.sourceName);
}

function genCallStmt(call, g) {
  const args = call.args.map((a) => genExpr(a, g)).join(', ');
  if (g.prog.fnSet.has(call.name)) {
    if (g.locals.has(call.name)) fail(`${call.name} 是变量，不能当函数调用`, call.line, 1, g.prog.sourceName);
    return `F.${call.name}(${args});`;
  }
  if (isBuiltin(call.name)) return `${call.name}(${args});`;
  fail(`未定义的函数 ${call.name}()`, call.line, 1, g.prog.sourceName);
}

function genStmts(stmts, g) {
  const out = [];
  for (const s of stmts) {
    switch (s.k) {
      case 'state': fail('函数体里不能声明 state', s.line, 1, g.prog.sourceName); break;
      case 'fn': fail('fn 不能嵌套声明', s.line, 1, g.prog.sourceName); break;
      case 'let': {
        if (g.locals.has(s.name)) fail(`变量 ${s.name} 重复声明`, s.line, 1, g.prog.sourceName);
        out.push(`let $${s.name} = ${genExpr(s.init, g)};`);
        g.locals.add(s.name);
        break;
      }
      case 'if': {
        out.push(`if (${genExpr(s.test, g)}) {`);
        out.push(...genStmts(s.then, withLocals(g, [])));
        if (s.alt) { out.push('} else {'); out.push(...genStmts(s.alt, withLocals(g, []))); }
        out.push('}');
        break;
      }
      case 'for': {
        const t = tmp(g);
        const iter = genExpr(s.iter, g);
        out.push(`{ const ${t} = ${iter};`);
        out.push(`if (${t} == null) throw new Error('for 的表达式结果是 null');`);
        out.push(`if (!Array.isArray(${t}) && typeof ${t} !== 'string') throw new Error('for 需要数组或字符串');`);
        out.push(`if (${t}.length > 10000) throw new Error('for 超过 10000 项');`);
        out.push(`for (let ${t}i = 0; ${t}i < ${t}.length; ${t}i++) {`);
        out.push(`const $${s.varName} = ${t}[${t}i];${s.idxName ? ` const $${s.idxName} = ${t}i;` : ''}`);
        const inner = withLocals(g, [s.varName, ...(s.idxName ? [s.idxName] : [])]);
        out.push(...genStmts(s.body, inner));
        out.push('} }');
        break;
      }
      case 'return':
        out.push(s.value ? `return ${genExpr(s.value, g)};` : 'return;');
        break;
      case 'assign': {
        const rootName = lvalueRoot(s.target);
        const path = lvaluePath(s.target);
        const isLocal = g.locals.has(rootName);
        if (!isLocal && !g.prog.stateSet.has(rootName)) {
          fail(`只能给状态或局部变量赋值：${rootName}`, s.line, 1, g.prog.sourceName);
        }
        const rhs = genExpr(s.value, g);
        if (!path.length) {
          if (isLocal) {
            out.push(s.op === '=' ? `$${rootName} = ${rhs};` : `$${rootName} ${s.op} ${rhs};`);
          } else if (s.op === '=') {
            out.push(`G.${rootName}.set(${rhs});`);
          } else {
            out.push(`G.${rootName}.set(G.${rootName}.get() ${s.op[0]} ${rhs});`);
          }
        } else {
          const keys = `[${path.map((k) => (typeof k === 'object' ? genExpr(k, g) : q(k))).join(', ')}]`;
          const rootExpr = isLocal ? `$${rootName}` : `G.${rootName}.get()`;
          let valExpr;
          if (s.op === '=') valExpr = rhs;
          else valExpr = `getPath(${rootExpr}, ${keys}) ${s.op[0]} ${rhs}`;
          const setter = isLocal ? `$${rootName} = setPath($${rootName}, ${keys}, ${valExpr});`
            : `G.${rootName}.set(setPath(G.${rootName}.get(), ${keys}, ${valExpr}));`;
          out.push(setter);
        }
        break;
      }
      case 'expr':
        out.push(`${genExpr(s.expr, g)};`);
        break;
      default:
        fail(`未知语句 ${s.k}`, s.line || 0, 1, g.prog.sourceName);
    }
  }
  return out;
}

function genNode(node, g, P, B, Ws, out) {
  if (node.kind === 'when') return genWhen(node, g, P, B, Ws, out);
  if (node.kind === 'for') return genForSection(node, g, P, B, Ws, out);
  if (node.kind !== 'el') fail(`未知结构节点 ${node.kind}`, node.line || 0, 1, g.prog.sourceName);

  const info = staticInfo(node);
  const t = tmp(g);
  const allLit = node.text.length && node.text.every((x) => x.lit !== undefined);
  const kidsArg = allLit ? `, [${q(node.text.map((x) => x.lit).join(''))}]` : '';
  out.push(`const ${t} = E(${q(info.native)}, ${q(info.cls)}, ${objLit(info.attrs)}${kidsArg});`);
  out.push(`AP(${P}, ${B}, ${t});`);

  const staticCls = info.cls;
  for (const a of node.attrs) {
    if (a.kind === 'dyn') {
      if (a.name === 'cls') {
        out.push(`Ws.push(mk(function(){ const v = ${genCompose(a.parts, g)}; const b = ${q(staticCls)}; ${t}.className = v ? b + ' ' + v : b; }));`);
      } else {
        const an = a.name === 'hint' ? 'placeholder' : a.name;
        out.push(`Ws.push(mk(function(){ ${t}.setAttribute(${q(an)}, ${genCompose(a.parts, g)}); }));`);
      }
    } else if (a.kind === 'show') {
      out.push(`Ws.push(mk(function(){ ${t}.style.display = (${genExpr(a.test, g)}) ? '' : 'none'; }));`);
    } else if (a.kind === 'bind') {
      if (!g.prog.stateSet.has(a.state)) fail(`bind 的状态 ${a.state} 不存在`, a.line, 1, g.prog.sourceName);
      out.push(`Ws.push(__bind(${t}, G.${a.state}, ${node.tag === 'check'}));`);
    } else if (a.kind === 'on') {
      out.push(`ON(${t}, ${q(a.ev)}, function(){ ${genCallStmt(a.call, g)} });`);
    }
  }

  if (node.text.length && !allLit) {
    out.push(`Ws.push(mk(function(){ ${t}.textContent = ${genCompose(node.text, g)}; }));`);
  }

  if (node.children.length) {
    genNodes(node.children, g, t, 'null', Ws, out);
  }
}

function genNodes(nodes, g, P, B, Ws, out) {
  for (const n of nodes) genNode(n, g, P, B, Ws, out);
}

function genWhen(node, g, P, B, Ws, out) {
  const test = `function(){ return ${genExpr(node.test, g)}; }`;
  const thenOut = [];
  genNodes(node.then.children, g, 'P2', 'B2', 'Ws2', thenOut);
  let elsePart = '';
  if (node.else) {
    const elseOut = [];
    genNodes(node.else.children, g, 'P2', 'B2', 'Ws2', elseOut);
    elsePart = `, function(P2,B2,Ws2){\n${elseOut.join('\n')}\n}`;
  }
  out.push(`${Ws}.push(__when(${P}, ${B}, ${test}, function(P2,B2,Ws2){\n${thenOut.join('\n')}\n}${elsePart}));`);
}

function genForSection(node, g, P, B, Ws, out) {
  const iter = `function(){ return ${genExpr(node.iter, g)}; }`;
  const inner = withLocals(g, [node.varName, ...(node.idxName ? [node.idxName] : [])]);
  const bodyOut = [];
  genNodes(node.then.children, inner, 'P2', 'B2', 'Ws2', bodyOut);
  const decl = `const $${node.varName} = __v;${node.idxName ? ` const $${node.idxName} = __i;` : ''}`;
  out.push(`${Ws}.push(__for(${P}, ${B}, ${iter}, function(P2,B2,Ws2,__v,__i){\n${decl}\n${bodyOut.join('\n')}\n}));`);
}

/* 导出用的原生运行时前奏（固定字符串，随 js 产物一起发布）。 */
const PRELUDE = `
var __act = null, __q = new Set(), __sc = false;
function sig(v) {
  var s = { v: v, subs: new Set() };
  s.get = function () { if (__act) { __act.dep.add(s); s.subs.add(__act); } return s.v; };
  s.set = function (n) { if (Object.is(n, s.v)) return; s.v = n; for (var w of s.subs) __q.add(w); if (!__sc) { __sc = true; queueMicrotask(__flush); } };
  return s;
}
function __flush() {
  __sc = false; var guard = 0;
  while (__q.size) {
    if (++guard > 10000) throw new Error('KVM: 更新风暴');
    var batch = [...__q]; __q.clear();
    for (var w of batch) if (w.on) w.run();
  }
}
function mk(fn) {
  var w = { fn: fn, dep: new Set(), on: true, dispose: null };
  w.run = function () {
    for (var d of w.dep) d.subs.delete(w);
    w.dep.clear();
    var p = __act; __act = w;
    try { w.fn(); } finally { __act = p; }
  };
  w.run();
  return w;
}
function KILL(ws) {
  for (var w of ws) { w.on = false; for (var d of w.dep) d.subs.delete(w); if (w.dispose) w.dispose(); }
}
function C(t) { return document.createComment(t); }
function E(tag, cls, attrs, kids) {
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
  if (kids) for (var i = 0; i < kids.length; i++) {
    var kid = kids[i];
    e.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
  }
  return e;
}
function AP(p, b, n) { if (b) p.insertBefore(n, b); else p.appendChild(n); }
function CLR(a, z) { var n = a.nextSibling; while (n && n !== z) { var nx = n.nextSibling; n.parentNode.removeChild(n); n = nx; } }
function S(v) { if (v === null || v === undefined) return ''; if (typeof v === 'string') return v; if (typeof v === 'object') { try { return JSON.stringify(v); } catch (e) { return String(v); } } return '' + v; }
function A(x) { if (Array.isArray(x) || typeof x === 'string') return x; throw new Error('for 需要数组或字符串'); }
function ON(el, ev, fn) {
  if (ev === 'enter') el.addEventListener('keydown', function (e) { if (e.key === 'Enter') fn(e); });
  else el.addEventListener(ev === 'tap' ? 'click' : ev === 'type' ? 'input' : ev, fn);
}
function __when(p, b, test, buildThen, buildElse) {
  var a = C('kvm:when'), z = C('kvm:/when');
  AP(p, b, a); AP(p, b, z);
  var ws = [], last = undefined;
  var w = mk(function () {
    var t = !!test();
    if (t === last) return;
    last = t;
    KILL(ws); ws = []; CLR(a, z);
    if (t) buildThen(p, z, ws);
    else if (buildElse) buildElse(p, z, ws);
  });
  w.dispose = function () { KILL(ws); };
  return w;
}
function __for(p, b, iter, build) {
  var a = C('kvm:for'), z = C('kvm:/for');
  AP(p, b, a); AP(p, b, z);
  var ws = [], last = undefined;
  var w = mk(function () {
    var raw = iter();
    if (raw === last) return;
    last = raw;
    KILL(ws); ws = []; CLR(a, z);
    if (raw === null || raw === undefined) return;
    var arr = A(raw);
    if (arr.length > 10000) throw new Error('for 超过 10000 项');
    for (var i = 0; i < arr.length; i++) build(p, z, ws, arr[i], i);
  });
  w.dispose = function () { KILL(ws); };
  return w;
}
function __bind(el, cell, check) {
  var w = mk(function () {
    var v = cell.get();
    if (check) el.checked = !!v;
    else { var s = S(v); if (el.value !== s) el.value = s; }
  });
  el.addEventListener(check ? 'change' : 'input', function () { cell.set(check ? !!el.checked : el.value); });
  return w;
}
function setPath(root, ks, v) {
  if (!ks.length) return v;
  var k = ks[0];
  var c = Array.isArray(root) ? root.slice() : Object.assign({}, root == null ? {} : root);
  c[k] = setPath(root == null ? undefined : root[k], ks.slice(1), v);
  return c;
}
function getPath(root, ks) {
  for (var i = 0; i < ks.length; i++) {
    if (root == null) throw new Error('KVM: 路径读取失败 ' + ks[i]);
    root = root[ks[i]];
  }
  return root;
}
function log() { console.log.apply(console, arguments); }
function len(x) { return x == null ? 0 : x.length; }
function str(v) { return S(v); }
function num(v) { var n = Number(v); return isNaN(n) ? 0 : n; }
function upper(s) { return String(s == null ? '' : s).toUpperCase(); }
function lower(s) { return String(s == null ? '' : s).toLowerCase(); }
function trim(s) { return String(s == null ? '' : s).trim(); }
function join(a, sep) { var xs = a || []; var out = []; for (var i = 0; i < xs.length; i++) out.push(S(xs[i])); return out.join(sep === undefined ? ',' : S(sep)); }
function push(a, x) { if (Array.isArray(a)) return a.concat([x]); return [x]; }
function remove(a, i) { a = a || []; var r = a.slice(); r.splice(Number(i), 1); return r; }
function has(o, k) { return o != null && Object.prototype.hasOwnProperty.call(o, k); }
function keys(o) { if (o == null) return []; return Object.keys(o); }
function values(o) { if (o == null) return []; var ks = Object.keys(o); var r = []; for (var i = 0; i < ks.length; i++) r.push(o[ks[i]]); return r; }
function now() { return Date.now(); }
function min() { return Math.min.apply(null, arguments); }
function max() { return Math.max.apply(null, arguments); }
function abs(x) { return Math.abs(x); }
function floor(x) { return Math.floor(x); }
function ceil(x) { return Math.ceil(x); }
function round(x) { return Math.round(x); }
function range(a, b) { var r = []; for (var i = a; i < b; i++) r.push(i); return r; }
function title(s) { document.title = S(s); }
function toast(s) { console.log('[toast] ' + S(s)); }
function goto(p) { location.hash = '#/' + p; }
`.trim();

function genJs(prog) {
  const g = { prog, locals: new Set(), ctr: { n: 0 } };
  const lines = [];
  lines.push(`// KVM_LC 原生 JS 产物 —— 由 kvm.js 翻译（源：${prog.sourceName || prog.page.name}）`);
  lines.push('(function(root){');
  lines.push(PRELUDE);
  lines.push('const G = {};');

  /* 函数表 */
  const fnLines = [];
  for (const fn of prog.fns) {
    const lg = withLocals(g, fn.params);
    const body = genStmts(fn.body, lg);
    fnLines.push(`${/^[A-Za-z_$][\w$]*$/.test(fn.name) ? fn.name : q(fn.name)}: function(${fn.params.map((p) => `$${p}`).join(', ')}) {\n${body.join('\n')}\n}`);
  }
  lines.push(`const F = {${fnLines.join(',\n')}};`);

  /* 状态初始化（按声明顺序，可引用更早的状态） */
  for (const st of prog.states) {
    lines.push(`G.${st.name} = sig(${genExpr(st.init, g)});`);
  }

  /* 顶层其余语句（如 log 调试） */
  const rest = prog.mind.filter((s) => s.k !== 'state' && s.k !== 'fn');
  if (rest.length) lines.push(...genStmts(rest, g));

  /* 根构建器 */
  const rootOut = [];
  genNodes(prog.body.children, g, 'P', 'B', 'Ws', rootOut);
  lines.push('const __ws0 = [];');
  lines.push(`function __b0(P, B, Ws) {\n${rootOut.join('\n')}\n}`);
  lines.push('__b0(root, null, __ws0);');
  lines.push('})(document.getElementById(\'kvm-root\'));');
  return lines.join('\n');
}

/** 翻译成原生三元组。 */
export function translate(source, opts = {}) {
  const prog = typeof source === 'string' ? parse(source, opts.sourceName || '<kvm>') : source;
  return {
    html: genHtml(prog),
    css: prog.css,
    js: genJs(prog),
    title: prog.page.title || prog.page.name,
  };
}

/** 把三元组组装成单文件原生 HTML（kvmc 的产物形态）。 */
export function assemble(triple, opts = {}) {
  const title = escHtml(opts.title || triple.title || 'KVM_LC');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
${triple.css}
</style>
</head>
<body>
<div id="kvm-root"></div>
<script>
${triple.js}
</script>
</body>
</html>
`;
}

/* ==================================================================
 * 挂载与启动：网页必须先经过 kvm 虚拟机才能出现。
 * ================================================================== */
export const DEFAULT_PAGE = 'counter.kvm';

export function mount(source, root, opts = {}) {
  const prog = typeof source === 'string' ? parse(source, opts.sourceName || '<kvm>') : source;
  const doc = opts.document || globalThis.document;
  if (!doc) fail('mount 需要 document 环境', 0, 0, prog.sourceName);
  const runtime = createRuntime(prog, opts.hooks || {});
  const view = render(prog, root, runtime, doc);
  return {
    prog,
    runtime,
    view,
    call: (...a) => runtime.call(...a),
    get: (n) => runtime.get(n),
    set: (n, v) => runtime.set(n, v),
    state: () => runtime.inspect(),
    dispose() { view.dispose(); runtime.dispose(); },
  };
}

function sleep(ms) { return ms <= 0 ? Promise.resolve() : new Promise((r) => setTimeout(r, ms)); }

function clearEl(el) { while (el.firstChild) el.removeChild(el.firstChild); }

/** 从 hash 解析应用名：#/counter.kvm → counter.kvm（只允许纯文件名）。 */
export function routePage(hash, opts = {}) {
  if (opts.page) return opts.page;
  const h = typeof hash === 'string' ? hash : (typeof location !== 'undefined' ? location.hash : '');
  const m = h.match(/^#\/?(.*)$/);
  const raw = m ? m[1] : '';
  if (!raw) return DEFAULT_PAGE;
  if (!/^[A-Za-z0-9_-]+\.kvm$/.test(raw)) return `__invalid__:${raw}`;
  return raw;
}

function showFatal(root, doc, title, detail) {
  clearEl(root);
  const box = doc.createElement('div');
  box.style.cssText = 'max-width:560px;margin:12vh auto;padding:24px 28px;border:1px solid #7f1d1d;border-radius:12px;background:#1c1014;color:#fecaca;font-family:ui-monospace,Menlo,Consolas,monospace';
  const h = doc.createElement('div');
  h.textContent = '⚠ ' + title;
  h.style.cssText = 'font-size:18px;font-weight:700;margin-bottom:10px;color:#fca5a5';
  const d = doc.createElement('div');
  d.textContent = detail;
  d.style.cssText = 'white-space:pre-wrap;font-size:13px;line-height:1.7;color:#f5d0d0';
  const f = doc.createElement('div');
  f.textContent = `KVM_LC 只认 .kvm 应用 · 可用应用：${DEFAULT_PAGE}`;
  f.style.cssText = 'margin-top:14px;font-size:12px;color:#9f5a62';
  box.appendChild(h); box.appendChild(d); box.appendChild(f);
  root.appendChild(box);
}

/** 虚拟机启动：BIOS → 获取 .kvm → 编译 → 渲染。页面在此之后才出现。 */
export async function boot(root, opts = {}) {
  const doc = opts.document || (typeof document !== 'undefined' ? document : null);
  if (!doc) fail('boot 需要浏览器环境', 0, 0, '');
  const delay = opts.delay === undefined ? 60 : opts.delay;
  const fetchFn = opts.fetch || (typeof fetch === 'function' ? (...a) => fetch(...a) : null);

  /* hash 路由监听：每次打开/切换应用都重新走一遍虚拟机 */
  if (!root.__kvmHashBound) {
    root.__kvmHashBound = true;
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('hashchange', () => {
        if (root.__kvmBooting) return;
        boot(root, opts).catch((err) => showFatal(root, doc, '虚拟机启动失败', String(err && err.message || err)));
      });
    }
  }
  if (root.__kvmHandle) { root.__kvmHandle.dispose(); root.__kvmHandle = null; }
  root.__kvmBooting = true;

  try {
    clearEl(root);

    /* ---- BIOS：先让虚拟机自己出现 ---- */
    const bios = doc.createElement('div');
    bios.style.cssText = 'font-family:ui-monospace,Menlo,Consolas,monospace;padding:14vh 8vw;color:#a7f3d0';
    const logo = doc.createElement('div');
    logo.textContent = 'KVM_LC // 网页虚拟机';
    logo.style.cssText = 'font-size:22px;font-weight:800;letter-spacing:2px;color:#34d399';
    const ver = doc.createElement('div');
    ver.textContent = `kernel ${VERSION} · 每一个网页都必须先穿过这里`;
    ver.style.cssText = 'font-size:12px;color:#6ee7b7;margin-top:6px;opacity:.8';
    const list = doc.createElement('div');
    list.style.cssText = 'margin-top:22px;font-size:13px;line-height:2.1';
    bios.appendChild(logo); bios.appendChild(ver); bios.appendChild(list);
    root.appendChild(bios);

    const steps = ['核心 kvm.js 载入 …', '词法 / 语法分析器就绪', '渲染器 / 样式引擎就绪'];
    for (const s of steps) {
      const line = doc.createElement('div');
      line.textContent = '· ' + s;
      line.style.cssText = 'opacity:.35';
      list.appendChild(line);
      await sleep(delay);
      line.textContent = '✓ ' + s;
      line.style.opacity = '1';
    }

    /* ---- 路由 ---- */
    const page = routePage(typeof location !== 'undefined' ? location.hash : '', opts);
    if (page.startsWith('__invalid__:')) {
      showFatal(root, doc, '非法的应用地址', `KVM 路由只接受 #/名字.kvm 形式，收到：${page.slice(12)}`);
      return null;
    }

    const fetching = doc.createElement('div');
    fetching.textContent = `· 获取应用 ${page} …`;
    fetching.style.cssText = 'opacity:.35';
    list.appendChild(fetching);
    await sleep(delay);

    if (!page.endsWith('.kvm')) {
      showFatal(root, doc, '后缀不被接受', `KVM_LC 不认这个后缀：${page}（只认 .kvm）`);
      return null;
    }
    if (!fetchFn) {
      showFatal(root, doc, '无法获取应用', '当前环境没有 fetch');
      return null;
    }

    let res, source;
    try {
      res = await fetchFn(opts.base || `apps/${page}`);
    } catch (err) {
      showFatal(root, doc, '获取应用失败', String(err && err.message || err));
      return null;
    }
    if (!res.ok) {
      showFatal(root, doc, `${res.status} · 应用不存在`, `KVM 找不到 ${page}。仓库里只有 .kvm 应用（apps/*.kvm）。`);
      return null;
    }
    source = await res.text();
    fetching.textContent = `✓ 获取应用 ${page}`;
    fetching.style.opacity = '1';

    const compiling = doc.createElement('div');
    compiling.textContent = '· 编译 & 挂载 …';
    compiling.style.cssText = 'opacity:.35';
    list.appendChild(compiling);
    await sleep(delay);

    /* ---- 编译 + 渲染：页面到这里才诞生 ---- */
    let handle;
    try {
      handle = mount(source, root, { ...opts, sourceName: page, document: doc });
    } catch (err) {
      showFatal(root, doc, '编译失败', String(err && err.message || err));
      return null;
    }
    compiling.textContent = '✓ 编译 & 挂载';
    compiling.style.opacity = '1';
    /* BIOS 与页面共存一瞬，随后 BIOS 让位 */
    await sleep(delay);
    if (handle.view && handle.view.stage && handle.view.stage.parentNode === root) {
      /* 页面在 root 里与 bios 并列 —— 移除 bios */
      if (bios.parentNode) bios.parentNode.removeChild(bios);
    }
    root.__kvmHandle = handle;
    return handle;
  } finally {
    root.__kvmBooting = false;
  }
}

/* ------------------------------------------------------------------ 门面 */
export const KVM = {
  version: VERSION,
  parse,
  verify,
  translate,
  assemble,
  mount,
  boot,
  createRuntime,
  render,
  routePage,
  DEFAULT_PAGE,
  TAGS,
  SKIN_PROPS,
  EVENTS,
  KERNEL_CSS,
};

if (typeof window !== 'undefined') window.KVM = KVM;

export default KVM;

