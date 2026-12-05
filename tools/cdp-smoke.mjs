// 通过 CDP 驱动无头 Chrome 跑 smoke-test.html，采集 console 与页面标题判定结果
// 零依赖：用 Node 22 内置 WebSocket
const base = 'http://127.0.0.1:9333';

async function main() {
  // 新建标签页
  const target = await (await fetch(`${base}/json/new?${encodeURIComponent('http://127.0.0.1:5173/smoke-test.html')}`, {
    method: 'PUT',
  })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const logs = [];

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
      return;
    }
    if (msg.method === 'Runtime.consoleAPICalled' || msg.method === 'Log.entryAdded') {
      const text = msg.params?.entry?.text || msg.params?.args?.map((a) => a.value ?? a.description ?? '').join(' ');
      if (text) logs.push(text);
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      logs.push('EXCEPTION: ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
    }
  });

  await new Promise((res) => (ws.onopen = res));
  function send(method, params = {}) {
    const mid = ++id;
    ws.send(JSON.stringify({ id: mid, method, params }));
    return new Promise((res) => pending.set(mid, res));
  }
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');

  // 轮询页面标题，最多 30 秒
  const deadline = Date.now() + 30000;
  let result = 'TIMEOUT';
  while (Date.now() < deadline) {
    const r = await send('Runtime.evaluate', { expression: 'document.title + "||" + document.getElementById("log").textContent' });
    const val = r.result?.result?.value ?? '';
    const [title, body] = val.split('||');
    if (title === 'SMOKE_TEST_PASS' || title === 'SMOKE_TEST_FAIL') {
      result = title;
      console.log(body);
      break;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.log('\n--- 浏览器 console 日志 ---');
  console.log(logs.join('\n') || '(无)');
  console.log('\nRESULT=' + result);
  process.exit(result === 'SMOKE_TEST_PASS' ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(2); });
