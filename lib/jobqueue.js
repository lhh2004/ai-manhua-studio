import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { EventEmitter } from 'node:events';

const TERMINAL = new Set(['done', 'failed', 'cancelled']);

export class JobQueue extends EventEmitter {
  constructor({ dir, handlers = {}, concurrency = 1, logger = console } = {}) {
    super();
    this.dir = dir;
    this.handlers = handlers;
    this.concurrency = Math.max(1, concurrency);
    this.logger = logger;
    this.running = 0;
    this.pending = [];
    this.cache = new Map();
  }

  fileOf(id) {
    return path.join(this.dir, `${id}.json`);
  }

  async init() {
    await fsp.mkdir(this.dir, { recursive: true });
    const files = (await fsp.readdir(this.dir)).filter((f) => f.endsWith('.json'));
    const recovered = [];
    for (const f of files) {
      try {
        const job = JSON.parse(await fsp.readFile(path.join(this.dir, f), 'utf8'));
        if (!job || !job.id) continue;
        if (job.status === 'running') {
          job.status = 'pending';
          job.resumeCount = (job.resumeCount || 0) + 1;
          job.message = '进程重启，自动恢复';
          await this._save(job);
        }
        if (job.status === 'pending') {
          job.createdAt = job.createdAt || Date.now();
          recovered.push(job);
        }
        this.cache.set(job.id, job);
      } catch { /* 单个坏文件不影响整体恢复 */ }
    }
    recovered.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    this.pending.push(...recovered);
    if (recovered.length) this.logger.log?.(`  队列恢复：${recovered.length} 个未完成任务继续执行`);
    this._pump();
    return recovered.length;
  }

  add(type, payload = {}, { maxAttempts = 2, title = '' } = {}) {
    const job = {
      id: `j_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      type,
      payload,
      title: title || type,
      status: 'pending',
      progress: 0,
      message: '排队中',
      attempts: 0,
      maxAttempts,
      resumeCount: 0,
      result: null,
      lastError: '',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.cache.set(job.id, job);
    this.pending.push(job);
    this._save(job).catch(() => {});
    this.emit('update', job);
    this._pump();
    return job;
  }

  get(id) {
    return this.cache.get(id) || null;
  }

  list() {
    return [...this.cache.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  cancel(id) {
    const job = this.cache.get(id);
    if (!job || TERMINAL.has(job.status)) return false;
    job.status = 'cancelled';
    job.message = '已取消';
    this.pending = this.pending.filter((j) => j.id !== id);
    this._save(job).catch(() => {});
    this.emit('update', job);
    return true;
  }

  async _save(job) {
    job.updatedAt = Date.now();
    const target = this.fileOf(job.id);
    const tmp = `${target}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(job, null, 2), 'utf8');
    await fsp.rename(tmp, target);
  }

  _pump() {
    while (this.running < this.concurrency && this.pending.length) {
      const job = this.pending.shift();
      this.running += 1;
      this._run(job).finally(() => {
        this.running -= 1;
        this._pump();
      });
    }
  }

  async _run(job) {
    const handler = this.handlers[job.type];
    job.status = 'running';
    job.attempts += 1;
    job.startedAt = job.startedAt || Date.now();
    job.message = job.attempts > 1 ? `第 ${job.attempts} 次尝试` : '执行中';
    await this._save(job).catch(() => {});
    this.emit('update', job);

    const ctx = {
      job,
      progress: async (pct, message) => {
        job.progress = Math.max(0, Math.min(1, Number(pct) || 0));
        if (message) job.message = String(message);
        await this._save(job).catch(() => {});
        this.emit('update', job);
      },
      patch: async (partial) => {
        Object.assign(job, partial);
        await this._save(job).catch(() => {});
        this.emit('update', job);
      },
      isCancelled: () => job.status === 'cancelled',
    };

    if (!handler) {
      job.status = 'failed';
      job.lastError = `没有注册任务类型：${job.type}`;
      await this._save(job).catch(() => {});
      this.emit('update', job);
      return;
    }

    try {
      job.result = await handler(job.payload, ctx);
      if (job.status !== 'cancelled') {
        job.status = 'done';
        job.progress = 1;
        job.message = '完成';
      }
    } catch (e) {
      job.lastError = e?.message || String(e);
      if (job.attempts < job.maxAttempts) {
        job.status = 'pending';
        job.message = `失败，准备重试：${job.lastError}`;
        this.pending.push(job);
      } else {
        job.status = 'failed';
        job.message = '失败';
      }
    } finally {
      await this._save(job).catch(() => {});
      this.emit('update', job);
    }
  }
}
