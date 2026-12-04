
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

import { edgeSynthesize } from './edge-tts.js';
import * as comfy from './comfy.js';
import { withRetry, withFallback, isRetryable } from './retry.js';
import { createLibTvClient, libtvMcpProbe } from './libtv-mcp.js';
import { LibTvApi } from './libtv-api.js';

const TIMEOUT = 120000;

const IMAGE_MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.bmp': 'image/bmp', '.gif': 'image/gif',
};

function usableRefs(refImages) {
  return (Array.isArray(refImages) ? refImages : [])
    .filter((p) => p && typeof p === 'string')
    .filter((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } })
    .slice(0, 2);
}

function toDataUri(file) {
  const ext = path.extname(file).toLowerCase();
  const mime = IMAGE_MIME[ext] || 'image/png';
  return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
}

export const ERROR_HINTS = {
  400: '请求被拒绝：模型名可能不存在，或该服务不支持当前参数',
  401: 'API Key 无效或已过期，请确认 Key 复制完整（不要带空格）',
  402: '账户余额/额度不足，请到服务商控制台充值，或改用免费额度内的模型',
  403: '该 Key 没有此模型的访问权限，或账户额度不足，请到服务商控制台确认',
  404: '接口路径不存在：Base URL 通常需要以 /v1 结尾，例如 https://api.deepseek.com/v1',
  405: '该接口不接受此请求方式，说明填的是网页地址而不是 API 地址',
  413: '请求内容过大，请缩短单次文本长度',
  415: '接口不支持当前请求格式，可能不是 OpenAI 兼容接口',
  429: '请求太频繁或额度已用尽，请稍后再试或检查账户余额',
  500: '服务商内部错误，稍后重试即可',
  502: '网关错误，请确认 Base URL 是否正确',
  503: '服务暂时不可用，请稍后重试',
  504: '网关超时，请稍后重试',
};

export function friendlyHttpError(status, bodyText) {
  const base = ERROR_HINTS[status] || `接口返回异常状态 ${status}`;
  let detail = '';
  try {
    const j = JSON.parse(bodyText);
    detail = j?.error?.message || j?.message || j?.error || '';
  } catch {
    detail = String(bodyText || '').slice(0, 200);
  }
  return detail ? `${base}（服务端说明：${String(detail).slice(0, 160)}）` : base;
}

export function friendlyNetworkError(e) {
  const msg = String(e?.message || e);
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(msg)) return '域名解析失败：Base URL 写错了，或当前网络无法访问该域名';
  if (/ECONNREFUSED/i.test(msg)) return '连接被拒绝：该地址没有服务在监听，请检查端口';
  if (/CERT|SSL|TLS/i.test(msg)) return '证书校验失败：若使用自建代理，请确认证书配置';
  if (/timeout|aborted|ETIMEDOUT/i.test(msg)) return '请求超时：网络较慢或服务繁忙，可稍后重试';
  if (/fetch failed/i.test(msg)) return '无法连接该域名：多为网络限制或该服务在本地不可访问（境外接口常见），可换用国内服务商或配置代理后再试';
  return `请求失败：${msg.slice(0, 200)}`;
}

function joinUrl(base, path) {
  const b = String(base || '').trim().replace(/\/+$/, '');
  return `${b}${path}`;
}

function authHeaders(apiKey) {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${String(apiKey || '').trim()}`,
  };
}

async function postJson(url, body, apiKey, timeout = TIMEOUT, extraHeaders = {}, retryOpts = {}) {
  return withRetry(async () => {
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { ...authHeaders(apiKey), ...extraHeaders },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
      });
    } catch (e) {
      const err = new Error(friendlyNetworkError(e));
      err.cause = e;
      err.code = e?.code || e?.name;
      throw err;
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const err = new Error(friendlyHttpError(res.status, text));
      err.status = res.status;
      err.retryAfter = res.headers.get('retry-after') || '';
      throw err;
    }
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('json')) {
      const text = await res.text().catch(() => '');
      const err = new Error(`接口返回的不是 JSON（可能是网页或错误页）：${text.slice(0, 120)}`);
      err.retryable = true;
      throw err;
    }
    return res.json();
  }, { label: `POST ${safeHost(url)}`, retries: 3, baseMs: 1200, maxMs: 20000, ...retryOpts });
}

async function getJson(url, apiKey, timeout = 30000, retryOpts = {}) {
  return withRetry(async () => {
    let res;
    try {
      res = await fetch(url, {
        headers: authHeaders(apiKey),
        signal: AbortSignal.timeout(timeout),
      });
    } catch (e) {
      const err = new Error(friendlyNetworkError(e));
      err.cause = e;
      err.code = e?.code || e?.name;
      throw err;
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const err = new Error(friendlyHttpError(res.status, text));
      err.status = res.status;
      err.retryAfter = res.headers.get('retry-after') || '';
      throw err;
    }
    return res.json();
  }, { label: `GET ${safeHost(url)}`, retries: 2, baseMs: 800, maxMs: 10000, ...retryOpts });
}

function safeHost(u) {
  try { return new URL(u).host; } catch { return '接口'; }
}

export { isRetryable };

export async function chatCompletion(llm, { system, user, temperature = 0.7, timeout = TIMEOUT }) {
  if (!llm?.apiKey) throw new Error('未配置大模型 API Key');
  if (!llm?.baseUrl) throw new Error('未配置大模型 Base URL');
  const url = joinUrl(llm.baseUrl, '/chat/completions');
  const json = await postJson(url, {
    model: llm.model || 'deepseek-chat',
    messages: [
      ...(system ? [{ role: 'system', content: system }] : []),
      { role: 'user', content: user },
    ],
    temperature,
  }, llm.apiKey, timeout);
  const content = json?.choices?.[0]?.message?.content;
  if (!content) throw new Error('大模型没有返回内容，可能是模型名不受支持');
  return content;
}

function isEdgeTts(tts) {
  const p = String(tts?.provider || '').toLowerCase();
  if (p === 'edge') return true;
  if (p && p !== 'auto') return false;
  return /^edge/i.test(String(tts?.model || '')) || /^edge:/i.test(String(tts?.baseUrl || ''));
}

function isDashTts(tts) {
  const base = String(tts?.baseUrl || '');
  const model = String(tts?.model || '');
  if (/compatible-mode/i.test(base)) return false;
  return /dashscope\.aliyuncs\.com|maas\.aliyuncs\.com/i.test(base) && /tts/i.test(model);
}

function dashApiV1(u) {
  let b = String(u || '').trim().replace(/\/+$/, '');
  if (/\/api\/v1$/i.test(b)) return b;
  b = b.replace(/\/(compatible-mode\/v1|v1)$/i, '');
  return b + '/api/v1';
}

async function dashTts(tts, text, { timeout, voice, speed, instruction, format, sampleRate }) {
  const input = {
    text: String(text).slice(0, 2000),
    voice: String(voice || tts.voice || 'longanlingxin_v3.1').trim(),
    format: String(format || tts.format || 'mp3').toLowerCase(),
    sample_rate: Number(sampleRate || tts.sampleRate) || 44100,
  };
  const rate = Number(speed) || Number(tts.speed);
  if (rate && Math.abs(rate - 1) > 0.001) input.rate = Math.max(0.5, Math.min(2, rate));
  const ins = String(instruction || tts.instruction || '').trim();
  if (ins) input.instruction = ins;

  const json = await postJson(
    `${dashApiV1(tts.baseUrl)}/services/audio/tts/SpeechSynthesizer`,
    { model: tts.model || 'qwen-audio-3.1-tts-flash', input },
    tts.apiKey, timeout,
  );
  const audio = json?.output?.audio ?? json?.audio ?? json?.output;
  if (typeof audio === 'string' && /^https?:/i.test(audio)) return downloadImage(audio, 120000, '音频');
  if (audio?.url) return downloadImage(audio.url, 120000, '音频');
  const b64 = audio?.data || audio?.audio || audio?.audio_data || json?.output?.audio_data;
  if (b64 && typeof b64 === 'string') {
    const buf = Buffer.from(b64.replace(/^data:audio\/[^;]+;base64,/, ''), 'base64');
    if (buf.length < 800) throw new Error('返回的音频数据过小，请检查音色是否属于该模型');
    return buf;
  }
  throw new Error(`语音合成没有返回音频：${JSON.stringify(json?.output || json).slice(0, 200)}`);
}

export async function synthesizeSpeech(tts, text, {
  timeout = TIMEOUT, voice, speed, instruction, format, sampleRate,
} = {}) {
  if (isEdgeTts(tts)) {
    const buf = await edgeSynthesize(text, {
      voice: voice || tts.voice,
      speed: Number(speed) || Number(tts.speed) || 1,
      timeout,
    });
    return buf;
  }
  if (!tts?.apiKey) throw new Error('未配置语音合成 API Key');
  if (isDashTts(tts)) {
    return dashTts(tts, text, { timeout, voice, speed, instruction, format, sampleRate });
  }
  const url = joinUrl(tts.baseUrl, '/audio/speech');
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: authHeaders(tts.apiKey),
      body: JSON.stringify({
        model: tts.model || 'tts-1',
        input: String(text).slice(0, 2000),
        voice: String(voice || tts.voice || 'alloy').trim(),
        speed: Number(speed) || Number(tts.speed) || 1,
      }),
      signal: AbortSignal.timeout(timeout),
    });
  } catch (e) {
    throw new Error(friendlyNetworkError(e));
  }
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(friendlyHttpError(res.status, t));
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 800) {
    throw new Error('返回的音频过小，可能该模型不支持语音合成，或 voice 参数不被接受');
  }
  return buf;
}

export function detectImageProvider(cfg) {
  const explicit = String(cfg?.provider || 'auto').toLowerCase();
  if (['openai', 'dashscope', 'agnes'].includes(explicit)) return explicit;
  const base = String(cfg?.baseUrl || '');
  if (/compatible-mode/i.test(base)) return 'openai';
  if (/agnes-ai\.(com|space)/i.test(base)) return 'agnes';
  if (/dashscope\.aliyuncs\.com|maas\.aliyuncs\.com/i.test(base)) return 'dashscope';
  return 'openai';
}

function agnesApiBase(baseUrl) {
  let b = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!b) return 'https://apihub.agnes-ai.com/v1';
  if (/platform\.agnes-ai\.com/i.test(b)) return 'https://apihub.agnes-ai.com/v1';
  if (/\/v1$/i.test(b)) return b;
  return b + '/v1';
}

const AGNES_RATIOS = ['1:1', '3:4', '4:3', '16:9', '9:16', '2:3', '3:2', '21:9'];
const gcd = (a, b) => (b ? gcd(b, a % b) : a);

export function agnesRatio(size) {
  const m = String(size || '').match(/^(\d{3,4})\s*[x*×]\s*(\d{3,4})$/i);
  if (!m) return '9:16';
  const w = Number(m[1]);
  const h = Number(m[2]);
  const d = gcd(w, h) || 1;
  const r = `${w / d}:${h / d}`;
  return AGNES_RATIOS.includes(r) ? r : '9:16';
}

export function agnesTier(size) {
  const s = String(size || '').trim();
  if (/^[1-4]K$/i.test(s)) return s.toUpperCase();
  const m = s.match(/^(\d{3,4})\s*[x*×]\s*(\d{3,4})$/i);
  if (!m) return '1K';
  const long = Math.max(Number(m[1]), Number(m[2]));
  if (long >= 3600) return '4K';
  if (long >= 2800) return '3K';
  if (long >= 1800) return '2K';
  return '1K';
}

async function agnesImage(cfg, prompt, { timeout = 300000, refImages = [] } = {}) {
  const refs = usableRefs(refImages);
  const body = {
    model: cfg.model || 'agnes-image-2.5-flash',
    prompt: String(prompt).slice(0, 3800),
    size: agnesTier(cfg.size),
    ratio: cfg.ratio || agnesRatio(cfg.size),
    extra_body: { response_format: 'url' },
  };
  if (refs.length) body.extra_body.image = refs.map(toDataUri);
  const json = await postJson(joinUrl(agnesApiBase(cfg.baseUrl), '/images/generations'), body, cfg.apiKey, timeout);
  const item = json?.data?.[0];
  if (!item) throw new Error(`Agnes 没有返回图片数据：${JSON.stringify(json).slice(0, 200)}`);
  if (item.b64_json) return Buffer.from(item.b64_json, 'base64');
  if (item.url) return downloadImage(item.url, 120000);
  throw new Error('Agnes 返回数据里既没有 url 也没有 b64_json');
}

async function libtvApiVideo(videoCfg, prompt, opts = {}) {
  const api = new LibTvApi({
    accessKey: videoCfg.apiKey,
    secretKey: videoCfg.secretKey,
    token: videoCfg.token,
    webid: videoCfg.webid,
    host: /^https?:\/\//i.test(String(videoCfg.baseUrl || '')) ? videoCfg.baseUrl : undefined,
    dataDir: process.env.MANJU_DATA_DIR || 'data',
  });
  const ratio = opts.aspectRatio && opts.aspectRatio !== 'adaptive' ? opts.aspectRatio : '9:16';
  const resolution = /1080/i.test(String(opts.size || '')) ? '1080p' : '720p';
  const taskId = await api.createVideoTask({
    model: videoCfg.model || 'seedance2.0',
    prompt,
    ratio,
    resolution,
    duration: Math.max(4, Math.min(15, Math.round(Number(opts.seconds) || 5))),
    modeType: 'text2video',
  });
  const url = await api.waitVideo(taskId, { onProgress: opts.onProgress });
  return api.download(url);
}

async function libtvMcpVideo(videoCfg, prompt, opts = {}) {
  const client = createLibTvClient(videoCfg);
  if (!client.token) throw new Error('LibTV 未配置 Access Key：请在「能力接入」里填写，或在 .env 设置 LIBTV_ACCESS_KEY');
  const { buffer } = await client.generateVideo({
    prompt,
    model: videoCfg.model || '',
    seconds: opts.seconds,
    ratio: opts.aspectRatio,
    onProgress: opts.onProgress,
  });
  return buffer;
}

export async function generateVideo(videoCfg, prompt, opts = {}) {
  if (!videoCfg?.apiKey && detectVideoProvider(videoCfg) !== 'libtv') throw new Error('未配置视频生成 API Key');
  const provider = detectVideoProvider(videoCfg);
  if (provider === 'libtv') {
    if (videoCfg.secretKey || videoCfg.token) return libtvApiVideo(videoCfg, prompt, opts);
    if (/^https?:\/\//i.test(String(videoCfg.baseUrl || ''))) return libtvMcpVideo(videoCfg, prompt, opts);
    return libtvVideo(videoCfg, prompt, opts);
  }
  if (provider === 'seedance') return seedanceVideo(videoCfg, prompt, opts);
  if (provider === 'dashscope') return wanVideo(videoCfg, prompt, opts);
  if (provider === 'kling') return klingVideo(videoCfg, prompt, opts);
  if (provider === 'minimax') return minimaxVideo(videoCfg, prompt, opts);
  return agnesVideo(videoCfg, prompt, opts);
}

export async function generateVideoChain(videoCfg, prompt, opts = {}) {
  const { fallbacks = [], onFallback = null, ...rest } = opts;
  const list = fallbacks.filter((c) => c && (c.apiKey || /libtv|liblib/i.test(String(c.provider || c.baseUrl || ''))));
  if (!list.length) return generateVideo(videoCfg, prompt, rest);
  const targets = [
    { name: '主通道', cfg: videoCfg },
    ...list.map((cfg, i) => ({ name: `备用通道${i + 1}`, cfg })),
  ];
  const { value } = await withFallback(targets, (cfg, target) => {
    const extra = target.name === '主通道' ? rest : { ...rest, queueRetries: 1 };
    return generateVideo(cfg, prompt, extra);
  }, { onFallback });
  return value;
}

function minimaxBase(u) {
  let b = String(u || '').trim().replace(/\/+$/, '');
  if (!b) return 'https://api.minimaxi.com';
  return b.replace(/\/v\d+$/i, '');
}

async function minimaxVideo(cfg, prompt, {
  timeout = 900000, seconds = 10, size, aspectRatio, firstFrame, onProgress, pollMs = 5000,
} = {}) {
  const base = minimaxBase(cfg.baseUrl);
  const RATIOS = ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'];
  const pick = (v) => (RATIOS.includes(String(v || '')) ? String(v) : '');
  const ratio = pick(aspectRatio) || pick(cfg.aspectRatio) || '9:16';
  const resolution = /480/i.test(String(size || cfg.size || '')) ? '480P' : '768P';

  const content = [];
  if (firstFrame && fs.existsSync(firstFrame)) {
    content.push({ type: 'image_url', image_url: { url: toDataUri(firstFrame) } });
  }
  content.push({ type: 'text', text: String(prompt).slice(0, 1800) });

  const body = {
    model: cfg.model || 'MiniMax-H3-Highspeed',
    content,
    duration: Math.max(4, Math.min(15, Math.round(Number(seconds) || 5))),
    resolution,
    ratio,
    generate_audio: !!cfg.generateAudio,
  };

  const created = await postJson(`${base}/v2/video_generation`, body, cfg.apiKey, 120000);
  const taskId = created?.task_id || created?.data?.task_id;
  if (!taskId) throw new Error(`MiniMax 任务创建失败：${JSON.stringify(created).slice(0, 220)}`);

  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, pollMs));
    const last = await getJson(`${base}/v2/query/video_generation?task_id=${encodeURIComponent(taskId)}`, cfg.apiKey, 30000);
    const item = last?.items?.[0] || last;
    const st = item?.status;
    if (typeof onProgress === 'function') onProgress({ status: st, note: st === 'running' ? '生成中' : st });
    if (st === 'succeeded' || st === 'success') {
      const url = item?.content?.url;
      if (!url) throw new Error('MiniMax 任务已完成但没有返回视频地址');
      const r = await fetch(url, { signal: AbortSignal.timeout(180000) });
      if (!r.ok) throw new Error(`下载视频失败 ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 10000) throw new Error('下载到的视频过小，可能链接已过期');
      return buf;
    }
    if (st === 'failed' || st === 'error') {
      throw new Error(`MiniMax 生成失败：${item?.error?.message || last?.base_resp?.status_msg || '未知原因'}`);
    }
  }
  throw new Error(`MiniMax 生成超时（${Math.round(timeout / 1000)} 秒），任务 ${taskId} 可能仍在排队`);
}

async function wanVideo(cfg, prompt, {
  timeout = 900000, seconds = 5, size, firstFrame, onProgress, pollMs = 6000,
} = {}) {
  const base = dashApiV1(cfg.baseUrl);
  const input = { prompt: String(prompt).slice(0, 1500) };
  if (firstFrame && fs.existsSync(firstFrame)) input.img_url = toDataUri(firstFrame);

  const body = {
    model: cfg.model || 'wan2.5-i2v-preview',
    input,
    parameters: {
      resolution: /1080/i.test(String(size || cfg.size || '')) ? '1080P' : '720P',
      duration: Math.max(3, Math.min(10, Math.round(Number(seconds) || 5))),
      prompt_extend: true,
    },
  };

  const created = await postJson(
    `${base}/services/aigc/video-generation/video-synthesis`,
    body, cfg.apiKey, 120000, { 'X-DashScope-Async': 'enable' },
  );
  const taskId = created?.output?.task_id;
  if (!taskId) throw new Error(`通义万相任务创建失败：${JSON.stringify(created).slice(0, 200)}`);

  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, pollMs));
    const last = await getJson(`${base}/tasks/${encodeURIComponent(taskId)}`, cfg.apiKey, 30000);
    const st = last?.output?.task_status;
    if (typeof onProgress === 'function') onProgress({ status: st, note: st === 'RUNNING' ? '生成中' : st });
    if (st === 'SUCCEEDED') {
      const url = last?.output?.video_url;
      if (!url) throw new Error('通义万相任务已完成但没有返回视频地址');
      const r = await fetch(url, { signal: AbortSignal.timeout(180000) });
      if (!r.ok) throw new Error(`下载视频失败 ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 10000) throw new Error('下载到的视频过小，可能链接已过期');
      return buf;
    }
    if (st === 'FAILED' || st === 'CANCELED') {
      throw new Error(`通义万相生成失败：${last?.output?.message || last?.message || '未知原因'}`);
    }
  }
  throw new Error(`通义万相生成超时（${Math.round(timeout / 1000)} 秒），任务 ${taskId} 可能仍在排队`);
}

function klingBase(u) {
  let b = String(u || '').trim().replace(/\/+$/, '');
  if (!b) return 'https://api-beijing.klingai.com/v1';
  if (/\/v1$/i.test(b)) return b;
  b = b.replace(/\/v\d+$/i, '');
  return b + '/v1';
}

function klingJwt(ak, sk) {
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const payload = b64({ iss: ak, exp: now + 1800, nbf: now - 5 });
  const sig = crypto.createHmac('sha256', String(sk)).update(`${head}.${payload}`).digest('base64url');
  return `${head}.${payload}.${sig}`;
}

async function klingVideo(cfg, prompt, {
  timeout = 900000, seconds = 5, firstFrame, onProgress, pollMs = 6000,
} = {}) {
  if (!cfg.secretKey) throw new Error('可灵需要同时配置 AccessKey（apiKey）与 SecretKey（secretKey）');
  const base = klingBase(cfg.baseUrl);
  const jwt = klingJwt(cfg.apiKey, cfg.secretKey);
  const dur = Number(seconds) >= 8 ? '10' : '5';

  const body = {
    model_name: cfg.model || 'kling-v2-1',
    prompt: String(prompt).slice(0, 1500),
    negative_prompt: '',
    cfg_scale: 0.5,
    mode: /1080/i.test(String(cfg.size || '')) ? 'pro' : 'std',
    duration: dur,
  };
  if (firstFrame && fs.existsSync(firstFrame)) {
    body.image = fs.readFileSync(firstFrame).toString('base64');
  }

  const created = await postJson(`${base}/videos/image2video`, body, jwt, 120000);
  const taskId = created?.data?.task_id;
  if (!taskId) throw new Error(`可灵任务创建失败：${JSON.stringify(created).slice(0, 220)}`);

  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, pollMs));
    const last = await getJson(`${base}/videos/image2video/${encodeURIComponent(taskId)}`, jwt, 30000);
    const st = last?.data?.task_status;
    if (typeof onProgress === 'function') onProgress({ status: st, note: st === 'processing' ? '生成中' : st });
    if (st === 'succeed') {
      const url = last?.data?.task_result?.videos?.[0]?.url;
      if (!url) throw new Error('可灵任务已完成但没有返回视频地址');
      const r = await fetch(url, { signal: AbortSignal.timeout(180000) });
      if (!r.ok) throw new Error(`下载视频失败 ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 10000) throw new Error('下载到的视频过小，可能链接已过期');
      return buf;
    }
    if (st === 'failed') {
      throw new Error(`可灵生成失败：${last?.data?.task_status_msg || '未知原因'}`);
    }
  }
  throw new Error(`可灵生成超时（${Math.round(timeout / 1000)} 秒），任务 ${taskId} 可能仍在排队`);
}

export function detectVideoProvider(cfg) {
  const explicit = String(cfg?.provider || 'auto').toLowerCase();
  if (['agnes', 'seedance', 'dashscope', 'kling', 'minimax', 'libtv'].includes(explicit)) return explicit;
  const base = String(cfg?.baseUrl || '');
  if (/\blibtv\b|liblib/i.test(base)) return 'libtv';
  if (/volces\.com|volcengine/i.test(base)) return 'seedance';
  if (/dashscope\.aliyuncs\.com|maas\.aliyuncs\.com/i.test(base)) return 'dashscope';
  if (/klingai\.com|kling\.ai/i.test(base)) return 'kling';
  if (/minimaxi\.com|minimax\.chat/i.test(base)) return 'minimax';
  return 'agnes';
}

async function libtvVideo(cfg, prompt, {
  timeout = 900000, seconds = 5, size, aspectRatio, firstFrame, onProgress, pollMs = 6000,
} = {}) {
  const exe = String(cfg.baseUrl || cfg.libtvPath || 'libtv').trim();
  const modelKey = cfg.model || 'seedance-2-0';
  const dur = Math.max(4, Math.min(12, Math.round(Number(seconds) || 5)));
  const ratio = aspectRatio || cfg.aspectRatio || '9:16';
  const res = /1080/i.test(String(size || cfg.size || '')) ? '1080p'
    : /480/i.test(String(size || cfg.size || '')) ? '480p' : '720p';

  const submitArgs = [
    firstFrame && fs.existsSync(firstFrame) ? 'image2video' : 'text2video',
    firstFrame && fs.existsSync(firstFrame) ? '--image' : '--prompt',
    firstFrame && fs.existsSync(firstFrame) ? firstFrame : String(prompt).slice(0, 3800),
    '--prompt', String(prompt).slice(0, 3800),
    '--model', modelKey,
    '--duration', `${dur}s`,
    '--ratio', ratio,
    '--resolution', res,
  ];
  const cleanSubmitArgs = [];
  let skipNext = false;
  for (let i = 0; i < submitArgs.length; i++) {
    if (skipNext) { skipNext = false; continue; }
    const a = submitArgs[i];
    if (firstFrame && a === 'image2video' && submitArgs[i + 1] === '--prompt') {
    }
    cleanSubmitArgs.push(a);
  }

  let taskId;
  try {
    const out = await runCli(exe, cleanSubmitArgs, 60000);
    taskId = parseTaskId(out.stdout + '\n' + out.stderr);
  } catch (e) {
    throw new Error(`LibTV 提交失败：${e.message}（请确认已跑过 "libtv login" 完成登录）`);
  }
  if (!taskId) throw new Error(`LibTV 提交成功但没拿到 task id：${JSON.stringify({ args: cleanSubmitArgs }).slice(0, 200)}`);

  if (typeof onProgress === 'function') onProgress({ status: 'running', note: `已提交任务 ${taskId}` });

  const deadline = Date.now() + timeout;
  let finalOutput = '';
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, pollMs));
    let out;
    try { out = await runCli(exe, ['query', '--task-id', taskId, '--json'], 30000); } catch { out = await runCli(exe, ['query', '--task-id', taskId], 30000); }
    finalOutput = out.stdout + '\n' + out.stderr;
    const st = parseStatus(finalOutput);
    if (typeof onProgress === 'function') onProgress({ status: st, note: `生成中 · ${st}` });
    if (['success', 'succeeded', 'completed', 'done'].includes(String(st).toLowerCase())) {
      break;
    }
    if (['fail', 'failed', 'error', 'canceled', 'cancelled'].includes(String(st).toLowerCase())) {
      throw new Error(`LibTV 任务失败：${finalOutput.slice(-300)}`);
    }
  }

  const tmpDir = fs.mkdtempSync(path.join(tmpdir(), 'libtv-video-'));
  try {
    await runCli(exe, ['download', '--task-id', taskId, '--output-dir', tmpDir], 120000);
  } catch (e) {
    throw new Error(`LibTV 下载失败：${e.message}`);
  }

  let videoFile;
  for (const f of fs.readdirSync(tmpDir, { recursive: true })) {
    if (typeof f !== 'string') continue;
    if (/\.(mp4|mov|webm)$/i.test(f)) { videoFile = f; break; }
  }
  if (!videoFile) {
    const m = finalOutput.match(/[A-Z]:\\[^\s"']+\.(mp4|mov|webm)/i) || finalOutput.match(/\/[^\s"']+\.(mp4|mov|webm)/i);
    if (m && fs.existsSync(m[0])) videoFile = m[0];
  }
  if (!videoFile) throw new Error(`LibTV 下载目录里没找到视频文件：${tmpDir} 内容=${fs.readdirSync(tmpDir)}`);

  const buf = fs.readFileSync(videoFile);
  if (buf.length < 10000) throw new Error(`LibTV 下载到的视频过小（${buf.length} 字节），可能不完整`);
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  return buf;
}

function runCli(exe, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, {
      windowsHide: true,
      env: { ...process.env },
    });
    let stdout = '', stderr = '';
    p.stdout.on('data', (d) => { stdout += String(d); });
    p.stderr.on('data', (d) => { stderr += String(d); });
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      p.kill('SIGKILL');
      reject(new Error(`CLI 超时（${timeoutMs / 1000}s）`));
    }, timeoutMs);
    p.on('error', (e) => {
      clearTimeout(timer);
      if (done) return;
      done = true;
      reject(new Error(`找不到或启动失败：${e.message}（请确认已安装 LibTV CLI 并加入 PATH）`));
    });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (done) return;
      done = true;
      if (code !== 0 && !stdout && !stderr) {
        reject(new Error(`CLI 退出码 ${code}，无任何输出`));
      } else {
        resolve({ stdout, stderr, code });
      }
    });
  });
}

function parseTaskId(text) {
  try {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) {
      const j = JSON.parse(m[0]);
      const id = j.task_id || j.taskId || j.sessionId || j.session_id || j.id || j.data?.task_id || j.data?.taskId;
      if (id) return String(id);
    }
  } catch { /* not json */ }
  const rm = text.match(/task[_ -]?id[=:：\s]+([A-Za-z0-9_-]+)/i)
    || text.match(/session[_ -]?id[=:：\s]+([A-Za-z0-9_-]+)/i)
    || text.match(/taskId[:：\s]+([A-Za-z0-9_-]+)/);
  if (rm) return rm[1];
  return null;
}

function parseStatus(text) {
  try {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) {
      const j = JSON.parse(m[0]);
      return j.status || j.state || j.data?.status || j.data?.state || '';
    }
  } catch { /* not json */ }
  const rm = text.match(/status[=:：\s]+(\w+)/i) || text.match(/state[=:：\s]+(\w+)/i);
  if (rm) return rm[1];
  if (/success|succeeded|completed|done|成功/i.test(text)) return 'success';
  if (/fail|failed|error|cancel|失败/i.test(text)) return 'failed';
  if (/running|processing|排队|处理中/i.test(text)) return 'running';
  return '';
}

async function checkLibtvLogin(exe) {
  const credPath = path.join(
    process.env.USERPROFILE || process.env.HOME || tmpdir(),
    '.libtv', 'credentials.json'
  );
  const hasFile = fs.existsSync(credPath);
  if (!hasFile) return false;
  const candidates = [['whoami'], ['login', '--check'], ['me'], ['user', 'info']];
  for (const args of candidates) {
    try {
      const out = await runCli(exe, args, 15000);
      const txt = (out.stdout || '') + '\n' + (out.stderr || '');
      if (out.code === 0 && txt.trim()) return true;
      if (/unauthorized|not.logged|no.credential|登录/i.test(txt)) return false;
    } catch { /* 命令不存在或超时，试下一个 */ }
  }
  return true;
}

async function libtvListModels(exe) {
  try {
    const out = await runCli(exe, ['model', 'search', '-t', 'video', '--json'], 20000);
    const models = parseModelList(out.stdout + '\n' + out.stderr);
    if (models.length) return models;
  } catch { /* 退到纯文本 */ }
  try {
    const out = await runCli(exe, ['model', 'search', '-t', 'video'], 20000);
    const models = parseModelList(out.stdout + '\n' + out.stderr);
    if (models.length) return models;
  } catch { /* ignore */ }
  try {
    const out = await runCli(exe, ['model', 'list'], 20000);
    const models = parseModelList(out.stdout + '\n' + out.stderr);
    if (models.length) return models;
  } catch { /* ignore */ }
  return ['seedance-2-0', 'kling-3-0', 'wan-2-6', 'minimax-h3'];
}

function parseModelList(text) {
  const keys = new Set();
  try {
    const m = text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (m) {
      const j = JSON.parse(m[0]);
      const items = Array.isArray(j) ? j : (j.data && Array.isArray(j.data) ? j.data : (j.models && Array.isArray(j.models) ? j.models : []));
      for (const it of items) {
        if (typeof it === 'string') keys.add(it);
        else if (it && typeof it === 'object') {
          const k = it.key || it.modelKey || it.model_key || it.name || it.id;
          if (k) keys.add(String(k));
        }
      }
    }
  } catch { /* not json */ }
  const keyRe = /\b([a-z][a-z0-9]*[-_][a-z0-9]+(?:[-_][a-z0-9]+)*)\b/gi;
  let mm;
  while ((mm = keyRe.exec(text)) !== null) {
    const k = mm[1].toLowerCase();
    if (/(search|model|video|text|image|ratio|resolution|prompt|output|help|version)/.test(k)) continue;
    if (k.length < 5 || k.length > 40) continue;
    keys.add(k);
  }
  return [...keys];
}

function arkBase(u) {
  let b = String(u || '').trim().replace(/\/+$/, '');
  if (!b) return 'https://ark.cn-beijing.volces.com/api/v3';
  if (/\/api\/v3$/i.test(b)) return b;
  b = b.replace(/\/api\/v\d+$/i, '');
  return b + '/api/v3';
}

/* 参考素材转 URL：http(s) 直传；本地图片转 data URI；本地视频/音频不支持（体积过大），直接忽略 */
function refUrl(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return fs.existsSync(s) ? toDataUri(s) : '';
}
function refRemoteUrl(v) {
  const s = String(v || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

async function seedanceVideo(cfg, prompt, {
  timeout = 900000, seconds = 5, size, aspectRatio, firstFrame,
  refImages = [], refVideo, refAudio, generateAudio,
  onProgress, pollMs = 5000,
} = {}) {
  const base = arkBase(cfg.baseUrl);
  const ratio = aspectRatio || cfg.aspectRatio || '16:9';
  const dur = Math.max(4, Math.min(12, Math.round(Number(seconds) || 5)));

  // === 官方 schema：POST /contents/generations/tasks ===
  // 顶层字段：model, content, ratio, duration, watermark, generate_audio
  // content item 类型：text / image_url / video_url / audio_url，各带 role
  // 参考图最多 4 张（首帧 + 追加参考），全部走 reference_image
  const content = [{ type: 'text', text: String(prompt).slice(0, 3000) }];
  const imgUrls = [...new Set([firstFrame, ...(Array.isArray(refImages) ? refImages : [])].map(refUrl).filter(Boolean))].slice(0, 4);
  for (const url of imgUrls) {
    content.push({ type: 'image_url', image_url: { url }, role: 'reference_image' });
  }
  const vUrl = refRemoteUrl(refVideo);
  if (vUrl) content.push({ type: 'video_url', video_url: { url: vUrl }, role: 'reference_video' });
  const aUrl = refRemoteUrl(refAudio);
  if (aUrl) content.push({ type: 'audio_url', audio_url: { url: aUrl }, role: 'reference_audio' });

  const body = {
    model: cfg.model || 'doubao-seedance-2-0-mini-260615',
    content,
    ratio,
    duration: dur,
    watermark: false,
    generate_audio: generateAudio === true || cfg.generateAudio === true,
  };
  const created = await postJson(
    `${base}/contents/generations/tasks`,
    body,
    cfg.apiKey, 180000,
  );
  const taskId = created?.id || created?.task_id;
  if (!taskId) throw new Error(`Seedance 任务创建失败：${JSON.stringify(created).slice(0, 300)}`);

  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, pollMs));
    const last = await getJson(`${base}/contents/generations/tasks/${encodeURIComponent(taskId)}`, cfg.apiKey, 30000);
    const st = last?.status;
    if (typeof onProgress === 'function') onProgress({ status: st, note: st === 'running' ? '生成中' : st });
    if (st === 'succeeded' || st === 'success') {
      // 官方返回结构：content.video_url（也可能在 output.video_url）
      const url = last?.content?.video_url || last?.output?.video_url;
      if (!url) throw new Error('Seedance 任务已完成但没有返回视频地址');
      const r = await fetch(url, { signal: AbortSignal.timeout(180000) });
      if (!r.ok) throw new Error(`下载视频失败 ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 10000) throw new Error('下载到的视频过小，可能链接已过期');
      return buf;
    }
    if (st === 'failed' || st === 'canceled') {
      throw new Error(`Seedance 生成失败：${last?.error?.message || JSON.stringify(last?.error || last).slice(0, 200)}`);
    }
  }
  throw new Error(`Seedance 生成超时（${Math.round(timeout / 1000)} 秒），任务 ${taskId} 可能仍在排队`);
}

async function agnesVideo(videoCfg, prompt, {
  timeout = 900000, seconds = 5, size, aspectRatio, seed, onProgress, pollMs = 4000, queueRetries = 4,
} = {}) {
  const base = agnesApiBase(videoCfg.baseUrl);
  const model = videoCfg.model || 'agnes-video-2.5-flash';
  const body = {
    model,
    prompt: String(prompt).slice(0, 2000),
    seconds: String(Math.max(4, Math.min(12, Math.round(Number(seconds) || 5)))),
    mode: 'text',
    size: String(size || videoCfg.size || '720P').toUpperCase(),
    aspect_ratio: aspectRatio || videoCfg.aspectRatio || '9:16',
  };
  if (seed) body.seed = Math.floor(seed);

  let created = null;
  const maxTry = Math.max(1, Math.min(4, Number(queueRetries) || 4));
  for (let attempt = 1; attempt <= maxTry; attempt++) {
    try {
      created = await postJson(`${base}/videos`, body, videoCfg.apiKey, 120000);
      break;
    } catch (e) {
      const transient = /queue is full|服务暂时不可用|5\d\d|忙/i.test(e.message);
      if (!transient) throw e;
      if (attempt === maxTry) {
        if (/video_queue_full|queue is full/i.test(e.message)) {
          throw new Error(`视频队列已满（服务商侧限流）：已自动重试 ${maxTry} 次仍未排上。请稍后再试，或换用额度更高的付费模型 agnes-video-2.5 / 升级 Token Plan`);
        }
        throw e;
      }
      const wait = 20000 * attempt;
      if (typeof onProgress === 'function') onProgress({ status: 'queued', note: `队列已满，${wait / 1000}s 后重试第 ${attempt + 1} 次` });
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  const videoId = created?.video_id || created?.id;
  if (!videoId) throw new Error(`视频任务创建失败：${JSON.stringify(created).slice(0, 200)}`);

  const deadline = Date.now() + timeout;
  let last = null;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, pollMs));
    last = await getJson(
      `${base.replace(/\/v1$/i, '')}/agnesapi?video_id=${encodeURIComponent(videoId)}&model_name=${encodeURIComponent(model)}`,
      videoCfg.apiKey, 30000,
    );
    const st = last?.status;
    if (typeof onProgress === 'function') onProgress(last);
    if (st === 'completed') {
      if (!last.url) throw new Error('视频任务已完成但没有返回 url');
      const r = await fetch(last.url, { signal: AbortSignal.timeout(180000) });
      if (!r.ok) throw new Error(`下载视频失败 ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 10000) throw new Error('下载到的视频过小，可能链接已过期');
      return buf;
    }
    if (st === 'failed') {
      throw new Error(`视频生成失败：${last?.error?.message || '未知原因'}`);
    }
  }
  throw new Error(`视频生成超时（${Math.round(timeout / 1000)} 秒），任务可能仍在排队：${videoId}`);
}

function dashBase(u) {
  let b = String(u || '').trim().replace(/\/+$/, '');
  if (/\/api\/v1$/i.test(b)) return b;
  b = b.replace(/\/(compatible-mode\/v1|v1)$/i, '');
  return b + '/api/v1';
}

function pickImageUrl(json) {
  const content = json?.output?.choices?.[0]?.message?.content;
  if (Array.isArray(content)) {
    const hit = content.find((c) => c?.image);
    if (hit) return hit.image;
  }
  const results = json?.output?.results;
  if (Array.isArray(results) && results[0]?.url) return results[0].url;
  return json?.output?.image_url || json?.data?.[0]?.url || '';
}

async function downloadImage(url, timeout, label = '图片') {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(timeout) });
    if (!r.ok) throw new Error(`下载${label}失败 ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 1024) throw new Error(`下载到的${label}过小，可能是临时链接已过期`);
    return buf;
  } catch (e) {
    throw new Error(friendlyNetworkError(e));
  }
}

async function pollDashTask(base, taskId, apiKey, deadlineMs) {
  const started = Date.now();
  while (Date.now() - started < deadlineMs) {
    await new Promise((r) => setTimeout(r, 2500));
    const j = await getJson(`${base}/tasks/${encodeURIComponent(taskId)}`, apiKey, 30000);
    const status = j?.output?.task_status || '';
    if (status === 'SUCCEEDED') {
      const url = pickImageUrl(j);
      if (!url) throw new Error(`任务成功但没有返回图片地址：${JSON.stringify(j.output).slice(0, 200)}`);
      return url;
    }
    if (['FAILED', 'CANCELED', 'UNKNOWN'].includes(status)) {
      const msg = j?.output?.message || j?.output?.code || '未知原因';
      throw new Error(`生图任务${status === 'CANCELED' ? '被取消' : '失败'}：${msg}`);
    }
  }
  throw new Error(`生图任务超时（${Math.round(deadlineMs / 1000)} 秒）仍未完成，可稍后在生成记录里查看`);
}

async function dashscopeImage(cfg, prompt, { timeout = 180000, refImages = [], seed = 0 }) {
  const model = cfg.model || 'qwen-image-2.1-turbo';
  const base = dashBase(cfg.baseUrl);
  const key = cfg.apiKey;
  const refs = usableRefs(refImages);

  let size = String(cfg.size || '1080x1920').replace(/[xX×*]/, '*').trim();
  if (!/^\d{3,4}\*\d{3,4}$/.test(size)) size = '';
  if (size) {
    const [w, h] = size.split('*').map(Number);
    const clamp = (n) => Math.max(512, Math.min(2048, n));
    if (w < 512 || w > 2048 || h < 512 || h > 2048 || w / h > 8 || h / w > 8) size = '1080*1920';
    else size = `${clamp(w)}*${clamp(h)}`;
  }

  if (/^wanx/i.test(model)) {
    const body = {
      model,
      input: { prompt: String(prompt).slice(0, 1600) },
      parameters: { n: 1, watermark: false, ...(size ? { size } : {}), ...(seed ? { seed: Math.floor(seed) } : {}) },
      ...(cfg.negative ? { input: { prompt: String(prompt).slice(0, 1600), negative_prompt: String(cfg.negative).slice(0, 500) } } : {}),
    };
    const created = await postJson(
      `${base}/services/aigc/text2image/image-synthesis`, body, key, 60000,
      { 'X-DashScope-Async': 'enable' },
    );
    const taskId = created?.output?.task_id;
    if (!taskId) throw new Error('接口没有返回 task_id，请确认模型名是否为 wanx 系列');
    const url = await pollDashTask(base, taskId, key, timeout);
    return downloadImage(url, 120000);
  }

  const content = [{ text: String(prompt).slice(0, 3000) }];
  for (const ref of refs) content.push({ image: toDataUri(ref) });
  const body = {
    model,
    input: { messages: [{ role: 'user', content }] },
    parameters: { n: 1, watermark: false, prompt_extend: true, ...(size ? { size } : {}), ...(seed ? { seed: Math.floor(seed) } : {}) },
  };
  if (/^qwen-image-3/i.test(model) && cfg.negative) {
    body.parameters.negative_prompt = String(cfg.negative).slice(0, 500);
  }
  const json = await postJson(`${base}/services/aigc/multimodal-generation/generation`, body, key, timeout);
  const url = pickImageUrl(json);
  if (!url) throw new Error(`接口没有返回图片地址：${JSON.stringify(json?.output || json).slice(0, 200)}`);
  return downloadImage(url, 120000);
}

async function postForm(url, form, apiKey, timeout = TIMEOUT) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${String(apiKey || '').trim()}` },
      body: form,
      signal: AbortSignal.timeout(timeout),
    });
  } catch (e) {
    throw new Error(friendlyNetworkError(e));
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(friendlyHttpError(res.status, text));
  }
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('json')) {
    const text = await res.text().catch(() => '');
    throw new Error(`接口返回的不是 JSON（可能是网页或错误页）：${text.slice(0, 120)}`);
  }
  return res.json();
}

export async function generateImage(imageCfg, prompt, { timeout = 180000, refImages = [], seed = 0 } = {}) {
  if (String(imageCfg?.provider || '').toLowerCase() === 'comfy') {
    return comfy.generateImage(imageCfg, prompt, { timeout, refImages: usableRefs(refImages), seed });
  }
  if (!imageCfg?.apiKey) throw new Error('未配置图片生成 API Key');
  const refs = usableRefs(refImages);
  const provider = detectImageProvider(imageCfg);
  if (provider === 'agnes') {
    return agnesImage(imageCfg, prompt, { timeout, refImages: refs });
  }
  if (provider === 'dashscope') {
    return dashscopeImage(imageCfg, prompt, { timeout, refImages: refs, seed });
  }

  if (refs.length && typeof FormData === 'function') {
    const form = new FormData();
    form.append('model', imageCfg.model || 'gpt-image-1');
    form.append('prompt', String(prompt).slice(0, 3800));
    form.append('n', '1');
    form.append('size', imageCfg.size || '1080x1920');
    for (const ref of refs) {
      const ext = path.extname(ref).toLowerCase();
      const blob = new Blob([fs.readFileSync(ref)], { type: IMAGE_MIME[ext] || 'image/png' });
      form.append(refs.length > 1 ? 'image[]' : 'image', blob, path.basename(ref));
    }
    const json = await postForm(joinUrl(imageCfg.baseUrl, '/images/edits'), form, imageCfg.apiKey, timeout);
    const item = json?.data?.[0];
    if (!item) throw new Error('图生图接口没有返回图片数据，请确认该服务支持 images/edits');
    if (item.b64_json) return Buffer.from(item.b64_json, 'base64');
    if (item.url) return downloadImage(item.url, timeout);
    throw new Error('返回数据里既没有 b64_json 也没有 url');
  }

  const url = joinUrl(imageCfg.baseUrl, '/images/generations');
  const body = {
    model: imageCfg.model || 'gpt-image-1',
    prompt: String(prompt).slice(0, 3800),
    n: 1,
    size: imageCfg.size || '1080x1920',
  };
  if (imageCfg.responseFormat) body.response_format = imageCfg.responseFormat;
  if (seed) body.seed = Math.floor(seed);

  const json = await postJson(url, body, imageCfg.apiKey, timeout);
  const item = json?.data?.[0];
  if (!item) throw new Error('接口没有返回图片数据，请确认该服务支持 images/generations');
  if (item.b64_json) return Buffer.from(item.b64_json, 'base64');
  if (item.url) return downloadImage(item.url, timeout);
  throw new Error('返回数据里既没有 b64_json 也没有 url');
}

export async function testCapability(name, cfg) {
  const t0 = Date.now();
  const done = (ok, message) => ({ ok, message, latencyMs: Date.now() - t0 });
  try {
    if (name === 'llm') {
      if (!cfg.apiKey) return done(false, '请先填写 API Key');
      if (!cfg.baseUrl) return done(false, '请先填写 Base URL');
      const content = await chatCompletion(cfg, {
        user: '只回复两个字：正常',
        temperature: 0,
        timeout: 45000,
      });
      return done(true, `连接成功，模型 ${cfg.model || '默认'} 已响应（返回：${String(content).trim().slice(0, 20)}）`);
    }

    if (name === 'tts') {
      if (!cfg.apiKey) return done(false, '请先填写 API Key');
      const buf = await synthesizeSpeech(cfg, '测试语音', { timeout: 60000 });
      return done(true, `连接成功，已合成 ${(buf.length / 1024).toFixed(1)} KB 音频`);
    }

    if (name === 'image') {
      if (String(cfg.provider || '').toLowerCase() === 'comfy') {
        const info = await comfy.test(cfg);
        if (info.missing?.length) {
          return done(false, `本地 ComfyUI 已连通，但工作流映射缺失：${info.missing.join('、')}`);
        }
        return done(true, `本地 ComfyUI 已连通 · ${info.device || 'GPU'}${info.vram ? ' · 显存 ' + info.vram : ''}`
          + ` · ${info.builtin ? '内置锁脸工作流' : '自定义工作流'} ${info.nodes} 个节点（不消耗云端额度）`);
      }
      if (!cfg.apiKey) return done(false, '请先填写 API Key');
      const buf = await generateImage(cfg, 'a simple blue circle on white background', { timeout: 180000 });
      return done(true, `连接成功，已生成测试图 ${(buf.length / 1024).toFixed(1)} KB（本次会消耗 1 次额度）`);
    }

    if (name === 'video') {
      const provider = detectVideoProvider(cfg);
      if (provider === 'libtv') {
        if (cfg.secretKey || cfg.token) {
          try {
            const api = new LibTvApi({
              accessKey: cfg.apiKey, secretKey: cfg.secretKey, token: cfg.token, webid: cfg.webid,
              host: /^https?:\/\//i.test(String(cfg.baseUrl || '')) ? cfg.baseUrl : undefined,
              dataDir: process.env.MANJU_DATA_DIR || 'data',
            });
            const tools = await api.listTools('video');
            const hasSeed = tools.some((t) => /seedance/i.test(t.toolKey));
            return done(!!cfg.token, `LibTV API 已连通 · 视频模型 ${tools.length} 个${hasSeed ? ' · 含 seedance2.0' : ''}${cfg.token ? ' · 可生成' : ' · 缺用户 token，只能读'}`);
          } catch (e) {
            return done(false, `LibTV API 连接失败：${e.message}`);
          }
        }
        if (/^https?:\/\//i.test(String(cfg.baseUrl || ''))) {
          if (!cfg.apiKey) return done(false, 'LibTV MCP 通道需要 Access Key：请在「能力接入」填写，或在 .env 设置 LIBTV_ACCESS_KEY');
          try {
            const probe = await libtvMcpProbe(cfg);
            const toolOk = probe.tools.includes('generate_video') || probe.tools.includes('generation_submit');
            return done(toolOk, `LibTV MCP 已连通 · 工具 ${probe.tools.length} 个${toolOk ? ' · 视频生成可用' : ' · 缺少视频生成工具'}`);
          } catch (e) {
            return done(false, `LibTV MCP 连接失败：${e.message}`);
          }
        }
        const exe = String(cfg.baseUrl || 'libtv').trim();
        try {
          const out = await runCli(exe, ['--help'], 15000);
          const loginOk = await checkLibtvLogin(exe);
          if (!loginOk) {
            return done(false, `LibTV CLI 可用（版本信息：${(out.stdout || '').match(/version\s+(\d[\d.]+)/i)?.[1] || '未知'}），但未完成登录。请在终端跑一次：libtv login`);
          }
          const modelList = await libtvListModels(exe);
          const modelOk = cfg.model ? (modelList.includes(cfg.model) ? `模型 ${cfg.model} 可用` : `模型 ${cfg.model} 未在列表里（可用：${modelList.slice(0, 5).join(', ')}）`) : `默认模型 seedance-2-0（可用模型：${modelList.slice(0, 5).join(', ')}）`;
          return done(true, `LibTV CLI 已就绪 · 已登录 · ${modelOk}`);
        } catch (e) {
          return done(false, `LibTV CLI 不可用：${e.message}。安装：powershell Invoke-WebRequest -Uri "https://liblibai-web-static.liblib.cloud/cli/latest/install-libtv-cli.ps1" -UseBasicParsing | Invoke-Expression；安装后跑 libtv login`);
        }
      }
      if (!cfg.apiKey) return done(false, '请先填写 API Key');
      const buf = await generateVideo(cfg, 'a calm river at sunset, slow camera push in, cinematic', {
        seconds: 4, timeout: 600000, pollMs: 5000,
      });
      return done(true, `连接成功，已生成测试视频 ${(buf.length / 1024 / 1024).toFixed(1)} MB（本次会消耗额度）`);
    }

    return done(false, '未知能力');
  } catch (e) {
    return done(false, e.message || String(e));
  }
}

export function maskKey(key) {
  const k = String(key || '');
  if (!k) return '';
  if (k.length <= 8) return '****';
  return `${k.slice(0, 3)}****${k.slice(-4)}`;
}

export function maskSettings(settings) {
  return {
    ...settings,
    llm: { ...settings.llm, apiKey: maskKey(settings.llm?.apiKey), hasKey: !!settings.llm?.apiKey },
    tts: { ...settings.tts, apiKey: maskKey(settings.tts?.apiKey), hasKey: !!settings.tts?.apiKey },
    image: { ...settings.image, apiKey: maskKey(settings.image?.apiKey), hasKey: !!settings.image?.apiKey },
    video: {
      ...settings.video,
      apiKey: maskKey(settings.video?.apiKey),
      hasKey: !!settings.video?.apiKey,
      premium: {
        ...(settings.video?.premium || {}),
        apiKey: maskKey(settings.video?.premium?.apiKey),
        hasKey: !!settings.video?.premium?.apiKey,
      },
    },
  };
}

export function mergeSecrets(incoming, current) {
  const mergeOne = (inc = {}, cur = {}) => {
    const key = inc.apiKey;
    const isMaskOrEmpty = !key || key.includes('****');
    return { ...cur, ...inc, apiKey: isMaskOrEmpty ? (cur.apiKey || '') : key };
  };
  return {
    ...incoming,
    llm: mergeOne(incoming.llm, current.llm),
    tts: mergeOne(incoming.tts, current.tts),
    image: mergeOne(incoming.image, current.image),
    video: {
      ...mergeOne(incoming.video, current.video),
      premium: mergeOne(incoming.video?.premium, current.video?.premium),
      route: { ...(current.video?.route || {}), ...(incoming.video?.route || {}) },
    },
  };
}
