/* CDP 小工具：连接已启动的有头 Edge（--remote-debugging-port=9222） */
const PORT = Number(process.env.CDP_PORT || 9222);

export async function connect() {
  const tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  const tab = tabs.find((t) => t.type === 'page' && t.url.includes('127.0.0.1:8848'))
    || tabs.find((t) => t.type === 'page');
  if (!tab) throw new Error('没有找到工作台标签页');
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = (e) => reject(new Error('WebSocket 连接失败'));
  });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => {
      if (pending.has(id)) { pending.delete(id); reject(new Error('CDP 超时: ' + method)); }
    }, 15000);
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      const ex = r.exceptionDetails;
      throw new Error(ex.exception?.description || ex.text || '页面脚本异常');
    }
    return r.result?.value;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  return { ws, tab, send, evaluate, sleep };
}

export async function front(c) {
  try {
    const { windowId } = await c.send('Browser.getWindowForTarget');
    await c.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'maximized' } });
  } catch { /* 忽略 */ }
  await c.send('Page.bringToFront').catch(() => {});
}
