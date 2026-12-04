import fs from 'node:fs';
import path from 'node:path';
import { buildPresetWorkflow, splitPrompt, PRESET_MAP } from './comfy-presets.js';

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

export const DEFAULT_MAP = {
  prompt: '6.inputs.text',
  negative: '7.inputs.text',
  seed: '3.inputs.seed',
  image: '10.inputs.image',
  width: '5.inputs.width',
  height: '5.inputs.height',
};

function baseOf(cfg) {
  return String(cfg?.baseUrl || 'http://127.0.0.1:8188').replace(/\/+$/, '');
}

function getPath(obj, dotted) {
  return String(dotted || '').split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function setPath(obj, dotted, value) {
  const ks = String(dotted || '').split('.').filter(Boolean);
  if (!ks.length) return false;
  let t = obj;
  for (let i = 0; i < ks.length - 1; i++) {
    if (!t[ks[i]] || typeof t[ks[i]] !== 'object') return false;
    t = t[ks[i]];
  }
  if (!(ks[ks.length - 1] in t)) return false;
  t[ks[ks.length - 1]] = value;
  return true;
}

async function req(url, opts = {}, timeout = 30000) {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`ComfyUI ${res.status}：${text.slice(0, 160) || res.statusText}`);
  }
  return res;
}

export function parseWorkflow(cfg) {
  let raw = String(cfg?.workflow || '').trim();
  if (!raw && cfg?.workflowPath) {
    if (!fs.existsSync(cfg.workflowPath)) throw new Error('工作流文件不存在：' + cfg.workflowPath);
    raw = fs.readFileSync(cfg.workflowPath, 'utf8');
  }
  const userMap = { ...(cfg?.map || {}) };
  if (!raw) {
    const wf = buildPresetWorkflow({
      faceWeight: cfg?.faceWeight, styleWeight: cfg?.styleWeight,
      steps: cfg?.steps, cfg: cfg?.cfg,
      width: cfg?.output?.width, height: cfg?.output?.height,
    });
    return { wf, map: { ...PRESET_MAP, ...userMap }, builtin: true };
  }
  let wf;
  try { wf = JSON.parse(raw); } catch { throw new Error('工作流 JSON 解析失败，请确认是 API 格式导出'); }
  if (!wf || typeof wf !== 'object' || Array.isArray(wf)) throw new Error('工作流应为对象：{ "节点id": { class_type, inputs } }');
  if (!Object.keys(wf).length) throw new Error('工作流是空的');
  return { wf, map: { ...DEFAULT_MAP, ...userMap }, builtin: false };
}

export async function ping(cfg, timeout = 8000) {
  const t0 = Date.now();
  const res = await req(baseOf(cfg) + '/system_stats', {}, timeout);
  const json = await res.json().catch(() => ({}));
  return {
    latencyMs: Date.now() - t0,
    device: json?.devices?.[0]?.name || json?.system?.os || '',
    vram: json?.devices?.[0]?.vram_total ? Math.round(json.devices[0].vram_total / 1048576) + ' MB' : '',
  };
}

export async function test(cfg) {
  const info = await ping(cfg);
  const { wf, map, builtin } = parseWorkflow(cfg);
  const missing = [];
  for (const [key, p] of Object.entries(map)) {
    if (!p) continue;
    if (getPath(wf, p) === undefined) missing.push(`${key} → ${p}`);
  }
  return { ...info, nodes: Object.keys(wf).length, missing, builtin };
}

async function uploadImage(base, file, timeout) {
  const name = `ref_${Date.now().toString(36)}${path.extname(file) || '.png'}`;
  const form = new FormData();
  form.append('image', new Blob([fs.readFileSync(file)], { type: MIME[path.extname(file).toLowerCase()] || 'image/png' }), name);
  form.append('overwrite', 'true');
  const res = await req(base + '/upload/image', { method: 'POST', body: form }, timeout);
  const json = await res.json().catch(() => ({}));
  if (!json?.name) throw new Error('上传参考图失败：ComfyUI 没有返回文件名');
  return json.subfolder ? `${json.subfolder}/${json.name}` : json.name;
}

export async function generateImage(cfg, prompt, { seed = 0, refImages = [], timeout = 300000 } = {}) {
  const base = baseOf(cfg);
  const { wf, map } = parseWorkflow(cfg);

  const refs = (refImages || []).filter((f) => f && fs.existsSync(f)).slice(0, 2);
  const uploaded = [];
  for (const f of refs) uploaded.push(await uploadImage(base, f, Math.min(timeout, 120000)));

  const text = String(prompt).slice(0, 3500);
  if (map.prompt2) {
    const [head, tail] = splitPrompt(text);
    setPath(wf, map.prompt, head);
    setPath(wf, map.prompt2, tail);
  } else if (map.prompt) {
    setPath(wf, map.prompt, text);
  }
  if (map.negative) setPath(wf, map.negative, String(cfg.negative || ''));
  if (seed && map.seed) setPath(wf, map.seed, Math.floor(seed));
  const m = /^(\d+)x(\d+)$/.exec(String(cfg.size || ''));
  if (m) {
    if (map.width) setPath(wf, map.width, Number(m[1]));
    if (map.height) setPath(wf, map.height, Number(m[2]));
  }
  if (uploaded.length) {
    if (map.image) setPath(wf, map.image, uploaded[0]);
    if (map.image2) setPath(wf, map.image2, uploaded[1] || uploaded[0]);
  }

  const clientId = 'manju_' + Date.now().toString(36);
  const qres = await req(base + '/prompt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: wf, client_id: clientId }),
  }, 30000);
  const qjson = await qres.json().catch(() => ({}));
  const promptId = qjson?.prompt_id;
  if (!promptId) throw new Error('ComfyUI 没有返回 prompt_id：' + JSON.stringify(qjson).slice(0, 200));

  const deadline = Date.now() + timeout;
  let image = null;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1500));
    const hres = await req(base + '/history/' + promptId, {}, 15000);
    const hist = await hres.json().catch(() => ({}));
    const item = hist?.[promptId];
    if (!item) continue;
    if (item.status?.status_str === 'error') throw new Error('ComfyUI 执行失败，请在工作流里检查节点报错');
    for (const out of Object.values(item.outputs || {})) {
      if (out?.images?.length) { image = out.images[0]; break; }
    }
    if (image) break;
    if (item.status?.completed) break;
  }
  if (!image) throw new Error('ComfyUI 超时没有返回图片（可调大超时，或检查显存是否够）');

  const qs = new URLSearchParams({ filename: image.filename, subfolder: image.subfolder || '', type: image.type || 'output' });
  const vres = await req(base + '/view?' + qs.toString(), {}, 60000);
  const buf = Buffer.from(await vres.arrayBuffer());

  if (cfg.autoUnload !== false) {
    try {
      await req(base + '/free', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unload_models: true, free_memory: true }),
      }, 10000);
    } catch { /* 释放失败不影响出图结果 */ }
  }
  return buf;
}
