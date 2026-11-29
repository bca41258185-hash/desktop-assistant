const { test } = require('node:test');
const assert = require('node:assert/strict');
const { panelBounds } = require('../lib/panel-place');

const inside = (b, wa) => b.x >= wa.x && b.y >= wa.y && b.x + b.width <= wa.x + wa.width && b.y + b.height <= wa.y + wa.height;
const FHD = { x: 0, y: 0, width: 1920, height: 1040 }, HD = { x: 0, y: 0, width: 1366, height: 728 };

test('面板位置：庫卡在右半 → 開在牠左邊；在左半 → 開在牠右邊；都在工作區內、底下留 220', () => {
  for (const wa of [FHD, HD]) {
    for (const qx of [80, 200, wa.width / 2 - 1, wa.width / 2, wa.width - 200, wa.width - 60]) {
      const b = panelBounds({ wa, qx });
      assert.ok(inside(b, wa), JSON.stringify({ wa, qx, b }));
      // 那一側放得下整個面板時一定不蓋到牠；螢幕窄、牠又站在中間時兩邊都放不下，只能靠底下留的 220
      const room = qx >= wa.width / 2 ? qx - wa.x : wa.x + wa.width - qx;
      if (room >= 720 + 110) { if (qx >= wa.width / 2) assert.ok(b.x + b.width <= qx, '在牠左邊'); else assert.ok(b.x >= qx, '在牠右邊'); }
      assert.ok(b.y + b.height <= wa.y + wa.height - 220, '底下留 220');
      assert.equal(b.width, 720);
    }
  }
});
test('面板大小：預設高 640；螢幕矮（1366×768）就縮到放得下，最矮 480', () => {
  assert.equal(panelBounds({ wa: FHD, qx: 300 }).height, 640);
  assert.equal(panelBounds({ wa: HD, qx: 300 }).height, 508);
  const tiny = { x: 0, y: 0, width: 1024, height: 600 };
  const b = panelBounds({ wa: tiny, qx: 900 });
  assert.equal(b.height, 480);                                   // 留不出 220 時至少保住最小高度
  assert.ok(inside(b, tiny));
});
test('面板大小：使用者調過就照他的，但不超出工作區', () => {
  const b = panelBounds({ wa: FHD, qx: 1700, size: { w: 500, h: 900 } });
  assert.deepEqual([b.width, b.height], [500, 900]);
  assert.ok(inside(b, FHD));
  const big = panelBounds({ wa: HD, qx: 1200, size: { w: 3000, h: 3000 } });
  assert.deepEqual([big.width, big.height], [HD.width, HD.height]);
  assert.ok(inside(big, HD));
  const bad = panelBounds({ wa: FHD, qx: 300, size: { w: 'x', h: null } });   // 存壞了：用預設
  assert.deepEqual([bad.width, bad.height], [720, 640]);
});
test('面板位置：不知道是哪隻（從系統匣開）→ 靠左；工作區不在原點（工作列在左邊或上面）也在裡面', () => {
  const b = panelBounds({ wa: FHD });
  assert.equal(b.x, 40);
  const wa = { x: 60, y: 30, width: 1860, height: 1010 };
  for (const qx of [60 + 100, 60 + 1700]) assert.ok(inside(panelBounds({ wa, qx }), wa));
});
