#!/usr/bin/env node
/**
 * SKILL 运行器：把漫剧流水线拆出来的每个原子能力，当作可独立调用、独立测试的单元。
 *
 *   node skills/run.mjs list                 列出全部 SKILL
 *   node skills/run.mjs check                校验契约与依赖（无环、依赖存在）
 *   node skills/run.mjs run image.shots --project p_xxx --shots 1,2 --force
 *   node skills/run.mjs chain mvp --project p_xxx
 *   node skills/run.mjs chain script.split,tts --project p_xxx
 *
 * 统一约定：输入 = projectId + params；输出 = { ok, skill, elapsedMs, data, error }。
 * 每次执行都会在 data/skill-runs/ 落一份审计记录，可直接作为对外计量的依据。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'skills', 'manifest.json'), 'utf8'));
const BASE = (process.env.MANJU_BASE || MANIFEST.baseUrl).replace(/\/+$/, '');
const RUN_DIR = path.join(ROOT, 'data', 'skill-runs');

const argv = process.argv.slice(2);
const cmd = argv[0];
const flags = {};
for (let i = 1; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith('--')) {
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) { flags[key] = next; i++; } else { flags[key] = true; }
  } else if (!flags._) { flags._ = a; }
}

const skillById = (id) => MANIFEST.skills.find((s) => s.id === id);
const fail = (msg) => { console.error('✗ ' + msg); process.exit(1); };

/* ---------- 依赖校验：声明了 deps，但项目状态不满足时拒绝执行 ---------- */
const GATES = {
  'script.split': (p) => (p.shots || []).length > 0 || !!(p.script && p.script.raw) || true,
  'cast.extract': (p) => (p.shots || []).length > 0 || '没有分镜，先跑 script.split',
  'asset.sheet': (p) => {
    const all = [...(p.characters || []), ...(p.scenes || []), ...(p.props || [])];
    if (!all.length) return '还没有角色/场景/道具，先跑 cast.extract';
    return true;
  },
  'prompt.compile': (p) => (p.shots || []).length > 0 || '没有分镜，先跑 script.split',
  'director.storyboard': (p) => (p.shots || []).length > 0 || !!(p.script && p.script.raw) || '没有正文，先跑 script.split',
  'director.hit': (p) => (p.shots || []).length > 0 || !!(p.script && p.script.raw) || '没有正文，先跑 script.split',
  'strategy.hook': (p) => (p.shots || []).length > 0 || '没有分镜，先跑 script.split',
  'image.shots': (p) => (p.shots || []).length > 0 || '没有分镜，先跑 script.split',
  'image.promote': (p) => (p.shots || []).some((s) => s.draftImage) || '没有预演图，先跑 image.shots',
  tts: (p) => (p.shots || []).length > 0 || '没有分镜，先跑 script.split',
  'video.shots': (p) => (p.shots || []).some((s) => s.image) || '没有分镜配图，先跑 image.shots',
  render: (p) => (p.shots || []).length > 0 || '没有分镜',
  bundle: (p) => ((p.shots || []).some((s) => s.image) ? true : '还没有任何素材，先跑 image.shots'),
  export: (p) => (p.shots || []).length > 0 || '没有分镜',
};

/* ---------- 最小 HTTP 封装 ---------- */
async function call(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* 非 JSON 响应（如导出流） */ }
  if (!res.ok) {
    const msg = (json && (json.error || json.message)) || text.slice(0, 200) || ('HTTP ' + res.status);
    throw new Error(msg);
  }
  return json || { ok: true, raw: text.length };
}

async function getProject(id) {
  const r = await call('GET', `${BASE}/api/projects/${id}`);
  if (!r || !r.project) throw new Error('项目不存在：' + id);
  return r.project;
}

/* ---------- 渲染是异步 job，单独等待 ---------- */
async function waitJob(timeoutMs = 20 * 60 * 1000) {
  const t0 = Date.now();
  for (;;) {
    const r = await call('GET', `${BASE}/api/jobs`);
    const jobs = (r.jobs || []).slice().reverse();
    const job = jobs.find((j) => j.status === 'running' || j.status === 'queued') || jobs[0];
    if (job && (job.status === 'done' || job.status === 'error' || job.status === 'failed')) {
      if (job.status !== 'done') throw new Error(job.error || ('渲染失败：' + job.status));
      return { output: job.output, stage: job.stage };
    }
    if (Date.now() - t0 > timeoutMs) throw new Error('渲染超时');
    await new Promise((r2) => setTimeout(r2, 2000));
  }
}

/* ---------- 执行单个 SKILL ---------- */
async function runSkill(skill, projectId, params, opts = {}) {
  const t0 = Date.now();
  const out = { ok: false, skill: skill.id, elapsedMs: 0, data: {}, error: '' };
  try {
    if (opts.checkGates !== false && GATES[skill.id]) {
      const gate = GATES[skill.id](await getProject(projectId));
      if (gate !== true) throw new Error('前置条件不满足：' + gate);
    }
    const url = BASE + skill.endpoint.path.replace('{{projectId}}', projectId);
    const body = { ...params };
    if (skill.id === 'render') body.projectId = projectId;
    const r = await call(skill.endpoint.method, url, skill.endpoint.method === 'GET' ? undefined : body);
    out.data = r || {};
    if (skill.id === 'render' && params.wait !== false && params.wait !== 'false') {
      out.data.job = await waitJob();
      out.data.output = out.data.job.output;
    }
    out.ok = true;
  } catch (e) {
    out.error = e.message || String(e);
  }
  out.elapsedMs = Date.now() - t0;
  audit(out, projectId);
  return out;
}

function audit(res, projectId) {
  try {
    fs.mkdirSync(RUN_DIR, { recursive: true });
    const f = path.join(RUN_DIR, `${new Date().toISOString().replace(/[:.]/g, '-')}_${res.skill}.json`);
    fs.writeFileSync(f, JSON.stringify({ ...res, projectId, at: new Date().toISOString() }, null, 2));
  } catch (e) { /* 审计失败不影响主流程 */ }
}

function summarize(res) {
  if (res.ok) {
    const d = res.data || {};
    const extra = [];
    if (d.summary) extra.push(d.summary);
    if (d.results) extra.push(`结果 ${d.results.length} 条`);
    if (d.skipped !== undefined) extra.push(`跳过 ${d.skipped}`);
    if (d.output) extra.push('成片 ' + d.output);
    console.log(`✓ ${res.skill} ${res.elapsedMs}ms${extra.length ? ' · ' + extra.join(' · ') : ''}`);
  } else {
    console.log(`✗ ${res.skill} ${res.elapsedMs}ms · ${res.error}`);
  }
}

/* ---------- 命令 ---------- */
function cmdList() {
  const rows = MANIFEST.skills.map((s) => ({
    编号: s.id, 名称: s.title, 依赖: s.deps.join(',') || '-', 计量点: s.metric, 成本: s.cost,
  }));
  console.table(rows);
  console.log('\n预设链：' + Object.keys(MANIFEST.chains).join(' / '));
}

function cmdCheck() {
  const ids = new Set(MANIFEST.skills.map((s) => s.id));
  const errs = [];
  for (const s of MANIFEST.skills) {
    for (const d of s.deps) if (!ids.has(d)) errs.push(`${s.id} 依赖不存在的 ${d}`);
    if (!s.endpoint || !s.endpoint.path) errs.push(`${s.id} 缺少 endpoint`);
    if (!s.metric) errs.push(`${s.id} 缺少计量点`);
    if (!GATES[s.id]) errs.push(`${s.id} 缺少前置条件校验`);
  }
  // 环检测
  const seen = new Set(); const stack = new Set();
  const walk = (id, trail) => {
    if (stack.has(id)) { errs.push('循环依赖：' + [...trail, id].join(' → ')); return; }
    if (seen.has(id)) return;
    stack.add(id);
    const s = skillById(id);
    (s?.deps || []).forEach((d) => walk(d, [...trail, id]));
    stack.delete(id); seen.add(id);
  };
  MANIFEST.skills.forEach((s) => walk(s.id, []));
  for (const [name, list] of Object.entries(MANIFEST.chains)) {
    list.forEach((id) => { if (!ids.has(id)) errs.push(`链 ${name} 含未知 SKILL ${id}`); });
  }
  if (errs.length) { errs.forEach((e) => console.log('✗ ' + e)); process.exit(1); }
  console.log(`✓ 契约校验通过：${MANIFEST.skills.length} 个 SKILL，${Object.keys(MANIFEST.chains).length} 条预设链，无循环依赖`);
}

async function cmdRun() {
  const id = flags._;
  const skill = skillById(id);
  if (!skill) fail('未知 SKILL：' + id + '（先跑 list）');
  const projectId = flags.project;
  if (!projectId) fail('缺少 --project 参数');
  const params = {};
  if (flags.shots) params.shots = String(flags.shots).split(',').map((x) => Number(x.trim())).filter(Boolean);
  if (flags.force !== undefined) params.force = flags.force !== 'false';
  if (flags.kind) params.kind = flags.kind;
  if (flags.id) params.id = flags.id;
  if (flags.text) params.text = String(flags.text);
  if (flags.target) params.target = Number(flags.target);
  if (flags.wait !== undefined) params.wait = flags.wait !== 'false';
  const res = await runSkill(skill, projectId, params, { checkGates: flags['skip-deps'] === undefined });
  summarize(res);
  if (!res.ok) process.exit(2);
}

async function cmdChain() {
  const name = flags._;
  const list = MANIFEST.chains[name] || String(name || '').split(',').filter(Boolean);
  if (!list.length) fail('未知链：' + name + '（先跑 list）');
  const projectId = flags.project;
  if (!projectId) fail('缺少 --project 参数');
  const params = {};
  if (flags.shots) params.shots = String(flags.shots).split(',').map((x) => Number(x.trim())).filter(Boolean);
  if (flags.force !== undefined) params.force = flags.force !== 'false';
  console.log(`链 [${list.join(' → ')}] · 项目 ${projectId}\n`);
  const failed = [];
  for (const id of list) {
    const skill = skillById(id);
    if (!skill) { failed.push(id); console.log(`✗ 跳过未知 SKILL ${id}`); continue; }
    const res = await runSkill(skill, projectId, params, { checkGates: flags['skip-deps'] === undefined });
    summarize(res);
    if (!res.ok) failed.push(id); // 单点失败不中断，继续跑后面的，最后统一报告
  }
  const okCount = list.length - failed.length;
  console.log(`\n完成 ${okCount}/${list.length}` + (failed.length ? ` · 失败：${failed.join(', ')}` : ''));
  if (failed.length) process.exit(2);
}

async function main() {
  if (!cmd || cmd === 'help' || cmd === '--help') {
    console.log(`用法：
  node skills/run.mjs list
  node skills/run.mjs check
  node skills/run.mjs run <skillId> --project <id> [--shots 1,2] [--force] [--kind character --id ch_x]
  node skills/run.mjs chain <链名|a,b,c> --project <id>
环境变量：MANJU_BASE 覆盖服务地址（默认 ${MANIFEST.baseUrl}）`);
    return;
  }
  if (cmd === 'list') return cmdList();
  if (cmd === 'check') return cmdCheck();
  if (cmd === 'run') return cmdRun();
  if (cmd === 'chain') return cmdChain();
  fail('未知命令：' + cmd);
}

main().catch((e) => { console.error('✗ ' + (e.message || e)); process.exit(1); });
