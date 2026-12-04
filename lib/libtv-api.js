import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_HOST = 'https://api.liblib.tv';
const PROJECT_CACHE = 'libtv-project.json';

export class LibTvApi {
  constructor({ accessKey, secretKey, token = '', webid = '', host = DEFAULT_HOST, dataDir = '' } = {}) {
    if (!token && (!accessKey || !secretKey)) throw new Error('LibTV：需要用户 token，或 AccessKey + SecretKey');
    this.accessKey = accessKey || '';
    this.secretKey = secretKey || '';
    this.token = token || '';
    this.webid = webid || '';
    this.host = String(host || DEFAULT_HOST).replace(/\/$/, '');
    this.dataDir = dataDir;
    this.projectUuid = '';
  }

  headersFor(uri) {
    if (this.token) {
      return {
        token: this.token,
        webid: this.webid || '',
        'x-language': 'zh',
        'X-Log-ID': crypto.randomUUID(),
        'X-from-client': 'cli',
        'Content-Type': 'application/json',
      };
    }
    const ts = Date.now().toString();
    const nonce = crypto.randomUUID().replace(/-/g, '');
    const signature = crypto.createHmac('sha1', this.secretKey).update(`${uri}&${ts}&${nonce}`).digest('base64');
    return {
      AccessKey: this.accessKey,
      Signature: signature,
      Timestamp: ts,
      Nonce: nonce,
      'x-language': 'zh',
      'X-from-client': 'cli',
      'Content-Type': 'application/json',
    };
  }

  async request(method, uri, body) {
    let res;
    try {
      res = await fetch(this.host + uri, {
        method,
        headers: this.headersFor(uri),
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(60000),
      });
    } catch (e) {
      const err = new Error(`LibTV 网络错误（${uri}）：${e.message}`);
      err.code = e?.code || e?.name;
      throw err;
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const err = new Error(`LibTV HTTP ${res.status}：${text.slice(0, 200)}`);
      err.status = res.status;
      throw err;
    }
    const json = await res.json();
    if (json.code !== 0) {
      const hint = json.code === 10001
        ? '\n提示：AccessKey/SecretKey 只能读接口；生成需要 LibTV 用户 token（浏览器 cookie 里的 usertoken）'
        : '';
      const err = new Error(`LibTV 接口错误 [${json.code}]：${json.msg || '未知'}${hint}${json.trace_id ? `（trace ${json.trace_id}）` : ''}`);
      err.apiCode = json.code;
      err.traceId = json.trace_id;
      if (json.code !== 10001 && json.code !== 10002) err.retryable = true;
      throw err;
    }
    return json.data;
  }

  async listTools(type = 'video') {
    const data = await this.request('GET', '/api/tool_spec/list');
    const tools = data?.tools || [];
    return tools.filter((t) => !type || t.type === type).map((t) => {
      let md = {};
      try { md = JSON.parse(t.metadata || '{}'); } catch { /* metadata 可能是空 */ }
      return {
        toolKey: t.toolKey,
        type: t.type,
        displayName: t.displayName || md.modelName || t.toolKey,
        modelKey: md.modelKey || t.toolKey,
        vendor: md.modelVendor || '',
        properties: md.properties || {},
        generateTypes: md.generateTypes || {},
      };
    });
  }

  async findTool(keyword) {
    const tools = await this.listTools('video');
    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const kw = norm(keyword);
    return tools.find((t) => norm(t.toolKey) === kw)
      || tools.find((t) => norm(t.toolKey).includes(kw))
      || tools.find((t) => norm(t.displayName).includes(kw))
      || null;
  }

  projectCachePath() {
    return this.dataDir ? path.join(this.dataDir, PROJECT_CACHE) : '';
  }

  async ensureProject(name = 'AI漫剧自动化') {
    if (this.projectUuid) return this.projectUuid;
    const cache = this.projectCachePath();
    if (cache && fs.existsSync(cache)) {
      try {
        const saved = JSON.parse(fs.readFileSync(cache, 'utf8'));
        if (saved?.uuid) { this.projectUuid = saved.uuid; return saved.uuid; }
      } catch { /* 缓存坏了就重建 */ }
    }
    const list = await this.request('POST', '/api/canvas/project/list', { page: 1, pageSize: 50 });
    const found = (list?.projectMetaList || []).find((p) => p.name === name);
    let uuid = found?.uuid || found?.projectUuid || '';
    if (!uuid) {
      const created = await this.request('POST', '/api/canvas/project/create', { name });
      uuid = created?.projectMeta?.uuid || created?.uuid || created?.projectUuid || created?.project?.uuid || '';
    }
    if (!uuid) throw new Error('LibTV 创建项目失败：返回里没有项目 UUID');
    this.projectUuid = uuid;
    if (cache) {
      try {
        fs.mkdirSync(path.dirname(cache), { recursive: true });
        fs.writeFileSync(cache, JSON.stringify({ uuid, name, at: new Date().toISOString() }, null, 2), 'utf8');
      } catch { /* 缓存失败不影响生成 */ }
    }
    return uuid;
  }

  async createVideoTask({ model, prompt, ratio = 'adaptive', resolution = '720p', duration = 5, modeType = 'text2video', images = [], enableSound = 'off' } = {}) {
    const tool = await this.findTool(model);
    if (!tool) throw new Error(`LibTV 没有找到模型：${model}（可先调用 listTools 查看可用 modelKey）`);
    if (!tool.properties.modeType?.items?.[modeType] && modeType !== 'text2video') {
      throw new Error(`模型 ${tool.toolKey} 不支持模式 ${modeType}`);
    }
    if (tool.properties.modeType?.items && !tool.properties.modeType.items[modeType] && modeType !== 'text2video') {
      throw new Error(`模型 ${tool.toolKey} 不支持模式 ${modeType}`);
    }

    const projectId = await this.ensureProject();
    const params = {
      prompt,
      ratio,
      resolution,
      duration,
      count: 1,
      enableSound,
      modeType,
    };
    if (images.length) params.imageList = images.map((url) => ({ url }));
    for (const key of ['ratio', 'resolution', 'duration', 'enableSound']) {
      if (!tool.properties[key]) delete params[key];
    }
    if (!tool.properties.count) delete params.count;
    if (!tool.properties.modeType || (modeType === 'text2video' && !tool.properties.modeType?.items?.text2video)) delete params.modeType;

    const body = {
      params,
      metadata: { node_id: crypto.randomUUID(), project_id: projectId },
      provider: tool.vendor || tool.toolKey,
      model: tool.toolKey,
      taskType: 'video',
      requestId: crypto.randomUUID(),
    };
    const data = await this.request('POST', '/api/task/generation/create', body);
    const taskId = data?.taskId || data?.task_id || data?.id
      || (Array.isArray(data?.taskIds) ? data.taskIds[0] : '')
      || data?.task?.taskId || '';
    if (!taskId) throw new Error(`LibTV 提交成功但没拿到 taskId：${JSON.stringify(data).slice(0, 200)}`);
    return String(taskId);
  }

  async getTask(taskId) {
    const data = await this.request('POST', '/api/task/generation/progress', { taskIds: [taskId] });
    const list = data?.tasks || data?.list || data?.taskList || (Array.isArray(data) ? data : []);
    const t = list.find((x) => String(x.taskId || x.id) === String(taskId)) || list[0] || {};
    const videos = t.videos || t.videoList || t.result?.videos || [];
    const url = videos?.[0]?.url || videos?.[0]?.videoUrl || t.videoUrl || t.result?.videoUrl || '';
    return {
      status: String(t.status ?? t.state ?? ''),
      progress: Number(t.progress ?? t.percent ?? 0) || 0,
      url,
      raw: t,
      message: t.message || t.msg || '',
    };
  }

  async waitVideo(taskId, { timeoutMs = 900000, intervalMs = 4000, onProgress = null } = {}) {
    const deadline = Date.now() + timeoutMs;
    let last = '';
    while (Date.now() < deadline) {
      const r = await this.getTask(taskId);
      if (r.url) return r.url;
      const state = `${r.status}|${r.progress}`;
      if (onProgress && state !== last) { onProgress(`LibTV ${taskId}：${r.status || '生成中'} ${r.progress ? r.progress + '%' : ''}`); last = state; }
      if (/fail|error|cancel|reject/i.test(r.status)) throw new Error(`LibTV 任务失败：${r.message || r.status}`);
      await new Promise((res) => setTimeout(res, intervalMs));
    }
    throw new Error(`LibTV 任务 ${taskId} 超时`);
  }

  async download(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(300000) });
    if (!res.ok) throw new Error(`下载视频失败 ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length) throw new Error('下载到的视频为空');
    return buf;
  }
}
