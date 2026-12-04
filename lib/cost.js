/* ===== 视频成本核算：按哩布哩布会员基准（200 元/月封顶）控制花费 =====
 * 对标：哩布哩布 AI 会员 200 元/月可生成 100+ 条视频。
 * 本模块提供：单价表、单次预估、月度账本、预算硬闸。
 * 任何视频生成都必须先报价（needConfirm）→ 用户确认 → 扣费生成。
 */
import fs from 'fs';
import path from 'path';

/* 已知模型单价（元 / 秒）。未收录的模型按 0.5 元/秒保守估算。 */
const PRICE_TABLE = {
  'doubao-seedance-2-0-mini-260615': 0.5,
  'doubao-seedance-1-0-lite': 0.35,
  'seedance': 0.5,
  'kling-v1': 0.6,
  'minimax': 0.5,
};

/* 哩布哩布基准折算：200 元/月 ÷ 100+ 条 ÷ 平均 5 秒/条 ≈ 0.4 元/秒
 * 月度预算默认就设 200 元——无论单价多少，一个月最多花 200，与会员价封顶持平。 */
export const BENCHMARK = {
  label: '哩布哩布 AI 会员',
  monthlyFee: 200,
  videosPerMonth: 100,
  avgSecondsPerVideo: 5,
  get perSecond() { return +(this.monthlyFee / (this.videosPerMonth * this.avgSecondsPerVideo)).toFixed(2); },
};

export function unitPriceOf(cfg = {}) {
  const custom = Number(cfg.pricePerSecond);
  if (custom > 0) return +custom.toFixed(3);
  const model = String(cfg.model || '').toLowerCase();
  for (const [key, price] of Object.entries(PRICE_TABLE)) {
    if (model.includes(key)) return price;
  }
  return 0.5;
}

export function costConfigOf(settings = {}) {
  const v = settings.video || {};
  const c = v.cost || {};
  return {
    monthlyBudget: Number(c.monthlyBudget) > 0 ? Number(c.monthlyBudget) : BENCHMARK.monthlyFee,
    currency: c.currency || 'CNY',
  };
}

function monthKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function ledgerPath(dataDir) {
  return path.join(dataDir, 'cost.json');
}

export function loadLedger(dataDir) {
  try {
    const j = JSON.parse(fs.readFileSync(ledgerPath(dataDir), 'utf8'));
    if (j.month !== monthKey()) return { month: monthKey(), spent: 0, entries: [] };
    return { month: j.month, spent: Number(j.spent) || 0, entries: Array.isArray(j.entries) ? j.entries.slice(-200) : [] };
  } catch {
    return { month: monthKey(), spent: 0, entries: [] };
  }
}

export function saveLedger(dataDir, ledger) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(ledgerPath(dataDir), JSON.stringify(ledger, null, 2));
}

export function recordSpend(dataDir, { projectId, projectName, shots, seconds, cost, model }) {
  const ledger = loadLedger(dataDir);
  ledger.spent = +(ledger.spent + cost).toFixed(2);
  ledger.entries.push({ at: new Date().toISOString(), projectId, projectName, shots, seconds, cost: +cost.toFixed(3), model });
  saveLedger(dataDir, ledger);
  return ledger;
}

/* 单次预估：picked 为待生成的镜头对象数组 */
export function estimate(cfg, picked = []) {
  const unitPrice = unitPriceOf(cfg);
  const seconds = picked.reduce((n, s) => n + Math.max(4, Math.min(15, Math.round(Number(s?.duration) || 5))), 0);
  return {
    shots: picked.length,
    seconds,
    unitPrice,
    cost: +(seconds * unitPrice).toFixed(2),
    currency: 'CNY',
  };
}

export function statusOf(cfg, ledger) {
  const budget = costConfigOf(cfg && { video: cfg }).monthlyBudget;
  return {
    month: ledger.month,
    spent: ledger.spent,
    budget,
    remaining: +Math.max(0, budget - ledger.spent).toFixed(2),
    unitPrice: unitPriceOf(cfg),
    benchmark: { label: BENCHMARK.label, monthlyFee: BENCHMARK.monthlyFee, perSecond: BENCHMARK.perSecond },
  };
}
