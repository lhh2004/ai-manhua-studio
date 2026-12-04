import fs from 'node:fs';
import path from 'node:path';

export const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504, 522, 524]);

export function isRetryable(err, attempt = 0) {
  if (!err) return false;
  if (err.retryable === true) return true;
  if (err.retryable === false) return false;
  const status = Number(err.status || 0);
  if (status) {
    if (RETRYABLE_STATUS.has(status)) return true;
    if (status >= 400 && status < 500) return false;
  }
  const msg = String(err.message || '');
  return /ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|ENOTFOUND|EAI_AGAIN|socket hang up|fetch failed|network|timeout|timed out|超时|网络|队列已满|queue is full|video_queue_full|限流|请求太频繁|too many|rate limit|429|502|503|504/i.test(msg);
}

export function retryAfterMs(err) {
  const raw = err && err.retryAfter;
  if (!raw) return null;
  const n = Number(raw);
  if (Number.isFinite(n) && n >= 0) return Math.min(n * 1000, 120000);
  const t = Date.parse(String(raw));
  if (Number.isFinite(t)) return Math.max(0, Math.min(t - Date.now(), 120000));
  return null;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function backoffDelay(attempt, { baseMs = 1000, maxMs = 30000, jitter = 0.25 } = {}) {
  const exp = Math.min(maxMs, baseMs * 2 ** attempt);
  const delta = exp * jitter * (Math.random() * 2 - 1);
  return Math.max(200, Math.round(exp + delta));
}

export async function withRetry(fn, opts = {}) {
  const {
    retries = 3,
    baseMs = 1000,
    maxMs = 30000,
    jitter = 0.25,
    shouldRetry = isRetryable,
    onRetry = null,
    label = '请求',
    signal = null,
  } = opts;

  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (signal?.aborted) throw Object.assign(new Error(`${label} 已取消`), { retryable: false });
    try {
      return await fn(attempt);
    } catch (e) {
      lastErr = e;
      const canRetry = attempt < retries && shouldRetry(e, attempt);
      if (!canRetry) throw e;
      const waitMs = retryAfterMs(e) ?? backoffDelay(attempt, { baseMs, maxMs, jitter });
      try {
        onRetry?.({ label, attempt: attempt + 1, retries, waitMs, error: e });
      } catch { /* 回调出错绝不影响主流程 */ }
      await sleep(waitMs);
    }
  }
  throw lastErr;
}

export class CircuitBreaker {
  constructor({ name = 'breaker', threshold = 5, cooldownMs = 60000 } = {}) {
    this.name = name;
    this.threshold = threshold;
    this.cooldownMs = cooldownMs;
    this.failures = 0;
    this.openedAt = 0;
  }

  get open() {
    if (!this.openedAt) return false;
    if (Date.now() - this.openedAt >= this.cooldownMs) {
      this.openedAt = 0;
      this.failures = Math.max(0, this.threshold - 1);
      return false;
    }
    return true;
  }

  success() {
    this.failures = 0;
    this.openedAt = 0;
  }

  fail() {
    this.failures += 1;
    if (this.failures >= this.threshold) this.openedAt = Date.now();
  }

  async run(fn) {
    if (this.open) throw Object.assign(new Error(`[${this.name}] 熔断中，稍后重试`), { retryable: true, circuitOpen: true });
    try {
      const r = await fn();
      this.success();
      return r;
    } catch (e) {
      this.fail();
      throw e;
    }
  }
}

export async function withFallback(targets, fn, { onFallback = null } = {}) {
  const attempts = [];
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    const name = t.name || `第 ${i + 1} 路`;
    try {
      const value = await fn(t.cfg, t);
      return { value, target: t, attempts };
    } catch (e) {
      attempts.push({ target: name, error: e.message || String(e) });
      if (i < targets.length - 1) {
        try { onFallback?.({ from: name, to: targets[i + 1].name || `第 ${i + 2} 路`, error: e }); } catch { /* ignore */ }
      }
    }
  }
  const err = new Error(`全部通道均失败：${attempts.map((a) => `${a.target}（${a.error}）`).join('；')}`);
  err.attempts = attempts;
  throw err;
}

export function appendFailureLog(dir, entry) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `failures-${new Date().toISOString().slice(0, 10)}.jsonl`);
    fs.appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n', 'utf8');
    return file;
  } catch {
    return null;
  }
}
