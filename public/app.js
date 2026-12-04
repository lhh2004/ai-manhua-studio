'use strict';

// 找不到元素时的安全占位：所有常见操作静默 no-op，避免 TypeError 连锁崩掉整个应用
const SAFE_NULL = new Proxy({}, {
  get(t, k) {
    if (k === 'classList') return { add(){}, remove(){}, toggle(){}, contains(){ return false; }, replace(){ return false; } };
    if (k === 'dataset') return {};
    if (k === 'style') return {};
    // 返回 null/空数组/空字符串的 getter
    if (k === 'querySelector' || k === 'getContext' || k === 'closest' || k === 'matches'
        || k === 'getBoundingClientRect' || k === 'getClientRects' || k === 'getClientRect'
        || k === 'insertBefore' || k === 'replaceChild' || k === 'setAttribute'
        || k === 'getAttribute' || k === 'hasAttribute' || k === 'removeAttribute'
        || k === 'append' || k === 'prepend' || k === 'before' || k === 'after') return () => null;
    if (k === 'querySelectorAll' || k === 'getElementsByTagName' || k === 'getElementsByClassName'
        || k === 'getElementsByTagNameNS') return () => [];
    // 返回 undefined/true 的方法
    if (k === 'addEventListener' || k === 'removeEventListener'
        || k === 'appendChild' || k === 'insertAdjacentHTML' || k === 'insertAdjacentElement'
        || k === 'insertAdjacentText' || k === 'remove' || k === 'scrollIntoView'
        || k === 'scrollTo' || k === 'blur' || k === 'focus' || k === 'click'
        || k === 'preventDefault' || k === 'stopPropagation' || k === 'stopImmediatePropagation'
        || k === 'normalize' || k === 'cloneNode' || k === 'contains') return () => {};
    // 值类型属性的默认值
    if (k === 'value' || k === 'textContent' || k === 'innerHTML' || k === 'outerHTML'
        || k === 'innerText' || k === 'outerText'
        || k === 'href' || k === 'src' || k === 'placeholder' || k === 'title' || k === 'dir'
        || k === 'alt' || k === 'data' || k === 'method' || k === 'action' || k === 'target'
        || k === 'id' || k === 'className' || k === 'tagName' || k === 'nodeName') return '';
    if (k === 'checked' || k === 'disabled' || k === 'readOnly' || k === 'hidden'
        || k === 'required' || k === 'multiple' || k === 'selected' || k === 'autofocus'
        || k === 'isContentEditable') return false;
    if (k === 'width' || k === 'height' || k === 'offsetWidth' || k === 'offsetHeight'
        || k === 'clientWidth' || k === 'clientHeight' || k === 'scrollWidth' || k === 'scrollHeight'
        || k === 'offsetTop' || k === 'offsetLeft' || k === 'clientTop' || k === 'clientLeft'
        || k === 'scrollTop' || k === 'scrollLeft') return 0;
    if (k === 'children' || k === 'options' || k === 'attributes' || k === 'childNodes') return [];
    if (k === 'form' || k === 'parentElement' || k === 'parentNode' || k === 'nextElementSibling'
        || k === 'previousElementSibling' || k === 'firstElementChild' || k === 'lastElementChild') return null;
    return undefined;
  },
  set(t, k, v) { return true; },
});

const $ = (s) => document.querySelector(s) || SAFE_NULL;
const $$ = (s) => Array.from(document.querySelectorAll(s));
const state = { projects: [], current: null, settings: null, health: null, jobs: [] };

async function api(method, url, body) {
  const opt = { method, headers: {} };
  if (body !== undefined) {
    opt.headers['Content-Type'] = 'application/json';
    opt.body = JSON.stringify(body);
  }
  const res = await fetch(url, opt);
  let json;
  try { json = await res.json(); } catch { throw new Error('服务器返回异常'); }
  if (!json.ok) throw new Error(json.error || '请求失败');
  return json;
}
const get = (u, b) => api('GET', u, b);
const post = (u, b) => api('POST', u, b);

function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = msg;
  $('#toastRoot').appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

function fmtSize(n) {
  if (!n) return '';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0; let v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(1)} ${u[i]}`;
}
function fmtTime(s) {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
}
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function closeModal() { $('#modalRoot').innerHTML = ''; }

function openModal(title, nodeBuilder) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-mask';
  wrap.innerHTML = `<div class="modal"><header><div>${esc(title)}</div><div class="spacer"></div>
    <button class="sm" data-close>关闭</button></header><div class="content"></div></div>`;
  wrap.querySelector('[data-close]').onclick = closeModal;
  wrap.addEventListener('click', (e) => { if (e.target === wrap) closeModal(); });
  nodeBuilder(wrap.querySelector('.content'), wrap);
  $('#modalRoot').innerHTML = '';
  $('#modalRoot').appendChild(wrap);
}

function openBrowse(title, { pickDir = false, start = '', filter = null, onPick }) {
  let cur = start;
  const build = async (root) => {
    root.innerHTML = '<div class="hint">加载中…</div>';
    const data = await get('/api/browse?path=' + encodeURIComponent(cur || ''));
    const box = document.createElement('div');
    const bar = document.createElement('div');
    bar.className = 'row';
    bar.innerHTML = `<input type="text" class="grow mono" value="${esc(data.path || '')}" />
      <button class="sm" data-up>上一级</button>
      <button class="sm primary" data-here>选择此目录</button>`;
    bar.querySelector('input').readOnly = true;
    if (cur) {
      bar.querySelector('[data-up]').onclick = () => { cur = data.parent || ''; build(root); };
      bar.querySelector('[data-here]').onclick = () => { onPick(cur); closeModal(); };
    } else {
      bar.querySelector('[data-up]').style.display = 'none';
      bar.querySelector('[data-here]').style.display = 'none';
    }
    box.appendChild(bar);
    const list = document.createElement('div');
    list.style.marginTop = '10px';
    if (!data.entries.length) list.innerHTML = '<div class="empty">（空）</div>';
    for (const e of data.entries) {
      if (filter && !e.dir && !filter(e.name)) continue;
      const item = document.createElement('div');
      item.className = 'browse-item';
      item.innerHTML = `<div class="nm">${esc(e.name)}</div><div class="ty">${e.dir ? '文件夹' : ''}</div>`;
      item.onclick = () => {
        if (e.dir) { cur = e.path; build(root); return; }
        if (pickDir) return;
        onPick(e.path); closeModal();
      };
      list.appendChild(item);
    }
    box.appendChild(list);
    root.innerHTML = '';
    root.appendChild(box);
  };
  openModal(title, (root) => build(root));
}

async function init() {
  wireNav();
  await loadHealth();
  await loadSettingsIntoUI();
  await renderApisPage();
  await loadProjects();
  wireGlobalButtons();
  wireWb();
  renderWbPage();
  applyHashPage();
}

function wireNav() {
  $$('.nav-item').forEach((it) => {
    if (!it.title) it.title = it.textContent.trim().replace(/\s+/g, ' ');
    it.onclick = () => goPage(it.dataset.page);
  });
}

function applyHashPage() {
  const p = (location.hash || '').replace('#', '').split('?')[0];
  if (p && document.getElementById('page-' + p)) goPage(p);
}

const STUDIO_MODES = {
  auto: { label: '开始生成', hint: '整条流水线：切分 → 角色 → 提示词 → 配图 → 配音 → 视频 → 渲染（会跳转到一键成片页，确认后点按钮才花钱）', page: 'flow' },
  video: { label: '去生成视频', hint: '视频按镜生成，进入分镜配图页可逐镜重出、单镜替换', page: 'image' },
  image: { label: '去生成配图', hint: '配图支持逐镜重出与 2K 晋级，先看脸再放量', page: 'image' },
  script: { label: '去写剧本', hint: '按目标字数自动切分镜头，切完再来生成', page: 'script' },
};
let stMode = 'auto';

function ensurePreview(slotId) {
  const host = $('#' + slotId);
  if (!host || host.dataset.ready) return host;
  host.dataset.ready = '1';
  host.innerHTML = `
    <div class="pv">
      <div class="pv-head"><b>画面预览</b><span class="hint" data-pv="hint">分镜图和视频生成后会出现在这里</span></div>
      <div class="pv-body">
        <div class="pv-video" data-pv="video"><div class="empty">还没有视频，生成后在这里播放</div></div>
        <div class="pv-shots" data-pv="shots"></div>
      </div>
    </div>`;
  return host;
}

async function updatePreview(slotId) {
  const host = ensurePreview(slotId);
  if (!host) return;
  const p = state.current;
  const videoBox = host.querySelector('[data-pv="video"]');
  const shotsBox = host.querySelector('[data-pv="shots"]');
  const hint = host.querySelector('[data-pv="hint"]');
  if (!p) {
    videoBox.innerHTML = '<div class="empty">先选一个项目</div>';
    shotsBox.innerHTML = '';
    return;
  }
  if (host.dataset.pid !== p.id) {
    host.dataset.pid = p.id;
    host.dataset.selected = '';
    host.dataset.src = '';
  }
  const shots = p.shots || [];
  const imgCount = shots.filter((s) => s.image || s.draftImage).length;
  const vidCount = shots.filter((s) => s.video).length;
  hint.textContent = `${p.name} · 分镜图 ${imgCount}/${shots.length} · 视频 ${vidCount}/${shots.length} · 每 6 秒自动刷新`;

  let output = '';
  try {
    const jr = await get('/api/jobs');
    const job = (jr.jobs || []).slice().reverse()
      .find((j) => j.status === 'done' && j.output && j.projectId === p.id);
    output = job ? job.output : '';
  } catch (e) { /* 任务列表拿不到就只显示分镜视频 */ }

  const lastShotVid = shots.slice().reverse().find((s) => s.video);
  const picked = host.dataset.selected || '';
  const src = picked || output || (lastShotVid ? lastShotVid.video : '');
  const caption = picked ? '分镜预览' : (output ? '成片预览' : (src ? '分镜预览（还没合成整集）' : ''));
  const outHtml = output ? `<div class="pv-outpath"><span class="pv-path-k">成片</span><code class="pv-path-v" title="${esc(output)}">${esc(output)}</code><button class="pv-path-copy" data-copy="${esc(output)}">复制</button></div>` : '';
  if (src && host.dataset.src !== src) {
    host.dataset.src = src;
    videoBox.innerHTML = `<video src="/api/file?path=${encodeURIComponent(src)}" controls preload="metadata" playsinline></video>
      <div class="pv-vcap">${caption} · 点右侧分镜可单镜播放</div>${outHtml}`;
  } else if (!src) {
    host.dataset.src = '';
    videoBox.innerHTML = '<div class="empty">还没有视频，生成后在这里播放</div>';
  } else {
    const cap = videoBox.querySelector('.pv-vcap');
    if (cap) cap.textContent = `${caption} · 点右侧分镜可单镜播放`;
    let op = videoBox.querySelector('.pv-outpath');
    if (output) {
      if (op) { op.querySelector('.pv-path-v').textContent = output; op.querySelector('.pv-path-copy').dataset.copy = output; }
      else videoBox.insertAdjacentHTML('beforeend', outHtml);
    } else if (op) { op.remove(); }
  }
  videoBox.querySelectorAll('.pv-path-copy').forEach((btn) => {
    btn.onclick = (e) => { e.stopPropagation(); const v = btn.dataset.copy; copyText(v, v.slice(-24)); };
  });

  shotsBox.innerHTML = shots.map((s) => {
    const img = s.image || s.draftImage;
    const on = picked && s.video && picked === s.video;
    const rows = [];
    if (img) rows.push(['图', img]);
    if (s.audio) rows.push(['音', s.audio]);
    if (s.video) rows.push(['视', s.video]);
    if (s.lipVideo) rows.push(['唇', s.lipVideo]);
    const pathsHtml = rows.length ? `<div class="pv-paths">` + rows.map(([k, v]) =>
      `<div class="pv-path"><span class="pv-path-k">${k}</span><code class="pv-path-v" title="${esc(v)}">${esc(v)}</code><button class="pv-path-copy" data-copy="${esc(v)}">复制</button></div>`
    ).join('') + `</div>` : '';
    const durNum = Number(s.duration);
    const durBadge = durNum > 0 ? `<span class="pv-badge pv-badge-dur">${durNum.toFixed(1).replace(/\.0$/, '')}s</span>` : '';
    const typeBadge = s.shotType ? `<span class="pv-badge pv-badge-type">${esc(s.shotType)}</span>` : '';
    const metaBits = [s.camera, s.emotion].filter(Boolean);
    const metaHtml = metaBits.length
      ? `<div class="pv-meta">${metaBits.map((t) => `<span>${esc(t)}</span>`).join('<b>·</b>')}</div>`
      : '';
    const readyCount = rows.length;
    return `<div class="pv-shot${on ? ' pv-on' : ''}" data-v="${s.video ? esc(s.video) : ''}">
      <div class="pv-thumb">
        ${img ? `<img src="/api/file?path=${encodeURIComponent(img)}&thumb=1" loading="lazy" />` : '<div class="pv-ph">待生成</div>'}
        <div class="pv-idx">镜 ${s.index}</div>
        ${durBadge}
        ${typeBadge}
        ${s.video ? '<span class="pv-play">视频</span>' : (readyCount ? `<span class="pv-dot pv-dot-${readyCount >= 4 ? 'ok' : 'mid'}">${readyCount}</span>` : '')}
      </div>
      ${metaHtml}
      ${pathsHtml}
    </div>`;
  }).join('') || '<div class="empty">还没有分镜，先去「0 一键成片」贴正文</div>';
  shotsBox.querySelectorAll('.pv-shot').forEach((el) => {
    el.onclick = () => {
      const v = el.dataset.v;
      if (!v) { toast('这一镜还没有视频', 'err'); return; }
      host.dataset.selected = v;
      updatePreview(slotId);
    };
  });
  shotsBox.querySelectorAll('.pv-path-copy').forEach((btn) => {
    btn.onclick = (e) => { e.stopPropagation(); const v = btn.dataset.copy; copyText(v, v.slice(-24)); };
  });
}

let pvTimer = null;
function startPreviewLoop(slotId) {
  ensurePreview(slotId);
  if (pvTimer) clearInterval(pvTimer);
  const tick = async () => {
    if (state.current) {
      try {
        const r = await get('/api/projects/' + state.current.id);
        state.current = r.project;
      } catch (e) { /* 刷新失败保留旧画面 */ }
    }
    updatePreview(slotId);
  };
  tick();
  // 所有 section 同屏显示，不再需要检查 active page
  pvTimer = setInterval(tick, 6000);
}



let wbBusy = false;

/* ================= 工作台「创作片场」 ================= */
let wbMode = 'one';              // one | image | video | voice
let wbOpts = null;               // 延迟初始化（PREFS 在模块后部定义）
const WB_CHIP_GROUPS = [
  { key: 'count', label: '每镜图数', type: 'single', options: [
    { val: 1, text: '1 张' }, { val: 2, text: '2 张' }, { val: 4, text: '4 张' }, { val: 5, text: '5 张' } ] },
  { key: 'genre', label: '画风', type: 'single', options: [
    { val: 'auto', text: '自动' }, { val: '古装', text: '古装' }, { val: '现代', text: '现代' },
    { val: '科幻赛博末世', text: '科幻' }, { val: '悬疑', text: '悬疑' }, { val: '都市甜宠', text: '甜宠' } ] },
  { key: 'tts', label: '配音', type: 'toggle' },
  { key: 'lip', label: '口型', type: 'toggle' },
  { key: 'force', label: '覆盖', type: 'toggle' },
];
const WB_MODE_GO = { one: '一键出片', image: '开始配图', video: '生成视频', voice: '生成配音口型' };

function initWbOpts() {
  if (wbOpts) return;
  wbOpts = Object.assign({ count: 4, genre: 'auto', tts: true, lip: false, force: false },
    PREFS.get('wbOpts', {}));
}
function saveWbOpts() { PREFS.set('wbOpts', wbOpts); }

function paintWbChips() {
  const box = $('#wbChips');
  if (!box || !wbOpts) return;
  box.innerHTML = WB_CHIP_GROUPS.map((g) => {
    if (g.type === 'single') {
      return `<div class="wb-chip-group"><span class="wb-chip-label">${esc(g.label)}</span>` +
        g.options.map((o) => `<button class="wb-chip${String(wbOpts[g.key]) === String(o.val) ? ' active' : ''}" data-chip="${g.key}" data-val="${esc(o.val)}">${esc(o.text)}</button>`).join('') +
        `</div>`;
    }
    const on = !!wbOpts[g.key];
    const label = g.key === 'tts' ? (on ? '配音 开' : '配音 关')
      : g.key === 'lip' ? (on ? '口型 开' : '口型 关')
      : (on ? '覆盖重出 开' : '覆盖重出 关');
    return `<div class="wb-chip-group"><span class="wb-chip-label">${esc(g.label)}</span>` +
      `<button class="wb-chip${on ? ' active' : ''}" data-chip="${g.key}" data-val="toggle">${esc(label)}</button></div>`;
  }).join('');
  box.querySelectorAll('.wb-chip').forEach((b) => {
    b.onclick = () => onWbChip(b.dataset.chip, b.dataset.val);
  });
}

async function onWbChip(key, val) {
  const g = WB_CHIP_GROUPS.find((x) => x.key === key);
  if (!g || !wbOpts) return;
  if (g.type === 'single') {
    wbOpts[key] = /^\d+$/.test(val) ? Number(val) : val;
  } else {
    wbOpts[key] = !wbOpts[key];
  }
  saveWbOpts();
  paintWbChips();
  const p = state.current;
  if (!p) return;
  try {
    if (key === 'genre' && wbOpts.genre !== 'auto') {
      await post('/api/projects/' + p.id + '/config', { style: { genre: wbOpts.genre } });
      wbLog(`画风已设为「${wbOpts.genre}」，下次配图生效`, 'ok');
    } else if (key === 'lip') {
      await post('/api/projects/' + p.id + '/config', { render: { lipsync: !!wbOpts.lip } });
      wbLog(wbOpts.lip ? '口型已开启，渲染将使用对口型视频' : '口型已关闭', 'ok');
    }
    state.current = (await get('/api/projects/' + p.id)).project;
    paintWbRefs();
    paintWbSteps();
  } catch (e) { wbLog('参数保存失败：' + e.message, 'err'); }
}

function paintWbRefs() {
  const set = (id, text, ok) => {
    const el = $('#' + id);
    if (!el) return;
    el.textContent = text;
    const ref = el.closest('.wb-ref');
    if (ref) ref.classList.toggle('ok', !!ok);
  };
  const p = state.current;
  if (!p) {
    set('wbRefTxt', '未贴入'); set('wbRefImg', '未生成'); set('wbRefAud', '未生成');
    set('wbRefLip', wbOpts?.lip ? '已开启（待生成）' : '未开启', wbOpts?.lip);
    return;
  }
  const shots = p.shots || [];
  const raw = p.script?.raw || '';
  const imgDone = shots.filter((s) => (s.images || []).length || s.image).length;
  const audDone = shots.filter((s) => s.audio).length;
  const lipDone = shots.filter((s) => s.lipVideo).length;
  set('wbRefTxt', raw.length ? `${raw.length} 字` : '未贴入', raw.length);
  set('wbRefImg', shots.length ? `${imgDone}/${shots.length} 镜` : '未生成', imgDone);
  set('wbRefAud', shots.length ? `${audDone}/${shots.length} 镜` : '未生成', audDone);
  set('wbRefLip', lipDone ? `${lipDone}/${shots.length} 镜` : (wbOpts?.lip ? '已开启（待生成）' : '未开启'), lipDone || wbOpts?.lip);
}

/* ---- 引导步骤条 + 产物路径（上一步完成后通知下一步） ---- */
const WB_STEPS = [
  { key: 'script', label: '贴正文切镜', hint: '把正文贴进文本框，点「保存并切镜」生成分镜' },
  { key: 'images', label: '补配图',     hint: '点「补配图」为每一镜生成画面（芯片可选每镜张数）' },
  { key: 'tts',    label: '做配音',     hint: '点「做配音」生成旁白与环境音' },
  { key: 'lip',    label: '对口型',     hint: '点「对口型」让画面嘴型对齐配音（芯片可开关）', optional: true },
  { key: 'render', label: '合成成片',   hint: '点「合成成片」导出最终视频' },
];
function wbStepDone(p, key) {
  const shots = (p && p.shots) || [];
  const n = shots.length;
  if (!n) return key === 'render' ? !!($('#wbVideo') && $('#wbVideo').dataset.src) : false;
  if (key === 'script') return n > 0;
  if (key === 'images') return shots.filter((s) => (s.images || []).length || s.image).length >= n;
  if (key === 'tts')    return shots.filter((s) => s.audio).length >= n;
  if (key === 'lip')    return shots.filter((s) => s.lipVideo).length >= n;
  if (key === 'render') return !!($('#wbVideo') && $('#wbVideo').dataset.src);
  return false;
}
function paintWbSteps() {
  const bar = $('#wbSteps');
  const hint = $('#wbNextHint');
  if (!bar) return;
  const p = state.current;
  const done = {};
  WB_STEPS.forEach((s) => { done[s.key] = wbStepDone(p, s.key); });
  if (wbOpts && !wbOpts.lip) done.lip = true;   // 口型芯片关闭 → 视为可选跳过
  const nextKey = WB_STEPS.find((s) => !done[s.key])?.key || 'done';
  bar.innerHTML = WB_STEPS.map((s, i) => {
    const isDone = done[s.key], isNext = s.key === nextKey;
    const cls = ['wb-step-pill', isDone ? 'done' : '', isNext ? 'next' : '', s.optional ? 'opt' : ''].filter(Boolean).join(' ');
    return `<div class="${cls}" data-step="${s.key}" title="${esc(s.hint)}">
      <span class="wb-step-num">${isDone ? '✓' : (i + 1)}</span>
      <span class="wb-step-label">${esc(s.label)}${s.optional ? '（可选）' : ''}</span>
    </div>`;
  }).join('<span class="wb-step-link"></span>');
  bar.querySelectorAll('.wb-step-pill').forEach((el) => {
    el.onclick = () => {
      const map = { images: '#wbImages', tts: '#wbTts', lip: '#wbLip', render: '#wbRender' };
      const btn = map[el.dataset.step] ? document.querySelector(map[el.dataset.step]) : null;
      if (btn) { btn.scrollIntoView({ behavior: 'smooth', block: 'center' }); btn.focus(); }
    };
  });
  if (!hint) return;
  if (!p) hint.innerHTML = '先新建或选择一个项目，然后把正文贴入文本框';
  else if (wbBusy) hint.innerHTML = '正在执行当前步骤，完成后会自动提示下一步…';
  else if (nextKey === 'done') hint.innerHTML = '全部完成！下方可看成片，或点「逐镜精修」微调';
  else {
    const st = WB_STEPS.find((s) => s.key === nextKey);
    hint.innerHTML = `下一步：<b>${esc(st.label)}</b> — ${esc(st.hint)}`;
  }
}
function paintWbPaths() {
  const box = $('#wbPaths');
  if (!box) return;
  const paths = (state.current && state.current.paths) || {};
  const finalPath = ($('#wbVideo') && $('#wbVideo').dataset.src) || '';
  const set = (key, val) => {
    const code = box.querySelector(`.wb-path-v[data-path="${key}"]`);
    if (code) code.textContent = val || (key === 'final' ? '未生成' : '—');
  };
  set('images', paths.images);
  set('audio', paths.audio);
  set('videos', paths.videos);
  set('output', paths.output);
  set('final', finalPath);
}
function copyText(txt, label) {
  if (!txt) { toast('没有可复制的内容', 'err'); return; }
  const done = () => toast('已复制' + (label ? '：' + label : ''), 'ok');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).then(done).catch(() => fallbackCopy(txt, done));
  } else fallbackCopy(txt, done);
}
function wbCopyPath(key) {
  const code = document.querySelector(`#wbPaths .wb-path-v[data-path="${key}"]`);
  const txt = code ? code.textContent : '';
  if (!txt || txt === '—' || txt === '未生成') { toast('该产物还没有路径', 'err'); return; }
  copyText(txt, txt.slice(0, 48));
}
function fallbackCopy(txt, ok) {
  const ta = document.createElement('textarea');
  ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); ok(); } catch { toast('复制失败', 'err'); }
  document.body.removeChild(ta);
}
function wbAnnounceNext() {
  if (!state.current) return;
  const done = {};
  WB_STEPS.forEach((s) => { done[s.key] = wbStepDone(state.current, s.key); });
  if (wbOpts && !wbOpts.lip) done.lip = true;
  const next = WB_STEPS.find((s) => !done[s.key]);
  if (next) toast('下一步：' + next.label + ' — ' + next.hint, 'ok');
  else toast('全部步骤完成，成片已就绪', 'ok');
}

let wbTemplates = null;
async function loadWbGallery() {
  const reel = $('#wbReel');
  if (!reel) return;
  if (!wbTemplates) {
    try { wbTemplates = (await get('/api/idea/templates')).templates || []; }
    catch (e) { wbTemplates = []; }
  }
  if (!wbTemplates.length) { reel.innerHTML = '<div class="empty">暂无灵感模板</div>'; return; }
  reel.innerHTML = wbTemplates.map((t, i) => {
    const hue = (i * 53) % 360;
    return `<div class="wb-tile" data-id="${esc(t.id)}">
      <div class="cover" style="background:linear-gradient(135deg,hsl(${hue} 72% 46%),hsl(${(hue + 52) % 360} 66% 30%))"></div>
      <div class="meta"><b>${esc(t.name)}</b><span>${esc(t.genre + (t.audience ? ' · ' + t.audience : ''))}</span></div>
    </div>`;
  }).join('');
  reel.querySelectorAll('.wb-tile').forEach((el) => {
    el.onclick = () => applyTemplate(wbTemplates.find((t) => t.id === el.dataset.id), el);
  });
}

async function applyTemplate(tpl, el) {
  const p = state.current;
  if (!p) return toast('先新建项目', 'err');
  if (!tpl) return;
  if (wbBusy) return toast('正在执行，请等这一轮结束', 'err');
  wbBusy = true;
  if (el) el.classList.add('busy');
  try {
    wbLog(`套用模板《${tpl.name}》：写入灵感设定…`);
    await post('/api/projects/' + p.id + '/idea', {
      mode: 'offline', genre: tpl.genre, premise: tpl.premise, hook: tpl.hook,
      audience: tpl.audience, tone: tpl.genre, keywords: tpl.tags || [],
    });
    wbLog(`套用模板《${tpl.name}》：生成剧本正文…`);
    const r = await post('/api/projects/' + p.id + '/idea-script', {});
    wbLog(`套用模板《${tpl.name}》：切分镜头…`);
    const s = await post('/api/projects/' + p.id + '/script', { text: r.text || '' });
    state.current = (await get('/api/projects/' + p.id)).project;
    wbLog(`已套用《${tpl.name}》，共切分 ${s.count} 镜`, 'ok');
    toast(`已套用模板「${tpl.name}」`, 'ok');
    renderWbPage();
  } catch (e) {
    wbLog('套用失败：' + e.message, 'err');
    toast(e.message, 'err');
  } finally {
    wbBusy = false;
    if (el) el.classList.remove('busy');
  }
}

function paintWbTabs() {
  $$('#wbTabs .wb-tab').forEach((b) => b.classList.toggle('active', b.dataset.mode === wbMode));
  const go = $('#wbAll');
  if (go) go.textContent = WB_MODE_GO[wbMode] || '一键出片';
}

async function wbGo() {
  if (wbBusy) return toast('正在执行，请等这一轮结束', 'err');
  const p = state.current;
  if (!p) return toast('先新建项目', 'err');
  if (wbMode === 'one') return wbRunAll();
  if (wbMode === 'image') return wbStep('images');
  if (wbMode === 'video') return wbStep('videos');
  if (wbMode === 'voice') {
    if (!wbOpts.tts && !wbOpts.lip) return toast('请先在参数芯片里开启「配音」或「口型」', 'err');
    if (wbOpts.tts) await wbStep('tts');
    if (wbOpts.lip) await wbStep('lip');
  }
}

function wbLog(msg, kind = '') {
  const el = $('#wbLog');
  if (!el) return;
  el.textContent = msg;
  el.className = 'wb-log' + (kind ? ' ' + kind : '');
}

async function renderWbPage() {
  const sel = $('#wbProject');
  if (!sel) return;
  if (state.projects.length) {
    sel.innerHTML = state.projects.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
    if (state.current) sel.value = state.current.id;
  } else {
    sel.innerHTML = '<option value="">（没有项目）</option>';
  }

  const p = state.current;
  const ta = $('#wbScript');
  if (ta && document.activeElement !== ta) ta.value = p?.script?.raw || '';
  paintWbRefs();
  paintWbSteps();

  if (!p) {
    $('#wbStat').textContent = '';
    $('#wbShots').innerHTML = '<div class="empty">先点「新建项目」</div>';
    return;
  }

  const shots = p.shots || [];
  const imgDone = shots.filter((s) => (s.images || []).length || s.image).length;
  const audDone = shots.filter((s) => s.audio).length;
  const vidDone = shots.filter((s) => s.video).length;
  $('#wbStat').textContent = `正文 ${(p.script?.raw || '').length} 字 · 分镜 ${shots.length} · 配图 ${imgDone}/${shots.length} · 配音 ${audDone}/${shots.length} · 视频 ${vidDone}/${shots.length}`;

  $('#wbShots').innerHTML = shots.map((s) => {
    const imgs = (s.images || []).length || (s.image ? 1 : 0);
    return `<div class="wb-shot">
      <b>镜 ${s.index}</b>
      <span class="wb-dur">${(Number(s.duration) || 0).toFixed(1)}s</span>
      <span class="wb-desc">${esc(String(s.prompt || s.description || s.text || '').slice(0, 80))}</span>
      <span class="wb-tag">${imgs} 图</span>
      <span class="wb-tag">${s.audio ? '有声' : '无声'}</span>
      <span class="wb-tag">${s.video ? '有视频' : '无视频'}</span>
    </div>`;
  }).join('') || '<div class="empty">还没有分镜，先贴正文并切镜</div>';

  $('#wbShots').querySelectorAll('.wb-shot').forEach((row) => {
    row.onclick = () => goPage('studio');
  });

  let src = '';
  try {
    const jr = await get('/api/jobs');
    const job = (jr.jobs || []).slice().reverse().find((j) => j.status === 'done' && j.output && j.projectId === p.id);
    src = job ? job.output : '';
  } catch { /* 任务列表不可用就只显示占位 */ }

  const vid = $('#wbVideo');
  const dl = $('#wbDownload');
  const hint = $('#wbVideoHint');
  if (src) {
    const url = '/api/file?path=' + encodeURIComponent(src);
    if (vid.dataset.src !== src) { vid.dataset.src = src; vid.src = url; }
    dl.href = url;
    dl.setAttribute('download', src.split(/[\\/]/).pop());
    dl.style.display = '';
    hint.textContent = '最新成片：' + src.split(/[\\/]/).pop();
  } else {
    hint.textContent = '还没有成片';
    dl.style.display = 'none';
  }
  paintWbSteps();
  paintWbPaths();
}

function wbWaitRender(projectId) {
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = async () => {
      let job = null;
      try {
        const jr = await get('/api/jobs');
        job = (jr.jobs || []).slice().reverse().find((j) => j.projectId === projectId);
      } catch { /* 轮询失败继续等 */ }
      if (job && job.status === 'done' && job.output) return resolve(job);
      if (job && job.status === 'error') return resolve(job);
      if (job && job.status === 'canceled') return resolve(job);
      if (Date.now() - started > 30 * 60 * 1000) return resolve(job);
      wbLog(`4/4 渲染中…${job?.progress ? job.progress + '%' : ''}`);
      setTimeout(tick, 4000);
    };
    tick();
  });
}

async function wbRunAll() {
  if (wbBusy) return toast('正在执行，请等这一轮结束', 'err');
  const p = state.current;
  if (!p) return toast('先新建项目', 'err');
  const text = ($('#wbScript').value || '').trim();
  if (!text) return toast('先把正文贴进来', 'err');
  wbBusy = true;
  const btn = $('#wbAll');
  btn.disabled = true;
  try {
    const cur = String(p.script?.raw || '').trim();
    if (text !== cur) {
      wbLog('1/4 保存正文并切镜…');
      const r = await post('/api/projects/' + p.id + '/script', { text });
      wbLog(`1/4 已切分 ${r.count} 个镜头`);
    } else {
      wbLog('1/4 正文未变，沿用现有分镜');
    }
    state.current = (await get('/api/projects/' + p.id)).project;

    wbLog(`2/4 生成配图（每镜 ${wbOpts.count} 张${wbOpts.force ? '，覆盖重出' : '，已有跳过'}）…`);
    await post('/api/projects/' + p.id + '/generate-images', { count: wbOpts.count, force: wbOpts.force });
    state.current = (await get('/api/projects/' + p.id)).project;

    if (wbOpts.tts) {
      wbLog('3/4 生成配音与环境音…');
      await post('/api/projects/' + p.id + '/tts', {});
      state.current = (await get('/api/projects/' + p.id)).project;
    } else {
      wbLog('3/4 已跳过配音（芯片关闭）');
    }

    if (wbOpts.lip) {
      wbLog('3.5/4 对口型同步中（每镜约 1 分钟，请耐心等待）…');
      const lr = await post('/api/projects/' + p.id + '/lipsync', {});
      wbLog(lr.summary || '口型完成');
      state.current = (await get('/api/projects/' + p.id)).project;
    }

    // 渲染前确保口型开关与芯片一致
    if (wbOpts.lip) { try { await post('/api/projects/' + p.id + '/config', { render: { lipsync: true } }); } catch { /* 忽略 */ } }

    wbLog('4/4 渲染成片…');
    await post('/api/render', { projectId: p.id });
    const job = await wbWaitRender(p.id);
    if (job && job.status === 'error') {
      wbLog('渲染失败：' + (job.error || '未知原因'), 'err');
      toast('渲染失败', 'err');
    } else {
      wbLog('完成，成片已就绪', 'ok');
      toast('成片已完成', 'ok');
    }
  } catch (e) {
    wbLog('中断：' + e.message, 'err');
    toast(e.message, 'err');
  } finally {
    wbBusy = false;
    btn.disabled = false;
    try { state.current = (await get('/api/projects/' + p.id)).project; } catch { /* 保留旧数据 */ }
    renderWbPage();
    wbAnnounceNext();
  }
}

async function wbStep(kind) {
  const p = state.current;
  if (!p) return toast('先新建项目', 'err');
  if (wbBusy) return toast('正在执行，请等这一轮结束', 'err');
  wbBusy = true;
  try {
    if (kind === 'images') {
      wbLog(`补配图中（每镜 ${wbOpts.count} 张${wbOpts.force ? '，覆盖重出' : ''}）…`);
      await post('/api/projects/' + p.id + '/generate-images', { count: wbOpts.count, force: wbOpts.force });
    } else if (kind === 'videos') {
      wbLog('先问价格，再生成…');
      let r = await post('/api/projects/' + p.id + '/generate-videos', { force: wbOpts.force });
      if (r.needConfirm) {
        wbLog(r.message);
        if (!confirm(r.message + '\n\n点「确定」开始生成并产生费用，点「取消」不花一分钱。')) {
          wbLog('已取消，未产生任何费用。省钱建议：静帧 + 运镜渲染成片 0 元。');
          return;
        }
        r = await post('/api/projects/' + p.id + '/generate-videos', { force: wbOpts.force, confirm: true });
      }
      wbLog(r.summary || '视频生成完成');
    } else if (kind === 'tts') {
      wbLog('配音中…');
      await post('/api/projects/' + p.id + '/tts', {});
    } else if (kind === 'lip') {
      wbLog('对口型中（每镜约 1 分钟，请等这一轮跑完）…');
      const r = await post('/api/projects/' + p.id + '/lipsync', {});
      wbLog(r.summary || '口型完成');
    } else {
      wbLog('渲染中…');
      await post('/api/render', { projectId: p.id });
      await wbWaitRender(p.id);
    }
    state.current = (await get('/api/projects/' + p.id)).project;
    wbLog('完成', 'ok');
    renderWbPage();
    wbAnnounceNext();
  } catch (e) {
    wbLog('失败：' + e.message, 'err');
    toast(e.message, 'err');
  } finally {
    wbBusy = false;
  }
}

function wireWb() {
  const sel = $('#wbProject');
  if (!sel) return;
  initWbOpts();
  paintWbChips();
  paintWbTabs();
  paintWbSteps();
  paintWbPaths();
  const pathsBox = $('#wbPaths');
  if (pathsBox) pathsBox.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-copy]');
    if (btn) wbCopyPath(btn.dataset.copy);
  });
  $$('#wbTabs .wb-tab').forEach((b) => { b.onclick = () => { wbMode = b.dataset.mode; paintWbTabs(); }; });
  sel.onchange = async () => { await selectProject(sel.value); renderWbPage(); };
  $('#wbNew').onclick = async () => {
    const name = prompt('新项目名称', '新剧 ' + new Date().toLocaleDateString('zh-CN'));
    if (!name) return;
    const r = await post('/api/projects', { name });
    const id = r.project?.id || r.id;
    await loadProjects(id);
    await selectProject(id);
    renderWbPage();
    toast('已新建：' + name, 'ok');
  };
  $('#wbAdv').onclick = () => goPage('studio');
  $('#wbSave').onclick = async () => {
    const p = state.current;
    if (!p) return toast('先新建项目', 'err');
    const text = ($('#wbScript').value || '').trim();
    if (!text) return toast('先把正文贴进来', 'err');
    try {
      const r = await post('/api/projects/' + p.id + '/script', { text });
      state.current = (await get('/api/projects/' + p.id)).project;
      wbLog(`已切分 ${r.count} 个镜头`);
      toast(`已切分为 ${r.count} 个镜头`, 'ok');
      renderWbPage();
      wbAnnounceNext();
    } catch (e) { toast(e.message, 'err'); }
  };
  $('#wbAll').onclick = wbGo;
  $('#wbImages').onclick = () => wbStep('images');
  $('#wbTts').onclick = () => wbStep('tts');
  $('#wbLip').onclick = () => wbStep('lip');
  $('#wbRender').onclick = () => wbStep('render');
}

const pageRenderers = {
  wb: renderWbPage,
  flow: renderFlowPage,
  script: renderScriptPage,
  cast: renderCastPage, prompt: renderPromptPage,
  image: renderImagePage, audio: renderAudioPage, music: renderMusicPage,
  render: renderRenderPage, publish: renderPublishPage,
  director: renderDirectorPage,
  apis: renderApisPage, settings: renderSettingsPage,
};
function onPageEnter(p) { pageRenderers[p]?.(); }

async function loadHealth() {
  try {
    state.health = await get('/api/health');
  } catch (e) {
    state.health = null;
  }
  paintHealth();
}

function paintHealth() {
  const h = state.health;
  const btn = $('#healthBtn');
  if (!h) {
    btn.className = 'health-dot bad';
    $('#healthText').textContent = '服务未连接';
    return;
  }
  const ok = h.tools.ffmpeg.ok && h.tools.ffprobe.ok;
  btn.className = 'health-dot ' + (ok ? 'ok' : 'bad');
  $('#healthText').textContent = ok ? '运行环境正常' : 'ffmpeg 缺失';
}

async function loadSettingsIntoUI() {
  state.settings = (await get('/api/settings')).settings;
  const s = state.settings;
  $('#setFfmpeg').value = s.ffmpegPath || '';
  $('#setFfprobe').value = s.ffprobePath || '';
  $('#setFont').value = s.fontFile || '';
  $('#setBgmDirs').value = (s.bgmDirs || []).join('\n');
  $('#setFootageDirs').value = (s.footageDirs || []).join('\n');
}

async function loadProjects(selectId) {
  const r = await get('/api/projects');
  state.projects = r.projects;
  const sel = $('#projectSelect');
  sel.innerHTML = state.projects.map((p) => `<option value="${p.id}">${esc(p.name)}（${p.shotCount}镜）</option>`).join('');
  if (!state.projects.length) {
    const p = await post('/api/projects', { name: '我的第一部漫剧' });
    state.projects = (await get('/api/projects')).projects;
    sel.innerHTML = state.projects.map((x) => `<option value="${x.id}">${esc(x.name)}（${x.shotCount}镜）</option>`).join('');
    await selectProject(p.project.id);
    return;
  }
  const last = PREFS.get('lastProject', '');
  const keep = selectId || (state.projects.some((x) => x.id === last) ? last : state.projects[0].id);
  await selectProject(keep);
}

async function selectProject(id) {
  $('#projectSelect').value = id;
  const r = await get('/api/projects/' + id);
  state.current = r.project;
  PREFS.set('lastProject', id);
  paintProjectFields();
  onPageEnter(currentPage());
}

function currentPage() {
  const active = $('.nav-item.active');
  return active ? active.dataset.page : 'projects';
}

function needProject() {
  if (!state.current) { toast('请先选择项目', 'err'); return null; }
  return state.current;
}

function paintProjectFields() {
  const p = state.current;
  if (!p) return;
  $('#renderName').value = p.output?.name || '';
  $('#stylePrefix').value = p.style.promptPrefix || '';
  $('#stylePromptLang').value = p.style.promptLang === 'en' ? 'en' : 'zh';
  $('#styleSuffix').value = p.style.promptSuffix || '';
  $('#styleNegative').value = p.style.negative || '';
  $('#styleMotion').value = p.style.motion || 'zoomIn';
  $('#bgmVol').value = String(Math.round((p.audio?.bgmVolume ?? 0.22) * 100));
  $('#burnSub').value = p.subtitle?.burn === false ? '0' : '1';

  const r = p.render || {};
  $('#renderTransition').value = r.transition || 'fade';
  $('#renderFade').value = r.fadeDuration ?? 0.25;
  $('#renderDucking').checked = r.ducking !== false;
  $('#introEnabled').checked = !!r.intro?.enabled;
  $('#introTitle').value = r.intro?.title || '';
  $('#introSub').value = r.intro?.subtitle || '';
  $('#introDur').value = r.intro?.duration ?? 2.5;
  $('#outroEnabled').checked = !!r.outro?.enabled;
  $('#outroFootage').value = r.outro?.footage || '';
  $('#outroDur').value = r.outro?.duration || 3;
  $('#subPreset').value = p.subtitle?.preset || (p.subtitle?.burn === false ? 'none' : 'classic');
}

function wireGlobalButtons() {
  $('#projectSelect').onchange = (e) => selectProject(e.target.value);
  $('#btnNewProject').onclick = async () => {
    const name = prompt('新项目名称', '我的漫剧');
    if (!name) return;
    const p = await post('/api/projects', { name });
    await loadProjects(p.project.id);
    toast('已创建项目', 'ok');
  };
  $('#btnDelProject').onclick = async () => {
    if (!state.current) return;
    if (!confirm(`确定删除《${state.current.name}》及其全部数据？此操作不可恢复。`)) return;
    await api('DELETE', '/api/projects/' + state.current.id);
    await loadProjects();
    toast('已删除');
  };
  $('#healthBtn').onclick = async () => {
    goPage('settings');
  };

  $('#btnPickScriptFile').onclick = () => openBrowse('选择剧本 txt', {
    pickDir: false,
    filter: (n) => /\.txt$/i.test(n),
    start: 'F:\\',
    onPick: async (file) => {
      try {
        const r = await fetch('/api/file?path=' + encodeURIComponent(file));
        const txt = await r.text();
        $('#scriptText').value = txt.replace(/^\uFEFF/, '');
        toast('剧本已载入', 'ok');
      } catch (e) { toast('读取失败：' + e.message, 'err'); }
    },
  });
  $('#btnSplitScript').onclick = splitScript;
  $('#btnImportStoryboard').onclick = importStoryboard;
  $('#btnRefreshPromptsOnly').onclick = refreshPromptsOnly;
  $('#btnExportScriptJson').onclick = () => exportScriptJson(false);
  $('#btnExportScriptJsonAI').onclick = () => exportScriptJson(true);
  $('#btnFlowRun').onclick = runFlow;
  $('#flowGates').checked = PREFS.get('flowGates', true);
  $('#flowGates').onchange = async () => {
    PREFS.set('flowGates', $('#flowGates').checked);
    const p = state.current;
    if (p) {
      p.autopilot = { ...(p.autopilot || {}), gates: $('#flowGates').checked };
      await post('/api/projects/' + p.id, { autopilot: p.autopilot });
    }
  };
  $('#btnFlowSplit').onclick = splitFlowScript;
  $('#btnFlowRender').onclick = () => goPage('render');
  $('#btnFlowPublish').onclick = () => goPage('publish');
  $('#btnFlowTune').onclick = () => goPage('image');
  $('#btnRhythmCheck').onclick = rhythmCheckScript;
  $('#btnGenPrompts').onclick = genPrompts;
  $('#btnSaveStyle').onclick = saveStyleSettings;
  $('#btnExportPrompts').onclick = () => exportProject('prompts');

  const savedOpts = PREFS.get('cleanOpts', null);
  if (Array.isArray(savedOpts)) {
    Array.from($('#cleanOpts').options).forEach((o) => { o.selected = savedOpts.includes(o.value); });
  }
  $('#cleanOpts').onchange = () => PREFS.set('cleanOpts', Array.from($('#cleanOpts').selectedOptions).map((o) => o.value));
  $('#splitMode').onchange = () => PREFS.set('splitMode', $('#splitMode').value);
  $('#splitTarget').onchange = () => PREFS.set('splitTarget', Number($('#splitTarget').value) || 66);
  $('#promptEngine').value = PREFS.get('promptEngine', $('#promptEngine').value);
  $('#promptEngine').onchange = () => PREFS.set('promptEngine', $('#promptEngine').value);

  $('#btnAddCast').onclick = addCast;
  $('#btnAddScene').onclick = addScene;
  $('#btnExtractCast').onclick = extractCast;
  $('#btnPackChars').onclick = () => packCast('character');
  $('#btnPackScenes').onclick = () => packCast('scene');

  $('#btnSaveRender').onclick = saveRenderSettings;
  $('#btnPickOutro').onclick = () => openBrowse('选择片尾视频', {
    pickDir: false, start: $('#outroFootage').value,
    filter: (n) => /\.(mp4|mov|mkv|webm)$/i.test(n),
    onPick: (v) => { $('#outroFootage').value = v; $('#outroEnabled').checked = true; },
  });

  $('#btnExportVideo').onclick = exportPublishVideo;
  $('#btnRunQc').onclick = runQc;

  $('#dirGenerate').onclick = generateDirector;
  document.querySelectorAll('#dirMode .dir-mode-btn').forEach((b) => {
    b.onclick = () => setDirectorMode(b.dataset.mode);
  });
  $('#dirApply').onclick = applyDirector;
  $('#dirExport').onclick = exportDirector;
  $('#dirCopyJson').onclick = copyDirectorJson;
  $('#dirCopySpec').onclick = copyDirectorSpec;

  $('#btnPickImgDir').onclick = () => openBrowse('选择配图目录', {
    pickDir: true, start: $('#imgDir').value,
    onPick: (v) => { $('#imgDir').value = v; scanImageDir(v); },
  });
  $('#btnAssocImages').onclick = assocImages;
  $('#imgDir').onblur = (e) => scanImageDir(e.target.value);
  $('#btnGenImages').onclick = genImages;
  $('#btnStoryboard').onclick = exportStoryboard;
  $('#btnPreviewImages').onclick = previewImages;
  $('#btnPromoteImages').onclick = promoteImages;
  $('#btnGenVideos').onclick = genVideos;
  if ($('#btnFreeMotion')) $('#btnFreeMotion').onclick = runFreeMotion;
  if ($('#btnMotionRefresh')) $('#btnMotionRefresh').onclick = () => { if (state.current) loadMotionAssess(state.current); else toast('请先选择项目', 'err'); };
  $('#btnPickVidDir').onclick = () => openBrowse('选择视频片段目录', {
    pickDir: true, start: $('#vidDir').value,
    onPick: (v) => { $('#vidDir').value = v; },
  });
  $('#btnAssocVideos').onclick = assocVideos;
  $('#btnClearVideos').onclick = clearVideos;

  $('#btnPickAudDir').onclick = () => openBrowse('选择配音目录', {
    pickDir: true, start: $('#audDir').value, onPick: (v) => { $('#audDir').value = v; },
  });
  $('#btnAssocAudio').onclick = assocAudio;
  $('#btnTtsAll').onclick = synthTts;
  $('#btnAssignVoices').onclick = assignVoices;
  $('#btnAutoSfx').onclick = autoSfx;
  $('#btnRefreshDur').onclick = refreshDurations;
  $('#btnExportSrt').onclick = () => exportProject('srt');
  $('#btnExportTsv').onclick = () => exportProject('tsv');

  $('#bgmVol').oninput = (e) => { $('#bgmVolText').textContent = e.target.value + '%'; };
  $('#bgmVol').onchange = async () => {
    const p = needProject(); if (!p) return;
    await post('/api/projects/' + p.id, { audio: { ...p.audio, bgmVolume: Number($('#bgmVol').value) / 100 } });
    state.current = (await get('/api/projects/' + p.id)).project;
  };
  $('#btnClearBgm').onclick = async () => {
    const p = needProject(); if (!p) return;
    await post('/api/projects/' + p.id, { audio: { ...p.audio, bgm: '' } });
    state.current = (await get('/api/projects/' + p.id)).project;
    renderMusicPage();
    toast('已清除配乐');
  };
  const sfxVol = $('#sfxVol');
  if (sfxVol) {
    sfxVol.oninput = (e) => { $('#sfxVolText').textContent = e.target.value + '%'; };
    sfxVol.onchange = async () => {
      const p = needProject(); if (!p) return;
      await post('/api/projects/' + p.id, { audio: { ...p.audio, sfxVolume: Number(sfxVol.value) / 100 } });
      state.current = (await get('/api/projects/' + p.id)).project;
      renderMusicPage();
    };
  }
  $('#btnClearSfx').onclick = async () => {
    const p = needProject(); if (!p) return;
    await post('/api/projects/' + p.id, { audio: { ...p.audio, sfx: '' } });
    state.current = (await get('/api/projects/' + p.id)).project;
    renderMusicPage();
    toast('已清除音效轨');
  };

  $('#btnRender').onclick = startRender;
  $('#btnCancelRender').onclick = async () => {
    if (!state.activeJob) return;
    await post('/api/jobs/' + state.activeJob + '/cancel', {});
    toast('已请求取消');
  };
  $('#btnOpenOutput').onclick = async () => {
    const dir = (state.current?.output?.dir) || state.settings?.outputDir;
    if (!dir) return toast('尚未设置输出目录', 'err');
    await post('/api/open', { path: dir });
  };

  $('#btnPickFfmpeg').onclick = () => openBrowse('选择 ffmpeg.exe', { start: 'F:\\', onPick: (v) => { $('#setFfmpeg').value = v; } });
  $('#btnPickFfprobe').onclick = () => openBrowse('选择 ffprobe.exe', { start: 'F:\\', onPick: (v) => { $('#setFfprobe').value = v; } });
  $('#btnAutoDetect').onclick = async () => {
    await post('/api/settings', { ffmpegPath: '', ffprobePath: '', fontFile: '' });
    state.settings = (await get('/api/settings')).settings;
    await loadSettingsIntoUI();
    await loadHealth();
    await renderSettingsPage();
    toast('已重新探测本机环境', 'ok');
  };
  $('#btnSaveSettings').onclick = saveSettings;
}



const PREFS = {
  data: (() => { try { return JSON.parse(localStorage.getItem('manju.prefs') || '{}'); } catch { return {}; } })(),
  get(k, d) { return this.data[k] === undefined ? d : this.data[k]; },
  set(k, v) {
    this.data[k] = v;
    try { localStorage.setItem('manju.prefs', JSON.stringify(this.data)); } catch { /* 隐私模式忽略 */ }
  },
};

function renderScriptPage() {
  const sp = state.current?.split || {};
  if ($('#splitMode')) $('#splitMode').value = sp.mode || PREFS.get('splitMode', $('#splitMode').value);
  if ($('#splitTarget')) $('#splitTarget').value = sp.target || PREFS.get('splitTarget', 66);
  const p = state.current;
  if ($('#flowGates') && p) $('#flowGates').checked = p.autopilot?.gates !== false;
  paintFlow(p);
  if (!p || !p.shots.length) {
    $('#shotArea').innerHTML = '<div class="empty">还没有分镜，先在上方导入剧本。</div>';
    $('#shotCountTag').textContent = '';
    return;
  }
  $('#shotCountTag').textContent = `${p.shots.length} 镜`;
  $('#scriptStat').textContent = `共 ${p.script.raw.length} 字`;
  if (!$('#scriptText').value) $('#scriptText').value = p.script.raw;

  $('#shotArea').innerHTML = `<table class="grid">
    <thead><tr><th style="width:46px">镜号</th><th>画面内容（可编辑）</th><th style="width:80px">时长</th><th style="width:110px">操作</th></tr></thead>
    <tbody id="shotRows"></tbody></table>`;
  $('#shotRows').innerHTML = p.shots.map((s) => `
    <tr data-i="${s.index}">
      <td class="num">${s.index}</td>
      <td><textarea rows="3" data-f="text">${esc(s.text)}</textarea></td>
      <td class="dur"><input type="number" step="0.1" min="1" value="${s.duration}" data-f="duration" style="width:70px" /></td>
      <td>
        <button class="sm" data-act="del">删除</button>
        <button class="sm" data-act="ins">插一镜</button>
      </td>
    </tr>`).join('');

  $$('#shotRows tr').forEach((tr) => {
    tr.querySelectorAll('[data-f]').forEach((inp) => {
      inp.onchange = async () => {
        const idx = Number(tr.dataset.i);
        const shot = state.current.shots.find((x) => x.index === idx);
        const f = inp.dataset.f;
        if (f === 'duration') {
          shot.duration = Number(inp.value);
        } else {
          shot.text = inp.value;
          shot.narration = inp.value.replace(/[「」『』"'"']/g, '').trim();
        }
        await persistProject();
      };
    });
    tr.querySelector('[data-act="del"]').onclick = async () => {
      const idx = Number(tr.dataset.i);
      state.current.shots = state.current.shots.filter((x) => x.index !== idx).map((x, i) => ({ ...x, index: i + 1 }));
      await persistProject();
      renderScriptPage();
    };
    tr.querySelector('[data-act="ins"]').onclick = async () => {
      const idx = Number(tr.dataset.i);
      const shots = state.current.shots;
      const at = shots.findIndex((x) => x.index === idx);
      shots.splice(at + 1, 0, {
        index: idx + 1, text: '', narration: '', sceneZh: '', promptEn: '', negative: '',
        camera: '', image: '', audio: '', duration: 3,
      });
      state.current.shots = shots.map((x, i) => ({ ...x, index: i + 1 }));
      await persistProject();
      renderScriptPage();
    };
  });
  renderShotDesign();
}

const SHOT_TYPES = ['', '远景', '全景', '中景', '近景', '特写', '大特写'];
const EMOTIONS = ['', '平静', '隐忍', '愤怒', '冷笑', '悲伤', '惊慌', '得意', '温柔', '决绝'];
const MOTIONS = [
  ['', '自动'], ['zoomIn', '缓慢推近'], ['zoomOut', '缓慢拉远'],
  ['panLeft', '向左横移'], ['panRight', '向右横移'], ['static', '静止'],
];
const TRANSITIONS = [['', '自动'], ['fade', '黑场淡入淡出'], ['none', '硬切']];

function optList(pairs, value) {
  return pairs.map(([v, label]) => `<option value="${esc(v)}"${String(v) === String(value) ? ' selected' : ''}>${esc(label)}</option>`).join('');
}

function renderShotDesign() {
  const box = $('#shotDesignArea');
  const p = state.current;
  if (!box) return;
  if (!p || !p.shots.length) { box.innerHTML = '<div class="empty">还没有分镜</div>'; return; }
  const scenes = (p.scenes || []).map((s) => [s.id, s.name]);
  const cast = (p.characters || []).map((c) => [c.id, c.name]);
  box.innerHTML = `<table class="grid"><thead><tr>
    <th style="width:46px">镜号</th><th style="width:100px">景别</th><th style="width:100px">情绪</th>
    <th style="width:118px">运镜</th><th style="width:118px">转场</th><th style="width:126px">场景</th>
    <th style="width:126px">说话人</th>
    <th>本镜文字</th></tr></thead><tbody>
    ${p.shots.map((s) => `<tr data-i="${s.index}">
      <td class="num">${s.index}</td>
      <td><select data-f="shotType">${optList(SHOT_TYPES.map((x) => [x, x || '自动']), s.shotType)}</select></td>
      <td><select data-f="emotion">${optList(EMOTIONS.map((x) => [x, x || '自动']), s.emotion)}</select></td>
      <td><select data-f="motion">${optList(MOTIONS, s.motion)}</select></td>
      <td><select data-f="transition">${optList(TRANSITIONS, s.transition)}</select></td>
      <td><select data-f="sceneId">${optList([['', '未指定'], ...scenes], s.sceneId)}</select></td>
      <td><select data-f="speaker">${optList([['', '旁白 / 自动'], ...cast], s.speaker)}</select></td>
      <td class="hint">${esc((s.text || '').slice(0, 40))}</td>
    </tr>`).join('')}</tbody></table>`;

  $$('#shotDesignArea tr[data-i]').forEach((tr) => {
    tr.querySelectorAll('[data-f]').forEach((el) => {
      el.onchange = async () => {
        const shot = state.current.shots.find((x) => x.index === Number(tr.dataset.i));
        if (!shot) return;
        shot[el.dataset.f] = el.value;
        await persistProject();
        toast('镜头设定已保存');
      };
    });
  });
}

function paintFlow(p) {
  if (!$('#flowScript')) return;
  if (!$('#flowProjectTag')) return;
  if (!p) {
    $('#flowProjectTag').textContent = '未选择项目（先到「1 项目面板」新建或选中一个）';
    return;
  }
  if (document.activeElement !== $('#flowScript')) $('#flowScript').value = p.script?.raw || '';
  if (document.activeElement !== $('#flowTarget')) $('#flowTarget').value = p.split?.target || 66;
  $('#flowProjectTag').textContent = `${p.name}${p.shots?.length ? ` · 已切 ${p.shots.length} 镜` : ' · 还没有分镜'}`;
}

function renderFlowPage() {
  const p = state.current;
  paintFlow(p);
  if ($('#flowGates') && p) $('#flowGates').checked = p.autopilot?.gates !== false;
  if (p) pollAutopilot(p.id);
  startPreviewLoop('flPreview');
}

async function runFlow() {
  const p = needProject(); if (!p) return;
  const box = $('#flowState');
  const text = ($('#flowScript').value || '').trim();
  if (!text && !p.shots.length) {
    box.innerHTML = '<div class="alert err">先贴一段正文，或到「剧本分镜」导入剧本。</div>';
    return;
  }
  if (text) {
    await api('PUT', '/api/projects/' + p.id, {
      script: { raw: text },
      split: { mode: 'chars', target: Number($('#flowTarget').value) || 66 },
    });
    p.script.raw = text;
  }
  box.innerHTML = '<div class="hint">已启动：切分 → 建组 → 设定图 → 提示词 → 配图 → 配音 → 视频 → 渲染，可以切到别的页面，进度会自动刷新。</div>';
  await post('/api/projects/' + p.id + '/autopilot', { gates: $('#flowGates').checked });
  pollAutopilot(p.id, true);
}

async function splitFlowScript() {
  const p = needProject(); if (!p) return;
  const text = ($('#flowScript').value || '').trim();
  if (!text) return toast('先贴一段正文再切分', 'err');
  const box = $('#flowShotPreview');
  box.innerHTML = '<div class="hint">正在保存正文并重切分…</div>';
  const r1 = await api('PUT', '/api/projects/' + p.id, {
    script: { raw: text },
    split: { mode: 'chars', target: Number($('#flowTarget').value) || 66 },
  });
  if (r1.dirty) {
    $('#flowDirtyHint').innerHTML = `<span style="color:#d44">${esc(r1.note)}</span>`;
    $('#flowDirtyHint').style.color = '#d44';
  } else {
    $('#flowDirtyHint').innerHTML = '剧本未改动，下游产物保留';
    $('#flowDirtyHint').style.color = '';
  }
  const r2 = await post('/api/projects/' + p.id + '/script', {
    text, mode: 'chars', target: Number($('#flowTarget').value) || 66,
  });
  state.current = r2.project;
  const shots = r2.project.shots || [];
  box.innerHTML = `<div class="hint">已切成 ${shots.length} 镜</div>
    <table class="grid" style="margin-top:6px"><thead><tr><th style="width:46px">镜</th><th>预览文本（前 80 字）</th></tr></thead><tbody>
      ${shots.slice(0, 12).map((s) => `<tr><td class="num">${s.index}</td><td>${esc((s.text || '').slice(0, 80))}</td></tr>`).join('')}
    </tbody></table>
    ${shots.length > 12 ? `<div class="hint">... 还有 ${shots.length - 12} 镜，去「3 剧本分镜」页可完整查看和微调</div>` : ''}`;
  toast(`正文已保存 · 切成 ${shots.length} 镜${r1.dirty ? ' · 旧产物已清' : ''}`, 'ok');
}

async function pollAutopilot(id, first) {
  const box = $('#flowState') || $('#autoState');
  if (!box) return;
  try {
    const r = await get(`/api/projects/${id}/autopilot-status`);
    const s = r.status || {};
    const ICON = { pending: '○', running: '◐', ok: '✓', skip: '–', warn: '!', fail: '✕' };
    const CLS = { pending: 'muted', running: 'run', ok: 'ok', skip: 'muted', warn: 'warn', fail: 'err' };
    const steps = (s.steps || []).map((x) => `
      <div class="flow-step ${CLS[x.status] || 'muted'}">
        <span class="flow-ico">${ICON[x.status] || '○'}</span>
        <span class="flow-name">${esc(x.label)}</span>
        <span class="flow-note">${esc(x.note || '')}</span>
        ${x.error ? `<span class="flow-err">${esc(x.error)}</span>` : ''}
      </div>`).join('');
    box.innerHTML = `
      <div class="flow-head">
        <b>${esc(s.stage || '未开始')}</b>
        <span>${s.progress || 0}%</span>
      </div>
      <div class="progress"><i style="width:${s.progress || 0}%"></i></div>
      ${s.running ? '<div class="row" style="margin:6px 0"><button class="sm" id="btnStopAuto">停止流程</button></div>' : ''}
      ${s.waiting ? `<div class="alert info" style="margin-top:8px">
          <b>${esc(s.waiting.title)}</b><br>${esc(s.waiting.detail || '')}
          <div class="row" style="margin-top:8px">
            <button class="primary" id="btnGatePass">审核通过，继续执行</button>
            <button id="btnGateReject">驳回并停止</button>
          </div>
        </div>` : ''}
      <div class="hint">${esc(s.message || '')}</div>
      <div class="flow">${steps}</div>
      ${s.error ? `<div class="alert err" style="margin-top:8px">中断原因：${esc(s.error)}</div>` : ''}`;
    if ($('#btnGatePass')) {
      const send = async (action) => {
        $('#btnGatePass').disabled = true;
        if ($('#btnGateReject')) $('#btnGateReject').disabled = true;
        await post(`/api/projects/${id}/autopilot-approve`, { action });
        pollAutopilot(id);
      };
      $('#btnGatePass').onclick = () => send('approve');
      $('#btnGateReject').onclick = () => send('reject');
    }
    if ($('#btnStopAuto')) {
      $('#btnStopAuto').onclick = async (ev) => {
        ev.target.disabled = true;
        ev.target.textContent = '正在停止…';
        await post(`/api/projects/${id}/autopilot-cancel`, {});
      };
    }
    if (s.running) setTimeout(() => pollAutopilot(id), 4000);
    else if (s.ok) {
      state.current = (await get('/api/projects/' + id)).project;
      renderScriptPage();
      paintFlow(state.current);
      toast('一键成片已完成，去「渲染合成」看成片', 'ok');
    } else if (s.error) {
      toast('全流程中断：' + s.error, 'err');
    }
  } catch (e) {
    box.innerHTML = `<div class="alert err">${esc(e.message)}</div>`;
  }
}

async function rhythmCheckScript() {
  const p = needProject(); if (!p) return;
  const text = ($('#scriptText')?.value || p.script?.raw || '').trim();
  if (!text) return toast('还没有剧本内容', 'err');
  const box = $('#rhythmCheckResult');
  box.innerHTML = '<div class="hint">正在校验…</div>';
  try {
    const r = await post('/api/projects/' + p.id + '/rhythm-check', { text });
    const c = r.check;
    box.innerHTML = `
      <div class="alert ${c.ok ? 'ok' : 'warn'}" style="margin-top:10px">
        ${esc(c.hook.passed ? '前 3 秒钩子 ✓' : '前 3 秒钩子 ✗')} ·
        反转 ${c.reversals.length} 处 · 最长空档 ${c.maxGap || 0} 秒 · 预计 ${c.seconds || 0} 秒
      </div>
      ${c.hook.passed ? '' : `<div class="hint">现在的开头是：「${esc(c.hook.text)}」</div>`}
      ${c.issues.length ? `<div class="alert warn" style="margin-top:8px">${c.issues.map((x) => '· ' + esc(x)).join('<br>')}</div>` : ''}
      ${c.suggestions.length ? `<div class="hint" style="margin-top:8px">${c.suggestions.map((x) => '· ' + esc(x)).join('<br>')}</div>` : ''}
      ${c.reversals.length ? `<div class="hint" style="margin-top:8px">反转点：${c.reversals.map((x) => `${x.at}s「${esc(x.word)}」`).join(' · ')}</div>` : ''}`;
  } catch (e) {
    box.innerHTML = `<div class="alert err">${esc(e.message)}</div>`;
  }
}

/* ===== 接入分镜脚本：换剧本时用，导入后全量重算提示词 ===== */
function paintSbImport(msg, kind = 'info') {
  const box = $('#sbImportOut');
  if (box) box.innerHTML = `<div class="alert ${kind}">${msg}</div>`;
}

async function importStoryboard() {
  const p = needProject(); if (!p) return;
  const text = $('#sbScriptText').value.trim();
  if (!text) return toast('先粘贴分镜脚本', 'err');
  const btn = $('#btnImportStoryboard');
  btn.disabled = true; btn.textContent = '解析中…';
  paintSbImport('正在解析分镜并重算全部提示词…');
  try {
    const r = await post('/api/projects/' + p.id + '/import-storyboard', {
      text, mode: $('#sbUseLLM')?.checked ? 'llm' : 'offline',
    });
    state.current = r.project;
    const warn = r.warn ? `<div class="alert warn" style="margin-top:8px">${esc(r.warn)}</div>` : '';
    const vfail = (r.vFailed || []).length
      ? `<div class="alert warn" style="margin-top:8px">视频提示词失败 ${r.vFailed.length} 镜：${r.vFailed.map((x) => `第${x.index}镜 ${esc(x.error)}`).join('；')}</div>`
      : '';
    paintSbImport(esc(r.summary), 'ok');
    if (warn || vfail) $('#sbImportOut').insertAdjacentHTML('beforeend', warn + vfail);
    if ($('#sbImportStat')) $('#sbImportStat').textContent = `${r.count} 镜 · ${r.engine === 'llm' ? '大模型' : '离线引擎'}`;
    renderScriptPage();
    toast(r.summary, 'ok');
  } catch (e) {
    paintSbImport(esc(e.message), 'warn');
    toast('导入失败：' + e.message, 'err');
  } finally {
    btn.disabled = false; btn.textContent = '解析并更新全部提示词';
  }
}

async function refreshPromptsOnly() {
  const p = needProject(); if (!p) return;
  const btn = $('#btnRefreshPromptsOnly');
  btn.disabled = true; btn.textContent = '重算中…';
  paintSbImport('正在按当前分镜重算生图提示词与视频提示词…');
  try {
    const r = await post('/api/projects/' + p.id + '/prompts', {
      mode: $('#sbUseLLM')?.checked ? 'llm' : 'offline',
    });
    state.current = r.project;
    paintSbImport(`已将 ${r.project.shots.length} 镜的生图提示词与视频提示词全部重算（${r.engine === 'llm' ? '大模型' : '离线引擎'}）${r.warn ? ' · ' + esc(r.warn) : ''}`, 'ok');
    renderScriptPage();
    toast('提示词已重算', 'ok');
  } catch (e) {
    paintSbImport(esc(e.message), 'warn');
  } finally {
    btn.disabled = false; btn.textContent = '仅重算提示词';
  }
}

async function splitScript() {
  const p = needProject(); if (!p) return;
  const text = $('#scriptText').value;
  if (!text.trim()) return toast('请先粘贴剧本内容', 'err');
  const opts = {};
  Array.from($('#cleanOpts').selectedOptions).forEach((o) => { opts[o.value] = true; });
  const r = await post('/api/projects/' + p.id + '/script', {
    text, opts, mode: $('#splitMode').value, target: Number($('#splitTarget').value),
  });
  state.current = (await get('/api/projects/' + p.id)).project;
  $('#scriptText').value = state.current.script.raw;
  renderScriptPage();
  if (r.scriptPkg) {
    paintScriptPkg({ ...r.scriptPkg, summary: `第 ${r.scriptPkg.table.length} 镜 · 文案已更新，三层脚本自动重算` });
  }
  toast(`已切分为 ${r.count} 个镜头`, 'ok');
  rhythmCheckScript();
}

function paintScriptPkg(r) {
  const table = r.table || [];
  const box = $('#scriptJsonOut');
  if (!box) return;
  box.innerHTML = `
    <div class="hint" style="margin-bottom:8px">${esc(r.summary || '')} · 分镜层 ${table.length} 行</div>
    <div class="row" style="margin-bottom:8px">
      <button id="btnScriptJsonCopy">复制 JSON</button>
      <button id="btnScriptJsonCsv">复制分镜表 CSV</button>
      <span class="hint">${esc(r.jsonFile || '')}</span>
    </div>
    <div style="max-height:420px;overflow:auto"><table class="grid"><thead><tr>
      <th>镜头号</th><th>时长</th><th>景别</th><th>运镜</th><th>画面描述</th><th>台词/配音</th><th>音效&音乐</th><th>生视频动态描述</th>
    </tr></thead><tbody>${table.map((row) => `<tr>
      <td>${esc(row.镜头号)}</td><td>${esc(row.时长)}</td><td>${esc(row.景别)}</td><td>${esc(row.运镜)}</td>
      <td>${esc(row.画面描述)}</td><td>${esc(row.台词配音)}</td><td>${esc(row.音效音乐)}</td>
      <td class="hint">${esc(row.生视频动态描述)}</td>
    </tr>`).join('')}</tbody></table></div>`;
  const jsonTxt = JSON.stringify(r.scriptJson, null, 2);
  const csvTxt = ['镜头号,时长,景别,运镜,画面描述,台词配音,音效音乐,生视频动态描述']
    .concat(table.map((row) => [row.镜头号, row.时长, row.景别, row.运镜, row.画面描述, row.台词配音, row.音效音乐, row.生视频动态描述]
      .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))).join('\r\n');
  const c1 = $('#btnScriptJsonCopy');
  const c2 = $('#btnScriptJsonCsv');
  if (c1) c1.onclick = () => copyText(jsonTxt, '三层 JSON');
  if (c2) c2.onclick = () => copyText(csvTxt, '分镜表 CSV');
}

async function exportScriptJson(useAI) {
  const p = needProject(); if (!p) return;
  if (!(p.shots || []).length) return toast('还没有分镜，先切分剧本', 'err');
  const btn = $('#btnExportScriptJson');
  const btnAI = $('#btnExportScriptJsonAI');
  if (btn) btn.disabled = true;
  if (btnAI) btnAI.disabled = true;
  try {
    if (useAI) toast('正在用大模型按视觉总监契约重写，稍等…', 'ok');
    const r = await post(`/api/projects/${p.id}/script-json`, { ai: !!useAI });
    paintScriptPkg(r);
    toast(`已生成 ${(r.table || []).length} 镜三层脚本`, 'ok');
  } catch (e) { toast(e.message, 'err'); }
  finally {
    if (btn) btn.disabled = false;
    if (btnAI) btnAI.disabled = false;
  }
}

function renderPromptPage() {
  const p = state.current;
  if (!p) return;
  const llmCap = capData?.capabilities?.llm;
  const ls = $('#llmState');
  if (ls) {
    ls.innerHTML = llmCap?.status === 'ready'
      ? '<span class="badge ok">大模型可用</span>'
      : '<span class="badge">大模型未接入</span> <a href="#" data-go-llm style="color:var(--brand)">去接入</a>';
    const a = ls.querySelector('[data-go-llm]');
    if (a) a.onclick = (e) => { e.preventDefault(); goPage('apis'); };
  }
  if (!p.shots.length) {
    $('#promptTable').innerHTML = '<div class="empty">请先在「剧本分镜」中导入剧本</div>';
  } else if (!p.shots.some((s) => s.promptEn)) {
    $('#promptTable').innerHTML = '<div class="empty">点击上方「生成全部提示词」</div>';
  } else {
    $('#promptTable').innerHTML = `<table class="grid"><thead><tr>
      <th style="width:46px">镜号</th><th style="width:170px">画面描述</th><th>英文提示词</th><th style="width:70px">景别</th>
      </tr></thead><tbody>${p.shots.map((s) => `
      <tr><td class="num">${s.index}</td>
      <td>${esc(s.sceneZh)}</td>
      <td><textarea rows="3" data-pe="${s.index}">${esc(s.promptEn)}</textarea></td>
      <td>${esc(s.camera)}</td></tr>`).join('')}</tbody></table>`;
    $$('#promptTable [data-pe]').forEach((t) => {
      t.onchange = async () => {
        const shot = state.current.shots.find((x) => x.index === Number(t.dataset.pe));
        shot.promptEn = t.value;
        await persistProject();
      };
    });
  }
  const cast = p.characters || [];
  const scenes = p.scenes || [];
  const summary = $('#castSummary');
  if (summary) {
    summary.innerHTML = (cast.length || scenes.length)
      ? `<b>${cast.length}</b> 个角色 · <b>${scenes.length}</b> 个场景：
         ${cast.slice(0, 8).map((c) => `<span class="badge">${esc(c.name)}</span>`).join(' ')}
         ${cast.length > 8 ? '…' : ''}
         <div style="margin-top:6px">命中角色名的镜头会自动带上「外貌 + 服装」描述，保证前后一致。</div>`
      : '还没有角色设定。到「角色场景」页添加角色与场景，提示词的一致性会明显提升。';
  }
  paintCinematic();
}

async function paintCinematic() {
  if (!$('#cineCamera')) return;
  if (!state.cineLib) {
    try { state.cineLib = (await get('/api/cinematic/library')).cameraMoves || []; } catch { state.cineLib = []; }
  }
  const sel = $('#cineCamera');
  if (sel && !sel.options.length) {
    sel.innerHTML = state.cineLib.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  }
  if ($('#cineLib')) {
    $('#cineLib').innerHTML = state.cineLib.filter((c) => c.id !== 'auto').slice(0, 9)
      .map((c) => `<span class="badge">${esc(c.name)}</span> ${esc(c.hint || '')}`).join(' 　');
  }
  const btn = $('#btnCinePrompts');
  if (btn) btn.onclick = enhanceCinematic;
}

async function enhanceCinematic() {
  const p = needProject(); if (!p) return;
  const btn = $('#btnCinePrompts');
  btn.disabled = true; btn.textContent = '增强中…';
  $('#cineState').textContent = '正在按运镜与动作结构重写提示词…';
  try {
    const r = await post('/api/projects/' + p.id + '/prompts-cinematic', {
      camera: $('#cineCamera').value,
    });
    state.current = r.project;
    $('#cineState').textContent = r.summary;
    $('#cineResult').innerHTML = `<div class="alert ok">${esc(r.summary)}</div>
      <div class="hint">示例（第 ${r.preview[0]?.index} 镜 · ${esc(r.preview[0]?.camera || '')} · 种子 ${r.preview[0]?.seed}）：<br>
      <span class="mono" style="font-size:12px">${esc(r.preview[0]?.promptEn || '')}</span></div>`;
    renderPromptPage();
    toast(r.summary, 'ok');
  } catch (e) {
    $('#cineState').textContent = '';
    $('#cineResult').innerHTML = `<div class="alert err">${esc(e.message)}</div>`;
  } finally {
    btn.disabled = false; btn.textContent = '批量增强全部镜头';
  }
}

async function saveStyleSettings() {
  const p = needProject(); if (!p) return;
  const style = {
    ...p.style,
    promptLang: $('#stylePromptLang').value === 'en' ? 'en' : 'zh',
    promptPrefix: $('#stylePrefix').value.trim(),
    promptSuffix: $('#styleSuffix').value.trim(),
    negative: $('#styleNegative').value.trim(),
    motion: $('#styleMotion').value,
  };
  try {
    const r = await post('/api/projects/' + p.id, { style });
    state.current = r.project;
    toast('风格设置已保存', 'ok');
  } catch (e) {
    toast('保存失败：' + e.message, 'err');
  }
}

async function genPrompts() {
  const p = needProject(); if (!p) return;
  $('#promptResult').innerHTML = '<div class="hint">正在生成…（没有分镜会用正文自动切分）</div>';
  const r = await post('/api/projects/' + p.id + '/prompts', { mode: $('#promptEngine').value });
  state.current = r.project;
  $('#promptResult').innerHTML = `${r.autoSplit ? `<div class="alert info">没有分镜，已按每镜 ${p.split?.target || 66} 字自动切成 ${r.autoSplit} 镜</div>` : ''}`
    + (r.engine === 'llm'
      ? `<div class="alert ok">已使用大模型生成${r.warn ? '（部分降级）' : ''}</div>${r.warn ? `<div class="alert warn">${esc(r.warn)}</div>` : ''}`
      : `<div class="alert info">${r.warn ? esc(r.warn) : '已使用离线引擎生成，可直接复制到即梦 / MJ / SD 使用'}</div>`);
  renderPromptPage();
  toast(r.autoSplit ? `已自动切分 ${r.autoSplit} 镜并生成提示词` : '提示词生成完成', 'ok');
}

function shotImgs(s) {
  const list = (s.images || []).filter(Boolean);
  if (s.image && !list.includes(s.image)) list.unshift(s.image);
  return list;
}

async function exportStoryboard() {
  const p = needProject(); if (!p) return;
  const btn = $('#btnStoryboard');
  btn.disabled = true; btn.textContent = '编译中…';
  try {
    const r = await post('/api/projects/' + p.id + '/storyboard', {});
    const j = '/api/file?path=' + encodeURIComponent(r.jsonFile);
    const a = '/api/file?path=' + encodeURIComponent(r.anchorFile);
    const anchors = (r.anchors || []).map((x) => `${x.tag}=${x.name}`).join('，') || '暂无角色参考图';
    $('#imageTable').insertAdjacentHTML('afterbegin',
      `<div class="alert ok" style="margin-bottom:10px">${esc(r.summary)}
       　<a href="${j}" download style="color:var(--brand)">下载分镜 JSON</a>
       　<a href="${a}" download style="color:var(--brand)">下载图片锚定对照</a>
       <div class="hint" style="margin-top:6px">锚定：${esc(anchors)}</div></div>`);
    toast('分镜 JSON 已生成', 'ok');
  } catch (e) { toast(e.message, 'err'); }
  finally { btn.disabled = false; btn.textContent = '导出分镜 JSON'; }
}

async function openShotPrompts(index) {
  const p = state.current;
  const s = p && p.shots.find((x) => x.index === index);
  if (!s) return;
  const stored = (s.imagePrompts || []).filter((x) => x && x.prompt);
  let list = stored;
  let note = '';
  if (!list.length) {
    try {
      const r = await post('/api/projects/' + p.id + '/shot-prompts', { index, count: 4 });
      list = r.prompts || [];
      note = `本镜还没按新规则生成过配图，下面是生成时将采用的 ${list.length} 条机位提示词；重新点「生成配图」后每张图会各用一条。`;
    } catch (e) { toast(e.message, 'err'); }
  }
  openModal(`第 ${index} 镜 · 配图提示词（Seedance 七要素）`, (root) => {
    if (!list.length) {
      root.innerHTML = '<div class="empty">还没有可用的配图提示词，请先在「画面提示词」生成该镜描述。</div>';
      return;
    }
    root.innerHTML = (note ? `<div class="alert info" style="margin-bottom:10px">${esc(note)}</div>` : '')
      + list.map((it, k) => `
      <div style="border:1px solid #e5e8ef;border-radius:8px;padding:10px;margin-bottom:10px;background:#fafbfc">
        <div class="row" style="margin-bottom:6px"><b>${k + 1}. ${esc(it.label || '机位')}</b>
          <div class="spacer"></div><button class="sm" data-copy="${k}">复制</button></div>
        <pre class="mono" style="white-space:pre-wrap;margin:0;font-size:12px;line-height:1.6;color:#334">${esc(it.prompt)}</pre>
      </div>`).join('');
    root.querySelectorAll('[data-copy]').forEach((b) => {
      b.onclick = () => {
        const text = list[Number(b.dataset.copy)].prompt;
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(text).then(() => toast('已复制该条提示词', 'ok'))
            .catch(() => toast('复制失败，请手动选中文本', 'err'));
        } else {
          toast('当前环境不支持自动复制，请手动选中', '');
        }
      };
    });
  });
}

function renderImagePage() {
  const p = state.current;
  const imgCap = capData?.capabilities?.image;
  const st = $('#imgApiState');
  if (st) {
    if (imgCap?.status === 'ready') {
      st.innerHTML = `<span class="badge ok">图片生成已就绪</span> ${esc(imgCap.model || '')} · 将按每镜的提示词串行出图`;
    } else {
      st.innerHTML = `<span class="badge">图片生成未就绪</span> 到「能力接入」填写后即可一键出图；也可以跳过，手动挂接文件夹`;
    }
  }
  const vidCap = capData?.capabilities?.video;
  const vst = $('#vidApiState');
  if (vst) {
    if (vidCap?.status === 'ready') {
      vst.innerHTML = `<span class="badge ok">视频生成已就绪</span> ${esc(vidCap.model || '')} · 每镜 4–12 秒，串行生成 · 生成前会先报价，确认后才扣费`;
    } else {
      vst.innerHTML = `<span class="badge">视频生成未就绪</span> 到「能力接入」填写 Key 后可用；也可以手动挂接已有视频`;
    }
    /* 本月视频花费：异步拉取，不阻塞渲染 */
    get('/api/cost').then((r) => {
      const l = r.ledger || {};
      const el = $('#vidApiState');
      if (!el) return;
      const over = l.remaining <= 0;
      el.innerHTML += ` <span class="badge ${over ? 'err' : ''}">本月视频 ¥${l.spent ?? 0} / 预算 ¥${l.budget ?? 200}（单价 ¥${l.unitPrice}/秒，对标${l.benchmark?.label || '哩布哩布'} ¥${l.benchmark?.perSecond}/秒）</span>`;
    }).catch(() => { /* 忽略 */ });
  }
  if (!p || !p.shots.length) {
    $('#imageTable').innerHTML = '<div class="empty">请先在「剧本分镜」中导入剧本</div>';
    return;
  }
  const done = p.shots.filter((s) => shotImgs(s).length).length;
  const drafts = p.shots.filter((s) => s.draftImage).length;
  const vids = p.shots.filter((s) => s.video).length;
  const imgTotal = p.shots.reduce((n, s) => n + shotImgs(s).length, 0);
  const few = p.shots.filter((s) => shotImgs(s).length > 0 && shotImgs(s).length < 4).map((s) => s.index);
  const rateOf = (s) => {
    const a = Number(s.attempts) || 0;
    const ad = Number(s.adopted) || 0;
    return ad ? a / ad : (a || 0);
  };
  const totalAttempts = p.shots.reduce((x, s) => x + (Number(s.attempts) || 0), 0);
  const totalAdopted = p.shots.reduce((x, s) => x + (Number(s.adopted) || 0), 0);
  const overall = totalAdopted ? totalAttempts / totalAdopted : 0;
  const over = p.shots.filter((s) => rateOf(s) > 2.5).map((s) => s.index);
  const mb = $('#metricsBox');
  if (mb) {
    mb.innerHTML = `<div class="alert ${over.length ? 'warn' : 'ok'}" style="margin:0">
      废片系数 <b>${overall ? overall.toFixed(2) + '×' : '—'}</b>
      （共生成 ${totalAttempts} 次 / 采用 ${totalAdopted} 张）
      ${over.length ? ` · <b>${over.length} 镜超过 2.5×</b>：第 ${over.join('、')} 镜，建议改提示词或换参考图，别继续硬抽` : ' · 整体健康'}
    </div>`;
  }
  if ($('#previewState')) {
    $('#previewState').textContent = `已预演 ${drafts} / ${p.shots.length} 镜 · 已出正片 ${done} 镜`;
  }
  $('#imageTable').innerHTML = `<div class="hint" style="margin-bottom:10px">
      已配图 <b>${done}</b> / ${p.shots.length} 镜 · 共 <b>${imgTotal}</b> 张（每镜目标 ≥4 张）
      ${few.length ? ` · <span class="badge warn">不足 4 张：第 ${few.join('、')} 镜</span>` : ''}
      ${vids ? ` · 已挂视频 <b>${vids}</b> 镜（这些镜头渲染时优先用视频画面）` : ''}</div>
    <table class="grid"><thead><tr><th style="width:34px">选</th><th style="width:46px">镜号</th><th style="width:180px">画面（4 机位）</th>
    <th style="width:200px">原文</th><th>英文提示词（复制去生成）</th><th style="width:120px">操作</th></tr></thead>
    <tbody>${p.shots.map((s) => {
    const rate = rateOf(s);
    const imgs = shotImgs(s);
    return `
    <tr data-i="${s.index}">
      <td><input type="checkbox" data-pick="${s.index}" ${imgs.length ? 'checked disabled' : (s.draftImage ? 'checked' : '')} /></td>
      <td class="num">${s.index}${s.video ? '<br><span class="badge ok">视频</span>' : ''}${s.videoTier === 'premium' ? '<br><span class="badge ok">付费镜</span>' : ''}${s.videoTier === 'premium-fallback' ? '<br><span class="badge warn">付费补位</span>' : ''}${rate > 2.5 ? `<br><span class="badge err">${rate.toFixed(1)}×</span>` : (rate ? `<br><span class="badge">${rate.toFixed(1)}×</span>` : '')}</td>
      <td>${s.video
        ? `<div class="vthumb" data-play="${esc(s.video)}" title="点击播放：${esc(s.video)}">
             <video muted preload="metadata" src="/api/file?path=${encodeURIComponent(s.video)}&t=${Date.now()}"></video>
             <span class="vplay">▶</span></div>`
        : (imgs.length
          ? `<div class="shotimgs">${imgs.map((f, k) => {
            const pv = (s.imagePrompts || []).find((x) => x.file === f);
            return `<img class="thumb" src="/api/file?path=${encodeURIComponent(f)}&thumb=1&t=${Date.now()}" title="${esc(pv?.label || `第 ${k + 1} 张`)} · 悬停看大图" />`;
          }).join('')}</div>
             <div class="badge ${imgs.length >= 4 ? 'ok' : 'warn'}" style="margin-top:2px">${imgs.length} 张</div>`
          : (s.draftImage
            ? `<img class="thumb" src="/api/file?path=${encodeURIComponent(s.draftImage)}&thumb=1&t=${Date.now()}" title="低清预演，勾选后点「晋级 2K」" /><div class="badge warn" style="margin-top:2px">预演</div>`
            : '<div class="thumb-empty">未配图</div>'))}</td>
      <td><div style="max-height:70px;overflow:auto;color:var(--muted)">${esc(s.text.slice(0, 90))}</div></td>
      <td><textarea rows="2" readonly style="background:#fafbfc">${esc(s.promptEn)}</textarea>
        <button class="sm" data-prompts="${s.index}" style="margin-top:4px">看 4 条机位提示词</button></td>
      <td>
        <button class="sm" data-up="${s.index}">上传</button>
        <button class="sm" data-genvid="${s.index}">生成视频</button>
        <button class="sm" data-clr="${s.index}">清除</button>
      </td>
    </tr>`;
  }).join('')}</tbody></table>`;

  $$('#imageTable [data-up]').forEach((b) => { b.onclick = () => pickUpload(b.dataset.up); });
  $$('#imageTable [data-genvid]').forEach((b) => { b.onclick = () => genVideoOne(b.dataset.genvid); });
  $$('#imageTable [data-play]').forEach((el) => { el.onclick = () => openVideoModal(el.dataset.play); });
  $$('#imageTable [data-prompts]').forEach((b) => { b.onclick = () => openShotPrompts(Number(b.dataset.prompts)); });
  $$('#imageTable [data-clr]').forEach((b) => {
    b.onclick = async () => {
      const shot = state.current.shots.find((x) => x.index === Number(b.dataset.clr));
      shot.image = ''; shot.images = []; shot.imagePrompts = []; shot.draftImage = ''; shot.placeholder = false;
      await persistProject(); renderImagePage();
    };
  });
  $$('#imageTable tr').forEach((tr) => {
    tr.ondragover = (e) => { e.preventDefault(); tr.style.background = '#eef2ff'; };
    tr.ondragleave = () => { tr.style.background = ''; };
    tr.ondrop = async (e) => {
      e.preventDefault(); tr.style.background = '';
      const f = e.dataTransfer.files?.[0];
      if (f) uploadShotFile(tr.dataset.i, f);
    };
  });
  loadMotionAssess(state.current);
}

/* 成本分级路由：三级 render_mode 统计看板 + 配额 / 降级 / 省钱估算 */
const MODE_LABEL = { static_2D: '静态2D', micro_video: '微动态', high_dynamic: '高燃付费' };
const MODE_HINT = {
  static_2D: 'video_prompt 为空 · FFmpeg 镜头推拉 · 0 元',
  micro_video: 'Agnes 首帧 + FFmpeg 微运镜 · 0 元',
  high_dynamic: 'Seedance 低动态防崩坏 · 成片 ≤3 秒 · 剪辑白闪',
};

function paintRenderPlan(plan) {
  const box = $('#renderPlanBoard');
  if (!box || !plan) return;
  const c = plan.counts || {};
  const highCnt = (plan.highIndices || []).length;
  const freeCnt = Math.max(0, plan.total - highCnt);
  const saved = Math.round(freeCnt * 4 * 0.5 * 10) / 10;   // 每镜按 4 秒 × 0.5 元/秒估算
  const rate = Math.round(freeCnt / Math.max(1, plan.total) * 100);
  box.innerHTML = `<div class="render-plan">
    <div class="render-plan-head"><b>成本分级路由</b><span class="hint">全片 ${plan.total} 镜 · high_dynamic 配额 ${plan.quota}（${Math.round((plan.ratio || 0) * 100)}%）· 单镜成片 ≤${plan.capSeconds} 秒</span></div>
    <div class="render-chips">
      <span class="render-chip st">static_2D <b>${c.static_2D || 0}</b> 镜 · 0 元</span>
      <span class="render-chip mi">micro_video <b>${c.micro_video || 0}</b> 镜 · 0 元</span>
      <span class="render-chip hi">high_dynamic <b>${c.high_dynamic || 0}</b> 镜 · 付费</span>
    </div>
    <div class="hint">高燃镜：第 ${highCnt ? plan.highIndices.join('、') : '无'} 镜${plan.downgradedIndices?.length ? `；超 15% 配额被降级为免费微动态：第 ${plan.downgradedIndices.join('、')} 镜` : ''}。<b>${rate}%</b> 的镜头不消耗视频算力，对比「全片每镜都生成 4 秒视频」的原方案约省 <b>${saved} 元</b>。</div>
  </div>`;
}

async function loadMotionAssess(p) {
  if (!p || !p.id) return;
  const box = $('#vidMotionSummary');
  try {
    const m = await get('/api/projects/' + p.id + '/motion-assess');
    const map = new Map((m.shots || []).map((x) => [x.index, x]));
    $$('#imageTable tr[data-i]').forEach((tr) => {
      const info = map.get(Number(tr.dataset.i));
      const cell = tr.querySelector('td.num');
      if (!info || !cell || cell.querySelector('.motion-tag')) return;
      const tag = document.createElement('span');
      const mode = info.render_mode || 'static_2D';
      tag.className = 'badge motion-tag ' + (mode === 'high_dynamic' ? 'ok' : (mode === 'micro_video' ? 'warn' : ''));
      tag.textContent = MODE_LABEL[mode] || mode;
      tag.title = `${MODE_HINT[mode] || ''}（${info.renderScore || 0} 分）${info.downgraded ? ' · 超配额降级' : ''}${info.renderReasons?.length ? ' · ' + info.renderReasons.join(' · ') : ''}`;
      cell.appendChild(document.createElement('br'));
      cell.appendChild(tag);
    });
    paintRenderPlan(m.renderPlan);
    if (box) {
      const s = m.summary || {};
      box.className = 'alert ' + (s.needVideo ? 'info' : 'ok');
      box.innerHTML = `成本分级路由：<b>${s.needVideo || 0}</b> 镜 high_dynamic 需要付费视频（API 实付约 <b>${s.videoSeconds || 0}</b> 秒 ≈ <b>${s.estimatedCost || 0} 元</b>），`
        + `<b>${s.saveShots || 0}</b> 镜走免费通道（static_2D 空提示词 / micro_video 运镜，0 元）。全片成片 ${s.totalSeconds || 0} 秒。`
        + `<br><span class="hint">只有 high_dynamic 才给 Seedance 发请求；付费前仍会先报价并等你确认。其余镜头用 Agnes 首帧 + FFmpeg 缩放动画成片。</span>`;
    }
  } catch (e) {
    if (box) { box.className = 'alert warn'; box.textContent = '成本分级评估失败：' + e.message; }
  }
}

/* 免费通道：Agnes 首帧 + FFmpeg zoompan 缩放动画，0 元，不请求任何付费视频接口 */
async function runFreeMotion() {
  const p = needProject(); if (!p) return;
  const btn = $('#btnFreeMotion');
  const box = $('#freeMotionResult');
  const autoImage = !!$('#freeMotionAutoImage')?.checked;
  const force = !!$('#freeMotionForce')?.checked;
  btn.disabled = true;
  btn.textContent = '本地生成中…';
  box.innerHTML = '<div class="alert info">正在用 FFmpeg 为 static_2D / micro_video 镜生成缩放动画（0 元，不请求任何付费视频接口）…</div>';
  try {
    const r = await post('/api/projects/' + p.id + '/free-motion', { autoImage, force });
    state.current = r.project;
    const failed = (r.results || []).filter((x) => !x.ok && !x.skipped);
    box.innerHTML = `<div class="alert ${failed.length ? 'warn' : 'ok'}">${esc(r.summary)}`
      + (failed.length ? '<br>失败：' + failed.map((f) => `第${f.index}镜 ${esc(f.error || f.reason || '')}`).join('<br>') : '')
      + '</div>';
    renderImagePage();
    if (state.current) loadMotionAssess(state.current);
    toast(r.summary, failed.length ? '' : 'ok');
  } catch (e) {
    box.innerHTML = `<div class="alert err">${esc(e.message)}</div>`;
    toast(e.message, 'err');
  } finally {
    btn.disabled = false;
    btn.textContent = '一键免费运镜补齐（0 元）';
  }
}

function pickUpload(index) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = () => { if (input.files[0]) uploadShotFile(index, input.files[0]); };
  input.click();
}

async function uploadShotFile(index, file) {
  const p = needProject(); if (!p) return;
  const fd = new FormData();
  fd.append('meta', JSON.stringify({ index: Number(index) }));
  fd.append('file', file);
  try {
    const res = await fetch('/api/projects/' + p.id + '/upload', { method: 'POST', body: fd });
    const j = await res.json();
    if (!j.ok) throw new Error(j.error);
    state.current = j.project;
    renderImagePage();
    toast('图片已上传', 'ok');
  } catch (e) { toast('上传失败：' + e.message, 'err'); }
}

async function scanImageDir(dir) {
  if (!dir || !dir.trim()) return;
  try {
    const r = await get('/api/library?kind=images&dir=' + encodeURIComponent(dir));
    $('#imgScanInfo').textContent = `扫描到 ${r.items.length} 张图片`;
  } catch { $('#imgScanInfo').textContent = '目录不可读'; }
}

async function assocImages() {
  const p = needProject(); if (!p) return;
  const dir = $('#imgDir').value.trim();
  if (!dir) return toast('请先选择图片目录', 'err');
  const start = Number($('#imgStartIndex').value) || 1;
  const targets = p.shots.filter((s) => s.index >= start).map((s) => s.index);
  const r = await post('/api/projects/' + p.id + '/associate', { kind: 'image', dir, shots: targets });
  state.current = r.project;
  renderImagePage();
  toast(`已挂接 ${r.associated} 张图片（目录共 ${r.available} 张）`, 'ok');
}

async function assocVideos() {
  const p = needProject(); if (!p) return;
  const dir = $('#vidDir').value.trim();
  if (!dir) return toast('请先选择视频目录', 'err');
  const start = Number($('#vidStartIndex').value) || 1;
  const targets = p.shots.filter((s) => s.index >= start).map((s) => s.index);
  const r = await post('/api/projects/' + p.id + '/associate', { kind: 'video', dir, shots: targets });
  state.current = r.project;
  renderImagePage();
  toast(`已挂接 ${r.associated} 段视频（目录共 ${r.available} 段）`, 'ok');
}

async function clearVideos() {
  const p = needProject(); if (!p) return;
  if (!p.shots.some((s) => s.video)) return toast('当前没有挂接视频');
  p.shots.forEach((s) => { s.video = ''; });
  await persistProject();
  renderImagePage();
  toast('已清除全部视频挂接');
}

async function genVideos() {
  const p = needProject(); if (!p) return;
  const start = Number($('#genVidStart').value) || 1;
  const count = Math.max(1, Number($('#genVidCount').value) || 1);
  const targets = p.shots.filter((s) => s.index >= start).slice(0, count).map((s) => s.index);
  if (!targets.length) return toast('没有可生成的镜头', 'err');
  const btn = $('#btnGenVideos');
  btn.disabled = true;
  btn.textContent = '生成中…';
  $('#genVidResult').innerHTML = `<div class="alert info">正在按成本分级路由处理第 ${targets.join('、')} 镜：仅 high_dynamic 高燃镜会请求 Seedance（需先确认报价），其余镜头走免费通道，单镜通常 1–3 分钟，请勿关闭页面。</div>`;
  try {
    let r = await post('/api/projects/' + p.id + '/generate-videos', {
      shots: targets,
      force: !$('#vidSkipDone')?.checked,
      mode: 'auto',
    });
    /* 成本闸门：先报价，用户确认后才真正生成 */
    if (r.needConfirm) {
      $('#genVidResult').innerHTML = `<div class="alert info">${esc(r.message)}</div>`;
      if (!confirm(r.message + '\n\n点「确定」才开始生成并产生费用，点「取消」不花一分钱。')) {
        $('#genVidResult').innerHTML = '<div class="alert info">已取消，未产生任何费用。省钱建议：补齐静帧后直接用「渲染合成」，ffmpeg 运镜成片 0 元。</div>';
        btn.disabled = false;
        btn.textContent = '生成视频片段';
        return;
      }
      r = await post('/api/projects/' + p.id + '/generate-videos', {
        shots: targets,
        force: !$('#vidSkipDone')?.checked,
        mode: 'auto',
        confirm: true,
      });
    }
    state.current = r.project;
    const failed = r.results.filter((x) => !x.ok);
    const skippedMotion = r.skippedByMotion || [];
    let html = '';
    if (failed.length) {
      html = `<div class="alert warn">${esc(r.summary)}；失败原因：<br>${failed.map((f) => `第${f.index}镜 ${esc(f.error)}`).join('<br>')}</div>`;
    } else if (!r.results.length) {
      html = `<div class="alert info">${esc(r.summary || '没有需要生成的镜头')}</div>`;
    } else {
      html = `<div class="alert ok">${esc(r.summary)}，已挂接到对应镜头</div>`;
    }
    if (r.renderPlan) paintRenderPlan(r.renderPlan);
    if (skippedMotion.length) {
      html += `<div class="alert info" style="margin-top:8px">成本分级路由跳过 <b>${skippedMotion.length}</b> 镜（0 元，未请求付费视频接口）：<br>`
        + skippedMotion.map((x) => `第${x.index}镜 — ${esc(x.label)}${x.reasons?.length ? ' · ' + esc(x.reasons.join('、')) : ''}`).join('<br>')
        + `<br><span class="hint">这些镜的 video_prompt 为空或走微运镜，请用页面上方的「一键免费运镜补齐」本地成片。</span></div>`;
    }
    if (r.freePlan && r.freePlan.total) {
      html += `<div class="alert ok" style="margin-top:8px">免费通道：已有首帧 <b>${r.freePlan.ready.length}</b> 镜可一键运镜补齐，缺图 <b>${r.freePlan.needImages.length}</b> 镜待 Agnes 生图（第 ${r.freePlan.needImages.join('、') || '无'} 镜）。本地 FFmpeg 生成，0 元。</div>`;
    }
    $('#genVidResult').innerHTML = html;
    renderImagePage();
    toast(r.summary, failed.length ? '' : 'ok');
  } catch (e) {
    $('#genVidResult').innerHTML = `<div class="alert err">${esc(e.message)}</div>`;
    toast(e.message, 'err');
  } finally {
    btn.disabled = false;
    btn.textContent = '生成视频片段';
  }
}

async function genVideoOne(index) {
  const p = needProject(); if (!p) return;
  const shot = p.shots.find((s) => s.index === Number(index));
  if (!shot) return;
  $('#genVidResult').innerHTML = `<div class="alert info">正在生成第 ${shot.index} 镜的视频，单镜通常 1–3 分钟，请勿关闭页面。</div>`;
  try {
    let r = await post('/api/projects/' + p.id + '/generate-videos', { shots: [shot.index] });
    if (r.needConfirm) {
      $('#genVidResult').innerHTML = `<div class="alert info">${esc(r.message)}</div>`;
      if (!confirm(r.message + '\n\n点「确定」开始生成（产生费用），点「取消」不花钱。')) {
        $('#genVidResult').innerHTML = '<div class="alert info">已取消，未产生任何费用。</div>';
        return;
      }
      r = await post('/api/projects/' + p.id + '/generate-videos', { shots: [shot.index], confirm: true });
    }
    state.current = r.project;
    const bad = r.results.find((x) => !x.ok);
    const mode = (state.current.shots.find((s) => s.index === shot.index) || {}).render_mode || 'static_2D / micro_video';
    let msg;
    if (bad) msg = `<div class="alert warn">第${bad.index}镜生成失败：${esc(bad.error)}</div>`;
    else if (!r.results.length) msg = `<div class="alert info">第${shot.index}镜为 <b>${esc(mode)}</b> 免费通道，未请求 Seedance（0 元）。${(r.freePlan?.ready || []).length ? '点上方「一键免费运镜补齐」用 FFmpeg 生成缩放动画。' : '请先为它生成首帧配图，再一键免费运镜补齐。'}</div>`;
    else msg = `<div class="alert ok">第${shot.index}镜 high_dynamic 视频已生成（成片 ≤3 秒，低动态防崩坏），点左侧缩略图可播放</div>`;
    $('#genVidResult').innerHTML = msg;
    renderImagePage();
  } catch (e) {
    $('#genVidResult').innerHTML = `<div class="alert err">${esc(e.message)}</div>`;
    toast(e.message, 'err');
  }
}

function openVideoModal(filePath) {
  const src = filePath.startsWith('http') || filePath.startsWith('/')
    ? filePath
    : `/api/file?path=${encodeURIComponent(filePath)}`;
  const mask = document.createElement('div');
  mask.className = 'vmodal';
  mask.innerHTML = `<div class="vmodal-box">
      <div class="vmodal-head"><span class="mono">${esc(filePath)}</span><button class="sm">关闭</button></div>
      <video src="${src}" controls autoplay playsinline></video>
    </div>`;
  const close = () => mask.remove();
  mask.onclick = (e) => { if (e.target === mask || e.target.tagName === 'BUTTON') close(); };
  document.body.appendChild(mask);
  document.addEventListener('keydown', function esc2(e) {
    if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc2); }
  });
}

async function previewImages() {
  const p = needProject(); if (!p) return;
  const btn = $('#btnPreviewImages');
  btn.disabled = true;
  btn.textContent = '预演中…';
  $('#previewResult').innerHTML = '<div class="alert info">正在逐镜生成低清预演，请勿关闭页面。</div>';
  try {
    const r = await post('/api/projects/' + p.id + '/preview-images', { force: !$('#imgSkipDone')?.checked });
    state.current = r.project;
    const failed = r.results.filter((x) => !x.ok);
    $('#previewResult').innerHTML = `<div class="alert ${failed.length ? 'warn' : 'ok'}">${esc(r.summary)}（${esc(r.previewSize || '')}）
      ${failed.length ? `<br>失败：${failed.slice(0, 6).map((f) => `第${f.index}镜 ${esc(f.error)}`).join('<br>')}` : '，已自动勾选，确认画面对味后点「② 晋级 2K」'}</div>`;
    renderImagePage();
    toast(r.summary, failed.length ? '' : 'ok');
  } catch (e) {
    $('#previewResult').innerHTML = `<div class="alert err">${esc(e.message)}</div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = '① 生成全部低清预演';
  }
}

async function promoteImages() {
  const p = needProject(); if (!p) return;
  const picked = $$('#imageTable [data-pick]')
    .filter((el) => el.checked && !el.disabled)
    .map((el) => Number(el.dataset.pick))
    .sort((a, b) => a - b);
  if (!picked.length) return toast('先勾选要晋级的镜头', 'err');
  const btn = $('#btnPromoteImages');
  btn.disabled = true;
  btn.textContent = '晋级中…';
  $('#previewResult').innerHTML = `<div class="alert info">正在把第 ${picked.join('、')} 镜晋级为 2K 正片…</div>`;
  try {
    const r = await post('/api/projects/' + p.id + '/promote-images', { shots: picked, force: !$('#imgSkipDone')?.checked });
    state.current = r.project;
    const failed = r.results.filter((x) => !x.ok);
    $('#previewResult').innerHTML = `<div class="alert ${failed.length ? 'warn' : 'ok'}">${esc(r.summary)}
      ${failed.length ? `<br>失败：${failed.map((f) => `第${f.index}镜 ${esc(f.error)}`).join('<br>')}` : ''}</div>`;
    renderImagePage();
    toast(r.summary, failed.length ? '' : 'ok');
  } catch (e) {
    $('#previewResult').innerHTML = `<div class="alert err">${esc(e.message)}</div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = '② 勾选的预演晋级 2K';
  }
}

async function genImages() {
  const p = needProject(); if (!p) return;
  const missing = p.shots.filter((s) => !s.promptEn).length;
  if (missing === p.shots.length) return toast('请先到「画面提示词」生成提示词', 'err');
  if (missing) toast(`有 ${missing} 个镜头没有提示词，会被跳过`, '');
  const btn = $('#btnGenImages');
  btn.disabled = true;
  btn.textContent = '生成中…';
  $('#imgGenResult').innerHTML = '<div class="alert info">正在逐镜生成，请勿关闭页面。</div>';
  try {
    const count = Math.max(1, Math.min(Number($('#imgCount')?.value) || 4, 8));
    const r = await post('/api/projects/' + p.id + '/generate-images', { force: !$('#imgSkipDone')?.checked, count });
    state.current = r.project;
    const failed = r.results.filter((x) => !x.ok);
    $('#imgGenResult').innerHTML = failed.length
      ? `<div class="alert warn">${esc(r.summary)}；失败原因：<br>${failed.slice(0, 6).map((f) => `第${f.index}镜 ${esc(f.error)}`).join('<br>')}</div>`
      : `<div class="alert ok">${esc(r.summary)}，已自动挂接到对应镜头</div>`;
    renderImagePage();
    toast(r.summary, failed.length ? '' : 'ok');
  } catch (e) {
    $('#imgGenResult').innerHTML = `<div class="alert err">${esc(e.message)}</div>`;
    toast('生成失败：' + e.message, 'err');
  } finally {
    btn.disabled = false;
    btn.textContent = '为全部镜头生成配图';
  }
}

function renderAudioPage() {
  const p = state.current;
  if (!p) return;
  const configured = !!(state.settings?.tts?.enabled && state.settings?.tts?.hasKey);
  $('#ttsState').innerHTML = configured
    ? '<span class="badge ok">语音合成已就绪</span> 可直接为一镜或多镜生成配音'
    : '<span class="badge">语音合成未接入</span> 到「能力接入」填写后即可一键配音；也可以直接挂接已有音频，或保持静音。'
      + ' <a href="#" id="ttsGoCfg" style="color:var(--brand)">去接入</a>';
  const ttsGo = $('#ttsGoCfg');
  if (ttsGo) ttsGo.onclick = (e) => { e.preventDefault(); goPage('apis'); };
  const total = p.shots.reduce((a, s) => a + (Number(s.duration) || 0), 0);
  $('#totalDur').textContent = `预计成片时长 ${fmtTime(total)}`;
  if (!p.shots.length) {
    $('#timelineArea').innerHTML = '<div class="empty">尚未有分镜</div>';
    return;
  }
  let cur = 0;
  const voiceName = (s) => {
    const c = (p.characters || []).find((x) => x.id === s.speaker || x.name === s.speaker);
    return c ? `${c.name}${c.voice ? `·${c.voice}` : ''}` : '';
  };
  $('#timelineArea').innerHTML = p.shots.map((s) => {
    const start = cur; cur += Number(s.duration) || 0;
    const vn = voiceName(s);
    const sp = [...new Set((s.lines || []).filter((l) => l.kind === 'dialogue' && l.speaker).map((l) => l.speaker))];
    return `<div class="timeline-row">
      <div class="t">${fmtTime(start)}</div>
      <div class="c">${esc((s.narration || s.text || '').slice(0, 60))}
        <span class="badge">${(Number(s.duration) || 0).toFixed(1)}s</span>
        ${vn ? `<span class="badge">${esc(vn)}</span>` : ''}
        ${sp.length ? `<span class="badge ok">对白 ${esc(sp.join(' / '))}</span>` : ''}
        ${s.sfx ? `<span class="badge">环境音${s.sfxPreset ? '·' + esc(s.sfxPreset) : ''}</span>` : ''}
        ${s.video ? '<span class="badge">视频镜</span>' : ''}
        ${s.audio ? '<span class="badge ok">已配音</span>' : '<span class="badge">静音</span>'}</div>
    </div>`;
  }).join('');
}

async function assocAudio() {
  const p = needProject(); if (!p) return;
  const dir = $('#audDir').value.trim();
  if (!dir) return toast('请先选择音频目录', 'err');
  const start = Number($('#audStartIndex').value) || 1;
  const targets = p.shots.filter((s) => s.index >= start).map((s) => s.index);
  const r = await post('/api/projects/' + p.id + '/associate', { kind: 'audio', dir, shots: targets });
  await refreshDurations();
  toast(`已挂接 ${r.associated} 段配音`, 'ok');
}

async function synthTts() {
  const p = needProject(); if (!p) return;
  $('#ttsResult').innerHTML = '<div class="hint">正在合成，请稍候…（会先拆台词，再按角色音色逐句合成并合并）</div>';
  try {
    const r = await post('/api/projects/' + p.id + '/tts', {});
    state.current = r.project;
    const failed = r.results.filter((x) => !x.ok);
    const multi = r.results.filter((x) => x.speakers?.length).length;
    $('#ttsResult').innerHTML = failed.length
      ? `<div class="alert warn">${failed.length} 条失败：<br>${failed.slice(0, 5).map((f) => `第${f.index}镜 ${esc(f.error)}`).join('<br>')}</div>`
      : `<div class="alert ok">全部 ${r.results.length} 条配音合成成功${multi ? `，其中 ${multi} 镜含角色对白` : ''}，环境音已按画面自动补齐</div>`;
    await refreshDurations();
    toast('配音合成完成', 'ok');
  } catch (e) { $('#ttsResult').innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
}

async function assignVoices() {
  const p = needProject(); if (!p) return;
  const r = await post('/api/projects/' + p.id + '/assign-voices', { force: true });
  state.current = r.project;
  const list = (r.project.characters || []).map((c) => `${c.name} · ${c.voice || '未分配'}`);
  $('#ttsResult').innerHTML = `<div class="alert ok">已分配 ${list.length} 个角色音色：<br>${list.join('<br>')}</div>`;
  renderAudioPage();
  toast('角色音色已分配', 'ok');
}

async function autoSfx() {
  const p = needProject(); if (!p) return;
  $('#ttsResult').innerHTML = '<div class="hint">正在按画面生成环境音…</div>';
  try {
    const r = await post('/api/projects/' + p.id + '/auto-sfx', {});
    state.current = r.project;
    $('#ttsResult').innerHTML = `<div class="alert ok">${r.summary || '环境音已生成'}</div>`;
    renderAudioPage();
    toast('环境音已生成', 'ok');
  } catch (e) { $('#ttsResult').innerHTML = `<div class="alert err">${esc(e.message)}</div>`; }
}

async function refreshDurations() {
  const p = needProject(); if (!p) return;
  const r = await post('/api/projects/' + p.id + '/durations', {});
  state.current = r.project;
  renderAudioPage();
  toast('时长与字幕已刷新', 'ok');
}

async function exportProject(type) {
  const p = needProject(); if (!p) return;
  const r = await get('/api/projects/' + p.id + '/export?type=' + type);
  openModal('导出内容（已同时保存到 ' + r.file + '）', (root) => {
    const ta = document.createElement('textarea');
    ta.rows = 20; ta.value = r.content; ta.style.fontFamily = 'monospace';
    root.appendChild(ta);
    const btn = document.createElement('button');
    btn.className = 'primary'; btn.textContent = '复制到剪贴板'; btn.style.marginTop = '10px';
    btn.onclick = () => { navigator.clipboard.writeText(r.content); toast('已复制', 'ok'); };
    root.appendChild(btn);
  });
}

function splitList(v) {
  return String(v || '').split(/[,，、\s]+/).map((s) => s.trim()).filter(Boolean);
}


/* ===== AI 导演分镜 ===== */
let directorData = null;
let directorMode = 'std'; // std | hit
let directorPrompts = null;

async function ensureDirectorSpecs() {
  if (directorPrompts) return directorPrompts;
  const p = needProject(); if (!p) return null;
  const r = await get('/api/projects/' + p.id + '/director-prompt');
  directorPrompts = r;
  return r;
}

function paintDirectorSpec() {
  const box = $('#dirSpec');
  if (!box || !directorPrompts) return;
  const sys = directorMode === 'hit' ? directorPrompts.hitSystem : directorPrompts.system;
  box.innerHTML = `<pre class="dir-spec-pre">${esc(sys)}</pre>`;
  box.dataset.system = sys;
  const tag = $('#dirSpecTag');
  if (tag) tag.textContent = directorMode === 'hit' ? 'hit system prompt · 爆款总导演法则' : 'system prompt · 可复制给任意模型';
}

async function renderDirectorPage() {
  const p = state.current;
  if (p && !$('#dirScript').value.trim() && p.script?.raw) $('#dirScript').value = p.script.raw;
  paintDirectorMode();
  if ($('#dirSpec') && $('#dirSpec').dataset.loaded !== '1') {
    try {
      await ensureDirectorSpecs();
      paintDirectorSpec();
      $('#dirSpec').dataset.loaded = '1';
    } catch (e) {
      $('#dirSpec').innerHTML = `<div class="alert err">${esc(e.message)}</div>`;
    }
  }
}

function paintDirectorMode() {
  document.querySelectorAll('#dirMode .dir-mode-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.mode === directorMode);
  });
  const btn = $('#dirGenerate');
  if (btn) btn.textContent = directorMode === 'hit' ? '生成爆款分镜' : '生成导演分镜';
}

async function setDirectorMode(mode) {
  if (directorMode === mode) return;
  directorMode = mode;
  paintDirectorMode();
  if ($('#dirSpec')?.dataset.loaded === '1') {
    try { await ensureDirectorSpecs(); paintDirectorSpec(); } catch { /* 忽略 */ }
  }
}

async function generateDirector() {
  const p = needProject(); if (!p) return;
  const btn = $('#dirGenerate');
  const hit = directorMode === 'hit';
  btn.disabled = true; btn.textContent = hit ? '爆款推演中…' : '导演推演中…';
  $('#dirState').textContent = hit ? '正在定位 15 秒爆点…' : '正在切片与构图…';
  $('#dirBoards').innerHTML = '<div class="empty">导演正在推演，请稍候…</div>';
  $('#dirAudit').innerHTML = '';
  try {
    const r = await post('/api/projects/' + p.id + '/director-generate', {
      text: $('#dirScript').value.trim(),
      ai: $('#dirUseAI').checked,
      mode: directorMode,
    });
    directorData = r.data;
    paintDirector(r.data, r.summary, r.audit);
    toast(r.summary, 'ok');
  } catch (e) {
    $('#dirBoards').innerHTML = `<div class="alert err">${esc(e.message)}</div>`;
    toast('生成失败：' + e.message, 'err');
  } finally {
    btn.disabled = false; paintDirectorMode();
    $('#dirState').textContent = '';
  }
}

function paintDirector(data, summary, audit) {
  const boards = data?.storyboards || [];
  const isHit = !!audit || boards.some((b) => typeof b.audio === 'string');
  $('#dirCount').textContent = `${boards.length} 镜${audit ? ` · ${audit.totalSeconds}s` : ''}`;
  const info = data.project_info || {};
  $('#dirSummary').innerHTML = `
    <div class="dir-info"><b>${isHit ? '项目' : '风格核心'}</b><span>${esc(isHit ? info.title || '' : info.style_core || '')}</span></div>
    <div class="dir-info"><b>${isHit ? '统一风格' : '角色锚定'}</b><span>${esc(isHit ? info.style || '' : (info.characters || []).join(' / ') || '（无）')}</span></div>
    ${isHit && (info.characters || []).length ? `<div class="dir-info"><b>角色锚定</b><span class="clamp">${esc(info.characters.join(' / '))}</span></div>` : ''}
    ${data.warn ? `<div class="alert warn">${esc(data.warn)}</div>` : ''}
    ${summary ? `<div class="hint">${esc(summary)}</div>` : ''}`;
  paintAudit(audit);
  $('#dirBoards').innerHTML = boards.map((b) => {
    const emotion = b.emotion_core || b.emotion || '';
    const audio = typeof b.audio === 'string'
      ? b.audio
      : [b.audio?.bgm_sfx, b.audio?.dialogue].filter(Boolean).join('\n');
    return `
    <div class="dir-board${isHit ? ' hit' : ''}">
      <div class="dir-board-head">
        <span class="dir-sid">${esc(b.shot_id)}</span>
        <span class="dir-emotion">${esc(emotion)}</span>
        <span class="dir-dur">${Number(b.duration) || 4}s</span>
        <span class="dir-camera">${esc(b.camera)}</span>
      </div>
      <div class="dir-field"><b>首帧生图</b><pre>${esc(b.image_prompt)}</pre></div>
      <div class="dir-field"><b>图生视频</b><pre>${esc(b.video_prompt)}</pre></div>
      <div class="dir-field"><b>${isHit ? '音效 / 台词' : '声音设计'}</b><pre>${esc(audio)}</pre></div>
      ${b.qc_negative ? `<div class="dir-field"><b>质检约束</b><pre>${esc(b.qc_negative)}</pre></div>` : ''}
    </div>`;
  }).join('') || '<div class="empty">没有镜头</div>';
}

function paintAudit(audit) {
  const box = $('#dirAudit');
  if (!box) return;
  if (!audit) { box.innerHTML = ''; return; }
  const chip = (ok, text) => `<span class="dir-chip ${ok ? 'ok' : 'bad'}">${ok ? '✓' : '!'} ${esc(text)}</span>`;
  box.innerHTML = `
    <div class="dir-audit-head">爆款自检 <span class="dir-chip ${audit.ok ? 'ok' : 'bad'}">${audit.ok ? '通过' : '待优化'}</span></div>
    <div class="dir-audit-chips">
      ${chip(audit.firstSpectacle, '前 3 秒视觉奇观')}
      ${chip(audit.boomGaps.length === 0, `15 秒爆点密度${audit.boomGaps.length ? `（${audit.boomGaps.length} 处断档）` : ''}`)}
      ${chip(audit.abstractCount === 0, `抽象情绪词${audit.abstractCount ? `（${audit.abstractCount} 处）` : ''}`)}
      <span class="dir-chip">总时长 ${audit.totalSeconds}s / ${audit.shots} 镜</span>
    </div>
    ${audit.boomGaps.length ? `<ul class="dir-audit-list">${audit.boomGaps.map((g) => `<li>${esc(g)}</li>`).join('')}</ul>` : ''}`;
}

async function applyDirector() {
  const p = needProject(); if (!p) return;
  if (!directorData) return toast('请先生成分镜', 'err');
  const isHit = directorMode === 'hit' || (directorData.storyboards || []).some((b) => typeof b.audio === 'string');
  try {
    const r = await post('/api/projects/' + p.id + '/director-apply', { data: directorData, mode: isHit ? 'hit' : 'std' });
    state.current = r.project;
    $('#dirApplyState').textContent = `已写入 ${r.applied} 镜`;
    toast(`已应用到 ${r.applied} 个镜头`, 'ok');
  } catch (e) { toast('应用失败：' + e.message, 'err'); }
}

function exportDirector() {
  if (!directorData) return toast('请先生成分镜', 'err');
  const blob = new Blob([JSON.stringify(directorData, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `AI导演分镜-${Date.now()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('JSON 已导出', 'ok');
}

async function copyDirectorJson() {
  if (!directorData) return toast('请先生成分镜', 'err');
  try { await navigator.clipboard.writeText(JSON.stringify(directorData, null, 2)); toast('JSON 已复制', 'ok'); }
  catch { toast('复制失败，请手动选中', 'err'); }
}

async function copyDirectorSpec() {
  const text = $('#dirSpec')?.dataset.system || '';
  if (!text) return toast('规范尚未加载', 'err');
  try { await navigator.clipboard.writeText(text); toast('系统提示词已复制', 'ok'); }
  catch { toast('复制失败，请手动选中', 'err'); }
}

function renderCastPage() {
  const p = state.current; if (!p) return;
  const chars = p.characters || [];
  $('#castList').innerHTML = chars.map((c) => `
    <div class="cast-card" data-cid="${esc(c.id)}">
      <div class="cast-thumb">
        ${c.refImage
          ? `<img src="/api/file?path=${encodeURIComponent(c.refImage)}&thumb=1&t=${Date.now()}" alt="" />`
          : '<span>无参考图</span>'}
        <div class="cast-thumb-btns">
          <button class="sm" data-up>上传</button>
          <button class="sm" data-gen>生成</button>
        </div>
      </div>
      <div class="cast-fields">
        <div class="row">
          <label class="fld"><span>姓名</span><input data-f="name" value="${esc(c.name)}" /></label>
          <label class="fld"><span>别名</span><input data-f="aliases" value="${esc((c.aliases || []).join('，'))}" /></label>
          <label class="fld"><span>身份</span><input data-f="identity" value="${esc(c.identity)}" /></label>
          <label class="fld"><span>年龄</span><input data-f="age" value="${esc(c.age)}" style="width:80px" /></label>
        </div>
        <div class="row"><label class="fld grow"><span>性格</span><input data-f="personality" value="${esc(c.personality)}" /></label></div>
        <div class="row"><label class="fld grow"><span>外貌（长相 / 发型 / 体型）</span><textarea rows="2" data-f="appearance">${esc(c.appearance)}</textarea></label></div>
        <div class="row"><label class="fld grow"><span>服装</span><input data-f="costume" value="${esc(c.costume)}" /></label></div>
        <div class="row"><label class="fld grow"><span>英文描述（拼进提示词，建议英文）</span><input data-f="en" value="${esc(c.en)}" /></label></div>
        <div class="row">
          <label class="fld"><span>音色（该角色专属，配音时优先于全局音色）</span><input data-f="voice" value="${esc(c.voice || '')}" placeholder="alloy / nova / shimmer 等" style="width:220px" /></label>
          <label class="fld"><span>种子 Seed（可选，强化跨镜一致）</span><input data-f="seed" value="${esc(c.seed || '')}" placeholder="如 12345" style="width:140px" /></label>
        </div>
        <div class="row">
          <label class="fld"><span>系列 / IP</span><input data-f="series" value="${esc(c.series || '')}" placeholder="如：灰灰宇宙" style="width:160px" /></label>
          <label class="fld grow"><span>IP 备注（跨剧复用的记忆点）</span><input data-f="ipNote" value="${esc(c.ipNote || '')}" placeholder="左眉旧疤，永远穿深色长衫" /></label>
        </div>
      </div>
      <div class="cast-side">
        <button class="sm" data-ip>入 IP 库</button>
        <button class="sm" data-lib>存入主体库</button>
        <button class="sm danger" data-del>删除</button>
      </div>
    </div>`).join('') || '<div class="hint">还没有角色，先在上方添加。</div>';

  $$('#castList .cast-card').forEach((card) => {
    const id = card.dataset.cid;
    card.querySelectorAll('[data-f]').forEach((el) => {
      el.onchange = async () => {
        const c = (state.current.characters || []).find((x) => x.id === id);
        if (!c) return;
        const f = el.dataset.f;
        c[f] = f === 'aliases' ? splitList(el.value) : el.value;
        await persistProject();
        toast('已保存');
      };
    });
    card.querySelector('[data-up]').onclick = () => pickAssetFile('character', id);
    card.querySelector('[data-gen]').onclick = () => generateAsset('character', id);
    card.querySelector('[data-lib]').onclick = () => saveToLibrary('character', id);
    card.querySelector('[data-ip]').onclick = () => tagIp(id);
    card.querySelector('[data-del]').onclick = async () => {
      if (!confirm('删除这个角色设定？（不影响已有分镜）')) return;
      state.current.characters = state.current.characters.filter((x) => x.id !== id);
      await persistProject();
      renderCastPage();
    };
  });

  const props = p.props || [];
  if ($('#propList')) {
    $('#propList').innerHTML = props.map((o) => `
      <div class="cast-card">
        <div class="cast-thumb">
          ${o.refImage
            ? `<img src="/api/file?path=${encodeURIComponent(o.refImage)}&thumb=1&t=${Date.now()}" alt="" />`
            : '<span>无图</span>'}
        </div>
        <div class="cast-fields">
          <div class="row"><label class="fld"><span>道具名</span><input value="${esc(o.name)}" readonly /></label></div>
          <div class="row"><label class="fld grow"><span>描述</span><input value="${esc(o.desc || '')}" readonly /></label></div>
        </div>
      </div>`).join('') || '<div class="hint">还没有道具：点上方「从剧本识别角色与场景」会自动提取。</div>';
  }

  const scenes = p.scenes || [];
  $('#sceneList').innerHTML = scenes.map((s) => `
    <div class="cast-card" data-sid="${esc(s.id)}">
      <div class="cast-thumb">
        ${s.refImage
          ? `<img src="/api/file?path=${encodeURIComponent(s.refImage)}&thumb=1&t=${Date.now()}" alt="" />`
          : '<span>无参考图</span>'}
        <div class="cast-thumb-btns">
          <button class="sm" data-up>上传</button>
          <button class="sm" data-gen>生成</button>
        </div>
      </div>
      <div class="cast-fields">
        <div class="row">
          <label class="fld"><span>场景名</span><input data-f="name" value="${esc(s.name)}" /></label>
          <label class="fld"><span>色调 / 光线</span><input data-f="tone" value="${esc(s.tone)}" style="width:140px" /></label>
        </div>
        <div class="row"><label class="fld grow"><span>描述</span><textarea rows="2" data-f="desc">${esc(s.desc)}</textarea></label></div>
        <div class="row"><label class="fld grow"><span>英文描述</span><input data-f="en" value="${esc(s.en)}" /></label></div>
      </div>
      <div class="cast-side">
        <button class="sm" data-lib>存入主体库</button>
        <button class="sm danger" data-del>删除</button>
      </div>
    </div>`).join('') || '<div class="hint">还没有场景，先在上方添加。</div>';

  $$('#sceneList .cast-card').forEach((card) => {
    const id = card.dataset.sid;
    card.querySelectorAll('[data-f]').forEach((el) => {
      el.onchange = async () => {
        const s = (state.current.scenes || []).find((x) => x.id === id);
        if (!s) return;
        s[el.dataset.f] = el.value;
        await persistProject();
        toast('已保存');
      };
    });
    card.querySelector('[data-up]').onclick = () => pickAssetFile('scene', id);
    card.querySelector('[data-gen]').onclick = () => generateAsset('scene', id);
    card.querySelector('[data-lib]').onclick = () => saveToLibrary('scene', id);
    card.querySelector('[data-del]').onclick = async () => {
      if (!confirm('删除这个场景设定？')) return;
      state.current.scenes = state.current.scenes.filter((x) => x.id !== id);
      await persistProject();
      renderCastPage();
    };
  });
}

async function addCast() {
  const p = needProject(); if (!p) return;
  const name = $('#castName').value.trim();
  if (!name) return toast('请填写角色名', 'err');
  (p.characters ||= []).push({
    id: 'ch_' + Date.now().toString(36),
    name,
    aliases: splitList($('#castAlias').value),
    identity: $('#castIdentity').value.trim(),
    age: $('#castAge').value.trim(),
    personality: '', appearance: '', costume: '', refImage: '', seed: '', en: '', voice: '',
  });
  ['#castName', '#castAlias', '#castIdentity', '#castAge'].forEach((s) => { if ($(s)) $(s).value = ''; });
  await persistProject();
  renderCastPage();
  toast('角色已添加', 'ok');
}

async function addScene() {
  const p = needProject(); if (!p) return;
  const name = $('#sceneName').value.trim();
  if (!name) return toast('请填写场景名', 'err');
  (p.scenes ||= []).push({
    id: 'sc_' + Date.now().toString(36),
    name,
    desc: $('#sceneDesc').value.trim(),
    tone: $('#sceneTone').value.trim(),
    refImage: '', en: '',
  });
  ['#sceneName', '#sceneDesc', '#sceneTone'].forEach((s) => { if ($(s)) $(s).value = ''; });
  await persistProject();
  renderCastPage();
  toast('场景已添加', 'ok');
}

function pickAssetFile(kind, id) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = () => { if (input.files[0]) uploadAsset(kind, id, input.files[0]); };
  input.click();
}

async function uploadAsset(kind, id, file) {
  const p = needProject(); if (!p) return;
  const fd = new FormData();
  fd.append('meta', JSON.stringify({ type: kind, id }));
  fd.append('file', file);
  try {
    const res = await fetch('/api/projects/' + p.id + '/upload', { method: 'POST', body: fd });
    const j = await res.json();
    if (!j.ok) throw new Error(j.error);
    state.current = j.project;
    if (kind === 'cover') { renderPublishPage(); } else { renderCastPage(); }
    toast('图片已保存', 'ok');
  } catch (e) { toast('上传失败：' + e.message, 'err'); }
}

async function generateAsset(kind, id) {
  const p = needProject(); if (!p) return;
  if (capData?.capabilities?.image?.status !== 'ready') {
    toast('图片生成未接入，请先到「能力接入」配置', 'err');
    return goPage('apis');
  }
  toast('正在生成参考图，请稍候…');
  try {
    const r = await post('/api/projects/' + p.id + '/generate-asset', { kind, id });
    state.current = r.project;
    if (kind === 'cover') { await refreshPublish(); toast('封面已生成', 'ok'); }
    else { renderCastPage(); toast('参考图已生成', 'ok'); }
  } catch (e) { toast('生成失败：' + e.message, 'err'); }
}

async function extractCast() {
  const p = needProject(); if (!p) return;
  const st = $('#castPackState');
  if (!p.script?.raw) {
    st.textContent = '还没有正文，请先到「剧本分镜」导入';
    toast('还没有正文，请先导入剧本', 'err');
    return goPage('script');
  }
  st.textContent = '大模型正在通读正文、识别角色与场景…';
  try {
    const r = await post('/api/projects/' + p.id + '/extract-cast', {});
    state.current = r.project;
    st.textContent = `已识别：新增角色 ${r.added.characters} 个、场景 ${r.added.scenes} 个`;
    renderCastPage();
    toast('角色与场景已建卡', 'ok');
  } catch (e) {
    st.textContent = '识别失败：' + e.message;
    toast(e.message, 'err');
  }
}

async function packCast(kind) {
  const p = needProject(); if (!p) return;
  if (capData?.capabilities?.image?.status !== 'ready') {
    toast('图片生成未接入，请先到「能力接入」配置', 'err');
    return goPage('apis');
  }
  const st = $('#castPackState');
  const label = kind === 'character' ? '角色四视图' : '场景图';
  const total = kind === 'character' ? (p.characters || []).length : (p.scenes || []).length;
  if (!total) {
    st.textContent = `还没有${kind === 'character' ? '角色' : '场景'}，先点左边识别`;
    return;
  }
  st.textContent = `开始生成 ${total} 张${label}，单张约 1–2 分钟，可先去别的页面…`;
  try {
    const r = await post('/api/projects/' + p.id + '/cast-pack', { kind });
    state.current = r.project;
    const ok = r.results.filter((x) => x.ok).length;
    const bad = r.results.filter((x) => !x.ok);
    const reusedResults = r.results.filter((x) => x.reused);
    const reused = reusedResults.length;
    const seriesList = Array.from(new Set(reusedResults.map((x) => x.series).filter(Boolean)));
    st.textContent = `完成 ${ok}/${r.results.length} 张${label}`
      + (reused ? `（其中 ${reused} 张直接复用主体库${seriesList.length ? `：${seriesList.join('、')} 系列` : ''}，没花算力）` : '')
      + (bad.length ? `；失败：${bad.map((b) => b.name + '（' + b.error + '）').join('、')}` : '');
    renderCastPage();
    toast(`${label}生成完成 ${ok}/${r.results.length}${reused ? ` · 复用 ${reused}` : ''}`, ok ? 'ok' : 'err');
  } catch (e) {
    st.textContent = '生成失败：' + e.message;
    toast(e.message, 'err');
  }
}

async function saveToLibrary(kind, id) {
  const p = needProject(); if (!p) return;
  try {
    const r = await post('/api/asset-library/save', { projectId: p.id, kind, id });
    toast(`「${r.item.name}」已存入主体库${r.item.series ? ` · 系列 ${r.item.series}` : ''}，同名主体下次自动命中`, 'ok');
  } catch (e) {
    toast('入库失败：' + e.message, 'err');
  }
}

async function tagIp(id) {
  const p = needProject(); if (!p) return;
  const c = (p.characters || []).find((x) => x.id === id);
  if (!c) return;
  const series = String(c.series || '').trim();
  if (!series) return toast('先在这个角色上填写「系列 / IP」，再点入 IP 库', 'err');
  try {
    const r = await post('/api/projects/' + p.id + '/strategy-ip', { characterId: id, series });
    state.current = r.project;
    renderCastPage();
    const tail = r.errors.length ? `；${r.errors.join('；')}` : '';
    toast(`「${c.name}」已归入系列「${series}」，入 IP 库 ${r.saved} 张${tail}`, r.errors.length ? '' : 'ok');
  } catch (e) {
    toast('IP 入库失败：' + e.message, 'err');
  }
}

async function saveRenderSettings() {
  const p = needProject(); if (!p) return;
  const preset = $('#subPreset').value;
  const render = {
    ...p.render,
    transition: $('#renderTransition').value,
    fadeDuration: Number($('#renderFade').value) || 0.25,
    ducking: $('#renderDucking').checked,
    intro: {
      ...p.render.intro,
      enabled: $('#introEnabled').checked,
      title: $('#introTitle').value.trim(),
      subtitle: $('#introSub').value.trim(),
      duration: Number($('#introDur').value) || 2.5,
    },
    outro: {
      ...p.render.outro,
      enabled: $('#outroEnabled').checked,
      footage: $('#outroFootage').value.trim(),
      duration: Number($('#outroDur').value) || 3,
    },
  };
  const subtitle = { ...p.subtitle, preset, burn: preset !== 'none' };
  const r = await post('/api/projects/' + p.id, { render, subtitle });
  state.current = r.project;
  toast('成片设置已保存', 'ok');
}

async function renderPublishPage() {
  const p = state.current; if (!p) return;
  await Promise.all([refreshPublish(), runQc()]);
}

/* ===== 投放前质检（P0-2：15 秒爆点 / 首帧奇观 / 微表情有效） ===== */
async function runQc() {
  const p = needProject(); if (!p) return;
  const box = $('#qcPanel');
  if (box) box.innerHTML = '<div class="empty">正在质检…</div>';
  const st = $('#qcState');
  if (st) st.textContent = '';
  try {
    const r = await get('/api/projects/' + p.id + '/qc');
    paintQc(r);
  } catch (e) {
    if (box) box.innerHTML = `<div class="alert err">${esc(e.message)}</div>`;
  }
}

function paintQc(r) {
  const box = $('#qcPanel');
  if (!box) return;
  const s = r.stats || {};
  const tone = r.score >= 90 ? 'ok' : r.score >= 75 ? 'warn' : 'bad';
  const tag = $('#qcScoreTag');
  if (tag) tag.textContent = `${r.score} 分 · ${r.grade}`;
  const chips = [
    { ok: s.firstSpectacle !== false, label: s.firstSpectacle === false ? '前 3 秒无奇观' : '前 3 秒有奇观' },
    { ok: !(s.boomGaps > 0), label: s.boomGaps > 0 ? `${s.boomGaps} 处 15 秒无爆点` : '爆点密度达标' },
    { ok: !(s.abstractEmotions > 0), label: s.abstractEmotions > 0 ? `${s.abstractEmotions} 处抽象情绪词` : '微表情全部生理化' },
    { ok: true, label: `强度峰值 ${s.intensityPeak ?? '-'} / 均值 ${s.intensityAvg ?? '-'}` },
    { ok: true, label: `${s.shots || 0} 镜 · ${s.seconds || 0}s` },
  ];
  box.innerHTML = `
    <div class="qc-score qc-${tone}">
      <b>${r.score}</b><span>${esc(r.grade)}</span>
    </div>
    <div class="qc-chips">${chips.map((c) => `<span class="dir-chip ${c.ok ? 'ok' : 'bad'}">${c.ok ? '✓' : '!'} ${esc(c.label)}</span>`).join('')}</div>
    ${(r.issues || []).length ? `<ul class="qc-issues">${r.issues.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<div class="hint">没有发现问题，可直接投放。</div>'}
    ${(r.fixes || []).length ? `<div class="qc-fixes"><b>怎么改</b><ul>${r.fixes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}`;
}

async function refreshPublish() {
  const p = needProject(); if (!p) return;
  let r;
  try { r = await get('/api/projects/' + p.id + '/publish'); }
  catch (e) { toast('读取成片信息失败：' + e.message, 'err'); return; }
  state.publishData = { ...(state.publishData || {}), ...r };
  paintPublish(r);
}

function paintPublish(r) {
  const box = $('#publishPlayer');
  if (!box) return;
  const v = r.video;
  const btn = $('#btnExportVideo');
  const stateEl = $('#exportState');
  if (!v || !v.path) {
    box.innerHTML = '<div class="empty">还没有成片。请先到「渲染合成」页合成成片，再回来预览与导出。</div>';
    if (btn) btn.disabled = true;
    if (stateEl) stateEl.textContent = '';
    return;
  }
  box.innerHTML = `
    <video class="outplayer" src="/api/file?path=${encodeURIComponent(v.path)}&t=${Date.now()}" controls preload="metadata" playsinline></video>
    <div class="hint">成片预览 · ${esc(v.name)} · ${fmtSize(v.size)}</div>`;
  if (btn) btn.disabled = false;
  if (stateEl) stateEl.textContent = `文件：${v.name}（${fmtSize(v.size)}）`;
}

function exportPublishVideo() {
  const v = state.publishData?.video;
  if (!v || !v.path) return toast('还没有成片可导出', 'err');
  const a = document.createElement('a');
  a.href = '/api/file?path=' + encodeURIComponent(v.path);
  a.download = v.name || '成片.mp4';
  document.body.appendChild(a);
  a.click();
  a.remove();
  toast('已开始导出成片', 'ok');
}

async function renderMusicPage() {
  const p = state.current;
  const r = await get('/api/library?kind=bgm');
  const groups = r.groups.filter((g) => g.items.length);
  $('#bgmEmpty').style.display = groups.length ? 'none' : 'block';
  $('#bgmGroups').innerHTML = groups.map((g) => `
    <div style="margin-bottom:14px">
      <div class="hint" style="margin-bottom:6px">${esc(g.label)} · ${g.items.length} 首</div>
      <div class="grid2">${g.items.map((it) => `
        <div class="mediacard ${it.path === p?.audio?.bgm ? 'on' : ''}" data-bgm="${encodeURIComponent(it.path)}">
          <div class="n">${esc(it.name)}</div><div class="m">${fmtSize(it.size)}</div>
        </div>`).join('')}</div>
    </div>`).join('');
  $$('#bgmGroups [data-bgm]').forEach((el) => {
    el.onclick = async () => {
      const path = decodeURIComponent(el.dataset.bgm);
      const pp = needProject(); if (!pp) return;
      await post('/api/projects/' + pp.id, { audio: { ...pp.audio, bgm: path } });
      state.current = (await get('/api/projects/' + pp.id)).project;
      renderMusicPage();
      toast('已选择配乐', 'ok');
    };
  });

  const sfxEl = $('#sfxGroups');
  if (sfxEl) {
    const all = r.groups.flatMap((g) => g.items.map((it) => ({ ...it, group: g.label })));
    sfxEl.innerHTML = all.length
      ? `<div class="grid2">${all.slice(0, 200).map((it) => `
        <div class="mediacard ${it.path === p?.audio?.sfx ? 'on' : ''}" data-sfx="${encodeURIComponent(it.path)}">
          <div class="n">${esc(it.name)}</div><div class="m">${esc(it.group)} · ${fmtSize(it.size)}</div>
        </div>`).join('')}</div>`
      : '<div class="hint">素材库里没有可用音频，可到「设置与体检」添加音乐目录。</div>';
    $$('#sfxGroups [data-sfx]').forEach((el) => {
      el.onclick = async () => {
        const path = decodeURIComponent(el.dataset.sfx);
        const pp = needProject(); if (!pp) return;
        await post('/api/projects/' + pp.id, { audio: { ...pp.audio, sfx: path } });
        state.current = (await get('/api/projects/' + pp.id)).project;
        renderMusicPage();
        toast('已选择音效轨', 'ok');
      };
    });
    const picked = $('#sfxPicked');
    if (picked) picked.textContent = p?.audio?.sfx ? `当前音效：${p.audio.sfx}` : '当前未选择音效轨';
    const sv = $('#sfxVol');
    if (sv) {
      sv.value = Math.round((p?.audio?.sfxVolume ?? 0.5) * 100);
      const txt = $('#sfxVolText');
      if (txt) txt.textContent = sv.value + '%';
    }
  }

  $('#musicSummary').innerHTML = `
    <b>配乐</b><span>${p?.audio?.bgm ? esc(p.audio.bgm) : '未选择'}</span>
    <b>配乐音量</b><span>${Math.round((p?.audio?.bgmVolume ?? 0.22) * 100)}%</span>
    <b>环境音效</b><span>${p?.audio?.sfx ? esc(p.audio.sfx) : '未选择'}</span>
    <b>音效音量</b><span>${Math.round((p?.audio?.sfxVolume ?? 0.5) * 100)}%</span>`;
}

function renderRenderPage() { pollJobs(); }

async function startRender() {
  const p = needProject(); if (!p) return;
  if (!state.health?.tools?.ffmpeg?.ok) {
    $('#renderStatus').innerHTML = '<div class="alert err">ffmpeg 不可用，请先到「设置与体检」指定 ffmpeg 路径。</div>';
    return toast('ffmpeg 不可用', 'err');
  }
  if (!p.shots.length) return toast('还没有分镜', 'err');
  await post('/api/projects/' + p.id, {
    output: { ...p.output, name: $('#renderName').value.trim() },
    subtitle: { ...p.subtitle, burn: $('#burnSub').value === '1' },
  });
  state.current = (await get('/api/projects/' + p.id)).project;
  const r = await post('/api/render', { projectId: p.id });
  state.activeJob = r.job.id;
  toast('渲染任务已开始', 'ok');
  pollJobs();
}

async function pollJobs() {
  const r = await get('/api/jobs');
  state.jobs = r.jobs;
  const active = state.activeJob;
  const job = r.jobs.find((j) => j.id === active)
    || r.jobs.slice().reverse().find((j) => j.status === 'done' && j.output)
    || r.jobs[r.jobs.length - 1];
  if (job) {
    $('#renderStatus').innerHTML = `
      <div style="display:flex;justify-content:space-between"><b>${esc(job.stage)}</b><span>${job.progress}%</span></div>
      <div class="progress"><i style="width:${job.progress}%"></i></div>
      <div class="hint">${esc(job.message)}</div>
      ${job.output ? `<div class="alert ok" style="margin-top:10px">输出文件：<span class="mono">${esc(job.output)}</span></div>` : ''}
      ${job.error ? `<div class="alert err" style="margin-top:10px">${esc(job.error)}</div>` : ''}`;
    const player = $('#renderPlayer');
    if (player) {
      player.innerHTML = job.output
        ? `<video class="outplayer" src="/api/file?path=${encodeURIComponent(job.output)}&t=${Date.now()}" controls preload="metadata" playsinline></video>
           <div class="hint">成片预览 · 也可到 <span class="mono">${esc(job.output)}</span> 直接打开</div>`
        : '';
    }
    if (job.status === 'running' || job.status === 'queued') setTimeout(pollJobs, 1200);
  }
  $('#jobList').innerHTML = r.jobs.slice(-12).reverse().map((j) => `
    <div class="browse-item">
      <div class="nm">${esc(j.stage)} · ${esc(j.status)}
        <div class="hint">${esc(j.message)}</div></div>
      <div class="ty">${new Date(j.startedAt).toLocaleTimeString('zh-CN')}</div>
    </div>`).join('') || '<div class="empty">暂无任务</div>';
}

const CAP_SCHEMA = [
  {
    name: 'llm',
    title: '大模型 · 生成画面提示词',
    sub: '配置后可在「画面提示词」页选择联网生成，画面描述更贴合剧情。不配置时使用离线规则引擎，功能完全可用。',
    fields: [
      { key: 'baseUrl', label: 'Base URL', placeholder: 'https://api.deepseek.com/v1', width: 'grow' },
      { key: 'model', label: '模型名', placeholder: 'deepseek-chat' },
      { key: 'apiKey', label: 'API Key', type: 'password', width: 'grow', placeholder: 'sk-...' },
    ],
    endpoint: 'POST {baseUrl}/chat/completions',
    help: `
      <b>常见可用服务：</b><br>
      DeepSeek：<code>https://api.deepseek.com/v1</code> · 模型 <code>deepseek-chat</code><br>
      阿里百炼：<code>https://dashscope.aliyuncs.com/compatible-mode/v1</code> · 模型 <code>qwen-plus</code><br>
      智谱：<code>https://open.bigmodel.cn/api/paas/v4</code> · 模型 <code>glm-4-flash</code><br>
      <b>填错时的表现：</b>404 → Base URL 缺 <code>/v1</code>；401 → Key 无效；429 → 额度用尽。`,
  },
  {
    name: 'tts',
    title: '语音合成 · 分镜配音',
    sub: '配置后可在「配音与字幕」页一键为全部镜头生成配音，并根据真实音频长度自动校准字幕时间轴。',
    fields: [
      { key: 'provider', label: '协议', placeholder: 'auto / edge / dashscope / openai' },
      { key: 'baseUrl', label: 'Base URL', placeholder: 'https://dashscope.aliyuncs.com/api/v1', width: 'grow' },
      { key: 'model', label: '模型名', placeholder: 'qwen-audio-3.1-tts-flash' },
      { key: 'voice', label: '默认音色', placeholder: 'longanlingxin_v3.1' },
      { key: 'speed', label: '语速', placeholder: '1.0' },
      { key: 'instruction', label: '语气指令（可选，如「请用温柔的语气朗读」）', width: 'grow' },
      { key: 'apiKey', label: 'API Key（Edge 免费朗读可留空）', type: 'password', width: 'grow' },
    ],
    endpoint: 'POST {baseUrl}/audio/speech 或 {apiV1}/services/audio/tts/SpeechSynthesizer；Edge 走本地 edge-tts CLI',
    help: `
      <b>微软 Edge 免费朗读（零成本，推荐先用它跑通）：</b><br>
      协议填 <code>edge</code>，音色填 <code>zh-CN-XiaoxiaoNeural</code>（女）、
      <code>zh-CN-YunxiNeural</code>（男）、<code>zh-CN-YunjianNeural</code>（低沉男声）、
      <code>zh-CN-YunyangNeural</code>（播音腔）、<code>zh-CN-liaoning-XiaobeiNeural</code>（东北话）、
      <code>zh-HK-HiuMaanNeural</code>（粤语）；Base URL 与 API Key 都可以留空。
      依赖本机 <code>uv tool install edge-tts</code>（已装好，路径 <code>~/.local/bin/edge-tts.exe</code>）。<br>
      <b>阿里云百炼 Qwen3-TTS：</b><br>
      Base URL 填 <code>https://dashscope.aliyuncs.com/api/v1</code>（业务空间专属域名也支持，如
      <code>https://你的空间ID.cn-beijing.maas.aliyuncs.com/api/v1</code>）；
      模型填 <code>qwen-audio-3.1-tts-flash</code>（快、便宜）或 <code>qwen-audio-3.1-tts-plus</code>（旗舰音质）。<br>
      <b>常用音色：</b><code>longanlingxin_v3.1</code>（女）、<code>longanhuan_v3.1</code>（女）、
      <code>xunanchuan_v3.1</code>（男）、<code>longanfengyue_v3.1</code>；
      也支持复刻音色与声音设计音色（填音色 ID 即可）。<br>
      <b>语气指令：</b>百炼这代模型支持自由指令，可写「请用带笑意的温柔语气朗读」
      「请用上海话」「语速稍慢，带点慵懒」；留空则按每镜的「情绪」自动生成指令。<br>
      <b>方言：</b>上海话、广东话、东北话、重庆话、陕西话、云南话、宁波话、甘肃话
      （需用支持方言的音色，并在文本里写方言文字）。<br>
      <b>OpenAI 兼容：</b>Base URL 填到 <code>/v1</code>，模型 <code>tts-1</code>，
      音色 <code>alloy</code> <code>echo</code> <code>fable</code> <code>onyx</code>
      <code>nova</code> <code>shimmer</code>。<br>
      <b>接不通时：</b>返回音频过小 → 音色不属于该模型；415 → 该接口不支持语音合成；
      401/403 → Key 与地域不匹配（北京 Key 调新加坡地址会失败）；
      Edge 报「未找到 edge-tts」→ 执行 <code>uv tool install edge-tts</code> 或设置环境变量 <code>EDGE_TTS_BIN</code>。`,
  },
  {
    name: 'image',
    title: '图片生成 · 分镜配图',
    sub: '配置后可在「分镜配图」页一键按提示词批量出图，生成结果自动挂接到对应镜头，省去手动导图。支持 OpenAI 协议与阿里云百炼（DashScope）双协议，按 Base URL 自动识别。',
    fields: [
      { key: 'baseUrl', label: 'Base URL', placeholder: 'https://dashscope.aliyuncs.com/api/v1', width: 'grow' },
      { key: 'model', label: '模型名', placeholder: 'qwen-image-2.1-turbo' },
      { key: 'size', label: '出图尺寸', placeholder: '1024x1536' },
      { key: 'apiKey', label: 'API Key', type: 'password', width: 'grow' },
    ],
    endpoint: '自动适配：OpenAI images/generations 或百炼 DashScope 原生协议',
    help: `
      <b>Agnes Image（推荐，海外站）：</b><br>
      Base URL 填 <code>https://apihub.agnes-ai.com/v1</code>；
      模型填 <code>agnes-image-2.5-flash</code>（最新，支持图生图/多图合成）或
      <code>agnes-image-2.0-flash</code>。<br>
      尺寸填档位 <code>1K</code> / <code>2K</code> / <code>3K</code> / <code>4K</code>，
      或填 <code>1080x1920</code> 这类像素值（应用会自动换算档位与 9:16 画幅）。<br>
      <b>阿里云百炼（通义千问生图）：</b><br>
      Base URL 填 <code>https://dashscope.aliyuncs.com/api/v1</code>（或业务空间专属域名
      <code>https://你的空间ID.cn-beijing.maas.aliyuncs.com/api/v1</code>）；
      模型填 <code>qwen-image-2.1-turbo</code>（快且便宜）、<code>qwen-image-2.1-pro</code>、
      <code>qwen-image-3.0</code> 系列，或 wanx 系列（走异步任务，自动轮询）。<br>
      Key 在百炼控制台「API-KEY 管理」创建，形如 <code>sk-xxx</code>。<br>
      <b>尺寸说明：</b>填「宽x高」即可（应用会自动转成 DashScope 需要的「宽*高」），
      竖屏漫剧建议 <code>1080x1920</code>；范围 512-2048，宽高比 1:8~8:1。<br>
      <b>其他 OpenAI 兼容服务：</b>Base URL 填到 <code>/v1</code>，
      返回 <code>b64_json</code> 或 <code>url</code> 均可。<br>
      <b>注意：</b>测试连接会真实生成一张图，消耗 1 次额度；百炼返回的图片链接 24 小时有效，
      本应用会立即下载保存到项目素材目录，不受影响。`,
  },
  {
    name: 'video',
    title: '视频生成 · 镜头画面',
    sub: '配置后可在「分镜配图」页把镜头提示词直接生成成视频片段，渲染时会用真实视频画面替代静态图推拉。目前对接 Agnes Video（异步任务：创建 → 轮询 → 下载）。',
    fields: [
      { key: 'provider', label: '协议', placeholder: 'auto / minimax / seedance / dashscope / kling / agnes' },
      { key: 'baseUrl', label: 'Base URL', placeholder: 'https://api.minimaxi.com', width: 'grow' },
      { key: 'model', label: '模型 / 接入点 ID', placeholder: 'MiniMax-H3-Highspeed' },
      { key: 'size', label: '分辨率', placeholder: '768P' },
      { key: 'aspectRatio', label: '画幅', placeholder: '9:16' },
      { key: 'apiKey', label: 'API Key / AccessKey', type: 'password', width: 'grow' },
      { key: 'secretKey', label: 'SecretKey（仅可灵需要）', type: 'password', width: 'grow' },
      { key: 'cost.pricePerSecond', label: '单价（元/秒，留空按模型默认）', placeholder: '0.5' },
      { key: 'cost.monthlyBudget', label: '月度预算（元，默认 200 = 哩布哩布会员价封顶）', placeholder: '200' },
      { key: 'premium.enabled', label: '付费增强：仅关键镜（特写 / 情绪爆点）切到下面这套配置', type: 'checkbox' },
      { key: 'premium.provider', label: '增强协议', placeholder: 'dashscope / minimax / kling / seedance' },
      { key: 'premium.baseUrl', label: '增强 Base URL', placeholder: 'https://dashscope.aliyuncs.com/api/v1', width: 'grow' },
      { key: 'premium.model', label: '增强模型', placeholder: 'wan2.5-i2v-preview' },
      { key: 'premium.size', label: '增强分辨率', placeholder: '1080P' },
      { key: 'premium.apiKey', label: '增强 API Key（留空复用上面的 Key）', type: 'password', width: 'grow' },
    ],
    endpoint: 'MiniMax {base}/v2/video_generation → {base}/v2/query/video_generation?task_id=；Seedance {apiV3}/contents/generations/tasks；万相 {apiV1}/services/aigc/video-generation/video-synthesis；可灵 {v1}/videos/image2video',
    help: `
      <b>五条视频生成通路（协议一栏直接决定走哪条）：</b><br>
      <b>1. minimax · MiniMax H3 海螺（当前默认，已实测可用）</b><br>
      协议 <code>minimax</code>，Base URL <code>https://api.minimaxi.com</code>，
      模型 <code>MiniMax-H3-Highspeed</code>（同系列共用同一套 content[] 协议）。<br>
      时长 <b>4–15 秒</b>（短镜头 10–15 秒刚好一段覆盖），分辨率只支持 <code>480P</code> / <code>768P</code>；
      纯文本场景<b>必须显式给画幅</b>（9:16 等，不能 adaptive），填了首帧图时用 image_url + Base64；
      <code>generate_audio</code> 默认关闭，避免和我们的配音撞成双声轨。<br>
      <b>2. seedance · 火山方舟（即梦同源）</b><br>
      协议 <code>seedance</code>，Base URL <code>https://ark.cn-beijing.volces.com/api/v3</code>，
      模型 <code>doubao-seedance-2-0-mini-260615</code>（官方推荐）/ <code>doubao-seedance-2-0-pro-260615</code>（高质量）。<br>
      最新 API 用顶层 JSON 字段 <code>ratio</code> / <code>duration</code> / <code>watermark</code> / <code>generate_audio</code>，
      content[] 支持 <code>reference_image</code> / <code>reference_video</code> / <code>reference_audio</code> 多种参考。<br>
      本机已支持：首帧 + 最多 3 张追加参考图（同一镜多机位锁角色）、<code>generate_audio</code> 开关（让模型直接出环境音/音效）。
      参考视频与参考音频需公网 http(s) 地址，本地文件不支持直传。<br>
      <b>3. dashscope · 通义万相</b>　协议 <code>dashscope</code>，Base URL <code>https://dashscope.aliyuncs.com/api/v1</code>，
      模型 <code>wan2.5-i2v-preview</code> / <code>wanx2.1-i2v-turbo</code>。<br>
      <b>4. kling · 可灵</b>　协议 <code>kling</code>，Base URL <code>https://api-beijing.klingai.com/v1</code>，
      模型 <code>kling-v2-1</code>；AccessKey 填 apiKey，SecretKey 填 secretKey，两个都要。<br>
      <b>5. agnes · Agnes Video</b>　协议 <code>agnes</code>，Base URL <code>https://apihub.agnes-ai.com/v1</code>，
      只支持文生视频，免费池长期队列满。<br>
      <b>首帧驱动：</b>除 agnes 外都会把该镜配图作为首帧上传（本地图转 Base64），人物与场景保持一致。<br>
      <b>成本控制（重要）：</b>每次生成前会先报价——镜数 × 秒数 × 单价，经你确认后才会调用接口；
      月度预算默认 200 元（对标哩布哩布 AI 会员价），超预算直接拦截。<br>
      <b>成本分级路由（强制）：</b>每镜打 <code>render_mode</code> 标签：<code>static_2D</code>（video_prompt 为空，
      Agnes 首帧 + FFmpeg 镜头推拉，0 元）、<code>micro_video</code>（免费微运镜，0 元）、
      <code>high_dynamic</code>（仅此类才给 Seedance 发请求，且 ≤全片 15%、单镜成片 ≤3 秒、低动态防崩坏 + 剪辑白闪）。
      省钱三板斧：① 只有高燃高潮镜才生成付费视频；② 一键全流程不自动生成付费视频；
      ③ 其余镜静帧 + FFmpeg 缩放动画成片全程 0 元。<br>
      <b>排错：</b>400 <code>t2va(纯文本)场景必须显式指定 ratio</code> → 画幅别填 adaptive；
      401 → Key 无效；403 → 余额/额度不足。`,
  },
];

let capData = null;

async function renderApisPage() {
  const wrap = $('#capCards');
  if (!wrap.dataset.built) {
    wrap.innerHTML = CAP_SCHEMA.map(capCardHtml).join('');
    wrap.dataset.built = '1';
    wireCapCards();
  }
  await refreshCapabilities();
  paintComfy();
  if ($('#btnComfySave')) $('#btnComfySave').onclick = saveComfy;
  if ($('#btnComfyTest')) $('#btnComfyTest').onclick = testComfy;
}

function paintComfy() {
  const c = capData?.settings?.comfy;
  if (!c || !$('#comfyBase')) return;
  $('#comfyBase').value = c.baseUrl || 'http://127.0.0.1:8188';
  $('#comfyEnabled').checked = !!c.enabled;
  $('#comfyUnload').checked = c.autoUnload !== false;
  $('#comfySize').value = c.size || '1080x1920';
  $('#comfyWorkflow').value = c.workflow || '';
  $('#comfyWorkflowPath').value = c.workflowPath || '';
  $('#comfyNegative').value = c.negative || '';
  $('#comfyFaceW').value = c.faceWeight ?? 0.5;
  $('#comfyStyleW').value = c.styleWeight ?? 0.6;
  $('#comfySteps').value = c.steps ?? 24;
  $('#comfyCfg').value = c.cfg ?? 7;
  const m = c.map || {};
  $('#comfyMapPrompt').value = m.prompt || '';
  $('#comfyMapPrompt2').value = m.prompt2 || '';
  $('#comfyMapNegative').value = m.negative || '';
  $('#comfyMapSeed').value = m.seed || '';
  $('#comfyMapImage').value = m.image || '';
  $('#comfyMapImage2').value = m.image2 || '';
  $('#comfyMapWidth').value = m.width || '';
  $('#comfyMapHeight').value = m.height || '';
  const isComfy = String(capData?.settings?.image?.provider || '').toLowerCase() === 'comfy';
  $('#comfyChannel').value = isComfy ? 'comfy' : 'cloud';
  $('#comfyState').textContent = isComfy
    ? (c.enabled ? (c.workflow || c.workflowPath ? '本地通道已启用（自定义工作流）' : '本地通道已启用（内置锁脸工作流）') : '通道选了本地，但本地开关没启用')
    : '当前走云端图片接口';
}

function comfyForm() {
  return {
    enabled: $('#comfyEnabled').checked,
    baseUrl: $('#comfyBase').value.trim() || 'http://127.0.0.1:8188',
    workflow: $('#comfyWorkflow').value.trim(),
    workflowPath: $('#comfyWorkflowPath').value.trim(),
    negative: $('#comfyNegative').value.trim(),
    autoUnload: $('#comfyUnload').checked,
    size: $('#comfySize').value.trim() || '1080x1920',
    faceWeight: Number($('#comfyFaceW').value || 0.5),
    styleWeight: Number($('#comfyStyleW').value || 0.6),
    steps: Number($('#comfySteps').value || 24),
    cfg: Number($('#comfyCfg').value || 7),
    map: {
      prompt: $('#comfyMapPrompt').value.trim(),
      prompt2: $('#comfyMapPrompt2').value.trim(),
      negative: $('#comfyMapNegative').value.trim(),
      seed: $('#comfyMapSeed').value.trim(),
      image: $('#comfyMapImage').value.trim(),
      image2: $('#comfyMapImage2').value.trim(),
      width: $('#comfyMapWidth').value.trim(),
      height: $('#comfyMapHeight').value.trim(),
    },
  };
}

async function saveComfy() {
  const channel = $('#comfyChannel').value;
  const image = { ...(capData?.settings?.image || {}), provider: channel === 'comfy' ? 'comfy' : '' };
  try {
    await post('/api/settings', { comfy: comfyForm(), image });
    await refreshCapabilities();
    paintComfy();
    toast(channel === 'comfy' ? '已切到本地 ComfyUI 出图' : '已保存，图片继续走云端接口', 'ok');
  } catch (e) {
    toast('保存失败：' + e.message, 'err');
  }
}

async function testComfy() {
  const st = $('#comfyState');
  st.textContent = '正在连接 ComfyUI…';
  try {
    const r = await post('/api/comfy/test', comfyForm());
    const d = r.result;
    const miss = d.missing?.length ? `；映射缺失：${d.missing.join('、')}` : '；映射节点齐全';
    st.textContent = `连接成功 ${d.latencyMs}ms · ${d.builtin ? '内置锁脸工作流' : '自定义工作流'} ${d.nodes} 个节点${d.vram ? ` · 显存 ${d.vram}` : ''}${miss}`;
    toast('ComfyUI 连接成功', 'ok');
  } catch (e) {
    st.textContent = e.message;
    toast(e.message, 'err');
  }
}

function capCardHtml(c) {
  return `
  <div class="card cap-card" id="cap-${c.name}">
    <div class="cap-head">
      <h3>${esc(c.title)}</h3>
      <span class="badge" data-role="status">未配置</span>
      <div class="spacer"></div>
      <label class="switch"><input type="checkbox" data-field="enabled" /> 启用</label>
    </div>
    <div class="cap-sub">${esc(c.sub)}</div>
    ${c.name === 'image' ? '<div class="hint" data-role="channel" style="margin:-4px 0 8px"></div>' : ''}
    <div class="row">
      ${c.fields.map((f) => (f.type === 'checkbox'
        ? `<label class="switch" style="align-self:flex-end;padding-bottom:8px">
             <input type="checkbox" data-field="${f.key}" /> ${esc(f.label)}
           </label>`
        : `<label class="fld ${f.width || ''}">
          <span>${esc(f.label)}${f.key.endsWith('apiKey') ? '<span class="key-hint" data-role="keyhint"></span>' : ''}</span>
          <input type="${f.type || 'text'}" data-field="${f.key}"
                 placeholder="${esc(f.placeholder || '')}" autocomplete="off" />
        </label>`)).join('')}
    </div>
    <div class="cap-actions">
      <button class="primary" data-act="save">保存</button>
      <button data-act="test">测试连接</button>
      <span class="hint">接口：<code class="mono">${esc(c.endpoint)}</code></span>
    </div>
    <div class="cap-result" data-role="result"></div>
    <details class="cap-help"><summary>如何获取 Key / 常见错误</summary>
      <div class="inner">${c.help}</div></details>
  </div>`;
}

function wireCapCards() {
  for (const c of CAP_SCHEMA) {
    const root = $('#cap-' + c.name);
    root.querySelector('[data-act="save"]').onclick = () => saveCap(c.name);
    root.querySelector('[data-act="test"]').onclick = () => testCap(c.name);
  }
  $('#btnTestAll').onclick = async () => {
    for (const c of CAP_SCHEMA) await testCap(c.name, { silent: true });
    await refreshCapabilities();
    toast('全部测试完成', 'ok');
  };
  $('#btnGoApis').onclick = () => goPage('apis');
}

function goPage(p) {
  // 高亮左侧导航项（不再隐藏/显示 page，所有 section 同屏）
  $$('.nav-item').forEach((x) => x.classList.toggle('active', x.dataset.page === p));
  // 滚动到目标 section
  const el = document.getElementById('page-' + p);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  try { history.replaceState(null, '', '#' + p); } catch { /* ignore */ }
  onPageEnter(p);
}

function readPath(obj, key) {
  return key.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
}

function writePath(obj, key, value) {
  const ks = key.split('.');
  let t = obj;
  for (let i = 0; i < ks.length - 1; i++) {
    if (!t[ks[i]] || typeof t[ks[i]] !== 'object') t[ks[i]] = {};
    t = t[ks[i]];
  }
  t[ks[ks.length - 1]] = value;
}

function capValues(name) {
  const root = $('#cap-' + name);
  const out = {};
  root.querySelectorAll('[data-field]').forEach((el) => {
    writePath(out, el.dataset.field, el.type === 'checkbox' ? el.checked : el.value.trim());
  });
  return out;
}

function capPaint(name, cfg, status) {
  const root = $('#cap-' + name);
  if (!root || !cfg) return;
  root.querySelectorAll('[data-field]').forEach((el) => {
    const k = el.dataset.field;
    if (el.type === 'checkbox') { el.checked = !!readPath(cfg, k); return; }
    if (k === 'apiKey' || k.endsWith('.apiKey')) {
      const keyPath = k.split('.').slice(0, -1);
      const owner = keyPath.length ? readPath(cfg, keyPath.join('.')) : cfg;
      el.value = '';
      el.placeholder = owner?.hasKey ? `已保存：${owner.apiKey}` : 'sk-...';
      const hint = root.querySelector('[data-role="keyhint"]');
      if (hint && !keyPath.length) hint.textContent = cfg.hasKey ? '（已保存，留空则不修改）' : '';
      return;
    }
    const v = readPath(cfg, k);
    el.value = v ?? '';
  });
  const badge = root.querySelector('[data-role="status"]');
  const cls = status === 'ready' ? 'ok' : '';
  badge.className = 'badge ' + cls;
  badge.textContent = status === 'ready' ? '已就绪' : (status === 'disabled' ? '已填写 · 未启用' : '未配置');
  root.className = 'card cap-card ' + (status || '');
  const ch = root.querySelector('[data-role="channel"]');
  if (ch) {
    const isComfy = String(capData?.settings?.image?.provider || '').toLowerCase() === 'comfy';
    const comfyOn = !!capData?.settings?.comfy?.enabled;
    ch.innerHTML = isComfy
      ? `出图通道：<b>本地 ComfyUI</b>（${comfyOn ? '已启用' : '未启用'}）· 此时 Base URL 与 Key 不生效，要改用云端请在下方「本地 ComfyUI」卡切换通道`
      : '出图通道：<b>云端图片接口</b> · 要改用本地 ComfyUI，请在下方「本地 ComfyUI」卡切换通道';
  }
}

async function refreshCapabilities() {
  try {
    capData = await get('/api/capabilities');
  } catch (e) {
    return;
  }
  for (const c of CAP_SCHEMA) {
    capPaint(c.name, capData.settings[c.name], capData.capabilities[c.name]?.status);
  }
  const caps = capData.capabilities;
  $('#capOverview').innerHTML = CAP_SCHEMA.map((c) => {
    const s = caps[c.name];
    return `<div class="cap-chip ${s.status}">
      <div class="t"><span class="dot"></span>${esc(c.title.split('·')[0].trim())}</div>
      <div class="s">${esc(s.note)}${s.model ? ' · ' + esc(s.model) : ''}</div>
    </div>`;
  }).join('');
  updateCapBanner(caps);
}

function updateCapBanner(caps) {
  const banner = $('#capBanner');
  const dot = $('#apiNavDot');
  if (!caps) { banner.style.display = 'none'; return; }
  const ready = Object.values(caps).filter((c) => c.status === 'ready').length;
  const missing = Object.values(caps).filter((c) => c.status === 'empty').length;
  if (dot) dot.className = 'nav-dot' + (missing ? '' : ' hide');
  if (state.bannerDismissed) { banner.style.display = 'none'; return; }
  if (!missing) { banner.style.display = 'none'; return; }
  banner.style.display = 'flex';
  banner.innerHTML = `
    <span>还有 ${missing} 项 AI 能力未接入（大模型 / 语音合成 / 图片生成）。不接入也能用，接入后体验更省事。</span>
    <button data-go>去接入</button>
    <div style="flex:1"></div>
    <button data-dismiss>知道了</button>`;
  banner.querySelector('[data-go]').onclick = () => goPage('apis');
  banner.querySelector('[data-dismiss]').onclick = () => {
    state.bannerDismissed = true;
    banner.style.display = 'none';
  };
}

function capResult(name, kind, text) {
  const el = $(`#cap-${name} [data-role="result"]`);
  if (!el) return;
  el.className = 'cap-result show ' + kind;
  el.innerHTML = text;
}

async function saveCap(name, { silent = false, extra = {} } = {}) {
  const root = $('#cap-' + name);
  const btn = root.querySelector('[data-act="save"]');
  const values = { ...capValues(name), ...extra };
  if (!values.apiKey) delete values.apiKey;
  btn.disabled = true;
  try {
    const payload = { [name]: values };
    const r = await post('/api/settings', payload);
    state.settings = r.settings;
    await refreshCapabilities();
    if (!silent) capResult(name, 'ok', '已保存');
    return true;
  } catch (e) {
    capResult(name, 'err', '保存失败：' + esc(e.message));
    return false;
  } finally {
    btn.disabled = false;
  }
}

async function testCap(name, { silent = false } = {}) {
  const root = $('#cap-' + name);
  const values = capValues(name);
  capResult(name, 'loading', '正在连接，请稍候…');
  try {
    const r = await post('/api/capabilities/test', { name, config: values });
    const res = r.result;
    if (res.ok) {
      capResult(name, 'ok', `✓ ${esc(res.message)}　<span style="opacity:.7">耗时 ${res.latencyMs} ms</span>`);
      if (!values.enabled) capResult(name, 'ok', `✓ ${esc(res.message)}<br>当前开关是关闭状态，记得勾选「启用」再保存。`);
    } else {
      capResult(name, 'err', `✗ ${esc(res.message)}`);
    }
    if (!silent) await refreshCapabilities();
    return res.ok;
  } catch (e) {
    capResult(name, 'err', '测试失败：' + esc(e.message));
    return false;
  }
}

async function renderSettingsPage() {
  const h = state.health;
  if (!h) return;
  const rows = [
    ['Node 运行时', `<span class="badge ok">${esc(h.node)}</span>`, ''],
    ['ffmpeg', h.tools.ffmpeg.ok
      ? `<span class="badge ok">可用 ${esc(h.tools.ffmpeg.version)}</span><div class="mono hint">${esc(h.tools.ffmpeg.path)}</div>`
      : `<span class="badge err">不可用</span><div class="hint">${esc(h.tools.ffmpeg.error || '未找到 ffmpeg')}</div>`, ''],
    ['ffprobe', h.tools.ffprobe.ok
      ? `<span class="badge ok">可用 ${esc(h.tools.ffprobe.version)}</span><div class="mono hint">${esc(h.tools.ffprobe.path)}</div>`
      : `<span class="badge err">不可用</span>`, ''],
    ['H.264 编码器', h.tools.encoders.libx264 ? '<span class="badge ok">支持</span>' : '<span class="badge err">缺失</span>', ''],
    ['AAC 音频', h.tools.encoders.aac ? '<span class="badge ok">支持</span>' : '<span class="badge err">缺失</span>', ''],
    ['字幕烧录', h.tools.encoders.libass ? '<span class="badge ok">支持</span>' : '<span class="badge">不可用（仍会输出外挂字幕）</span>', ''],
    ['字幕字体', h.settings.fontFile ? `<span class="badge ok">已找到</span><div class="mono hint">${esc(h.settings.fontFile)}</div>` : '<span class="badge err">未找到</span>', ''],
    ['音乐素材库', h.settings.bgmDirs.length ? `<span class="badge ok">${h.settings.bgmDirs.length} 个目录</span>` : '<span class="badge">未配置</span>', ''],
    ['成片输出目录', `<span class="mono">${esc(h.settings.outputDir)}</span>`, ''],
    ['大模型 / TTS / 图片', `${h.settings.llmConfigured ? '<span class="badge ok">大模型已配置</span>' : '<span class="badge">大模型未配置</span>'}
      ${h.settings.ttsConfigured ? '<span class="badge ok">TTS 已配置</span>' : '<span class="badge">TTS 未配置</span>'}
      ${h.settings.imageConfigured ? '<span class="badge ok">图片生成已配置</span>' : '<span class="badge">图片生成未配置</span>'}
      <a href="#" id="linkToApis" style="color:var(--brand);margin-left:8px">前往能力接入 →</a>`, ''],
  ];
  $('#healthArea').innerHTML = rows.map(([k, v]) => `<div class="row" style="border-bottom:1px dashed #eceef1;padding:8px 0">
    <div style="width:120px;color:var(--muted)">${k}</div><div class="grow">${v}</div></div>`).join('');
  const link = $('#linkToApis');
  if (link) link.onclick = (e) => { e.preventDefault(); goPage('apis'); };
}

async function saveSettings() {
  await post('/api/settings', {
    ffmpegPath: $('#setFfmpeg').value.trim(),
    ffprobePath: $('#setFfprobe').value.trim(),
    fontFile: $('#setFont').value.trim(),
    bgmDirs: $('#setBgmDirs').value.split('\n').map((s) => s.trim()).filter(Boolean),
    footageDirs: $('#setFootageDirs').value.split('\n').map((s) => s.trim()).filter(Boolean),
  });
  await loadSettingsIntoUI();
  await loadHealth();
  await renderSettingsPage();
  toast('设置已保存并重新体检', 'ok');
}

async function persistProject() {
  const p = state.current;
  if (!p) return;
  await post('/api/projects/' + p.id, p);
}

init().catch((e) => {
  document.querySelector('.main').innerHTML = `<div class="alert err">应用初始化失败：${esc(e.message)}<pre style="white-space:pre-wrap;font-size:11px;margin-top:8px">${esc(e.stack || '')}</pre></div>`;
});

(function hoverImagePreview() {
  const box = document.createElement('div');
  box.className = 'hover-preview';
  box.innerHTML = '<img alt="预览" />';
  document.body.appendChild(box);
  const big = box.querySelector('img');
  let cur = null;

  const fullSrc = (src) => {
    try {
      const u = new URL(src, location.origin);
      u.searchParams.delete('thumb');
      u.searchParams.delete('t');
      return u.toString();
    } catch (e) { return src; }
  };
  const place = (ev) => {
    const w = box.offsetWidth || 380;
    const h = box.offsetHeight || 380;
    let x = ev.clientX + 20;
    let y = ev.clientY - h / 2;
    if (x + w > window.innerWidth - 12) x = ev.clientX - w - 20;
    if (x < 8) x = 8;
    y = Math.max(8, Math.min(y, window.innerHeight - h - 8));
    box.style.left = x + 'px';
    box.style.top = y + 'px';
  };
  const hide = () => { cur = null; box.style.display = 'none'; };

  document.addEventListener('mouseover', (ev) => {
    const img = ev.target.closest ? ev.target.closest('img') : null;
    if (!img || img === big || img.dataset.nohover !== undefined) { if (!img) hide(); return; }
    if (img.clientWidth >= 360) return; // 已经是大图就不用再浮一层
    if (cur === img) return;
    cur = img;
    big.src = fullSrc(img.currentSrc || img.src);
    box.style.display = 'block';
    place(ev);
  });
  document.addEventListener('mousemove', (ev) => { if (cur) place(ev); });
  document.addEventListener('mouseout', (ev) => {
    if (cur && ev.target === cur) hide();
  });
  document.addEventListener('scroll', hide, true);
  window.addEventListener('blur', hide);
})();

