// 舞台圖層（畫面端）：接上主行程的事件（規格 1.5 節 IPC 合約）
// 核心在 stage-core.js（快取、迴圈、範圍回報），球在 stage-ball.js，氣泡在 stage-bubble.js，
// 每隻的狀態機在 stage-actor.js。這裡只負責：名單增刪改、把事件分給負責的那隻、模式（睡覺／回來／隱藏）。
(function () {
  const S = window.Stage, api = S.api;
  const isId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 80;
  const actorOf = (qid) => (isId(qid) ? S.actors.get(qid) : null);
  let awayNow = false, sleepNow = false, cursorStale = 0;

  // ---- 名單 ----------------------------------------------------------------------
  function placeNew(q, i, n) {
    // 新來的：從右往左排，隻數多時自動縮小間距，保證都在螢幕內
    if (!q.pos || !isFinite(q.pos.x) || q.pos.x < 20 || q.pos.x > innerWidth - 20) {
      const gap = Math.max(36, Math.min(220, (innerWidth - 200) / Math.max(1, n)));
      q.pos = { x: Math.round(Math.max(60, innerWidth - 250 - i * gap)), y: innerHeight - 6 };
    }
  }
  function add(q, i = S.actors.size, n = S.actors.size + 1) {
    if (!q || !isId(q.id) || S.actors.has(q.id)) return;
    placeNew(q, i, n);
    const a = new S.Actor(q);
    S.actors.set(q.id, a);
    if (S.mode !== 'awake') a.setMode(S.mode);
  }
  function remove(qid) {
    const a = actorOf(qid);
    if (!a || a.releasing) return;                    // 放生中：等禿鷹把牠帶出畫面才移除（stage-release.js）
    a.destroy(); S.actors.delete(qid);
    S.reportRects();
  }
  // 育兒袋期的小袋鼠不是獨立的 Actor：畫在媽媽的育兒袋口（S.family.setPouch）
  const isPouch = (q) => q && (q.stage === 'pouch' || (q.traits && q.traits.stage === 'pouch'));
  let pouchList = [];
  const setPouch = (list) => { pouchList = list; S.family.setPouch(list); };
  // 剛出袋（變成跟隨期）的小袋鼠：從媽媽的育兒袋口跳出來、落在媽媽後面（不是直接出現在腳邊）
  function addNear(q) {
    const mom = actorOf(q.mom) || actorOf(q.dad);
    if (mom && (q.stage === 'follow' || !q.pos)) q.pos = { x: Math.round(mom.x + (mom.faceDir > 0 ? -1 : 1) * 16), y: Math.round(mom.y) };
    add(q);
    const a = actorOf(q.id);
    if (!a || !mom || q.stage !== 'follow') return;
    if (mom === actorOf(q.mom) && !mom.inPouch && S.family && S.family.outOfPouch) {
      a.inPouch = true; a.el.style.display = 'none'; a.place();                   // 先當作還在袋裡，再播爬出來（從袋口跳下來）
      S.family.outOfPouch(a, mom);
    } else { const p = a.toStage(80, 60); S.burst(p.x, p.y, 'stars'); }
  }
  function setList(list) {
    if (!Array.isArray(list)) return;
    const seen = new Set();
    setPouch(list.filter(isPouch));
    list = list.filter((q) => !isPouch(q));
    list.slice(0, 500).forEach((q, i) => { try {
      if (!q || !isId(q.id)) return;
      seen.add(q.id);
      if (S.actors.has(q.id)) S.actors.get(q.id).applyData(q);
      else if (q.stage === 'follow' && S.actors.size) addNear(q);
      else add(q, i, list.length);
    } catch (e) { console.error('這隻畫不出來，先跳過：', q && q.id, e && e.message); } });
    for (const id of [...S.actors.keys()]) if (!seen.has(id)) remove(id);
    S.family.setPouch(pouchList);
    S.checkOverlapSoon();
    S.reportRects(); S.kick();
  }
  api.onQuokkas(setList);
  api.onInit((p) => setList(p && p.actors));
  api.onAdd((p) => { const q = p && p.q ? p.q : p; if (!q) return; if (isPouch(q)) setPouch(pouchList.filter((x) => x.id !== q.id).concat([q])); else if (q.stage === 'follow') addNear(q); else add(q); S.reportRects(); S.kick(); });
  api.onUpdate((p) => {
    const q = p && p.q ? p.q : p; if (!q) return;
    const a = actorOf(q.id);
    if (isPouch(q)) { if (a) remove(q.id); setPouch(pouchList.filter((x) => x.id !== q.id).concat([q])); return; }
    if (pouchList.some((x) => x.id === q.id)) setPouch(pouchList.filter((x) => x.id !== q.id));     // 出袋了
    if (!a) { if (q.stage === 'follow') addNear(q); else add(q); S.kick(); return; }
    a.applyData(q);                                                     // 階段變了（跟隨期 → 亞成體）會自己播長大動畫
    S.kick();
  });
  api.onRemove((p) => { const id = p && typeof p === 'object' ? p.qid : p; if (pouchList.some((x) => x.id === id)) setPouch(pouchList.filter((x) => x.id !== id)); remove(id); });
  api.onSettings((p) => {
    if (!p) return;
    if (['carry', 'nudge', 'alternate'].includes(p.fetchReturn)) S.settings.fetchReturn = 'carry';   // 回程一律抱回來（舊設定值都當成 carry）
    if (['home', 'screen', 'off'].includes(p.walk)) S.settings.walk = p.walk;
    if (['system', 'on', 'off'].includes(p.reducedMotion)) S.settings.reducedMotion = p.reducedMotion;
    S.reduceMotion = S.settings.reducedMotion === 'on' ? true : S.settings.reducedMotion === 'off' ? false : S.systemReduce;
    document.body.classList.toggle('reduce', S.reduceMotion);
    // 改成不散步：正在走的原地停下
    if (S.settings.walk === 'off' || S.reduceMotion) for (const a of S.actors.values()) if (a.job && a.job.name === 'walk') { const j = a.job; a.job = null; j.interrupt(); a.th = Math.round(a.th / 15) * 15; a.setLayer(8); a.showRest(); }
  });

  // ---- 社交：兩隻共用一個「雙人動畫」（stage-social.js） -------------------------------
  if (api.onMachine) api.onMachine((p) => { if (p && S.setMachine) S.setMachine(p); });
  if (api.onLoad) api.onLoad((p) => { if (p && S.setLoad) S.setLoad(p.level); });
  if (api.onPerf) api.onPerf((p) => { if (p && (p.fps === 60 || p.fps === 30)) { S.setTargetFps(p.fps); S.kick(); } });
  api.onSocialStart((p) => { if (p && isId(p.pairId)) S.startSocial(p); });
  api.onSocialAbort((p) => { if (!p || !isId(p.pairId)) return; for (const a of [...S.actors.values()]) a.endSocial(p.pairId); });

  // ---- 工作事件 ------------------------------------------------------------------
  const KINDS = new Set(['task-added', 'task-done', 'stock', 'folder', 'missed', 'note', 'birth']);
  api.onEvent((p) => {
    let a = p && actorOf(p.qid);
    if (!a || !KINDS.has(p.kind)) return;
    const pl = p.payload && typeof p.payload === 'object' ? p.payload : {};
    // once：這句只有現在說才有意義（藏起來之前那句）。指定的那隻沒空就換一隻閒著的說
    if (pl.once) {
      const free = (x) => x.mode === 'awake' && !x.job && !x.dragging && !x.inPouch && !x.isFollow && !x.releasing && !(x.alerts && x.alerts.length);
      if (!free(a)) a = [...S.actors.values()].find(free) || a;
    }
    a.event(p.kind, pl, p.prio);
  });
  api.onAlert((p) => { const a = p && actorOf(p.qid); if (a && p.reminderId != null) a.alert(String(p.reminderId), p.text); });
  api.onAlertClear((p) => {
    if (!p) return;
    const id = p.reminderId != null ? String(p.reminderId) : null;
    if (p.qid) { const a = actorOf(p.qid); if (a) a.clearAlert(id); return; }
    for (const a of S.actors.values()) a.clearAlert(id);                // 沒指定哪隻：每隻都找找看
  });
  api.onPlay((p) => { const a = p && actorOf(p.qid); if (a && typeof p.action === 'string') a.play(p.action); });

  // ---- 離開／回來 ----------------------------------------------------------------
  // digest：[{qid, kind?, payload?, text?}] 或 {qid: [文字…]}；有事要報告的（最多 5 隻）錯開 0.8 秒揮手報告
  function digestItems(digest) {
    const out = new Map();
    const push = (qid, it) => { if (!actorOf(qid)) return; if (!out.has(qid)) out.set(qid, []); out.get(qid).push(it); };
    if (Array.isArray(digest)) {
      for (const d of digest.slice(0, 200)) {
        if (!d) continue;
        if (KINDS.has(d.kind)) push(d.qid, { kind: d.kind, list: [d.payload || {}], prio: 2 });
        else if (Array.isArray(d.items)) push(d.qid, { kind: 'missed', list: [{ items: d.items.map((t) => S.str(t)) }], prio: 2 });
        else if (d.text) push(d.qid, { kind: 'note', list: [{ text: S.str(d.text) }], prio: 2 });
      }
    } else if (digest && typeof digest === 'object') {
      for (const [qid, v] of Object.entries(digest)) for (const t of [].concat(v).slice(0, 20)) {
        if (t && typeof t === 'object') { if (KINDS.has(t.kind)) push(qid, { kind: t.kind, list: [t.payload || {}], prio: 2 }); else if (t.text) push(qid, { kind: 'note', list: [{ text: S.str(t.text) }], prio: 2 }); }
        else if (t) push(qid, { kind: 'note', list: [{ text: S.str(t) }], prio: 2 });
      }
    }
    return out;
  }
  // 離開（一段時間沒動電腦）：前 20 分鐘不睡、照常玩（主行程讓互動加倍）；sleep＝離開超過 20 分鐘或鎖定螢幕 → 才睡
  api.onPresence((p) => {
    if (!p) return;
    const away = !!(p.away || p.locked), sleep = !!(p.locked || p.sleep);
    if (away === awayNow && sleep === sleepNow && !p.digest) return;
    const wasAway = awayNow;
    awayNow = away; sleepNow = sleep;
    if (away && !wasAway) for (const a of S.actors.values()) a.cancelDrag && a.cancelDrag();   // 鎖定／離開時還拎著：強制放下（mouseup 可能收不到）
    if (S.mode === 'hidden') {
      // 藏起來的時候回來：報告先記到各隻的佇列，等舞台顯示出來再講（不丟掉）
      if (!away) { const items = digestItems(p.digest); for (const [qid, list] of items) for (const it of list) actorOf(qid).enqueue(it); }
      return;
    }
    if (sleep) { S.mode = 'asleep'; for (const a of S.actors.values()) a.setMode('asleep'); S.reportRects(); return; }
    if (away) {                                                         // 剛離開：醒著玩（從睡著回到醒著也一樣）
      if (S.mode !== 'awake') { S.mode = 'awake'; for (const a of S.actors.values()) a.setMode('awake'); }
      S.reportRects(); S.kick(); return;
    }
    S.mode = 'awake';
    const items = digestItems(p.digest);
    for (const [qid, list] of items) for (const it of list) actorOf(qid).enqueue(it);
    for (const a of S.actors.values()) a.setMode('awake');
    // 有事要報告的：最多 5 隻，錯開 0.8 秒；其他隻只醒過來
    const reporters = [...S.actors.values()].filter((a) => a.queue.length).slice(0, 5);
    reporters.forEach((a, i) => a.wakeAndReport(300 + i * 800));
    for (const a of S.actors.values()) if (a.queue.length && !reporters.includes(a)) a.scheduleDrain(300 + 5 * 800 + 4000);
    S.kick();
  });

  // ---- 游標、暫停、隱藏 ----------------------------------------------------------------
  api.onCursor((c) => {
    if (!c || !isFinite(c.x) || !isFinite(c.y)) return;
    S.cursor = { x: c.x, y: c.y };
    // 主行程只在游標離某隻 400 px 內時才送座標（最慢每 0.12 秒）：1.5 秒沒收到＝游標已經走遠，
    // 清掉舊座標，免得散步、走位一直被「游標就在前面」擋住
    clearTimeout(cursorStale); cursorStale = setTimeout(() => { S.cursor = { x: -9999, y: -9999 }; }, 1500);
    const now = performance.now();
    for (const a of S.actors.values()) a.onCursor(S.cursor, now);
  });
  // （stage:pause／stage:resume 主行程不會送，已拿掉；看不到的時候由 stage:hide 與 presence 處理）
  let hideTimer = 0;
  function setHidden(h) {
    document.body.classList.toggle('hidden', h);
    S.mode = h ? 'hidden' : (sleepNow ? 'asleep' : 'awake');
    if (h) for (const a of S.actors.values()) a.cancelDrag && a.cancelDrag();
    if (h) for (const a of S.actors.values()) { a.queue = a.queue.filter((it) => !(it.list || []).some((p) => p && p.once)); if (a.bubble && a.bubble.kind === 'say') a.bubble.hide(); }   // 藏之前來不及說的那句：丟掉
    for (const a of S.actors.values()) a.setMode(S.mode);
    if (!h) for (const a of S.actors.values()) if (a.alerts.length) a.startRing();   // 回來時補上提醒氣泡
    // 藏起來期間累積的報告：顯示出來後錯開 0.8 秒講（最多 5 隻先講，其他晚一點）
    if (!h && S.mode === 'awake') {
      const rep = [...S.actors.values()].filter((a) => a.queue.length && !a.alerts.length);
      rep.slice(0, 5).forEach((a, i) => a.scheduleDrain(400 + i * 800));
      rep.slice(5).forEach((a) => a.scheduleDrain(400 + 5 * 800 + 4000));
    }
    S.reportRects(); S.kick();
  }
  api.onHide((p) => {
    clearTimeout(hideTimer);
    const until = p && Number(p.until);
    if (p && p.hide === false) { setHidden(false); return; }
    setHidden(true);
    if (until && until > Date.now()) hideTimer = setTimeout(() => setHidden(false), Math.min(until - Date.now(), 24 * 3600e3));
  });

  // 螢幕大小改變：身體整個留在螢幕內；原本站在最底下的，螢幕變高後也回到最底下（不會停在半空）
  let lastH = innerHeight;
  window.addEventListener('resize', () => {
    S.resizedAt = performance.now();
    const dy = innerHeight - lastH;
    // 跨過小螢幕的門檻（高度 900）：整體大小係數換了，每隻照比例重算大小、丟掉舊畫格重畫
    const sc = S.scaleFor(innerHeight);
    if (sc !== S.SCALE) {
      const r = sc / S.SCALE; S.SCALE = sc;
      for (const a of S.actors.values()) {
        try {
          a.k *= r; a.w = S.VB.w * a.k; a.h = S.VB.h * a.k;
          a.el.style.width = a.w + 'px'; a.el.style.height = a.h + 'px';
          S.purgeFrames(a.id);
          if (!a.job) a.showRest();
        } catch (e) { console.warn('換大小出錯，先跳過這隻', a.id, e); }
      }
    }
    for (const a of S.actors.values()) {
      const top = Math.min(innerHeight - 4, (a.h || 220) + 8);                  // 最高只能站到整隻還看得到的地方
      if (a.job && a.layer > 1 && !a.releasing) { try { S.failJob(a); } catch (e) { /* 收尾失敗就算了 */ } }
      const onFloor = a.y >= Math.min(lastH, innerHeight) - 8;     // 動作中的那隻可能已經被夾進新高度：也算在地上
      a.y = onFloor ? innerHeight - 4 : S.clamp(a.y + dy, top, innerHeight - 4);
      if (a.homeY != null && isFinite(a.homeY)) a.homeY = S.clamp(a.homeY + dy, top, innerHeight - 4);
      const half = Math.max(20, (a.w || 0) * .32);
      a.x = S.clamp(a.x, half, innerWidth - half);
      if (isFinite(a.home)) a.home = S.clamp(a.home, half, innerWidth - half);
      a.place();
    }
    S.kick();
    lastH = innerHeight;
    S.reportRects();
  });
  // 給測試和除錯用
  window.__stage = { actors: S.actors, balls: S.balls, cache: S.cacheInfo, kick: S.kick, running: S.running, leafRain: (n) => S.leafRain && S.leafRain(n), S };
  api.ready();
})();
