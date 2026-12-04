/* 为作品集抓取纯净的工作台页面截图（无演示讲解层）
 * 用法：node demo/capture-shots.mjs
 */
import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';

const ROOT = process.cwd();
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9555;
const PROFILE = path.join('F:/商业2.0/ai漫剧全流程', '.screenshots', 'edge-shots');
const OUT = path.join(ROOT, 'docs', 'assets');
const PROJECT_ID = 'p_mx5vvmx9_ibpzig';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SHOTS = [
  { name: 'shot-director.png', page: 'director', prepare: `document.querySelector('.dir-mode-btn[data-mode="hit"]')?.click();` },
  { name: 'shot-script.png',   page: 'script' },
  { name: 'shot-images.png',   page: 'image' },
  { name: 'shot-cost.png',     page: 'apis', prepare: `(() => {
      const el = document.querySelector('#cap-video input[data-field="cost.monthlyBudget"]')
        || document.querySelector('#cap-video input[data-field="cost.pricePerSecond"]');
      if (el) { el.scrollIntoView({ block: 'center', behavior: 'instant' }); return 'cost-field'; }
      const l = [...document.querySelectorAll('#page-apis label')].find(x => x.textContent.includes('单价'));
      if (l) { l.scrollIntoView({ block: 'center', behavior: 'instant' }); return 'label'; }
      return 'not-found';
    })()` },
];

async function waitCdp() {
  for (let i = 0; i < 80; i++) {
    try {
      const v = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (v.ok) {
        const tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
        if (tabs.some((t) => t.type === 'page' && t.url.includes('127.0.0.1:8848'))) return;
      }
    } catch { /* 尚未就绪 */ }
    await sleep(300);
  }
  throw new Error('Edge CDP 启动超时');
}

async function main() {
  await fsp.mkdir(OUT, { recursive: true });
  const edge = spawn(EDGE, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars',
    `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*',
    `--user-data-dir=${PROFILE}`, '--window-size=1920,1080',
    '--force-device-scale-factor=1', '--no-first-run', '--no-default-browser-check',
    'http://127.0.0.1:8848',
  ], { stdio: 'ignore' });
  try {
    await waitCdp();
    process.env.CDP_PORT = String(PORT);
    const { connect } = await import('./cdp.mjs');
    const c = await connect();
    for (let i = 0; i < 50; i++) {
      const ready = await c.evaluate(`(() => { try { return typeof window.selectProject === 'function' && !!window.state; } catch { return false; } })()`).catch(() => false);
      if (ready) break;
      await sleep(300);
    }
    await c.evaluate(`selectProject('${PROJECT_ID}')`).catch(() => {});
    await sleep(1500);

    for (const s of SHOTS) {
      await c.evaluate(`(() => { if (typeof window.goPage === 'function') window.goPage('${s.page}'); })()`);
      await sleep(1600);
      if (s.prepare) {
        const hint = await c.evaluate(s.prepare).catch((e) => 'ERR:' + e.message);
        if (s.name === 'shot-cost.png') console.log('  成本字段定位：', hint);
      }
      await sleep(900);
      const shot = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      await fsp.writeFile(path.join(OUT, s.name), Buffer.from(shot.data, 'base64'));
      console.log('✓', s.name);
    }
    c.ws.close();
  } finally {
    try { edge.kill(); } catch { /* ignore */ }
  }
}

main().catch((e) => { console.error('截图失败：', e.message); process.exit(1); });
