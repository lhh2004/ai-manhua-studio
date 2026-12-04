import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST_PATH = path.join(HERE, '..', 'skills', 'manifest.json');
let MANIFEST = { skills: [], chains: {} };
try {
  MANIFEST = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
} catch (e) {
  console.error('skills/manifest.json 读取失败：', e.message);
}

const RUN_DIR = path.join(HERE, '..', 'data', 'skill-runs');

export function manifest() { return MANIFEST; }
export function skillById(id) { return (MANIFEST.skills || []).find((s) => s.id === id); }
export function chainByName(name) { return (MANIFEST.chains || {})[name]; }

const GATES = {
  'script.split': () => true,
  'cast.extract': (p) => ((p.shots || []).length ? true : '没有分镜，先跑 script.split'),
  'asset.sheet': (p) => {
    const all = [...(p.characters || []), ...(p.scenes || []), ...(p.props || [])];
    return all.length ? true : '还没有角色/场景/道具，先跑 cast.extract';
  },
  'prompt.compile': (p) => ((p.shots || []).length ? true : '没有分镜，先跑 script.split'),
  'director.storyboard': (p) => (((p.shots || []).length || (p.script && p.script.raw)) ? true : '没有正文，先跑 script.split'),
  'director.hit': (p) => (((p.shots || []).length || (p.script && p.script.raw)) ? true : '没有正文，先跑 script.split'),
  'strategy.hook': (p) => ((p.shots || []).length ? true : '没有分镜，先跑 script.split'),
  'image.shots': (p) => ((p.shots || []).length ? true : '没有分镜，先跑 script.split'),
  'image.promote': (p) => ((p.shots || []).some((s) => s.draftImage) ? true : '没有预演图，先跑 image.shots'),
  tts: (p) => ((p.shots || []).length ? true : '没有分镜，先跑 script.split'),
  'video.shots': (p) => ((p.shots || []).some((s) => s.image) ? true : '没有分镜配图，先跑 image.shots'),
  render: (p) => ((p.shots || []).length ? true : '没有分镜'),
  bundle: (p) => ((p.shots || []).some((s) => s.image) ? true : '还没有任何素材，先跑 image.shots'),
  export: (p) => ((p.shots || []).length ? true : '没有分镜'),
};

async function call(baseUrl, method, url, body) {
  const res = await fetch(baseUrl + url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* 非 JSON（导出流等） */ }
  if (!res.ok) throw new Error((json && (json.error || json.message)) || text.slice(0, 200) || ('HTTP ' + res.status));
  return json || { ok: true, bytes: text.length };
}

async function getProject(baseUrl, id) {
  const r = await call(baseUrl, 'GET', `/api/projects/${id}`);
  if (!r || !r.project) throw new Error('项目不存在：' + id);
  return r.project;
}

async function waitJob(baseUrl, timeoutMs = 20 * 60 * 1000) {
  const t0 = Date.now();
  for (;;) {
    const r = await call(baseUrl, 'GET', '/api/jobs');
    const jobs = (r.jobs || []).slice().reverse();
    const job = jobs.find((j) => j.status === 'running' || j.status === 'queued') || jobs[0];
    if (job && ['done', 'error', 'failed'].includes(job.status)) {
      if (job.status !== 'done') throw new Error(job.error || ('渲染失败：' + job.status));
      return job;
    }
    if (Date.now() - t0 > timeoutMs) throw new Error('渲染超时');
    await new Promise((r2) => setTimeout(r2, 2000));
  }
}

function audit(out, projectId) {
  try {
    fs.mkdirSync(RUN_DIR, { recursive: true });
    const f = path.join(RUN_DIR, `${new Date().toISOString().replace(/[:.]/g, '-')}_${out.skill}.json`);
    fs.writeFileSync(f, JSON.stringify({ ...out, projectId, at: new Date().toISOString() }, null, 2));
  } catch (e) { /* 审计写失败不影响业务 */ }
}

export async function runSkill(id, projectId, params = {}, opts = {}) {
  const baseUrl = opts.baseUrl;
  const t0 = Date.now();
  const out = { ok: false, skill: id, elapsedMs: 0, data: {}, error: '' };
  try {
    const skill = skillById(id);
    if (!skill) throw new Error('未知 SKILL：' + id);
    if (!baseUrl) throw new Error('缺少 baseUrl');
    if (!projectId) throw new Error('缺少 projectId');
    if (opts.checkGates !== false && GATES[id]) {
      const gate = GATES[id](await getProject(baseUrl, projectId));
      if (gate !== true) throw new Error('前置条件不满足：' + gate);
    }
    const body = { ...params };
    if (id === 'script.split' && body.force !== true) {
      const p = await getProject(baseUrl, projectId);
      if ((p.shots || []).length) {
        out.ok = true;
        out.data = { skipped: true, count: p.shots.length, summary: '已有分镜，跳过重切（需要重切请传 force=true）' };
        out.elapsedMs = Date.now() - t0;
        audit(out, projectId);
        return out;
      }
    }
    if (skill.endpoint.method === 'GET') {
      const r = await call(baseUrl, 'GET', skill.endpoint.path.replace('{{projectId}}', projectId));
      out.data = r;
    } else {
      if (id === 'script.split' && !body.text) {
        const p = await getProject(baseUrl, projectId);
        body.text = p.script?.raw || '';
        if (!body.text) throw new Error('项目没有正文，请传 params.text');
      }
      if (id === 'render') body.projectId = projectId;
      const r = await call(baseUrl, skill.endpoint.method, skill.endpoint.path.replace('{{projectId}}', projectId), body);
      out.data = r || {};
      if (id === 'render' && body.wait !== false) {
        const job = await waitJob(baseUrl);
        out.data.job = { id: job.id, stage: job.stage, status: job.status };
        out.data.output = job.output;
      }
    }
    out.ok = true;
  } catch (e) {
    out.error = e.message || String(e);
  }
  out.elapsedMs = Date.now() - t0;
  audit(out, projectId);
  return out;
}

export async function runChain(name, projectId, params = {}, opts = {}) {
  const list = chainByName(name) || String(name || '').split(',').filter(Boolean);
  if (!list || !list.length) throw new Error('未知链：' + name);
  const steps = [];
  for (const id of list) {
    const res = await runSkill(id, projectId, params, opts);
    steps.push(res);
  }
  const failed = steps.filter((s) => !s.ok).map((s) => s.skill);
  return {
    ok: failed.length === 0,
    chain: name,
    projectId,
    total: list.length,
    done: list.length - failed.length,
    failed,
    steps,
  };
}
