import { withRetry } from './retry.js';

const PROTOCOL_VERSION = '2025-03-26';

function parseSse(text) {
  const out = [];
  for (const block of String(text).split(/\r?\n\r?\n/)) {
    const dataLines = block.split(/\r?\n/).filter((l) => l.startsWith('data:'));
    if (!dataLines.length) continue;
    const payload = dataLines.map((l) => l.slice(5).trim()).join('\n');
    if (!payload || payload === '[DONE]') continue;
    try { out.push(JSON.parse(payload)); } catch { /* 忽略非 JSON 心跳 */ }
  }
  return out;
}

function textOf(result) {
  const parts = result?.content || [];
  const texts = parts.filter((p) => p?.type === 'text').map((p) => p.text || '');
  return texts.join('\n').trim();
}

function jsonOf(result) {
  const raw = textOf(result);
  if (!raw) return result?.structuredContent || null;
  try { return JSON.parse(raw); } catch { /* 继续尝试截取 */ }
  const m = raw.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch { /* ignore */ } }
  return { raw };
}

export class LibTvMcp {
  constructor({ url, token, timeout = 60000 } = {}) {
    this.url = url || 'https://mcp.liblib.tv/mcp';
    this.token = token || '';
    this.timeout = timeout;
    this.sessionId = '';
    this.nextId = 1;
    this.ready = false;
  }

  headers() {
    return {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${this.token}`,
      ...(this.sessionId ? { 'mcp-session-id': this.sessionId } : {}),
    };
  }

  async rpc(method, params, { timeout = this.timeout, retries = 2, notify = false } = {}) {
    const body = { jsonrpc: '2.0', method, ...(params ? { params } : {}) };
    if (!notify) body.id = this.nextId++;

    const res = await withRetry(async () => {
      let r;
      try {
        r = await fetch(this.url, {
          method: 'POST',
          headers: this.headers(),
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeout),
        });
      } catch (e) {
        const err = new Error(`LibTV MCP 网络错误：${e.message}`);
        err.code = e?.code || e?.name;
        throw err;
      }
      if (!r.ok) {
        const text = await r.text().catch(() => '');
        const err = new Error(`LibTV MCP ${r.status}：${text.slice(0, 200)}`);
        err.status = r.status;
        throw err;
      }
      return r;
    }, { label: `MCP ${method}`, retries, baseMs: 1500, maxMs: 15000 });

    const sid = res.headers.get('mcp-session-id');
    if (sid) this.sessionId = sid;
    if (notify) return null;

    const ct = res.headers.get('content-type') || '';
    const text = await res.text();
    const messages = /event-stream/i.test(ct) ? parseSse(text) : (() => {
      try { return [JSON.parse(text)]; } catch { return []; }
    })();
    const mine = messages.find((m) => m && m.id === body.id) || messages[messages.length - 1];
    if (!mine) throw new Error('LibTV MCP 返回为空');
    if (mine.error) {
      const err = new Error(`LibTV MCP 错误：${mine.error.message || JSON.stringify(mine.error)}`);
      err.mcp = mine.error;
      throw err;
    }
    return mine.result;
  }

  async init() {
    const result = await this.rpc('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'ai-manju', version: '2.8.0' },
    });
    await this.rpc('notifications/initialized', null, { notify: true, retries: 0 }).catch(() => {});
    this.ready = true;
    this.serverInfo = result?.serverInfo || {};
    this.instructions = result?.instructions || '';
    return result;
  }

  async listTools() {
    if (!this.ready) await this.init();
    const r = await this.rpc('tools/list', {});
    return r?.tools || [];
  }

  async call(name, args = {}, opts = {}) {
    if (!this.ready) await this.init();
    const r = await this.rpc('tools/call', { name, arguments: args }, opts);
    if (r?.isError) throw new Error(`LibTV 工具 ${name} 执行失败：${textOf(r).slice(0, 300) || '未知原因'}`);
    return r;
  }

  async listProjects() {
    for (const name of ['list_projects', 'project_list']) {
      try { return jsonOf(await this.call(name, {})); } catch { /* 换下一个名字 */ }
    }
    throw new Error('当前 LibTV 会话没有 list_projects 工具');
  }

  async findModel(keyword, type = 'video') {
    const r = await this.call('search_models', { query: keyword, type });
    return jsonOf(r);
  }

  async generateVideo({ prompt, model, seconds = 5, ratio = 'adaptive', onProgress = null } = {}) {
    const args = { prompt };
    if (model) args.model = model;
    const params = {};
    if (seconds) params.duration = seconds;
    if (ratio && ratio !== 'adaptive') params.ratio = ratio;
    if (Object.keys(params).length) args.params = params;

    let result;
    try {
      result = await this.call('generate_video', args, { timeout: 900000, retries: 1 });
    } catch (e) {
      if (onProgress) onProgress(`generate_video 不可用（${e.message}），改用 generation_submit`);
      result = await this.call('generation_submit', { request: { model, prompt, params } }, { timeout: 900000, retries: 1 });
    }

    const data = jsonOf(result) || {};
    const url = data.url || data.videoUrl || data.video_url
      || data?.videos?.[0]?.url || data?.videos?.[0]?.videoUrl
      || data?.output?.url || data?.result?.url || '';
    const taskId = data.taskId || data.task_id || data.id || '';

    if (!url) {
      if (!taskId) throw new Error('LibTV 返回里既没有视频地址也没有 task_id');
      const finalUrl = await this.waitTask(taskId, { onProgress });
      return this.download(finalUrl);
    }
    return this.download(url);
  }

  async waitTask(taskId, { onProgress = null, timeoutMs = 900000, intervalMs = 5000 } = {}) {
    const deadline = Date.now() + timeoutMs;
    let last = '';
    while (Date.now() < deadline) {
      const r = await this.call('task_status', { task_id: taskId }, { timeout: 60000 });
      const d = jsonOf(r) || {};
      const status = String(d.status || d.state || '').toLowerCase();
      const url = d.url || d.videoUrl || d.video_url || d?.videos?.[0]?.url || d?.output?.url || '';
      if (url) return url;
      if (/fail|error|cancel/.test(status)) throw new Error(`LibTV 任务失败：${d.message || status}`);
      if (onProgress && status && status !== last) { onProgress(`LibTV 任务 ${taskId}：${status}`); last = status; }
      await new Promise((res) => setTimeout(res, intervalMs));
    }
    throw new Error(`LibTV 任务 ${taskId} 超时（${Math.round(timeoutMs / 60000)} 分钟）`);
  }

  async download(url) {
    const res = await withRetry(async () => {
      const r = await fetch(url, { signal: AbortSignal.timeout(300000) });
      if (!r.ok) {
        const err = new Error(`下载视频失败 ${r.status}`);
        err.status = r.status;
        throw err;
      }
      return r;
    }, { label: '下载视频', retries: 3, baseMs: 2000, maxMs: 20000 });
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length) throw new Error('下载到的视频为空');
    return { buffer: buf, url };
  }
}

export function createLibTvClient(cfg = {}) {
  return new LibTvMcp({
    url: (cfg.baseUrl && /^https?:/i.test(cfg.baseUrl)) ? cfg.baseUrl : 'https://mcp.liblib.tv/mcp',
    token: cfg.apiKey || process.env.LIBTV_ACCESS_KEY || '',
  });
}

export async function libtvMcpProbe(cfg) {
  const client = createLibTvClient(cfg);
  if (!client.token) return { ok: false, error: '未填写 Access Key' };
  await client.init();
  const tools = (await client.listTools()).map((t) => t.name);
  let projectsSample = null;
  if (tools.includes('list_projects') || tools.includes('project_list')) {
    try {
      const p = await client.listProjects();
      projectsSample = Array.isArray(p) ? p.slice(0, 3) : (p?.projects || []).slice(0, 3);
    } catch { /* 不影响连通性判定 */ }
  }
  return { ok: true, tools, projectsSample };
}
