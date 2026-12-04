/* 录制「AI 漫剧全流程」工作台使用演示
 * 自启动无头 Edge → CDP 注入讲解层 → 按步骤切换页面 → 逐帧截图 → 交给 ffmpeg 合成
 * 用法：node demo/record.mjs
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(process.cwd());
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9444;
const STAMP = Date.now().toString(36);
const PROFILE = path.join(ROOT, '.screenshots', 'edge-rec-' + STAMP);
const FRAMES = path.join(ROOT, 'demo', 'frames-' + STAMP);
const PROJECT_ID = 'p_mx5vvmx9_ibpzig';
const FPS = 10;
const TICK = 1000 / FPS;

const STEPS = [
  { dur: 4, page: 'wb',       num: '01', title: '打开工作台', note: '一键成片 · 项目面板', x: 0.62, y: 0.45, scroll: 0 },
  { dur: 6, page: 'director', num: '02', title: 'AI 导演分镜', note: '爆款总导演 · 前 3 秒奇观 / 15 秒爆点', x: 0.60, y: 0.42, scroll: 320 },
  { dur: 5, page: 'script',   num: '03', title: '剧本分镜', note: '21 镜 / 84 秒，逐镜可编辑', x: 0.58, y: 0.50, scroll: 480 },
  { dur: 4, page: 'cast',     num: '04', title: '角色与场景', note: '人物一致性锚定 · 四视图设定', x: 0.62, y: 0.45, scroll: 360 },
  { dur: 4, page: 'prompt',   num: '05', title: '画面提示词', note: '电影感 7 段式 + 生理微表情词库', x: 0.58, y: 0.48, scroll: 420 },
  { dur: 6, page: 'image',    num: '06', title: '分镜配图', note: '一镜 4 机位，多角度出图', x: 0.58, y: 0.46, scroll: 900 },
  { dur: 4, page: 'audio',    num: '07', title: '配音与音效', note: 'Edge 免费朗读 21 / 21', x: 0.60, y: 0.46, scroll: 420 },
  { dur: 6, page: 'publish',  num: '08', title: '发布导出', note: '投放前质检评分 + 成片预览', x: 0.58, y: 0.46, scroll: 760 },
  { dur: 5, page: 'apis',     num: '09', title: '能力接入', note: '成本闸门：先报价 · 200 元/月封顶', x: 0.60, y: 0.44, scroll: 1500 },
  { dur: 3, page: 'wb',       num: '10', title: '一次点击，出片', note: '零第三方依赖 · 全程本地运行', x: 0.62, y: 0.45, scroll: 0 },
];
const TOTAL = STEPS.reduce((n, s) => n + s.dur, 0);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitCdp() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (r.ok) {
        const tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
        if (tabs.some((t) => t.type === 'page' && t.url.includes('127.0.0.1:8848'))) return;
      }
    } catch { /* 还没起来 */ }
    await sleep(300);
  }
  throw new Error('Edge CDP 或工作台页面启动超时');
}

async function main() {
  // 只新建唯一目录，不清理任何旧文件
  await fsp.mkdir(FRAMES, { recursive: true });
  await fsp.writeFile(path.join(ROOT, 'demo', 'last-recording.json'), JSON.stringify({ stamp: STAMP, framesDir: FRAMES, listFile: path.join(ROOT, 'demo', `frames-${STAMP}.txt`), fps: FPS, total: TOTAL }, null, 2));
  const LIST_FILE = path.join(ROOT, 'demo', `frames-${STAMP}.txt`);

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

    // 等前端 init 跑完，再用页面自带的 selectProject 选中演示项目（不碰 localStorage）
    for (let i = 0; i < 50; i++) {
      const ready = await c.evaluate(`(() => { try { return typeof window.selectProject === 'function' && !!window.state; } catch { return false; } })()`).catch(() => false);
      if (ready) break;
      await sleep(300);
    }
    await c.evaluate(`selectProject('${PROJECT_ID}')`).catch((e) => console.log('选项目提示：', e.message));
    await sleep(1500);
    console.log('项目：', await c.evaluate(`(() => { try { return state.current?.name || '未选中'; } catch (e) { return 'ERR:' + e.message; } })()`));
    console.log('镜数：', await c.evaluate(`(() => { try { return state.current?.shots?.length || 0; } catch { return 0; } })()`));
    console.log('goPage：', await c.evaluate('typeof window.goPage'));

    // 注入演示层：顶部讲解条 + 黄色演示光标
    await c.evaluate(`(() => {
      const st = document.createElement('style'); st.id = 'demoStyle';
      st.textContent = \`
        #demoBar { position:fixed; top:0; left:0; right:0; height:64px; z-index:2147483000;
          background:linear-gradient(90deg, rgba(10,14,32,.95), rgba(22,29,60,.90));
          border-bottom:2px solid rgba(130,160,255,.5); box-shadow:0 6px 26px rgba(0,0,0,.4);
          display:flex; align-items:center; padding:0 30px; color:#fff;
          font-family:"Microsoft YaHei",sans-serif; }
        #demoBar .num { font-size:15px; color:#ffd166; font-weight:700; letter-spacing:2px;
          border:1px solid rgba(255,209,102,.55); border-radius:6px; padding:5px 11px; margin-right:20px; }
        #demoBar .t { font-size:22px; font-weight:700; letter-spacing:1px; }
        #demoBar .note { font-size:13px; color:#adb9e0; margin-left:20px; letter-spacing:.5px; }
        #demoBar .brand { margin-left:auto; font-size:13px; color:#8e9ac8; letter-spacing:2px; }
        #demoCursor { position:fixed; left:50%; top:50%; width:26px; height:26px; z-index:2147483001;
          border:3px solid #ffd166; border-radius:50%; transform:translate(-50%,-50%);
          pointer-events:none; box-shadow:0 0 0 7px rgba(255,209,102,.16), 0 0 22px rgba(255,209,102,.75);
          transition:left .42s cubic-bezier(.2,.8,.3,1), top .42s cubic-bezier(.2,.8,.3,1); }
        #demoCursor::after { content:''; position:absolute; left:7px; top:7px; width:6px; height:6px;
          background:#ffd166; border-radius:50%; }
        .nav-item.demo-active { outline:2px solid rgba(255,209,102,.9); outline-offset:-2px;
          background:rgba(255,209,102,.13) !important; }
      \`;
      document.head.appendChild(st);
      const bar = document.createElement('div'); bar.id = 'demoBar';
      bar.innerHTML = '<span class="num">00</span><span class="t"></span><span class="note"></span><span class="brand">AI 漫剧全流程 · 使用演示</span>';
      document.body.appendChild(bar);
      const cur = document.createElement('div'); cur.id = 'demoCursor';
      document.body.appendChild(cur);
    })()`);

    const setStep = async (s) => {
      await c.evaluate(`(() => {
        const b = document.getElementById('demoBar');
        b.querySelector('.num').textContent = '${s.num}';
        b.querySelector('.t').textContent = ${JSON.stringify(s.title)};
        b.querySelector('.note').textContent = ${JSON.stringify(s.note)};
        document.querySelectorAll('.nav-item.demo-active').forEach(x => x.classList.remove('demo-active'));
        const nav = document.querySelector('.nav-item[data-page="${s.page}"]');
        if (nav) {
          nav.classList.add('demo-active');
          const r = nav.getBoundingClientRect();
          const cur = document.getElementById('demoCursor');
          cur.style.left = (r.left + r.width / 2) + 'px';
          cur.style.top = (r.top + r.height / 2) + 'px';
        }
        if (typeof window.goPage === 'function') window.goPage('${s.page}');
        else { const el = document.getElementById('page-${s.page}'); if (el) el.scrollIntoView({ behavior:'smooth', block:'start' }); }
      })()`);
    };
    const moveCursorTo = async (xr, yr) => {
      await c.evaluate(`(() => {
        const cur = document.getElementById('demoCursor');
        cur.style.left = (innerWidth * ${xr}) + 'px';
        cur.style.top = (innerHeight * ${yr}) + 'px';
      })()`);
    };

    console.log(`开始录制：${TOTAL} 秒 / ${FPS} fps`);
    const t0 = Date.now();
    let frameNo = 0, stepIdx = -1, stepBase = 0, cursorMoved = false;
    const durations = [];
    let prevT = 0;

    while (true) {
      const elapsed = (Date.now() - t0) / 1000;
      if (elapsed >= TOTAL) break;

      // 按累计时间推进步骤
      let acc = 0, idx = 0;
      for (let i = 0; i < STEPS.length; i++) { if (elapsed < acc + STEPS[i].dur) { idx = i; break; } acc += STEPS[i].dur; }
      if (idx !== stepIdx) {
        stepIdx = idx; stepBase = acc; cursorMoved = false;
        await setStep(STEPS[idx]);
        console.log(`  ${STEPS[idx].num} ${STEPS[idx].title}`);
      } else if (!cursorMoved && elapsed - stepBase > 1.6) {
        cursorMoved = true;
        await moveCursorTo(STEPS[idx].x, STEPS[idx].y);
        if (STEPS[idx].scroll) {
          await c.evaluate(`window.scrollBy({ top: ${STEPS[idx].scroll}, behavior: 'smooth' })`);
        }
      }

      // 抓帧
      const shot = await c.send('Page.captureScreenshot', {
        format: 'jpeg', quality: 74, captureBeyondViewport: false,
      });
      const name = `f_${String(++frameNo).padStart(5, '0')}.jpg`;
      await fsp.writeFile(path.join(FRAMES, name), Buffer.from(shot.data, 'base64'));
      durations.push({ name, t: elapsed, prevT });
      prevT = elapsed;

      const next = t0 + frameNo * TICK;
      const wait = next - Date.now();
      if (wait > 0) await sleep(wait);
    }

    // concat 列表：用真实时间差保证节奏
    let list = '';
    durations.forEach((d, i) => {
      const next = durations[i + 1]?.t ?? TOTAL;
      list += `file '${path.join(FRAMES, d.name).replace(/\\/g, '/')}'\nduration ${Math.max(0.04, next - d.t).toFixed(3)}\n`;
    });
    list += `file '${path.join(FRAMES, durations.at(-1).name).replace(/\\/g, '/')}'\n`;
    await fsp.writeFile(LIST_FILE, list);

    // 移除演示层，恢复页面
    await c.evaluate(`(() => { document.getElementById('demoBar')?.remove(); document.getElementById('demoCursor')?.remove(); document.getElementById('demoStyle')?.remove(); document.querySelectorAll('.nav-item.demo-active').forEach(x=>x.classList.remove('demo-active')); })()`);
    c.ws.close();
    console.log(`录制完成：${frameNo} 帧，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  } finally {
    try { edge.kill(); } catch { /* ignore */ }
  }
}

main().catch((e) => { console.error('录制失败：', e.message); process.exit(1); });
