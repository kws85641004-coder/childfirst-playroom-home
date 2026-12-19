/* 아이퍼스트 플레이룸 블루투스 스피커 깨우기 공용 모듈
   뮤직 쉐어/블루투스 스피커가 절전 상태일 때 첫 음성 앞부분이 잘리는 것을 막는다.

   사용법:
     <script src="assets/bt-wake.js"></script>   (홈과 각 앱 iframe 모두에서 로드 가능)
     await BtWake.ensureSpeakerAwake();
     ... 음성/TTS 재생 ...
     if (window.BtWake) BtWake.markAudio();      // 음성이 나간 뒤 공백 타이머 리셋

   대기 규칙(무조건 대기 금지):
     - 끄기(off)·상시(keep)·홈 소리 끔: 대기 없이 즉시 resolve한다.
     - 워밍업(warm)·예비 신호음(signal): 마지막 오디오 후 2.5초 이상
       공백일 때만 선행 시간만큼 기다린다. 그보다 최근에 소리가 났으면
       신호를 다시 내지 않고 즉시 resolve한다.
     - 예외는 설정 화면 테스트 재생뿐이다: ensureSpeakerAwake({force:true})로
       공백 여부와 무관하게 현재 모드 그대로 한 번 재생한다.
     - nextWakeDelayMs(deadlineInMs): deadlineInMs 뒤 시점 기준으로 깨우기가
       필요하면 그 선행 시간(ms)을, 아니면 0을 준다. 8초 카운트 첫 숫자를
       선행 시간만큼 앞당겨 발화시켜 음성이 정시에 닿게 하는 보정용이다.

   모드 (localStorage ifirst_bt_wake_v1):
     off    - 깨우기 없음
     keep   - ① 상시 절전 방지: 120~400Hz 극미세 노이즈를 계속 흘림 (window.top에서만 1개)
     warm   - ② 음성 전 미세 워밍업: 선행 시간 동안 같은 극미세 노이즈
     signal - ③ 예비 신호음: 틱음/차임벨을 먼저 울리고 선행 시간만큼 기다림 (기본값,
              기존 '준비 음성 앞 예비 틱음' 동작 유지)

   - 실제 상태/오디오/seq/lastAudioAt는 window.top에 둔 객체를 모든 iframe이 공유한다.
     window.top 접근이 막히면 자기 window로 폴백한다.
   - 모바일 QR(?join=1) 페이지에서는 비활성이다.
   - 홈 소리 끔(ifirst_playroom_home_v1.soundOn === false)이면 상시 신호를 멈추고
     워밍업/신호음도 재생하지 않는다. 홈에서 소리를 토글한 뒤에는
     BtWake.refreshSoundOn()을 불러 주면 즉시 반영된다(storage 이벤트로도 감지).
   - FORCE_CLEANUP 수신 시 대기 중인 깨우기와 TTS만 취소한다.
     ① 상시 스트림은 부모 창에서 유지되므로 끊지 않는다.
*/
(function () {
  "use strict";

  var win = typeof window !== "undefined" ? window : null;
  if (!win) return;

  var SETTINGS_KEY = "ifirst_bt_wake_v1";
  var HOME_KEY = "ifirst_playroom_home_v1";
  var WAKE_GAP_MS = 2500;

  var DEFAULTS = {
    mode: "signal",
    keepLevel: "mid",
    warmLead: 0.5,
    signalType: "tick",
    signalLead: 0.5
  };
  var MODES = ["off", "keep", "warm", "signal"];
  var KEEP_DB = { low: -60, mid: -52, high: -44 };
  var WARM_DB = -48;
  var LEADS = [0.3, 0.5, 0.8];

  function dbToGain(db) { return Math.pow(10, db / 20); }
  function cloneSettings(s) {
    return {
      mode: s.mode, keepLevel: s.keepLevel, warmLead: s.warmLead,
      signalType: s.signalType, signalLead: s.signalLead
    };
  }
  function validLead(v, fallback) {
    var n = Number(v);
    for (var i = 0; i < LEADS.length; i++) {
      if (Math.abs(n - LEADS[i]) < 0.001) return LEADS[i];
    }
    return fallback;
  }
  /* 부분 설정을 base 위에 검증하며 합친다. 잘못된 값은 base 값을 유지한다. */
  function normalize(partial, base) {
    var p = partial && typeof partial === "object" ? partial : {};
    var b = base || DEFAULTS;
    return {
      mode: MODES.indexOf(p.mode) >= 0 ? p.mode : b.mode,
      keepLevel: KEEP_DB.hasOwnProperty(p.keepLevel) ? p.keepLevel : b.keepLevel,
      warmLead: validLead(p.warmLead, b.warmLead),
      signalType: (p.signalType === "tick" || p.signalType === "chime") ? p.signalType : b.signalType,
      signalLead: validLead(p.signalLead, b.signalLead)
    };
  }

  /* ---- 호스트(window.top) 결정 ---- */
  var host = win;
  try {
    if (win.top && win.top !== win) {
      /* 같은 출처면 공유 상태 슬롯에 접근할 수 있다. 막히면 자기 window 폴백. */
      void win.top.__ifirstBtWakeState;
      host = win.top;
    }
  } catch (e) { host = win; }
  var isTopWindow = host === win;

  function storage() {
    try { return win.localStorage || host.localStorage || null; } catch (e) { return null; }
  }
  function readJson(key) {
    try {
      var ls = storage();
      if (!ls) return null;
      var raw = ls.getItem(key);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch (e) { return null; }
  }
  function readSettingsFromStorage() {
    return normalize(readJson(SETTINGS_KEY), DEFAULTS);
  }
  function readSoundOn() {
    var home = readJson(HOME_KEY);
    return !(home && home.soundOn === false);
  }

  /* ---- 모바일 QR(?join=1) 가드: 이 창 또는 부모 창 주소에 join=1이면 비활성 ---- */
  function hasJoinParam(w) {
    try {
      var loc = w && w.location;
      if (!loc) return false;
      var text = String(loc.search || "") + String(loc.hash || "");
      return /(?:^|[?&#])join=1(?:&|#|$)/.test(text);
    } catch (e) { return false; }
  }
  var disabled = hasJoinParam(win) || (host !== win && hasJoinParam(host));

  if (disabled) {
    /* 상태/리스너/오디오를 만들지 않는 무동작 API. 설정 조회만 허용한다. */
    win.BtWake = {
      getSettings: function () { return readSettingsFromStorage(); },
      setSettings: function () { return readSettingsFromStorage(); },
      refreshSettings: function () { return readSettingsFromStorage(); },
      refreshSoundOn: function () { return readSoundOn(); },
      ensureSpeakerAwake: function () {
        return Promise.resolve({ ok: true, cancelled: false, disabled: true, mode: readSettingsFromStorage().mode, waitedMs: 0 });
      },
      cancelPending: function () { return false; },
      markAudio: function () { return 0; },
      shouldWake: function () { return false; },
      wakeLeadMs: function () { return 0; },
      nextWakeDelayMs: function () { return 0; },
      keepState: function () { return "off"; },
      testPlay: function () { return Promise.resolve({ ok: false, cancelled: false, disabled: true }); },
      onStateChange: function () { return function () {}; }
    };
    return;
  }

  /* ---- window.top 단일 공유 상태 ---- */
  var state = null;
  try { state = host.__ifirstBtWakeState || null; } catch (e) { state = null; }
  if (!state || typeof state !== "object") {
    state = {
      version: 1,
      settings: readSettingsFromStorage(),
      soundOn: readSoundOn(),
      ctx: null,
      noiseBuffer: null,
      noiseCtx: null,
      keepNodes: null,
      seq: 0,
      pending: null,
      testSeq: 0,
      lastAudioAt: 0,
      listeners: []
    };
    try { host.__ifirstBtWakeState = state; } catch (e) { host = win; isTopWindow = true; }
  } else {
    /* 옛 상태 객체에 빠진 필드가 있으면 채운다. */
    if (!state.settings) state.settings = readSettingsFromStorage();
    if (typeof state.soundOn !== "boolean") state.soundOn = readSoundOn();
    if (typeof state.seq !== "number") state.seq = 0;
    if (typeof state.testSeq !== "number") state.testSeq = 0;
    if (typeof state.lastAudioAt !== "number") state.lastAudioAt = 0;
    if (!state.listeners) state.listeners = [];
    if (!("pending" in state)) state.pending = null;
    if (!("keepNodes" in state)) state.keepNodes = null;
    if (!("ctx" in state)) state.ctx = null;
  }

  /* iframe이 제거돼도 대기 타이머가 살아 있도록 호스트 타이머를 쓴다. */
  function hostSetTimeout(fn, ms) {
    if (host && typeof host.setTimeout === "function") return host.setTimeout(fn, ms);
    return setTimeout(fn, ms);
  }
  function hostClearTimeout(id) {
    if (id === null || id === undefined) return;
    if (host && typeof host.clearTimeout === "function") host.clearTimeout(id);
    else clearTimeout(id);
  }

  /* ---- 상태 변경 알림 ---- */
  function keepStateInternal() {
    if (state.settings.mode !== "keep" || !state.soundOn) return "off";
    if (state.keepNodes && state.ctx && state.ctx.state === "running") return "on";
    return "waiting-touch";
  }
  function notify() {
    if (!state.listeners.length) return;
    var payload = {
      settings: cloneSettings(state.settings),
      soundOn: state.soundOn,
      keepState: keepStateInternal(),
      mode: state.settings.mode
    };
    var alive = [];
    state.listeners.forEach(function (entry) {
      if (entry.owner && entry.owner.closed) return; /* 제거된 iframe 콜백 정리 */
      alive.push(entry);
      try { entry.cb(payload); } catch (e) {}
    });
    state.listeners = alive;
  }

  /* ---- AudioContext ---- */
  function ensureCtx() {
    if (state.ctx && state.ctx.state !== "closed") return state.ctx;
    var AC = null;
    try { AC = host.AudioContext || host.webkitAudioContext; } catch (e) {}
    if (!AC) AC = win.AudioContext || win.webkitAudioContext;
    if (!AC) { state.ctx = null; return null; }
    try {
      state.ctx = new AC();
      state.noiseBuffer = null;
      state.noiseCtx = null;
      if (typeof state.ctx.addEventListener === "function") {
        state.ctx.addEventListener("statechange", function () { notify(); });
      }
    } catch (e) { state.ctx = null; }
    return state.ctx;
  }
  /* resume을 시도하되, 제스처가 없어 promise가 안 끝나도 호출자가 멈추지 않게 제한한다. */
  function resumeCtx(timeoutMs) {
    var ctx = ensureCtx();
    if (!ctx) return Promise.resolve(false);
    if (ctx.state === "running") return Promise.resolve(true);
    var attempt;
    try { attempt = ctx.resume(); } catch (e) { return Promise.resolve(false); }
    if (!attempt || typeof attempt.then !== "function") {
      return Promise.resolve(ctx.state === "running");
    }
    return new Promise(function (resolve) {
      var done = false;
      var finish = function () {
        if (done) return;
        done = true;
        resolve(ctx.state === "running");
      };
      attempt.then(finish, finish);
      hostSetTimeout(finish, typeof timeoutMs === "number" ? timeoutMs : 250);
    });
  }
  function noiseBuffer(ctx) {
    if (state.noiseBuffer && state.noiseCtx === ctx) return state.noiseBuffer;
    var rate = ctx.sampleRate || 44100;
    var buffer = ctx.createBuffer(1, rate * 2, rate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    state.noiseBuffer = buffer;
    state.noiseCtx = ctx;
    return buffer;
  }
  /* 120~400Hz 대역만 통과시킨다. 스피커 절전 해제에 필요한 저역 성분만 남기고
     사람 귀에 거슬리는 고역 잡음을 잘라낸다. 반환값은 체인 입력 노드. */
  function bandpassChain(ctx, destination) {
    var hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 120;
    hp.Q.value = 0.707;
    var lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 400;
    lp.Q.value = 0.707;
    hp.connect(lp);
    lp.connect(destination);
    return { input: hp, nodes: [hp, lp] };
  }
  function rampGain(gainNode, ctx, target, fadeSec) {
    var t = ctx.currentTime;
    try {
      gainNode.gain.cancelScheduledValues(t);
      gainNode.gain.setValueAtTime(gainNode.gain.value, t);
      gainNode.gain.linearRampToValueAtTime(target, t + fadeSec);
    } catch (e) {
      try { gainNode.gain.value = target; } catch (e2) {}
    }
  }
  function disconnectAll(nodes) {
    (nodes || []).forEach(function (n) {
      if (!n) return;
      try { if (typeof n.stop === "function") n.stop(); } catch (e) {}
      try { n.disconnect(); } catch (e) {}
    });
  }

  /* ---- ① 상시 절전 방지 (window.top에서만 시작, 정지는 어느 창에서든 가능) ---- */
  function startKeep() {
    if (!isTopWindow) return false;
    if (state.settings.mode !== "keep" || !state.soundOn) return false;
    var ctx = ensureCtx();
    if (!ctx) return false;
    var target = dbToGain(KEEP_DB[state.settings.keepLevel]);
    if (state.keepNodes) {
      rampGain(state.keepNodes.gain, ctx, target, 0.02);
      return true;
    }
    try {
      var gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(ctx.destination);
      var chain = bandpassChain(ctx, gain);
      var source = ctx.createBufferSource();
      source.buffer = noiseBuffer(ctx);
      source.loop = true;
      source.connect(chain.input);
      source.start();
      state.keepNodes = { source: source, gain: gain, filters: chain.nodes };
      rampGain(gain, ctx, target, 0.02);
      notify();
      return true;
    } catch (e) {
      state.keepNodes = null;
      return false;
    }
  }
  function stopKeep() {
    var nodes = state.keepNodes;
    if (!nodes) return false;
    state.keepNodes = null;
    var ctx = state.ctx;
    if (ctx && ctx.state !== "closed") rampGain(nodes.gain, ctx, 0, 0.02);
    /* 20ms 페이드가 끝난 뒤 노드를 해제한다. 재시작은 새 노드로 하므로 겹치지 않는다. */
    hostSetTimeout(function () {
      disconnectAll([nodes.source, nodes.gain].concat(nodes.filters || []));
    }, 45);
    notify();
    return true;
  }
  /* 현재 설정/소리 상태대로 상시 스트림을 맞춘다.
     iframe에서는 시작하지 않고, 모드가 keep이고 소리가 켜져 있으면
     부모가 돌리는 스트림을 건드리지 않는다(강도만 반영). */
  function applyKeep() {
    if (state.settings.mode !== "keep" || !state.soundOn) { stopKeep(); return; }
    if (isTopWindow) { startKeep(); return; }
    if (state.keepNodes && state.ctx) {
      rampGain(state.keepNodes.gain, state.ctx, dbToGain(KEEP_DB[state.settings.keepLevel]), 0.02);
    }
  }

  /* ---- 대기 중인 깨우기(seq) 관리 ---- */
  function settlePending(pending, result) {
    if (state.pending === pending) state.pending = null;
    if (pending.timer !== null) { hostClearTimeout(pending.timer); pending.timer = null; }
    pending.resolve(result);
  }
  /* invalidateTest: 테스트 재생의 후속 TTS까지 무효화할지 여부.
     ensureSpeakerAwake가 이전 대기를 교체할 때는 테스트를 건드리지 않는다
     (테스트 쪽은 wake.cancelled로 이미 취소됨을 안다). */
  function cancelPendingInternal(invalidateTest) {
    state.seq++;
    if (invalidateTest) state.testSeq++;
    var pending = state.pending;
    if (!pending) return false;
    if (pending.stopAudio) { try { pending.stopAudio(); } catch (e) {} }
    settlePending(pending, {
      ok: true, cancelled: true, mode: pending.mode,
      waitedMs: Date.now() - pending.startedAt
    });
    return true;
  }
  /* seq를 지정한 취소: 그 요청이 아직 대기 중일 때만 취소한다.
     이미 다른 요청(예: 시작 시퀀스·테스트)이 대기를 교체했으면 건드리지
     않으므로, 한쪽의 speechSynthesis.cancel()이 다른 쪽 깨우기를 끊지 않는다. */
  function cancelPendingSeq(seq) {
    var pending = state.pending;
    if (!pending || pending.seq !== seq) return false;
    return cancelPendingInternal(false);
  }

  /* ---- ② 음성 전 미세 워밍업 ---- */
  function playWarm(leadSec) {
    var ctx = ensureCtx();
    if (!ctx) return null;
    try {
      var gain = ctx.createGain();
      gain.connect(ctx.destination);
      var chain = bandpassChain(ctx, gain);
      var source = ctx.createBufferSource();
      source.buffer = noiseBuffer(ctx);
      source.loop = true;
      source.connect(chain.input);
      var t = ctx.currentTime;
      var target = dbToGain(WARM_DB);
      var fade = 0.015;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(target, t + fade);
      if (leadSec > fade * 2) gain.gain.setValueAtTime(target, t + leadSec - fade);
      gain.gain.linearRampToValueAtTime(0, t + leadSec);
      source.start(t);
      source.stop(t + leadSec + 0.02);
      var nodes = [source, gain].concat(chain.nodes);
      var stopped = false;
      source.onended = function () { if (!stopped) { stopped = true; disconnectAll(nodes); } };
      return function () {
        if (stopped) return;
        stopped = true;
        if (state.ctx && state.ctx.state !== "closed") rampGain(gain, state.ctx, 0, 0.015);
        hostSetTimeout(function () { disconnectAll(nodes); }, 30);
      };
    } catch (e) { return null; }
  }

  /* ---- ③ 예비 신호음 ---- */
  function playTone(ctx, type, freq, peak, decaySec, delaySec) {
    var t = ctx.currentTime + (delaySec || 0);
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + decaySec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + decaySec + 0.02);
    return [osc, gain];
  }
  function playSignal(signalType) {
    var ctx = ensureCtx();
    if (!ctx) return null;
    try {
      var nodes;
      if (signalType === "chime") {
        /* 차임벨: 사인 감쇠 + 약한 배음, 약 180ms '띵' */
        nodes = playTone(ctx, "sine", 1568, 0.10, 0.18, 0)
          .concat(playTone(ctx, "sine", 3136, 0.025, 0.10, 0));
      } else {
        /* 틱음: 기존 예비 틱음(1500Hz, 0.12)과 비슷한 우드블록 톤, 약 45ms */
        nodes = playTone(ctx, "triangle", 1500, 0.12, 0.045, 0)
          .concat(playTone(ctx, "sine", 3000, 0.03, 0.025, 0));
      }
      var stopped = false;
      hostSetTimeout(function () {
        if (!stopped) { stopped = true; disconnectAll(nodes); }
      }, 300);
      return function () {
        if (stopped) return;
        stopped = true;
        disconnectAll(nodes);
      };
    } catch (e) { return null; }
  }

  /* ---- 홈 soundOn / 저장 설정 동기화 ---- */
  function refreshSoundOn() {
    var next = readSoundOn();
    var changed = next !== state.soundOn;
    state.soundOn = next;
    if (!next) {
      if (changed || state.pending) cancelPendingInternal(true);
      stopKeep();
    } else {
      applyKeep();
    }
    if (changed) notify();
    return state.soundOn;
  }
  function syncSettingsFromStorage() {
    var next = readSettingsFromStorage();
    var changed = JSON.stringify(next) !== JSON.stringify(state.settings);
    if (changed) {
      var modeChanged = next.mode !== state.settings.mode;
      state.settings = next;
      if (modeChanged) cancelPendingInternal(true);
    }
    refreshSoundOn();
    if (changed) notify();
    return cloneSettings(state.settings);
  }

  /* ---- 공개 API ---- */
  function getSettings() { return cloneSettings(state.settings); }

  function setSettings(partial) {
    var prevMode = state.settings.mode;
    state.settings = normalize(partial, state.settings);
    try {
      var ls = storage();
      if (ls) ls.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    } catch (e) {}
    refreshSoundOn(); /* soundOn 재확인 + 상시 스트림 즉시 적용 */
    if (state.settings.mode !== prevMode) cancelPendingInternal(true);
    applyKeep();
    notify();
    return getSettings();
  }

  function markAudio() {
    state.lastAudioAt = Date.now();
    return state.lastAudioAt;
  }
  /* 워밍업/예비 신호음이 실제로 선행 대기를 만드는 경우의 선행 시간(ms).
     끄기·상시·홈 소리 끔이면 0 — 호출자는 기다릴 필요가 전혀 없다. */
  function wakeLeadMs() {
    refreshSoundOn();
    if (!state.soundOn) return 0;
    if (state.settings.mode === "warm") return Math.round(state.settings.warmLead * 1000);
    if (state.settings.mode === "signal") return Math.round(state.settings.signalLead * 1000);
    return 0;
  }
  /* deadlineInMs 뒤(음성이 닿아야 할 시점) 기준으로 공백이 2.5초 이상이면
     선행 시간, 아니면 0. 카운트 첫 숫자처럼 정시가 정해진 음성은 이 값만큼
     앞당겨 발화하면 깨우기 대기가 끝나 음성이 정시에 나온다. */
  function nextWakeDelayMs(deadlineInMs) {
    var lead = wakeLeadMs();
    if (!lead) return 0;
    if (!state.lastAudioAt) return lead;
    var at = Date.now() + Math.max(0, Number(deadlineInMs) || 0);
    return at - state.lastAudioAt >= WAKE_GAP_MS ? lead : 0;
  }
  function shouldWake() {
    return nextWakeDelayMs(0) > 0;
  }

  function ensureSpeakerAwake(opts) {
    refreshSoundOn();
    var mode = state.settings.mode;
    var token = opts && typeof opts === "object" && opts.token && typeof opts.token === "object"
      ? opts.token : null;
    if (token) token.seq = null;
    if (!state.soundOn || mode === "off") {
      /* 이전 모드에서 걸린 대기가 뒤늦게 울리지 않게 정리하고 즉시 진행한다. */
      cancelPendingInternal();
      return Promise.resolve({ ok: true, cancelled: false, mode: mode, waitedMs: 0, skipped: !state.soundOn });
    }
    if (mode === "keep") {
      /* 상시 스트림이 이미 스피커를 깨워 두므로 기다리지 않는다.
         resume은 걸어만 두고(첫 터치 전 suspended여도) 음성을 막지 않는다. */
      cancelPendingInternal();
      if (isTopWindow) startKeep();
      resumeCtx(250).then(function () { notify(); });
      return Promise.resolve({ ok: true, cancelled: false, mode: mode, waitedMs: 0, running: keepStateInternal() === "on" });
    }
    if (!(opts && opts.force) && !shouldWake()) {
      /* 최근 2.5초 안에 소리가 났으면 스피커가 깨어 있다: 신호 없이 즉시.
         새 요청이 이전 대기를 대체하므로 옛 대기는 취소해 늦은 음성을 막는다. */
      cancelPendingInternal();
      return Promise.resolve({ ok: true, cancelled: false, mode: mode, waitedMs: 0, skipped: true });
    }
    /* 새 호출은 이전 대기를 무효화한다. 이전 promise도 cancelled로 resolve된다. */
    cancelPendingInternal();
    var mySeq = ++state.seq;
    if (token) token.seq = mySeq;
    var leadSec = mode === "warm" ? state.settings.warmLead : state.settings.signalLead;
    var startedAt = Date.now();
    return new Promise(function (resolve) {
      var pending = {
        seq: mySeq, mode: mode, startedAt: startedAt,
        timer: null, stopAudio: null, resolve: resolve
      };
      state.pending = pending;
      resumeCtx(250); /* 기다리지 않는다. 선행 시간 자체가 깨우기 시간이다. */
      pending.stopAudio = mode === "warm"
        ? playWarm(leadSec)
        : playSignal(state.settings.signalType);
      markAudio();
      if (!pending.stopAudio && !state.ctx) {
        settlePending(pending, { ok: false, cancelled: false, mode: mode, waitedMs: 0 });
        return;
      }
      pending.timer = hostSetTimeout(function () {
        pending.timer = null;
        if (state.seq !== mySeq || state.pending !== pending) return;
        markAudio();
        settlePending(pending, {
          ok: true, cancelled: false, mode: mode,
          waitedMs: Date.now() - startedAt, lead: leadSec
        });
      }, Math.round(leadSec * 1000));
    });
  }

  function cancelTts() {
    [win, host].forEach(function (w) {
      try { if (w && w.speechSynthesis) w.speechSynthesis.cancel(); } catch (e) {}
    });
  }

  function testPlay() {
    refreshSoundOn();
    if (!state.soundOn) {
      return Promise.resolve({ ok: false, cancelled: false, skipped: true, mode: state.settings.mode });
    }
    /* 연속 호출 시 이전 테스트(대기 + TTS)를 취소하고 새로 시작한다. */
    cancelPendingInternal(true);
    cancelTts();
    var myTest = ++state.testSeq;
    /* 테스트 재생은 공백 여부와 무관하게 현재 설정 그대로 들려준다. */
    return ensureSpeakerAwake({ force: true }).then(function (wake) {
      if (wake.cancelled || state.testSeq !== myTest) {
        return { ok: false, cancelled: true, mode: state.settings.mode };
      }
      var synth = win.speechSynthesis || host.speechSynthesis;
      var Utterance = win.SpeechSynthesisUtterance || host.SpeechSynthesisUtterance;
      if (!synth || !Utterance) return { ok: false, cancelled: false, mode: state.settings.mode };
      return new Promise(function (resolve) {
        var finished = false;
        var finish = function (cancelled) {
          if (finished) return;
          finished = true;
          markAudio();
          resolve({ ok: !cancelled, cancelled: !!cancelled, mode: state.settings.mode });
        };
        try {
          var u = new Utterance("준비! 시작!");
          u.lang = "ko-KR";
          u.rate = 1.0;
          u.volume = 1.0;
          u.onend = function () { finish(state.testSeq !== myTest); };
          u.onerror = function () { finish(state.testSeq !== myTest); };
          markAudio();
          synth.speak(u);
          hostSetTimeout(function () { finish(state.testSeq !== myTest); }, 4000);
        } catch (e) { finish(false); }
      });
    });
  }

  var api = {
    getSettings: getSettings,
    setSettings: setSettings,
    refreshSettings: syncSettingsFromStorage,
    refreshSoundOn: refreshSoundOn,
    ensureSpeakerAwake: ensureSpeakerAwake,
    /* cancelPending() 전체 취소 / cancelPending(seq) 그 요청만 취소 */
    cancelPending: function (seq) {
      return typeof seq === "number" ? cancelPendingSeq(seq) : cancelPendingInternal(true);
    },
    markAudio: markAudio,
    shouldWake: shouldWake,
    wakeLeadMs: wakeLeadMs,
    nextWakeDelayMs: nextWakeDelayMs,
    keepState: function () {
      syncSettingsFromStorage();
      return keepStateInternal();
    },
    testPlay: testPlay,
    onStateChange: function (cb) {
      if (typeof cb !== "function") return function () {};
      var entry = { cb: cb, owner: win };
      state.listeners.push(entry);
      return function () {
        var i = state.listeners.indexOf(entry);
        if (i >= 0) state.listeners.splice(i, 1);
      };
    }
  };
  win.BtWake = api;

  /* ---- 창별 리스너 (같은 창에 두 번 로드돼도 한 번만) ---- */
  if (!win.__ifirstBtWakeBound) {
    win.__ifirstBtWakeBound = true;

    /* 첫 터치/클릭에서 AudioContext를 깨운다. 상시 모드면 스트림도 시작한다.
       iframe 안 터치는 부모 창으로 전파되지 않으므로 창마다 건다. */
    var onGesture = function () {
      refreshSoundOn();
      if (!state.soundOn || state.settings.mode === "off") return;
      if (state.settings.mode === "keep" && isTopWindow) startKeep();
      resumeCtx(250).then(function () { notify(); });
    };
    win.addEventListener("pointerdown", onGesture, true);
    win.addEventListener("click", onGesture, true);

    win.addEventListener("storage", function (e) {
      if (!e || e.key === null || e.key === SETTINGS_KEY || e.key === HOME_KEY) {
        syncSettingsFromStorage();
      }
    });

    /* 강제 정리: 대기 중인 깨우기와 TTS만 취소한다. 상시 스트림은 유지한다. */
    var onForceCleanup = function () {
      cancelPendingInternal(true);
      cancelTts();
    };
    win.addEventListener("message", function (e) {
      var d = e && e.data;
      if (d === "FORCE_CLEANUP" || (d && typeof d === "object" && d.type === "FORCE_CLEANUP")) {
        onForceCleanup();
      }
    });
    win.addEventListener("FORCE_CLEANUP", onForceCleanup);
    win.addEventListener("ifirst-force-cleanup", onForceCleanup);

    /* 앱 iframe이 닫히면 그 앱이 걸어 둔 대기 깨우기가 뒤늦게 울리지 않게 취소한다. */
    if (!isTopWindow) {
      win.addEventListener("pagehide", function () { cancelPendingInternal(true); });
    }

    try {
      if (win.document && typeof win.document.addEventListener === "function") {
        win.document.addEventListener("visibilitychange", function () {
          if (win.document.visibilityState && win.document.visibilityState !== "visible") return;
          syncSettingsFromStorage();
          if (state.settings.mode === "keep" && state.soundOn) {
            if (isTopWindow) startKeep();
            resumeCtx(250).then(function () { notify(); });
          }
        });
      }
    } catch (e) {}

    try {
      var mediaDevices = win.navigator && win.navigator.mediaDevices;
      if (mediaDevices && typeof mediaDevices.addEventListener === "function") {
        mediaDevices.addEventListener("devicechange", function () {
          if (state.settings.mode === "keep" && state.soundOn && state.ctx &&
              state.ctx.state === "suspended") {
            resumeCtx(250).then(function () { notify(); });
          }
        });
      }
    } catch (e) {}
  }

  /* 로드 시점 동기화: 저장 설정을 읽고, 부모 창이면 상시 스트림을 바로 시작한다.
     AudioContext가 suspended면 keepState()가 'waiting-touch'를 반환하고
     첫 터치에서 resume 후 'on'이 된다. */
  syncSettingsFromStorage();
})();
