import { createClient } from './github.js';
import * as S from './sync.js';
import { sanitize, toPlainText } from './richtext.js';
import { CATEGORIES, uid, esc, fmtRange, normMonth } from './util.js';
import { confirmBox, promptBox, toast, showMenu } from './ui.js';

const $ = (sel, el = document) => el.querySelector(sel);
const CFG_REPO = 'prep.repo';
const CFG_TOKEN = 'prep.token';
const ui = { filter: 'all', q: '', selected: null, tab: 'detail' }; // tab: detail | db | 版本 id

// 选了某个分类才出现的补充字段：[字段, 分类, 标签, 示例]
const EXTRAS = [['company', 'intern', '公司', '如：百度'], ['award', 'award', '奖项名称', '如：挑战杯校级金奖']];
const extrasOf = (d) => EXTRAS.filter(([field, cat]) => d.categories.includes(cat) && (d[field] || '').trim()).map(([field]) => d[field].trim());

const cur = () => (ui.selected ? S.store.records.get(ui.selected) : null);
const findBlock = (d, bid) => d.blocks.find((b) => b.id === bid);
const findVersion = (d, vid) => d.versions.find((v) => v.id === vid);

// ---------- 启动和登录 ----------

async function boot() {
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
  document.execCommand('defaultParagraphSeparator', false, 'p');
  wireGlobal();
  await S.loadLocal();
  renderAll();
  const repo = localStorage.getItem(CFG_REPO);
  const token = localStorage.getItem(CFG_TOKEN);
  if (repo && token) connect(repo, token);
  else showLogin();
}

function connect(repo, token) {
  S.setClient(createClient({ repo, token }));
  updateSync();
  S.pull();
}

function showLogin(message = '') {
  document.querySelector('.login-mask')?.remove();
  const mask = document.createElement('div');
  mask.className = 'login-mask';
  mask.innerHTML = `<form class="login" autocomplete="off">
      <h1 class="logo">prep<span>aration</span></h1>
      <p class="login-sub">连接你的 GitHub 私有数据仓库，电脑、手机、平板共用同一份数据。</p>
      <label>数据仓库<input name="repo" placeholder="你的用户名/preparation-data"></label>
      <label>访问密钥<input name="token" type="password" placeholder="github_pat_…"></label>
      <p class="login-err"></p>
      <button class="btn primary big" type="submit">连接</button>
      <a class="login-help" href="https://github.com/yyhg707/preparation#第一次使用" target="_blank" rel="noopener">第一次用？看这里：建数据仓库、获取访问密钥</a>
    </form>`;
  const form = $('form', mask);
  const err = $('.login-err', mask);
  err.textContent = message;
  form.elements.repo.value = localStorage.getItem(CFG_REPO) || '';
  document.body.appendChild(mask);
  form.elements[form.elements.repo.value ? 'token' : 'repo'].focus();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const repo = form.elements.repo.value.trim()
      .replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/+$/, '');
    const token = form.elements.token.value.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { err.textContent = '仓库格式是「用户名/仓库名」'; return; }
    if (!token) { err.textContent = '请填写访问密钥'; return; }
    const btn = $('button', form);
    btn.disabled = true;
    btn.textContent = '连接中…';
    err.textContent = '';
    try {
      const info = await createClient({ repo, token }).checkRepo();
      if (!info.private) throw new Error('这个仓库是公开的，任何人都能看到里面的内容。请先在 GitHub 上把它改成私有仓库。');
      const prev = localStorage.getItem(CFG_REPO);
      if (prev && prev !== repo) { await S.clearLocal(); ui.selected = null; renderAll(); }
      localStorage.setItem(CFG_REPO, repo);
      localStorage.setItem(CFG_TOKEN, token);
      mask.remove();
      connect(repo, token);
    } catch (e2) {
      err.textContent = e2.message;
      btn.disabled = false;
      btn.textContent = '连接';
    }
  });
}

function openSettings() {
  const mask = document.createElement('div');
  mask.className = 'modal-mask';
  mask.innerHTML = `<div class="modal">
      <h3>设置</h3>
      <p class="kv"><span>数据仓库</span><b class="repo"></b></p>
      <p class="kv"><span>事件数量</span><b>${S.store.records.size} 条</b></p>
      <div class="modal-actions col">
        <button class="btn" data-s="sync">立即同步</button>
        <button class="btn" data-s="relogin">更换仓库或密钥</button>
        <button class="btn danger" data-s="logout">退出登录</button>
        <button class="btn ghost" data-s="close">关闭</button>
      </div></div>`;
  $('.repo', mask).textContent = localStorage.getItem(CFG_REPO) || '未连接';
  $('#modal-root').appendChild(mask);
  mask.addEventListener('click', async (e) => {
    const s = e.target.closest('[data-s]')?.dataset.s;
    if (e.target !== mask && !s) return;
    mask.remove();
    if (s === 'sync') { await S.flushNow(); await S.pull(); }
    if (s === 'relogin') showLogin();
    if (s === 'logout') {
      const { dirty, conflicts } = S.summary();
      const warn = dirty + conflicts ? `还有 ${dirty + conflicts} 条修改没同步，退出后会丢失。` : '云端数据不受影响。';
      if (!(await confirmBox(`退出后会清空这台设备上的缓存。${warn}`, { ok: '退出登录' }))) return;
      localStorage.removeItem(CFG_TOKEN);
      await S.clearLocal();
      ui.selected = null;
      renderAll();
      showLogin();
    }
  });
}

// ---------- 全局事件 ----------

function wireGlobal() {
  $('#new').addEventListener('click', newEvent);
  $('#search').addEventListener('input', (e) => { ui.q = e.target.value.trim().toLowerCase(); renderList(); });
  $('#filters').addEventListener('click', (e) => {
    const f = e.target.closest('[data-f]');
    if (!f) return;
    ui.filter = f.dataset.f;
    renderFilters();
    renderList();
  });
  $('#list').addEventListener('click', (e) => {
    const item = e.target.closest('[data-id]');
    if (item) select(item.dataset.id);
  });
  $('#settings').addEventListener('click', openSettings);
  $('#sync-text').addEventListener('click', () => {
    if (S.store.authError) showLogin('访问密钥无效或已过期，请重新填写');
    else S.flushNow().then(S.pull);
  });

  const main = $('#main');
  main.addEventListener('click', onMainClick);
  main.addEventListener('input', (e) => {
    const { id, value } = e.target;
    if (id === 'title' || EXTRAS.some(([field]) => field === id)) S.update(ui.selected, (d) => { d[id] = value; });
  });
  main.addEventListener('change', (e) => {
    const { id } = e.target;
    if (id !== 'start' && id !== 'end') return;
    const v = normMonth(e.target.value);
    if (v === null) { toast('日期格式如 2025-09'); return; }
    S.update(ui.selected, (d) => { d[id] = v; });
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); S.flushNow(); }
  });
  document.addEventListener('selectionchange', updateToolbarState);
  window.addEventListener('online', () => S.pull());
  window.addEventListener('offline', updateSync);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') S.pull(); });
  setInterval(() => { if (document.visibilityState === 'visible') S.pull(); }, 120000);
  setInterval(updateSync, 30000);

  S.on((kind, id) => {
    if (kind === 'status') { updateSync(); return; }
    renderFilters();
    renderList();
    updateSync();
    if (id !== ui.selected) return;
    if (kind === 'removed') { ui.selected = null; renderMain(); }
    else if (kind === 'remote') renderMain();
    else renderConflict();
  });
}

// ---------- 侧栏 ----------

function shownRecords() {
  return [...S.store.records.values()]
    .filter((r) => r.sha || !S.isBlank(r.data) || r.data.id === ui.selected)
    .sort((a, b) => (b.data.start || '9999').localeCompare(a.data.start || '9999') || b.data.updatedAt - a.data.updatedAt);
}

const searchCache = new Map();
function haystack(d) {
  const hit = searchCache.get(d.id);
  if (hit && hit.at === d.updatedAt) return hit.text;
  const parts = [d.title, d.company, d.award, toPlainText(d.detail)];
  for (const v of d.versions) parts.push(v.name, v.role, toPlainText(v.html));
  for (const b of d.blocks) {
    if (b.type === 'text') parts.push(toPlainText(b.html));
    if (b.type === 'table') parts.push(b.rows.flat().join(' '));
  }
  const text = parts.join('\n').toLowerCase();
  searchCache.set(d.id, { at: d.updatedAt, text });
  return text;
}

function renderFilters() {
  const all = shownRecords();
  const count = (k) => (k === 'all' ? all.length : all.filter((r) => r.data.categories.includes(k)).length);
  $('#filters').innerHTML = [['all', '全部'], ...CATEGORIES]
    .map(([k, n]) => `<button class="f ${ui.filter === k ? 'on' : ''}" data-f="${k}">${n}<span class="n">${count(k)}</span></button>`)
    .join('');
}

const tagsHTML = (cats) =>
  CATEGORIES.filter(([k]) => cats.includes(k)).map(([k, n]) => `<span class="tag ${k}">${n}</span>`).join('');

function renderList() {
  const items = shownRecords().filter((r) =>
    (ui.filter === 'all' || r.data.categories.includes(ui.filter)) && (!ui.q || haystack(r.data).includes(ui.q)));
  $('#list').innerHTML = items.length
    ? items.map(({ data: d, dirty, conflict }) => {
      const range = [fmtRange(d.start, d.end), ...extrasOf(d).map(esc)].filter(Boolean).join(' · ');
      const flag = conflict ? '<span class="flag">冲突</span>' : dirty ? '<span class="udot" title="未同步"></span>' : '';
      return `<div class="item ${d.id === ui.selected ? 'on' : ''}" data-id="${d.id}">
          <div class="t"><span class="t-text">${esc(d.title.trim() || '未命名事件')}</span>${flag}</div>
          ${range ? `<div class="m">${range}</div>` : ''}
          ${d.categories.length ? `<div class="tags">${tagsHTML(d.categories)}</div>` : ''}
        </div>`;
    }).join('')
    : `<div class="list-empty">${S.store.records.size ? '没有符合条件的事件' : '还没有事件<br>点「+ 新建事件」开始记录'}</div>`;
}

const ago = (t) => {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return '刚刚';
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  return `${Math.floor(s / 86400)} 天前`;
};

function updateSync() {
  const st = S.store;
  const { dirty, conflicts } = S.summary();
  let cls = 'ok';
  let text;
  if (!st.client) { cls = 'off'; text = '未连接'; }
  else if (st.authError) { cls = 'err'; text = '密钥失效，点此重新登录'; }
  else if (!navigator.onLine) { cls = 'off'; text = dirty ? `离线 · ${dirty} 条修改存在本机` : '离线'; }
  else if (st.busy) { cls = 'busy'; text = '同步中…'; }
  else if (conflicts) { cls = 'err'; text = `${conflicts} 条有冲突`; }
  else if (st.error) { cls = 'err'; text = `同步失败：${st.error}`; }
  else if (dirty) { cls = 'busy'; text = `${dirty} 条待同步`; }
  else text = st.lastSync ? `已同步 · ${ago(st.lastSync)}` : '已连接';
  $('#sync-dot').className = `dot ${cls}`;
  const el = $('#sync-text');
  el.textContent = text;
  el.title = st.error || text;
}

function renderAll() {
  renderFilters();
  renderList();
  renderMain();
  updateSync();
}

// ---------- 事件 ----------

function dropIfBlank(id) {
  const r = S.store.records.get(id);
  if (r && !r.sha && S.isBlank(r.data)) S.removeLocal(id);
}

function select(id) {
  const prev = ui.selected;
  ui.selected = id;
  ui.tab = 'detail';
  if (prev && prev !== id) dropIfBlank(prev);
  renderAll();
  $('#main').scrollTop = 0;
}

function newEvent() {
  const now = Date.now();
  const d = {
    id: uid(), title: '', start: '', end: '', categories: ui.filter === 'all' ? [] : [ui.filter],
    detail: '', versions: [], blocks: [], createdAt: now, updatedAt: now,
  };
  S.createEvent(d);
  select(d.id);
  $('#title').focus();
}

function renderMain() {
  const main = $('#main');
  const rec = cur();
  document.body.classList.toggle('detail-open', !!rec);
  if (!rec) {
    main.innerHTML = `<div class="placeholder">
        <div class="ph-title">${S.store.records.size ? '选择左侧的事件' : '从第一件事开始'}</div>
        <p>每件事都有「详情」和「数据库」，还可以按投递方向加不同的描述版本。</p>
        <button class="btn primary" data-act="new">+ 新建事件</button></div>`;
    return;
  }
  const d = rec.data;
  if (ui.tab !== 'detail' && ui.tab !== 'db' && !findVersion(d, ui.tab)) ui.tab = 'detail';
  main.innerHTML = `
    <div class="conflict" id="conflict" hidden></div>
    <button class="back" data-act="back">‹ 全部事件</button>
    <div class="head">
      <div class="title-row">
        <input class="title-input" id="title" placeholder="未命名事件" maxlength="80">
        <button class="icon-btn" data-act="event-menu" title="更多">⋯</button>
      </div>
      <div class="meta">
        <span class="dates">
          <input class="month" id="start" type="month" title="开始时间">
          <span class="dash">–</span>
          <input class="month" id="end" type="month" title="结束时间（单个时间点可不填）">
          <button class="now ${d.end === 'now' ? 'on' : ''}" data-act="now">至今</button>
        </span>
        <span class="cats">${CATEGORIES.map(([k, n]) =>
          `<button class="cat ${k} ${d.categories.includes(k) ? 'on' : ''}" data-cat="${k}">${n}</button>`).join('')}</span>
      </div>
      <div class="extras">${EXTRAS.map(([field, cat, label, ph]) =>
        `<label class="extra" data-extra="${cat}"><span>${label}</span><input id="${field}" maxlength="60" placeholder="${ph}"></label>`).join('')}</div>
    </div>
    <div class="tabs" id="tabs">${tabsHTML(d)}</div>
    <div id="tab-body"></div>`;
  for (const [field] of EXTRAS) $(`#${field}`).value = d[field] || '';
  syncExtras(d);
  $('#title').value = d.title;
  $('#start').value = d.start;
  const end = $('#end');
  end.value = d.end === 'now' ? '' : d.end;
  end.disabled = d.end === 'now';
  renderConflict();
  renderTab();
}

// 勾了对应分类才显示；取消勾选只是隐藏，内容保留。
function syncExtras(d) {
  for (const el of document.querySelectorAll('[data-extra]')) el.hidden = !d.categories.includes(el.dataset.extra);
}

function renderConflict() {
  const rec = cur();
  const el = $('#conflict');
  if (!el || !rec) return;
  el.hidden = !rec.conflict;
  el.innerHTML = rec.conflict
    ? `<span>这条事件在别的设备上也改过，本机的修改还没同步上去。</span>
       <button class="btn small" data-act="use-remote">用云端版本</button>
       <button class="btn small" data-act="keep-mine">保留本机版本</button>`
    : '';
}

function tabsHTML(d) {
  const tab = (key, name, fixed) => `<button class="tab ${fixed ? 'fixed' : ''} ${ui.tab === key ? 'on' : ''}" data-tab="${key}">
      <span>${esc(name)}</span>${!fixed && ui.tab === key ? '<span class="tab-menu" data-act="ver-menu" title="版本操作">⋯</span>' : ''}</button>`;
  return tab('detail', '详情', true) + tab('db', '数据库', true)
    + d.versions.map((v) => tab(v.id, v.name, false)).join('')
    + '<button class="tab add" data-act="add-ver">+ 新版本</button>';
}

function switchTab(key) {
  ui.tab = key;
  $('#tabs').innerHTML = tabsHTML(cur().data);
  renderTab();
}

function renderTab() {
  const d = cur().data;
  const id = d.id;
  const body = $('#tab-body');
  body.innerHTML = '';
  if (ui.tab === 'detail') {
    body.appendChild(editorCard({
      html: d.detail,
      placeholder: '写下这件事的完整经过：背景、你做了什么、结果和数字、反思……',
      onChange: (h) => S.update(id, (x) => { x.detail = h; }),
    }));
  } else if (ui.tab === 'db') {
    renderDB();
  } else {
    const v = findVersion(d, ui.tab);
    const vid = v.id;
    body.appendChild(editorCard({
      role: v.role,
      onRole: (r) => S.update(id, (x) => { const t = findVersion(x, vid); if (t) t.role = r; }),
      html: v.html,
      placeholder: `按「${v.name}」的口径改写这件事`,
      onChange: (h) => S.update(id, (x) => { const t = findVersion(x, vid); if (t) t.html = h; }),
    }));
  }
}

// ---------- 富文本编辑器 ----------

const TOOLS = [
  ['h1', 'H1', '标题 1'], ['h2', 'H2', '标题 2'], ['p', '正文', '正文'], null,
  ['bold', '<b>B</b>', '加粗（Ctrl+B）'], ['italic', '<i>I</i>', '斜体（Ctrl+I）'], ['underline', '<u>U</u>', '下划线（Ctrl+U）'], null,
  ['ul', '• 列表', '无序列表'], ['ol', '1. 列表', '有序列表'], ['link', '链接', '插入链接'], ['clear', '清除格式', '清除格式'],
];

const toolbarHTML = (withCopy) =>
  TOOLS.map((t) => (t ? `<button class="tb" data-cmd="${t[0]}" title="${t[2]}" tabindex="-1">${t[1]}</button>` : '<span class="sep"></span>')).join('')
  + (withCopy ? '<span class="spacer"></span><button class="copy" data-copy tabindex="-1">复制纯文本</button>' : '');

function editorCard({ html, placeholder, onChange, role, onRole }) {
  const card = document.createElement('div');
  card.className = 'card';
  card.innerHTML = `${onRole ? '<div class="role"><label>角色</label><input class="role-input" maxlength="60" placeholder="你在这个版本里的角色，如：产品负责人"></div>' : ''}
    <div class="toolbar">${toolbarHTML(true)}</div>
    <div class="doc editor" contenteditable="true"></div>`;
  if (onRole) {
    const input = $('.role-input', card);
    input.value = role || '';
    input.addEventListener('input', () => onRole(input.value));
  }
  const ed = $('.editor', card);
  setupEditor(ed, html, placeholder, onChange);
  wireToolbar($('.toolbar', card), ed);
  return card;
}

function setupEditor(ed, html, placeholder, onChange) {
  ed.innerHTML = sanitize(html);
  ed.dataset.placeholder = placeholder;
  const syncEmpty = () => ed.classList.toggle('is-empty', !ed.textContent.trim() && !ed.querySelector('li'));
  syncEmpty();
  ed.addEventListener('input', () => { syncEmpty(); onChange(sanitize(ed.innerHTML)); });
  ed.addEventListener('paste', (e) => {
    if (!e.clipboardData) return;
    e.preventDefault();
    const html2 = e.clipboardData.getData('text/html');
    if (html2) document.execCommand('insertHTML', false, sanitize(html2));
    else document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
  });
  ed.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (a && (e.ctrlKey || e.metaKey)) window.open(a.href, '_blank', 'noopener');
  });
}

function wireToolbar(bar, ed) {
  // 按下工具栏按钮时不让编辑区失去选区
  const keep = (e) => { if (e.target.closest('[data-cmd], [data-copy]')) e.preventDefault(); };
  bar.addEventListener('mousedown', keep);
  bar.addEventListener('pointerdown', keep);
  bar.addEventListener('click', (e) => runTool(e, ed));
}

function selectionIn(ed) {
  const sel = getSelection();
  if (!sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  return ed.contains(r.commonAncestorContainer) ? r.cloneRange() : null;
}

function restore(range) {
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

async function runTool(e, ed) {
  if (e.target.closest('[data-copy]')) { copyText(toPlainText(ed.innerHTML)); return; }
  const btn = e.target.closest('[data-cmd]');
  if (!btn) return;
  const cmd = btn.dataset.cmd;
  let range = selectionIn(ed);
  if (!range) {
    ed.focus();
    range = document.createRange();
    range.selectNodeContents(ed);
    range.collapse(false);
    restore(range);
  }
  if (cmd === 'link') {
    const url = await promptBox('链接地址', 'https://', { ok: '插入' });
    ed.focus();
    restore(range);
    if (!url || url === 'https://') return;
    if (!/^(https?:|mailto:)/i.test(url)) { toast('链接要以 http:// 或 https:// 开头'); return; }
    if (range.collapsed) document.execCommand('insertHTML', false, `<a href="${esc(url)}">${esc(url)}</a>`);
    else document.execCommand('createLink', false, url);
  } else if (cmd === 'clear') {
    document.execCommand('removeFormat');
    document.execCommand('formatBlock', false, '<p>');
  } else if (cmd === 'h1' || cmd === 'h2' || cmd === 'p') {
    const now = (document.queryCommandValue('formatBlock') || '').toLowerCase();
    document.execCommand('formatBlock', false, `<${cmd === now ? 'p' : cmd}>`);
  } else if (cmd === 'ul') {
    document.execCommand('insertUnorderedList');
  } else if (cmd === 'ol') {
    document.execCommand('insertOrderedList');
  } else {
    document.execCommand(cmd);
  }
  updateToolbarState();
}

function updateToolbarState() {
  const sel = getSelection();
  if (!sel.rangeCount) return;
  const node = sel.anchorNode;
  const ed = (node && (node.nodeType === 1 ? node : node.parentElement))?.closest('.editor');
  const bar = ed?.closest('.block, .card')?.querySelector('.toolbar');
  if (!bar) return;
  const block = (document.queryCommandValue('formatBlock') || '').toLowerCase();
  for (const b of bar.querySelectorAll('[data-cmd]')) {
    const c = b.dataset.cmd;
    let on = false;
    if (c === 'bold' || c === 'italic' || c === 'underline') on = document.queryCommandState(c);
    else if (c === 'ul') on = document.queryCommandState('insertUnorderedList');
    else if (c === 'ol') on = document.queryCommandState('insertOrderedList');
    else if (c === 'h1' || c === 'h2') on = block === c;
    b.classList.toggle('on', on);
  }
}

async function copyText(text) {
  if (!text) { toast('没有内容可复制'); return; }
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast('已复制纯文本');
}

// ---------- 数据库 ----------

const BLOCK_NAMES = { text: '文字', images: '图片', table: '表格' };

function renderDB() {
  const d = cur().data;
  const body = $('#tab-body');
  body.innerHTML = `<div class="card db">
      <div class="blocks" id="blocks"></div>
      <div class="adder"><button class="ad" data-add="text">+ 文字</button><button class="ad" data-add="images">+ 图片</button><button class="ad" data-add="table">+ 表格</button></div>
    </div>`;
  const wrap = $('#blocks');
  if (!d.blocks.length) wrap.innerHTML = '<div class="blocks-empty">这里像随手记：截图、数据表、零散笔记都可以放进来。</div>';
  d.blocks.forEach((b, i) => wrap.appendChild(blockEl(d.id, b, i, d.blocks.length)));
}

function rerenderBlock(eid, bid) {
  if (ui.selected !== eid || ui.tab !== 'db') return;
  const d = cur().data;
  const i = d.blocks.findIndex((b) => b.id === bid);
  const old = document.querySelector(`[data-bid="${bid}"]`);
  if (old && i >= 0) old.replaceWith(blockEl(eid, d.blocks[i], i, d.blocks.length));
}

function blockEl(eid, b, index, total) {
  const el = document.createElement('div');
  el.className = `block ${b.type}`;
  el.dataset.bid = b.id;
  const tools = {
    text: `<span class="toolbar mini">${toolbarHTML(false)}</span>`,
    table: '<span class="ttools"><button data-tact="row+">+ 行</button><button data-tact="col+">+ 列</button><button data-tact="row-">删行</button><button data-tact="col-">删列</button></span>',
    images: '<span class="ttools"><button data-iact="add">+ 添加图片</button></span>',
  }[b.type];
  el.innerHTML = `<div class="block-bar">
      <span class="blabel">${BLOCK_NAMES[b.type]}</span>${tools}<span class="spacer"></span>
      <span class="bmove">
        <button data-bact="up" title="上移" ${index === 0 ? 'disabled' : ''}>↑</button>
        <button data-bact="down" title="下移" ${index === total - 1 ? 'disabled' : ''}>↓</button>
        ${b.type === 'images' ? '' : '<button data-bact="copy" title="复制纯文本">复制</button>'}
        <button data-bact="del" class="danger-t" title="删除这个区块">删除</button>
      </span></div>
    <div class="block-body"></div>`;
  const body = $('.block-body', el);
  if (b.type === 'text') {
    const ed = document.createElement('div');
    ed.className = 'note editor';
    ed.contentEditable = 'true';
    body.appendChild(ed);
    setupEditor(ed, b.html, '随手记点什么…', (h) => S.update(eid, (x) => { const t = findBlock(x, b.id); if (t) t.html = h; }));
    wireToolbar($('.toolbar', el), ed);
  } else if (b.type === 'table') {
    renderTable(eid, b, body);
  } else {
    renderImages(b, body);
  }
  return el;
}

function renderTable(eid, b, host) {
  host.innerHTML = `<div class="table-wrap"><table>${b.rows.map((row, r) => `<tr>${row.map((cell, c) => {
    const tag = r === 0 ? 'th' : 'td';
    return `<${tag} contenteditable="true" data-r="${r}" data-c="${c}">${esc(cell)}</${tag}>`;
  }).join('')}</tr>`).join('')}</table></div>`;
  const block = () => host.closest('.block');
  host.addEventListener('input', (e) => {
    const cell = e.target.closest('[data-r]');
    if (!cell) return;
    const r = +cell.dataset.r;
    const c = +cell.dataset.c;
    const v = cell.textContent;
    S.update(eid, (x) => { const t = findBlock(x, b.id); if (t && t.rows[r]) t.rows[r][c] = v; });
  });
  host.addEventListener('focusin', (e) => {
    const cell = e.target.closest('[data-r]');
    if (cell) block().dataset.focus = `${cell.dataset.r},${cell.dataset.c}`;
  });
  host.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    const cell = e.target.closest('[data-r]');
    const next = cell && host.querySelector(`[data-r="${+cell.dataset.r + 1}"][data-c="${cell.dataset.c}"]`);
    if (next) next.focus();
  });
  host.addEventListener('paste', (e) => {
    e.preventDefault();
    document.execCommand('insertText', false, (e.clipboardData?.getData('text/plain') || '').replace(/\s*\n\s*/g, ' '));
  });
}

async function tableAction(eid, bid, act, focus) {
  const b = findBlock(cur().data, bid);
  const [fr, fc] = (focus || '').split(',').map(Number);
  const cols = b.rows[0].length;
  const filled = (cells) => cells.some((c) => c.trim());
  if (act === 'row+') {
    const at = Number.isInteger(fr) ? fr + 1 : b.rows.length;
    S.update(eid, (x) => { findBlock(x, bid).rows.splice(at, 0, Array(cols).fill('')); });
  } else if (act === 'col+') {
    const at = Number.isInteger(fc) ? fc + 1 : cols;
    S.update(eid, (x) => { findBlock(x, bid).rows.forEach((row) => row.splice(at, 0, '')); });
  } else if (act === 'row-') {
    if (b.rows.length <= 2) { toast('至少保留表头和一行'); return; }
    const at = fr >= 1 ? fr : b.rows.length - 1;
    if (filled(b.rows[at]) && !(await confirmBox(`删除第 ${at} 行？`))) return;
    S.update(eid, (x) => { findBlock(x, bid).rows.splice(at, 1); });
  } else if (act === 'col-') {
    if (cols <= 1) { toast('至少保留一列'); return; }
    const at = Number.isInteger(fc) ? fc : cols - 1;
    if (filled(b.rows.map((row) => row[at])) && !(await confirmBox(`删除「${b.rows[0][at] || `第 ${at + 1} 列`}」这一列？`))) return;
    S.update(eid, (x) => { findBlock(x, bid).rows.forEach((row) => row.splice(at, 1)); });
  }
  rerenderBlock(eid, bid);
}

function renderImages(b, host) {
  host.innerHTML = `<div class="imgs">${b.items.map((it, i) => `<button class="thumb" data-img="${i}"><img alt=""></button>`).join('')}
    <button class="thumb add" data-iact="add">＋<span>添加图片</span></button></div>`;
  b.items.forEach((it, i) => {
    S.imageURL(it.path)
      .then((url) => { const img = host.querySelector(`[data-img="${i}"] img`); if (img && url) img.src = url; })
      .catch(() => host.querySelector(`[data-img="${i}"]`)?.classList.add('broken'));
  });
}

function pickImages(eid, bid) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.multiple = true;
  input.addEventListener('change', () => addImages(eid, bid, [...input.files]));
  input.click();
}

async function addImages(eid, bid, files) {
  for (const file of files.filter((f) => f.type.startsWith('image/'))) {
    const grid = document.querySelector(`[data-bid="${bid}"] .imgs`);
    const ph = document.createElement('div');
    ph.className = 'thumb uploading';
    ph.textContent = '上传中…';
    grid?.insertBefore(ph, grid.querySelector('.thumb.add'));
    try {
      const item = await S.uploadImage(eid, file);
      S.update(eid, (x) => { findBlock(x, bid)?.items.push(item); });
    } catch (e) {
      ph.remove();
      toast(e.message);
      return;
    }
    rerenderBlock(eid, bid);
  }
}

function openLightbox(eid, bid, start) {
  let i = start;
  const mask = document.createElement('div');
  mask.className = 'lightbox';
  mask.tabIndex = -1;
  mask.innerHTML = `<img alt="">
    <div class="lb-bar">
      <button class="btn" data-lb="prev">‹</button><span class="lb-n"></span><button class="btn" data-lb="next">›</button>
      <span class="spacer"></span>
      <button class="btn danger" data-lb="del">删除这张</button><button class="btn" data-lb="close">关闭</button>
    </div>`;
  const items = () => findBlock(cur().data, bid)?.items || [];
  const show = async () => {
    const list = items();
    if (!list.length) { close(); return; }
    i = (i + list.length) % list.length;
    $('.lb-n', mask).textContent = `${i + 1} / ${list.length}`;
    $('img', mask).src = (await S.imageURL(list[i].path).catch(() => '')) || '';
  };
  const onKey = (e) => {
    if (document.querySelector('.modal-mask')) return; // 确认框开着时按键归确认框
    if (e.key === 'Escape') act('close');
    if (e.key === 'ArrowLeft') act('prev');
    if (e.key === 'ArrowRight') act('next');
  };
  const close = () => { mask.remove(); document.removeEventListener('keydown', onKey); };
  const act = async (a) => {
    if (a === 'close') close();
    if (a === 'prev') { i -= 1; show(); }
    if (a === 'next') { i += 1; show(); }
    if (a === 'del') {
      const it = items()[i];
      if (!it || !(await confirmBox('删除这张图片？删除后无法恢复。'))) return;
      try {
        await S.deleteImage(it.path);
        S.update(eid, (x) => { const t = findBlock(x, bid); t.items = t.items.filter((y) => y.path !== it.path); });
        rerenderBlock(eid, bid);
        show();
      } catch (e) { toast(e.message); }
    }
  };
  mask.addEventListener('click', (e) => {
    const a = e.target.closest('[data-lb]')?.dataset.lb;
    if (a) act(a);
    else if (e.target === mask) close();
  });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(mask);
  mask.focus();
  show();
}

async function blockAction(eid, bid, act) {
  const d = cur().data;
  const i = d.blocks.findIndex((b) => b.id === bid);
  const b = d.blocks[i];
  if (act === 'up' || act === 'down') {
    const j = act === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= d.blocks.length) return;
    S.update(eid, (x) => { [x.blocks[i], x.blocks[j]] = [x.blocks[j], x.blocks[i]]; });
    renderDB();
  } else if (act === 'copy') {
    copyText(b.type === 'text' ? toPlainText(b.html) : b.rows.map((row) => row.join('\t')).join('\n'));
  } else if (act === 'del') {
    const msg = b.type === 'images' && b.items.length
      ? `删除这个图片区块和里面的 ${b.items.length} 张图片？删除后无法恢复。`
      : `删除这个${BLOCK_NAMES[b.type]}区块？删除后无法恢复。`;
    if (!(await confirmBox(msg))) return;
    if (b.type === 'images') {
      try {
        for (const it of [...b.items]) {
          await S.deleteImage(it.path);
          S.update(eid, (x) => { const t = findBlock(x, bid); t.items = t.items.filter((y) => y.path !== it.path); });
        }
      } catch (e) { toast(e.message); rerenderBlock(eid, bid); return; }
    }
    S.update(eid, (x) => { x.blocks = x.blocks.filter((y) => y.id !== bid); });
    renderDB();
  }
}

function addBlock(eid, type) {
  const b = { id: uid(), type };
  if (type === 'text') b.html = '';
  if (type === 'images') b.items = [];
  if (type === 'table') b.rows = [['数字', '说明', '来源', '记录日期'], ['', '', '', '']];
  S.update(eid, (x) => { x.blocks.push(b); });
  renderDB();
  const el = document.querySelector(`[data-bid="${b.id}"]`);
  el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  if (type === 'text') $('.editor', el)?.focus();
  if (type === 'table') $('td', el)?.focus();
  if (type === 'images') pickImages(eid, b.id);
}

// ---------- 主区点击 ----------

async function onMainClick(e) {
  const t = e.target;
  const actEl = t.closest('[data-act]');
  const act = actEl?.dataset.act;
  if (act === 'new') { newEvent(); return; }
  const rec = cur();
  if (!rec) return;
  const d = rec.data;
  const id = d.id;

  if (act === 'back') {
    ui.selected = null;
    dropIfBlank(id);
    renderAll();
    return;
  }
  if (act === 'now') {
    S.update(id, (x) => { x.end = x.end === 'now' ? '' : 'now'; });
    const end = $('#end');
    end.disabled = d.end === 'now';
    end.value = d.end === 'now' ? '' : d.end;
    actEl.classList.toggle('on', d.end === 'now');
    return;
  }
  if (act === 'event-menu') {
    showMenu(actEl, [['删除这个事件', () => deleteEvent(id), true]]);
    return;
  }
  if (act === 'use-remote') {
    if (await confirmBox('改用云端版本后，本机还没同步的修改会丢失。', { ok: '用云端版本' })) S.useRemote(id).catch((err) => toast(err.message));
    return;
  }
  if (act === 'keep-mine') {
    if (await confirmBox('保留本机版本会覆盖别的设备上的修改。', { ok: '保留本机版本' })) S.keepMine(id).catch((err) => toast(err.message));
    return;
  }
  if (act === 'add-ver') { addVersion(id); return; }
  if (act === 'ver-menu') { versionMenu(actEl, id, ui.tab); return; }

  const cat = t.closest('[data-cat]');
  if (cat) {
    const k = cat.dataset.cat;
    S.update(id, (x) => {
      const set = new Set(x.categories);
      if (set.has(k)) set.delete(k); else set.add(k);
      x.categories = CATEGORIES.map(([c]) => c).filter((c) => set.has(c));
    });
    cat.classList.toggle('on', d.categories.includes(k));
    syncExtras(d);
    return;
  }
  const tab = t.closest('[data-tab]');
  if (tab) { if (tab.dataset.tab !== ui.tab) switchTab(tab.dataset.tab); return; }

  const add = t.closest('[data-add]');
  if (add) { addBlock(id, add.dataset.add); return; }

  const blockNode = t.closest('[data-bid]');
  if (!blockNode) return;
  const bid = blockNode.dataset.bid;
  const bact = t.closest('[data-bact]');
  if (bact) { blockAction(id, bid, bact.dataset.bact); return; }
  const tact = t.closest('[data-tact]');
  if (tact) { tableAction(id, bid, tact.dataset.tact, blockNode.dataset.focus); return; }
  if (t.closest('[data-iact]')) { pickImages(id, bid); return; }
  const img = t.closest('[data-img]');
  if (img && !img.classList.contains('broken')) openLightbox(id, bid, +img.dataset.img);
}

async function deleteEvent(id) {
  const d = S.store.records.get(id)?.data;
  if (!d) return;
  const name = d.title.trim() || '未命名事件';
  if (!(await confirmBox(`删除「${name}」？详情、所有版本和数据库里的截图都会一起删除，无法恢复。`))) return;
  try {
    await S.removeEvent(id);
    toast('已删除');
  } catch (e) {
    toast(e.message);
  }
}

async function addVersion(id) {
  const name = await promptBox('新版本的名称', '', { ok: '添加', placeholder: '如：产品版、咨询版、英文版' });
  if (!name) return;
  const v = { id: uid(), name, role: '', html: '' };
  S.update(id, (x) => { x.versions.push(v); });
  switchTab(v.id);
}

function versionMenu(anchor, id, vid) {
  const list = cur().data.versions;
  const i = list.findIndex((v) => v.id === vid);
  const move = (j) => {
    S.update(id, (x) => { const [v] = x.versions.splice(i, 1); x.versions.splice(j, 0, v); });
    $('#tabs').innerHTML = tabsHTML(cur().data);
  };
  showMenu(anchor, [
    ['重命名', async () => {
      const name = await promptBox('版本名称', list[i].name, { ok: '保存' });
      if (!name) return;
      S.update(id, (x) => { findVersion(x, vid).name = name; });
      switchTab(vid);
    }],
    ['向左移', () => move(i - 1), false, i === 0],
    ['向右移', () => move(i + 1), false, i === list.length - 1],
    ['删除这个版本', async () => {
      if (!(await confirmBox(`删除「${list[i].name}」？这个版本里的角色和内容都会删除。`))) return;
      S.update(id, (x) => { x.versions = x.versions.filter((v) => v.id !== vid); });
      switchTab('detail');
    }, true],
  ]);
}

boot();
