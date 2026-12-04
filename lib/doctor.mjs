/**
 * 环境自检（体检医生）：不启动服务，只诊断"为什么打不开"
 * 用法：node lib/doctor.mjs   或双击 检查环境.bat
 * 退出码：0 = 全部正常；1 = 有阻断项（无法启动）
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const issues = [];
const warns = [];
const oks = [];

function ok(msg) { oks.push(msg); console.log('  [正常] ' + msg); }
function warn(msg) { warns.push(msg); console.log('  [注意] ' + msg); }
function bad(msg) { issues.push(msg); console.log('  [阻断] ' + msg); }

function section(title) {
  console.log('\n' + title);
  console.log('-'.repeat(Math.min(58, title.length + 8)));
}

console.log('AI 漫剧全流程 · 环境自检');
console.log('检查目录：' + ROOT);

/* 1. 运行时 */
section('1 / 5  Node 运行时');
console.log('  当前 Node 版本：' + process.version);
if (fs.existsSync(path.join(ROOT, 'node.exe'))) {
  ok('本目录自带 node.exe（不依赖系统安装的 Node）');
} else {
  warn('本目录没有 node.exe，将依赖系统 PATH 中的 Node（需 >= 18）');
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 18) bad(`系统 Node 版本过低（${process.versions.node}），需要 18 以上`);
}

/* 2. 端口 */
section('2 / 5  端口可用性');
const preferred = Number(process.env.PORT) || 8848;
await new Promise((resolve) => {
  const srv = net.createServer();
  srv.once('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      // 端口被占不一定是坏事：可能本应用已经在跑
      warn(`端口 ${preferred} 已被占用（若浏览器已能打开本应用，说明服务正在运行，无需处理）`);
      warn('服务启动时会自动顺延到下一个可用端口，不会因此失败');
    } else {
      bad('端口检测异常：' + e.message);
    }
    srv.close(() => resolve());
  });
  srv.listen(preferred, '127.0.0.1', () => {
    ok(`端口 ${preferred} 可用`);
    srv.close(() => resolve());
  });
});

/* 3. 数据目录可写性 */
section('3 / 5  数据目录可写性');
try {
  const probe = path.join(ROOT, 'data', '.write_test');
  fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
  fs.writeFileSync(probe, '1');
  fs.unlinkSync(probe);
  ok('data 目录可读写（项目数据将保存在这里）');
} catch (e) {
  bad('data 目录不可写：' + e.message + '（请检查文件夹是否被只读/被其他程序占用，或用管理员身份运行）');
}
try {
  const probe = path.join(ROOT, 'workspace', '.write_test');
  fs.mkdirSync(path.join(ROOT, 'workspace'), { recursive: true });
  fs.writeFileSync(probe, '1');
  fs.unlinkSync(probe);
  ok('workspace 目录可读写（成片将输出到这里）');
} catch (e) {
  bad('workspace 目录不可写：' + e.message);
}

/* 4. ffmpeg / ffprobe / 字体 */
section('4 / 5  渲染依赖（ffmpeg / 字体）');
const candidates = [
  path.join(ROOT, 'bin', 'ffmpeg.exe'),
  path.join(ROOT, 'bin', 'ffprobe.exe'),
  'F:\\商业2.0\\视频剪辑工具\\resources\\ffmpeg\\ffmpeg.exe',
  'F:\\商业2.0\\视频剪辑工具\\resources\\ffmpeg\\ffprobe.exe',
  'F:\\商业2.0\\视频剪辑工具\\node_modules\\ffmpeg-static\\ffmpeg.exe',
  'C:\\ffmpeg\\bin\\ffmpeg.exe',
  'C:\\ffmpeg\\bin\\ffprobe.exe',
];
const foundFfmpeg = candidates.find((p) => p.endsWith('ffmpeg.exe') && fs.existsSync(p));
const foundFfprobe = candidates.find((p) => p.endsWith('ffprobe.exe') && fs.existsSync(p));
const inPath = (process.env.PATH || '').split(path.delimiter)
  .flatMap((d) => ['ffmpeg.exe', 'ffprobe.exe'].map((n) => path.join(d, n)));
const pathFfmpeg = inPath.find((p) => { try { return fs.existsSync(p); } catch { return false; } });

if (foundFfmpeg || pathFfmpeg) ok('已找到 ffmpeg：' + (foundFfmpeg || pathFfmpeg));
else warn('未找到 ffmpeg：应用能启动，也能做剧本/提示词/字幕，但无法渲染成片。可在界面「设置与体检」中指定路径');
if (foundFfprobe || inPath.some((p) => p.endsWith('ffprobe.exe') && fs.existsSync(p))) {
  ok('已找到 ffprobe（用于读取音频时长）');
} else {
  warn('未找到 ffprobe：配音时长将按字数估算，不影响成片');
}

const windir = process.env.WINDIR || 'C:\\Windows';
const font = ['msyh.ttc', 'simhei.ttf', 'NotoSansSC-VF.ttf']
  .map((f) => path.join(windir, 'Fonts', f))
  .find((p) => fs.existsSync(p));
if (font) ok('已找到中文字体：' + font);
else warn('未找到常用中文字体，字幕可能显示为方框，可在「设置与体检」中指定字体文件');

/* 5. 素材库 */
section('5 / 5  本机素材资源');
for (const dir of ['F:\\商业2.0\\新建文件夹\\audio', 'F:\\商业2.0\\背景音乐', 'F:\\商业2.0\\解压视频']) {
  if (fs.existsSync(dir)) ok('素材目录存在：' + dir);
  else warn('素材目录不存在：' + dir + '（可到「设置与体检」添加其他目录）');
}

/* 汇总 */
console.log('\n' + '='.repeat(56));
if (!issues.length) {
  console.log('结论：环境正常，可以直接双击「启动漫剧工具.bat」启动应用。');
  if (warns.length) console.log(`有 ${warns.length} 条注意事项，均不会阻止启动。`);
  process.exit(0);
} else {
  console.log(`结论：发现 ${issues.length} 个阻断问题，按上面提示处理后即可启动。`);
  issues.forEach((m, i) => console.log(`  ${i + 1}. ${m}`));
  console.log('处理完成后重新运行本程序复查。');
  process.exit(1);
}
