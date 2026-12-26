/*!
 * 즉문즉설 v1.0.0 — 법륜스님의 즉문즉설 공식 팟캐스트 PWA
 * 순수 바닐라 JS (프레임워크 없음). 음원은 정토회 공식 Libsyn 배포 URL을 그대로 스트리밍합니다.
 */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const ART = 'https://static.libsyn.com/p/assets/8/d/f/f/8dff55a90fd8f635/pomnyun_profile.jpg';
  const CHUNK = 40;
  const SPEEDS = [0.8, 1, 1.25, 1.5, 2];
  const AUDIO_CACHE = 'jm-audio-v1';
  const STORE = {
    theme: 'jm_theme_v1', like: 'jm_like_v1', pl: 'jm_pl_v1', prog: 'jm_prog_v1', done: 'jm_done_v1',
    last: 'jm_last_v1', set: 'jm_set_v1', off: 'jm_off_v1',
  };

  // ───────────── 저장소 ─────────────
  const store = {
    get(key, def) { try { const v = localStorage.getItem(key); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
    set(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} },
    raw(key) { try { return localStorage.getItem(key); } catch (e) { return null; } },
    setRaw(key, v) { try { localStorage.setItem(key, v); } catch (e) {} },
  };
  const uuid = () => 'pl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // ───────────── 상태 ─────────────
  const S = {
    data: null, eps: [], byId: new Map(), cats: {}, catList: [], topics: {}, topicList: [],
    tab: 'home', theme: document.documentElement.getAttribute('data-theme') === 'sepia' ? 'sepia' : 'night',
    sort: { home: 'new', search: 'new', col: 'new' },
    search: '', searchBase: [], colBase: [], colLabel: '',
    collection: null,
    lists: {},
    likes: new Set((store.get(STORE.like, []) || []).filter((x) => typeof x === 'string')),
    playlists: (store.get(STORE.pl, []) || []).filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
      .map((p) => ({ id: p.id, name: p.name, ids: Array.isArray(p.ids) ? p.ids : [], createdAt: p.createdAt || Date.now() })),
    progress: store.get(STORE.prog, {}) || {},
    done: new Set((store.get(STORE.done, []) || []).filter((x) => typeof x === 'string')),
    settings: Object.assign({ auto: true, balance: true }, store.get(STORE.set, {}) || {}),
    player: { id: null, queue: [], qi: -1, qlabel: '', playing: false, speed: 1, repeat: 'off', pendingResume: 0, lastSave: 0, seekHeld: false },
    sleep: { mode: null, endsAt: 0, interval: null },
    libSeg: 'like', playlistOpen: null,
    nameSheet: { mode: 'create', playlistId: null, epId: null },
    confirmCb: null, actId: null, plSheetEpId: null,
    offline: {
      supported: typeof caches !== 'undefined', saved: new Set(), bytes: 0, meta: store.get(STORE.off, {}) || {},
      saving: new Set(), ctrl: null, bulk: null, failed: null, autoTimer: null,
      auto: store.get(STORE.set, {}).auto !== false, budget: 2 * 1024 * 1024 * 1024,
    },
    installPrompt: null,
  };

  // ───────────── 유틸 ─────────────
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const s = Math.floor(sec), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return h ? h + ':' + pad2(m) + ':' + pad2(r) : m + ':' + pad2(r);
  }
  function fmtDur(sec) {
    if (sec == null || !isFinite(sec)) return '—';
    if (sec < 60) return Math.max(1, Math.round(sec)) + '초';
    const m = Math.round(sec / 60);
    if (m < 60) return m + '분';
    const h = Math.floor(m / 60);
    return h + '시간' + (m % 60 ? ' ' + (m % 60) + '분' : '');
  }
  function fmtLong(sec) {
    if (!sec) return '0분';
    const m = Math.round(sec / 60), h = Math.floor(m / 60);
    return h ? h + '시간 ' + (m % 60) + '분' : m + '분';
  }
  function fmtSize(b) {
    if (!b || b < 0) return '0MB';
    if (b >= 1e9) return (b / 1e9).toFixed(2) + 'GB';
    if (b >= 1e8) return Math.round(b / 1e6) + 'MB';
    if (b >= 1e6) return (b / 1e6).toFixed(1) + 'MB';
    return Math.max(1, Math.round(b / 1e3)) + 'KB';
  }
  function fmtDate(iso) { return String(iso || '').replace(/-/g, '.'); }
  const sleepMs = (ms) => new Promise((res) => setTimeout(res, ms));
  function ico(name, cls) { return '<svg' + (cls ? ' class="' + cls + '"' : '') + '><use href="#i-' + name + '"/></svg>'; }
  function catIco(c, cls) { return '<svg' + (cls ? ' class="' + cls + '"' : '') + '><use href="#c-' + c.icon + '"/></svg>'; }
  function epOf(id) { return S.byId.get(id) || null; }
  function sumDur(ids) { let s = 0; for (const id of ids) { const e = S.byId.get(id); if (e) s += e.dur || 0; } return s; }
  function sumSize(ids) { let s = 0; for (const id of ids) { const e = S.byId.get(id); if (e) s += e.size || 0; } return s; }

  // ───────────── 토스트 · 시트 ─────────────
  let toastTimer = null;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
  }
  function openSheet(id) {
    $$('.sheet').forEach((s) => { s.hidden = true; });
    $('#sheetBackdrop').hidden = false;
    $(id).hidden = false;
    document.body.classList.add('sheet-open');
  }
  function closeSheets() {
    $$('.sheet').forEach((s) => { s.hidden = true; });
    $('#sheetBackdrop').hidden = true;
    document.body.classList.remove('sheet-open');
  }
  function askConfirm(o) {
    $('#confirmEyebrow').textContent = o.eyebrow || '확인';
    $('#confirmTitle').textContent = o.title || '';
    $('#confirmBody').innerHTML = o.body || '';
    const ok = $('#confirmOk');
    ok.textContent = o.ok || '확인';
    ok.classList.toggle('danger', !!o.danger);
    $('#confirmCancel').textContent = o.cancel || '취소';
    S.confirmCb = o.onOk || null;
    openSheet('#sheetConfirm');
  }

  // ───────────── 정렬 ─────────────
  function sortIds(ids, mode) {
    if (mode === 'new') return ids.slice();
    const arr = ids.slice();
    if (mode === 'num') arr.sort((a, b) => { const A = S.byId.get(a), B = S.byId.get(b); const an = A && A.n != null ? A.n : -1, bn = B && B.n != null ? B.n : -1; return bn - an; });
    else if (mode === 'short') arr.sort((a, b) => { const A = S.byId.get(a), B = S.byId.get(b); return ((A && A.dur) || 1e9) - ((B && B.dur) || 1e9); });
    return arr;
  }

  // ───────────── 목록(청크 렌더링) ─────────────
  let sentinelObserver = null;
  function ensureObserver() {
    if (sentinelObserver || !('IntersectionObserver' in window)) return;
    sentinelObserver = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) {
          const key = en.target.dataset.listkey;
          if (key && S.lists[key]) appendChunk(key);
        }
      });
    }, { rootMargin: '600px 0px' });
  }
  function setList(key, o) {
    // o: {el, sentinel, more, ids, label, playlistId}
    const prev = S.lists[key];
    if (prev && prev.sentinel && prev.sentinel !== o.sentinel) sentinelObserver && sentinelObserver.unobserve(prev.sentinel);
    const L = { el: o.el, sentinel: o.sentinel || null, more: o.more || null, ids: o.ids, label: o.label || '', playlistId: o.playlistId || null, shown: 0 };
    S.lists[key] = L;
    o.el.dataset.listkey = key;
    o.el.innerHTML = '';
    if (L.more) L.more.hidden = true;
    appendChunk(key);
    if (L.sentinel) {
      L.sentinel.dataset.listkey = key;
      ensureObserver();
      if (sentinelObserver) sentinelObserver.observe(L.sentinel);
    }
  }
  function appendChunk(key) {
    const L = S.lists[key];
    if (!L || L.shown >= L.ids.length) { if (L && L.more) L.more.hidden = true; return; }
    const end = Math.min(L.ids.length, L.shown + CHUNK);
    let html = '';
    for (let i = L.shown; i < end; i++) {
      const e = S.byId.get(L.ids[i]);
      if (e) html += epRowHTML(e, L);
    }
    L.el.insertAdjacentHTML('beforeend', html);
    L.shown = end;
    if (L.more) L.more.hidden = L.shown >= L.ids.length;
  }
  function epRowHTML(e, L) {
    const c = S.cats[e.cat] || { name: '', short: '', color: 'var(--accent)' };
    const cur = S.player.id === e.id;
    const prog = S.progress[e.id];
    const showProg = prog && prog.p > 5 && !S.done.has(e.id);
    const d = (prog && prog.d) || e.dur || 0;
    const pct = showProg && d ? Math.min(100, Math.round(prog.p / d * 100)) : 0;
    let plHtml = '';
    if (L.playlistId) {
      const p = playlistById(L.playlistId);
      const idx = p ? p.ids.indexOf(e.id) : -1, total = p ? p.ids.length : 0;
      plHtml = '<div class="pl-order">' +
        '<button type="button" data-pl-up="' + e.id + '" aria-label="위로"' + (idx <= 0 ? ' disabled' : '') + '>' + ico('up') + '</button>' +
        '<button type="button" data-pl-down="' + e.id + '" aria-label="아래로"' + (idx < 0 || idx >= total - 1 ? ' disabled' : '') + '>' + ico('down') + '</button>' +
        '</div>';
    }
    const right = L.playlistId
      ? '<button class="pl-remove" type="button" data-pl-remove="' + e.id + '" aria-label="모음집에서 빼기">' + ico('trash') + '</button>'
      : '<button class="ep-more" type="button" data-more="' + e.id + '" aria-label="회차 메뉴">' + ico('more') + '</button>';
    return '<div class="ep-row' + (cur ? ' is-current' : '') + (L.playlistId ? ' pl-item-row' : '') + '" data-ep-row="' + e.id + '" data-row-id="' + e.id + '" role="button" tabindex="0">' +
      plHtml +
      '<button class="ep-play" type="button" data-play="' + e.id + '" aria-label="' + (cur && S.player.playing ? '일시정지' : '재생') + '">' + ico(cur && S.player.playing ? 'pause' : 'play') + '</button>' +
      '<div class="ep-main">' +
        '<div class="ep-title">' + esc(e.q) + '</div>' +
        '<div class="ep-meta">' +
          '<span class="cat-badge" style="--c:' + c.color + '">' + esc(c.short) + '</span>' +
          (e.n != null ? '<span>' + e.n + '회</span>' : '') +
          '<span class="dot"></span><span>' + fmtDate(e.date) + '</span>' +
          '<span class="dot"></span><span>' + fmtDur(e.dur) + '</span>' +
          (S.done.has(e.id) ? '<span class="ep-tag done">완청</span>' : '') +
          (S.likes.has(e.id) ? '<span class="ep-tag liked" aria-label="좋아요">' + ico('heart-fill') + '</span>' : '') +
          (S.offline.saved.has(e.id) ? '<span class="ep-tag off">오프라인</span>' : '') +
        '</div>' +
        (showProg ? '<div class="ep-progress"><i style="width:' + pct + '%"></i></div>' : '') +
      '</div>' +
      right +
    '</div>';
  }
  function refreshOpenLists() {
    const keys = Object.keys(S.lists);
    keys.forEach((k) => {
      const L = S.lists[k];
      if (!L || !L.el || !L.el.isConnected) return;
      if (!L.el.querySelector('.ep-row')) return;
      // re-render only if it's an always-visible whole list (not huge home list) to keep scroll stable for big lists
      if (k === 'home') return;
      if (k === 'col' && L.ids.length > 400 && $('#view-collection').classList.contains('is-active') && window.scrollY > 800) return;
      setList(k, { el: L.el, sentinel: L.sentinel, more: L.more, ids: L.ids, label: L.label, playlistId: L.playlistId });
    });
  }
  function refreshCurrentRows() {
    $$('.ep-row').forEach((row) => {
      const id = row.dataset.epRow;
      const cur = S.player.id === id;
      row.classList.toggle('is-current', cur);
      const btn = row.querySelector('.ep-play');
      if (btn) {
        const use = btn.querySelector('use');
        const name = cur && S.player.playing ? '#i-pause' : '#i-play';
        if (use) use.setAttribute('href', name);
        btn.setAttribute('aria-label', cur && S.player.playing ? '일시정지' : '재생');
      }
    });
  }

  // ───────────── 오디오 재생 ─────────────
  const audio = $('#audio');
  audio.preload = 'metadata';
  // 한쪽 채널만 들리는 회차를 바로잡으려면 Web Audio로 채널을 나눠 읽어야 한다.
  // 정토회 Libsyn 서버는 ACAO:* 를 보내므로 crossOrigin='anonymous' 로도 재생·탐색이 그대로 된다.
  try { audio.crossOrigin = 'anonymous'; } catch (err) {}

  // ───────────── 한쪽만 나오는 회차 자동 밸런스 (Web Audio) ─────────────
  // 일부 회차(2026-12 제2897~2905회 등)는 원본 MP3 자체가 오른쪽 채널을 −25 dB 정도 눌러 놓아 이어폰에서 왼쪽만 들린다.
  // 재생 중 채널별 레벨을 재서 한쪽이 6 dB 이상 작아지면 더 큰 채널을 좌우 양쪽에 똑같이 보내고, 균형이 돌아오면 원래 스테레오로 되돌린다.
  const BAL = { BR: 6, DOWN: 2.5, ALPHA: 0.45, NEED: 3, TICK: 450 };
  const bal = {
    ctx: null, src: null, merger: null, failed: false, g: null,
    anL: null, anR: null, outL: null, outR: null, outSplit: null, buf: null,
    mode: 'stereo', emaL: 0, emaR: 0, cand: 'stereo', candN: 0, timer: null, announced: false,
  };
  function balGainSet(node, v, instant) {
    if (!node || !bal.ctx) return;
    try {
      if (instant) node.gain.value = v;
      else node.gain.setTargetAtTime(v, bal.ctx.currentTime, 0.04);
    } catch (err) { try { node.gain.value = v; } catch (e2) {} }
  }
  function applyBalanceMode(mode, instant) {
    bal.mode = mode;
    if (bal.g) {
      const map = mode === 'L' ? { LL: 1, LR: 1, RL: 0, RR: 0 }
        : mode === 'R' ? { LL: 0, LR: 0, RL: 1, RR: 1 }
          : { LL: 1, LR: 0, RL: 0, RR: 1 };
      for (const k in map) balGainSet(bal.g[k], map[k], instant);
    }
    const chip = $('#npBalance');
    if (chip) chip.classList.toggle('is-fixing', !!S.settings.balance && mode !== 'stereo');
  }
  function ensureBalanceGraph() {
    if (bal.ctx || bal.failed) return bal.ctx;
    if (!S.settings.balance) return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { bal.failed = true; return null; }
    try {
      const ctx = new AC();
      const src = ctx.createMediaElementSource(audio);
      // 안전빵: 채널 분리 그래프를 다 만들기 전에 실패해도 소리가 끊기지 않도록 직접 연결해 두고,
      // 그래프가 완성되면 직접 연결만 뗀다.
      src.connect(ctx.destination);
      const split = ctx.createChannelSplitter(2);
      const merger = ctx.createChannelMerger(2);
      const gLL = ctx.createGain(), gLR = ctx.createGain(), gRL = ctx.createGain(), gRR = ctx.createGain();
      src.connect(split);
      split.connect(gLL, 0); split.connect(gLR, 0); split.connect(gRL, 1); split.connect(gRR, 1);
      gLL.connect(merger, 0, 0); gRL.connect(merger, 0, 0); gLR.connect(merger, 0, 1); gRR.connect(merger, 0, 1);
      merger.connect(ctx.destination);
      try { src.disconnect(ctx.destination); } catch (e0) {}
      const anL = ctx.createAnalyser(), anR = ctx.createAnalyser();
      anL.fftSize = 4096; anR.fftSize = 4096; anL.smoothingTimeConstant = 0; anR.smoothingTimeConstant = 0;
      split.connect(anL, 0); split.connect(anR, 1);
      // 출력 좌/우 계측(검증용 — destination에는 연결하지 않음)
      const outSplit = ctx.createChannelSplitter(2);
      const outL = ctx.createAnalyser(), outR = ctx.createAnalyser();
      outL.fftSize = 4096; outR.fftSize = 4096;
      merger.connect(outSplit); outSplit.connect(outL, 0); outSplit.connect(outR, 1);
      bal.ctx = ctx; bal.src = src; bal.merger = merger;
      bal.g = { LL: gLL, LR: gLR, RL: gRL, RR: gRR };
      bal.anL = anL; bal.anR = anR; bal.outL = outL; bal.outR = outR; bal.outSplit = outSplit;
      bal.buf = new Float32Array(4096);
      applyBalanceMode('stereo', true);
      if (!bal.timer) bal.timer = setInterval(balanceTick, BAL.TICK);
      return ctx;
    } catch (err) { bal.failed = true; return null; }
  }
  function balanceResume() {
    const ctx = ensureBalanceGraph();
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  }
  function analyserRms(an, buf) {
    if (!an) return -120;
    an.getFloatTimeDomainData(buf);
    let s = 0;
    for (let i = 0; i < buf.length; i++) { const v = buf[i]; s += v * v; }
    return 10 * Math.log10(s / buf.length + 1e-12);
  }
  function balanceTick() {
    if (!bal.ctx || !S.settings.balance) return;
    if (audio.paused || audio.readyState < 2) return;
    const dbL = analyserRms(bal.anL, bal.buf), dbR = analyserRms(bal.anR, bal.buf);
    if (Math.max(dbL, dbR) < -50) return; // 사실상 무음 구간이면 판단 보류
    const msL = Math.pow(10, dbL / 10), msR = Math.pow(10, dbR / 10);
    if (bal.emaL === 0 && bal.emaR === 0) { bal.emaL = msL; bal.emaR = msR; }
    else { bal.emaL = bal.emaL * (1 - BAL.ALPHA) + msL * BAL.ALPHA; bal.emaR = bal.emaR * (1 - BAL.ALPHA) + msR * BAL.ALPHA; }
    const eL = 10 * Math.log10(bal.emaL + 1e-12), eR = 10 * Math.log10(bal.emaR + 1e-12);
    if (Math.max(eL, eR) < -50) return;
    const diff = eL - eR;
    let cand = null;
    if (diff >= BAL.BR) cand = 'L';
    else if (diff <= -BAL.BR) cand = 'R';
    else if (Math.abs(diff) <= BAL.DOWN) cand = 'stereo';
    if (!cand) { bal.candN = 0; return; }
    if (cand === bal.cand) bal.candN += 1; else { bal.cand = cand; bal.candN = 1; }
    if (bal.candN < BAL.NEED) return;
    if (cand !== bal.mode) {
      applyBalanceMode(cand);
      if (cand !== 'stereo' && !bal.announced) { bal.announced = true; toast('한쪽으로만 나오던 소리를 양쪽으로 맞췄어요'); }
    }
  }
  function balanceState() {
    return {
      enabled: !!S.settings.balance, mode: bal.mode, failed: bal.failed,
      ctx: bal.ctx ? bal.ctx.state : null,
      diff: (bal.emaL || bal.emaR) ? 10 * Math.log10((bal.emaL + 1e-12) / (bal.emaR + 1e-12)) : null,
    };
  }
  function balanceLevels() {
    if (!bal.ctx) return null;
    const b1 = new Float32Array(bal.anL.fftSize), b2 = new Float32Array(bal.outL.fftSize);
    return { srcL: analyserRms(bal.anL, b1), srcR: analyserRms(bal.anR, b1), outL: analyserRms(bal.outL, b2), outR: analyserRms(bal.outR, b2), mode: bal.mode };
  }
  function toggleBalance() {
    S.settings.balance = !S.settings.balance;
    store.set(STORE.set, S.settings);
    if (!S.settings.balance) { bal.emaL = 0; bal.emaR = 0; bal.candN = 0; if (bal.ctx) applyBalanceMode('stereo'); }
    else { balanceResume(); }
    updateBalanceChip();
    toast(S.settings.balance ? '양쪽 듣기를 켰어요 · 한쪽만 나오는 회차를 양쪽으로 맞춰요' : '양쪽 듣기를 껐어요 · 원본 채널 그대로 재생해요');
  }
  function updateBalanceChip() {
    const chip = $('#npBalance');
    if (!chip) return;
    const on = !!S.settings.balance;
    chip.classList.toggle('is-on', on);
    chip.setAttribute('aria-pressed', on ? 'true' : 'false');
    chip.classList.toggle('is-fixing', on && bal.mode !== 'stereo');
    const lab = $('#npBalanceLabel');
    if (lab) lab.textContent = on ? '양쪽 듣기' : '양쪽 듣기 끔';
  }

  function playFromList(listEl, id) {
    const key = listEl && listEl.dataset.listkey;
    const L = key && S.lists[key];
    if (L) {
      const idx = L.ids.indexOf(id);
      playQueue(L.ids, idx < 0 ? 0 : idx, L.label || '재생 목록');
    } else {
      playQueue([id], 0, '재생 목록');
    }
  }
  function playQueue(ids, startIdx, label) {
    const valid = ids.filter((id) => S.byId.has(id));
    if (!valid.length) return;
    S.player.queue = valid;
    S.player.qi = Math.max(0, Math.min(valid.length - 1, startIdx | 0));
    S.player.qlabel = label || '재생 목록';
    loadEpisode(valid[S.player.qi], { autoplay: true });
  }
  function loadEpisode(id, opts) {
    opts = opts || {};
    const e = epOf(id);
    if (!e) return;
    saveProgressNow();
    const same = S.player.id === id;
    S.player.id = id;
    if (!same) {
      const pr = S.progress[id];
      const d = e.dur || 0;
      if (pr && pr.p > 5 && (!d || pr.p < d - 5) && !S.done.has(id)) S.player.pendingResume = pr.p;
      else S.player.pendingResume = 0;
      audio.src = e.audio;
      audio.playbackRate = S.player.speed;
      try { audio.load(); } catch (err) {}
    } else if (audio.playbackRate !== S.player.speed) {
      audio.playbackRate = S.player.speed;
    }
    if (opts.autoplay) {
      const p = audio.play();
      if (p && p.catch) p.catch((err) => {
        if (err && err.name === 'AbortError') return;
        S.player.playing = false;
        playFailToast();
        updatePlayerUI();
      });
      balanceResume();
    }
    syncQueueMeta();
    updatePlayerUI();
    updateMediaSessionMeta(e);
    saveLast();
    if (opts.autoplay) scheduleAutoOffline(e);
  }
  function playFailToast() {
    const e = S.player.id ? epOf(S.player.id) : null;
    if (typeof navigator.onLine === 'boolean' && !navigator.onLine && e && !S.offline.saved.has(e.id)) toast('인터넷이 없어요 · 이 회차는 오프라인 저장이 안 되어 있어요');
    else toast('재생을 시작하지 못했어요. 네트워크를 확인해 주세요.');
  }
  function togglePlay() {
    if (!S.player.id) { toast('먼저 들을 회차를 골라 주세요'); return; }
    if (audio.paused) {
      if (!audio.src) loadEpisode(S.player.id, { autoplay: true });
      else { if (S.settings.balance) balanceResume(); const p = audio.play(); if (p && p.catch) p.catch(() => { playFailToast(); }); }
    } else {
      audio.pause();
    }
  }
  function stepQueue(dir) {
    const q = S.player.queue;
    if (!q.length) return;
    let ni = S.player.qi + dir;
    if (ni < 0) ni = (S.player.repeat === 'all') ? q.length - 1 : 0;
    if (ni >= q.length) ni = (S.player.repeat === 'all') ? 0 : q.length - 1;
    if (ni === S.player.qi) { if (dir > 0) toast('마지막 회차예요'); return; }
    S.player.qi = ni;
    loadEpisode(q[ni], { autoplay: true });
  }
  function seekBy(delta) {
    if (!S.player.id) return;
    const dur = isFinite(audio.duration) ? audio.duration : (epOf(S.player.id) || {}).dur || 0;
    if (!dur) return;
    audio.currentTime = Math.max(0, Math.min(dur - 0.5, (audio.currentTime || 0) + delta));
    updateProgressUI();
  }
  function setSpeed(v) {
    S.player.speed = v;
    audio.playbackRate = v;
    S.player.lastSave = 0;
    saveLast();
    updatePlayerUI();
    toast('재생 속도 ' + (v === 1 ? '1.0' : v) + '×');
  }
  function cycleSpeed() {
    const i = SPEEDS.indexOf(S.player.speed);
    setSpeed(SPEEDS[(i + 1) % SPEEDS.length] || 1);
  }
  function cycleRepeat() {
    S.player.repeat = S.player.repeat === 'off' ? 'all' : S.player.repeat === 'all' ? 'one' : 'off';
    saveLast();
    updatePlayerUI();
    toast(S.player.repeat === 'one' ? '한 회 반복' : S.player.repeat === 'all' ? '전체 반복' : '반복 꺼짐');
  }

  function saveProgressNow() {
    const id = S.player.id;
    if (!id || !audio.src) return;
    const ct = audio.currentTime || 0;
    if (ct < 5) return;
    const d = (isFinite(audio.duration) && audio.duration > 0) ? audio.duration : ((epOf(id) || {}).dur || 0);
    if (d && ct >= d - 3) return;
    if (S.done.has(id) && ct < 5) return;
    S.progress[id] = { p: Math.round(ct), d: Math.round(d), t: Date.now() };
    store.set(STORE.prog, S.progress);
    S.player.lastSave = Date.now();
  }
  function markDone(id) {
    if (!id) return;
    S.done.add(id);
    delete S.progress[id];
    store.set(STORE.done, Array.from(S.done));
    store.set(STORE.prog, S.progress);
  }
  function saveLast() {
    store.set(STORE.last, {
      id: S.player.id, queue: S.player.queue.slice(0, 3000), qi: S.player.qi, qlabel: S.player.qlabel,
      speed: S.player.speed, repeat: S.player.repeat,
    });
  }
  function syncQueueMeta() {
    // queues can be huge (all 2734); keep S.player.queue in memory, persisted slice is enough for restore
  }

  // ───────────── 수면 타이머 ─────────────
  function setSleep(mode) {
    clearInterval(S.sleep.interval);
    S.sleep.interval = null; S.sleep.mode = null; S.sleep.endsAt = 0;
    audio.volume = 1;
    if (!mode || mode === 'off') { updatePlayerUI(); toast('수면 타이머를 껐어요'); return; }
    if (mode === 'episode') {
      S.sleep.mode = 'episode';
      toast('이 회차가 끝나면 멈춰요');
      updatePlayerUI();
      return;
    }
    const mins = Number(mode) || 30;
    S.sleep.mode = 'min';
    S.sleep.endsAt = Date.now() + mins * 60000;
    S.sleep.interval = setInterval(sleepTick, 500);
    toast('수면 타이머 · ' + mins + '분 뒤에 멈춰요');
    sleepTick();
  }
  function sleepTick() {
    if (S.sleep.mode !== 'min') return;
    const remain = S.sleep.endsAt - Date.now();
    if (remain <= 0) {
      clearInterval(S.sleep.interval); S.sleep.interval = null; S.sleep.mode = null; S.sleep.endsAt = 0;
      audio.volume = 1;
      audio.pause();
      updatePlayerUI();
      toast('수면 타이머가 재생을 멈췄어요');
      return;
    }
    if (remain <= 8000) audio.volume = Math.max(0.02, remain / 8000);
    updateSleepUI();
  }
  function clearSleep() {
    clearInterval(S.sleep.interval); S.sleep.interval = null; S.sleep.mode = null; S.sleep.endsAt = 0; audio.volume = 1;
  }
  function updateSleepUI() {
    const chip = $('#npTimer'), lab = $('#npTimerLabel');
    if (!chip) return;
    if (S.sleep.mode === 'min') {
      const remain = Math.max(0, Math.ceil((S.sleep.endsAt - Date.now()) / 1000));
      lab.innerHTML = '<span class="tc-run">' + pad2(Math.floor(remain / 60)) + ':' + pad2(remain % 60) + '</span>';
      chip.classList.add('is-on');
    } else if (S.sleep.mode === 'episode') {
      lab.textContent = '회차 끝에 정지';
      chip.classList.add('is-on');
    } else {
      lab.textContent = '수면 타이머';
      chip.classList.remove('is-on');
    }
  }

  // ───────────── Media Session ─────────────
  function updateMediaSessionMeta(e) {
    if (!('mediaSession' in navigator) || !e) return;
    try {
      const c = S.cats[e.cat] || {};
      navigator.mediaSession.metadata = new MediaMetadata({
        title: e.q,
        artist: '법륜스님의 즉문즉설',
        album: c.name || '즉문즉설',
        artwork: [
          { src: e.art || ART, sizes: '512x512', type: 'image/jpeg' },
        ],
      });
    } catch (err) {}
    updatePositionState();
  }
  function updateMediaSessionState() {
    if (!('mediaSession' in navigator)) return;
    try { navigator.mediaSession.playbackState = S.player.playing ? 'playing' : 'paused'; } catch (e) {}
  }
  let lastPosState = 0;
  function updatePositionState(force) {
    if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
    const now = Date.now();
    if (!force && now - lastPosState < 900) return;
    lastPosState = now;
    try {
      const d = audio.duration;
      if (!isFinite(d) || d <= 0) return;
      navigator.mediaSession.setPositionState({ duration: d, playbackRate: S.player.speed, position: Math.min(Math.max(0, audio.currentTime || 0), d) });
    } catch (e) {}
  }
  function initMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const set = (k, fn) => { try { ms.setActionHandler(k, fn); } catch (e) {} };
    set('play', () => { if (S.player.id) { const p = audio.play(); if (p && p.catch) p.catch(() => {}); } });
    set('pause', () => audio.pause());
    set('stop', () => { audio.pause(); });
    set('seekbackward', (d) => seekBy(-((d && d.seekOffset) || 15)));
    set('seekforward', (d) => seekBy((d && d.seekOffset) || 30));
    set('previoustrack', () => stepQueue(-1));
    set('nexttrack', () => stepQueue(1));
    set('seekto', (d) => { if (d && typeof d.seekTime === 'number') { try { audio.currentTime = d.seekTime; updateProgressUI(); } catch (e) {} } });
  }

  // ───────────── 오디오 이벤트 ─────────────
  audio.addEventListener('play', () => { S.player.playing = true; updatePlayUI(); updateMediaSessionState(); if (S.settings.balance) balanceResume(); });
  audio.addEventListener('pause', () => { S.player.playing = false; saveProgressNow(); updatePlayUI(); updateMediaSessionState(); });
  audio.addEventListener('playing', () => { S.player.playing = true; updatePlayUI(); });
  audio.addEventListener('waiting', () => { S.player.playing = true; updatePlayUI(); });
  audio.addEventListener('loadedmetadata', () => {
    if (!S.player.id) return;
    if (S.player.pendingResume > 0) {
      const t = S.player.pendingResume;
      S.player.pendingResume = 0;
      try { audio.currentTime = t; } catch (e) {}
      toast('이어 듣기 · ' + fmtTime(t) + '부터');
    }
    if (audio.playbackRate !== S.player.speed) audio.playbackRate = S.player.speed;
    updateProgressUI();
    updatePositionState(true);
  });
  audio.addEventListener('durationchange', () => updateProgressUI());
  audio.addEventListener('timeupdate', () => {
    updateProgressUI();
    if (!S.player.seekHeld) {
      const now = Date.now();
      if (now - S.player.lastSave > 4000) saveProgressNow();
    }
    updatePositionState();
  });
  audio.addEventListener('ended', onEnded);
  audio.addEventListener('error', () => {
    if (!S.player.id || !audio.src) return;
    const e = epOf(S.player.id); const saved = e && S.offline.saved.has(e.id);
    S.player.playing = false;
    updatePlayUI();
    if (!navigator.onLine && !saved) toast('인터넷이 없어요 · 이 회차는 오프라인 저장이 안 되어 있어요');
    else toast('음원을 불러오지 못했어요. 네트워크를 확인해 주세요.');
  });
  function onEnded() {
    const id = S.player.id;
    if (!id) return;
    if (S.sleep.mode === 'episode') {
      markDone(id);
      clearSleep();
      updatePlayerUI();
      toast('회차가 끝나 수면 타이머를 종료했어요');
      return;
    }
    if (S.player.repeat === 'one') {
      try { audio.currentTime = 0; } catch (e) {}
      const p = audio.play(); if (p && p.catch) p.catch(() => {});
      return;
    }
    markDone(id);
    const q = S.player.queue;
    if (S.player.qi < q.length - 1) {
      S.player.qi += 1;
      loadEpisode(q[S.player.qi], { autoplay: true });
      refreshQueueSheetIfOpen();
    } else if (S.player.repeat === 'all' && q.length) {
      S.player.qi = 0;
      loadEpisode(q[0], { autoplay: true });
      refreshQueueSheetIfOpen();
    } else {
      S.player.playing = false;
      updatePlayerUI();
      toast('재생 목록의 끝까지 들었어요');
    }
  }

  // ───────────── 플레이어 UI ─────────────
  function updatePlayUI() {
    const icon = S.player.playing ? 'pause' : 'play';
    const np = $('#npPlay'); if (np) { np.querySelector('use').setAttribute('href', '#i-' + icon); np.setAttribute('aria-label', S.player.playing ? '일시정지' : '재생'); }
    const mp = $('#miniPlay'); if (mp) { mp.querySelector('use').setAttribute('href', '#i-' + icon); mp.setAttribute('aria-label', S.player.playing ? '일시정지' : '재생'); }
    document.body.classList.toggle('is-playing', S.player.playing);
    updateMediaSessionState();
    refreshCurrentRows();
  }
  function updateProgressUI() {
    const e = S.player.id ? epOf(S.player.id) : null;
    const dur = (isFinite(audio.duration) && audio.duration > 0) ? audio.duration : (e && e.dur) || 0;
    const ct = Math.min(audio.currentTime || 0, dur || 0);
    const seek = $('#npSeek');
    if (seek && !S.player.seekHeld) {
      seek.value = dur ? Math.round(ct / dur * 1000) : 0;
      seek.style.setProperty('--pct', (dur ? ct / dur * 100 : 0).toFixed(2) + '%');
    }
    const curEl = $('#npCur'), durEl = $('#npDur');
    if (curEl) curEl.textContent = fmtTime(ct);
    if (durEl) durEl.textContent = fmtTime(dur);
    const bar = $('#miniBar');
    if (bar) bar.style.width = (dur ? Math.min(100, ct / dur * 100) : 0).toFixed(2) + '%';
  }
  function updatePlayerUI() {
    const e = S.player.id ? epOf(S.player.id) : null;
    $('#playerEmpty').hidden = !!e;
    $('#playerBody').hidden = !e;
    updateMini();
    if (!e) return;
    const c = S.cats[e.cat] || { name: '', color: 'var(--accent)' };
    const npCat = $('#npCat');
    npCat.textContent = c.name; npCat.style.setProperty('--c', c.color);
    $('#npEpno').textContent = e.n != null ? '제' + e.n + '회' : '즉문즉설';
    $('#npTitle').textContent = e.q;
    $('#npSub').textContent = fmtDate(e.date) + ' · ' + fmtDur(e.dur) + ' · ' + c.name;
    $('#npSummary').textContent = e.sum || '';
    $('#npSummary').classList.remove('is-open');
    $('#npTopics').innerHTML = (e.topics || []).slice(0, 6).map((t) => '<button type="button" class="topic-chip" data-topic="' + t + '">#' + esc((S.topics[t] || {}).name || t) + '</button>').join('');
    const liked = S.likes.has(e.id);
    const likeBtn = $('#npLike');
    likeBtn.classList.toggle('is-on', liked);
    likeBtn.setAttribute('aria-pressed', liked ? 'true' : 'false');
    likeBtn.querySelector('use').setAttribute('href', liked ? '#i-heart-fill' : '#i-heart');
    $('#npLink').href = e.link || 'https://www.jungto.org';
    const saved = S.offline.saved.has(e.id), saving = S.offline.saving.has(e.id);
    $('#npOfflineLabel').textContent = saved ? '오프라인 저장됨' : saving ? '저장 중…' : '오프라인 저장';
    $('#npOffline').classList.toggle('is-done', saved);
    $('#npOffline').querySelector('use').setAttribute('href', saved ? '#i-download-done' : '#i-download');
    $('#npQueueLabel').textContent = S.player.qlabel || '재생 목록';
    $('#npQueueNow').textContent = S.player.queue.length ? (S.player.qi + 1) + ' / ' + S.player.queue.length + ' · ' + e.q : e.q;
    $('#npSpeedLabel').textContent = (S.player.speed === 1 ? '1.0' : String(S.player.speed)) + '×';
    updateBalanceChip();
    $('#npRepeatLabel').textContent = S.player.repeat === 'all' ? '전체 반복' : S.player.repeat === 'one' ? '한 회 반복' : '반복 끔';
    $('#npRepeat').classList.toggle('is-on', S.player.repeat !== 'off');
    $('#npRepeat').querySelector('use').setAttribute('href', S.player.repeat === 'one' ? '#i-repeat1' : '#i-repeat');
    $('#npArtImg').src = e.art || ART;
    updateSleepUI();
    updateProgressUI();
    updatePlayUI();
    saveLast();
  }
  function updateMini() {
    const e = S.player.id ? epOf(S.player.id) : null;
    const mini = $('#mini');
    if (!e) { mini.hidden = true; return; }
    mini.hidden = false;
    const c = S.cats[e.cat] || { short: '' };
    $('#miniTitle').textContent = e.q;
    $('#miniSub').textContent = (e.n != null ? e.n + '회 · ' : '') + (c.short || '');
    const img = $('#miniArt');
    const src = e.art || ART;
    if (img.getAttribute('src') !== src) img.src = src;
    const icon = S.player.playing ? 'pause' : 'play';
    const mp = $('#miniPlay'); mp.querySelector('use').setAttribute('href', '#i-' + icon);
    mp.setAttribute('aria-label', S.player.playing ? '일시정지' : '재생');
    const dur = (isFinite(audio.duration) && audio.duration > 0) ? audio.duration : (e.dur || 0);
    $('#miniBar').style.width = (dur ? Math.min(100, (audio.currentTime || 0) / dur * 100) : 0).toFixed(2) + '%';
  }

  // ───────────── 좋아요 · 모음집 ─────────────
  function persistLikes() { store.set(STORE.like, Array.from(S.likes)); }
  function persistPlaylists() { store.set(STORE.pl, S.playlists); }
  function playlistById(id) { return S.playlists.find((p) => p.id === id) || null; }
  function toggleLike(id) {
    if (S.likes.has(id)) { S.likes.delete(id); toast('좋아요를 뺐어요'); }
    else { S.likes.add(id); toast('좋아요에 담았어요'); }
    persistLikes();
    updatePlayerUI();
    refreshOpenLists();
    if (S.tab === 'lib') renderLib();
  }
  function addToPlaylist(pid, epId) {
    const p = playlistById(pid);
    if (!p || !S.byId.has(epId)) return;
    if (p.ids.includes(epId)) { p.ids = p.ids.filter((x) => x !== epId); toast('‘' + p.name + '’에서 뺐어요'); }
    else { p.ids.push(epId); toast('‘' + p.name + '’에 담았어요'); }
    persistPlaylists();
    renderPlaylistSheet();
    if (S.tab === 'lib') renderLib();
  }
  function createPlaylist(name, epId) {
    const p = { id: uuid(), name: name.slice(0, 30), ids: epId ? [epId] : [], createdAt: Date.now() };
    S.playlists.unshift(p);
    persistPlaylists();
    return p;
  }

  // ───────────── 오프라인 저장 ─────────────
  function offMetaSave() { store.set(STORE.off, S.offline.meta); }
  function savedBytesNow() { let b = 0; for (const id of S.offline.saved) b += S.offline.meta[id] || (epOf(id) || {}).size || 0; return b; }
  async function refreshOfflineIndex() {
    if (!S.offline.supported) return;
    try {
      const cache = await caches.open(AUDIO_CACHE);
      const keys = await cache.keys();
      const urls = new Set(keys.map((r) => r.url));
      const saved = new Set();
      for (const e of S.eps) if (urls.has(e.audio)) saved.add(e.id);
      S.offline.saved = saved;
      const meta = {};
      for (const id of saved) { const m = S.offline.meta[id]; const e = epOf(id); meta[id] = m || (e ? e.size : 0) || 0; }
      S.offline.meta = meta;
      S.offline.bytes = savedBytesNow();
      offMetaSave();
    } catch (e) {}
  }
  async function putAudio(e, blob) {
    const cache = await caches.open(AUDIO_CACHE);
    const headers = { 'Content-Type': 'audio/mpeg', 'Content-Length': String(blob.size), 'Accept-Ranges': 'bytes' };
    await cache.put(new Request(e.audio), new Response(blob, { status: 200, statusText: 'OK', headers }));
  }
  function isSaved(id) { return S.offline.saved.has(id); }
  async function saveEpisode(id, opts) {
    opts = opts || {};
    const e = epOf(id);
    if (!e) return false;
    if (!S.offline.supported) { if (!opts.auto) toast('이 브라우저는 오프라인 저장을 지원하지 않아요'); return false; }
    if (S.offline.saved.has(id) || S.offline.saving.has(id)) return false;
    const B = S.offline.bulk;
    if (opts.bulk && (!B || B.cancelled)) return false;
    S.offline.saving.add(id);
    const ctrl = new AbortController();
    S.offline.ctrl = ctrl;
    const rec = { id: id, recv: 0, total: e.size || 0 };
    if (opts.bulk && B) B.current = rec;
    updateOfflineBadges();
    try {
      const res = await fetch(e.audio, { signal: ctrl.signal, mode: 'cors', cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const total = Number(res.headers.get('content-length')) || e.size || 0;
      rec.total = total || rec.total;
      let blob;
      if (res.body && res.body.getReader) {
        const reader = res.body.getReader();
        const chunks = [];
        let recv = 0;
        while (true) {
          const r = await reader.read();
          if (r.done) break;
          chunks.push(r.value);
          recv += r.value.byteLength;
          rec.recv = recv;
          if (opts.bulk) updateBulkPillThrottled();
        }
        blob = new Blob(chunks, { type: 'audio/mpeg' });
      } else {
        blob = await res.blob();
      }
      await putAudio(e, blob);
      S.offline.saved.add(id);
      S.offline.meta[id] = blob.size || rec.total || e.size || 0;
      S.offline.bytes = savedBytesNow();
      offMetaSave();
      if (opts.bulk && B && S.offline.bulk === B) { B.done = (B.done || 0) + 1; B.bytes = (B.bytes || 0) + (blob.size || 0); }
      return true;
    } catch (err) {
      if (err && err.name === 'AbortError') return false;
      if (!opts.auto && !opts.bulk) toast('저장하지 못했어요 · ' + ((err && err.message) || '네트워크 오류'));
      if (opts.bulk) S.offline.failed = id;
      return false;
    } finally {
      S.offline.saving.delete(id);
      if (S.offline.ctrl === ctrl) S.offline.ctrl = null;
      if (opts.bulk && B) B.current = null;
      updateOfflineBadges();
      if (S.tab === 'lib' && S.libSeg === 'offline') renderOfflinePane();
      if (opts.bulk) updateBulkPill();
    }
  }
  async function deleteSaved(id) {
    const e = epOf(id);
    if (!e) return;
    try {
      const cache = await caches.open(AUDIO_CACHE);
      await cache.delete(new Request(e.audio));
    } catch (err) {}
    S.offline.saved.delete(id);
    delete S.offline.meta[id];
    S.offline.bytes = savedBytesNow();
    offMetaSave();
    updateOfflineBadges();
    if (S.tab === 'lib' && S.libSeg === 'offline') renderOfflinePane();
  }
  async function clearAllOffline() {
    try { await caches.delete(AUDIO_CACHE); } catch (e) {}
    S.offline.saved = new Set(); S.offline.meta = {}; S.offline.bytes = 0; offMetaSave();
    cancelBulk();
    updateOfflineBadges();
    if (S.tab === 'lib' && S.libSeg === 'offline') renderOfflinePane();
    toast('오프라인 저장을 모두 비웠어요');
  }
  function updateOfflineBadges() {
    if (S.player.id) {
      const e = epOf(S.player.id);
      if (e) {
        const saved = S.offline.saved.has(e.id), saving = S.offline.saving.has(e.id);
        const lab = $('#npOfflineLabel');
        if (lab) {
          lab.textContent = saved ? '오프라인 저장됨' : saving ? '저장 중…' : '오프라인 저장';
          $('#npOffline').classList.toggle('is-done', saved);
          $('#npOffline').querySelector('use').setAttribute('href', saved ? '#i-download-done' : '#i-download');
        }
      }
    }
    updateNavDots();
  }
  function updateNavDots() {
    const libBtn = $('.nav-btn[data-tab="lib"]');
    if (!libBtn) return;
    let dot = libBtn.querySelector('.nav-dot');
    const active = !!(S.offline.bulk && !S.offline.bulk.cancelled);
    if (active && !dot) { dot = document.createElement('span'); dot.className = 'nav-dot'; libBtn.appendChild(dot); }
    if (!active && dot) dot.remove();
  }
  function scheduleAutoOffline(e) {
    if (!S.offline.auto || !S.offline.supported) return;
    if (S.offline.saved.has(e.id) || S.offline.saving.has(e.id)) return;
    if (S.offline.bulk && !S.offline.bulk.cancelled) return;
    if (typeof navigator.onLine === 'boolean' && !navigator.onLine) return;
    try { if (navigator.connection && navigator.connection.saveData) return; } catch (err) {}
    if (S.offline.bytes >= S.offline.budget) return;
    clearTimeout(S.offline.autoTimer);
    S.offline.autoTimer = setTimeout(async () => {
      if (!S.offline.auto) return;
      if (S.offline.saving.size) return;
      if (S.offline.bytes >= S.offline.budget) return;
      const ok = await saveEpisode(e.id, { auto: true });
      if (ok) {
        refreshOpenLists();
        toast('오프라인에 자동 저장했어요 · ' + fmtSize(S.offline.meta[e.id] || e.size));
      }
    }, 3000);
  }
  // ── 일괄 저장 ──
  let bulkRunning = false;
  let lastPillPaint = 0;
  function startBulk(ids, label) {
    const list = ids.filter((id) => S.byId.has(id) && !S.offline.saved.has(id));
    if (!list.length) { toast('이미 모두 오프라인 저장되어 있어요'); return; }
    if (!S.offline.supported) { toast('이 브라우저는 오프라인 저장을 지원하지 않아요'); return; }
    const totalBytes = sumSize(list);
    S.offline.bulk = { ids: list, label: label, total: list.length, done: 0, bytes: 0, totalBytes: totalBytes, active: true, cancelled: false, current: null, failedCount: 0, startedAt: Date.now() };
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) {}
    toast('오프라인 저장 시작 · ' + list.length + '개 · 약 ' + fmtSize(totalBytes));
    runBulk();
    if (S.tab === 'lib') renderOfflinePane();
    updateNavDots();
  }
  async function runBulk() {
    if (bulkRunning) return;
    bulkRunning = true;
    while (S.offline.bulk && !S.offline.bulk.cancelled) {
      const B = S.offline.bulk;
      if (!B.active) { await sleepMs(350); continue; }
      const next = B.ids.find((id) => !S.offline.saved.has(id) && !S.offline.saving.has(id));
      if (!next) break;
      if (!navigator.onLine) { B.pausedReason = 'offline'; break; }
      const ok = await saveEpisode(next, { bulk: true });
      if (!S.offline.bulk || S.offline.bulk !== B) break;
      if (!ok && !S.offline.saved.has(next)) {
        if (B.active && !B.cancelled) {
          B.failedCount = (B.failedCount || 0) + 1;
          if (B.failedCount >= 3) { B.pausedReason = 'error'; break; }
          await sleepMs(900);
        }
      } else {
        B.failedCount = 0;
      }
      updateBulkPill();
      // gentle pacing so playback never starves
      if (S.player.playing && !audio.paused) await sleepMs(250);
    }
    bulkRunning = false;
    const B = S.offline.bulk;
    if (B && !B.cancelled) {
      if (B.pausedReason === 'offline') { B.active = false; toast('인터넷 연결이 끊겨 일괄 저장을 잠시 멈췄어요'); }
      else if (B.pausedReason === 'error') { B.active = false; toast('일부 회차를 저장하지 못해 멈췄어요'); }
      else if (B.ids.every((id) => S.offline.saved.has(id))) {
        const doneB = B;
        S.offline.bulk = null;
        toast('오프라인 저장 완료 · ' + doneB.done + '개 · ' + fmtSize(doneB.bytes));
        if (S.tab === 'lib') renderOfflinePane();
      }
    }
    updateNavDots();
  }
  function pauseBulk() { const B = S.offline.bulk; if (!B) return; B.active = false; try { if (S.offline.ctrl) S.offline.ctrl.abort(); } catch (e) {} toast('일괄 저장을 잠시 멈췄어요'); }
  function resumeBulk() { const B = S.offline.bulk; if (!B) return; B.active = true; B.failedCount = 0; B.pausedReason = null; toast('일괄 저장을 다시 시작해요'); runBulk(); if (S.tab === 'lib') renderOfflinePane(); }
  function cancelBulk() {
    const B = S.offline.bulk;
    if (!B) return;
    B.cancelled = true;
    try { if (S.offline.ctrl) S.offline.ctrl.abort(); } catch (e) {}
    S.offline.bulk = null;
    updateNavDots();
    if (S.tab === 'lib') renderOfflinePane();
  }
  function updateBulkPillThrottled() {
    const now = Date.now() - lastPillPaint;
    if (now < 160) return;
    lastPillPaint = Date.now();
    updateBulkPill();
  }
  function updateBulkPill() {
    const el = $('#dlPill');
    if (!el || !S.offline.bulk) return;
    const B = S.offline.bulk;
    const cur = B.current ? B.current.recv : 0;
    const curTot = B.current ? B.current.total : 0;
    const doneCount = B.ids.filter((id) => S.offline.saved.has(id)).length;
    const pct = B.total ? Math.min(100, doneCount / B.total * 100) : 0;
    const curText = B.current ? ' · 현재 ' + (curTot ? Math.round(cur / curTot * 100) : 0) + '%' : (B.active ? '' : ' · 멈춤');
    el.innerHTML = '<span class="dl-pill-ico">' + ico('download') + '</span>' +
      '<div style="flex:1;min-width:0"><div><b>' + doneCount + ' / ' + B.total + '</b> · ' + fmtSize((B.bytes || 0) + cur) + ' / ' + fmtSize(B.totalBytes) + curText + '</div>' +
      '<div class="dl-bar" style="margin-top:5px"><i style="width:' + pct.toFixed(1) + '%"></i></div></div>' +
      '<button type="button" data-bulk-toggle>' + (B.active ? '일시정지' : '계속') + '</button>' +
      '<button type="button" data-bulk-cancel>취소</button>';
  }

  // ───────────── 렌더: 홈 ─────────────
  function renderHero() {
    const e = S.eps[0];
    if (!e) return;
    const c = S.cats[e.cat] || { name: '', short: '', color: 'var(--accent)' };
    const art = e.art || ART;
    $('#heroSlot').innerHTML =
      '<section class="hero" aria-label="최신 회차">' +
        '<div class="hero-top"><span class="hero-new">최신 회차</span><span class="hero-date">' + fmtDate(e.date) + ' · ' + fmtDur(e.dur) + '</span></div>' +
        '<div class="hero-card">' +
          '<div class="hero-art"><span class="art-fallback">' + ico('lotus') + '</span><img src="' + esc(art) + '" alt="법륜스님의 즉문즉설 공식 커버" decoding="async" onerror="this.style.display=\'none\'"></div>' +
          '<div>' +
            '<div class="ep-meta" style="margin:0 0 5px"><span class="cat-badge" style="--c:' + c.color + '">' + esc(c.name) + '</span>' + (e.n != null ? '<span>' + e.n + '회</span>' : '') + '</div>' +
            '<h1>' + esc(e.q) + '</h1>' +
          '</div>' +
        '</div>' +
        '<div class="hero-actions">' +
          '<button type="button" class="btn-primary" data-hero-play="' + e.id + '">' + ico('play') + '지금 듣기</button>' +
          '<button type="button" class="btn-ghost" data-hero-more="' + e.id + '">' + ico('more') + '회차 메뉴</button>' +
        '</div>' +
      '</section>';
  }
  function renderHomeCats() {
    $('#homeCatGrid').innerHTML = S.catList.map((c) =>
      '<div class="cat-card' + (c.id === 'mix' ? ' is-mix' : '') + '" style="--c:' + c.color + '" data-cat-open="' + c.id + '" role="button" tabindex="0" aria-label="' + esc(c.name) + ' ' + c.count + '개">' +
        '<span class="cat-ico">' + catIco(c) + '</span>' +
        '<span class="cat-name">' + esc(c.name) + '</span>' +
        '<span class="cat-sub">' + esc(c.sub) + '</span>' +
        '<span class="cat-foot">' +
          '<span class="cat-count"><b>' + c.count + '</b>개</span>' +
          '<button type="button" class="cat-play" data-cat-play="' + c.id + '" aria-label="' + esc(c.name) + ' 전체 재생">' + ico('play') + '전체 재생</button>' +
        '</span>' +
      '</div>').join('');
  }
  function renderHomeList() {
    const ids = sortIds(S.eps.map((e) => e.id), S.sort.home);
    const label = { new: '전체 · 최신순', num: '전체 · 회차순', short: '전체 · 짧은순' }[S.sort.home];
    $('#homeListEyebrow').textContent = '전체 회차 ' + S.total + '개';
    setList('home', { el: $('#homeList'), sentinel: $('#homeSentinel'), more: $('#homeMore'), ids: ids, label: label });
    syncSortChips($('#homeSort'), S.sort.home);
    $('#homeMoreBtn').onclick = () => appendChunk('home');
  }
  function renderHomeResume() {
    const items = resumeItems();
    const block = $('#homeResumeBlock');
    if (!items.length) { block.hidden = true; return; }
    block.hidden = false;
    $('#homeResume').innerHTML = items.slice(0, 8).map((it) => {
      const e = it.e, c = S.cats[e.cat] || { short: '', color: 'var(--accent)' };
      const pct = it.d ? Math.min(100, Math.round(it.p / it.d * 100)) : 0;
      return '<button type="button" class="resume-card" data-resume="' + e.id + '">' +
        '<span class="rc-top"><span class="cat-badge" style="--c:' + c.color + '">' + esc(c.short) + '</span><span>' + (e.n != null ? e.n + '회' : '') + '</span></span>' +
        '<span class="rc-title">' + esc(e.q) + '</span>' +
        '<span class="rc-bar"><i style="width:' + pct + '%"></i></span>' +
        '<span class="rc-time">' + fmtTime(it.p) + ' / ' + fmtTime(it.d) + ' · ' + pct + '%</span>' +
      '</button>';
    }).join('');
  }
  function resumeItems() {
    const arr = [];
    for (const id in S.progress) {
      const e = epOf(id); const pr = S.progress[id];
      if (!e || !pr || !(pr.p > 5)) continue;
      const d = pr.d || e.dur || 0;
      if (d && pr.p >= d - 5) continue;
      if (S.done.has(id)) continue;
      arr.push({ e: e, p: pr.p, d: d, t: pr.t || 0 });
    }
    arr.sort((a, b) => b.t - a.t);
    return arr;
  }

  // ───────────── 렌더: 검색 ─────────────
  function runSearch(q) {
    S.search = q;
    const query = q.trim().toLowerCase();
    if (!query) {
      $('#searchResults').hidden = true;
      $('#homeDefault').hidden = false;
      return;
    }
    $('#homeDefault').hidden = true;
    $('#searchResults').hidden = false;
    const tokens = query.split(/\s+/).map((t) => t.replace(/^#/, '')).filter(Boolean);
    const res = [];
    for (const e of S.eps) {
      if (!e._hay) {
        const c = S.cats[e.cat] || {};
        e._hay = (e.q + ' ' + (e.n != null ? e.n + ' ' + e.n + '회 ' : '') + ' ' + (e.tags || []).join(' ') + ' ' + (c.name || '') + ' ' + (c.short || '') + ' ' + (e.sum || '')).toLowerCase();
      }
      if (tokens.every((t) => e._hay.includes(t))) res.push(e.id);
    }
    S.searchBase = res;
    renderSearchList();
  }
  function renderSearchList() {
    const sorted = sortIds(S.searchBase, S.sort.search);
    $('#searchTitle').textContent = '‘' + S.search.trim() + '’ · ' + sorted.length + '개';
    $('#searchEmpty').hidden = sorted.length > 0;
    setList('search', { el: $('#searchList'), more: $('#searchMore'), ids: sorted, label: '검색 · ' + S.search.trim() });
    syncSortChips($('#searchSort'), S.sort.search);
    $('#searchMoreBtn').onclick = () => appendChunk('search');
  }

  // ───────────── 렌더: 카테고리 탭 ─────────────
  function renderCatsTab() {
    $('#catTotal').textContent = S.total;
    $('#catList').innerHTML = S.catList.map((c) => {
      const ids = S.eps.filter((e) => e.cat === c.id).map((e) => e.id);
      return '<div class="cat-row" style="--c:' + c.color + '">' +
        '<span class="cat-ico">' + catIco(c) + '</span>' +
        '<button type="button" class="cat-row-main" data-cat-open="' + c.id + '">' +
          '<span class="cat-row-name">' + esc(c.name) + '<span class="cat-row-count">' + c.count + '개</span></span>' +
          '<p class="cat-row-sub">' + esc(c.sub) + '</p>' +
        '</button>' +
        '<div class="cat-row-act">' +
          '<button type="button" class="cat-play" data-cat-play="' + c.id + '" aria-label="' + esc(c.name) + ' 전체 재생">' + ico('play') + '전체 재생</button>' +
          '<button type="button" class="cat-row-open" data-cat-open="' + c.id + '">목록 보기' + ico('back', '') + '</button>' +
        '</div>' +
      '</div>';
    }).join('');
    // 회전된 화살표 보정
    $$('#catList .cat-row-open svg').forEach((s) => { s.style.transform = 'rotate(180deg)'; });
    $('#topicCloud').innerHTML = S.topicList.filter((t) => t.count >= 3).map((t) =>
      '<button type="button" class="topic-chip" data-topic="' + t.id + '">#' + esc(t.name) + '<small>' + t.count + '</small></button>').join('');
  }
  function syncSortChips(row, mode) {
    if (!row) return;
    $$('.chip', row).forEach((c) => {
      const on = c.dataset.sort === mode;
      c.classList.toggle('is-on', on);
      c.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  // ───────────── 렌더: 컬렉션 ─────────────
  function openCollection(col) {
    S.collection = col;
    S.sort.col = 'new';
    renderCollection();
    showView('collection');
    try { history.pushState({ jmcol: true }, ''); } catch (e) {}
    window.scrollTo(0, 0);
  }
  function closeCollection(fromPop) {
    if (!S.collection) return;
    S.collection = null;
    showView(S.tab);
    if (!fromPop) { try { if (history.state && history.state.jmcol) history.back(); } catch (e) {} }
  }
  function renderCollection() {
    const col = S.collection;
    if (!col) return;
    let ids = [], hero = '', label = '';
    if (col.type === 'cat') {
      const c = S.cats[col.id];
      if (!c) { closeCollection(); return; }
      const base = S.eps.filter((e) => e.cat === col.id).map((e) => e.id);
      S.colBase = base;
      label = '카테고리 · ' + c.name;
      const totalBytes = sumSize(base);
      hero = '<div class="col-hero" style="--c:' + c.color + '">' +
        '<div class="col-hero-top"><span class="cat-ico">' + catIco(c) + '</span><div><h1>' + esc(c.name) + '</h1><p class="col-hero-sub">' + esc(c.sub) + '</p></div></div>' +
        '<div class="col-hero-stats"><span>총 <b>' + c.count + '</b>회</span><span class="dot" style="width:2px;height:2px;border-radius:50%;background:var(--text-3)"></span><span>총 듣기 시간 <b>' + fmtLong(sumDur(base)) + '</b></span><span>·</span><span>오프라인 <b>' + fmtSize(totalBytes) + '</b></span></div>' +
        '<div class="col-hero-actions">' +
          '<button type="button" class="btn-primary" data-col-play>' + ico('play') + '전체 재생</button>' +
          '<button type="button" class="btn-ghost" data-col-offline>' + ico('download') + '오프라인 일괄 저장</button>' +
        '</div>' +
      '</div>';
    } else if (col.type === 'topic') {
      const t = S.topics[col.id];
      if (!t) { closeCollection(); return; }
      const base = S.eps.filter((e) => (e.topics || []).includes(col.id)).map((e) => e.id);
      S.colBase = base;
      label = '주제 · ' + t.name;
      const totalBytes = sumSize(base);
      hero = '<div class="col-hero" style="--c:var(--accent)">' +
        '<div class="col-hero-top"><span class="cat-ico">' + ico('search') + '</span><div><h1>#' + esc(t.name) + '</h1><p class="col-hero-sub">이 주제가 담긴 이야기 모음</p></div></div>' +
        '<div class="col-hero-stats"><span>총 <b>' + base.length + '</b>회</span><span>·</span><span>총 듣기 시간 <b>' + fmtLong(sumDur(base)) + '</b></span><span>·</span><span>오프라인 <b>' + fmtSize(totalBytes) + '</b></span></div>' +
        '<div class="col-hero-actions">' +
          '<button type="button" class="btn-primary" data-col-play>' + ico('play') + '전체 재생</button>' +
          '<button type="button" class="btn-ghost" data-col-offline>' + ico('download') + '오프라인 일괄 저장</button>' +
        '</div>' +
      '</div>';
    }
    S.colLabel = label;
    $('#colHero').innerHTML = hero;
    const sorted = sortIds(S.colBase, S.sort.col);
    setList('col', { el: $('#colList'), sentinel: $('#colSentinel'), more: $('#colMore'), ids: sorted, label: label });
    syncSortChips($('#colSort'), S.sort.col);
    $('#colMoreBtn').onclick = () => appendChunk('col');
  }

  // ───────────── 렌더: 보관함 ─────────────
  function renderLib() {
    $$('#libSeg .seg-btn').forEach((b) => {
      const on = b.dataset.seg === S.libSeg;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    ['like', 'resume', 'lists', 'offline'].forEach((k) => { $('#pane-' + k).hidden = k !== S.libSeg; });
    if (S.libSeg === 'like') renderLikes();
    else if (S.libSeg === 'resume') renderResumePane();
    else if (S.libSeg === 'lists') renderPlaylistsPane();
    else renderOfflinePane();
  }
  function renderLikes() {
    const ids = S.eps.filter((e) => S.likes.has(e.id)).map((e) => e.id);
    $('#likeActions').innerHTML = ids.length ? '<button type="button" class="btn-primary sm" data-like-play>' + ico('play') + '좋아요 전체 재생</button><button type="button" class="btn-ghost" data-like-shuffle>' + ico('queue') + '무작위 재생</button>' : '';
    $('#likeEmpty').hidden = ids.length > 0;
    setList('likes', { el: $('#likeList'), ids: ids, label: '좋아요' });
  }
  function renderResumePane() {
    const items = resumeItems();
    const ids = items.map((it) => it.e.id);
    $('#resumeActions').innerHTML = ids.length ? '<button type="button" class="btn-primary sm" data-resume-play>' + ico('play') + '멈춘 곳부터 이어 듣기</button>' : '';
    $('#resumeEmpty').hidden = ids.length > 0;
    setList('resume', { el: $('#resumeList'), ids: ids, label: '이어 듣기' });
  }
  function renderPlaylistsPane() {
    const wrap = $('#listsWrap'), det = $('#playlistDetail'), empty = $('#listsEmpty');
    if (S.playlistOpen) {
      const p = playlistById(S.playlistOpen);
      if (!p) { S.playlistOpen = null; return renderPlaylistsPane(); }
      wrap.hidden = true; empty.hidden = true; det.hidden = false;
      const totalBytes = sumSize(p.ids);
      det.innerHTML =
        '<div class="pl-detail-head">' +
          '<button type="button" class="back-btn" data-pl-close>' + ico('back') + '<span>모음집</span></button>' +
          '<div class="pl-detail-title"><h2>' + esc(p.name) + '</h2><p>' + p.ids.length + '개 · ' + fmtLong(sumDur(p.ids)) + ' · 오프라인 ' + fmtSize(totalBytes) + '</p></div>' +
          '<button type="button" class="icon-btn" data-pl-rename="' + p.id + '" aria-label="이름 바꾸기">' + ico('pencil') + '</button>' +
          '<button type="button" class="icon-btn" data-pl-delete="' + p.id + '" aria-label="모음집 삭제">' + ico('trash') + '</button>' +
        '</div>' +
        '<div class="pane-actions">' +
          '<button type="button" class="btn-primary sm" data-pl-play="' + p.id + '"' + (p.ids.length ? '' : ' disabled') + '>' + ico('play') + '전체 재생</button>' +
          '<button type="button" class="btn-ghost" data-pl-offline="' + p.id + '"' + (p.ids.length ? '' : ' disabled') + '>' + ico('download') + '오프라인 저장</button>' +
        '</div>' +
        (p.ids.length ? '<div class="ep-list" id="plList"></div>' : '<div class="empty"><div class="empty-ico">' + ico('plus') + '</div><p class="empty-title">아직 비어 있어요</p><p class="empty-sub">회차의 ⋯ 메뉴에서 ‘모음집에 추가’로 담을 수 있어요.</p></div>');
      if (p.ids.length) setList('pl', { el: $('#plList'), ids: p.ids, label: '모음집 · ' + p.name, playlistId: p.id });
      return;
    }
    det.hidden = true; wrap.hidden = false;
    empty.hidden = S.playlists.length > 0;
    wrap.innerHTML = S.playlists.map((p) =>
      '<div class="pl-card">' +
        '<span class="pl-ico">' + ico('library') + '</span>' +
        '<button type="button" class="pl-main" data-pl-open="' + p.id + '"><div class="pl-name">' + esc(p.name) + '</div><div class="pl-meta">' + p.ids.length + '개 · ' + fmtLong(sumDur(p.ids)) + '</div></button>' +
        '<div class="pl-act">' +
          '<button type="button" class="pl-play" data-pl-play="' + p.id + '" aria-label="' + esc(p.name) + ' 전체 재생"' + (p.ids.length ? '' : ' disabled') + '>' + ico('play') + '</button>' +
          '<button type="button" class="icon-btn" data-pl-rename="' + p.id + '" aria-label="이름 바꾸기">' + ico('pencil') + '</button>' +
        '</div>' +
      '</div>').join('');
  }
  function renderOfflinePane() {
    const card = $('#offlineCard');
    const savedIds = S.eps.filter((e) => S.offline.saved.has(e.id)).map((e) => e.id);
    const B = S.offline.bulk;
    const quota = S.storageEstimate || null;
    let meterPct = 0;
    if (quota && quota.quota) meterPct = Math.min(100, quota.usage / quota.quota * 100);
    card.innerHTML =
      '<div class="oc-top"><span class="oc-title">' + ico('download') + '오프라인 저장된 회차</span><span class="oc-big">' + savedIds.length + '<small>곡 · ' + fmtSize(S.offline.bytes) + '</small></span></div>' +
      '<div class="oc-meter"><i style="width:' + Math.max(savedIds.length ? 2 : 0, meterPct) + '%"></i></div>' +
      '<div class="oc-sub">' + (quota && quota.quota ? '브라우저 사용량 ' + fmtSize(quota.usage) + ' / 여유 공간 약 ' + fmtSize(Math.max(0, quota.quota - quota.usage)) + '. ' : '') +
        '저장한 회차는 인터넷 없이 바로 재생됩니다. 전체 ' + S.total + '회를 모두 저장하면 약 ' + fmtSize(S.totalBytes) + '가 필요해요.</div>' +
      '<div class="oc-toggle"><div><b>재생한 회차 자동 저장</b><small>들은 회차를 최대 ' + fmtSize(S.offline.budget) + '까지 자동으로 저장해 둬요 (Wi-Fi 권장)</small></div>' +
        '<button type="button" class="switch" role="switch" aria-checked="' + (S.offline.auto ? 'true' : 'false') + '" id="autoOffSwitch" aria-label="재생한 회차 자동 저장"></button></div>';
    $('#offlineActions').innerHTML =
      '<div id="dlPillWrap" style="width:100%">' + (B && !B.cancelled ? '<div class="dl-pill" id="dlPill"></div>' : '') + '</div>' +
      (B && !B.cancelled ? '' : '<span style="font-size:11.5px;color:var(--text-3);line-height:1.5">카테고리 목록에서 ‘오프라인 일괄 저장’으로 한 주제를 통째로 받을 수도 있어요.</span>') +
      (savedIds.length ? '<button type="button" class="btn-ghost danger" data-off-clear style="margin-left:auto">' + ico('trash') + '저장된 음원 비우기</button>' : '');
    if (B && !B.cancelled) updateBulkPill();
    $('#offlineEmpty').hidden = savedIds.length > 0;
    setList('offline-list', { el: $('#offlineList'), ids: savedIds, label: '오프라인 저장됨' });
  }
  async function refreshStorageEstimate() {
    try { if (navigator.storage && navigator.storage.estimate) S.storageEstimate = await navigator.storage.estimate(); } catch (e) {}
  }

  // ───────────── 액션 시트들 ─────────────
  function openActions(id) {
    const e = epOf(id);
    if (!e) return;
    S.actId = id;
    const c = S.cats[e.cat] || { name: '' };
    $('#actEyebrow').textContent = (e.n != null ? '제' + e.n + '회' : '즉문즉설') + ' · ' + c.name;
    $('#actTitle').textContent = e.q;
    const liked = S.likes.has(id), saved = S.offline.saved.has(id), saving = S.offline.saving.has(id);
    const rows = [];
    rows.push('<button type="button" class="sheet-row" data-act="play">' + '<span class="sheet-ico">' + ico('play') + '</span><span><b>지금 듣기</b><small>' + fmtDur(e.dur) + ' · ' + fmtDate(e.date) + '</small></span></button>');
    rows.push('<button type="button" class="sheet-row' + (liked ? ' is-on' : '') + '" data-act="like"><span class="sheet-ico">' + ico(liked ? 'heart-fill' : 'heart') + '</span><span><b>' + (liked ? '좋아요 해제' : '좋아요') + '</b><small>보관함의 좋아요에 담기</small></span></button>');
    rows.push('<button type="button" class="sheet-row" data-act="playlist"><span class="sheet-ico">' + ico('plus') + '</span><span><b>모음집에 추가</b><small>나만의 모음집에 담기</small></span></button>');
    if (saved) rows.push('<button type="button" class="sheet-row" data-act="offline-del"><span class="sheet-ico">' + ico('download-done') + '</span><span><b>오프라인 저장 삭제</b><small>' + fmtSize(S.offline.meta[id] || e.size) + ' · 저장됨</small></span></button>');
    else if (saving) rows.push('<button type="button" class="sheet-row" data-act="offline-pause"><span class="sheet-ico">' + ico('download') + '</span><span><b>저장 중… 취소</b><small>오프라인 저장 진행 중</small></span></button>');
    else rows.push('<button type="button" class="sheet-row" data-act="offline"><span class="sheet-ico">' + ico('download') + '</span><span><b>오프라인 저장</b><small>' + fmtSize(e.size) + ' · 인터넷 없이 듣기</small></span></button>');
    rows.push('<button type="button" class="sheet-row" data-act="share"><span class="sheet-ico">' + ico('share') + '</span><span><b>공유</b><small>공식 회차 링크 복사</small></span></button>');
    if (e.link) rows.push('<a class="sheet-row" href="' + esc(e.link) + '" target="_blank" rel="noopener"><span class="sheet-ico">' + ico('info') + '</span><span><b>공식 페이지 열기</b><small>' + esc(e.link.replace(/^https?:\/\//, '')) + '</small></span></a>');
    $('#actList').innerHTML = rows.join('');
    openSheet('#sheetActions');
  }
  function updateActionsSheet() {
    if (!$('#sheetActions').hidden && S.actId) openActions(S.actId);
  }
  function openTimerSheet() { openSheet('#sheetTimer'); markTimerSheet(); }
  function markSpeedSheet() { $$('#speedList .sheet-row').forEach((r) => r.classList.toggle('is-on', parseFloat(r.dataset.speed) === S.player.speed)); }
  function markTimerSheet() {
    $$('#timerList .sheet-row').forEach((r) => {
      const v = r.dataset.timer;
      const on = (v === 'off' && !S.sleep.mode) || (v === 'episode' && S.sleep.mode === 'episode') || (S.sleep.mode === 'min' && r.querySelector('b').textContent.startsWith(v + '분'));
      r.classList.toggle('is-on', on);
    });
  }
  function openPlaylistSheet(epId) {
    S.plSheetEpId = epId;
    const e = epOf(epId);
    $('#plSheetTitle').textContent = e ? '‘' + e.q.slice(0, 22) + (e.q.length > 22 ? '…' : '') + '’ 담기' : '어디에 담을까요?';
    renderPlaylistSheet();
    openSheet('#sheetPlaylist');
  }
  function renderPlaylistSheet() {
    const epId = S.plSheetEpId;
    if (!epId) return;
    let html = '<button type="button" class="sheet-row" data-pl-new="1"><span class="sheet-ico">' + ico('plus') + '</span><span><b>새 모음집에 담기</b><small>새 이름을 지어 담아요</small></span></button>';
    if (S.playlists.length) {
      html += S.playlists.map((p) => {
        const has = p.ids.includes(epId);
        return '<button type="button" class="sheet-row' + (has ? ' is-on' : '') + '" data-pl-toggle="' + p.id + '">' +
          '<span class="sheet-ico">' + ico(has ? 'check' : 'library') + '</span>' +
          '<span><b>' + esc(p.name) + '</b><small>' + p.ids.length + '개 · ' + (has ? '담겨 있음 · 눌러서 빼기' : '눌러서 담기') + '</small></span>' +
          (has ? '<span class="sr-check">' + ico('check') + '</span>' : '') + '</button>';
      }).join('');
    }
    $('#plSheetList').innerHTML = html;
  }
  function openNameSheet(mode, playlistId, epId) {
    S.nameSheet = { mode: mode, playlistId: playlistId || null, epId: epId || null };
    const p = playlistId ? playlistById(playlistId) : null;
    $('#nameEyebrow').textContent = mode === 'rename' ? '모음집 이름 바꾸기' : '새 모음집';
    $('#nameTitle').textContent = mode === 'rename' ? '새 이름을 지어 주세요' : '어떤 이름으로 담을까요?';
    $('#nameInput').value = p ? p.name : '';
    $('#nameSubmit').textContent = mode === 'rename' ? '바꾸기' : '만들기';
    openSheet('#sheetName');
    setTimeout(() => { try { $('#nameInput').focus(); } catch (e) {} }, 120);
  }
  function openQueueSheet() {
    renderQueueSheet();
    openSheet('#sheetQueue');
  }
  function renderQueueSheet() {
    const q = S.player.queue, qi = S.player.qi;
    $('#queueSheetTitle').textContent = (S.player.qlabel || '재생 목록') + ' · ' + (q.length ? (qi + 1) + ' / ' + q.length : '비어 있음');
    const start = Math.max(0, Math.min(qi - 8, q.length - 120));
    const end = Math.min(q.length, start + 120);
    let html = '';
    if (start > 0) html += '<div class="oc-sub" style="padding:6px 8px">앞선 ' + start + '개 회차는 생략했어요</div>';
    for (let i = start; i < end; i++) {
      const e = epOf(q[i]); if (!e) continue;
      const on = i === qi;
      html += '<button type="button" class="sheet-row' + (on ? ' is-on' : '') + '" data-queue-jump="' + i + '">' +
        '<span class="sheet-ico">' + ico(on ? 'disc' : 'play') + '</span>' +
        '<span><b>' + esc(e.q) + (on ? '<span class="sr-now">지금</span>' : '') + '</b><small>' + (e.n != null ? e.n + '회 · ' : '') + fmtDur(e.dur) + '</small></span></button>';
    }
    if (end < q.length) html += '<div class="oc-sub" style="padding:6px 8px">뒤에 ' + (q.length - end) + '개 회차가 더 있어요</div>';
    if (!q.length) html = '<div class="empty"><p class="empty-title">재생 목록이 비어 있어요</p></div>';
    $('#queueSheetList').innerHTML = html;
  }
  function refreshQueueSheetIfOpen() { if (!$('#sheetQueue').hidden) renderQueueSheet(); }
  function openInfoSheet() {
    const m = S.data.meta;
    $('#infoBody').innerHTML =
      '<p><b>' + esc(m.feedTitle) + '</b> 공식 팟캐스트를 주제별로 골라 듣는 플레이어입니다. 음원은 정토회가 Libsyn으로 배포하는 공식 RSS 피드의 오디오를 그대로 스트리밍합니다.</p>' +
      '<h4>제공 정보</h4><ul>' +
      '<li>수록 회차 <b>' + m.total + '회</b> · 최신 <b>' + fmtDate(m.latestDate) + '</b></li>' +
      '<li>카탈로그 갱신: ' + esc((m.generatedAt || '').replace('T', ' ').slice(0, 16)) + ' (정토회 RSS 기준)</li>' +
      '<li>공식 RSS: <a href="' + m.feedUrl + '" target="_blank" rel="noopener">rss.libsyn.com</a></li>' +
      '<li>카테고리 10개는 회차 제목·해시태그·설명을 바탕으로 자동 분류한 것이며, 한 회차는 대표 카테고리 하나에 담깁니다.</li>' +
      '</ul>' +
      '<h4>공식 링크</h4><ul>' +
      '<li><a href="' + m.homepage + '" target="_blank" rel="noopener">정토회 jungto.org</a></li>' +
      '<li><a href="' + m.youtube1 + '" target="_blank" rel="noopener">유튜브 · 법륜스님의 희망세상만들기</a></li>' +
      '<li><a href="' + m.youtube2 + '" target="_blank" rel="noopener">유튜브 · 정토회 JUNGTO</a></li>' +
      '</ul>' +
      '<h4>저작권</h4><p>' + esc(m.copyright) + ' · 저작권법에 의해 보호를 받는 저작물이므로 무단전재와 복제를 금합니다. 이 앱은 음원을 복제·재배포하지 않으며 공식 배포 URL을 재생만 합니다.</p>' +
      '<h4>오프라인 저장</h4><p>저장한 회차는 이 기기의 브라우저 Cache Storage(이 앱 전용)에만 보관되며, 보관함의 ‘오프라인’ 탭에서 언제든 지울 수 있습니다.</p>';
    openSheet('#sheetInfo');
  }

  // ───────────── 테마 ─────────────
  function setTheme(t) {
    S.theme = t;
    document.documentElement.setAttribute('data-theme', t);
    store.setRaw(STORE.theme, t);
    const meta = $('#themeColorMeta');
    if (meta) meta.setAttribute('content', t === 'sepia' ? '#f4eee2' : '#0b0908');
    const use = $('#btnTheme use');
    if (use) use.setAttribute('href', t === 'sepia' ? '#i-sun' : '#i-moon');
  }
  function toggleTheme() { setTheme(S.theme === 'sepia' ? 'night' : 'sepia'); }

  // ───────────── 뷰 전환 ─────────────
  function showView(name) {
    $$('.view').forEach((v) => v.classList.toggle('is-active', v.dataset.view === name));
    document.body.classList.toggle('on-player', name === 'player');
    const tabForNav = name === 'collection' ? null : name;
    $$('.nav-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === tabForNav));
  }
  function showTab(tab) {
    if (S.collection) { S.collection = null; try { if (history.state && history.state.jmcol) history.back(); } catch (e) {} }
    const changed = S.tab !== tab;
    S.tab = tab;
    showView(tab);
    if (tab === 'player') updatePlayerUI();
    if (tab === 'lib') { renderLib(); refreshStorageEstimate().then(() => { if (S.tab === 'lib' && S.libSeg === 'offline') renderOfflinePane(); }); }
    if (tab === 'cats') renderCatsTab();
    if (changed) window.scrollTo(0, 0);
  }

  // ───────────── 이벤트: 위임 ─────────────
  document.addEventListener('click', (ev) => {
    const t = ev.target;
    const closeEl = t.closest('[data-close-sheet]');
    if (closeEl) { closeSheets(); return; }
    const tabBtn = t.closest('.nav-btn');
    if (tabBtn) { showTab(tabBtn.dataset.tab); return; }
    const chip = t.closest('.sort-row .chip');
    if (chip) {
      const row = chip.closest('.sort-row');
      const mode = chip.dataset.sort;
      if (row.id === 'homeSort') { S.sort.home = mode; renderHomeList(); }
      else if (row.id === 'searchSort') { S.sort.search = mode; renderSearchList(); }
      else if (row.id === 'colSort') { S.sort.col = mode; renderCollection(); }
      return;
    }
    const catPlay = t.closest('[data-cat-play]');
    if (catPlay) {
      ev.stopPropagation();
      const id = catPlay.dataset.catPlay;
      const c = S.cats[id]; if (!c) return;
      const ids = S.eps.filter((e) => e.cat === id).map((e) => e.id);
      playQueue(ids, 0, '카테고리 · ' + c.name);
      toast('‘' + c.name + '’ 전체 재생 · ' + ids.length + '회');
      return;
    }
    const catOpen = t.closest('[data-cat-open]');
    if (catOpen) { openCollection({ type: 'cat', id: catOpen.dataset.catOpen }); return; }
    const topicBtn = t.closest('[data-topic]');
    if (topicBtn) { openCollection({ type: 'topic', id: topicBtn.dataset.topic }); return; }
    const heroPlay = t.closest('[data-hero-play]');
    if (heroPlay) { const ids = S.eps.map((e) => e.id); playQueue(ids, 0, '전체 · 최신순'); return; }
    const heroMore = t.closest('[data-hero-more]');
    if (heroMore) { openActions(heroMore.dataset.heroMore); return; }
    const resume = t.closest('[data-resume]');
    if (resume) { const id = resume.dataset.resume; const items = resumeItems(); const ids = items.map((it) => it.e.id); playQueue(ids, Math.max(0, ids.indexOf(id)), '이어 듣기'); return; }
    const likePlay = t.closest('[data-like-play]');
    if (likePlay) { const ids = S.eps.filter((e) => S.likes.has(e.id)).map((e) => e.id); if (ids.length) playQueue(ids, 0, '좋아요'); return; }
    const likeShuffle = t.closest('[data-like-shuffle]');
    if (likeShuffle) { const ids = S.eps.filter((e) => S.likes.has(e.id)).map((e) => e.id); for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; } if (ids.length) playQueue(ids, 0, '좋아요 · 무작위'); return; }
    const resumePlay = t.closest('[data-resume-play]');
    if (resumePlay) { const ids = resumeItems().map((it) => it.e.id); if (ids.length) playQueue(ids, 0, '이어 듣기'); return; }
    const colPlay = t.closest('[data-col-play]');
    if (colPlay) { const ids = sortIds(S.colBase, S.sort.col); if (ids.length) playQueue(ids, 0, S.colLabel); return; }
    const colOff = t.closest('[data-col-offline]');
    if (colOff) {
      const ids = S.colBase.slice();
      const remain = ids.filter((id) => !S.offline.saved.has(id));
      if (!remain.length) { toast('이미 모두 오프라인 저장되어 있어요'); return; }
      askConfirm({
        eyebrow: '오프라인 일괄 저장', title: '‘' + S.colLabel.replace(/^[^·]+·\s*/, '') + '’ ' + remain.length + '회를 저장할까요?',
        body: '필요한 공간은 약 <b>' + fmtSize(sumSize(remain)) + '</b>예요. Wi-Fi 환경을 권장하고, 진행 중에는 보관함의 ‘오프라인’ 탭에서 멈추거나 취소할 수 있어요.',
        ok: '저장 시작', onOk: () => startBulk(ids, S.colLabel),
      });
      return;
    }
    // 회차 목록: 모음집 조작
    const plUp = t.closest('[data-pl-up]');
    if (plUp) { moveInPlaylist(S.playlistOpen, plUp.dataset.plUp, -1); return; }
    const plDown = t.closest('[data-pl-down]');
    if (plDown) { moveInPlaylist(S.playlistOpen, plDown.dataset.plDown, 1); return; }
    const plRem = t.closest('[data-pl-remove]');
    if (plRem) {
      const p = playlistById(S.playlistOpen); if (!p) return;
      p.ids = p.ids.filter((x) => x !== plRem.dataset.plRemove);
      persistPlaylists(); renderPlaylistsPane(); toast('모음집에서 뺐어요'); return;
    }
    const more = t.closest('[data-more]');
    if (more) { openActions(more.dataset.more); return; }
    const playBtn = t.closest('[data-play]');
    if (playBtn) {
      const id = playBtn.dataset.play;
      const listEl = playBtn.closest('.ep-list');
      if (S.player.id === id) { togglePlay(); return; }
      playFromList(listEl, id);
      return;
    }
    const epRow = t.closest('[data-ep-row]');
    if (epRow) { playFromList(epRow.closest('.ep-list'), epRow.dataset.epRow); return; }

    // 보관함: 모음집 카드/상세
    const plOpen = t.closest('[data-pl-open]');
    if (plOpen) { S.playlistOpen = plOpen.dataset.plOpen; renderPlaylistsPane(); return; }
    const plClose = t.closest('[data-pl-close]');
    if (plClose) { S.playlistOpen = null; renderPlaylistsPane(); return; }
    const plPlay = t.closest('[data-pl-play]');
    if (plPlay) {
      const p = playlistById(plPlay.dataset.plPlay);
      if (p && p.ids.length) playQueue(p.ids, 0, '모음집 · ' + p.name); else toast('모음집이 비어 있어요');
      return;
    }
    const plRename = t.closest('[data-pl-rename]');
    if (plRename) { openNameSheet('rename', plRename.dataset.plRename); return; }
    const plDelete = t.closest('[data-pl-delete]');
    if (plDelete) {
      const p = playlistById(plDelete.dataset.plDelete); if (!p) return;
      askConfirm({ eyebrow: '모음집 삭제', title: '‘' + p.name + '’을(를) 삭제할까요?', body: '모음집에 담긴 <b>' + p.ids.length + '개</b> 회차가 목록에서 사라져요. 좋아요·오프라인 저장은 그대로 남아요.', ok: '삭제', danger: true, onOk: () => { S.playlists = S.playlists.filter((x) => x.id !== p.id); persistPlaylists(); S.playlistOpen = null; renderPlaylistsPane(); toast('모음집을 삭제했어요'); } });
      return;
    }
    const plOffline = t.closest('[data-pl-offline]');
    if (plOffline) {
      const p = playlistById(plOffline.dataset.plOffline); if (!p) return;
      const remain = p.ids.filter((id) => !S.offline.saved.has(id));
      if (!remain.length) { toast('이미 모두 오프라인 저장되어 있어요'); return; }
      askConfirm({ eyebrow: '오프라인 저장', title: '‘' + p.name + '’ ' + remain.length + '회를 저장할까요?', body: '필요한 공간은 약 <b>' + fmtSize(sumSize(remain)) + '</b>예요.', ok: '저장 시작', onOk: () => startBulk(p.ids, '모음집 · ' + p.name) });
      return;
    }
    // 새 모음집
    if (t.closest('#newPlaylistBtn')) { openNameSheet('create', null, null); return; }
    // 오프라인 탭
    const offClear = t.closest('[data-off-clear]');
    if (offClear) {
      askConfirm({ eyebrow: '오프라인 저장 비우기', title: '저장된 음원 ' + S.offline.saved.size + '곡을 모두 지울까요?', body: '약 <b>' + fmtSize(S.offline.bytes) + '</b>가 기기에서 비워져요. 좋아요·모음집 목록은 그대로 남아요.', ok: '모두 지우기', danger: true, onOk: () => clearAllOffline() });
      return;
    }
    const bulkToggle = t.closest('[data-bulk-toggle]');
    if (bulkToggle) { const B = S.offline.bulk; if (B) { if (B.active) pauseBulk(); else resumeBulk(); } return; }
    const bulkCancel = t.closest('[data-bulk-cancel]');
    if (bulkCancel) { cancelBulk(); toast('일괄 저장을 취소했어요'); return; }

    // 시트: 회차 액션
    const act = t.closest('[data-act]');
    if (act) {
      const id = S.actId; if (!id) return;
      const a = act.dataset.act;
      if (a === 'play') { closeSheets(); const L = null; playQueue([id], 0, '재생 목록'); }
      else if (a === 'like') { toggleLike(id); updateActionsSheet(); }
      else if (a === 'playlist') { closeSheets(); openPlaylistSheet(id); }
      else if (a === 'offline') { closeSheets(); saveEpisode(id).then((ok) => { if (ok) { toast('오프라인에 저장했어요 · ' + fmtSize(S.offline.meta[id] || 0)); refreshOpenLists(); } }); }
      else if (a === 'offline-del') { closeSheets(); deleteSaved(id).then(() => { toast('오프라인 저장을 삭제했어요'); refreshOpenLists(); }); }
      else if (a === 'offline-pause') { closeSheets(); cancelBulkFor(id); }
      else if (a === 'share') { shareEpisode(epOf(id)); }
      return;
    }
    // 시트: 타이머
    const timer = t.closest('[data-timer]');
    if (timer) { setSleep(timer.dataset.timer); closeSheets(); markTimerSheet(); return; }
    // 시트: 모음집 선택
    if (t.closest('[data-pl-new]')) { const epId = S.plSheetEpId; closeSheets(); openNameSheet('create', null, epId); return; }
    const plToggle = t.closest('[data-pl-toggle]');
    if (plToggle) { addToPlaylist(plToggle.dataset.plToggle, S.plSheetEpId); return; }
    // 시트: 대기열 점프
    const qj = t.closest('[data-queue-jump]');
    if (qj) { const i = parseInt(qj.dataset.queueJump, 10); S.player.qi = i; loadEpisode(S.player.queue[i], { autoplay: true }); closeSheets(); return; }
    // 확인 시트
    if (t.closest('#confirmOk')) { const cb = S.confirmCb; S.confirmCb = null; closeSheets(); if (cb) cb(); return; }
    if (t.closest('#confirmCancel')) { S.confirmCb = null; closeSheets(); return; }
    // 자동 저장 스위치
    const sw = t.closest('#autoOffSwitch');
    if (sw) {
      S.offline.auto = !S.offline.auto;
      S.settings.auto = S.offline.auto;
      store.set(STORE.set, S.settings);
      sw.setAttribute('aria-checked', S.offline.auto ? 'true' : 'false');
      toast(S.offline.auto ? '재생한 회차 자동 저장을 켰어요' : '재생한 회차 자동 저장을 껐어요');
      return;
    }
    // 플레이어 툴
    if (t.closest('#npBalance')) { toggleBalance(); return; }
    if (t.closest('#npSpeed')) { markSpeedSheet(); openSheet('#sheetSpeed'); return; }
    const spd = t.closest('[data-speed]');
    if (spd) { setSpeed(parseFloat(spd.dataset.speed)); closeSheets(); return; }
    if (t.closest('#npTimer')) { markTimerSheet(); openSheet('#sheetTimer'); return; }
    if (t.closest('#npRepeat')) { cycleRepeat(); return; }
    if (t.closest('#npPlaylist')) { if (S.player.id) openPlaylistSheet(S.player.id); return; }
    if (t.closest('#npOffline')) {
      const id = S.player.id; if (!id) return;
      if (S.offline.saved.has(id)) { askConfirm({ eyebrow: '오프라인 저장', title: '이 회차의 오프라인 저장을 삭제할까요?', body: '‘' + esc((epOf(id) || {}).q || '') + '’ · ' + fmtSize(S.offline.meta[id] || 0), ok: '삭제', danger: true, onOk: () => deleteSaved(id).then(() => { toast('오프라인 저장을 삭제했어요'); refreshOpenLists(); }) }); }
      else if (S.offline.saving.has(id)) { toast('저장 중이에요…'); }
      else saveEpisode(id).then((ok) => { if (ok) toast('오프라인에 저장했어요 · ' + fmtSize(S.offline.meta[id] || 0)); });
      return;
    }
    const infoBtn = t.closest('#btnInfo');
    if (infoBtn) { openInfoSheet(); return; }
    // 타이머 시트
    if (t.closest('#sheetTimer')) return;
  });

  // 키보드(접근성): role=button 행에서 Enter/Space
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const row = ev.target.closest && ev.target.closest('[data-ep-row], [data-cat-open]');
    if (row && ev.target === row) { ev.preventDefault(); row.click(); }
  });

  function moveInPlaylist(pid, epId, dir) {
    const p = playlistById(pid); if (!p) return;
    const i = p.ids.indexOf(epId); const j = i + dir;
    if (i < 0 || j < 0 || j >= p.ids.length) return;
    const tmp = p.ids[i]; p.ids[i] = p.ids[j]; p.ids[j] = tmp;
    persistPlaylists();
    renderPlaylistsPane();
  }
  function cancelBulkFor(id) {
    // 개별 저장 취소가 아니라 일괄 저장 전체를 멈추지 않고 그 회차만 건너뛰도록 bulk의 목록에서 제외
    const B = S.offline.bulk;
    if (B) {
      B.ids = B.ids.filter((x) => x !== id);
      B.total = B.ids.length;
      if (S.offline.saving.has(id)) { try { if (S.offline.ctrl) S.offline.ctrl.abort(); } catch (e) {} }
      updateBulkPill();
    } else if (S.offline.saving.has(id)) { try { if (S.offline.ctrl) S.offline.ctrl.abort(); } catch (e) {} }
    if (S.tab === 'lib') renderOfflinePane();
  }
  async function shareEpisode(e) {
    if (!e) return;
    const url = e.link || 'https://www.jungto.org';
    const text = (e.n != null ? '제' + e.n + '회 ' : '') + e.q + ' — 법륜스님의 즉문즉설';
    try {
      if (navigator.share) { await navigator.share({ title: '법륜스님의 즉문즉설', text: text, url: url }); return; }
    } catch (err) { if (err && err.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text + ' ' + url); toast('링크를 복사했어요'); }
    catch (err) { toast('공식 페이지 주소: ' + url); }
  }

  // ───────────── 정적 요소 이벤트 ─────────────
  function bindStatic() {
    $('#brandBtn').addEventListener('click', () => showTab('home'));
    $('#btnTheme').addEventListener('click', toggleTheme);
    $('#goCatsBtn').addEventListener('click', () => showTab('cats'));
    $('#playerEmptyGo').addEventListener('click', () => showTab('cats'));
    $('#colBack').addEventListener('click', () => closeCollection(false));
    $('#sheetBackdrop').addEventListener('click', closeSheets);
    // 검색
    let searchTimer = null;
    const input = $('#searchInput');
    input.addEventListener('input', () => {
      const v = input.value;
      $('#searchClear').hidden = !v;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => runSearch(v), 110);
    });
    $('#searchClear').addEventListener('click', () => { input.value = ''; $('#searchClear').hidden = true; runSearch(''); input.focus(); });
    // 미니 플레이어
    $('#miniMain').addEventListener('click', () => showTab('player'));
    $('#miniPlay').addEventListener('click', (ev) => { ev.stopPropagation(); togglePlay(); });
    $('#miniNext').addEventListener('click', (ev) => { ev.stopPropagation(); stepQueue(1); });
    // 플레이어 컨트롤
    $('#npPlay').addEventListener('click', togglePlay);
    $('#npPrev').addEventListener('click', () => stepQueue(-1));
    $('#npNext').addEventListener('click', () => stepQueue(1));
    $('#npBack15').addEventListener('click', () => { seekBy(-15); });
    $('#npFwd30').addEventListener('click', () => { seekBy(30); });
    $('#npLike').addEventListener('click', () => { if (S.player.id) toggleLike(S.player.id); });
    $('#npQueueBtn').addEventListener('click', openQueueSheet);
    $('#npSummary').addEventListener('click', () => $('#npSummary').classList.toggle('is-open'));
    // 시크바
    const seek = $('#npSeek');
    seek.addEventListener('pointerdown', () => { S.player.seekHeld = true; });
    seek.addEventListener('input', () => {
      S.player.seekHeld = true;
      const dur = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : ((epOf(S.player.id) || {}).dur || 0);
      const t = dur * (Number(seek.value) / 1000);
      $('#npCur').textContent = fmtTime(t);
      seek.style.setProperty('--pct', (Number(seek.value) / 10).toFixed(2) + '%');
      if (dur) { try { audio.currentTime = t; } catch (e) {} }
    });
    const releaseSeek = () => { S.player.seekHeld = false; };
    seek.addEventListener('change', releaseSeek);
    seek.addEventListener('pointerup', releaseSeek);
    seek.addEventListener('pointercancel', releaseSeek);
    // 보관함 세그먼트
    $('#libSeg').addEventListener('click', (ev) => {
      const b = ev.target.closest('.seg-btn'); if (!b) return;
      S.libSeg = b.dataset.seg; S.playlistOpen = null;
      renderLib();
      if (S.libSeg === 'offline') refreshStorageEstimate().then(() => { if (S.libSeg === 'offline') renderOfflinePane(); });
    });
    // 모음집 이름 폼
    $('#nameForm').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const name = ($('#nameInput').value || '').trim();
      if (!name) { toast('이름을 입력해 주세요'); return; }
      const ns = S.nameSheet;
      if (ns.mode === 'rename' && ns.playlistId) {
        const p = playlistById(ns.playlistId);
        if (p) { p.name = name.slice(0, 30); persistPlaylists(); toast('모음집 이름을 바꿨어요'); }
      } else {
        const p = createPlaylist(name, ns.epId);
        toast(ns.epId ? '‘' + p.name + '’에 담았어요' : '‘' + p.name + '’ 모음집을 만들었어요');
        if (S.tab === 'lib') { S.libSeg = 'lists'; }
      }
      closeSheets();
      if (S.tab === 'lib') renderLib();
      refreshOpenLists();
    });
    // 뒤로가기
    window.addEventListener('popstate', () => { if (S.collection) closeCollection(true); });
    // 페이지 숨김/종료 시 저장
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { saveProgressNow(); saveLast(); } });
    window.addEventListener('pagehide', () => { saveProgressNow(); saveLast(); });
    window.addEventListener('beforeunload', () => { saveProgressNow(); });
    // online 복귀 시 일괄 저장 재개 안내
    window.addEventListener('online', () => { const B = S.offline.bulk; if (B && !B.active && B.pausedReason === 'offline') { B.pausedReason = null; resumeBulk(); } });
    // beforeinstallprompt
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); S.installPrompt = e; });
    // 이미지 실패 → 대체 엠블럼
    $('#npArtImg').addEventListener('error', () => { $('#npArt').classList.add('np-art-img-fail'); });
    $('#npArtImg').addEventListener('load', () => { $('#npArt').classList.remove('np-art-img-fail'); });
  }

  // ───────────── 데이터 로드 & 초기화 ─────────────
  function hydrate() {
    const d = S.data;
    S.eps = d.episodes;
    S.total = d.meta.total;
    S.totalBytes = S.eps.reduce((a, e) => a + (e.size || 0), 0);
    S.byId = new Map(S.eps.map((e) => [e.id, e]));
    S.catList = d.meta.categories.map((c) => Object.assign({}, c));
    S.cats = Object.fromEntries(S.catList.map((c) => [c.id, c]));
    S.topicList = d.meta.topics.slice();
    S.topics = Object.fromEntries(S.topicList.map((t) => [t.id, t]));
    // 저장된 것 정리 (없는 회차 제거)
    S.likes = new Set(Array.from(S.likes).filter((id) => S.byId.has(id)));
    S.done = new Set(Array.from(S.done).filter((id) => S.byId.has(id)));
    S.playlists = S.playlists.map((p) => ({ id: p.id, name: p.name, ids: p.ids.filter((id) => S.byId.has(id)), createdAt: p.createdAt }));
    const prog = {};
    for (const id in S.progress) if (S.byId.has(id)) prog[id] = S.progress[id];
    S.progress = prog;
    S.offline.auto = store.get(STORE.set, {}).auto !== false;
    S.offline.auto ? null : null;
  }
  function restoreLast() {
    const last = store.get(STORE.last, null);
    if (!last || !last.id || !S.byId.has(last.id)) return;
    S.player.speed = SPEEDS.includes(last.speed) ? last.speed : 1;
    S.player.repeat = ['off', 'all', 'one'].includes(last.repeat) ? last.repeat : 'off';
    let q = Array.isArray(last.queue) ? last.queue.filter((id) => S.byId.has(id)) : [];
    if (!q.includes(last.id)) q = [last.id];
    S.player.queue = q.length ? q : [last.id];
    S.player.qi = Math.max(0, Math.min(q.length - 1, S.player.queue.indexOf(last.id)));
    S.player.qlabel = last.qlabel || '재생 목록';
    loadEpisode(last.id, { autoplay: false });
  }
  async function init() {
    setTheme(S.theme);
    bindStatic();
    initMediaSession();
    setInterval(updateSleepUI, 700);
    try {
      const res = await fetch('./episodes.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      S.data = await res.json();
    } catch (err) {
      $('#heroSlot').innerHTML = '<div class="empty"><div class="empty-ico big">' + ico('lotus') + '</div><p class="empty-title">목록을 불러오지 못했어요</p><p class="empty-sub">인터넷에 연결한 뒤 다시 열어 주세요.</p><button type="button" class="btn-primary" onclick="location.reload()">다시 시도</button></div>';
      return;
    }
    hydrate();
    renderHero();
    renderHomeCats();
    renderHomeList();
    renderHomeResume();
    renderCatsTab();
    restoreLast();
    updatePlayerUI();
    updateMini();
    refreshOfflineIndex().then(() => {
      refreshOpenLists();
      if (S.tab === 'lib' && S.libSeg === 'offline') renderOfflinePane();
    });
    refreshStorageEstimate();
    // SW 등록
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      try {
        const reg = await navigator.serviceWorker.register('./sw.js');
        reg.addEventListener('updatefound', () => {});
      } catch (err) {}
    }
    // 해시 파라미터: ?tab=cats 등 (매니페스트 단축 링크)
    try {
      const sp = new URLSearchParams(location.search);
      if (sp.get('tab') && ['home', 'cats', 'player', 'lib'].includes(sp.get('tab'))) showTab(sp.get('tab'));
    } catch (e) {}
    // 외부에서 상태 확인용
    window.__jm = { S: S, audio: audio, playQueue: playQueue, loadEpisode: loadEpisode, setTheme: setTheme, showTab: showTab, saveEpisode: saveEpisode, deleteSaved: deleteSaved, startBulk: startBulk, setSleep: setSleep, openCollection: openCollection, toggleBalance: toggleBalance, balance: { state: balanceState, levels: balanceLevels }, state: () => ({ tab: S.tab, sort: S.sort, likes: Array.from(S.likes), playlists: S.playlists, progress: S.progress, done: Array.from(S.done), saved: Array.from(S.offline.saved), bulk: S.offline.bulk ? { done: S.offline.bulk.done, total: S.offline.bulk.total, active: S.offline.bulk.active } : null, player: { id: S.player.id, qi: S.player.qi, qlen: S.player.queue.length, qlabel: S.player.qlabel, speed: S.player.speed, repeat: S.player.repeat, playing: S.player.playing }, sleep: { mode: S.sleep.mode, endsAt: S.sleep.endsAt }, theme: S.theme }), loaded: true };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
