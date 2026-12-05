// CDP 驱动 e2e-test.html，采集 window.__e2e 结果
const base = 'http://127.0.0.1:9333';

const target = await (await fetch(`${base}/json/new?${encodeURIComponent('http://127.0.0.1:5173/e2e-test.html')}`, {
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
  if (msg.method === 'Runtime.consoleAPICalled') {
    const text = msg.params?.args?.map((a) => a.value ?? a.description ?? '').join(' ');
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
await send('Page.enable');

const deadline = Date.now() + 40000;
let outcome = null;
while (Date.now() < deadline) {
  const r = await send('Runtime.evaluate', { expression: 'JSON.stringify({e2e: window.__e2e || null, stage: window.__stage})', returnByValue: true });
  const raw = r.result?.result?.value;
  if (raw) {
    const parsed = JSON.parse(raw);
    if (parsed.e2e) { outcome = parsed.e2e; break; }
    if (Date.now() % 3000 < 1100) console.log('[stage] ' + parsed.stage);
  }
  await new Promise((r) => setTimeout(r, 1000));
}

console.log(logs.join('\n'));
if (!outcome) {
  console.log('\nRESULT=TIMEOUT');
  process.exit(2);
}
if (outcome.error) {
  console.log('\nERROR: ' + outcome.error);
  process.exit(1);
}
console.log(`\n通过 ${outcome.results.filter((r) => r.ok).length}/${outcome.results.length}，失败 ${outcome.failed}`);
console.log('RESULT=' + (outcome.failed === 0 ? 'E2E_PASS' : 'E2E_FAIL'));
process.exit(outcome.failed === 0 ? 0 : 1);
