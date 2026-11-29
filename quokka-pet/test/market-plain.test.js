// 桌面氣泡用的白話版（plain）：不講術語；面板卡片用的完整版不受影響
const { test } = require('node:test');
const assert = require('node:assert/strict');
const I = require('../lib/indicators');
const { describe, marketPlain, SIG, PLAIN } = require('../lib/market-talk');

function series(changes, start = 100, vol = 1000) {
  let c = start; const bars = [];
  changes.forEach((d, i) => { const o = c; c = +(c * (1 + d / 100)).toFixed(4); bars.push({ t: `2026-01-${String(i + 1).padStart(2, '0')}`, o, h: Math.max(o, c) * 1.002, l: Math.min(o, c) * 0.998, c, v: Array.isArray(vol) ? vol[i] : vol }); });
  return bars;
}
const JARGON = /均線|RSI|MACD|KD|DIF|排列|月線|布林|通道|交叉|影線|跳空|訊號線|日線/;
const ARCH = ['athlete', 'clingy', 'shy', 'explorer', 'sleepy', 'cool', 'easy'];

test('白話版：每一種訊號、每一種個性講出來的話都沒有術語', () => {
  const v = { pct: 1.2, close: 100, ma20: 98, date: '2026-01-05' };
  for (const id of Object.keys(SIG)) {
    for (const archetype of ARCH) {
      const sig = { id, dir: 1, score: 5, pct: 5, days: 60, gap: 2.5, n: 4, rsi: 75, k: 30, ratio: 2.5 };
      const r = describe({ ok: true, v, signals: [sig], mood: 'bull', dayDir: 1 }, { name: '台積電', symbol: '2330', archetype, plain: true });
      for (const t of [r.headline, ...r.lines, ...r.tags]) assert.doesNotMatch(t, JARGON, `${id}/${archetype}: ${t}`);
      assert.ok(r.lines.length >= 1 && r.lines.every((l) => l.length > 1));
    }
  }
  assert.ok(Object.keys(PLAIN).every((id) => SIG[id]));
});
test('白話版：當天方向和走勢相反時的開場也不講均線', () => {
  const a = { ok: true, v: { pct: 0.5, date: '2026-01-05' }, signals: [{ id: 'bearAlign', dir: -1 }], mood: 'flat', dayDir: 1, mixed: true, lean: -1 };
  const r = describe(a, { name: 'x', symbol: 'x', plain: true });
  assert.doesNotMatch(r.headline, JARGON);
  assert.match(r.headline, /今天小漲，但這一段整體還是下坡/);
  assert.match(describe(a, { name: 'x', symbol: 'x' }).headline, /均線仍是空頭排列/);        // 完整版照舊
});
test('白話版：真的算出來的連跌走勢——完整版有術語、白話版沒有；大漲這種本來就白話的照舊', () => {
  const a = I.analyze(series(Array(80).fill(-0.8)));
  const full = describe(a, { name: '台積電', symbol: '2330' }), easy = describe(a, { name: '台積電', symbol: '2330', plain: true });
  assert.match([full.headline, ...full.lines].join(''), JARGON);
  assert.doesNotMatch([easy.headline, ...easy.lines].join(''), JARGON);
  assert.equal(easy.disclaimer, full.disclaimer);
  const up = describe({ ok: true, v: { pct: 6, date: 'd' }, signals: [{ id: 'bigUp', dir: 1, pct: 6 }], mood: 'bull', dayDir: 1 }, { name: 'x', symbol: 'x', plain: true });
  assert.match(up.lines[0], /^今天大漲 6\.0%/);
});
test('大盤一句白話：漲、跌、平盤；資料不夠回空字串', () => {
  assert.equal(marketPlain({ ok: true, v: { pct: 1.23 } }, { indexName: '加權指數' }), '加權指數今天漲 1.2%。');
  assert.equal(marketPlain({ ok: true, v: { pct: -0.8 } }, { indexName: '加權指數' }), '加權指數今天跌 0.8%。');
  assert.equal(marketPlain({ ok: true, v: { pct: 0.02 } }, { indexName: '加權指數' }), '加權指數今天平盤，沒什麼動。');
  assert.equal(marketPlain({ ok: false }), '');
  assert.equal(marketPlain(null), '');
  assert.doesNotMatch(marketPlain(I.analyze(series(Array(80).fill(0.8)), { market: 'index' }), { indexName: '加權指數' }), JARGON);
});
