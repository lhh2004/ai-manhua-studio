import fs from 'node:fs';
import path from 'node:path';

const AUDIO_EXT = new Set(['.mp3', '.wav', '.flac', '.m4a', '.aac', '.ogg', '.wma']);
const VIDEO_EXT = new Set(['.mp4', '.mov', '.mkv', '.avi', '.flv', '.webm', '.ts']);
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif']);

export function isMediaFile(name, kind = 'audio') {
  const ext = path.extname(name).toLowerCase();
  if (kind === 'audio') return AUDIO_EXT.has(ext);
  if (kind === 'video') return VIDEO_EXT.has(ext);
  if (kind === 'image') return IMAGE_EXT.has(ext);
  return false;
}

function scanDir(dir, filter, depth = 1) {
  const out = [];
  if (!dir) return out;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    try {
      if (e.isDirectory()) {
        if (depth > 0) out.push(...scanDir(full, filter, depth - 1));
      } else if (filter(e.name)) {
        const st = fs.statSync(full);
        out.push({ name: e.name, path: full, size: st.size, mtime: st.mtimeMs });
      }
    } catch { /* 单文件异常不影响整体扫描 */ }
  }
  return out;
}

export function scanBgm(dirs, { limit = 400 } = {}) {
  const seen = new Set();
  const groups = [];
  for (const dir of dirs || []) {
    if (!dir || seen.has(dir)) continue;
    seen.add(dir);
    if (!fs.existsSync(dir)) continue;
    let list = scanDir(dir, (n) => isMediaFile(n, 'audio'), 1);
    list = list.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
    groups.push({ dir, label: path.basename(dir) || dir, items: list.slice(0, limit) });
  }
  return groups;
}

export function scanFootage(dirs, { limit = 400 } = {}) {
  const groups = [];
  for (const dir of dirs || []) {
    if (!dir || !fs.existsSync(dir)) continue;
    const list = scanDir(dir, (n) => isMediaFile(n, 'video'), 1)
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
    groups.push({ dir, label: path.basename(dir) || dir, items: list.slice(0, limit) });
  }
  return groups;
}

export function scanImages(dir, { limit = 600 } = {}) {
  if (!dir || !fs.existsSync(dir)) return [];
  return scanDir(dir, (n) => isMediaFile(n, 'image'), 0)
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true }))
    .slice(0, limit);
}

export function browse(dir) {
  if (!dir || typeof dir !== 'string') {
    try {
      const drives = fs.existsSync('C:\\') ? ['C:\\'] : [];
      for (const d of 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('')) {
        try { if (fs.existsSync(`${d}:\\`)) drives.push(`${d}:\\`); } catch { /* ignore */ }
      }
      return { path: '', type: 'drives', entries: drives.map((p) => ({ name: p, path: p, dir: true })) };
    } catch { return { path: '', type: 'drives', entries: [] }; }
  }
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch {
    return { path: dir, type: 'error', entries: [] };
  }
  const list = [];
  for (const e of entries) {
    if (e.name.startsWith('$')) continue;
    try {
      const full = path.join(dir, e.name);
      const isDir = e.isDirectory();
      list.push({ name: e.name, path: full, dir: isDir });
    } catch { /* ignore */ }
  }
  list.sort((a, b) => (b.dir ? 1 : 0) - (a.dir ? 1 : 0) || a.name.localeCompare(b.name, 'zh-Hans-CN'));
  const parent = path.dirname(dir);
  return {
    path: dir,
    parent: parent && parent !== dir ? parent : '',
    type: 'dir',
    entries: list.slice(0, 500),
  };
}
