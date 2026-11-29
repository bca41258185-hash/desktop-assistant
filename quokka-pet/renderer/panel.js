// 面板（唯一的清單與設定視窗）：一頁式，規格第 3、7、12 節
// 最上面是庫卡名單 → 一個輸入框 → 待辦／提醒／股票／資料夾 → 底部（誰盯著什麼、陪我玩、免責聲明）
// 資料一律以主行程送來的完整快照為準；面板只做「先畫出來」的樂觀更新，主行程回送快照後再對齊。
(function () {
  'use strict';
  const api = window.api;
  const TR = window.QuokkaTraits, ART = window.QuokkaArt, POSE = window.QuokkaPose, PARSE = window.QuokkaParse;
  const $ = (id) => document.getElementById(id);
  const SVGNS = 'http://www.w3.org/2000/svg';

  const HEAD_VB = '27 -8 106 106';            // 頭像取景：頭＋帽子
  const BODY_VB = '-4 -14 168 206';           // 新增卡的全身大圖
  const NAME_MAX = 12;
  const ROSTER_MAX = 6;                       // 名單最多直接顯示 6 隻，其他放進「更多…」（規格 7.1）
  const DONE_LINGER_MS = 3000;                // 完成的待辦劃線後停留 3 秒再移到「已完成」
  const UNDO_MS = 5000;                       // 刪除後 5 秒內可以復原
  const DEL_GUARD_MS = 500;                   // 刪除後這段時間內 ✕ 不反應（下一列補上來，連點會誤刪）
  const PREGNANCY_MS = 27 * 60 * 1000;
  const POUCH_MS = 10 * 60 * 1000, FOLLOW_MS = 50 * 60 * 1000;
  const WD = ['日', '一', '二', '三', '四', '五', '六'];
  const PLAYS = [
    { id: 'badminton', icon: '🏸', name: '羽球' },
    { id: 'volleyball', icon: '🏐', name: '排球' },
    { id: 'basketball', icon: '🏀', name: '籃球' },
    { id: 'eat', icon: '🌿', name: '吃葉子' }
  ];
  const ARCH_NAME = { athlete: '運動健將', clingy: '黏人開心果', shy: '害羞小可愛', explorer: '好奇探險家', sleepy: '慵懶睡神', cool: '獨立酷酷派', easy: '隨和好夥伴' };

  // ---------------------------------------------------------------------------
  // 狀態
  // ---------------------------------------------------------------------------
  let S = { quokkas: [], tasks: [], reminders: [], stocks: [], folders: [], relations: {}, settings: {}, quotes: {}, ringing: [] };
  const ui = {
    sel: 'all',              // 'all' 或某隻的 id
    adding: null,            // 新增卡：{ traits, name, err }
    gear: false,             // 這隻的「改名・飾品」是否展開
    nameDraft: null,         // 改名欄打到一半的字（重畫時不會不見；關掉時還沒存就幫忙存）
    delWarn: null,           // 主行程對放生這隻的警告（'pregnant'…）
    awayErr: '',             // 「離開多久」填了超出範圍的數字時的說明
    awayDraft: null,
    remHold: new Map(),      // 剛切換開關的提醒 id → 切換前是否關著（排序先不動，免得那一列突然跳走）
    infoOpen: false,         // 資訊卡的「更多資訊」（個性、好感度）是否展開
    gearMode: null,          // null | 'delete' | 'regen'
    gearMsg: null,           // ⚙ 裡的錯誤訊息
    globalOpen: false,       // 全域設定
    editing: null,           // 正在原地編輯的待辦 id
    editDraft: '',
    forceType: null,         // 使用者把判斷結果改成 'task' 或 'reminder'
    busy: false,             // 送出中
    msg: null,               // 輸入框下方的結果訊息 { text, kind, action }
    justDone: new Map(),     // 剛完成、還在劃線停留的待辦 id → 計時器
    hidden: new Set(),       // 已經按了刪除、等主行程確認的項目 'kind:id'
    doneOpen: false,         // 「已完成」是否展開
    ringingSeen: new Set(),
    recent: [],              // 最近選過的庫卡 id（新的在前），決定名單直接顯示哪 6 隻
    moreOpen: false,         // 「更多…」是否展開
    moreQuery: '',           // 「更多…」的搜尋字
    menu: null,              // 右鍵選單 { kind, id }
    folderOpen: new Set(),   // 展開「最近的變動」的資料夾 id
    confirmStock: null       // 按了「加入股票」的那段文字（常見英文字要確認）
  };
  let initialized = false;

  // ---------------------------------------------------------------------------
  // 小工具
  // ---------------------------------------------------------------------------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const hm = (t) => { if (t == null) return ''; const d = new Date(t); return isNaN(d) ? String(t) : `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const safeId = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, '_');
  const keyOf = (kind, id) => kind + ':' + id;
  const KIND_NAME = { task: '待辦', reminder: '提醒', stock: '股票', folder: '捷徑' };
  const LIST_OF = { task: 'tasks', reminder: 'reminders', stock: 'stocks', folder: 'folders' };

  // 名字比對用的正規化：去前後空白、全形轉半形、NFC、英文不分大小寫（規格 7.2）
  function normName(s) {
    return String(s || '')
      .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/　/g, ' ').normalize('NFC').trim().toLowerCase();
  }
  function nameError(name, exceptId) {
    const n = String(name || '').trim();
    if (!n) return '名字不能空白';
    if (n.length > NAME_MAX) return `名字最多 ${NAME_MAX} 個字`;      // 和輸入框 maxlength、主行程的上限一樣用 UTF-16 長度算
    const k = normName(n);
    const dup = S.quokkas.find((q) => q.id !== exceptId && normName(q.name) === k);
    if (dup) return `已經有一隻叫「${dup.name}」了`;
    return '';
  }

  // ---------------------------------------------------------------------------
  // 庫卡相關
  // ---------------------------------------------------------------------------
  const qById = (id) => S.quokkas.find((q) => q.id === id);
  const isJoey = (q) => !!q && (q.stage === 'pouch' || q.stage === 'follow');
  const workers = () => S.quokkas.filter((q) => !isJoey(q));
  const qName = (id) => { const q = qById(id); return q ? q.name : '（已刪除）'; };
  function relationsOf(qid) {
    const out = [];
    Object.entries(S.relations || {}).forEach(([k, r]) => {
      const [a, b] = k.split('|');
      if (a === qid || b === qid) out.push({ other: a === qid ? b : a, ...r });
    });
    return out;
  }
  const hasCouple = (qid) => relationsOf(qid).some((r) => r.couple);
  const hasFriend = (qid) => relationsOf(qid).some((r) => r.friend && !r.couple);
  const flirtWith = (qid) => (S.flirts && S.flirts[qid]) || null;           // 曖昧中（愛情 ≥ 60）：公開
  function ageMonths(q) {
    if (q.birthAt) { const d = (Date.now() - new Date(q.birthAt).getTime()) / 86400000; if (isFinite(d)) return Math.max(0, Math.floor(d)); }
    return (q.traits && q.traits.ageMonths) || 0;
  }
  const ageText = (m) => (m < 24 ? `${m} 個月` : `${Math.floor(m / 12)} 歲`);
  function archetypeName(t) {
    const P = t && t.personality;
    return P ? (ARCH_NAME[P.archetype] || '') : '';
  }
  const sexSym = (t) => TR.sexSym(t);
  const sexMark = (t) => TR.sexSym(t) + ' ' + TR.sexName(t);
  const sexCls = (t) => (t && t.sex === 'male' ? 'm' : 'f');
  // 特殊性別一開始不顯現：跟你相處滿 3 天、或有了好朋友／喜歡的對象（熟了、敞開心）之後才看得到
  function genderShown(q) {
    if (!q || !q.traits || q.traits.gender !== 'special') return false;
    const days = (Date.now() - (Date.parse(q.createdAt || '') || Date.now())) / 86400000;
    return days >= 3 || relationsOf(q.id).some((r) => r.friend || r.couple || (r.attracted && (r.love || 0) >= 20));
  }
  const genderTag = (q) => (genderShown(q) ? ` <span class="sex x" aria-label="${TR.GENDER_SPECIAL.name}" title="${TR.GENDER_SPECIAL.name}">${TR.GENDER_SPECIAL.sym}</span>` : '');
  function traitLine(t, months, noSex) {
    if (!t) return '';
    const m = months != null ? months : t.ageMonths;
    return [noSex ? '' : sexMark(t), ageText(m), `頭身長 ${Math.round(t.lengthCm)} cm`,
      (t.fur && t.fur.name ? t.fur.name + '色' : ''), archetypeName(t) && `個性：${archetypeName(t)}`,
      `飾品：${TR.accessoryName(t.accessory)}`].filter(Boolean).join('・');
  }
  // 選「全部」時，新東西交給預設負責人（不會交給跟隨期的小袋鼠）
  function targetOwner() {
    const sel = qById(ui.sel);
    if (sel && !isJoey(sel)) return sel.id;
    if (sel && isJoey(sel)) return null;
    const d = qById(S.settings.defaultOwner);
    if (d && !isJoey(d)) return d.id;
    const w = workers()[0];
    return w ? w.id : null;
  }
  function joeysOf(mom) {
    return S.quokkas.filter((j) => isJoey(j) && (j.mom === mom.id || (mom.joey && mom.joey.id === j.id)));
  }

  // ---------------------------------------------------------------------------
  // 項目
  // ---------------------------------------------------------------------------
  const visible = (kind, it) => !ui.hidden.has(keyOf(kind, it.id));
  function itemsOf(kind, owner) {
    const list = (S[LIST_OF[kind]] || []).filter((it) => visible(kind, it) && (owner === 'all' || it.owner === owner));
    return kind === 'task' ? list.filter((t) => !t.archivedAt) : list;
  }
  function counts(owner) {
    return {
      task: itemsOf('task', owner).filter((t) => !t.done).length,
      reminder: itemsOf('reminder', owner).length,
      stock: itemsOf('stock', owner).length,
      folder: itemsOf('folder', owner).length
    };
  }
  const total = (c) => c.task + c.reminder + c.stock + c.folder;
  // 頭像上的紅色數字：只算等你處理的事（未完成的待辦＋響鈴中或錯過的提醒）；股票、捷徑不是待處理的事
  const todoCount = (owner) => counts(owner).task + itemsOf('reminder', owner).filter((r) => isRinging(r) || isMissed(r)).length;
  // 每隻的上限（和主行程 lib/store.js LIMITS 一樣）；響過的一次性提醒、已完成的待辦不佔名額
  const LIM = { task: 50, reminder: 30, stock: 20, folder: 50 };
  const spentRem = (r) => r.enabled === false && r.rule && r.rule.type === 'once' && !!r.lastFiredAt && !isRinging(r);
  function slots(owner) {
    return { task: S.tasks.filter((t) => t.owner === owner && !t.done).length, reminder: S.reminders.filter((r) => r.owner === owner && !spentRem(r)).length,
      stock: S.stocks.filter((x) => x.owner === owner).length, folder: S.folders.filter((x) => x.owner === owner).length };
  }
  function wouldOverflow(from, to) {
    const a = slots(from), b = slots(to);
    return Object.keys(LIM).some((k) => a[k] && a[k] + b[k] > LIM[k]);
  }
  const isRinging = (r) => !!r.ringing || (S.ringing || []).includes(r.id);

  // 提醒下一次響的時間（毫秒）；用來排序與判斷錯過
  function scheduledAt(r) {
    const rule = r.rule || {};
    if (rule.type === 'once') {
      if (rule.at) return new Date(rule.at).getTime();
      return new Date(`${rule.date}T${rule.time || '00:00'}:00`).getTime();
    }
    const [h, m] = String(rule.time || '00:00').split(':').map(Number);
    const now = new Date();
    for (let i = 0; i < 8; i++) {
      const d = addDays(now, i); d.setHours(h, m, 0, 0);
      if (d.getTime() < now.getTime()) continue;
      if (rule.type === 'daily' || (rule.weekdays || []).includes(d.getDay())) return d.getTime();
    }
    return Infinity;
  }
  // 規則壞掉（缺日期、缺星期、時間超出範圍）：主行程會跳過，面板標成「資料有誤」並當作停用
  function ruleOk(rule) {
    if (!rule || typeof rule !== 'object') return false;
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(rule.time || ''));
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return false;
    if (rule.type === 'daily') return true;
    if (rule.type === 'weekly') return Array.isArray(rule.weekdays) && rule.weekdays.length > 0 && rule.weekdays.every((x) => Number.isInteger(x) && x >= 0 && x <= 6);
    if (rule.type === 'once') { const d = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(rule.date || '')); if (!d) return false; const t = new Date(+d[1], d[2] - 1, +d[3]); return t.getMonth() === d[2] - 1 && t.getDate() === +d[3]; }
    return false;
  }
  // 錯過：主行程報「錯過」時寫入 missedAt；一直顯示到使用者按「知道了」（清掉 missedAt）或下次正常響起
  function isMissed(r) {
    if (!r || isRinging(r)) return false;
    return !!r.missedAt && !isNaN(new Date(r.missedAt).getTime());
  }
  // 提醒的大字時間與規則標籤
  function ruleTag(rule) {
    if (!rule) return '';
    if (rule.type === 'daily') return '每天';
    if (rule.type === 'weekly') {
      const w = (rule.weekdays || []).slice().sort();
      if (w.length === 7) return '每天';
      if (w.join() === '1,2,3,4,5') return '週一到週五';
      return '每週' + w.map((d) => WD[d]).join('');
    }
    const now = new Date();
    const date = rule.at ? ymd(new Date(rule.at)) : rule.date;
    if (date === ymd(now)) return '今天';
    if (date === ymd(addDays(now, 1))) return '明天';
    if (date === ymd(addDays(now, 2))) return '後天';
    const d = new Date(date + 'T00:00:00');
    return isNaN(d) ? date : `${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）`;
  }
  const ruleTime = (rule) => (rule ? (rule.at ? hm(rule.at) : rule.time) : '');

  // ---------------------------------------------------------------------------
  // 頭像：每隻畫一次放進隱藏的圖庫，名單與清單用 <use> 引用（省記憶體與重畫時間）
  // ---------------------------------------------------------------------------
  const avKeys = new Map();
  function ensureAvatar(q) {
    const sid = 'av-' + safeId(q.id);
    const key = JSON.stringify(q.traits || null) + '|' + (q.stage || '');
    if (avKeys.get(q.id) === key && document.getElementById(sid)) return sid;
    let g = document.getElementById(sid);
    if (!g) { g = document.createElementNS(SVGNS, 'g'); g.id = sid; $('avatarDefs').appendChild(g); }
    let svg = '';
    try {
      if (q.traits) ART.configure(q.traits);
      svg = POSE.svg(-15, 'p' + safeId(q.id), { eyes: 'happy', mouth: 'smile' }, HEAD_VB);
    } catch (e) { svg = ''; } finally { ART.configure(null); }
    g.setAttribute('style', '--band:' + ((q.traits && q.traits.band) || '#e5533d'));
    g.innerHTML = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
    avKeys.set(q.id, key);
    rasterize(q.id, key, svg);
    return sid;
  }
  const avImg = new Map();                                   // qid → { key, url }
  let avRedraw = 0;
  function rasterize(qid, key, svg) {
    if (!svg || (avImg.get(qid) || {}).key === key) return;
    const full = /^<svg[^>]*xmlns=/.test(svg) ? svg : svg.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
    const im = new Image();
    im.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = c.height = 96;
        c.getContext('2d').drawImage(im, 0, 0, 96, 96);
        avImg.set(qid, { key, url: c.toDataURL('image/png') });
        clearTimeout(avRedraw); avRedraw = setTimeout(() => render(), 200);    // 圖好了：換成圖片
      } catch (e) { /* 畫不出來就繼續用向量圖 */ }
    };
    im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(full);
  }
  function pruneAvatars() {
    const ids = new Set(S.quokkas.map((q) => q.id));
    for (const id of [...avKeys.keys()]) {
      if (!ids.has(id)) { const g = $('av-' + safeId(id)); if (g) g.remove(); avKeys.delete(id); }
    }
  }
  function avatar(q, cls) {
    if (!q) return `<span class="av ${cls || ''} av-missing" aria-hidden="true">?</span>`;
    const sid = ensureAvatar(q), img = avImg.get(q.id);
    if (img && img.key === avKeys.get(q.id)) return `<span class="av ${cls || ''}" aria-hidden="true"><img src="${img.url}" alt="" draggable="false"></span>`;
    return `<span class="av ${cls || ''}" aria-hidden="true"><svg viewBox="${HEAD_VB}" focusable="false"><use href="#${sid}"/></svg></span>`;
  }
  let bigSeq = 0;
  function bigArt(traits) {
    bigSeq += 1;
    try {
      ART.configure(traits);
      return `<div class="big-art" style="--band:${esc(traits.band || '#e5533d')}">${POSE.svg(-15, 'big' + bigSeq, { eyes: 'happy', mouth: 'smile' }, BODY_VB)}</div>`;
    } catch (e) { return ''; } finally { ART.configure(null); }
  }

  // ---------------------------------------------------------------------------
  // 畫面：保留鍵盤焦點（重畫後把焦點放回同一個按鈕）
  // ---------------------------------------------------------------------------
  function keepFocus(fn) {
    const a = document.activeElement;
    const fk = a && a.dataset ? a.dataset.fk : null;
    const sel = a && typeof a.selectionStart === 'number' ? [a.selectionStart, a.selectionEnd] : null;
    fn();
    if (fk && (!document.activeElement || document.activeElement === document.body || !document.activeElement.isConnected || document.activeElement.dataset.fk !== fk)) {
      const el = document.querySelector(`[data-fk="${CSS.escape(fk)}"]`);
      if (el) { el.focus({ preventScroll: true }); if (sel && el.setSelectionRange) try { el.setSelectionRange(sel[0], sel[1]); } catch (e) { /* 不是文字框 */ } }
    }
  }
  // 重畫途中又被叫到（換掉正在編輯的欄位時瀏覽器會補發 change）：等這次畫完再畫一次，不要畫到一半又重畫
  let rendering = false, renderAgain = false;
  function render() {
    if (rendering) { renderAgain = true; return; }
    rendering = true;
    try { render0(); } finally { rendering = false; }
    if (renderAgain) { renderAgain = false; render(); }
  }
  function render0() {
    keepFocus(() => {
      document.documentElement.dataset.motion = S.settings.reducedMotion || 'system';
      pruneAvatars();
      renderRoster();
      renderRosterMore();
      renderComposer();
      renderGlobal();
      renderCard();
      renderLists();
      renderFooter();
    });
  }

  // ---- 名單 ------------------------------------------------------------------
  function chip(q, small) {
    const c = todoCount(q.id);
    const sel = framed(q.id);
    const marks = [];
    if (hasCouple(q.id)) marks.push('<span class="mark heart" aria-hidden="true">♥</span>');
    else if (flirtWith(q.id)) marks.push('<span class="mark flirt" aria-hidden="true">♡</span>');
    else if (hasFriend(q.id)) marks.push('<span class="mark star" aria-hidden="true">★</span>');
    let preg = '';
    if (q.pregnancy) {
      const left = Math.max(1, Math.ceil((PREGNANCY_MS - (q.pregnancy.gestationMs || 0)) / 60000));
      preg = `<span class="preg" aria-hidden="true">${left}分</span>`;
    }
    const label = small
      ? `小袋鼠 ${q.name}（點一下取名字）`
      : `${q.name}${c ? `，${c} 件事等你處理` : ''}${hasCouple(q.id) ? '，有伴侶' : flirtWith(q.id) ? '，曖昧中' : hasFriend(q.id) ? '，有好朋友' : ''}${q.pregnancy ? '，懷孕中' : ''}`;
    return `<button type="button" class="chip${small ? ' joey' : ''}${sel ? ' sel' : ''}" data-act="sel" data-q="${esc(q.id)}"
      ${small ? '' : `data-drop="${esc(q.id)}"`} data-fk="chip:${esc(q.id)}" aria-pressed="${sel}" aria-label="${esc(label)}" title="${esc(label)}">
      <span class="chip-av">${avatar(q)}${!small && c ? `<span class="badge" aria-hidden="true">${c > 99 ? '99+' : c}</span>` : ''}${marks.join('')}${preg}</span>
      <span class="chip-name">${esc(q.name)}</span></button>`;
  }
  // 名單一次只框一個：開著「全部設定」不框、開著「新增」或「更多…」只框那一顆
  const framed = (id) => !ui.globalOpen && !ui.adding && !ui.moreOpen && ui.sel === id;
  // 名單直接顯示哪幾隻：不超過 6 隻就全部；超過時取最近選過的（目前選的那隻一定在內），其餘照原本順序補滿
  function rosterPick() {
    const w = workers();
    if (w.length <= ROSTER_MAX) return { shown: w, many: false };
    const rank = new Map();
    const sel = qById(ui.sel);
    const selWorker = sel ? (isJoey(sel) ? qById(sel.mom) || S.quokkas.find((q) => q.joey && q.joey.id === sel.id) : sel) : null;
    if (selWorker) rank.set(selWorker.id, -1);
    ui.recent.forEach((id, i) => { if (!rank.has(id)) rank.set(id, i); });
    const pick = new Set(w.map((q, i) => ({ q, r: rank.has(q.id) ? rank.get(q.id) : 1e6 + i })).sort((a, b) => a.r - b.r).slice(0, ROSTER_MAX).map((x) => x.q.id));
    return { shown: w.filter((q) => pick.has(q.id)), many: true };
  }
  function renderRoster() {
    const all = framed('all');
    const parts = [`<button type="button" class="chip all${all ? ' sel' : ''}" data-act="sel" data-q="all" data-fk="chip:all" aria-pressed="${all}" aria-label="全部，顯示所有庫卡負責的事">
      <span class="chip-av"><span class="av av-all" aria-hidden="true">全</span></span><span class="chip-name">全部</span></button>`];
    const shown = new Set();
    const { shown: list, many } = rosterPick();
    list.forEach((q) => {
      parts.push(chip(q, false)); shown.add(q.id);
      joeysOf(q).forEach((j) => { parts.push(chip(j, true)); shown.add(j.id); });
    });
    if (!many) S.quokkas.filter((q) => !shown.has(q.id)).forEach((j) => parts.push(chip(j, true)));
    else {
      const rest = S.quokkas.length - shown.size;
      if (!ui.moreOpen && ui.moreQuery) ui.moreQuery = '';
      parts.push(`<button type="button" class="chip more${ui.moreOpen && !ui.adding && !ui.globalOpen ? ' sel' : ''}" data-act="more" data-fk="chip:more" aria-expanded="${ui.moreOpen}" aria-controls="rosterMore"
        aria-label="更多庫卡（還有 ${rest} 隻），可以搜尋名字" title="更多庫卡（還有 ${rest} 隻）">
        <span class="chip-av"><span class="av av-more" aria-hidden="true">+${rest > 99 ? '99' : rest}</span></span><span class="chip-name">更多…</span></button>`);
    }
    if (!many && ui.moreOpen) ui.moreOpen = false;
    parts.push(`<button type="button" class="chip add${ui.adding ? ' sel' : ''}" data-act="new" data-fk="chip:new" aria-label="新增一隻庫卡" title="新增一隻庫卡">
      <span class="chip-av"><span class="av av-add" aria-hidden="true">＋</span></span><span class="chip-name">新增</span></button>`);
    $('roster').innerHTML = parts.join('');
  }
  // 「更多…」：搜尋框＋可捲動的完整名單（只在展開時才畫頭像）
  function moreRow(q) {
    const joey = isJoey(q), c = joey ? 0 : total(counts(q.id)), sel = ui.sel === q.id;
    const mom = joey ? qById(q.mom) : null;
    const sub = joey ? `小袋鼠${mom ? `・${esc(mom.name)}的孩子` : ''}` : c ? `盯著 ${c} 件事` : '還沒有事';
    return `<li data-name="${esc(normName(q.name))}"><button type="button" class="more-item${sel ? ' sel' : ''}" data-act="sel" data-q="${esc(q.id)}" data-fk="more:${esc(q.id)}" aria-pressed="${sel}"
      ${joey ? '' : `data-drop="${esc(q.id)}"`}>${avatar(q, 'sm')}<span class="more-name">${esc(q.name)}</span><span class="more-sub">${sub}</span></button></li>`;
  }
  function renderRosterMore() {
    const el = $('rosterMore');
    if (!el) return;
    if (!ui.moreOpen || !rosterPick().many) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    // 依原本順序列出：每一隻後面接牠的小袋鼠
    const order = [], seen = new Set();
    workers().forEach((q) => { order.push(q); seen.add(q.id); joeysOf(q).forEach((j) => { order.push(j); seen.add(j.id); }); });
    S.quokkas.forEach((q) => { if (!seen.has(q.id)) order.push(q); });
    el.innerHTML = `<div class="more-h"><input type="search" id="rosterSearch" class="text-in more-search" placeholder="找名字…" aria-label="找庫卡的名字" data-fk="more:search" autocomplete="off" spellcheck="false" value="${esc(ui.moreQuery)}">
      <span class="more-count" aria-live="polite"></span>
      <button type="button" class="icon-btn" data-act="more" data-fk="more:close" aria-label="收起更多">✕</button></div>
      <ul class="more-list" role="list">${order.map(moreRow).join('')}</ul><p class="note more-none" hidden>找不到這個名字</p>`;
    filterMore();
  }
  function filterMore() {
    const el = $('rosterMore'); if (!el || el.hidden) return;
    const k = normName(ui.moreQuery);
    let n = 0;
    el.querySelectorAll('.more-list > li').forEach((li) => { const hit = !k || li.dataset.name.includes(k); li.hidden = !hit; if (hit) n++; });
    const none = el.querySelector('.more-none'); if (none) none.hidden = n > 0;
    const cnt = el.querySelector('.more-count'); if (cnt) cnt.textContent = `${n} 隻`;
  }

  // ---- 輸入框 ----------------------------------------------------------------
  const narrowMq = window.matchMedia('(max-width: 479px)');
  const looksLikePath = (s) => /^(?:[A-Za-z]:[\\/]|\\\\|\/|~[\\/])/.test(s.trim());
  function renderComposer() {
    const input = $('addInput');
    const owner = targetOwner();
    const sel = qById(ui.sel);
    $('composer').hidden = !!ui.adding || ui.globalOpen;
    if (sel && isJoey(sel)) {
      input.disabled = true;
      input.placeholder = '小袋鼠還小，還不能交辦事情';
      input.setAttribute('aria-label', '小袋鼠還不能交辦事情');
    } else {
      input.disabled = !owner;
      const n = owner ? qName(owner) : '庫卡';
      input.placeholder = narrowMq.matches ? `交給${n}：待辦、提醒、股票` : `交給${n}：任務、提醒（15:30 開會）或股票代號`;   // 窄視窗放不下長的提示
      input.setAttribute('aria-label', `交給${n}的新事情：任務、提醒或股票代號，按 Enter 送出`);
    }
    updateHint();
  }
  // 依目前的文字算出「判斷結果」與可以切換的類型
  function hintFor(text) {
    if (!text.trim()) return null;
    if (looksLikePath(text)) return { line: '→ 放進捷徑（路徑找不到的話會告訴你）', parsed: 'folder' };
    const r = PARSE.parseInput(text, new Date());
    if (r.type === 'none') return null;
    if (ui.forceType === 'task' && r.type !== 'task') {
      return { line: '→ 新增待辦', btn: r.type === 'stock' ? '改回股票' : '改回提醒', next: null, parsed: r.type };
    }
    if (ui.forceType === 'reminder' && r.type === 'task') {
      return { line: '→ 1 小時後提醒（沒寫時間）', btn: '改回待辦', next: null, parsed: r.type };
    }
    const line = PARSE.describe(r, new Date());
    if (r.type === 'task') return { line, btn: '改成提醒', next: 'reminder', parsed: r.type };
    return { line, btn: '改成待辦', next: 'task', parsed: r.type };
  }
  function updateHint() {
    const text = $('addInput').value;
    const hintEl = $('addHint'), sw = $('switchType'), alt = $('altAction');
    const h = ui.msg && ui.msg.kind === 'err' ? null : hintFor(text);
    alt.hidden = true;
    if (h) {
      hintEl.className = 'add-hint';
      hintEl.textContent = h.line;
      if (h.btn) {
        sw.hidden = false; sw.textContent = h.btn; sw.dataset.next = h.next || '';
        sw.setAttribute('aria-label', `判斷錯了？${h.btn}`);
      } else sw.hidden = true;
      return;
    }
    if (ui.msg) {
      hintEl.className = 'add-hint ' + (ui.msg.kind === 'err' ? 'is-err' : 'is-ok');
      hintEl.textContent = ui.msg.text;
      if (ui.msg.action === 'asTask') {
        sw.hidden = false; sw.textContent = '當成待辦'; sw.dataset.next = 'task-submit';
        sw.setAttribute('aria-label', '改成待辦並送出');
      } else sw.hidden = true;
      if (ui.msg.action2 === 'asStock') {                      // 常見英文字查到是股票：問要不要真的盯
        alt.hidden = false; alt.textContent = '加入股票';
        alt.setAttribute('aria-label', '確定要盯這檔股票，加入');
      }
      if (ui.msg.action2 === 'asParent' && ui.msg.parent) {    // 貼的是檔案：改看它所在的資料夾
        alt.hidden = false; alt.textContent = '監看所在的資料夾';
        alt.setAttribute('aria-label', `改成監看檔案所在的資料夾 ${ui.msg.parent}`);
      }
      return;
    }
    hintEl.className = 'add-hint';
    hintEl.textContent = '';
    sw.hidden = true;
  }
  // 主行程用庫卡的口氣說「已經在我的捷徑裡了」；面板上要講清楚是哪一隻的
  const whoseShortcut = (m, owner) => String(m || '').replace('已經在我的捷徑裡了', `已經在${qName(owner)}的捷徑裡了`);
  let msgTimer = null;
  function showMsg(text, kind, action, action2) {
    ui.msg = { text, kind, action, action2 };
    clearTimeout(msgTimer);
    if (kind !== 'err') msgTimer = setTimeout(() => { ui.msg = null; updateHint(); }, 4000);
    updateHint();
  }
  async function submit() {
    const input = $('addInput');
    const text = input.value.trim();
    const owner = targetOwner();
    if (!text || !owner || ui.busy) return;
    const h = hintFor(text);
    ui.busy = true;
    // 查股票要連線，可能要等幾秒：先告訴使用者正在查，並鎖住輸入框避免重複送出
    const slow = h && h.parsed === 'stock' && ui.forceType !== 'task';
    if (slow) showMsg('查詢股票中…（連線較慢時要等幾秒）', 'info');
    input.disabled = true;
    const payload = { text, owner };
    if (ui.forceType) payload.forceType = ui.forceType;
    if (ui.confirmStock && ui.confirmStock === text) payload.confirm = true;   // 按了「加入股票」
    ui.confirmStock = null;
    let res;
    try { res = await api.addItem(payload); } catch (e) { res = { ok: false, message: '沒有送出去，請再試一次' }; }
    ui.busy = false;
    input.disabled = false; input.focus();
    if (res && res.ok) {
      input.value = ''; ui.forceType = null;
      const kind = KIND_NAME[res.type] || '';
      // 一樣的待辦已經有一件：照樣加，但說一聲（不想要可以按 ✕ 刪掉）
      const same = res.type === 'task' && res.item && S.tasks.some((t) => t.id !== res.item.id && t.owner === owner && !t.done && !t.archivedAt && normName(t.text) === normName(res.item.text));
      if (same) showMsg(`✓ 加進去了。${qName(owner)}已經有一件一樣的待辦，重複的話按 ✕ 刪掉`, 'ok');
      else showMsg(`✓ 已交給${qName(owner)}${kind ? `（${kind}）` : ''}${res.message ? `：${res.message}` : ''}`, 'ok');
    } else {
      const m = whoseShortcut((res && res.message) || '沒有加進去，請再試一次', owner);
      // 主行程問「要當成待辦嗎？」（找不到資料夾、查不到股票、名稱對不上、連不上…）就一定給「當成待辦」按鈕
      const canTask = !!(res && res.askTask) && ui.forceType !== 'task';
      showMsg(m, 'err', canTask ? 'asTask' : null, res && res.askStock ? 'asStock' : res && res.askParent ? 'asParent' : null);
      if (res && res.askParent) { ui.msg.parent = res.askParent; updateHint(); }
    }
  }

  // ---- 全域設定 --------------------------------------------------------------
  function seg(key, options, cur, label) {
    return `<div class="seg" role="radiogroup" aria-label="${esc(label)}">${options.map(([v, t]) =>
      `<button type="button" role="radio" aria-checked="${String(cur) === String(v)}" data-act="set" data-k="${key}" data-v="${esc(v)}" data-fk="set:${key}:${esc(v)}">${esc(t)}</button>`).join('')}</div>`;
  }
  function sw(key, on, label, disabled) {
    return `<button type="button" class="switch" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}" data-act="setb" data-k="${key}" data-fk="set:${key}"${disabled ? ' disabled' : ''}><span></span></button>`;
  }
  function renderGlobal() {
    const el = $('globalSheet');
    $('globalGear').setAttribute('aria-expanded', String(ui.globalOpen));
    $('globalGear').classList.toggle('on', ui.globalOpen);
    el.hidden = !ui.globalOpen;
    if (!ui.globalOpen) { el.innerHTML = ''; return; }
    const st = S.settings || {};
    const romance = st.romance !== false;
    el.innerHTML = `<div class="card">
      <div class="card-h"><h2>全部設定</h2><button type="button" class="icon-btn" data-act="closeGlobal" data-fk="g:close" aria-label="關閉全部設定">✕</button></div>
      <div class="set-row"><span class="set-l">股價漲跌多少要反應</span>${seg('stockStepPct', [[1, '1%'], [2, '2%'], [3, '3%']], st.stockStepPct || 1, '股價漲跌多少要反應')}</div>
      <div class="set-row"><span class="set-l">提醒念出來</span>${sw('reminderVoice', st.reminderVoice, '提醒念出來')}</div>
      <div class="set-row"><label class="set-l" for="awayMin">我離開多久後庫卡去休息<small>（1–120 分鐘）</small></label>
        <span class="num"><input type="number" id="awayMin" min="1" max="120" step="1" value="${esc(ui.awayDraft != null ? ui.awayDraft : st.awayMinutes || 5)}" data-fk="set:away" aria-describedby="awayErr"${ui.awayErr ? ' aria-invalid="true"' : ''}> 分鐘</span></div>
      <p class="err set-err" id="awayErr" role="alert">${esc(ui.awayErr)}</p>
      <div class="set-row col"><span class="set-l">散步</span>${seg('walk', [['home', '家附近'], ['screen', '整個螢幕'], ['off', '不散步']], st.walk || 'home', '散步範圍')}</div>
      <div class="set-row"><span class="set-l">談戀愛</span>${sw('romance', romance, '談戀愛')}</div>
      <div class="set-row"><span class="set-l">生寶寶${romance ? '' : '<small>（要先開「談戀愛」）</small>'}</span>${sw('babies', romance && st.babies !== false, '生寶寶', !romance)}</div>
      <div class="set-row"><span class="set-l">省電<small>（動畫照常，只是比較不流暢）</small></span>${sw('saver', !!st.saver, '省電：動畫照常，但每秒 30 格，比較省電、較不流暢')}</div>
      <div class="set-row col"><span class="set-l">減少動畫<small>（晃動、滑動這類效果少一點，容易暈或想安靜時用）</small></span>${seg('reducedMotion', [['system', '跟系統'], ['on', '開'], ['off', '關']], st.reducedMotion || 'system', '減少動畫')}</div>
      <div class="set-row"><label class="set-l" for="defOwner">在「全部」頁新增的事交給</label>
        <select id="defOwner" data-fk="set:defOwner">${workers().map((q) => `<option value="${esc(q.id)}"${q.id === targetOwnerForAll() ? ' selected' : ''}>${esc(q.name)}</option>`).join('')}</select></div>
    </div>`;
  }
  function targetOwnerForAll() {
    const d = qById(S.settings.defaultOwner);
    return d && !isJoey(d) ? d.id : (workers()[0] || {}).id;
  }

  // ---- 卡片：新增庫卡、⚙（每隻）、小袋鼠取名 --------------------------------
  function renderCard() {
    const slot = $('cardSlot');
    if (ui.globalOpen) { slot.innerHTML = ''; return; }
    if (ui.adding) { slot.innerHTML = newCardHTML(); return; }
    const q = qById(ui.sel);
    if (q && isJoey(q)) { slot.innerHTML = joeyCardHTML(q); return; }
    if (q && ui.gear) { slot.innerHTML = gearCardHTML(q); return; }
    // 選中某一隻就直接顯示牠的資訊卡（不用再點一次頭像）
    if (q) { slot.innerHTML = postcardsHTML((S.postcards || []).filter((c) => c.to === q.id).slice(-1)) + infoCardHTML(q) + (ui.relOpen ? relGraphHTML(ui.relSel || q.id) : ''); markRead(); return; }
    slot.innerHTML = ui.sel === 'all' ? postcardsCardHTML() : '';
    markRead();
  }

  // ---- 關係圖：每隻一個頭像，線＝關係（伴侶、好朋友、認識、家人、偷偷喜歡）；點一隻看牠對大家的想法 ----
  const ACT_NAME = { badminton: '打羽球', volleyball: '打排球', basketball: '打籃球', eat: '吃葉子', hop: '跳跳', selfie: '自拍', nap: '打盹' };
  const hashStr = (t) => { let h = 2166136261; for (const c of t) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
  const pickBy = (arr, key) => arr[hashStr(key) % arr.length];
  const likesOf = (id) => ((S.crushLists || {})[id]) || ((S.crushes || {})[id] ? [S.crushes[id]] : []);   // 牠喜歡的全部（可能好幾隻）
  const isKin = (a, b) => a.mom === b.id || a.dad === b.id || b.mom === a.id || b.dad === a.id || (!!a.mom && a.mom === b.mom) || (!!a.dad && a.dad === b.dad);
  const parentWord = (o) => (o.traits && o.traits.sex === 'male' ? '爸爸' : '媽媽');
  // A 對 B 的想法（兩隻對彼此的想法可以不一樣：看自己的個性、喜好，還有有沒有偷偷喜歡對方）
  function thoughtOf(A, B, r) {
    const P = (A.traits && A.traits.personality) || {}, Q = (B.traits && B.traits.personality) || {};
    const ar = P.archetype || 'easy', aff = r.affinity || 0, key = A.id + '>' + B.id + ':' + Math.floor(aff / 20);
    const both = (P.likes || []).filter((x) => (Q.likes || []).includes(x));
    const fun = both.length ? ACT_NAME[both[0]] : ACT_NAME[(P.likes || [])[0]] || '玩';
    const hobby = (P.hobbies || [])[0] || '曬太陽';
    const crush = likesOf(A.id).includes(B.id);
    const by = (m, d) => m[ar] || d;
    let t;
    if (B.mom === A.id || B.dad === A.id) t = pickBy(isJoey(B) ? ['好小一隻，整天黏著我，好可愛。', '要快快長大喔。', '睡著的樣子最可愛了。'] : ['長這麼大了，好欣慰。', '有時候還是會擔心牠。'], key);
    else if (A.mom === B.id || A.dad === B.id) t = pickBy([`最喜歡${parentWord(B)}了！`, '跟在後面就很安心。', '想快點跟牠一樣厲害。'], key);
    else if (r.couple) t = pickBy(by({ athlete: [`每天都想跟牠一起${fun}。`, '牠是我最好的隊友，也是最喜歡的人。'], clingy: ['一天沒黏到牠就渾身不對勁。', '牠走去哪我就跟去哪 ♥'], shy: ['到現在跟牠說話還是會臉紅……', '有牠在就不害怕了。'], explorer: [`想跟牠一起去${hobby}，去更遠的地方。`, '跟牠在一起，每天都有新發現。'], sleepy: ['靠著牠打盹是世界上最舒服的事。', '牠的毛好暖。'], cool: ['……嗯，牠還不錯啦。（其實很喜歡）', '不用多說，牠懂我。'] }, [`想跟牠一起${hobby}，就這樣慢慢過。`, '跟牠在一起很自在。']), key);
    else if (crush) t = pickBy(by({ shy: ['每次牠經過，我都偷偷看牠……', '要是能跟牠說上話就好了。'], cool: ['……才沒有一直看牠。', '牠今天毛好像特別亮。'], clingy: ['好想一直待在牠旁邊！', '牠會不會也喜歡我呢？'] }, [`想約牠一起${fun}，可是不敢開口。`, '牠笑起來好好看。', '牠會不會也喜歡我呢？']), key);
    else if (r.friend) t = both.length ? pickBy([`${fun}的好搭檔！`, `跟牠${fun}最開心了。`, '好朋友就是牠了。'], key) : pickBy(['好朋友！雖然喜歡的東西不太一樣。', '跟牠在一起什麼都好玩。'], key);
    else if (aff >= 40) t = both.length ? pickBy([`牠也喜歡${fun}，下次再約。`, '越來越熟了。'], key) : pickBy(['人不錯，想多認識牠。', '相處起來很舒服。'], key);
    else if (aff >= 10) t = pickBy(by({ shy: ['還不太熟，有點緊張。'], cool: ['還好。'], clingy: ['好想跟牠變熟！'], explorer: ['牠在想什麼呢？好想知道。'], sleepy: ['……牠是誰來著？（打哈欠）'] }, ['打過招呼，人好像不錯。']), key);
    else t = pickBy(by({ shy: ['還沒說過話……'], cool: ['不熟。'], clingy: ['想去找牠玩！'], explorer: ['新面孔！好奇。'], sleepy: ['Zzz……'] }, ['還不認識。']), key);
    if (!r.couple && P.dislike && (Q.likes || []).includes(P.dislike) && aff >= 10 && hashStr(key + 'd') % 3 === 0) t += `不過牠老是找我${ACT_NAME[P.dislike] || '做我不愛的事'}……`;
    return t;
  }
  function relGraphHTML(selId) {
    const qs = S.quokkas.slice(0, 12);
    if (qs.length < 2) return `<div class="card relg"><div class="card-h"><h2>💞 關係圖</h2></div><p class="note">只有一隻，還沒有關係可以畫。再新增一隻吧！</p></div>`;
    const sel = qById(selId) || workers()[0] || qs[0];
    const W = 352, H = 250, cx = W / 2, cy = H / 2 + 2, R = Math.min(96, 44 + qs.length * 10);
    const pos = new Map(qs.map((q, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / qs.length; return [q.id, { x: +(cx + R * 1.45 * Math.cos(a)).toFixed(1), y: +(cy + R * Math.sin(a)).toFixed(1) }]; }));
    const rel = (a, b) => (S.relations || {})[[a, b].sort().join('|')] || null;
    const crushes = S.crushes || {};
    let lines = '';
    const L = (A, B, attrs) => `<line x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}" ${attrs}/>`;
    for (let i = 0; i < qs.length; i++) for (let j = i + 1; j < qs.length; j++) {
      const a = qs[i], b = qs[j], r = rel(a.id, b.id) || {}, A = pos.get(a.id), B = pos.get(b.id);
      const op = a.id === sel.id || b.id === sel.id ? 1 : .3;
      if (r.couple) lines += L(A, B, `stroke="#e0739a" stroke-width="5" opacity="${op}"`) + `<text x="${(A.x + B.x) / 2}" y="${(A.y + B.y) / 2 - 5}" text-anchor="middle" font-size="13" opacity="${op}">💞</text>`;
      else if (isKin(a, b)) lines += L(A, B, `stroke="#8a6a4a" stroke-width="2.5" stroke-dasharray="1 5" stroke-linecap="round" opacity="${op}"`);
      else if (r.friend) lines += L(A, B, `stroke="#e7b93a" stroke-width="4" opacity="${op}"`);
      else if ((r.affinity || 0) >= 10) lines += L(A, B, `stroke="#c9b9a0" stroke-width="${(1 + (r.affinity || 0) / 40).toFixed(1)}" opacity="${op}"`);
      // 偷偷喜歡：單向的虛線箭頭（兩隻互相喜歡就兩條，各偏一邊）
      for (const [x, y] of [[a, b], [b, a]]) if (!r.couple && likesOf(x.id).includes(y.id)) {
        const P1 = pos.get(x.id), P2 = pos.get(y.id), dx = P2.x - P1.x, dy = P2.y - P1.y, d = Math.hypot(dx, dy) || 1, nx = -dy / d * 7, ny = dx / d * 7;
        lines += `<line x1="${(P1.x + dx / d * 24 + nx).toFixed(1)}" y1="${(P1.y + dy / d * 24 + ny).toFixed(1)}" x2="${(P2.x - dx / d * 28 + nx).toFixed(1)}" y2="${(P2.y - dy / d * 28 + ny).toFixed(1)}" stroke="#e0739a" stroke-width="2" stroke-dasharray="6 4" marker-end="url(#rgArrow)" opacity="${x.id === sel.id || y.id === sel.id ? 1 : .35}"/>`;
      }
    }
    const nodes = qs.map((q) => { const p = pos.get(q.id);
      return `<button type="button" class="rg-node${q.id === sel.id ? ' on' : ''}${isJoey(q) ? ' small' : ''}" data-act="relSel" data-q="${esc(q.id)}" data-fk="rg:${esc(q.id)}" style="left:${(p.x / W * 100).toFixed(2)}%;top:${(p.y / H * 100).toFixed(2)}%" aria-pressed="${q.id === sel.id}" aria-label="看${esc(q.name)}的想法">${avatar(q, 'md')}<span class="rg-name">${esc(q.name)}</span></button>`; }).join('');
    const others = qs.filter((o) => o.id !== sel.id).map((o) => ({ o, r: rel(sel.id, o.id) || { affinity: 0, love: 0 } }))
      .sort((x, y) => ((y.r.couple ? 1 : 0) - (x.r.couple ? 1 : 0)) || ((y.r.love || 0) + (y.r.affinity || 0)) - ((x.r.love || 0) + (x.r.affinity || 0)));
    const tag = (o, r) => r.couple ? '<span class="itag heart">♥ 伴侶</span>' : (o.mom === sel.id || o.dad === sel.id) ? '<span class="itag">牠的寶寶</span>' : (sel.mom === o.id || sel.dad === o.id) ? `<span class="itag">${parentWord(o)}</span>` : isKin(o, sel) ? '<span class="itag">家人</span>' : likesOf(sel.id).includes(o.id) ? '<span class="itag crush">偷偷喜歡</span>' : r.friend ? '<span class="itag star">★ 好朋友</span>' : '';
    const meter = (r) => { const f = Math.max(0, Math.min(100, Math.round(r.affinity || 0))); return `<span class="rg-meter${r.couple ? ' love' : ''}" role="img" aria-label="友情 ${f}／100"><i style="width:${f}%"></i></span>`; };
    return `<div class="card relg" role="group" aria-label="關係圖">
      <div class="card-h"><h2>💞 關係圖</h2><span class="rg-sub">點頭像看牠的想法</span><button type="button" class="icon-btn" data-act="relToggle" data-fk="rg:close" aria-label="收起關係圖">✕</button></div>
      <div class="rg-map"><svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><defs><marker id="rgArrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z" fill="#e0739a"/></marker></defs>${lines}</svg>${nodes}</div>
      <div class="rg-legend" aria-hidden="true"><span><i class="c"></i>伴侶</span><span><i class="f"></i>好朋友</span><span><i class="k"></i>認識</span><span><i class="s"></i>偷偷喜歡</span><span><i class="d"></i>家人</span></div>
      <h3 class="rg-h">${esc(sel.name)}在想…</h3>
      <ul class="rg-list">${others.map(({ o, r }) => `<li>${avatar(o, 'sm')}<div class="rg-body"><span class="rg-who">${esc(o.name)}</span>${tag(o, r)}${meter(r)}<p class="rg-say">「${esc(thoughtOf(sel, o, r))}」</p></div></li>`).join('')}</ul>
    </div>`;
  }
  // ---- 明信片：放生的庫卡約 10 分鐘後寄回來（lib/postcard.js）----
  // 極簡：預設只有一行「📮 〇〇寄來一張明信片」，點開才看四格漫畫、內文、回信
  const comicCache = new Map();
  function comicOf(c) {
    if (comicCache.has(c.id)) return comicCache.get(c.id);
    let h = '';
    try {
      const tr = (x) => { const q = x && qById(x.id); return q ? q.traits : null; };
      h = window.PostcardComic && c.from.traits ? window.PostcardComic.html({
        from: c.from, lover: c.lover ? { name: c.lover.name, traits: tr(c.lover) } : null,
        friends: (c.friends || []).map((f) => ({ name: f.name, traits: tr(f) })), scene: c.scene || {}
      }) : '';
    } catch (e) { h = ''; }
    comicCache.set(c.id, h);
    return h;
  }
  function postcardHTML(c) {
    if (!(ui.pcOpen && ui.pcOpen.has(c.id))) {
      return `<button type="button" class="pc-line${c.read ? '' : ' unread'}" data-act="pcOpen" data-pc="${esc(c.id)}" data-fk="pc:open:${esc(c.id)}" aria-expanded="false">
        <span aria-hidden="true">📮</span> ${esc(c.from.name)}寄來一張明信片${c.read ? '' : '<span class="pc-new">新</span>'}<span class="pc-chev" aria-hidden="true">›</span></button>`;
    }
    const from = { id: 'pc-' + c.from.id, name: c.from.name, traits: c.from.traits };
    const to = qById(c.to), when = c.sentAt ? new Date(c.sentAt) : null;
    const t = when ? `${when.getMonth() + 1}/${when.getDate()} ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}` : '';
    return `<article class="postcard${c.read ? '' : ' unread'}" data-pc="${esc(c.id)}" aria-label="${esc(c.from.name)}寄來的明信片">
      <div class="pc-stamp">${from.traits ? avatar(from, 'md') : ''}<span class="pc-mark" aria-hidden="true">📮</span></div>
      <div class="pc-body"><div class="pc-meta">${esc(c.from.name)} → ${esc(to ? to.name : '大家')}<span class="pc-time">${esc(t)}</span>${c.read ? '' : '<span class="pc-new">新</span>'}</div>
      ${comicOf(c)}<p class="pc-text">${esc(c.text || '').split(String.fromCharCode(10)).join('<br>')}</p>${replyHTML(c)}
      <button type="button" class="link-btn pc-close" data-act="pcClose" data-pc="${esc(c.id)}" data-fk="pc:close:${esc(c.id)}">收起</button></div></article>`;
  }
  // 回信：寫幾句（可以不寫）→ 約 1 分鐘後禿鷹把牠帶回來
  function replyHTML(c) {
    const name = esc(c.from.name);
    if (c.returned || qById(c.from.id)) return `<p class="pc-state">✓ ${name}已經回來了</p>`;
    if (c.replied) return `<p class="pc-state">✉️ 已回信，${name}正在回來的路上…</p>`;
    if (ui.replying !== c.id) return `<div class="pc-actions"><button type="button" class="btn" data-act="pcReply" data-pc="${esc(c.id)}" data-fk="pc:reply:${esc(c.id)}">✉️ 回信</button></div>`;
    return `<div class="pc-reply"><label class="field-l" for="pcText">寫給${name}</label>
      <textarea id="pcText" class="text-in" rows="3" maxlength="200" placeholder="寫點什麼給${name}…（可以不寫）" data-fk="pc:text">${esc(ui.pcDraft || '')}</textarea>
      <div class="btns"><button type="button" class="btn primary" data-act="pcSend" data-pc="${esc(c.id)}" data-fk="pc:send">寄出，請牠回來</button>
      <button type="button" class="btn" data-act="pcCancel" data-fk="pc:cancel">取消</button></div></div>`;
  }
  async function sendReply(id) {
    const c = (S.postcards || []).find((x) => x.id === id); if (!c) return;
    const res = await api.replyPostcard({ id, text: ui.pcDraft || '' }).catch(() => ({ ok: false }));
    ui.replying = null; ui.pcDraft = '';
    if (res && res.ok) { c.replied = true; showToast(`信寄出了，${c.from.name}大約 1 分鐘後回來`); }
    else showToast((res && res.message) || '信沒有寄出去');
    render();
  }
  const postcardsHTML = (list) => list.map(postcardHTML).join('');
  function postcardsCardHTML() {
    const all = (S.postcards || []).slice().reverse();
    if (!all.length) return '';
    return `<div class="postcards" role="group" aria-label="明信片">${postcardsHTML(all.slice(0, 1))}</div>`;       // 「全部」只留最新一張（簡化）
  }
  // 畫出來的明信片＝讀過了（每張只送一次）
  const readSent = new Set();
  function markRead() {
    for (const el of document.querySelectorAll('.postcard.unread')) {
      const id = el.dataset.pc; if (!id || readSent.has(id)) continue;
      readSent.add(id); api.readPostcard && api.readPostcard({ id }).catch(() => {});
    }
  }
  // ---- 個性雷達圖：五個面向 0–100 ----
  const RADAR = [['activity', '活潑'], ['sociability', '親人'], ['boldness', '膽量'], ['curiosity', '好奇'], ['affection', '黏人']];
  const RADAR_KEYS = new Set(RADAR.map((x) => x[1]));
  function radarHTML(t) {
    const P = t && t.personality; if (!P) return '';
    const W = 260, H = 200, cx = W / 2, cy = 104, R = 70, n = RADAR.length;
    const pt = (i, k) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n; return [cx + Math.cos(a) * R * k, cy + Math.sin(a) * R * k]; };
    const poly = (k) => RADAR.map((_, i) => pt(i, k).map((v) => v.toFixed(1)).join(',')).join(' ');
    const val = (key) => Math.max(0, Math.min(1, Number(P[key]) || 0));
    const shape = RADAR.map(([key], i) => pt(i, val(key)).map((v) => v.toFixed(1)).join(',')).join(' ');
    const rings = [0.25, 0.5, 0.75, 1].map((k) => `<polygon points="${poly(k)}" class="rd-ring"/>`).join('');
    const axes = RADAR.map((_, i) => { const [x, y] = pt(i, 1); return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" class="rd-axis"/>`; }).join('');
    const labels = RADAR.map(([key, name], i) => {
      const [x, y] = pt(i, 1.24), anchor = Math.abs(x - cx) < 4 ? 'middle' : x > cx ? 'start' : 'end';
      return `<text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="${anchor}" class="rd-l">${name} <tspan class="rd-v">${Math.round(val(key) * 100)}</tspan></text>`;
    }).join('');
    const dots = RADAR.map(([key], i) => { const [x, y] = pt(i, val(key)); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" class="rd-dot"/>`; }).join('');
    const desc = RADAR.map(([key, name]) => `${name} ${Math.round(val(key) * 100)}`).join('、');
    return `<svg class="radar" viewBox="0 0 ${W} ${H}" role="img" aria-label="個性雷達圖：${desc}">${rings}${axes}<polygon points="${shape}" class="rd-shape"/>${dots}${labels}</svg>`;
  }
  // ---- 資訊卡：選了某隻（沒開 ⚙）時顯示牠的基本資料、個性、喜歡誰、和每一隻的好感度 ----
  function infoCardHTML(q) {
    const t = q.traits || {}, crushes = S.crushes || {};
    const rels = new Map(relationsOf(q.id).map((r) => [r.other, r]));
    const kin = (o) => o.mom === q.id || o.dad === q.id || q.mom === o.id || q.dad === o.id;
    const partner = relationsOf(q.id).find((r) => r.couple);
    const likes = crushes[q.id] ? qById(crushes[q.id]) : null;
    const likedBy = S.quokkas.filter((o) => o.id !== q.id && crushes[o.id] === q.id);
    const others = S.quokkas.filter((o) => o.id !== q.id && !isJoey(o))
      .map((o) => ({ o, r: rels.get(o.id) || { affinity: 0, love: 0 } }))
      .sort((x, y) => ((y.r.love || 0) + (y.r.affinity || 0)) - ((x.r.love || 0) + (x.r.affinity || 0)));
    const flirt = !partner && flirtWith(q.id) ? qById(flirtWith(q.id)) : null;
    // 同一件事只講一次：互相喜歡就一個「互相喜歡」，不要「偷偷喜歡」＋「喜歡牠」各一個
    const tag = (o, r) => {
      const isFlirt = !!flirt && flirt.id === o.id, iLike = !!likes && likes.id === o.id, likesMe = crushes[o.id] === q.id;
      return [r.couple && '<span class="itag heart">♥ 伴侶</span>', !r.couple && r.friend && '<span class="itag star">★ 好朋友</span>',
        !r.couple && isFlirt && '<span class="itag flirt">💗 曖昧中</span>',
        !r.couple && !isFlirt && iLike && likesMe && '<span class="itag crush">互相喜歡</span>',
        !r.couple && !isFlirt && iLike && !likesMe && '<span class="itag crush">偷偷喜歡</span>',
        !r.couple && !(iLike && !isFlirt) && likesMe && '<span class="itag crush">喜歡牠</span>',
        kin(o) && '<span class="itag">家人</span>'].filter(Boolean).join('');
    };
    const mutual = !!likes && likedBy.some((o) => o.id === likes.id);
    const alsoLiked = likedBy.filter((o) => !(likes && o.id === likes.id) && !(flirt && o.id === flirt.id));
    const likeLine = partner ? `和${esc(qName(partner.other))}是一對 ♥`
      : flirt ? `和${esc(flirt.name)}曖昧中 💗`
      : likes ? (mutual ? `和${esc(likes.name)}互相喜歡` : `偷偷喜歡${esc(likes.name)}`)
      : '還沒有特別喜歡誰';
    const open = !!ui.infoOpen;
    return `<div class="card info" role="group" aria-label="${esc(q.name)}的資訊">
      <div class="card-h">${avatar(q, 'md')}<h2>${esc(q.name)} <span class="sex ${sexCls(t)}" aria-label="${TR.sexName(t)}">${sexSym(t)}</span>${genderTag(q)}</h2>
        <span class="card-acts"><button type="button" class="link-btn" data-act="infoToggle" data-fk="i:toggle" aria-expanded="${open}" aria-controls="infoMore">${open ? '收起' : '更多資訊'}</button>
        ${relBtn()}<button type="button" class="pill-btn gear-btn" data-act="gear" data-fk="gear" aria-label="${esc(q.name)}：改名、飾品、換一隻、放生" title="改名、換飾品、換一隻、放生"><span aria-hidden="true">✎</span>改名・飾品</button></span></div>
      <p class="info-line">${esc(traitLine(t, ageMonths(q), true))}${genderShown(q) ? `・${TR.GENDER_SPECIAL.sym} ${TR.GENDER_SPECIAL.name}` : ''}</p>
      <p class="info-line">💕 ${likeLine}${!partner && alsoLiked.length ? `・${alsoLiked.map((o) => esc(o.name)).join('、')}喜歡牠` : ''}</p>
      ${open ? `<div id="infoMore">
        ${radarHTML(t)}
        <dl class="info-dl">${TR.describePersonality(t).filter(([k]) => !RADAR_KEYS.has(k)).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
        ${others.length ? `<h3 class="info-h">和大家的關係<span class="legend"><i class="lg f"></i>友情　<i class="lg l"></i>愛情</span></h3><ul class="aff-list">${others.map(({ o, r }) => {
          const f = Math.max(0, Math.min(100, Math.round(r.affinity || 0))), l = Math.max(0, Math.min(100, Math.round(r.love || 0)));
          const bar = (cls, v, label) => `<span class="aff-row"><span class="aff-k">${label}</span><span class="aff-bar ${cls}" role="img" aria-label="${label} ${v}／100"><i style="width:${v}%"></i></span><span class="aff-n">${v}</span></span>`;
          const loveRow = r.attracted ? bar('love', l, '愛情') : r.attracted === false ? '<span class="aff-row"><span class="aff-k">愛情</span><span class="aff-none">只是朋友</span></span>' : '';
          return `<li><div class="aff-who">${avatar(o, 'sm')}<span class="aff-name">${esc(o.name)} <span class="sex ${sexCls(o.traits)}" aria-label="${TR.sexName(o.traits)}">${sexSym(o.traits)}</span>${genderTag(o)}</span>${tag(o, r)}</div>${bar('friend', f, '友情')}${loveRow}</li>`;
        }).join('')}</ul>` : '<p class="note">只有牠一隻，還沒有可以互動的同伴。</p>'}
      </div>` : ''}
    </div>`;
  }
  function newCardHTML() {
    const a = ui.adding;
    return `<div class="card newq" role="group" aria-label="新增庫卡">
      <div class="card-h"><h2>新的庫卡</h2><button type="button" class="icon-btn" data-act="cancelNew" data-fk="n:close" aria-label="不新增了">✕</button></div>
      ${bigArt(a.traits)}
      <p class="newq-desc">${esc(traitLine(a.traits))}</p>
      <div class="center"><button type="button" class="btn" data-act="reroll" data-fk="n:reroll"><span class="sym" aria-hidden="true">↻</span> 換一隻</button></div>
      <label class="field-l" for="newName">幫牠取名字</label>
      <input type="text" id="newName" class="text-in" maxlength="${NAME_MAX}" value="${esc(a.name)}" placeholder="最多 ${NAME_MAX} 個字" data-fk="n:name" aria-describedby="newErr" autocomplete="off">
      <p class="err" id="newErr" role="alert">${esc(a.err || '')}</p>
      <button type="button" class="btn primary wide" data-act="create" data-fk="n:create">好了！</button>
    </div>`;
  }
  function regenBlock(q) {
    if (hasCouple(q.id)) return '有伴侶的庫卡不能換一隻（可以換飾品）';
    if (q.pregnancy) return '懷孕中不能換一隻（可以換飾品）';
    if (q.joey || joeysOf(q).length) return '正在帶小袋鼠，不能換一隻（可以換飾品）';
    if (q.mom || q.dad) return '牠是別隻生的，不能換一隻（可以換飾品）';
    return '';
  }
  function gearCardHTML(q) {
    const t = q.traits || {};
    const acc = t.accessory || { type: 'band', color: t.band };
    const def = TR.ACCESSORIES.find((x) => x.id === acc.type) || TR.ACCESSORIES[0];
    const why = regenBlock(q);
    const n = total(counts(q.id));
    const others = workers().filter((w) => w.id !== q.id);
    const lastOne = others.length === 0;
    let danger = '';
    const releasing = ui.gearMode === 'release';
    if (ui.gearMode === 'delete' || releasing) {
      // 放不下的（轉過去會超過每隻的上限）先標出來、不能選；主行程會再檢查一次
      const full = new Set(others.filter((o) => wouldOverflow(q.id, o.id)).map((o) => o.id));
      const firstOk = others.find((o) => !full.has(o.id));
      const pick = ui.xfer && (ui.xfer === 'delete' || others.some((o) => o.id === ui.xfer && !full.has(o.id))) ? ui.xfer : firstOk ? firstOk.id : 'delete';
      const verb = releasing ? '放生' : '刪除';
      // 伴侶、身邊的小袋鼠會受影響：先講清楚（懷孕另外再問主行程一次，以主行程為準）
      const mate = relationsOf(q.id).find((r) => r.couple), kids = joeysOf(q);
      const warns = [
        (q.pregnancy || ui.delWarn === 'pregnant') && `${esc(q.name)}懷孕中，${verb}後寶寶不會出生。`,
        mate && qById(mate.other) && `${esc(q.name)}和${esc(qName(mate.other))}是一對，${verb}後${esc(qName(mate.other))}會變回單身。`,
        kids.length && `${esc(q.name)}身邊帶著小袋鼠${kids.map((j) => esc(j.name)).join('、')}，${verb}後小袋鼠會交給爸爸，沒有爸爸就得提早自己生活。`
      ].filter(Boolean);
      danger = `<div class="confirm" role="group" aria-label="${verb}${esc(q.name)}">
        ${releasing ? `<p>要放生<b>${esc(q.name)}</b>嗎？會有一隻禿鷹飛過來，把牠帶回大自然。</p>` : ''}
        ${warns.map((w) => `<p class="warn">⚠ ${w}</p>`).join('')}
        ${n ? `<p><b>${esc(q.name)}</b>負責的 ${n} 件事要交給誰？</p>
          <div class="radio-list" role="radiogroup" aria-label="交給誰">
          <label class="radio"><input type="radio" name="xfer" value="delete"${pick === 'delete' ? ' checked' : ''}> 不交給誰，一起刪除</label>
          ${others.map((o) => `<label class="radio${full.has(o.id) ? ' is-full' : ''}"><input type="radio" name="xfer" value="${esc(o.id)}"${o.id === pick ? ' checked' : ''}${full.has(o.id) ? ' disabled' : ''}> ${avatar(o, 'sm')} ${esc(o.name)}${full.has(o.id) ? '（放不下了）' : ''}</label>`).join('')}</div>`
        : releasing ? '' : `<p>確定要刪除<b>${esc(q.name)}</b>嗎？</p>`}
        ${ui.gearMsg ? `<p class="err" role="alert">${esc(ui.gearMsg)}</p>` : ''}
        <p class="note">${releasing ? '放生後牠會離開桌面，過一陣子寄明信片回來；想牠的話，回信就可以請牠回來。' : '刪除庫卡不能復原。'}</p>
        <div class="btns"><button type="button" class="btn danger" data-act="delGo" data-fk="g:delGo">${releasing ? '放生牠' : '確定刪除'}</button>
        <button type="button" class="btn" data-act="gearCancel" data-fk="g:cancel">取消</button></div></div>`;
    } else if (ui.gearMode === 'regen') {
      danger = `<div class="confirm"><p>換成另一隻新的？名字和負責的事會留著，外型、個性會換掉，好感度歸零。</p>
        <div class="btns"><button type="button" class="btn primary" data-act="regenGo" data-fk="g:regenGo">換！</button>
        <button type="button" class="btn" data-act="gearCancel" data-fk="g:cancel">取消</button></div></div>`;
    } else {
      danger = `<div class="btns">
        <button type="button" class="btn" data-act="regenAsk" data-fk="g:regen"${why ? ' disabled aria-describedby="regenWhy"' : ''}><span class="sym" aria-hidden="true">↻</span> 換一隻</button>
        <button type="button" class="btn" data-act="releaseAsk" data-fk="g:release"${lastOne ? ' disabled aria-describedby="delWhy"' : ''}>放生</button>
</div>
        ${why ? `<p class="note" id="regenWhy">${esc(why)}</p>` : ''}
        ${lastOne ? '<p class="note" id="delWhy">至少要留 1 隻庫卡，最後一隻不能放生</p>' : ''}`;
    }
    return `<div class="card gear" role="group" aria-label="${esc(q.name)}：改名、飾品">
      <div class="card-h">${avatar(q, 'md')}<h2>${esc(q.name)}：改名・飾品</h2><button type="button" class="icon-btn" data-act="gear" data-fk="g:close" aria-label="收起">✕</button></div>
      <label class="field-l" for="gName">名字</label>
      <div class="inline"><input type="text" id="gName" class="text-in" maxlength="${NAME_MAX}" value="${esc(ui.nameDraft != null ? ui.nameDraft : q.name)}" data-fk="g:name" aria-describedby="gErr" autocomplete="off">
        <button type="button" class="btn" data-act="rename" data-fk="g:rename">改名</button></div>
      <p class="err" id="gErr" role="alert">${esc((ui.gearMode === 'delete' || ui.gearMode === 'release') ? '' : ui.gearMsg || '')}</p>
      <label class="field-l" for="gAcc">飾品</label>
      <div class="inline"><select id="gAcc" data-fk="g:acc">${TR.ACCESSORIES.map((a) => `<option value="${a.id}"${a.id === def.id ? ' selected' : ''}>${esc(TR.accessoryName({ type: a.id }))}</option>`).join('')}</select></div>
      <div class="swatches" role="radiogroup" aria-label="飾品顏色">${def.colors.map((c, i) =>
        `<button type="button" role="radio" class="swatch" style="--c:${esc(c)}" aria-checked="${c.toLowerCase() === String(acc.color || '').toLowerCase()}" aria-label="顏色 ${i + 1}" data-act="color" data-c="${esc(c)}" data-fk="g:c:${i}"></button>`).join('')}</div>
      <div class="danger-zone">${danger}</div>
    </div>`;
  }
  function joeyCardHTML(j) {
    const mom = qById(j.mom) || S.quokkas.find((q) => q.joey && q.joey.id === j.id);
    const phase = mom && mom.joey ? mom.joey.phaseMs || 0 : 0;
    const status = j.stage === 'pouch'
      ? `在${mom ? esc(mom.name) : '媽媽'}的育兒袋裡，約 ${Math.max(1, Math.ceil((POUCH_MS - phase) / 60000))} 分鐘後出來`
      : `跟在${mom ? esc(mom.name) : '媽媽'}身邊，約 ${Math.max(1, Math.ceil((POUCH_MS + FOLLOW_MS - phase) / 60000))} 分鐘後長大`;
    return `<div class="card joeyc" role="group" aria-label="小袋鼠${esc(j.name)}">
      <div class="card-h">${avatar(j, 'md')}<h2>小袋鼠 ${esc(j.name)}</h2></div>
      <p class="note">${status}。長大以後就可以交辦事情。</p>
      <label class="field-l" for="jName">幫牠取名字</label>
      <div class="inline"><input type="text" id="jName" class="text-in" maxlength="${NAME_MAX}" value="${esc(j.name)}" data-fk="j:name" aria-describedby="jErr" autocomplete="off">
      <button type="button" class="btn primary" data-act="nameBaby" data-fk="j:go">取名</button></div>
      <p class="err" id="jErr" role="alert">${esc(ui.gearMsg || '')}</p>
    </div>`;
  }

  // ---- 清單 ------------------------------------------------------------------
  const delBtn = (kind, it, label) => `<button type="button" class="del" data-act="del" data-fk="${kind}:${esc(it.id)}:del" aria-label="刪除${KIND_NAME[kind]}「${esc(label)}」" title="刪除">✕</button>`;
  const rowAttrs = (kind, it) => `data-kind="${kind}" data-id="${esc(it.id)}" draggable="${ui.editing === it.id ? 'false' : 'true'}"`;
  function ownerAv(it) { return ui.sel === 'all' ? avatar(qById(it.owner), 'sm own') : ''; }

  function taskRow(t) {
    const done = !!t.done;
    const editing = ui.editing === t.id;
    const body = editing
      ? `<input type="text" class="edit-in" maxlength="200" data-act-input="edit" data-fk="task:${esc(t.id)}:edit" aria-label="修改待辦內容，Enter 儲存、Esc 取消" value="${esc(ui.editDraft)}">`
      : `<button type="button" class="txt" data-act="edit" data-fk="task:${esc(t.id)}:txt" aria-label="修改「${esc(t.text)}」">${esc(t.text)}</button>`;
    return `<li class="row task${done ? ' is-done' : ''}" ${rowAttrs('task', t)}>
      <button type="button" class="check" role="checkbox" aria-checked="${done}" data-act="toggle" data-fk="task:${esc(t.id)}:chk" aria-label="${done ? '取消完成' : '完成'}「${esc(t.text)}」"><span aria-hidden="true">✓</span></button>
      ${ownerAv(t)}${body}${delBtn('task', t, t.text)}</li>`;
  }
  function reminderRow(r) {
    // 響鈴中的一次性提醒：主行程已經把 enabled 設成 false（響過了），但還在響，開關要顯示「開著」
    const ringing = isRinging(r), missed = !ringing && isMissed(r), bad = !ruleOk(r.rule), on = (ringing || r.enabled !== false) && !bad;
    const tags = bad ? ['<span class="tag tag-miss" title="時間或日期有誤，這個提醒不會響">資料有誤</span>'] : [`<span class="tag">${esc(ruleTag(r.rule))}</span>`];
    if (missed) tags.push(`<span class="tag tag-miss" title="${esc('報告錯過的時間：' + hm(r.missedAt))}">錯過</span>`);
    if (!ringing && r.snoozeUntil && new Date(r.snoozeUntil).getTime() > Date.now()) tags.push(`<span class="tag tag-soft">貪睡到 ${esc(hm(r.snoozeUntil))}</span>`);
    return `<li class="row rem${ringing ? ' is-ringing' : ''}${missed ? ' is-missed' : ''}${on ? '' : ' is-off'}" ${rowAttrs('reminder', r)}>
      ${ownerAv(r)}<span class="when">${bad ? '--:--' : esc(ruleTime(r.rule))}</span>
      <div class="rbody"><div class="rtext" title="${esc(r.text)}">${esc(r.text)}</div><div class="tags">${tags.join('')}</div></div>
      <button type="button" class="switch" role="switch" aria-checked="${on}"${bad ? ' disabled' : ''} data-act="remOn" data-fk="reminder:${esc(r.id)}:on" aria-label="提醒「${esc(r.text)}」${on ? '開著' : '關著'}"><span></span></button>
      ${delBtn('reminder', r, r.text)}
      ${ringing ? `<div class="ring"><span class="ring-l"><span class="bell" aria-hidden="true">🔔</span> 響鈴中</span>
        <button type="button" class="btn sm primary" data-act="ack" data-fk="reminder:${esc(r.id)}:ack" aria-label="知道了：${esc(r.text)}">知道了</button>
        <button type="button" class="btn sm" data-act="snooze" data-fk="reminder:${esc(r.id)}:snz" aria-label="5 分鐘後再提醒：${esc(r.text)}">5 分後</button></div>` : ''}
      ${missed ? `<div class="ring miss-row"><span class="ring-l">錯過了這次提醒</span>
        <button type="button" class="btn sm primary" data-act="ackMissed" data-fk="reminder:${esc(r.id)}:ackm" aria-label="知道了，清掉錯過標記：${esc(r.text)}">知道了</button></div>` : ''}</li>`;
  }
  function fmtPrice(p) {
    if (p == null || !isFinite(p)) return '—';
    return Number(p).toLocaleString('zh-TW', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function stockInner(s) {
    const q = (S.quotes || {})[s.symbol] || {};
    const name = s.name || q.name || s.symbol;
    const pct = q.pct;
    const dir = pct == null || !isFinite(pct) || Math.abs(pct) < 0.005 ? 'flat' : pct > 0 ? 'up' : 'down';
    const arrow = dir === 'up' ? '▲' : dir === 'down' ? '▼' : '－';
    const pctText = pct == null || !isFinite(pct) ? '—' : `${arrow} ${Math.abs(pct).toFixed(2)}%`;
    const dirName = dir === 'up' ? '漲' : dir === 'down' ? '跌' : '平盤';
    const noQuote = q.price == null || !isFinite(q.price);             // 第一次就抓不到（或還在抓）：不能說成「平盤」
    const status = q.stale ? `<span class="s-stale">暫停更新${q.time ? `・最後 ${esc(hm(q.time))}` : ''}</span>`
      : noQuote ? '<span class="s-wait">還沒拿到報價</span>' : `<span class="s-pct">${esc(pctText)}</span>`;
    const sr = noQuote ? `${name}，${q.stale ? '暫停更新，' : ''}還沒拿到報價`
      : `${name} ${fmtPrice(q.price)}，${q.stale ? '暫停更新' : `${dirName} ${pct != null && isFinite(pct) ? Math.abs(pct).toFixed(2) + '%' : ''}`}`;
    return {
      cls: `stock ${q.stale ? 'is-stale' : noQuote ? 'is-wait' : dir}`,
      html: `${ownerAv(s)}<span class="s-name" title="${esc(name)}（${esc(s.symbol)}${s.market === 'us' ? '・美股' : ''}）・點一下聽解說">${esc(name)}</span>
        <span class="s-price"${noQuote ? ' aria-hidden="true"' : ''}>${noQuote ? '' : esc(fmtPrice(q.price))}</span>${status}${delBtn('stock', s, name)}
        <span class="sr-only">${esc(sr)}</span>`
    };
  }
  function stockCard(s) {
    const x = stockInner(s);
    return `<li class="${x.cls}" ${rowAttrs('stock', s)} data-sym="${esc(s.symbol)}" tabindex="0" role="button" title="點一下聽解說" aria-label="${esc(s.name || s.symbol)}，按下聽解說">${x.html}</li>`;
  }
  // 技術指標解說：負責的庫卡用牠的個性講這檔股票今天發生了什麼
  function reportBox() {
    const r = ui.report; if (!r) return '';
    if (r.loading) return `<div class="report" role="status">${esc(r.name)}：我看一下線圖…</div>`;
    if (!r.ok) return `<div class="report">${esc(r.message || '暫時算不出來')}</div>`;
    return `<div class="report" aria-live="polite">
      <div class="report-h"><b>${esc(r.by || '庫卡')}說：</b><button type="button" class="icon-btn" data-act="closeReport" data-fk="report:close" aria-label="收起解說">✕</button></div>
      <p class="report-head">${esc(r.report.headline)}</p>
      <ul class="report-lines">${r.report.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      <p class="report-tags">${r.report.tags.map((t) => `<span class="pill">${esc(t)}</span>`).join('')}</p></div>`;   // 術語數字不列；免責聲明只留股票區那一行
  }
  async function openReport(li) {
    const id = li.dataset.id, sym = li.dataset.sym;
    const st = (S.stocks || []).find((x) => x.id === id || x.symbol === sym);
    ui.report = { loading: true, name: (st && st.name) || sym };
    renderLists();
    let res; try { res = await api.stockReport({ id, symbol: sym }); } catch (e) { res = { ok: false }; }
    ui.report = res || { ok: false };
    renderLists();
  }
  // 資料夾：狀態＋最近的變動清單（規格 4.3）。變動只存在主行程記憶體，程式重開後從頭記
  const FC_KIND = { add: '新增', change: '修改', unlink: '刪除', addDir: '新資料夾', unlinkDir: '刪資料夾' };
  function changeSummary(list) {
    const at = list[0].at, batch = list.filter((x) => x.at === at);
    const files = batch.filter((x) => !/Dir$/.test(x.kind)).length, dirs = batch.length - files;
    return `${hm(at)} ${[files && `${files} 個檔案`, dirs && `${dirs} 個資料夾`].filter(Boolean).join('、')}變了`;
  }
  // 捷徑：像桌面一樣的圖示格子（圖示由主行程給：.lnk 用指向的程式圖示），路徑放在滑過去的提示；點一下打開
  const FOLDER_SVG = '<svg width="34" height="28" viewBox="0 0 36 30" aria-hidden="true"><path d="M2 5.5a2 2 0 0 1 2-2h9.5l3 3H32a2 2 0 0 1 2 2V26a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" fill="#e9a92e"/><path d="M2 11a2 2 0 0 1 2-2h28a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z" fill="#ffcf5a"/></svg>';
  let iconAsk = 0;
  function loadIcons() {
    const need = (S.folders || []).some((f) => !(ui.icons || {})[f.id]);
    if (!need || Date.now() - iconAsk < 3000 || !api.shortcutIcons) return;
    iconAsk = Date.now();
    api.shortcutIcons().then((m) => { ui.icons = { ...(ui.icons || {}), ...(m || {}) }; renderLists(); }).catch(() => {});
  }
  function folderRow(f) {
    const info = (ui.icons || {})[f.id] || {};
    const base = info.name || (String(f.path).split(/[\\/]/).filter(Boolean).pop() || f.path).replace(/\.lnk$/i, '');
    const dir = info.dir != null ? info.dir : !f.file;
    const ico = dir ? FOLDER_SVG : info.icon ? `<img src="${esc(info.icon)}" alt="">` : '<span class="f-doc">📄</span>';
    return `<li class="tile folder${info.missing ? ' missing' : ''}" ${rowAttrs('folder', f)} title="${esc(f.path)}${info.missing ? '（找不到）' : ''}">
      <button type="button" class="tile-b" data-act="openSc" data-id="${esc(f.id)}" data-fk="folder:${esc(f.id)}:open" aria-label="${info.missing ? '找不到' : '打開'}「${esc(base)}」"><span class="tile-ic">${ico}</span><span class="tile-n">${esc(base)}</span>${info.missing ? '<span class="tile-miss">找不到</span>' : ''}</button>
      ${ownerAv(f)}${delBtn('folder', f, f.path)}</li>`;
  }
  // 點捷徑：標成「找不到」的先再確認一次（可能隨身碟插回來了）；真的不在就跳提示條，不要點了沒反應
  async function openShortcut(id) {
    const f = findItem('folder', id); if (!f || !api.openShortcut) return;
    if (((ui.icons || {})[id] || {}).missing && api.shortcutIcons) {
      const m = await api.shortcutIcons().catch(() => null);
      if (m) { ui.icons = { ...(ui.icons || {}), ...m }; keepFocus(renderLists); }
      if (((ui.icons || {})[id] || {}).missing) {
        const base = (String(f.path).split(/[\\/]/).filter(Boolean).pop() || f.path).replace(/\.lnk$/i, '');
        showToast(`找不到「${base}」，可能被移走、改名或刪掉了（按右鍵可以從捷徑移除）`);
        return;
      }
    }
    api.openShortcut(id);
  }
  function section(kind, title, count, inner, extra) {
    return `<section class="sec sec-${kind}" aria-label="${title}">
      <div class="sec-h"><h2>${title}</h2>${extra || ''}</div>${inner}</section>`;
  }
  function renderLists() {
    const el = $('lists');
    const sel = qById(ui.sel);
    if (ui.adding || ui.globalOpen || (sel && isJoey(sel))) { el.innerHTML = ''; el.hidden = true; return; }
    el.hidden = false;
    const owner = ui.sel;
    const out = [];
    // 待辦
    const tasks = itemsOf('task', owner);
    const active = tasks.filter((t) => !t.done || ui.justDone.has(t.id)).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
    const done = tasks.filter((t) => t.done && !ui.justDone.has(t.id)).sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || '')));
    if (active.length || done.length) {
      const doneBox = done.length ? `<details class="done-box"${ui.doneOpen ? ' open' : ''}><summary data-fk="doneSum">已完成（${done.length}）</summary>${ui.doneOpen ? `<ul class="list">${done.slice(0, 50).map(taskRow).join('')}</ul>${done.length > 50 ? `<p class="note">只顯示最近 50 筆</p>` : ''}` : ''}</details>` : '';
      out.push(section('task', '待辦', active.filter((t) => !t.done).length, `<ul class="list">${active.map(taskRow).join('')}</ul>${doneBox}`));
    }
    // 提醒：響鈴中、錯過的排最上面
    const rems = itemsOf('reminder', owner).map((r) => ({ r, ring: isRinging(r), miss: isMissed(r), at: scheduledAt(r) }));
    if (rems.length) {
      // 剛切換開關的那一列先照原本的位置排（等換頁或面板重新打開再歸位）
      const off = (r) => (ui.remHold.has(r.id) ? ui.remHold.get(r.id) : r.enabled === false) || !ruleOk(r.rule);
      rems.sort((a, b) => (b.ring - a.ring) || (b.miss - a.miss) || (off(a.r) - off(b.r)) || (a.at - b.at));
      out.push(section('reminder', '提醒', rems.length, `<ul class="list">${rems.map((x) => reminderRow(x.r)).join('')}</ul>`));
    }
    // 股票
    const stocks = itemsOf('stock', owner);
    if (stocks.length) out.push(section('stock', '股票', stocks.length, `<ul class="stocks">${stocks.map(stockCard).join('')}</ul><p class="tip">僅供參考，不是投資建議</p>${reportBox()}`));
    // 資料夾
    const folders = itemsOf('folder', owner);
    const addFolder = `<button type="button" class="link-btn" data-act="pickFolder" data-fk="pickFolder" aria-label="把資料夾放進捷徑">＋ 資料夾</button><button type="button" class="link-btn" data-act="pickFile" data-fk="pickFile" aria-label="把檔案放進捷徑">＋ 檔案</button>`;
    if (folders.length) { loadIcons(); out.push(section('folder', '捷徑', folders.length, `<ul class="tiles">${folders.map(folderRow).join('')}</ul>`, `<span class="sec-acts">${addFolder}</span>`)); }
    if (!out.length) {
      const who = qName(targetOwner());
      out.push(`<div class="empty"><p>${owner === 'all' ? '還沒有事情' : `${esc(who)}還沒有事`}，在上面打一件交給${esc(who)}</p><p class="sc-add"><span class="sc-add-l">桌面捷徑：</span>${addFolder}</p></div>`);
    } else if (!folders.length) {
      out.push(`<div class="more-row sc-add"><span class="sc-add-l">桌面捷徑：</span>${addFolder}</div>`);
    }
    el.innerHTML = out.join('');
    if (ui.editing) {
      const inp = el.querySelector('.edit-in');
      if (inp && document.activeElement !== inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    }
  }
  // 股價跳動：只更新那幾張小卡，不重畫整頁
  function patchStock(symbol) {
    document.querySelectorAll(`.stock[data-sym="${CSS.escape(symbol)}"]`).forEach((li) => {
      const s = S.stocks.find((x) => x.id === li.dataset.id);
      if (!s) return;
      const x = stockInner(s);
      const had = document.activeElement && li.contains(document.activeElement);
      li.className = x.cls; li.innerHTML = x.html;
      if (had) { const b = li.querySelector('.del'); if (b) b.focus(); }
    });
  }

  // ---- 底部 ------------------------------------------------------------------
  // 道具欄（和「陪我玩」同一排）：玫瑰、點心；數字是剩幾個（會慢慢補）。給這一隻 → 牠拿去送給別隻
  const GIFT_UI = [['rose', '🌹', '玫瑰', '送給喜歡的人'], ['snack', '🍪', '點心', '分給好朋友']];
  function giftCount(k) {
    const it = (S.items || {})[k]; if (!it) return 0;
    if (it.next && Date.now() >= it.next) return Math.min(it.max, it.n + 1 + Math.floor((Date.now() - it.next) / (it.every || 1)));
    return it.n;
  }
  function giftsHTML(target, tName) {
    const off = !target || isJoey(target) || workers().length < 2;
    return GIFT_UI.map(([k, icon, name, what]) => {
      const n = giftCount(k), dis = off || !n;
      return `<button type="button" class="bag-it gift" data-act="gift" data-i="${k}" data-item="${k}" data-fk="gift:${k}"${dis ? ' disabled' : ''} aria-label="${name}（剩 ${n} 個）：點一下給${esc(tName)}，讓牠${what}；也可以拖到桌面上的庫卡身上" title="${name}：拖到桌面上的庫卡身上，牠會拿去${what}（剩 ${n} 個${n ? '' : '，等一下會補'}）"><span aria-hidden="true">${icon}</span><span class="gift-n" aria-hidden="true">${n}</span></button>`;
    }).join('');
  }
  // 道具包：按住一格往外拖 → 道具離開面板、跟著游標到桌面（舞台畫），放開時主行程看放在哪
  let bagDrag = null, bagJustDragged = 0;
  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.bag-it'); if (!b || b.disabled || e.button !== 0) return;
    bagDrag = { b, item: b.dataset.item, x: e.clientX, y: e.clientY, id: e.pointerId, out: false };
    try { b.setPointerCapture(e.pointerId); } catch (err) { /* 沒抓到也沒關係，只是拖出面板後收不到放開 */ }
  });
  document.addEventListener('pointermove', (e) => {
    const d = bagDrag; if (!d || e.pointerId !== d.id) return;
    if (!d.out && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) { d.out = true; d.b.classList.add('lift'); document.body.classList.add('bag-dragging'); api.itemGrab(d.item); }
  });
  const bagEnd = (e, cancel) => {
    const d = bagDrag; if (!d || (e && e.pointerId !== d.id)) return;
    bagDrag = null; d.b.classList.remove('lift'); document.body.classList.remove('bag-dragging');
    if (d.out) { bagJustDragged = Date.now(); api.itemRelease(cancel); }
    render();
  };
  document.addEventListener('pointerup', (e) => bagEnd(e, false));
  document.addEventListener('pointercancel', (e) => bagEnd(e, true));
  document.addEventListener('click', (e) => { if (Date.now() - bagJustDragged < 400 && e.target.closest('.bag-it')) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  function giveGift(item) {
    const q = qById(ui.sel) && !isJoey(qById(ui.sel)) ? qById(ui.sel) : workers()[0];
    if (!q) return;
    api.itemOffer({ qid: q.id, item });
    showToast(`${GIFT_UI.find((g) => g[0] === item)[2]}交給${q.name}了，牠會先拿在手上，之後自己決定要怎麼用`);
  }
  const relBtn = () => (S.quokkas.length < 2 ? '' : `<button type="button" class="pill-btn rel-btn${ui.relOpen ? ' on' : ''}" data-act="relToggle" data-fk="relbtn" aria-expanded="${!!ui.relOpen}" title="大家之間的關係和想法"><span aria-hidden="true">💞</span>關係圖</button>`);
  function renderFooter() {
    const q = qById(ui.sel);
    const line = $('ownerLine');
    if (ui.globalOpen || ui.adding) line.innerHTML = '';
    else if (q && !isJoey(q)) {
      const c = counts(q.id);
      const parts = [['待辦', c.task], ['提醒', c.reminder], ['股票', c.stock], ['捷徑', c.folder]].filter((x) => x[1]).map((x) => `${x[0]} ${x[1]}`);
      const arch = archetypeName(q.traits);
      const preg = q.pregnancy ? `｜懷孕中，約 ${Math.max(1, Math.ceil((PREGNANCY_MS - (q.pregnancy.gestationMs || 0)) / 60000))} 分鐘後出生` : '';
      line.innerHTML = `<span class="ol-text">${esc(q.name)}盯著：${parts.length ? esc(parts.join('、')) : '還沒有事'}${arch ? `<span class="sep">｜</span><span class="nowrap">個性：${esc(arch)}</span>` : ''}${esc(preg)}</span>
        ${relBtn()}<button type="button" class="pill-btn gear-btn${ui.gear ? ' on' : ''}" data-act="gear" data-fk="gear" aria-expanded="${ui.gear}" aria-label="${esc(q.name)}的設定：改名、飾品、重新生成、刪除" title="改名、飾品、重新生成、放生"><span aria-hidden="true">⚙</span>設定</button>`;
    } else if (!q) {
      const n = S.tasks.filter((t) => !t.archivedAt && !t.done).length + S.reminders.length + S.stocks.length + S.folders.length;
      line.innerHTML = `<span class="ol-text">${workers().length} 隻庫卡・一共盯著 ${n} 件事<span class="sep">｜</span>交給：${esc(qName(targetOwnerForAll()))}</span>${relBtn()}`;
    } else line.innerHTML = '';
    const target = q || workers()[0];
    const tName = target ? target.name : '庫卡';
    line.innerHTML = ''; line.hidden = true;                                       // 「○○盯著…」那一行拿掉（簡化）
    $('playRow').hidden = true;                                                      // 道具搬到桌面上的道具籃了
    if (!bagDrag) $('playRow').innerHTML = `<div class="bag" role="group" aria-label="道具包：拖到桌面上的庫卡身上，或點一下給${esc(tName)}">${PLAYS.map((p) =>
      `<button type="button" class="bag-it" data-act="play" data-a="${p.id}" data-item="${p.id}" data-fk="play:${p.id}" aria-label="${p.name}：點一下叫${esc(tName)}${p.name === '吃葉子' ? '吃葉子' : '打' + p.name}；也可以拖到桌面上的庫卡身上" title="${p.name}：拖到桌面上的庫卡身上，或放在空地讓牠們去撿"><span aria-hidden="true">${p.icon}</span></button>`).join('')}${giftsHTML(target, tName)}</div>`;
    const hasStocks = !ui.adding && !ui.globalOpen && itemsOf('stock', ui.sel).length > 0 && !(q && isJoey(q));
    $('disclaimer').hidden = true;                                                    // 改成股票區塊底下的一小行
    $('footer').hidden = true;                                                        // 裡面的東西都搬走了：整條頁尾（和分隔線）不顯示
  }

  // ---------------------------------------------------------------------------
  // 動作
  // ---------------------------------------------------------------------------
  function select(qid) {
    if (qid !== 'all' && !qById(qid)) qid = 'all';
    flushRename();
    const changed = ui.sel !== qid;
    ui.sel = qid; ui.adding = null; ui.globalOpen = false; ui.editing = null;
    if (qid !== 'all') ui.recent = [qid].concat(ui.recent.filter((x) => x !== qid)).slice(0, 100);
    const fromMore = ui.moreOpen; ui.moreOpen = false;
    if (changed) { ui.gear = false; ui.gearMode = null; ui.gearMsg = null; ui.forceType = null; ui.msg = null; ui.remHold.clear(); ui.report = null; }   // 股票解說是上一隻講的，換一隻看就收起來
    render();
    if (fromMore) { const c = document.querySelector(`[data-fk="chip:${CSS.escape(qid)}"]`); if (c) { c.focus({ preventScroll: true }); c.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } }
    if (changed && api.setSettings) api.setSettings({ panelOwner: qid }).catch(() => {});
  }
  function findItem(kind, id) { return (S[LIST_OF[kind]] || []).find((x) => x.id === id); }
  function itemLabel(kind, it) { return kind === 'stock' ? (it.name || it.symbol) : kind === 'folder' ? it.path : it.text; }

  async function toggleTask(id) {
    const t = findItem('task', id); if (!t) return;
    const done = !t.done;
    t.done = done; t.doneAt = done ? new Date().toISOString() : null;      // 先畫出來
    clearTimeout(ui.justDone.get(id)); ui.justDone.delete(id);
    if (done) ui.justDone.set(id, setTimeout(() => { ui.justDone.delete(id); keepFocus(renderLists); }, DONE_LINGER_MS));
    render();
    await api.updateItem({ kind: 'task', id, patch: { done } });
  }
  let toastTimer = null, lastDelAt = 0;
  async function removeItem(kind, id) {
    const it = findItem(kind, id); if (!it) return;
    const k = keyOf(kind, id);
    ui.hidden.add(k);
    // 焦點移到下一個項目，避免掉到頁首
    const row = document.querySelector(`[data-kind="${kind}"][data-id="${CSS.escape(id)}"]`);
    const next = row && (row.nextElementSibling || row.previousElementSibling);
    render();
    if (next) { const b = document.querySelector(`[data-kind="${next.dataset.kind}"][data-id="${CSS.escape(next.dataset.id || '')}"] button`); if (b) b.focus(); }
    let res;
    try { res = await api.removeItem({ kind, id }); } catch (e) { res = { ok: false }; }
    if (!res || !res.ok) { ui.hidden.delete(k); render(); showToast(`沒有刪掉「${itemLabel(kind, it)}」，請再試一次`); return; }
    setTimeout(() => ui.hidden.delete(k), UNDO_MS + 2000);
    if (!res.undoToken) { showToast(`已刪除${KIND_NAME[kind]}「${itemLabel(kind, it)}」`); return; }
    // 連續刪好幾項：提示條累計，按一次「復原」全部還原。主行程每一筆只保留 5 秒，過期的就從累計裡拿掉
    const u = { k, token: res.undoToken, text: `已刪除${KIND_NAME[kind]}「${itemLabel(kind, it)}」` };
    undoList.push(u);
    clearTimeout(undoExpire); undoExpire = setTimeout(() => { undoList.length = 0; }, UNDO_MS - 200);   // 和主行程一樣：最後一次刪除後才一起到期
    undoToast(true);
  }
  const undoList = []; let undoExpire = 0;
  function undoToast(fresh) {
    if (!undoList.length) return;
    const text = undoList.length > 1 ? `已刪除 ${undoList.length} 項` : undoList[0].text;
    showToast(text, undoAll, !fresh);
  }
  async function undoAll() {
    const list = undoList.splice(0).reverse();                 // 後刪的先還原，位置才會對
    let lost = 0;
    for (const u of list) {
      const r = await api.undo(u.token).catch(() => null);
      if (r && r.ok) ui.hidden.delete(u.k); else lost++;
    }
    render();
    if (lost) showToast(`有 ${lost} 項超過 5 秒，來不及復原`);
  }
  function showToast(text, onUndo, keepTimer) {
    const el = $('toast');
    if (!onUndo) undoList.length = 0;                          // 換成別的提示：之前的復原機會就結束了
    if (keepTimer && !el.hidden) { const t = el.querySelector('.toast-t'); if (t) { t.textContent = text; return; } }
    clearTimeout(toastTimer);
    el.innerHTML = `<span class="toast-t">${esc(text)}</span>${onUndo ? '<button type="button" class="btn sm" id="undoBtn">復原</button>' : ''}`;
    el.hidden = false;
    if (onUndo) $('undoBtn').addEventListener('click', () => { clearTimeout(toastTimer); el.hidden = true; onUndo(); });
    toastTimer = setTimeout(() => { el.hidden = true; }, UNDO_MS);
  }
  function startEdit(id) {
    const t = findItem('task', id); if (!t) return;
    ui.editing = id; ui.editDraft = t.text;
    renderLists();
  }
  async function finishEdit(save) {
    const id = ui.editing; if (!id) return;
    const t = findItem('task', id);
    const text = ui.editDraft.trim();
    ui.editing = null;
    if (save && t && text && text !== t.text) {
      t.text = text;
      api.updateItem({ kind: 'task', id, patch: { text } });
    }
    keepFocus(renderLists);
    const b = document.querySelector(`[data-fk="task:${CSS.escape(id)}:txt"]`);
    if (b) b.focus();
  }
  async function reassign(kind, id, owner) {
    const it = findItem(kind, id);
    if (!it || it.owner === owner) return;
    const from = it.owner;
    it.owner = owner;                                      // 先畫出來
    render();
    let res;
    try { res = await api.reassign({ kind, id, owner }); } catch (e) { res = { ok: false }; }
    if (res && res.ok === false) { it.owner = from; render(); showToast(res.message || '沒有換成功，請再試一次'); return; }
    showToast(`已把「${itemLabel(kind, it)}」交給${qName(owner)}`);
  }

  // ---- 新增庫卡 ----
  function openNew() {
    flushRename();
    ui.adding = { traits: TR.generate(), name: '', err: '' };
    ui.globalOpen = false; ui.gear = false;
    render();
    const n = $('newName'); if (n) n.focus();
  }
  async function createQuokka() {
    const a = ui.adding; if (!a) return;
    const name = ($('newName') ? $('newName').value : a.name).trim();
    a.name = name;
    a.err = nameError(name);
    if (a.err) { render(); $('newName').focus(); return; }
    let res;
    try { res = await api.createQuokka({ name, traits: a.traits }); } catch (e) { res = { ok: false, message: '沒有新增成功，請再試一次' }; }
    if (!res || !res.ok) { a.err = (res && res.message) || '沒有新增成功，請再試一次'; render(); return; }
    ui.adding = null;
    const created = (res.qid && qById(res.qid)) || S.quokkas.find((q) => normName(q.name) === normName(name));
    pendingSelectName = created ? null : name;
    select(created ? created.id : ui.sel);
    $('addInput').focus();
  }
  let pendingSelectName = null;           // 主行程的快照比回覆晚到時，等快照到了再切過去

  // ---- 改名・飾品（每隻）----
  async function doRename() {
    const q = qById(ui.sel); if (!q) return;
    const name = $('gName').value.trim();
    const err = nameError(name, q.id);
    if (err) { ui.gearMsg = err; render(); $('gName').focus(); return; }
    if (name === q.name) { ui.nameDraft = null; return; }
    const res = await api.renameQuokka({ qid: q.id, name }).catch(() => ({ ok: false }));
    ui.gearMsg = res && res.ok ? null : (res && res.message) || '沒有改成功，請再試一次';
    if (res && res.ok) { q.name = name; ui.nameDraft = null; showToast(`改好了，現在叫「${name}」`); }
    render();
  }
  // 改名欄打了字、沒按「改名」就關掉（收起、換一隻看、Esc…）：名字沒問題就直接存，有問題就說為什麼沒改
  window.addEventListener('beforeunload', () => { try { flushRename(); } catch (e) { /* 關視窗時存不到就算了 */ } });   // 按視窗的 ✕ 關掉也要存
  function flushRename() {
    const q = qById(ui.sel), draft = ui.nameDraft;
    ui.nameDraft = null;
    if (!ui.gear || !q || draft == null) return;
    const name = draft.trim();
    if (!name || name === q.name) return;
    const err = nameError(name, q.id);
    if (err) { showToast(`名字沒有改：${err}`); return; }
    api.renameQuokka({ qid: q.id, name }).catch(() => ({ ok: false })).then((res) => {
      if (res && res.ok) { q.name = name; showToast(`改好了，現在叫「${name}」`); render(); }
      else showToast(`名字沒有改：${(res && res.message) || '請再試一次'}`);
    });
  }
  async function doAccessory(type, color) {
    const q = qById(ui.sel); if (!q) return;
    const cur = (q.traits && q.traits.accessory) || {};
    const def = TR.ACCESSORIES.find((x) => x.id === type);
    if (!def) return;
    const acc = { type, color: color || (def.colors.includes(cur.color) ? cur.color : def.colors[0]) };
    // 第二件飾品：部位不衝突才保留
    if (cur.extra) {
      const ex = TR.ACCESSORIES.find((x) => x.id === cur.extra.type);
      if (ex && ex.slot !== def.slot && !((def.slot === 'head' || def.slot === 'ear') && (ex.slot === 'head' || ex.slot === 'ear'))) acc.extra = cur.extra;
    }
    q.traits = { ...q.traits, accessory: acc };               // 先畫出來
    render();
    const res = await api.setAccessory({ qid: q.id, accessory: acc }).catch(() => ({ ok: false }));
    if (res && res.ok === false) { ui.gearMsg = res.message || '沒有換成功，請再試一次'; render(); }
  }
  async function doRegen() {
    const q = qById(ui.sel); if (!q) return;
    const res = await api.regenerateQuokka({ qid: q.id }).catch(() => ({ ok: false }));
    ui.gearMode = null;
    ui.gearMsg = res && res.ok ? null : (res && res.message) || '沒有換成功';
    render();
  }
  async function doDelete() {
    const q = qById(ui.sel); if (!q) return;
    const pick = document.querySelector('input[name="xfer"]:checked');
    const transferTo = pick ? pick.value : 'delete';
    const release = ui.gearMode === 'release';
    const res = await api.deleteQuokka({ qid: q.id, transferTo, release }).catch(() => ({ ok: false }));
    // 新主人放不下（超過上限）：留在確認畫面，讓使用者選別隻或「一起刪除」
    if (res && res.full) { ui.gearMsg = res.message; render(); const r = document.querySelector('input[name="xfer"]:checked'); if (r) r.focus(); return; }
    if (!res || !res.ok) { ui.gearMsg = (res && res.message) || (release ? '沒有放生成功' : '沒有刪除成功'); ui.gearMode = null; render(); return; }
    const name = q.name;
    ui.gear = false; ui.gearMode = null; ui.nameDraft = null;
    select(transferTo !== 'delete' && qById(transferTo) ? transferTo : 'all');
    showToast(release ? `${name}被禿鷹帶回大自然了，祝牠過得好 🦅` : `已刪除${name}`);
  }
  async function doNameBaby() {
    const j = qById(ui.sel); if (!j) return;
    const name = $('jName').value.trim();
    const err = nameError(name, j.id);
    if (err) { ui.gearMsg = err; render(); $('jName').focus(); return; }
    const res = await api.nameBaby({ qid: j.id, name }).catch(() => ({ ok: false }));
    ui.gearMsg = res && res.ok ? null : (res && res.message) || '沒有取名成功';
    if (res && res.ok) { j.name = name; showToast(`歡迎${name}！`); }
    render();
  }

  // 確認區的按鈕要看得到（小視窗時確認區比畫面高：把按鈕那一排捲進來）
  function showConfirm() {
    const c = document.querySelector('.confirm'); if (!c) return;
    c.scrollIntoView({ block: 'nearest' });
    const b = c.querySelector('.btns'); if (b) b.scrollIntoView({ block: 'nearest' });
  }

  // ---- 右鍵選單「交給…」----
  function openMenu(kind, id, x, y) {
    const it = findItem(kind, id); if (!it) return;
    const list = workers().filter((q) => q.id !== it.owner);
    if (!list.length && kind !== 'folder') return;
    ui.menu = { kind, id, returnFocus: document.activeElement };
    const m = $('menu');
    const search = list.length > 6 ? '<input type="text" class="menu-search" placeholder="找名字…" aria-label="找名字">' : '';
    // 捷徑：上面先放常用動作
    const acts = kind === 'folder' ? `<div class="menu-acts">${[['open', '📂', '打開'], ['reveal', '🔍', '在檔案總管中顯示'], ['copy', '📋', '複製路徑'], ['remove', '🗑', '從捷徑移除']].map(([a, i, t]) =>
      `<button type="button" role="menuitem" class="menu-act${a === 'remove' ? ' danger' : ''}" data-fa="${a}"><span aria-hidden="true">${i}</span>${t}</button>`).join('')}</div>` : '';
    m.innerHTML = `${acts}${list.length ? `<p class="menu-h">把「${esc(kind === 'folder' ? (String(it.path).split(/[\\/]/).filter(Boolean).pop() || it.path).replace(/\.lnk$/i, '') : itemLabel(kind, it))}」交給…</p>${search}<div class="menu-items">${list.map((q) =>
      `<button type="button" role="menuitem" class="menu-item" data-owner="${esc(q.id)}" data-name="${esc(normName(q.name))}">${avatar(q, 'sm')}<span>${esc(q.name)}</span></button>`).join('')}</div>` : ''}`;
    m.hidden = false;
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) + 'px';
    const first = m.querySelector('.menu-act') || m.querySelector('.menu-search') || m.querySelector('.menu-item');
    if (first) first.focus();
  }
  function closeMenu(restore) {
    if (!ui.menu) return;
    const back = ui.menu.returnFocus;
    ui.menu = null; $('menu').hidden = true; $('menu').innerHTML = '';
    if (restore && back && back.isConnected) back.focus();
  }

  // ---------------------------------------------------------------------------
  // 事件
  // ---------------------------------------------------------------------------
  document.addEventListener('click', (e) => {
    const mi = e.target.closest('.menu-item');
    if (mi && ui.menu) { const { kind, id } = ui.menu; closeMenu(true); reassign(kind, id, mi.dataset.owner); return; }
    const ma = e.target.closest('.menu-act');
    if (ma && ui.menu) {
      const { id } = ui.menu, a = ma.dataset.fa; closeMenu(true);
      if (a === 'open') api.openShortcut(id);
      else if (a === 'reveal') api.revealShortcut(id);
      else if (a === 'copy') { api.copyShortcut(id); showToast('已複製路徑'); }
      else if (a === 'remove') { const d = document.querySelector(`[data-fk="folder:${CSS.escape(id)}:del"]`); if (d) d.click(); }
      return;
    }
    if (ui.menu && !e.target.closest('#menu')) closeMenu(false);
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const row = b.closest('[data-kind]');
    const kind = row && row.dataset.kind, id = row && row.dataset.id;
    switch (b.dataset.act) {
      case 'closeReport': ui.report = null; renderLists(); break;
      case 'sel': select(b.dataset.q); break;
      case 'more': {
        ui.moreOpen = !ui.moreOpen; render();
        const f = ui.moreOpen ? $('rosterSearch') : document.querySelector('[data-fk="chip:more"]');
        if (f) f.focus();
        break;
      }
      case 'new': ui.adding ? (ui.adding = null, render()) : openNew(); break;
      case 'cancelNew': ui.adding = null; render(); $('roster').querySelector('[data-act="new"]').focus(); break;
      case 'reroll': ui.adding.traits = TR.generate(); ui.adding.name = $('newName').value; render(); break;
      case 'create': createQuokka(); break;
      case 'toggle': toggleTask(id); break;
      case 'edit': startEdit(id); break;
      case 'del': {
        // 剛刪完的半秒內不反應：下一列會補到同一個位置，連點兩下會多刪一項
        if (Date.now() - lastDelAt < DEL_GUARD_MS) break;
        lastDelAt = Date.now(); removeItem(kind, id); break;
      }
      case 'remOn': {
        const r = findItem('reminder', id); if (!r) break;
        const next = b.getAttribute('aria-checked') !== 'true';      // 照畫面上看到的切換（響鈴中顯示「開著」，按了就關掉並停止響鈴）
        if (!ui.remHold.has(id)) ui.remHold.set(id, r.enabled === false);
        r.enabled = next;
        if (!next && isRinging(r)) { r.ringing = false; S.ringing = (S.ringing || []).filter((x) => x !== r.id); }
        render();
        // 主行程可能回一句說明（例如一次性提醒時間已過 → 改到明天同一時間）或擋下（名額滿了）
        Promise.resolve(api.updateItem({ kind: 'reminder', id, patch: { enabled: next } })).then((res) => {
          if (res && res.message) showToast(res.message);
          if (res && res.ok === false) { r.enabled = !next; render(); }
        }).catch(() => {});
        break;
      }
      case 'ack': api.ackAlert({ reminderId: id }); break;
      case 'ackMissed': {                                   // 先畫出來，主行程清掉 missedAt 後回送快照
        const r = findItem('reminder', id); if (r) { delete r.missedAt; render(); }
        api.ackAlert({ reminderId: id });
        break;
      }
      case 'snooze': api.snoozeAlert({ reminderId: id }); break;
      case 'pickFolder': case 'pickFile': {
        const owner = targetOwner(); if (!owner) break;
        api.pickFolder({ owner, files: b.dataset.act === 'pickFile' }).then((res) => { if (res && res.message) showMsg(whoseShortcut(res.message, owner), res.ok === false ? 'err' : 'ok'); }).catch(() => {});
        break;
      }
      case 'gear': flushRename(); ui.gear = !ui.gear; ui.gearMode = null; ui.gearMsg = null; render();
        if (ui.gear) { const n = $('gName'); if (n) { n.focus({ preventScroll: true }); n.closest('.card').scrollIntoView({ block: 'nearest' }); } } else { const g = document.querySelector('[data-fk="gear"]'); if (g) g.focus(); }
        break;
      case 'gearCancel': ui.gearMode = null; render(); break;
      case 'infoToggle': ui.infoOpen = !ui.infoOpen; render(); break;
      case 'relToggle': ui.relOpen = !ui.relOpen; ui.relSel = null; render(); if (ui.relOpen) { const c = document.querySelector('.card.relg'); if (c) c.scrollIntoView({ block: 'nearest' }); } break;
      case 'relSel': ui.relSel = b.dataset.q; render(); break;
      case 'openSc': openShortcut(b.dataset.id); break;
      case 'pcMore': ui.pcMore = !ui.pcMore; render(); break;
      case 'gift': giveGift(b.dataset.i); break;
      case 'pcOpen': (ui.pcOpen || (ui.pcOpen = new Set())).add(b.dataset.pc); render(); break;
      case 'pcClose': if (ui.pcOpen) ui.pcOpen.delete(b.dataset.pc); ui.replying = null; render(); break;
      case 'pcReply': ui.replying = b.dataset.pc; ui.pcDraft = ''; render(); { const t = $('pcText'); if (t) t.focus(); } break;
      case 'pcSend': sendReply(b.dataset.pc); break;
      case 'pcCancel': ui.replying = null; ui.pcDraft = ''; render(); break;
      case 'rename': doRename(); break;
      case 'color': doAccessory($('gAcc').value, b.dataset.c); break;
      case 'regenAsk': ui.gearMode = 'regen'; render(); break;
      case 'regenGo': doRegen(); break;
      case 'delAsk': case 'releaseAsk': {
        ui.gearMode = b.dataset.act === 'delAsk' ? 'delete' : 'release'; ui.xfer = null; ui.gearMsg = null; ui.delWarn = null; render();
        showConfirm();
        const qid = ui.sel;
        if (api.deleteWarning) api.deleteWarning({ qid }).then((r) => { if (ui.sel === qid && ui.gearMode && r && r.warning) { ui.delWarn = r.warning; render(); showConfirm(); } }).catch(() => {});
        break;
      }
      case 'delGo': doDelete(); break;
      case 'nameBaby': doNameBaby(); break;
      case 'play': {
        const q = qById(ui.sel) || workers()[0];
        if (q) api.play({ qid: q.id, action: b.dataset.a });
        break;
      }
      case 'closeGlobal': ui.globalOpen = false; ui.awayErr = ''; ui.awayDraft = null; render(); $('globalGear').focus(); break;
      case 'set': {
        const k = b.dataset.k; let v = b.dataset.v;
        if (k === 'stockStepPct') v = Number(v);
        S.settings[k] = v; render(); api.setSettings({ [k]: v });
        break;
      }
      case 'setb': {
        const k = b.dataset.k; const v = b.getAttribute('aria-checked') !== 'true';
        S.settings[k] = v; render(); api.setSettings({ [k]: v });
        break;
      }
      default: break;
    }
  });
  document.addEventListener('click', (e) => {
    const li = e.target.closest && e.target.closest('li[data-sym]');
    if (li && !e.target.closest('button')) openReport(li);
  });
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('li[data-sym]')) { e.preventDefault(); openReport(e.target); }
  });
  $('globalGear').addEventListener('click', () => { flushRename(); ui.gear = false; ui.globalOpen = !ui.globalOpen; ui.adding = null; ui.moreOpen = false; ui.awayErr = ''; ui.awayDraft = null; render(); });
  $('altAction').addEventListener('click', () => {
    if (ui.msg && ui.msg.action2 === 'asParent' && ui.msg.parent) {   // 貼的是檔案 → 監看它所在的資料夾
      $('addInput').value = ui.msg.parent; ui.forceType = null; ui.msg = null; submit(); return;
    }
    ui.confirmStock = $('addInput').value.trim(); ui.forceType = null; ui.msg = null; submit();
  });
  $('switchType').addEventListener('click', () => {
    const next = $('switchType').dataset.next;
    if (next === 'task-submit') { ui.forceType = 'task'; ui.msg = null; submit(); return; }
    ui.forceType = next || null;
    updateHint();
    $('addInput').focus();
  });

  const addInput = $('addInput');
  addInput.addEventListener('input', () => {
    if (!addInput.value.trim()) ui.forceType = null;
    if (ui.msg && ui.msg.kind === 'err') ui.msg = null;
    updateHint();
  });
  addInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); submit(); }
    else if (e.key === 'Escape' && addInput.value) { e.preventDefault(); addInput.value = ''; ui.forceType = null; updateHint(); }
  });

  document.addEventListener('input', (e) => {
    if (e.target.id === 'awayMin') ui.awayDraft = e.target.value;      // 打到一半遇到資料更新重畫：字要留著
    const t = e.target;
    if (t.classList.contains('edit-in')) ui.editDraft = t.value;
    if (t.id === 'newName' && ui.adding) { ui.adding.name = t.value; }
    if (t.id === 'gName') ui.nameDraft = t.value;
    if (t.id === 'rosterSearch') { ui.moreQuery = t.value; filterMore(); }
    if (t.id === 'pcText') ui.pcDraft = t.value;
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.name === 'xfer') { ui.xfer = t.value; return; }           // 放生時交給誰：記著，資料更新重畫時不要跳回第一個
    if (t.id === 'gAcc') doAccessory(t.value);
    else if (t.id === 'awayMin') {
      if (rendering) return;                                      // 重畫時欄位被換掉而補發的：不是使用者改完了，不存
      // 超出範圍不要默默改掉：留著使用者打的字，在欄位下面說明範圍，等改對了才存
      const v = Number(t.value);
      if (t.value.trim() === '' || !Number.isInteger(v) || v < 1 || v > 120) {
        ui.awayDraft = t.value; ui.awayErr = `請填 1 到 120 之間的整數（現在還是 ${S.settings.awayMinutes || 5} 分鐘）`;
      } else { ui.awayDraft = null; ui.awayErr = ''; S.settings.awayMinutes = v; api.setSettings({ awayMinutes: v }); }
      render();
    } else if (t.id === 'defOwner') { S.settings.defaultOwner = t.value; render(); api.setSettings({ defaultOwner: t.value }); }
  });
  document.addEventListener('toggle', (e) => {
    if (e.target.classList && e.target.classList.contains('done-box')) { const was = ui.doneOpen; ui.doneOpen = e.target.open; if (ui.doneOpen && !was) renderLists(); }   // 展開時才畫已完成的清單
    if (e.target.classList && e.target.classList.contains('f-changes')) { const id = e.target.dataset.fid; if (e.target.open) ui.folderOpen.add(id); else ui.folderOpen.delete(id); }
  }, true);
  document.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t.classList && t.classList.contains('edit-in')) {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); finishEdit(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finishEdit(false); }
      return;
    }
    if (e.key === 'Enter' && !e.isComposing) {
      if (t.id === 'newName') { e.preventDefault(); createQuokka(); return; }
      if (t.id === 'gName') { e.preventDefault(); doRename(); return; }
      if (t.id === 'jName') { e.preventDefault(); doNameBaby(); return; }
      if (t.id === 'rosterSearch') {                       // Enter：選第一個符合的
        e.preventDefault();
        const first = [...$('rosterMore').querySelectorAll('.more-list > li:not([hidden]) .more-item')][0];
        if (first) select(first.dataset.q);
        return;
      }
    }
    if (ui.menu) {
      const items = [...$('menu').querySelectorAll('.menu-item:not([hidden])')];
      const i = items.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); (items[i + 1] || items[0])?.focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); (items[i - 1] || items[items.length - 1])?.focus(); }
      return;
    }
    if (e.key === 'Escape') {
      if (ui.moreOpen) { ui.moreOpen = false; render(); const m = document.querySelector('[data-fk="chip:more"]'); if (m) m.focus(); }
      else if (ui.adding) { ui.adding = null; render(); }
      else if (ui.globalOpen) { ui.globalOpen = false; ui.awayErr = ''; ui.awayDraft = null; render(); $('globalGear').focus(); }
      else if (ui.gearMode) { ui.gearMode = null; render(); }
      else if (ui.gear) { flushRename(); ui.gear = false; render(); const g = document.querySelector('[data-fk="gear"]'); if (g) g.focus(); }
      return;
    }
    // 名單裡用左右鍵移動
    if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && t.closest && t.closest('#roster')) {
      const chips = [...$('roster').querySelectorAll('.chip')];
      const i = chips.indexOf(t.closest('.chip'));
      const n = chips[i + (e.key === 'ArrowRight' ? 1 : -1)];
      if (n) { e.preventDefault(); n.focus(); }
    }
  });
  document.addEventListener('focusout', (e) => {
    // 原地編輯：離開輸入框就儲存
    if (e.target.classList && e.target.classList.contains('edit-in') && ui.editing) setTimeout(() => { if (ui.editing && !document.activeElement.classList.contains('edit-in')) finishEdit(true); }, 0);
  });
  $('menu').addEventListener('input', (e) => {
    if (!e.target.classList.contains('menu-search')) return;
    const k = normName(e.target.value);
    $('menu').querySelectorAll('.menu-item').forEach((b) => { b.hidden = !!k && !b.dataset.name.includes(k); });
  });

  // 右鍵（或鍵盤的選單鍵、Shift+F10）→「交給…」
  document.addEventListener('contextmenu', (e) => {
    const row = e.target.closest('#lists [data-kind]');
    if (!row) return;
    e.preventDefault();
    let x = e.clientX, y = e.clientY;
    if (!x && !y) { const r = row.getBoundingClientRect(); x = r.left + 24; y = r.bottom; }
    openMenu(row.dataset.kind, row.dataset.id, x, y);
  });

  // 拖到名單上的頭像 → 換負責的那隻
  document.addEventListener('dragstart', (e) => {
    const row = e.target.closest && e.target.closest('#lists [data-kind]');
    if (!row) return;
    e.dataTransfer.setData('application/x-quokka-item', JSON.stringify({ kind: row.dataset.kind, id: row.dataset.id }));
    e.dataTransfer.effectAllowed = 'move';
    document.body.classList.add('dragging');
    row.classList.add('is-drag');
  });
  // 拖曳結束：放下後清單會重畫、被拖的那一列可能已經不在（換了負責人），dragend 就傳不到，
  // 所以放下時、以及之後滑鼠一動（沒有按著）時都要清掉
  function endDrag() {
    document.body.classList.remove('dragging');
    document.querySelectorAll('.is-drag, .drop-over').forEach((x) => x.classList.remove('is-drag', 'drop-over'));
  }
  document.addEventListener('dragend', endDrag);
  document.addEventListener('drop', endDrag);
  document.addEventListener('mousemove', (e) => { if (!e.buttons && document.body.classList.contains('dragging')) endDrag(); });
  // 名單與「更多…」清單都可以當放下的目標
  [$('roster'), $('rosterMore')].filter(Boolean).forEach((roster) => {
  roster.addEventListener('dragover', (e) => {
    const c = e.target.closest('[data-drop]');
    if (!c || !e.dataTransfer.types.includes('application/x-quokka-item')) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    roster.querySelectorAll('.drop-over').forEach((x) => x !== c && x.classList.remove('drop-over'));
    c.classList.add('drop-over');
  });
  roster.addEventListener('dragleave', (e) => {
    const c = e.target.closest('[data-drop]');
    if (c && !c.contains(e.relatedTarget)) c.classList.remove('drop-over');
  });
  roster.addEventListener('drop', (e) => {
    const c = e.target.closest('[data-drop]');
    if (!c) return;
    e.preventDefault();
    let d = null;
    try { d = JSON.parse(e.dataTransfer.getData('application/x-quokka-item')); } catch (err) { return; }
    endDrag();
    if (d) reassign(d.kind, d.id, c.dataset.drop);
  });
  });

  // 面板打開（視窗顯示或重新取得焦點）時把游標放到輸入框，馬上可以打字；
  // 正在新增庫卡、開著設定、或正在別的欄位打字時不要搶
  function focusComposer() {
    const a = document.activeElement, inp = $('addInput');
    if (ui.adding || ui.globalOpen || ui.gear || ui.editing || ui.menu || ui.moreOpen || ui.replying || inp.disabled || $('composer').hidden) return;
    if (a && a !== inp && a.matches && a.matches('input, textarea, select')) return;
    inp.focus({ preventScroll: true });
  }
  function onShown() { ui.remHold.clear(); focusComposer(); }
  window.addEventListener('focus', onShown);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) onShown(); });
  narrowMq.addEventListener('change', () => renderComposer());
  // 名單太長時用滾輪左右捲（捲軸改細了，不好抓）
  $('roster').addEventListener('wheel', (e) => {
    const r = $('roster');
    if (e.shiftKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX) || r.scrollWidth <= r.clientWidth) return;
    r.scrollLeft += e.deltaY; e.preventDefault();
  }, { passive: false });

  // ---------------------------------------------------------------------------
  // 主行程的資料
  // ---------------------------------------------------------------------------
  function announceRinging() {
    const now = new Set(S.reminders.filter(isRinging).map((r) => r.id));
    const fresh = S.reminders.filter((r) => now.has(r.id) && !ui.ringingSeen.has(r.id));
    if (fresh.length && initialized) {
      $('announcer').textContent = fresh.map((r) => `${qName(r.owner)}提醒你：${ruleTime(r.rule)} ${r.text}`).join('。');
    }
    ui.ringingSeen = now;
  }
  function applyState(snap) {
    if (!snap) return;
    S = {
      quokkas: [], tasks: [], reminders: [], stocks: [], folders: [], relations: {}, quotes: {}, ringing: [], folderChanges: {},
      ...snap, settings: { ...(snap.settings || {}) }
    };
    S.quokkas.forEach((q) => { if (q.traits) { TR.ensureAccessory(q.traits); TR.ensurePersonality(q.traits); } });
    if (!initialized) {
      const po = S.settings.panelOwner;
      if (po && (po === 'all' || qById(po))) { ui.sel = po; if (po !== 'all') ui.recent = [po]; }
    }
    if (pendingSelectName) {
      const q = S.quokkas.find((x) => normName(x.name) === normName(pendingSelectName));
      if (q) { ui.sel = q.id; pendingSelectName = null; }
    }
    if (ui.sel !== 'all' && !qById(ui.sel)) { ui.sel = 'all'; ui.gear = false; }
    if (ui.editing && !findItem('task', ui.editing)) ui.editing = null;
    announceRinging();
    const first = !initialized;
    initialized = true;
    render();
    if (first && document.hasFocus()) focusComposer();
  }

  api.onState((snap) => applyState(snap));
  if (api.onStockTick) api.onStockTick((t) => {
    if (!t || !t.symbol) return;
    S.quotes = S.quotes || {};
    S.quotes[t.symbol] = { ...(S.quotes[t.symbol] || {}), ...t };
    patchStock(t.symbol);
  });
  if (api.onSelect) api.onSelect((p) => { if (p && p.qid) select(p.qid); });
  if (api.onFolderChanges) api.onFolderChanges((p) => {
    if (!p || !p.id) return;
    S.folderChanges = { ...(S.folderChanges || {}), [p.id]: Array.isArray(p.recent) ? p.recent : [] };
    if (!ui.editing && !ui.menu) keepFocus(renderLists);
  });

  // 錯過、貪睡的標籤跟著時間變：每 30 秒重畫一次提醒
  setInterval(() => { if (!ui.editing && !ui.menu) keepFocus(renderLists); }, 30000);

  api.getState().then(applyState).catch(() => applyState(S));
})();
