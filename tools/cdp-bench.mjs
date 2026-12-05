const base = 'http://127.0.0.1:9333';
const target = await (await fetch(`${base}/json/new?${encodeURIComponent('http://127.0.0.1:5173/bench-test.html')}`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
});
await new Promise((r) => (ws.onopen = r));
const send = (method, params = {}) => { const mid = ++id; ws.send(JSON.stringify({ id: mid, method, params })); return new Promise((r) => pending.set(mid, r)); };
await send('Runtime.enable');
const deadline = Date.now() + 40000;
while (Date.now() < deadline) {
  const r = await send('Runtime.evaluate', { expression: 'document.title + "||" + document.getElementById("log").textContent' });
  const val = r.result?.result?.value ?? '';
  const [title, body] = val.split('||');
  if (title === 'BENCH_DONE' || title === 'BENCH_FAIL') { console.log(body); process.exit(title === 'BENCH_DONE' ? 0 : 1); }
  await new Promise((r) => setTimeout(r, 1000));
}
console.log('TIMEOUT'); process.exit(2);
