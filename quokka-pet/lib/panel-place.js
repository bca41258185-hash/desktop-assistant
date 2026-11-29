// 面板要開在哪裡、多大（純計算，方便測試）
//   大小：預設寬 720、高 640；使用者調過（size）就照他的。都不超過工作區。
//   左右：開在被點那隻庫卡的旁邊但不蓋住牠——庫卡在螢幕右半就開在牠左邊，在左半就開在牠右邊；不知道是哪隻就靠左。
//   上下：面板底邊離工作區底至少留 foot（庫卡站的高度），舞台上的庫卡才不會壓在面板內容上；
//         螢幕太矮、留不出來時，預設高度先縮（最矮到 minH），再不夠才讓底邊往下。
(function () {
  const DEF = { w: 720, h: 640, minW: 360, minH: 480, foot: 220, gap: 110, side: 40 };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // wa：工作區 {x, y, width, height}；qx：庫卡腳底中心的螢幕 x 座標（沒有就給 null）；size：使用者調過的 {w, h}
  function panelBounds({ wa, qx = null, size = null, opt = {} }) {
    const o = { ...DEF, ...opt }, ok = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;
    const minW = Math.min(o.minW, wa.width), minH = Math.min(o.minH, wa.height);
    const own = size && ok(size.w) && ok(size.h);
    const width = Math.round(clamp(own ? size.w : Math.min(o.w, wa.width - o.side), minW, wa.width));
    const height = Math.round(clamp(own ? size.h : Math.min(o.h, wa.height - o.foot), minH, wa.height));
    let x = wa.x + o.side;
    if (typeof qx === 'number' && Number.isFinite(qx)) x = qx >= wa.x + wa.width / 2 ? qx - o.gap - width : qx + o.gap;
    x = Math.round(clamp(x, wa.x, wa.x + wa.width - width));
    // 能置中就置中，但底邊不低於「工作區底 − foot」；放不下就貼著工作區上緣
    const y = Math.round(wa.y + Math.max(0, Math.min((wa.height - height) / 2, wa.height - o.foot - height)));
    return { x, y, width, height };
  }
  module.exports = { panelBounds, DEF };
})();
