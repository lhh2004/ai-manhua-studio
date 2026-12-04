import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(HERE, '..', 'data');
const KEY_FILE = path.join(DATA, 'apikeys.json');
const LEDGER_FILE = path.join(DATA, 'usage-ledger.jsonl');
const IDEM_FILE = path.join(DATA, 'idempotency.json');
const IDEM_TTL = 24 * 60 * 60 * 1000;

const nowMonth = () => new Date().toISOString().slice(0, 7);

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; }
}
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

export function load() {
  const d = readJson(KEY_FILE, null);
  if (d && Array.isArray(d.keys)) return { enabled: false, localBypass: true, ...d };
  return { enabled: false, localBypass: true, keys: [] };
}
function save(d) { writeJson(KEY_FILE, d); }

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function unitsFor(skill, billableUnits) {
  return Math.max(1, Number(billableUnits) || 1);
}

export function createKey({ name, limit, plan }) {
  const d = load();
  const raw = 'manju_' + crypto.randomBytes(18).toString('base64url');
  const id = 'key_' + crypto.randomBytes(4).toString('hex');
  const rec = {
    id,
    name: String(name || '未命名').slice(0, 40),
    prefix: raw.slice(0, 14) + '…',
    hash: sha256(raw),
    plan: plan || 'free',
    limit: limit === null || limit === '' ? null : Number(limit) || 0,
    usage: { month: nowMonth(), count: 0 },
    enabled: true,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
  d.keys.push(rec);
  save(d);
  return { ok: true, key: raw, record: publicView(rec) };
}

export function listKeys() {
  const d = load();
  return {
    enabled: !!d.enabled,
    localBypass: d.localBypass !== false,
    keys: d.keys.map(publicView),
  };
}

function publicView(k) {
  const used = k.usage && k.usage.month === nowMonth() ? k.usage.count : 0;
  return {
    id: k.id, name: k.name, prefix: k.prefix, plan: k.plan, enabled: k.enabled,
    limit: k.limit, used, remaining: k.limit === null ? null : Math.max(0, k.limit - used),
    createdAt: k.createdAt, lastUsedAt: k.lastUsedAt,
  };
}

export function revokeKey(id, enabled) {
  const d = load();
  const k = d.keys.find((x) => x.id === id);
  if (!k) return { ok: false, error: 'Key 不存在' };
  k.enabled = enabled === undefined ? false : !!enabled;
  save(d);
  return { ok: true, record: publicView(k) };
}

export function setConfig(patch) {
  const d = load();
  if (patch.enabled !== undefined) d.enabled = !!patch.enabled;
  if (patch.localBypass !== undefined) d.localBypass = !!patch.localBypass;
  save(d);
  return { ok: true, enabled: !!d.enabled, localBypass: d.localBypass !== false };
}

function extractKey(req) {
  const h = req.headers['authorization'] || req.headers['x-api-key'] || '';
  if (h.toLowerCase().startsWith('bearer ')) return h.slice(7).trim();
  return String(h).trim();
}

function isLoopback(req) {
  const ip = (req.socket && req.socket.remoteAddress) || '';
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

export function isLocal(req) { return isLoopback(req); }

export function authorize(req, { units = 1 } = {}) {
  const d = load();
  if (!d.enabled) return { ok: true, mode: 'open', units, keyId: null };
  const raw = extractKey(req);
  if (raw) {
    const h = sha256(raw);
    const k = d.keys.find((x) => x.hash === h);
    if (!k) return { ok: false, status: 401, error: 'API Key 无效' };
    if (!k.enabled) return { ok: false, status: 403, error: 'API Key 已停用' };
    const used = k.usage && k.usage.month === nowMonth() ? k.usage.count : 0;
    const need = unitsFor(null, units);
    if (k.limit !== null && used + need > k.limit) {
      return {
        ok: false, status: 429, keyId: k.id,
        error: `配额不足：本月已用 ${used}/${k.limit}，本次需要 ${need}`,
      };
    }
    return { ok: true, mode: 'key', keyId: k.id, units: need };
  }
  if (d.localBypass !== false && isLoopback(req)) return { ok: true, mode: 'local', units: 0, keyId: null };
  return { ok: false, status: 401, error: '缺少 API Key（Authorization: Bearer <key>）' };
}

export function commit(auth, { skill, projectId, units, idemKey, note }) {
  const d = load();
  const k = auth.keyId ? d.keys.find((x) => x.id === auth.keyId) : null;
  const n = unitsFor(skill, units || auth.units);
  if (k) {
    if (!k.usage || k.usage.month !== nowMonth()) k.usage = { month: nowMonth(), count: 0 };
    k.usage.count += n;
    k.lastUsedAt = new Date().toISOString();
    save(d);
  }
  const row = {
    at: new Date().toISOString(),
    skill, projectId, units: k ? n : 0,
    mode: auth.mode, keyId: auth.keyId || null, idemKey: idemKey || null, note: note || '',
  };
  try {
    fs.mkdirSync(DATA, { recursive: true });
    fs.appendFileSync(LEDGER_FILE, JSON.stringify(row) + '\n');
  } catch (e) { /* 记账失败不影响业务 */ }
  return row;
}

export function usageSummary() {
  const d = load();
  const rows = [];
  try {
    const txt = fs.readFileSync(LEDGER_FILE, 'utf8').trim();
    if (txt) txt.split('\n').forEach((l) => { try { rows.push(JSON.parse(l)); } catch (e) { } });
  } catch (e) { }
  const month = nowMonth();
  const thisMonth = rows.filter((r) => r.at && r.at.slice(0, 7) === month);
  const bySkill = {};
  thisMonth.forEach((r) => { bySkill[r.skill] = (bySkill[r.skill] || 0) + (r.units || 0); });
  return {
    enabled: !!d.enabled,
    month,
    calls: thisMonth.length,
    units: thisMonth.reduce((s, r) => s + (r.units || 0), 0),
    bySkill,
    keys: d.keys.map(publicView),
    recent: rows.slice(-20).reverse(),
  };
}

function readIdem() {
  const d = readJson(IDEM_FILE, {});
  const now = Date.now();
  let dirty = false;
  Object.keys(d).forEach((k) => {
    if (!d[k] || now - (d[k].at || 0) > IDEM_TTL) { delete d[k]; dirty = true; }
  });
  if (dirty) writeJson(IDEM_FILE, d);
  return d;
}

export function idemGet(key) {
  if (!key) return null;
  const d = readIdem();
  return d[key] || null;
}

export function idemSet(key, payload) {
  if (!key) return;
  const d = readIdem();
  d[key] = { at: Date.now(), payload };
  writeJson(IDEM_FILE, d);
}

export function idemKeyOf(req, payload) {
  return String(req.headers['idempotency-key'] || (payload && payload.requestId) || '').trim().slice(0, 120) || null;
}
