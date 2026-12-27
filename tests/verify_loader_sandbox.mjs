#!/usr/bin/env node
/**
 * Antigravity Desktop Enhance Loader (v3.6.0-macos-merged) 真实沙箱与 DOM 自验脚本
 *
 * 完整实测验证以下 10 大核心验收条件：
 * 1. 自建 DOM 汉化退役核验（绝不覆写官方中/英文文案、不篡改输入框 placeholder、不注入设置页语言行、移除 Alt+L）；
 * 2. 原生宽度零覆盖守卫（停用宽屏 CSS 接管）与基础样式挂载（#agy-enhance-scoped-style）；
 * 3. 真实步骤轨迹 HUD（#agy-mission-hud-host Shadow DOM，基于实际 stepsInSlice 轨迹与 GetModelResponse）；
 * 4. <subagent_message> / Ahmad 等子 Agent 唤醒裸标签与内部包装文本清洗；
 * 5. 前端响应式唤醒看门狗（evaluateReactiveWakeupWatchdog / triggerNativeSystemWakeupRpc / getWakeupWatchdogState 三大触发条件、45s 冷却守卫与 10 项极限探针）；
 * 6. 1M 上下文环（#agy-ctx-ring-pill 实时 Fiber Token 计算与 hover/pin 展示）及官方指示器自动退让；
 * 7. 过滤无用 Google 内部工作区菜单项（CitC / Cog / ABFS）与 macOS (/var/folders/.../T/agy_, /tmp/agy_) + Windows (\AppData\Local\Temp\agy_) 临时诊断目录；
 * 8. 会话内工作项目与工作文件夹切换器（标题栏无遮挡内嵌、路径 URI 双向转换、项目迁移、文件夹增换删保非本地资源、选新文件夹直开与 router 无刷新导航、Esc/外点关闭）；
 * 9. 方案三任务顶栏右上角 1M 上下文护航条（#agy-ctx-guard）与防误发填词守卫；
 * 10. Mode C 挂起与无损卸载还原（dispose 零 DOM 残留与 macOS/Windows 标题栏平台守卫）。
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOADER_PATH = fs.existsSync(path.join(__dirname, 'agy-enhance-loader.js'))
  ? path.join(__dirname, 'agy-enhance-loader.js')
  : path.resolve(__dirname, '../src/agy-enhance-loader.js');

// ---------------------------------------------------------------------------
// Minimal Spec-Compliant DOM + TreeWalker + ShadowRoot + MutationObserver Harness
// ---------------------------------------------------------------------------
const Node = {
  ELEMENT_NODE: 1,
  TEXT_NODE: 3,
  DOCUMENT_NODE: 9
};

const NodeFilter = {
  SHOW_ELEMENT: 1,
  SHOW_TEXT: 4
};

class MockClassList {
  constructor(el) {
    this._el = el;
    this._set = new Set();
  }
  add(...tokens) {
    for (const t of tokens) if (t) this._set.add(t);
  }
  remove(...tokens) {
    for (const t of tokens) this._set.delete(t);
  }
  contains(t) {
    return this._set.has(t);
  }
  toggle(t, force) {
    if (force === undefined) {
      if (this._set.has(t)) {
        this._set.delete(t);
        return false;
      }
      this._set.add(t);
      return true;
    }
    if (force) {
      this._set.add(t);
      return true;
    }
    this._set.delete(t);
    return false;
  }
  toString() {
    return Array.from(this._set).join(' ');
  }
}

class MockStyle {
  constructor() {
    this._props = new Map();
  }
  setProperty(k, v, priority = '') {
    this._props.set(k, { value: String(v), priority: String(priority) });
    this[k] = String(v);
  }
  getPropertyValue(k) {
    return this._props.get(k)?.value || this[k] || '';
  }
  removeProperty(k) {
    this._props.delete(k);
    delete this[k];
  }
}

let activeMutationObservers = [];

class MockNode {
  constructor(nodeType) {
    this.nodeType = nodeType;
    this.parentNode = null;
    this.parentElement = null;
    this.childNodes = [];
    this._listeners = new Map();
  }
  get isConnected() {
    let cur = this;
    while (cur) {
      if (cur.nodeType === Node.DOCUMENT_NODE || cur._isShadowRoot) return true;
      cur = cur.parentNode || cur.host;
    }
    return false;
  }
  get firstElementChild() {
    return this.childNodes.find((c) => c.nodeType === Node.ELEMENT_NODE) || null;
  }
  get children() {
    return this.childNodes.filter((c) => c.nodeType === Node.ELEMENT_NODE);
  }
  get nextElementSibling() {
    if (!this.parentNode) return null;
    const siblings = this.parentNode.childNodes;
    const idx = siblings.indexOf(this);
    for (let i = idx + 1; i < siblings.length; i++) {
      if (siblings[i].nodeType === Node.ELEMENT_NODE) return siblings[i];
    }
    return null;
  }
  appendChild(child) {
    if (child.parentNode) child.remove();
    child.parentNode = this;
    child.parentElement = this.nodeType === Node.ELEMENT_NODE ? this : null;
    this.childNodes.push(child);
    if (this.isConnected) {
      for (const obs of activeMutationObservers) {
        obs._notify([{ type: 'childList', target: this, addedNodes: [child] }]);
      }
    }
    return child;
  }
  insertBefore(newNode, refNode) {
    if (!refNode) return this.appendChild(newNode);
    if (newNode.parentNode) newNode.remove();
    const idx = this.childNodes.indexOf(refNode);
    newNode.parentNode = this;
    newNode.parentElement = this.nodeType === Node.ELEMENT_NODE ? this : null;
    if (idx === -1) {
      this.childNodes.push(newNode);
    } else {
      this.childNodes.splice(idx, 0, newNode);
    }
    return newNode;
  }
  remove() {
    if (!this.parentNode) return;
    const idx = this.parentNode.childNodes.indexOf(this);
    if (idx !== -1) this.parentNode.childNodes.splice(idx, 1);
    this.parentNode = null;
    this.parentElement = null;
  }
  contains(other) {
    let cur = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }
  addEventListener(type, fn, opts) {
    const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push({ fn, capture });
  }
  removeEventListener(type, fn) {
    const arr = this._listeners.get(type);
    if (!arr) return;
    this._listeners.set(
      type,
      arr.filter((item) => item.fn !== fn)
    );
  }
  dispatchEvent(evt) {
    evt.target = evt.target || this;
    const arr = this._listeners.get(evt.type) || [];
    for (const item of [...arr]) {
      if (evt._immediateStopped) break;
      item.fn.call(this, evt);
    }
    return !evt.defaultPrevented;
  }
}

class MockTextNode extends MockNode {
  constructor(text = '') {
    super(Node.TEXT_NODE);
    this._val = String(text);
    this.mutationWriteCount = 0;
  }
  get nodeValue() {
    return this._val;
  }
  set nodeValue(v) {
    const next = String(v);
    if (this._val !== next) {
      this._val = next;
      this.mutationWriteCount += 1;
      for (const obs of activeMutationObservers) {
        obs._notify([{ type: 'characterData', target: this }]);
      }
    }
  }
  get textContent() {
    return this._val;
  }
  set textContent(v) {
    this.nodeValue = v;
  }
}

function matchesSingleSelector(el, sel) {
  if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
  sel = sel.trim();
  if (!sel) return false;

  // Handle simple descendant combinator "A B" or adjacent sibling "A + B"
  if (sel.includes(' + ')) {
    const [prevSel, currSel] = sel.split(' + ').map((s) => s.trim());
    if (!matchesSingleSelector(el, currSel)) return false;
    if (!el.parentNode) return false;
    const elems = el.parentNode.children;
    const idx = elems.indexOf(el);
    return idx > 0 && matchesSingleSelector(elems[idx - 1], prevSel);
  }
  if (sel.includes(' ') && !sel.includes('[')) {
    const parts = sel.split(/\s+/);
    const last = parts.pop();
    if (!matchesSingleSelector(el, last)) return false;
    let cur = el.parentElement;
    while (cur) {
      if (matchesSingleSelector(cur, parts.join(' '))) return true;
      cur = cur.parentElement;
    }
    return false;
  }
  // Handle descendant with attribute e.g. '[data-testid="conversation-view"] .prose' or '[id^="base-ui-"] button'
  const descMatch = sel.match(/^(\[[^\]]+\])\s+([a-zA-Z0-9_.*#-]+)$/);
  if (descMatch) {
    if (!matchesSingleSelector(el, descMatch[2])) return false;
    let cur = el.parentElement;
    while (cur) {
      if (matchesSingleSelector(cur, descMatch[1])) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  if (sel === '*') return true;
  if (sel === 'svg:last-child') {
    if (el.tagName.toLowerCase() !== 'svg') return false;
    const p = el.parentElement;
    return Boolean(p && p.children[p.children.length - 1] === el);
  }

  let rem = sel;
  const tagMatch = rem.match(/^[a-zA-Z0-9-]+/);
  if (tagMatch) {
    if (el.tagName.toLowerCase() !== tagMatch[0].toLowerCase()) return false;
    rem = rem.slice(tagMatch[0].length);
  }

  const idMatch = rem.match(/#([a-zA-Z0-9_-]+)/);
  if (idMatch) {
    if (el.id !== idMatch[1]) return false;
    rem = rem.replace(idMatch[0], '');
  }

  const classMatches = [...rem.matchAll(/\.([a-zA-Z0-9_-]+)/g)];
  for (const cm of classMatches) {
    if (!el.classList.contains(cm[1])) return false;
    rem = rem.replace(cm[0], '');
  }

  const attrMatches = [...rem.matchAll(/\[([a-zA-Z0-9_-]+)(?:([\^$*]?=)"?([^"\]]*)"?)?\]/g)];
  for (const am of attrMatches) {
    const attrName = am[1];
    const op = am[2];
    const val = am[3] ?? '';
    const actual = el.getAttribute(attrName);
    if (!op) {
      if (actual === null) return false;
    } else if (op === '=') {
      if (actual !== val) return false;
    } else if (op === '^=') {
      if (actual === null || !actual.startsWith(val)) return false;
    } else if (op === '*=') {
      if (actual === null || !actual.includes(val)) return false;
    }
    rem = rem.replace(am[0], '');
  }

  return rem.trim() === '';
}

function matchesSelectorList(el, selectorGroup) {
  const parts = selectorGroup.split(',');
  return parts.some((p) => matchesSingleSelector(el, p));
}

class MockElement extends MockNode {
  constructor(tagName) {
    super(Node.ELEMENT_NODE);
    this.tagName = String(tagName || 'DIV').toUpperCase();
    this.id = '';
    this.classList = new MockClassList(this);
    this.style = new MockStyle();
    this._attrs = new Map();
    this.offsetWidth = 800;
    this.offsetHeight = 40;
    this._rect = { left: 100, top: 100, right: 900, bottom: 140, width: 800, height: 40 };
    this.shadowRoot = null;
  }
  get className() {
    return this.classList.toString();
  }
  set className(v) {
    this.classList._set.clear();
    for (const t of String(v || '').split(/\s+/)) {
      if (t) this.classList.add(t);
    }
  }
  getAttribute(k) {
    if (k === 'id') return this.id || null;
    if (k === 'class') return this.className || null;
    return this._attrs.has(k) ? this._attrs.get(k) : null;
  }
  setAttribute(k, v) {
    const str = String(v);
    if (k === 'id') this.id = str;
    else if (k === 'class') this.className = str;
    this._attrs.set(k, str);
  }
  removeAttribute(k) {
    if (k === 'id') this.id = '';
    this._attrs.delete(k);
  }
  get textContent() {
    let out = '';
    for (const c of this.childNodes) {
      out += c.textContent || '';
    }
    return out;
  }
  set textContent(v) {
    this.childNodes = [];
    if (v !== '' && v !== null && v !== undefined) {
      this.appendChild(new MockTextNode(String(v)));
    }
  }
  get innerText() {
    if (this.style.getPropertyValue('display') === 'none') return '';
    let out = '';
    for (const c of this.childNodes) {
      if (c.nodeType === Node.TEXT_NODE) out += c.nodeValue;
      else if (c.nodeType === Node.ELEMENT_NODE) out += c.innerText;
    }
    return out;
  }
  get innerHTML() {
    return this._rawHtml || this.textContent;
  }
  set innerHTML(html) {
    this._rawHtml = String(html);
    this.childNodes = [];
    // Parse element tags, closing tags, attributes (id/class/title/type/value/data-*/disabled/checked) and text nodes
    const voidTags = new Set(['input', 'br', 'hr', 'img', 'meta', 'link', 'path', 'circle']);
    const tokenRe = /<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)((?:\s+[^<>]*)?)\s*(\/?)>|([^<]+)/g;
    let m;
    const stack = [this];
    let insideStyle = false;
    while ((m = tokenRe.exec(this._rawHtml)) !== null) {
      if (m[1]) {
        const closeTag = m[1].toLowerCase();
        if (closeTag === 'style') insideStyle = false;
        for (let i = stack.length - 1; i >= 1; i--) {
          if (stack[i].tagName.toLowerCase() === closeTag) {
            stack.length = i;
            break;
          }
        }
        continue;
      }
      if (m[5] !== undefined) {
        if (!insideStyle && m[5].trim()) {
          stack[stack.length - 1].appendChild(new MockTextNode(m[5]));
        }
        continue;
      }
      const tag = m[2];
      const tagLower = tag.toLowerCase();
      const attrStr = m[3] || '';
      const selfClosing = Boolean(m[4]) || voidTags.has(tagLower);
      if (tagLower === 'style') {
        insideStyle = true;
        continue;
      }
      if (insideStyle) continue;
      const el = new MockElement(tag);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:="([^"]*)")?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        const k = am[1];
        const v = am[2] !== undefined ? am[2] : '';
        if (k === 'id') el.setAttribute('id', v);
        else if (k === 'class') el.className = v;
        else if (k === 'value') {
          el.value = v;
          el.setAttribute('value', v);
        } else if (k === 'checked') {
          el.checked = true;
          el.setAttribute('checked', '');
        } else if (k === 'disabled') {
          el.disabled = true;
          el.setAttribute('disabled', '');
        } else {
          el.setAttribute(k, v);
        }
      }
      stack[stack.length - 1].appendChild(el);
      if (!selfClosing) {
        stack.push(el);
      }
    }
  }
  attachShadow() {
    const sr = new MockElement('SHADOW-ROOT');
    sr._isShadowRoot = true;
    sr.host = this;
    sr.getElementById = (id) => sr.querySelector(`#${id}`);
    this.shadowRoot = sr;
    return sr;
  }
  getBoundingClientRect() {
    return this._rect;
  }
  matches(sel) {
    return matchesSelectorList(this, sel);
  }
  closest(sel) {
    let cur = this;
    while (cur && cur.nodeType === Node.ELEMENT_NODE) {
      if (matchesSelectorList(cur, sel)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }
  querySelectorAll(sel) {
    const res = [];
    const walk = (n) => {
      for (const c of n.childNodes) {
        if (c.nodeType === Node.ELEMENT_NODE) {
          if (matchesSelectorList(c, sel)) res.push(c);
          walk(c);
        }
      }
    };
    walk(this);
    return res;
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
}

class MockMutationObserver {
  constructor(cb) {
    this._cb = cb;
  }
  observe() {
    if (!activeMutationObservers.includes(this)) {
      activeMutationObservers.push(this);
    }
  }
  disconnect() {
    activeMutationObservers = activeMutationObservers.filter((x) => x !== this);
  }
  _notify(records) {
    this._cb(records);
  }
}

function createTreeWalker(root, whatToShow) {
  const nodes = [];
  const collect = (n) => {
    for (const c of n.childNodes || []) {
      if (whatToShow === NodeFilter.SHOW_TEXT && c.nodeType === Node.TEXT_NODE) {
        nodes.push(c);
      } else if (whatToShow === NodeFilter.SHOW_ELEMENT && c.nodeType === Node.ELEMENT_NODE) {
        nodes.push(c);
      }
      if (c.childNodes && c.childNodes.length > 0) collect(c);
    }
  };
  if (root.nodeType === Node.TEXT_NODE && whatToShow === NodeFilter.SHOW_TEXT) {
    nodes.push(root);
  } else {
    collect(root);
  }
  let idx = -1;
  return {
    get currentNode() {
      return idx >= 0 && idx < nodes.length ? nodes[idx] : root;
    },
    nextNode() {
      idx += 1;
      return idx < nodes.length ? nodes[idx] : null;
    }
  };
}

// ---------------------------------------------------------------------------
// Construct Mock Window / Document / Bridge / React Fiber Tree
// ---------------------------------------------------------------------------
async function runVerification() {
  console.log('=== [Antigravity Desktop Enhance Loader · Node.js 真实沙箱自验] ===');

  const doc = new MockNode(Node.DOCUMENT_NODE);
  const htmlEl = new MockElement('HTML');
  const headEl = new MockElement('HEAD');
  const bodyEl = new MockElement('BODY');
  doc.appendChild(htmlEl);
  htmlEl.appendChild(headEl);
  htmlEl.appendChild(bodyEl);

  doc.documentElement = htmlEl;
  doc.head = headEl;
  doc.body = bodyEl;
  doc.hidden = false;
  doc.cookie = 'csrfToken=test-csrf-token-12345';
  doc.createElement = (tag) => new MockElement(tag);
  doc.createTextNode = (txt) => new MockTextNode(txt);
  doc.createTreeWalker = createTreeWalker;
  doc.querySelectorAll = (sel) => htmlEl.querySelectorAll(sel);
  doc.querySelector = (sel) => htmlEl.querySelector(sel);
  doc.getElementById = (id) => htmlEl.querySelector(`#${id}`);

  const TEST_CID = '3fa9c42a-a5c7-42ab-ad7b-0bea0050088d';

  // Root element with React Fiber exposing Redux store & TanStack router for switcher tests
  const rootEl = new MockElement('DIV');
  rootEl.id = 'root';
  bodyEl.appendChild(rootEl);

  const reduxDispatched = [];
  const routerNavCalls = [];
  const mockReduxStore = {
    getState: () => ({
      trajectorySummaries: {
        summaries: {
          [TEST_CID]: {
            trajectoryMetadata: { projectId: 'proj-alpha' }
          }
        }
      },
      newConvoResourceSelector: {
        isMagicWorkspaceSelected: false,
        lastSelectedProjectId: 'proj-alpha'
      }
    }),
    dispatch: (action) => reduxDispatched.push(action)
  };
  const mockRouter = {
    buildLocation: ({ to }) => ({ pathname: to }),
    navigate: (opts) => routerNavCalls.push(opts)
  };
  rootEl.__reactContainer$test = {
    memoizedProps: { value: { store: mockReduxStore } },
    child: {
      memoizedProps: { value: mockRouter },
      child: null,
      sibling: null
    },
    sibling: null
  };

  // Top-left Titlebar Breadcrumb (<div class="agy-layout-vars"> -> <div class="flex items-center min-w-0"> -> <nav><ol>...)
  const titlebarLeft = new MockElement('DIV');
  titlebarLeft.className = 'agy-layout-vars flex items-center gap-1 min-w-0 pl-2';
  const gqeWrap = new MockElement('DIV');
  gqeWrap.className = 'flex items-center min-w-0';
  const breadcrumbNav = new MockElement('NAV');
  breadcrumbNav.className = 'flex items-center overflow-hidden min-w-0';
  const breadcrumbOl = new MockElement('OL');
  const breadcrumbLi = new MockElement('LI');
  breadcrumbLi.textContent = '工作区示例 / 维护会话';
  breadcrumbOl.appendChild(breadcrumbLi);
  breadcrumbNav.appendChild(breadcrumbOl);
  gqeWrap.appendChild(breadcrumbNav);
  titlebarLeft.appendChild(gqeWrap);
  rootEl.appendChild(titlebarLeft);

  // Conversation View + Autoscroll Viewport with React Fiber State
  const convView = new MockElement('DIV');
  convView.setAttribute('data-testid', 'conversation-view');
  convView.setAttribute('data-cascade-id', TEST_CID);
  rootEl.appendChild(convView);

  const autoscrollVp = new MockElement('DIV');
  autoscrollVp.setAttribute('data-testid', 'autoscroll-viewport');
  convView.appendChild(autoscrollVp);

  const liveAgentState = {
    executorLoopStatus: 1, // IDLE
    fullyIdle: false,
    backgroundTasks: [{ id: 'bg-1' }],
    activeSubagents: [],
    pendingMessages: [],
    trajectorySlice: {
      totalStepsLength: 4,
      stepsInSlice: [
        {
          status: 3,
          step: {
            case: 'userInput',
            value: { items: [{ text: '请完成 macOS 桌面增强套件适配与自验' }] }
          }
        },
        {
          status: 3,
          step: {
            case: 'generic',
            value: { args: { Path: '/Users/ien/agy治理/02_desktop_enhance/agy-enhance-loader.js' } }
          },
          metadata: {
            toolCall: { name: 'edit_file' },
            modelUsage: {
              inputTokens: 120000,
              cacheReadTokens: 100000,
              outputTokens: 5000,
              responseId: 'req-sandbox-001'
            }
          }
        },
        {
          status: 1, // RUNNING background/tool step
          step: {
            case: 'generic',
            value: { args: { CommandLine: 'node verify_loader_sandbox.mjs', toolSummary: 'Run sandbox tests' } }
          },
          metadata: {
            toolCall: { name: 'run_command' },
            sourceTrajectoryStepInfo: { stepIndex: 2 }
          }
        },
        {
          status: 3,
          step: {
            case: 'plannerResponse',
            value: {
              thinking: '【本步意图】核对 build_asar.py 的 SHA256 与完整性校验逻辑',
              response: '已完成三方合并与语法校验。'
            }
          }
        }
      ],
      generatorMetadatasInSlice: [
        {
          chatModel: {
            chatStartMetadata: {
              contextWindowMetadata: { maxContextTokens: 1000000 }
            }
          }
        }
      ]
    }
  };

  autoscrollVp.__reactFiber$test = {
    memoizedProps: {
      value: {
        cascadeContext: {
          state: {
            agentStateProvider: {
              getState: () => liveAgentState
            }
          }
        }
      }
    },
    return: null
  };

  // Official UI Elements (must remain untouched after self-built DOM localization retirement)
  const uiButton = new MockElement('BUTTON');
  const uiBtnText = new MockTextNode('新建会话');
  uiButton.appendChild(uiBtnText);
  bodyEl.appendChild(uiButton);

  const enLabelSpan = new MockElement('SPAN');
  const enLabelText = new MockTextNode('New Conversation');
  enLabelSpan.appendChild(enLabelText);
  bodyEl.appendChild(enLabelSpan);

  const quotaSpan = new MockElement('SPAN');
  const quotaText = new MockTextNode(
    'You have hit your weekly limit, it refreshes in 4 hours.'
  );
  quotaSpan.appendChild(quotaText);
  bodyEl.appendChild(quotaSpan);

  const searchInput = new MockElement('INPUT');
  searchInput.setAttribute('placeholder', '搜索会话…');
  bodyEl.appendChild(searchInput);

  // Mock Settings Modal Appearance card (must NOT get legacy #agy-settings-lang-row injected)
  const settingsModal = new MockElement('DIV');
  settingsModal.className = 'settings-modal-container';
  const themeCard = new MockElement('DIV');
  themeCard.className = 'divide-y divide-border';
  const sysBtn = new MockElement('BUTTON');
  sysBtn.setAttribute('aria-label', 'System');
  themeCard.appendChild(sysBtn);
  settingsModal.appendChild(themeCard);
  bodyEl.appendChild(settingsModal);

  // Leaked <subagent_message> / Ahmad raw dump inside prose
  const proseDiv = new MockElement('DIV');
  proseDiv.className = 'prose';
  const proseP1 = new MockElement('P');
  proseP1.textContent =
    '正常正文结论在此。 Ahmad Subagent 94d0dc79-9a12-47be-805d-a679d6856d6e has finished running and returned the following message: <subagent_message>internal raw dump</subagent_message>';
  const prosePre = new MockElement('PRE');
  prosePre.textContent = '{"composerChain": [], "local_tx_id": "123"}';
  proseDiv.appendChild(proseP1);
  proseDiv.appendChild(prosePre);
  convView.appendChild(proseDiv);

  // Native thinking collapsible button (must stay native without injected .agy-think-inline-summary)
  const thinkWrap = new MockElement('DIV');
  const thinkBtn = new MockElement('BUTTON');
  thinkBtn.setAttribute('data-testid', 'thinking-collapsible-trigger');
  thinkBtn.setAttribute('aria-expanded', 'true');
  const thinkLabelSpan = new MockElement('SPAN');
  thinkLabelSpan.textContent = '思考了 6 秒';
  thinkBtn.appendChild(thinkLabelSpan);
  thinkWrap.appendChild(thinkBtn);
  thinkWrap.appendChild(new MockElement('DIV'));
  convView.appendChild(thinkWrap);

  // Workspace dropdown items (Google internal & temp diagnostic folders on macOS + Windows + non-temp false positive check)
  const menuContainer = new MockElement('DIV');
  const makeMenuItem = (text, title = '') => {
    const item = new MockElement('DIV');
    item.setAttribute('role', 'option');
    if (title) item.setAttribute('title', title);
    item.textContent = text;
    menuContainer.appendChild(item);
    return item;
  };
  const itemCitc = makeMenuItem('CitC Workspace');
  const itemCog = makeMenuItem('Cog Workspace');
  const itemAbfs = makeMenuItem('ABFS Workspace (Alpha)');
  const itemMacVarTmp = makeMenuItem('agy_diag_1', '/var/folders/zz/abc123/T/agy_diag_1');
  const itemMacSlashTmp = makeMenuItem('ocr_batch_2', '/tmp/ocr_batch_2');
  const itemWinTmp = makeMenuItem('agy_win_tmp', 'C:\\Users\\ien\\AppData\\Local\\Temp\\agy_win_tmp');
  const itemWinSlashTmp = makeMenuItem('agy_win_slash', 'C:/Users/ien/AppData/Local/Temp/agy_win_slash');
  const itemFalsePositiveTmp = makeMenuItem('agy_false', '/Users/ien/notmp/agy_false');
  const itemNormal = makeMenuItem('agy治理', '/Users/ien/agy治理');
  bodyEl.appendChild(menuContainer);

  // Agent Input Box & Footer with Permissions Selector Trigger (for Mission HUD & 1M Context Ring)
  const agentInputBox = new MockElement('DIV');
  agentInputBox.setAttribute('data-testid', 'agent-input-box');
  agentInputBox._rect = { left: 100, top: 600, right: 900, bottom: 720, width: 800, height: 120 };

  const footerEl = new MockElement('DIV');
  footerEl.className = '@container/input-footer';
  footerEl._rect = { left: 110, top: 680, right: 890, bottom: 712, width: 780, height: 32 };

  const leftGroup = new MockElement('DIV');
  const leftBtn = new MockElement('BUTTON');
  leftBtn._rect = { left: 115, top: 684, right: 200, bottom: 708, width: 85, height: 24 };
  leftGroup.appendChild(leftBtn);

  const rightGroup = new MockElement('DIV');
  const turboBtn = new MockElement('BUTTON');
  turboBtn.setAttribute('data-testid', 'permissions-selector-trigger');
  turboBtn._rect = { left: 700, top: 684, right: 780, bottom: 708, width: 80, height: 24 };
  rightGroup.appendChild(turboBtn);

  footerEl.appendChild(leftGroup);
  footerEl.appendChild(rightGroup);
  agentInputBox.appendChild(footerEl);
  bodyEl.appendChild(agentInputBox);

  // Track RPC calls, dialog picks, project backend mock & TitleBarOverlay calls
  const fetchCalls = [];
  let titleBarOverlayCalls = [];
  let currentPlatform = 'MacIntel';
  let currentNowMs = 1793479200000;
  const dialogPickQueue = [];
  const locationAssignCalls = [];

  const mockProjectsDb = new Map([
    [
      'proj-alpha',
      {
        id: 'proj-alpha',
        name: '工作区示例',
        archived: false,
        settings: { fileAccessPolicy: 1 },
        projectResources: {
          resources: [
            { folderUri: 'file:///d%3A/%E5%B7%A5%E4%BD%9C%E5%8C%BA%E7%A4%BA%E4%BE%8B' },
            { remoteResource: { type: 'drive', id: 'keep-me-intact' } },
            { folderUri: 'vscode-remote://ssh-remote+host/work' }
          ]
        }
      }
    ],
    [
      'proj-beta',
      {
        id: 'proj-beta',
        name: '增强套件仓',
        archived: false,
        projectResources: {
          resources: [{ gitFolder: { folderUri: 'file:///c%3A/work/antigravity-enhance-suite' } }]
        }
      }
    ],
    [
      'proj-archived',
      {
        id: 'proj-archived',
        name: '已归档旧项目',
        archived: true,
        projectResources: { resources: [{ folderUri: 'file:///c%3A/old' }] }
      }
    ],
    [
      'proj-temp-diag',
      {
        id: 'proj-temp-diag',
        name: 'C:\\Users\\ien\\AppData\\Local\\Temp\\agy_probe_1',
        archived: false,
        projectResources: {
          resources: [{ folderUri: 'file:///c%3A/Users/ien/AppData/Local/Temp/agy_probe_1' }]
        }
      }
    ]
  ]);

  const storageMap = new Map();
  const localStorageMock = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k)
  };

  let bridgePrefsCb = null;
  const bridgeMock = {
    getPreferences: async () => ({
      schemaVersion: 3,
      revision: 1,
      lsGeneration: 1,
      global: { enabled: true, theme: 'native', lang: 'zh-std', widescreen: true },
      windowDefaults: {}
    }),
    updatePreferences: async (patch) => ({ revision: 2 }),
    backupLegacyFlags: async () => true,
    onPreferencesChanged: (cb) => {
      bridgePrefsCb = cb;
      return () => {
        bridgePrefsCb = null;
      };
    },
    setTitleBarOverlay: async (opts) => {
      titleBarOverlayCalls.push(opts);
    }
  };

  const FakeDate = function (...args) {
    if (args.length === 0) return new Date(currentNowMs);
    return new Date(...args);
  };
  FakeDate.now = () => currentNowMs;
  FakeDate.parse = Date.parse;
  FakeDate.UTC = Date.UTC;

  const win = new MockNode(Node.DOCUMENT_NODE);
  Object.assign(win, {
    document: doc,
    Node,
    NodeFilter,
    MutationObserver: MockMutationObserver,
    Date: FakeDate,
    URL,
    URLSearchParams,
    AbortController,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
    innerWidth: 1440,
    innerHeight: 900,
    location: {
      origin: 'https://127.0.0.1:58123',
      pathname: `/c/${TEST_CID}`,
      search: '',
      assign: (u) => locationAssignCalls.push(u)
    },
    dialog: {
      showOpenDialog: async () => (dialogPickQueue.length > 0 ? dialogPickQueue.shift() : null)
    },
    navigator: {
      get platform() {
        return currentPlatform;
      },
      get userAgent() {
        return currentPlatform === 'MacIntel'
          ? 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)'
          : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
      }
    },
    localStorage: localStorageMock,
    __APP_CONFIG__: { csrfToken: 'test-csrf-token-12345', devMode: false },
    __AGY_BRIDGE__: bridgeMock,
    getComputedStyle: (el) => ({
      display: el?.style?.getPropertyValue('display') || 'block',
      visibility: el?.style?.getPropertyValue('visibility') || 'visible',
      opacity: el?.style?.getPropertyValue('opacity') || '1',
      color: 'rgb(240, 240, 240)',
      getPropertyValue: (prop) => (prop === '--background' ? '#131313' : '#131313')
    }),
    fetch: async (url, opts) => {
      const bodyObj = opts?.body ? JSON.parse(opts.body) : null;
      fetchCalls.push({ url, method: opts?.method, headers: opts?.headers, body: bodyObj });
      if (String(url).endsWith('/GetModelResponse')) {
        return {
          ok: true,
          json: async () => ({
            response: JSON.stringify({
              title: '推进苹果端桌面增强三方合并与沙箱核验',
              tasks: [
                { status: 'done', title: '完成原厂基线解包与七模块补丁构建', outcome: '校验通过' },
                { status: 'active', title: '执行真实沙箱自验核查八项核心能力', outcome: '正在推进' }
              ]
            })
          })
        };
      }
      if (String(url).endsWith('/ListProjects')) {
        if (win.__simulateNextListProjectsHttp500) {
          win.__simulateNextListProjectsHttp500 = false;
          return {
            ok: false,
            status: 500,
            text: async () => JSON.stringify({ message: 'ListProjects Backend Unavailable' })
          };
        }
        if (win.__simulateNextListProjectsMalformedJson) {
          win.__simulateNextListProjectsMalformedJson = false;
          return {
            ok: true,
            status: 200,
            text: async () => '{"projectIds":['
          };
        }
        return {
          ok: true,
          text: async () => JSON.stringify({ projectIds: Array.from(mockProjectsDb.keys()) })
        };
      }
      if (String(url).endsWith('/ReadProjects')) {
        const ids = Array.isArray(bodyObj?.ids) ? bodyObj.ids : [];
        const projects = ids.map((id) => mockProjectsDb.get(id)).filter(Boolean);
        return {
          ok: true,
          text: async () => JSON.stringify({ projects })
        };
      }
      if (String(url).endsWith('/ReadProject')) {
        const proj = mockProjectsDb.get(bodyObj?.id);
        return {
          ok: Boolean(proj),
          status: proj ? 200 : 404,
          text: async () => JSON.stringify(proj ? { project: JSON.parse(JSON.stringify(proj)) } : { notFoundOnDisk: true })
        };
      }
      if (String(url).endsWith('/UpdateProject')) {
        const proj = bodyObj?.project;
        if (proj && proj.id) {
          mockProjectsDb.set(proj.id, JSON.parse(JSON.stringify(proj)));
        }
        return { ok: true, text: async () => '{}' };
      }
      if (String(url).endsWith('/CreateProject')) {
        const proj = bodyObj?.project;
        if (proj && proj.id) {
          mockProjectsDb.set(proj.id, JSON.parse(JSON.stringify(proj)));
        }
        return { ok: true, text: async () => '{}' };
      }
      if (String(url).endsWith('/UpdateConversationAnnotations')) {
        return { ok: true, text: async () => '{}' };
      }
      if (String(url).endsWith('/SendAgentMessage') && win.__simulateNextWakeupHttp500) {
        win.__simulateNextWakeupHttp500 = false;
        return { ok: false, status: 500, json: async () => ({ error: 'Internal Server Error' }) };
      }
      if (String(url).endsWith('/SendAgentMessage') && typeof win.__holdNextWakeupFetch === 'function') {
        const handler = win.__holdNextWakeupFetch;
        win.__holdNextWakeupFetch = null;
        return await handler(url, opts);
      }
      return { ok: true, text: async () => '{}', json: async () => ({}) };
    }
  });
  win.window = win;
  win.globalThis = win;

  // Execute Loader in VM Context (matching utils.js onDomReady wrapper)
  const loaderCode = fs.readFileSync(LOADER_PATH, 'utf-8');
  const context = vm.createContext(win);
  vm.runInContext(loaderCode, context, { filename: 'agy-enhance-loader.js' });
  const receipt = await win.__AGY_V3__.readyPromise;

  assert.equal(receipt.status, 'ready', 'Loader readyPromise must resolve with status="ready"');
  assert.equal(receipt.version, '3.6.0-macos-merged', 'Loader version must match 3.6.0-macos-merged');
  console.log('  [PASS 0] Loader 初始化与 readyPromise 契约校验通过:', JSON.stringify(receipt));

  // Wait 20ms for async GetModelResponse HUD update to settle
  await new Promise((r) => setTimeout(r, 20));

  // -------------------------------------------------------------------------
  // Verification 1: Self-Built DOM Localization Retired (Zero Host Text Mutation)
  // -------------------------------------------------------------------------
  assert.equal(uiBtnText.nodeValue, '新建会话', 'Official Chinese UI text must stay untouched');
  assert.equal(enLabelText.nodeValue, 'New Conversation', 'Official English UI text must NOT be rewritten');
  assert.equal(
    enLabelText.mutationWriteCount,
    0,
    'Retired localization must perform zero writes to host text nodes'
  );
  assert.equal(
    quotaText.nodeValue,
    'You have hit your weekly limit, it refreshes in 4 hours.',
    'Dynamic host quota notice must stay untouched'
  );
  assert.equal(
    searchInput.getAttribute('placeholder'),
    '搜索会话…',
    'Input placeholder must stay untouched'
  );
  assert.equal(
    doc.getElementById('agy-settings-lang-row'),
    null,
    'Legacy settings interface language row must NOT be injected'
  );
  assert.equal(
    thinkBtn.querySelector('.agy-think-inline-summary'),
    null,
    'Native thinking trigger must NOT be overridden with translated inline summaries'
  );
  assert.equal(thinkLabelSpan.textContent, '思考了 6 秒', 'Native Chinese thinking header must stay untouched');
  console.log(
    '  [PASS 1] 自建 DOM 汉化退役核验通过（官方中/英文文案、placeholder、设置页与思考头均零篡改）'
  );

  // -------------------------------------------------------------------------
  // Verification 2: Native Width Preservation (No Widescreen Override) & Scoped CSS
  // -------------------------------------------------------------------------
  assert.equal(
    htmlEl.getAttribute('data-agy-widescreen'),
    null,
    'html[data-agy-widescreen] must stay unset even when legacy prefs carry widescreen=true'
  );
  const scopedStyle = doc.getElementById('agy-enhance-scoped-style');
  assert.ok(scopedStyle, '#agy-enhance-scoped-style must be mounted');
  assert.doesNotMatch(
    scopedStyle.textContent,
    /--max-conversation-width|data-agy-widescreen/,
    'Widescreen override CSS rules must not be injected'
  );
  assert.match(scopedStyle.textContent, /PingFang SC/);
  assert.ok(
    scopedStyle.textContent.includes('[title*="\\\\AppData\\\\Local\\\\Temp\\\\agy_"]'),
    'CSS selector must contain properly escaped double backslashes \\\\AppData\\\\Local\\\\Temp\\\\agy_ (no \\nppData newline bug)'
  );
  assert.ok(
    scopedStyle.textContent.includes('[title*="AppData/Local/Temp/agy_"]'),
    'CSS selector must also include forward-slash Windows temp path selector'
  );
  console.log('  [PASS 2] 原生宽度零覆盖（已摘除宽屏补丁）、macOS 字体栈与 CSS 反斜杠转义核验通过');

  // -------------------------------------------------------------------------
  // Verification 3: Real Step Trajectory Mission HUD (#agy-mission-hud-host)
  // -------------------------------------------------------------------------
  const hudHost = doc.getElementById('agy-mission-hud-host');
  assert.ok(hudHost && hudHost.shadowRoot, '#agy-mission-hud-host with Shadow DOM must be mounted');
  const hudGoal = hudHost.shadowRoot.getElementById('m-goal')?.textContent || '';
  const hudPhase = hudHost.shadowRoot.getElementById('m-phase')?.textContent || '';
  const hudRtText = hudHost.shadowRoot.getElementById('m-rt-text')?.textContent || '';
  assert.equal(hudGoal, '推进苹果端桌面增强三方合并与沙箱核验', 'Mission HUD goal must reflect real trajectory summary');
  assert.equal(hudPhase, '1 / 2', 'Mission HUD phase counter must reflect 1 done / 2 total');
  assert.match(hudRtText, /正在运行：Run sandbox tests/, 'Mission HUD runtime bar must display active step');
  console.log(`  [PASS 3] 真实步骤轨迹 Mission HUD 核验通过: goal="${hudGoal}" (${hudPhase}), rt="${hudRtText}"`);

  // -------------------------------------------------------------------------
  // Verification 4: <subagent_message> & Ahmad Leaked Raw Tag Cleaning
  // -------------------------------------------------------------------------
  assert.equal(
    proseP1.textContent,
    '正常正文结论在此。',
    'Leaked Ahmad Subagent + <subagent_message> suffix must be stripped while preserving clean prose'
  );
  assert.equal(
    prosePre.style.getPropertyValue('display'),
    'none',
    'Leaked composerChain/local_tx_id raw JSON block must be hidden'
  );
  console.log('  [PASS 4] <subagent_message> / Ahmad 唤醒裸标签与内部调试块清洗核验通过');

  // -------------------------------------------------------------------------
  // Verification 5: Reactive Wakeup Watchdog (Foreground vs Background, HTTP 500 Retry, 3 Conditions, 45s Cooldown & Episode Cap)
  // -------------------------------------------------------------------------
  const wdState0 = win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID];
  assert.ok(wdState0, 'Watchdog state must be initialized for active conversation');
  assert.equal(
    wdState0.hadActiveBgWhileMainIdle,
    false,
    'Foreground run_command at startup must keep mainExecutorRunning=true (hadActiveBgWhileMainIdle=false)'
  );

  // 5a. Verify that a foreground-only run_command (backgroundTasks=[], WaitMsBeforeAsync=5000) is treated as mainExecutorRunning=true and NEVER triggers Condition 3 even after 70s!
  liveAgentState.backgroundTasks = [];
  liveAgentState.fullyIdle = false;
  liveAgentState.trajectorySlice.stepsInSlice[2].status = 1; // RUNNING foreground command (no IsDaemon, WaitMsBeforeAsync undefined/default)
  currentNowMs += 70000;
  win.dispatchEvent({ type: 'resize' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(
    fetchCalls.filter((c) => String(c.url).endsWith('/SendAgentMessage')).length,
    0,
    'Foreground run_command must NOT be misclassified as idle background work or trigger 65s wakeup'
  );

  // 5b. Re-arm background task while main executor is idle, then finish it and simulate HTTP 500 on first SendAgentMessage
  liveAgentState.backgroundTasks = [{ id: 'bg-1' }];
  liveAgentState.trajectorySlice.stepsInSlice[2].status = 3; // DONE foreground step
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  assert.equal(
    win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].hadActiveBgWhileMainIdle,
    true,
    'hadActiveBgWhileMainIdle must be true when backgroundTasks is non-empty and main executor is idle'
  );

  liveAgentState.backgroundTasks = [];
  liveAgentState.fullyIdle = true;
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' }); // records bgFinishedEdgeTs
  win.__simulateNextWakeupHttp500 = true;
  currentNowMs += 7000;
  win.dispatchEvent({ type: 'resize' }); // attempts SendAgentMessage -> HTTP 500
  await new Promise((r) => setTimeout(r, 10));

  const wdAfter500 = win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID];
  assert.ok(wdAfter500.bgFinishedEdgeTs > 0, 'HTTP 500 must NOT swallow bgFinishedEdgeTs');
  assert.equal(wdAfter500.wakeupCount, 0, 'HTTP 500 must NOT increment wakeupCount');

  // Advance 11s past the 10s failure retry backoff -> retry succeeds with HTTP 200!
  currentNowMs += 11000;
  win.dispatchEvent({ type: 'resize' });
  await new Promise((r) => setTimeout(r, 10));

  const wdAfterRetry = win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID];
  assert.equal(wdAfterRetry.bgFinishedEdgeTs, 0, 'Successful SendAgentMessage must clear bgFinishedEdgeTs');
  assert.equal(wdAfterRetry.wakeupCount, 1, 'Successful SendAgentMessage must increment wakeupCount to 1');

  // Verify 45s cooldown blocks immediate re-trigger even when pendingMessages > 0
  liveAgentState.pendingMessages = [{ id: 'msg-1' }];
  currentNowMs += 10000; // only 10s elapsed (< 45s cooldown)
  win.dispatchEvent({ type: 'resize' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(
    win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].wakeupCount,
    1,
    '45s cooldown must prevent duplicate SendAgentMessage within 45s'
  );

  // Advance past 45s cooldown -> Condition 1 (undelivered_pending_message) fires! (wakeupCount -> 2)
  currentNowMs += 40000;
  win.dispatchEvent({ type: 'resize' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(
    win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].wakeupCount,
    2,
    'Watchdog must fire Condition 1 (undelivered_pending_message) after cooldown'
  );

  // Clear pendingMessages, start active background task at T0, then advance >65s -> Condition 3 (background_work_65s_check) fires! (wakeupCount -> 3)
  liveAgentState.pendingMessages = [];
  liveAgentState.backgroundTasks = [{ id: 'bg-long' }];
  liveAgentState.fullyIdle = false;
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  currentNowMs += 70000;
  win.dispatchEvent({ type: 'resize' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(
    win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].wakeupCount,
    3,
    'Watchdog must fire Condition 3 (background_work_65s_check) after >65s idle (wakeupCount=3)'
  );

  // Verify MAX_WAKEUPS_PER_IDLE_EPISODE (3) caps further wakeups when no new steps have occurred
  currentNowMs += 70000;
  win.dispatchEvent({ type: 'resize' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(
    win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].wakeupCount,
    3,
    'MAX_WAKEUPS_PER_IDLE_EPISODE (3) must prevent infinite 65s wakeup loops in the same idle episode'
  );

  // 5c. Round 2 Gate 1b: A 1-step wakeup answer while non-daemon background task is still hung must NOT reset wakeupCount below 3
  liveAgentState.trajectorySlice.totalStepsLength = 5;
  liveAgentState.trajectorySlice.stepsInSlice.push({
    status: 3,
    step: { case: 'plannerResponse', value: { response: 'Still waiting on background task.' } },
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 4 } }
  });
  currentNowMs += 70000;
  win.dispatchEvent({ type: 'resize' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(
    win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].wakeupCount,
    3,
    '1-step wakeup reply while non-daemon task remains hung must NOT reset wakeupCount cap of 3'
  );

  // Clear non-daemon background tasks and advance a step -> resets wakeupCount to 0
  liveAgentState.backgroundTasks = [];
  liveAgentState.fullyIdle = true;
  liveAgentState.trajectorySlice.totalStepsLength = 6;
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  assert.equal(
    win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].wakeupCount,
    0,
    'Clearing all non-daemon background tasks and advancing step must reset wakeupCount to 0'
  );
  // Clear the completion edge from bg-long finishing so we can test Daemon & 2->1 cleanly
  currentNowMs += 50000;
  win.dispatchEvent({ type: 'resize' });
  await new Promise((r) => setTimeout(r, 10));
  // Reset wakeupCount again after bg-long completion edge was serviced
  liveAgentState.trajectorySlice.totalStepsLength = 7;
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  assert.equal(win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].wakeupCount, 0);

  // 5d. Round 2 Gate 1a: Daemon-only background task (IsDaemon / taskSnapshot.isDaemon) + quiet turn completion sends ZERO wakeups
  const sendCallsBeforeDaemon = fetchCalls.filter((c) => String(c.url).endsWith('/SendAgentMessage')).length;
  liveAgentState.backgroundTasks = [{ id: 'daemon-1', taskSnapshot: { isDaemon: true } }];
  liveAgentState.executorLoopStatus = 1;
  liveAgentState.fullyIdle = true;
  currentNowMs += 70000;
  win.dispatchEvent({ type: 'resize' });
  currentNowMs += 70000;
  win.dispatchEvent({ type: 'resize' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(
    fetchCalls.filter((c) => String(c.url).endsWith('/SendAgentMessage')).length,
    sendCallsBeforeDaemon,
    'Daemon background task (taskSnapshot.isDaemon=true) must send ZERO SendAgentMessage calls across idle episodes'
  );

  // 5e. Round 2 Gate 2: Non-daemon background count dropping 2 -> 1 while idle latches bgFinishedEdgeTs and fires background_work_completed
  liveAgentState.backgroundTasks = [
    { id: 'bg-a' },
    { id: 'bg-b' },
    { id: 'daemon-1', taskSnapshot: { isDaemon: true } }
  ];
  liveAgentState.fullyIdle = false;
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  assert.equal(win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].lastNonDaemonBgCount, 2);

  // Drop non-daemon count from 2 -> 1 (bg-a finishes while bg-b and daemon-1 remain)
  liveAgentState.backgroundTasks = [
    { id: 'bg-b' },
    { id: 'daemon-1', taskSnapshot: { isDaemon: true } }
  ];
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  const wdAfter2to1 = win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID];
  assert.ok(
    wdAfter2to1.bgFinishedEdgeTs > 0,
    'Non-daemon background count dropping 2 -> 1 must latch bgFinishedEdgeTs > 0'
  );
  currentNowMs += 46000; // past 45s cooldown and >6s after bgFinishedEdgeTs
  win.dispatchEvent({ type: 'resize' });
  await new Promise((r) => setTimeout(r, 10));
  const lastSendBody = fetchCalls.filter((c) => String(c.url).endsWith('/SendAgentMessage')).pop()?.body;
  assert.match(
    lastSendBody?.content || '',
    /background_work_completed/,
    '2 -> 1 non-daemon drop must fire background_work_completed'
  );

  // 5f. Round 2 Gate 3: In-flight SendAgentMessage must be aborted when mainExecutorRunning becomes true, without mutating state on late resolve
  let resolveHeldFetch = null;
  let heldSignal = null;
  win.__holdNextWakeupFetch = (url, opts) => {
    heldSignal = opts?.signal || null;
    return new Promise((resolve) => {
      resolveHeldFetch = resolve;
    });
  };
  // Drop remaining non-daemon task 1 -> 0 to trigger another background_work_completed after cooldown
  liveAgentState.backgroundTasks = [{ id: 'daemon-1', taskSnapshot: { isDaemon: true } }];
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' }); // latches 1 -> 0 edge
  currentNowMs += 46000;
  win.dispatchEvent({ type: 'resize' }); // launches held SendAgentMessage
  assert.equal(
    win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].rpcInFlight,
    true,
    'Held SendAgentMessage must set rpcInFlight=true'
  );
  // Now mainExecutorRunning becomes true while RPC is still in flight!
  liveAgentState.executorLoopStatus = 2; // EXECUTOR_LOOP_STATUS_RUNNING
  currentNowMs += 500;
  win.dispatchEvent({ type: 'resize' });
  assert.equal(heldSignal?.aborted, true, 'Transition to mainExecutorRunning=true must abort in-flight SendAgentMessage signal');
  const wdAfterAbort = win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID];
  assert.equal(
    wdAfterAbort.rpcInFlight,
    false,
    'abortInFlightWakeupRpc must immediately clear rpcInFlight'
  );
  // Resolve the stale fetch after abort and verify neither wakeupCount nor lastWakeupSentTs is mutated
  currentNowMs += 500;
  if (resolveHeldFetch) {
    resolveHeldFetch({ ok: true, json: async () => ({}) });
  }
  await new Promise((r) => setTimeout(r, 10));
  const wdAfterLateResolve = win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID];
  assert.equal(
    wdAfterLateResolve.wakeupCount,
    wdAfterAbort.wakeupCount,
    'Aborted stale RPC must NOT commit or increment wakeupCount'
  );
  assert.equal(
    wdAfterLateResolve.lastWakeupSentTs,
    wdAfterAbort.lastWakeupSentTs,
    'Aborted stale RPC must NOT overwrite lastWakeupSentTs'
  );
  liveAgentState.executorLoopStatus = 1;

  // 5g. Round 3 Probe P1 & H: Same-count ID swap {bg-a, bg-b} -> {bg-b, bg-c} latches finishedBgIds=['task:bg-a'] and bgFinishedEdgeTs > 0 without being wiped by bg-c starting
  liveAgentState.backgroundTasks = [{ id: 'bg-a' }, { id: 'bg-b' }];
  liveAgentState.fullyIdle = false;
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  const wdBeforeSwap = win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID];
  assert.deepEqual(Array.from(wdBeforeSwap.activeBgIds), ['task:bg-a', 'task:bg-b'], 'activeBgIds must track exact task identities');
  const hudWdPill = hudHost.shadowRoot.getElementById('m-wd');
  assert.equal(hudWdPill?.textContent, '后台 2', 'Mission HUD #m-wd pill must show "后台 2" when 2 background tasks are active');

  // Swap {bg-a, bg-b} -> {bg-b, bg-c} on the same tick (count stays 2, but bg-a finished and bg-c started!)
  liveAgentState.backgroundTasks = [{ id: 'bg-b' }, { id: 'bg-c' }];
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  const wdAfterSwap = win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID];
  assert.deepEqual(Array.from(wdAfterSwap.finishedBgIds), ['task:bg-a'], 'Probe P1: Same-tick swap must record task:bg-a in finishedBgIds');
  assert.ok(wdAfterSwap.bgFinishedEdgeTs > 0, 'Probe P1 & H: Same-tick swap must latch bgFinishedEdgeTs > 0 without being zeroed by bg-c start');
  assert.equal(hudWdPill?.textContent, '等待接管', 'Mission HUD #m-wd pill must show "等待接管" when completion edge is latched');

  currentNowMs += 46000;
  win.dispatchEvent({ type: 'resize' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(hudWdPill?.textContent, '已接管', 'Mission HUD #m-wd pill must show "已接管" right after wakeup is sent');

  // 5h. Round 3 Probe P2 & P3: Authoritative backgroundTasks ignores duplicate backgroundTasksUpdate; sparse backgroundTasksUpdate merges by indices & totalLength
  liveAgentState.backgroundTasks = [{ id: 'bg-dup' }];
  liveAgentState.backgroundTasksUpdate = { indices: [0], backgroundTasks: [{ id: 'bg-dup' }], totalLength: 1 };
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  assert.equal(
    win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].lastNonDaemonBgCount,
    1,
    'Probe P2: Duplicate task in both backgroundTasks and backgroundTasksUpdate must count as 1, not 2'
  );

  // Now test sparse patch (Probe P3): seed 3 tasks, then delete full array and send sparse patch at index 2 with totalLength: 3
  liveAgentState.backgroundTasks = [{ id: 'bg-1' }, { id: 'bg-2' }, { id: 'bg-3' }];
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  delete liveAgentState.backgroundTasks;
  liveAgentState.backgroundTasksUpdate = {
    indices: [2],
    backgroundTasks: [{ id: 'bg-3-updated' }],
    totalLength: 3
  };
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  assert.equal(
    win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].lastNonDaemonBgCount,
    3,
    'Probe P3: Sparse backgroundTasksUpdate with 1 element and totalLength=3 must retain all 3 indexed tasks'
  );
  delete liveAgentState.backgroundTasksUpdate;

  // 5i. Round 3 Probe P4: Provider row + RUNNING invokeSubagent step join to 1 canonical ID; dropping provider row while step stays RUNNING must NOT fire wakeup
  liveAgentState.backgroundTasks = [];
  liveAgentState.fullyIdle = true;
  liveAgentState.trajectorySlice.totalStepsLength += 1;
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' }); // clear state

  const subStepIdx = 99;
  const runningSubStep = {
    status: 1, // RUNNING
    step: { case: 'invokeSubagent', value: { role: '架构复审智能体' } },
    metadata: { sourceTrajectoryStepInfo: { stepIndex: subStepIdx } }
  };
  liveAgentState.trajectorySlice.stepsInSlice.push(runningSubStep);
  liveAgentState.backgroundTasks = [{ id: 'sub-row-1' }];
  liveAgentState.fullyIdle = false;
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  const wdJoined = win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID];
  assert.deepEqual(
    Array.from(wdJoined.activeBgIds),
    [`step:${subStepIdx}`],
    'Probe P4: Provider row and running invokeSubagent step must join to single canonical ID step:99'
  );

  // Remove provider row while invokeSubagent step stays status === 1 (RUNNING) for >10s
  const sendsBeforeP4 = fetchCalls.filter((c) => String(c.url).endsWith('/SendAgentMessage')).length;
  liveAgentState.backgroundTasks = [];
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  assert.equal(
    win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].bgFinishedEdgeTs,
    0,
    'Probe P4: Removing provider row while invokeSubagent step is still RUNNING must NOT latch bgFinishedEdgeTs'
  );
  currentNowMs += 48000;
  win.dispatchEvent({ type: 'resize' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(
    fetchCalls.filter((c) => String(c.url).endsWith('/SendAgentMessage')).length,
    sendsBeforeP4,
    'Probe P4: Zero SendAgentMessage calls while invokeSubagent step remains RUNNING'
  );
  // Finish the subagent step and reset
  runningSubStep.status = 3;
  liveAgentState.fullyIdle = true;
  liveAgentState.trajectorySlice.totalStepsLength += 1;
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });

  // 5j. Round 3 Probe J: Second completion arriving while first completion RPC is in flight must preserve newer bgFinishedEdgeTs
  liveAgentState.backgroundTasks = [{ id: 'j-1' }, { id: 'j-2' }];
  liveAgentState.fullyIdle = false;
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  // First finish: 2 -> 1
  liveAgentState.backgroundTasks = [{ id: 'j-2' }];
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  const edge1 = win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].bgFinishedEdgeTs;
  assert.ok(edge1 > 0);

  let resolveProbeJ = null;
  win.__holdNextWakeupFetch = () =>
    new Promise((resolve) => {
      resolveProbeJ = resolve;
    });
  currentNowMs += 46000;
  win.dispatchEvent({ type: 'resize' }); // launches first completion RPC (held in flight)
  assert.equal(win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].rpcInFlight, true);

  // While first RPC is on the wire, second task j-2 finishes (1 -> 0)!
  liveAgentState.backgroundTasks = [];
  liveAgentState.fullyIdle = true;
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  const edge2 = win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].bgFinishedEdgeTs;
  assert.ok(edge2 > edge1, 'Probe J: Second finish while RPC in flight must advance bgFinishedEdgeTs');

  // Now resolve the first RPC with 200 OK -> must NOT zero edge2!
  if (resolveProbeJ) resolveProbeJ({ ok: true, json: async () => ({}) });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(
    win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].bgFinishedEdgeTs,
    edge2,
    'Probe J: Resolving first completion RPC must preserve newer bgFinishedEdgeTs from second completion'
  );
  // Advance past 45s cooldown -> second completion fires!
  const sendsBeforeJ2 = fetchCalls.filter((c) => String(c.url).endsWith('/SendAgentMessage')).length;
  currentNowMs += 46000;
  win.dispatchEvent({ type: 'resize' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(
    fetchCalls.filter((c) => String(c.url).endsWith('/SendAgentMessage')).length,
    sendsBeforeJ2 + 1,
    'Probe J: Preserved second completion edge must fire after cooldown'
  );

  // 5k. Round 3 Probe K & E: runCommand with blocking: false / runPersistent: true + sparse pendingAgentMessagesUpdate fires Condition 1
  liveAgentState.trajectorySlice.totalStepsLength += 1;
  const nonBlockingCmdStep = {
    status: 1, // RUNNING
    step: { case: 'runCommand', value: { commandLine: 'npm run watch', blocking: false, runPersistent: true } },
    metadata: { sourceTrajectoryStepInfo: { stepIndex: 105 } }
  };
  liveAgentState.trajectorySlice.stepsInSlice.push(nonBlockingCmdStep);
  delete liveAgentState.pendingMessages;
  liveAgentState.pendingAgentMessagesUpdate = {
    indices: [0],
    pendingAgentMessages: [{ id: 'sparse-msg-1' }],
    totalLength: 1
  };
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  const sendsBeforeKE = fetchCalls.filter((c) => String(c.url).endsWith('/SendAgentMessage')).length;
  currentNowMs += 46000;
  win.dispatchEvent({ type: 'resize' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(
    fetchCalls.filter((c) => String(c.url).endsWith('/SendAgentMessage')).length,
    sendsBeforeKE + 1,
    'Probe K & E: blocking=false/runPersistent=true command must be classified as background and allow sparse pendingAgentMessagesUpdate to wake'
  );
  nonBlockingCmdStep.status = 3;
  delete liveAgentState.pendingAgentMessagesUpdate;

  // 5l. Round 3 Probe P5 & P9 + Design #3 (__asu buffered sparse patches):
  // Seed 1 task via __asu buffer while liveAgentState.backgroundTasks is undefined, then drop to 0 while fullyIdle stays false (lagging flag)
  delete liveAgentState.backgroundTasks;
  win.__asu = {
    [TEST_CID]: [
      {
        conversationId: TEST_CID,
        backgroundTasksUpdate: {
          indices: [0],
          backgroundTasks: [{ id: 'asu-bg-1' }],
          totalLength: 1
        }
      }
    ]
  };
  liveAgentState.fullyIdle = false;
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  assert.deepEqual(
    Array.from(win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].activeBgIds),
    ['task:asu-bg-1'],
    'Design #3: __asu buffered backgroundTasksUpdate must merge into activeBgIds'
  );
  // Brief 1-tick mainExecutorRunning flicker via real executorLoopStatus=2 without advancing totalStepsLength must preserve activeBgIds (Probe P9)
  liveAgentState.executorLoopStatus = 2;
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  assert.deepEqual(
    Array.from(win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].activeBgIds),
    ['task:asu-bg-1'],
    'Probe P9: Brief mainExecutorRunning flicker (executorLoopStatus=2) without step progress must preserve activeBgIds'
  );
  // Return executorLoopStatus to 1 (IDLE), drop task via __asu totalLength: 0 while fullyIdle lags at false (Probe P5)
  liveAgentState.executorLoopStatus = 1;
  win.__asu[TEST_CID].push({
    conversationId: TEST_CID,
    backgroundTasksUpdate: { indices: [], backgroundTasks: [], totalLength: 0 }
  });
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  assert.ok(
    win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].bgFinishedEdgeTs > 0,
    'Probe P5: Dropping background task from 1 -> 0 while fullyIdle lags at false must still latch bgFinishedEdgeTs'
  );
  delete win.__asu;
  liveAgentState.fullyIdle = true;
  liveAgentState.trajectorySlice.totalStepsLength += 1;
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' }); // clear P5 edge before testing children:active

  // Verify synthetic children:active being replaced by a concrete task ID does NOT latch a false completion edge
  liveAgentState.hasActiveChildren = true;
  liveAgentState.backgroundTasks = [];
  liveAgentState.fullyIdle = false;
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  assert.deepEqual(
    Array.from(win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].activeBgIds),
    ['children:active'],
    'hasActiveChildren=true with empty task list must seed synthetic children:active'
  );
  assert.equal(win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].bgFinishedEdgeTs, 0);
  liveAgentState.hasActiveChildren = false;
  liveAgentState.backgroundTasks = [{ id: 'real-child-1' }];
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });
  assert.equal(
    win.__AGY_V3__.getWakeupWatchdogState()[TEST_CID].bgFinishedEdgeTs,
    0,
    'Replacing synthetic children:active with concrete task:real-child-1 must NOT latch a false completion edge'
  );
  liveAgentState.backgroundTasks = [];
  liveAgentState.fullyIdle = true;
  liveAgentState.trajectorySlice.totalStepsLength += 1;
  currentNowMs += 1000;
  win.dispatchEvent({ type: 'resize' });

  console.log(
    '  [PASS 5] 响应式唤醒看门狗 (集合差分 activeBgIds + __asu 稀疏补丁归并 + 10 项 Grok 第3轮对抗探针 P1-P9/E/H/J/K + HUD 状态胶囊) 100% 通过'
  );

  // -------------------------------------------------------------------------
  // Verification 6: 1M Context Ring (#agy-ctx-ring-pill) & v2.29.0 Official Indicator Coexistence
  // -------------------------------------------------------------------------
  const ringPill = doc.getElementById('agy-ctx-ring-pill');
  assert.ok(ringPill, '#agy-ctx-ring-pill must be mounted');
  ringPill.dispatchEvent({ type: 'click', stopPropagation: () => {} });
  const ringText = ringPill.querySelector('#agy-ctx-ring-text')?.textContent || '';
  const ringArc = ringPill.querySelector('#agy-ctx-ring-arc');
  // 120k + 100k + 5k = 225k / 1000k = 23% · 225k
  assert.equal(ringText, '23% · 225k', 'Context ring must compute exact 225k / 1M (23%) from Fiber usage');
  assert.equal(ringArc?.getAttribute('stroke'), '#10b981', 'Context ring stroke color must be green (<55%)');

  // Verify v2.29.0 / v2.43.1 flags & official context-usage-indicator automatic yield
  const savedFlags = JSON.parse(win.localStorage.getItem('jetski.developer.customFlagOverrides') || '{}');
  assert.equal(savedFlags['enable-context-usage-indicator'], true, 'enable-context-usage-indicator must be enabled');
  assert.equal(savedFlags['enable-move-conversation-to-project'], true, 'enable-move-conversation-to-project must be enabled');
  assert.equal(win.localStorage.getItem('contextUsageIndicatorEnabled'), 'true', 'contextUsageIndicatorEnabled must default to "true"');

  const officialIndicator = doc.createElement('button');
  officialIndicator.setAttribute('data-testid', 'context-usage-indicator');
  doc.body.appendChild(officialIndicator);
  win.dispatchEvent({ type: 'resize' });
  assert.equal(
    ringPill.style.display,
    'none',
    '#agy-ctx-ring-pill must automatically yield (display: none) when official [data-testid="context-usage-indicator"] is mounted'
  );
  officialIndicator.remove();

  console.log(`  [PASS 6] 1M 上下文环 (#agy-ctx-ring-pill)、项目迁移开关与官方指示器自动退让核验通过: "${ringText}"`);

  // -------------------------------------------------------------------------
  // Verification 7: Workspace Clutter & macOS + Windows Temp Folder Filtering (plus non-temp guard)
  // -------------------------------------------------------------------------
  assert.equal(itemCitc.style.getPropertyValue('display'), 'none', 'CitC Workspace must be hidden');
  assert.equal(itemCog.style.getPropertyValue('display'), 'none', 'Cog Workspace must be hidden');
  assert.equal(itemAbfs.style.getPropertyValue('display'), 'none', 'ABFS Workspace must be hidden');
  assert.equal(itemMacVarTmp.style.getPropertyValue('display'), 'none', 'macOS /var/folders/.../T/agy_* must be hidden');
  assert.equal(itemMacSlashTmp.style.getPropertyValue('display'), 'none', 'macOS /tmp/ocr_* must be hidden');
  assert.equal(itemWinTmp.style.getPropertyValue('display'), 'none', 'Windows \\AppData\\Local\\Temp\\agy_* must be hidden');
  assert.equal(itemWinSlashTmp.style.getPropertyValue('display'), 'none', 'Windows C:/.../AppData/Local/Temp/agy_* must be hidden');
  assert.notEqual(itemFalsePositiveTmp.style.getPropertyValue('display'), 'none', 'Non-temp /Users/ien/notmp/agy_false must NOT be hidden');
  assert.notEqual(itemNormal.style.getPropertyValue('display'), 'none', 'Normal user workspace must remain visible');
  console.log(
    '  [PASS 7] Google 内部菜单项 (CitC/Cog/ABFS) 与 macOS/Windows 临时诊断目录精确边界过滤核验通过'
  );

  // -------------------------------------------------------------------------
  // Verification 8: In-Conversation Work Project & Folder Switcher + macOS/Win TitleBar Guard
  // -------------------------------------------------------------------------
  const psApi = win.__AGY_V3__.projectSwitcher;
  assert.ok(psApi, 'globalThis.__AGY_V3__.projectSwitcher API must be exposed');

  // 8a. Trigger button mounted inline beside breadcrumb <nav> inside gqeWrap (never fixed, never overlapping)
  const switcherBtn = doc.getElementById('agy-project-switcher-btn');
  assert.ok(switcherBtn, '#agy-project-switcher-btn must be mounted beside breadcrumb <nav>');
  assert.equal(switcherBtn.parentElement, gqeWrap, 'Trigger button must be mounted inside titlebar breadcrumb container');
  assert.equal(breadcrumbNav.nextElementSibling, switcherBtn, 'Trigger button must sit right after breadcrumb <nav>');
  assert.match(scopedStyle.textContent, /-webkit-app-region:\s*no-drag/, 'Trigger button CSS must set -webkit-app-region: no-drag');

  // 8b. Path <-> file:/// URI bidirectional conversion (Windows Chinese path, UNC path, POSIX path)
  const winCnUri = psApi.pathToFileUri('D:\\工作区示例');
  assert.equal(winCnUri, 'file:///d%3A/%E5%B7%A5%E4%BD%9C%E5%8C%BA%E7%A4%BA%E4%BE%8B');
  assert.equal(psApi.fileUriToDisplayPath(winCnUri), 'D:\\工作区示例');
  assert.equal(psApi.normalizeFolderUriKey('file:///D:/%E5%B7%A5%E4%BD%9C%E5%8C%BA%E7%A4%BA%E4%BE%8B/'), psApi.normalizeFolderUriKey(winCnUri));
  assert.equal(psApi.fileUriToDisplayPath(psApi.pathToFileUri('\\\\filesrv\\share\\docs')), '\\\\filesrv\\share\\docs');
  assert.equal(psApi.fileUriToDisplayPath(psApi.pathToFileUri('/Users/ien/my project')), '/Users/ien/my project');

  // 8c. Open popover -> loads ListProjects + ReadProjects, filters archived & temp diagnostic projects
  psApi.open();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(psApi.isOpen(), true, 'Popover must be open after open()');
  const popoverHost = doc.getElementById('agy-project-switcher-popover');
  assert.ok(popoverHost && popoverHost.shadowRoot, '#agy-project-switcher-popover with Shadow DOM must exist');
  assert.equal(popoverHost.style.display, 'block');
  const psState1 = psApi.getState();
  assert.equal(psState1.currentProjectId, 'proj-alpha', 'Must detect active conversation project from Redux store');
  assert.deepEqual(
    Array.from(psState1.projects.map((p) => p.id)),
    ['proj-alpha', 'proj-beta'],
    'Must filter out archived and temp diagnostic projects while putting current project first'
  );

  // 8c-2. Verify real rendered Shadow DOM controls (add-folder, replace-folder, remove-folder, move-project, search filter & keydown isolation)
  const psPanel = popoverHost.shadowRoot.getElementById('ps-panel');
  const renderedAddBtn = popoverHost.shadowRoot.querySelector('button[data-action="add-folder"]');
  const renderedReplaceBtn = popoverHost.shadowRoot.querySelector('button[data-action="replace-folder"]');
  const renderedRemoveBtn = popoverHost.shadowRoot.querySelector('button[data-action="remove-folder"]');
  const renderedMoveBetaBtn = popoverHost.shadowRoot.querySelector('button[data-action="move-project"]');
  assert.ok(renderedAddBtn, 'Rendered Shadow DOM must include button[data-action="add-folder"]');
  assert.ok(renderedReplaceBtn, 'Rendered Shadow DOM must include button[data-action="replace-folder"]');
  assert.ok(renderedRemoveBtn, 'Rendered Shadow DOM must include button[data-action="remove-folder"]');
  assert.ok(renderedMoveBetaBtn, 'Rendered Shadow DOM must include button[data-action="move-project"] for non-current project');
  assert.equal(renderedAddBtn.getAttribute('data-proj-id'), 'proj-alpha');

  // Test search input live filtering without destroying #ps-search DOM node
  const psSearchEl = popoverHost.shadowRoot.getElementById('ps-search');
  assert.ok(psSearchEl, 'Rendered Shadow DOM must include #ps-search');
  psSearchEl.value = '增强套件';
  psSearchEl.dispatchEvent({ type: 'input' });
  assert.equal(
    popoverHost.shadowRoot.getElementById('ps-search'),
    psSearchEl,
    'Search input DOM node must stay persistent across renders (no IME interruption)'
  );
  assert.match(popoverHost.shadowRoot.getElementById('ps-proj-count').textContent, /\(1\)/, 'Search filter must narrow project list to 1');
  psSearchEl.value = '';
  psSearchEl.dispatchEvent({ type: 'input' });
  assert.match(popoverHost.shadowRoot.getElementById('ps-proj-count').textContent, /\(2\)/);

  // Verify non-Escape keydown inside #ps-panel stops propagation so host shortcuts never hijack typing
  let panelKeyStopped = false;
  psPanel.dispatchEvent({
    type: 'keydown',
    key: 'k',
    code: 'KeyK',
    stopPropagation: () => {
      panelKeyStopped = true;
    }
  });
  assert.equal(panelKeyStopped, true, 'Non-Escape keydown inside #ps-panel must call stopPropagation');

  // Test clicking rendered button[data-action="add-folder"] via delegated click on #ps-panel
  assert.equal(
    psApi.getState().projects.find((p) => p.id === 'proj-alpha').folders.length,
    1,
    'Non-local vscode-remote:// folderUri must NOT be exposed as an editable local folder'
  );
  dialogPickQueue.push('E:\\沙盒点击测试目录');
  psPanel.dispatchEvent({
    type: 'click',
    target: renderedAddBtn,
    preventDefault: () => {},
    stopPropagation: () => {}
  });
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(
    mockProjectsDb.get('proj-alpha').projectResources.resources.length,
    4,
    'Clicking rendered add-folder button must call UpdateProject and add picked folder'
  );
  // Clean up added folder (index 3) so 8e starts from clean 3-resource baseline
  await psApi.removeFolderFromProject('proj-alpha', 3);
  assert.equal(mockProjectsDb.get('proj-alpha').projectResources.resources.length, 3);

  // 8d. Move conversation to another project via UpdateConversationAnnotations (and out of project)
  const moveRes = await psApi.moveConversationToProject('proj-beta');
  assert.equal(moveRes.ok, true);
  const lastMoveCall = fetchCalls.filter((c) => String(c.url).endsWith('/UpdateConversationAnnotations')).pop();
  assert.deepEqual(JSON.parse(JSON.stringify(lastMoveCall.body)), {
    cascadeIds: [TEST_CID],
    annotations: { projectId: 'proj-beta' },
    mergeAnnotations: true
  });
  assert.equal(psApi.getState().currentProjectId, 'proj-beta');

  const moveOutRes = await psApi.moveConversationToProject('outside-of-project');
  assert.equal(moveOutRes.ok, true);
  assert.equal(psApi.getState().currentProjectId, '');

  // 8e. Add, replace, remove local folder on proj-alpha via window.dialog.showOpenDialog, preserving non-folder & vscode-remote:// resources!
  dialogPickQueue.push('E:\\文档目录');
  const addRes = await psApi.addFolderToProject('proj-alpha');
  assert.equal(addRes.ok, true);
  assert.equal(mockProjectsDb.get('proj-alpha').projectResources.resources.length, 4);
  assert.deepEqual(
    JSON.parse(JSON.stringify(mockProjectsDb.get('proj-alpha').projectResources.resources[1])),
    { remoteResource: { type: 'drive', id: 'keep-me-intact' } },
    'UpdateProject must preserve non-local remoteResource intact'
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(mockProjectsDb.get('proj-alpha').projectResources.resources[2])),
    { folderUri: 'vscode-remote://ssh-remote+host/work' },
    'UpdateProject must preserve non-file vscode-remote:// folderUri intact'
  );
  // Duplicate add must be safely deduplicated
  dialogPickQueue.push('E:\\文档目录\\');
  const dupRes = await psApi.addFolderToProject('proj-alpha');
  assert.equal(dupRes.duplicate, true);
  assert.equal(mockProjectsDb.get('proj-alpha').projectResources.resources.length, 4);

  // Reject modifying or removing non-local remoteResource (index 1) AND non-file vscode-remote:// URI (index 2)
  dialogPickQueue.push('E:\\不应覆盖');
  const badReplace = await psApi.replaceFolderInProject('proj-alpha', 1);
  assert.equal(badReplace.ok, false, 'Must refuse to overwrite a non-folder remoteResource slot');
  dialogPickQueue.push('E:\\不应覆盖远程');
  const badReplaceRemote = await psApi.replaceFolderInProject('proj-alpha', 2);
  assert.equal(badReplaceRemote.ok, false, 'Must refuse to overwrite a non-file vscode-remote:// slot');
  const badRemoveRemote = await psApi.removeFolderFromProject('proj-alpha', 2);
  assert.equal(badRemoveRemote.ok, false, 'Must refuse to remove a non-file vscode-remote:// slot');

  // Replace index 3 (E:\文档目录 -> E:\代码目录)
  dialogPickQueue.push('E:\\代码目录');
  const repRes = await psApi.replaceFolderInProject('proj-alpha', 3);
  assert.equal(repRes.ok, true);
  assert.equal(
    psApi.fileUriToDisplayPath(mockProjectsDb.get('proj-alpha').projectResources.resources[3].folderUri),
    'E:\\代码目录'
  );

  // Remove index 3 -> non-local slots [1] & [2] stay intact
  const remRes = await psApi.removeFolderFromProject('proj-alpha', 3);
  assert.equal(remRes.ok, true);
  assert.equal(mockProjectsDb.get('proj-alpha').projectResources.resources.length, 3);
  assert.equal(mockProjectsDb.get('proj-alpha').projectResources.resources[2].folderUri, 'vscode-remote://ssh-remote+host/work');

  // 8e-2. ListProjects HTTP 500 OR HTTP 200 malformed JSON during openFolderAsNewConversation must fail closed and NEVER CreateProject or navigate
  const createCountBeforeErr = fetchCalls.filter((c) => String(c.url).endsWith('/CreateProject')).length;
  const navCountBeforeErr = routerNavCalls.length;
  const locCountBeforeErr = locationAssignCalls.length;
  win.__simulateNextListProjectsHttp500 = true;
  dialogPickQueue.push('C:\\work\\antigravity-enhance-suite');
  const listErrRes = await psApi.openFolderAsNewConversation();
  assert.equal(listErrRes.ok, false, 'ListProjects failure must abort openFolderAsNewConversation');
  assert.equal(
    fetchCalls.filter((c) => String(c.url).endsWith('/CreateProject')).length,
    createCountBeforeErr,
    'ListProjects HTTP 500 must NEVER create a duplicate project'
  );
  win.__simulateNextListProjectsMalformedJson = true;
  dialogPickQueue.push('C:\\work\\antigravity-enhance-suite');
  const malformedRes = await psApi.openFolderAsNewConversation();
  assert.equal(malformedRes.ok, false, 'HTTP 200 malformed JSON from ListProjects must fail closed');
  assert.equal(
    fetchCalls.filter((c) => String(c.url).endsWith('/CreateProject')).length,
    createCountBeforeErr,
    'HTTP 200 malformed JSON must NEVER create a duplicate project'
  );
  assert.equal(routerNavCalls.length, navCountBeforeErr, 'HTTP 200 malformed JSON must NEVER navigate via router');
  assert.equal(locationAssignCalls.length, locCountBeforeErr, 'HTTP 200 malformed JSON must NEVER navigate via location');

  // 8f. Pick a brand-new local folder -> CreateProject + router.navigate('/?project=<newId>') + Redux setLastSelectedProject
  dialogPickQueue.push('F:\\新建工作区');
  const navBefore = routerNavCalls.length;
  const openNewRes = await psApi.openFolderAsNewConversation();
  assert.equal(openNewRes.ok, true);
  assert.equal(openNewRes.created, true, 'Unknown local folder must trigger CreateProject');
  assert.equal(openNewRes.mode, 'router', 'Must use Fiber router.navigate for zero-reload transition');
  assert.equal(routerNavCalls.length, navBefore + 1);
  const navSearchOut = routerNavCalls[routerNavCalls.length - 1].search({ cascadeId: TEST_CID, project: 'proj-alpha' });
  assert.equal(navSearchOut.cascadeId, undefined, 'New conversation navigation must strip old cascadeId');
  assert.equal(navSearchOut.project, openNewRes.projectId, 'New conversation navigation must bind new projectId');
  assert.equal(psApi.isOpen(), false, 'Opening a new conversation must close popover');

  // 8f-2. Async rejected router.navigate() must be awaited, caught (zero unhandledRejection), and fall back to window.location.assign
  const origRouterNav = mockRouter.navigate;
  const locAssignBefore = locationAssignCalls.length;
  mockRouter.navigate = () => Promise.reject(new Error('async route rejection'));
  const navFallbackRes = await psApi.openNewConversationForProject('proj-beta');
  mockRouter.navigate = origRouterNav;
  assert.equal(navFallbackRes.ok, true);
  assert.equal(navFallbackRes.mode, 'location', 'Rejected router.navigate Promise must fall back to location.assign');
  assert.equal(locationAssignCalls.length, locAssignBefore + 1);
  assert.match(locationAssignCalls[locationAssignCalls.length - 1], /\?project=proj-beta$/);

  // 8g. Escape key closes popover cleanly
  psApi.open();
  assert.equal(psApi.isOpen(), true);
  win.dispatchEvent({ type: 'keydown', key: 'Escape', code: 'Escape', preventDefault: () => {}, stopPropagation: () => {} });
  assert.equal(psApi.isOpen(), false, 'Escape key must close project switcher popover');

  // 8h. Verify macOS setTitleBarOverlay guard vs Windows (and confirm Alt+L / Alt+W stay removed)
  assert.equal(
    titleBarOverlayCalls.length,
    0,
    'setWindowTitleBarColors must skip setTitleBarOverlay on macOS (MacIntel)'
  );
  currentPlatform = 'Win32';
  let altWPrevented = false;
  let altLPrevented = false;
  win.dispatchEvent({
    type: 'keydown',
    altKey: true,
    key: 'w',
    code: 'KeyW',
    preventDefault: () => {
      altWPrevented = true;
    }
  });
  win.dispatchEvent({
    type: 'keydown',
    altKey: true,
    key: 'l',
    code: 'KeyL',
    preventDefault: () => {
      altLPrevented = true;
    }
  });
  assert.equal(altWPrevented, false, 'Alt+W widescreen hotkey must stay removed');
  assert.equal(altLPrevented, false, 'Alt+L localization hotkey must stay removed');
  if (typeof bridgePrefsCb === 'function') {
    bridgePrefsCb({ revision: 9, global: { enabled: true, theme: 'native' } });
  }
  assert.ok(
    titleBarOverlayCalls.length > 0,
    'setWindowTitleBarColors must invoke setTitleBarOverlay when platform is Win32'
  );
  console.log(
    '  [PASS 8] 会话内工作项目与文件夹切换器（零遮挡内嵌/项目归属切换/文件夹增换删/选目录直开/Esc 关闭）及标题栏平台守卫通过'
  );

  // -------------------------------------------------------------------------
  // Verification 9: Option 3 Context Guard Chip in Mission HUD Top-Right (#agy-ctx-guard) & One-Click Handoff Filler
  // -------------------------------------------------------------------------
  // 9a. Option 3 mounts inside Mission HUD Shadow DOM top-right (zero footer footprint, never document.body, never position: fixed)
  const hudHost9 = doc.getElementById('agy-mission-hud-host');
  assert.ok(hudHost9 && hudHost9.shadowRoot, '#agy-mission-hud-host must be mounted for Option 3');
  assert.equal(doc.getElementById('agy-ctx-guard'), null, 'Option 3 must NOT mount #agy-ctx-guard inside composer footer');
  const guardChip = hudHost9.shadowRoot.getElementById('agy-ctx-guard');
  const guardText = hudHost9.shadowRoot.getElementById('agy-ctx-guard-text');
  const guardBtn = hudHost9.shadowRoot.getElementById('agy-ctx-guard-btn');
  const hudBox9 = hudHost9.shadowRoot.getElementById('m-box');
  const hudTop9 = hudHost9.shadowRoot.getElementById('m-top');
  assert.ok(guardChip && guardText && guardBtn, '#agy-ctx-guard chip, text and button must live in Mission HUD shadowRoot');
  assert.equal(guardChip.style.display, 'inline-flex', 'Option 3 guard chip must be visible in HUD top-right');
  assert.doesNotMatch(
    hudHost9.shadowRoot.innerHTML.slice(hudHost9.shadowRoot.innerHTML.indexOf('.ctx-guard')),
    /position\s*:\s*fixed/i,
    'Option 3 HUD guard CSS must never use position: fixed'
  );

  // 9b. Threshold colors & text for 499,999 (normal), 500,000 (amber), 650,000 (red) + compaction count (2 steep drops)
  const prevAsu = context.__asu;
  context.__asu = {
    [TEST_CID]: [{ update: { compactionInfo: { compactedAtStepIndices: [120, 410] } } }]
  };
  const setFiberTokens = (used) => {
    liveAgentState.trajectorySlice.stepsInSlice[1].metadata.modelUsage = {
      inputTokens: 1000,
      cacheReadTokens: used - 1000,
      outputTokens: 0,
      responseId: `req-${used}`
    };
    win.dispatchEvent({ type: 'resize' });
  };
  setFiberTokens(499999);
  assert.equal(guardChip.getAttribute('data-level'), 'normal', '499,999 tokens must stay normal');
  assert.match(guardText.textContent, /500K \/ 1000K · 压2/);

  setFiberTokens(500000);
  assert.equal(guardChip.getAttribute('data-level'), 'amber', '500,000 tokens must turn amber');

  setFiberTokens(650000);
  assert.equal(guardChip.getAttribute('data-level'), 'red', '650,000 tokens must turn red');
  assert.match(guardText.textContent, /650K \/ 1000K · 压2/);
  context.__asu = prevAsu;

  // 9c. Coexistence: official indicator & backup ring keep full uncluttered composer footer; clicking guard button never toggles HUD collapse
  const indInFooter = doc.createElement('button');
  indInFooter.setAttribute('data-testid', 'context-usage-indicator');
  indInFooter._rect = { left: 660, top: 684, right: 690, bottom: 708, width: 30, height: 24 };
  rightGroup.insertBefore(indInFooter, turboBtn);
  win.dispatchEvent({ type: 'resize' });
  assert.equal(guardChip.style.display, 'inline-flex', 'Option 3 guard chip must remain visible alongside official footer indicator');
  assert.equal(doc.getElementById('agy-ctx-guard'), null, 'Footer must stay completely free of #agy-ctx-guard');
  indInFooter.remove();

  ringPill._rect = { left: 0, top: 0, right: 92, bottom: 24, width: 92, height: 24 };
  win.dispatchEvent({ type: 'resize' });
  assert.equal(ringPill.style.display, 'inline-flex', 'Backup ring pill must enjoy uncluttered footer space in Option 3');

  // 9d. Click handoff button: fills textarea, protects non-empty draft via clipboard, NEVER auto-sends, NEVER collapses Mission HUD
  const copiedTexts = [];
  win.navigator.clipboard = {
    writeText: async (t) => {
      copiedTexts.push(t);
    }
  };

  // Case 1: textarea editor + HUD collapse-isolation check
  const mockTa = doc.createElement('textarea');
  mockTa.value = '';
  mockTa._rect = { left: 120, top: 610, right: 860, bottom: 670, width: 740, height: 60 };
  let taInputEvents = 0;
  let taKeydownEvents = 0;
  mockTa.addEventListener('input', () => { taInputEvents += 1; });
  mockTa.addEventListener('keydown', () => { taKeydownEvents += 1; });
  agentInputBox.insertBefore(mockTa, footerEl);

  const collapsedBeforeClick = hudBox9.classList.contains('collapsed');
  let stoppedProp = false;
  guardBtn.dispatchEvent({
    type: 'click',
    preventDefault: () => {},
    stopPropagation: () => { stoppedProp = true; }
  });
  assert.equal(stoppedProp, true, 'Guard button click must call stopPropagation to avoid toggling Mission HUD');
  // Even if an event targets guardBtn on #m-top directly, #m-top guard must refuse to collapse HUD
  hudTop9.dispatchEvent({ type: 'click', target: guardBtn, preventDefault: () => {}, stopPropagation: () => {} });
  assert.equal(hudBox9.classList.contains('collapsed'), collapsedBeforeClick, 'Clicking guard button must NEVER toggle Mission HUD collapse state');
  assert.match(mockTa.value, /存档换窗/, 'Textarea must be filled with handoff prompt');
  assert.equal(taInputEvents, 1, 'Textarea fill must dispatch input event');
  assert.equal(taKeydownEvents, 0, 'Handoff button must NEVER synthesize Enter/send keydown');

  // Case 2: Existing draft must NOT be overwritten -> falls back to clipboard
  mockTa.value = '主人正在打的半截草稿';
  guardBtn.dispatchEvent({ type: 'click', preventDefault: () => {}, stopPropagation: () => {} });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(mockTa.value, '主人正在打的半截草稿', 'Existing user draft must NOT be overwritten');
  assert.equal(copiedTexts.length, 1, 'Existing draft guard must copy handoff prompt to clipboard');
  assert.match(guardBtn.textContent, /已复制/, 'Button text must indicate clipboard fallback');

  // Case 2b: Rejected clipboard write must NOT claim 已复制
  win.navigator.clipboard = { writeText: async () => { throw new Error('clipboard denied'); } };
  guardBtn.dispatchEvent({ type: 'click', preventDefault: () => {}, stopPropagation: () => {} });
  await new Promise((r) => setTimeout(r, 10));
  assert.match(guardBtn.textContent, /复制失败/, 'Rejected clipboard must show 复制失败, not 已复制');

  // Case 2c: Partial single-line acceptance OR tail truncation by editor must fall back to clipboard (not falsely report filled)
  win.navigator.clipboard = { writeText: async (t) => { copiedTexts.push(t); } };
  mockTa.value = '';
  const truncateHandler = () => { mockTa.value = '请现在收尾并存档换窗：'; };
  mockTa.addEventListener('input', truncateHandler);
  guardBtn.dispatchEvent({ type: 'click', preventDefault: () => {}, stopPropagation: () => {} });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(copiedTexts.length, 2, 'Truncated single-line prompt must trigger clipboard fallback');
  mockTa.removeEventListener('input', truncateHandler);

  mockTa.value = '';
  const tailTruncHandler = () => {
    mockTa.value = mockTa.value.replace(/存档完成前不开新活。$/, '').trim();
  };
  mockTa.addEventListener('input', tailTruncHandler);
  guardBtn.dispatchEvent({ type: 'click', preventDefault: () => {}, stopPropagation: () => {} });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(copiedTexts.length, 3, 'Tail-truncated prompt (missing final clause) must trigger clipboard fallback');
  mockTa.removeEventListener('input', tailTruncHandler);
  mockTa.remove();

  // Case 2f: Fallback compaction count must honor final retryInfos usage and deduplicate repeated responseId
  const prevFetchMeta = bridgeMock.fetchGeneratorMetadata;
  bridgeMock.fetchGeneratorMetadata = async ({ generatorMetadataOffset }) => {
    if (generatorMetadataOffset === 0) {
      return {
        generatorMetadata: [
          {
            chatModel: {
              usage: { inputTokens: 1000, cacheReadTokens: 499000, outputTokens: 0, responseId: 'resp-A' }
            }
          },
          {
            chatModel: {
              usage: { inputTokens: 1000, cacheReadTokens: 99000, outputTokens: 0, responseId: 'resp-B-init' },
              retryInfos: [
                { usage: { inputTokens: 1000, cacheReadTokens: 509000, outputTokens: 0, responseId: 'resp-B-final' } }
              ]
            }
          },
          {
            chatModel: {
              usage: { inputTokens: 1000, cacheReadTokens: 99000, outputTokens: 0, responseId: 'resp-A' }
            }
          }
        ]
      };
    }
    return {};
  };
  const prevAsu2f = context.__asu;
  context.__asu = {};
  currentNowMs += 5000;
  doc.dispatchEvent({ type: 'visibilitychange' });
  await new Promise((r) => setTimeout(r, 25));
  win.dispatchEvent({ type: 'resize' });
  assert.match(
    guardText.textContent,
    /压0/,
    'Fallback compaction count must pick final retry usage and skip duplicate responseId (no false 压1)'
  );
  context.__asu = prevAsu2f;
  bridgeMock.fetchGeneratorMetadata = prevFetchMeta;

  // Case 2g: Pure chat session with zero task steps still keeps HUD top bar visible with Option 3 guard chip
  const savedSteps = liveAgentState.trajectorySlice.stepsInSlice;
  const savedTotalSteps = liveAgentState.trajectorySlice.totalStepsLength;
  const savedStorageCache = storageMap.get('agy.v3.llmMissionCache.v1');
  liveAgentState.trajectorySlice.stepsInSlice = [];
  liveAgentState.trajectorySlice.totalStepsLength = 0;
  win.dispatchEvent({ type: 'resize' });
  assert.equal(hudHost9.style.display, 'block', 'Option 3 must keep HUD top bar visible whenever token usage exists even without task steps');
  assert.equal(guardChip.style.display, 'inline-flex', 'Option 3 guard chip must stay visible when session has no task list');
  liveAgentState.trajectorySlice.stepsInSlice = savedSteps;
  liveAgentState.trajectorySlice.totalStepsLength = savedTotalSteps;
  if (savedStorageCache !== undefined) storageMap.set('agy.v3.llmMissionCache.v1', savedStorageCache);
  win.dispatchEvent({ type: 'resize' });

  // Case 3: contenteditable editor via execCommand('insertText'), including Lexical-style textContent that drops \n between blocks
  const mockCe = doc.createElement('div');
  mockCe.setAttribute('contenteditable', 'true');
  mockCe.textContent = '';
  mockCe._rect = { left: 120, top: 610, right: 860, bottom: 670, width: 740, height: 60 };
  agentInputBox.insertBefore(mockCe, footerEl);
  doc.execCommand = (cmd, _ui, val) => {
    if (cmd === 'insertText') {
      // Simulate real Lexical/ProseMirror contenteditable where paragraph blocks lose \n in textContent
      mockCe.textContent = String(val).replace(/\n+/g, ' ');
      return true;
    }
    return false;
  };
  const copiedBeforeCe = copiedTexts.length;
  guardBtn.dispatchEvent({ type: 'click', preventDefault: () => {}, stopPropagation: () => {} });
  await new Promise((r) => setTimeout(r, 10));
  assert.match(mockCe.textContent, /存档换窗/, 'ContentEditable must be filled via execCommand(insertText)');
  assert.equal(copiedTexts.length, copiedBeforeCe, 'Full Lexical contenteditable fill must NOT fall back to clipboard');
  assert.match(guardBtn.textContent, /已填入/, 'Successful fill must show 已填入 rather than 已复制');
  mockCe.remove();

  console.log('  [PASS 9] 方案三任务顶栏右上角上下文护航条 (#agy-ctx-guard) 零底栏占位、防误折叠与填词守卫 100% 通过');

  // 10a. Delayed showOpenDialog resolving AFTER dispose() must NEVER trigger ReadProject/UpdateProject/CreateProject
  let resolveDelayedDialog = null;
  const origShowOpen = win.dialog.showOpenDialog;
  win.dialog.showOpenDialog = () =>
    new Promise((resolve) => {
      resolveDelayedDialog = resolve;
    });
  const pendingAddPromise = psApi.addFolderToProject('proj-alpha');
  const writesBeforeDispose = fetchCalls.filter((c) => /\/(ReadProject|UpdateProject|CreateProject)$/.test(String(c.url))).length;

  // Cleanly dispose loader while dialog is pending and verify zero DOM residue & zero post-dispose writes
  win.__AGY_V3__.dispose();
  if (resolveDelayedDialog) resolveDelayedDialog('E:\\卸载后绝不应写入');
  const postDisposeAddRes = await pendingAddPromise;
  win.dialog.showOpenDialog = origShowOpen;
  assert.equal(postDisposeAddRes.ok, false, 'Pending addFolderToProject after dispose() must return ok=false');
  assert.equal(
    fetchCalls.filter((c) => /\/(ReadProject|UpdateProject|CreateProject)$/.test(String(c.url))).length,
    writesBeforeDispose,
    'dispose() during pending showOpenDialog must send ZERO post-dispose RPCs'
  );
  assert.equal(win.__AGY_V3__.isDisposed(), true, 'Loader must report disposed=true after dispose()');
  assert.equal(doc.getElementById('agy-mission-hud-host'), null, 'dispose() must cleanly remove #agy-mission-hud-host');
  assert.equal(doc.getElementById('agy-ctx-guard'), null, 'dispose() must leave zero #agy-ctx-guard residue');
  assert.equal(doc.getElementById('agy-project-switcher-btn'), null, 'dispose() must cleanly remove #agy-project-switcher-btn');
  assert.equal(doc.getElementById('agy-project-switcher-popover'), null, 'dispose() must cleanly remove #agy-project-switcher-popover');
  assert.equal(uiBtnText.nodeValue, '新建会话', 'Official UI text must remain intact after dispose()');
  console.log('  [PASS 10] Mode C 挂起、延迟目录框卸载防写入与无损清理 (dispose) 核验通过');
  console.log('\n✅ 全部 10 大项（含自建汉化退役、会话内项目/文件夹切换器、看门狗 10 项探针与方案三护航条）100% 通过！');
}

runVerification().catch((err) => {
  console.error('❌ 沙箱自验失败:', err);
  process.exit(1);
});
