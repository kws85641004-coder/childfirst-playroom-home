(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_strike_challenge_v1";
  const TEAM_COLORS = ["#4ea8de", "#ef476f", "#52b788", "#ffd166", "#f77f00", "#a78bfa", "#22d3ee", "#f472b6", "#a3e635", "#facc15"];
  const PRESETS = {
    "유치부": { sensitivity: 7, multiplier: 1.6, cooldownMs: 350 },
    "저학년": { sensitivity: 9, multiplier: 1.3, cooldownMs: 320 },
    "중학년": { sensitivity: 12, multiplier: 1.0, cooldownMs: 300 },
    "고학년": { sensitivity: 15, multiplier: 0.85, cooldownMs: 250 }
  };
  const DEFAULT_CALIB = { sensitivity: 12, multiplier: 1.0, cooldownMs: 300 };
  const params = new URLSearchParams(location.search);
  const isDevice = params.get("join") === "1";

  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");
  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");

  function tone(freq, durMs, delayMs, vol, type) {
    if (!soundOn) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = tone._ctx || (tone._ctx = new AC());
      if (ctx.state === "suspended") ctx.resume();
      const t0 = ctx.currentTime + (delayMs || 0) / 1000;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = type || "sine";
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(vol || 0.1, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durMs / 1000);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + durMs / 1000 + 0.02);
    } catch (e) {}
  }
  function hitSound(power) { tone(140 + power, 130, 0, 0.16, "triangle"); tone(70, 160, 0, 0.12, "sine"); }
  function whistle() { tone(2200, 500, 0, 0.12, "square"); tone(2200, 500, 130, 0.08, "square"); }

  // ================= 모바일 센서 뷰 =================
  // 폰은 순수 센서다. phase/종료 여부로 전송을 막지 않고(판정은 태블릿),
  // 화면 문구·숫자는 태블릿 패킷(phoneStatus)만 표시한다.
  // 현재 앱이 반응 대결일 때만 피크 대기 없이 임계값에서 즉시 전송한다.
  if (isDevice) {
    viewportWrap.style.display = "none";
    document.documentElement.classList.add("join-mode");
    $("mobileView").style.display = "block";
    const room = params.get("room") || "";
    let mySlot = null, calib = { ...DEFAULT_CALIB };
    let currentApp = null, lastHostState = null;
    let lastResetSeq = null, lastSyncReset = false;
    let lastSentAt = 0, peak = 0, peakAt = 0;
    const titleEl = document.querySelector(".mobile-title");

    // ---- 이어하기·자동 터치 잠금·WakeLock (모바일 공통 패턴) ----
    // shared-sensor의 getResume/clearResume가 없으면 조용히 건너뛴다(방어 코드).
    // 이어하기 입장은 dev.join(team, resumeInfo)로 gen을 넘긴다(구버전 join은 무시).
    var resumeInfo = null;
    var resumeRefreshGen = 0;
    var joinInFlight = false;
    var wakeLockObj = null;
    var wakeLockPending = false;
    var lockUnlocked = false;
    var lockHold = null;
    function setJoinMsg(text) { var el = $("mobileMsg"); if (el) el.textContent = text || ""; }
    function clearResumeSafe() {
      resumeRefreshGen++;
      resumeInfo = null;
      var b = $("resumeBtn"); if (b) b.style.display = "none";
      try {
        if (window.SharedSensor && typeof SharedSensor.clearResume === "function") SharedSensor.clearResume();
      } catch (e) {}
    }
    function refreshResume() {
      var btn = $("resumeBtn");
      if (!btn) return;
      var gen = ++resumeRefreshGen;
      btn.style.display = "none";
      resumeInfo = null;
      if (!room || !window.SharedSensor || typeof SharedSensor.getResume !== "function") return;
      var p;
      try { p = SharedSensor.getResume(room); } catch (e) { return; }
      Promise.resolve(p).then(function (info) {
        if (gen !== resumeRefreshGen || mySlot || joinInFlight) return;
        var team = info && Number(info.team != null ? info.team : info.slot);
        if (!info || !isFinite(team) || team < 1 || team > 10 || Math.floor(team) !== team) return;
        resumeInfo = info;
        btn.textContent = "🔄 방금 하던 " + team + "팀 바로 이어하기";
        btn.style.display = "block";
      }).catch(function () {});
    }
    function acquireWakeLock() {
      try {
        if (!navigator.wakeLock || typeof navigator.wakeLock.request !== "function") return;
        if (wakeLockObj || wakeLockPending) return;
        wakeLockPending = true;
        navigator.wakeLock.request("screen").then(function (wl) {
          wakeLockPending = false;
          wakeLockObj = wl;
          if (wl && typeof wl.addEventListener === "function") {
            wl.addEventListener("release", function () { if (wakeLockObj === wl) wakeLockObj = null; });
          }
          if (!mySlot) releaseWakeLock();
        }).catch(function () { wakeLockPending = false; });
      } catch (e) {}
    }
    function releaseWakeLock() {
      var wl = wakeLockObj;
      wakeLockObj = null;
      if (wl) { try { var r = wl.release(); if (r && r.catch) r.catch(function () {}); } catch (e) {} }
    }
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" && mySlot) acquireWakeLock();
    });
    function setLockGauge(pct) {
      var f = $("lockGaugeFill");
      if (f) f.style.width = Math.max(0, Math.min(100, pct)) + "%";
    }
    function cancelLockHold() {
      if (lockHold) {
        if (lockHold.raf) cancelAnimationFrame(lockHold.raf);
        lockHold = null;
      }
      setLockGauge(lockUnlocked ? 100 : 0);
    }
    function showTouchLock() {
      lockUnlocked = false;
      cancelLockHold();
      $("lockIcon").textContent = "🔒";
      $("lockTitle").textContent = "터치 잠금 중";
      $("lockHint").textContent = "🔓 3초 길게 눌러 잠금 해제";
      $("lockHint").style.display = "";
      $("lockActions").style.display = "none";
      setLockGauge(0);
      $("touchLock").style.display = "flex";
    }
    function hideTouchLock() {
      lockUnlocked = false;
      cancelLockHold();
      setLockGauge(0);
      $("touchLock").style.display = "none";
    }
    function unlockTouchLock() {
      lockUnlocked = true;
      cancelLockHold();
      $("lockIcon").textContent = "🔓";
      $("lockTitle").textContent = "잠금 해제됨";
      $("lockHint").textContent = "팀을 바꾸거나 나갈 수 있어요";
      $("lockActions").style.display = "flex";
      setLockGauge(100);
    }
    function lockHoldTick() {
      if (!lockHold) return;
      // 화면이 꺼졌거나 앱이 가려진 동안 흐른 시간으로는 잠금이 풀리지 않는다.
      if (document.hidden) { cancelLockHold(); return; }
      var pct = (Date.now() - lockHold.start) / 3000 * 100;
      setLockGauge(pct);
      if (pct >= 100) { lockHold = null; unlockTouchLock(); return; }
      lockHold.raf = requestAnimationFrame(lockHoldTick);
    }
    function showSensorScreen(slot) {
      mySlot = slot;
      peak = 0; peakAt = 0; lastSentAt = 0;
      clearMobileDisplay();
      $("mobileTeamLabel").textContent = slot + "팀";
      $("teamSelectScreen").style.display = "none";
      $("sensorScreen").style.display = "flex";
      if (lastHostState) applyHostState(lastHostState);
    }
    function showTeamSelect(msg) {
      mySlot = null;
      peak = 0; peakAt = 0;
      $("sensorScreen").style.display = "none";
      $("teamSelectScreen").style.display = "flex";
      setJoinMsg(msg || "");
    }
    function leaveToTeamSelect(msg) {
      clearResumeSafe();
      hideTouchLock();
      releaseWakeLock();
      try { if (typeof dev !== "undefined" && dev && typeof dev.leave === "function") dev.leave(); } catch (e) {}
      showTeamSelect(msg);
    }
    function requestMotionPermission() {
      try {
        if (typeof DeviceMotionEvent !== "undefined" &&
            typeof DeviceMotionEvent.requestPermission === "function") {
          return DeviceMotionEvent.requestPermission().then(function (r) {
            return r === "granted" ? "granted" : "denied";
          }).catch(function () { return "denied"; });
        }
      } catch (e) {}
      return Promise.resolve("not-needed");
    }
    function joinFlow(slot, isResume) {
      if (typeof dev === "undefined" || !dev) { setJoinMsg("서버에 연결할 수 없어요."); return; }
      // iOS 센서 권한은 클릭 제스처 안에서 동기적으로 요청해야 한다.
      var permPromise = requestMotionPermission();
      permPromise.then(function (perm) {
        var doJoin = function () {
          if (joinInFlight) return;
          joinInFlight = true;
          setJoinMsg("연결 중…");
          var joinPromise;
          try {
            joinPromise = (isResume && resumeInfo) ? dev.join(slot, resumeInfo) : dev.join(slot);
          } catch (e) { joinPromise = Promise.reject(e); }
          Promise.resolve(joinPromise).then(function () {
            joinInFlight = false;
            resumeRefreshGen++;
            resumeInfo = null;
            var rb = $("resumeBtn"); if (rb) rb.style.display = "none";
            showSensorScreen(slot);
            acquireWakeLock();
            if (perm === "denied") {
              // 권한이 없으면 잠그지 않는다(센서 권한 버튼을 눌러야 하므로).
              $("motionPermBtn").style.display = "block";
            } else {
              $("motionPermBtn").style.display = "none";
              showTouchLock();
            }
          }).catch(function () {
            joinInFlight = false;
            setJoinMsg("입장에 실패했어요. 잠시 후 다시 눌러 주세요.");
            if (isResume) refreshResume();
          });
        };
        if (!isResume && window.SharedSensor && typeof SharedSensor.joinConfirm === "function") {
          SharedSensor.joinConfirm(slot + "팀으로 입장할까요?\n이미 다른 기기가 연결돼 있으면 그 기기는 나가고 이 기기가 대신 연결돼요.", doJoin);
        } else {
          doJoin();
        }
      });
    }
    var resumeBtnEl = $("resumeBtn");
    if (resumeBtnEl) resumeBtnEl.addEventListener("click", function () {
      if (!resumeInfo) return;
      joinFlow(Number(resumeInfo.team != null ? resumeInfo.team : resumeInfo.slot), true);
    });
    $("motionPermBtn").addEventListener("click", function () {
      requestMotionPermission().then(function (perm) {
        if (perm !== "denied") {
          $("motionPermBtn").style.display = "none";
          if (mySlot) showTouchLock();
        }
      });
    });
    $("lockBtn").addEventListener("click", function () { showTouchLock(); });
    var lockEl = $("touchLock");
    lockEl.addEventListener("pointerdown", function (e) {
      if (lockUnlocked || lockHold) return;
      e.preventDefault();
      lockHold = { pointerId: e.pointerId, start: Date.now(), raf: 0 };
      lockHold.raf = requestAnimationFrame(lockHoldTick);
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (ev) {
      lockEl.addEventListener(ev, function (e) {
        if (lockHold && e.pointerId != null && lockHold.pointerId != null &&
            e.pointerId !== lockHold.pointerId) return;
        if (!lockUnlocked) cancelLockHold();
      });
    });
    lockEl.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    lockEl.addEventListener("touchstart", function (e) {
      if (!lockUnlocked) e.preventDefault();
    }, { passive: false });
    ["lockChangeBtn", "lockExitBtn", "lockRelockBtn"].forEach(function (id) {
      $(id).addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    });
    $("lockChangeBtn").addEventListener("click", function (e) {
      e.stopPropagation();
      leaveToTeamSelect("팀을 다시 선택하세요.");
    });
    $("lockExitBtn").addEventListener("click", function (e) {
      e.stopPropagation();
      leaveToTeamSelect("나갔어요. 다시 입장하려면 팀을 선택하세요.");
    });
    $("lockRelockBtn").addEventListener("click", function (e) {
      e.stopPropagation();
      if (mySlot) showTouchLock(); else hideTouchLock();
    });
    refreshResume();

    function clearMobileDisplay() {
      if (titleEl) titleEl.textContent = "미트 센서";
      const el = $("mobilePhase");
      el.className = "mobile-phase";
      el.textContent = "대기 중";
      $("myBest").textContent = "—";
      $("myCount").textContent = "—";
    }
    function phoneStatusOf(state) {
      if (window.SharedSensor && SharedSensor.phoneStatus) {
        try { return SharedSensor.phoneStatus(state, mySlot) || {}; } catch (e) {}
      }
      const team = (state && mySlot && state.teams && state.teams[mySlot]) || {};
      return {
        app: state && state.app, appLabel: state && state.appLabel,
        phase: state && state.phase, statusText: team.statusText,
        count: team.count, target: team.target, remaining: team.remaining,
        finished: team.finished, syncReset: state && state.syncReset,
        resetSeq: state && state.resetSeq
      };
    }
    function renderMobile(status) {
      status = status || {};
      if (titleEl) {
        titleEl.textContent = status.appLabel
          ? status.appLabel + (status.phase === "running" ? " 진행 중"
            : (status.finished || status.phase === "finished") ? " 종료" : "")
          : "미트 센서";
      }
      const el = $("mobilePhase");
      el.className = "mobile-phase" +
        (status.phase === "running" ? " running"
          : (status.finished || status.phase === "finished") ? " finished" : "");
      el.textContent = status.statusText ||
        (status.phase === "running" ? "측정 중"
          : status.phase === "paused" ? "일시정지"
          : status.phase === "finished" ? "종료" : "대기 중");
      $("myBest").textContent = (!mySlot || status.count == null) ? "—" : String(status.count);
      const remain = status.remaining != null ? status.remaining : status.target;
      $("myCount").textContent = (!mySlot || remain == null) ? "—" : String(remain);
    }
    function applyHostState(state) {
      if (!state) return;
      lastHostState = state;
      const status = phoneStatusOf(state);
      if (!status.app && state.sensorApp) status.app = state.sensorApp;
      const isReset = Boolean(status.syncReset) &&
        (status.resetSeq != null ? status.resetSeq !== lastResetSeq : !lastSyncReset);
      if (status.resetSeq != null) lastResetSeq = status.resetSeq;
      lastSyncReset = Boolean(status.syncReset);
      if (isReset || (status.app && currentApp && status.app !== currentApp)) {
        peak = 0; peakAt = 0; lastSentAt = 0;
        calib = { ...DEFAULT_CALIB };
        clearMobileDisplay();
      }
      if (status.app) currentApp = status.app;
      if (mySlot && state.calibrations && state.calibrations[mySlot]) {
        const c = state.calibrations[mySlot];
        calib = {
          sensitivity: Number(c.sensitivity) > 0 ? Number(c.sensitivity) : DEFAULT_CALIB.sensitivity,
          multiplier: Number(c.multiplier) > 0 ? Number(c.multiplier) : DEFAULT_CALIB.multiplier,
          cooldownMs: Number.isFinite(Number(c.cooldownMs)) ? Number(c.cooldownMs) : DEFAULT_CALIB.cooldownMs
        };
      } else if (Number(state.sensitivity) > 0) {
        calib.sensitivity = Number(state.sensitivity);
      }
      renderMobile(status);
    }

    const dev = (window.SharedSensor && room) ? SharedSensor.createDevice("strike", room, {
      onHostState: applyHostState,
      onKicked(reason) {
        if (reason === "kicked" || reason === "reset") clearResumeSafe();
        mySlot = null;
        peak = 0; peakAt = 0;
        clearMobileDisplay();
        $("sensorScreen").style.display = "none";
        hideTouchLock();
        releaseWakeLock();
        const reconnect = () => {
          $("teamSelectScreen").style.display = "flex";
          $("mobileMsg").textContent = "연결이 해제됐어요. 팀을 다시 선택하세요.";
          if (reason !== "kicked" && reason !== "reset") refreshResume();
        };
        if (window.showDisconnect) window.showDisconnect(reason, reconnect);
        else reconnect();
      }
    }) : null;
    if (!dev) $("mobileMsg").textContent = "방 정보가 없어요. TV 화면의 QR을 다시 스캔해 주세요.";

    const grid = $("mobileTeamGrid");
    for (let i = 1; i <= 10; i++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mobile-team-btn";
      btn.textContent = i + "팀";
      btn.addEventListener("click", () => joinFlow(i, false));
      grid.appendChild(btn);
    }

    // 센서 권한·터치 잠금 핸들러는 위 공통 패턴(joinFlow/showTouchLock)이 담당한다.

    // 가속도 측정: phase와 무관하게 항상 전송한다 (판정은 태블릿).
    // 반응 대결일 때만 임계값 즉시 전송, 그 외에는 피크를 모아 쿨다운마다 전송.
    addEventListener("devicemotion", (e) => {
      if (!mySlot || !dev) return;
      const a = e.accelerationIncludingGravity;
      if (!a || a.x == null) return;
      const mag = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
      const impact = mag - 9.8;
      const now = Date.now();
      if (currentApp === "kick-reaction") {
        const absImpact = Math.abs(impact);
        if (absImpact >= calib.sensitivity && now - lastSentAt >= 150) {
          lastSentAt = now;
          if (navigator.vibrate) navigator.vibrate(40);
          dev.send({ type: "hit", power: Math.min(300, Math.round(absImpact * 10 * calib.multiplier)) }).catch(() => {});
        }
        return;
      }
      if (impact > peak) { peak = impact; peakAt = now; }
      const settled = now - peakAt > 120 || impact < calib.sensitivity * 0.4;
      if (peak >= calib.sensitivity && settled &&
          now - lastSentAt >= Math.max(150, calib.cooldownMs)) {
        const power = Math.min(300, Math.round(peak * 10 * calib.multiplier));
        lastSentAt = now;
        peak = 0;
        if (navigator.vibrate) navigator.vibrate(40);
        dev.send({ type: "hit", power }).catch(() => {});
      } else if (peak > 0 && peak < calib.sensitivity && now - peakAt > 400) {
        peak = 0; // 임계값 이상 피크는 쿨다운(보스 최대 3000ms) 종료까지 보존해 유실 방지
      }
    });

    if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(() => {});
    return;
  }

  // ================= TV 전광판 (호스트) =================
  document.querySelectorAll(".modal-backdrop").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  function fitStage() {
    const s = Math.min((viewportWrap.clientWidth || innerWidth) / 1280, (viewportWrap.clientHeight || innerHeight) / 800);
    stage.style.transform = `scale(${s > 0 ? s : 1})`;
  }
  new ResizeObserver(fitStage).observe(viewportWrap);
  addEventListener("resize", fitStage);
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 1600);
  }

  let duration = 60, teamCount = 4, mode = "count", startDelay = 1.5;
  let calibrations = {};
  for (let i = 1; i <= 10; i++) calibrations[i] = { ...DEFAULT_CALIB };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (Number.isFinite(s.duration)) duration = Math.min(600, Math.max(5, s.duration));
    if (Number.isFinite(s.teamCount)) teamCount = Math.min(10, Math.max(1, s.teamCount));
    if (s.mode === "power" || s.mode === "count") mode = s.mode;
    if ([0.5, 1, 1.5, 2, 2.5].includes(Number(s.startDelay))) startDelay = Number(s.startDelay);
    if (s.calibrations) for (let i = 1; i <= 10; i++) {
      if (s.calibrations[i]) calibrations[i] = { ...DEFAULT_CALIB, ...s.calibrations[i] };
    }
  } catch (e) {}
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ duration, teamCount, mode, startDelay, calibrations })); } catch (e) {}
  }

  // 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로.
  // 출발 휘슬은 기존에 없어 기본 꺼짐(켜면 시작 시퀀스가 재생한다).
  const SOUND_APP_ID = "strike-challenge";
  const SOUND_DEFAULTS = { readyVoice: true, startVoice: true, startWhistle: false, endWhistle: true, count8: false };
  function soundGate(key) {
    if (window.SoundToggles && typeof SoundToggles.isEnabled === "function") {
      return SoundToggles.isEnabled(SOUND_APP_ID, key, SOUND_DEFAULTS);
    }
    return SOUND_DEFAULTS[key] !== false && soundOn;
  }
  if (window.SoundToggles && typeof SoundToggles.mount === "function") {
    SoundToggles.mount(SOUND_APP_ID, { timer: true, defaults: SOUND_DEFAULTS, container: document.getElementById("soundToggleMount") });
  }
  // 8초 카운트 음성(기본 꺼짐): 토글을 켰을 때만 팔~일을 읽는다.
  let lastCount8Sec = null;
  function speakCount8(remain) {
    const whole = Math.ceil(remain);
    if (whole > 8) { lastCount8Sec = null; return; }
    if (whole < 1 || whole === lastCount8Sec || !soundGate("count8")) return;
    lastCount8Sec = whole;
    try {
      const u = new SpeechSynthesisUtterance(["", "일", "이", "삼", "사", "오", "육", "칠", "팔"][whole]);
      u.lang = "ko-KR"; u.rate = 1.2; u.volume = 1.0;
      speechSynthesis.speak(u);
    } catch (e) {}
  }
  const seq = window.StartSequence
    ? StartSequence.create({ soundOn: function () { return soundOn; } })
    : { run: function (o) { if (o && o.onStart) o.onStart(); return true; }, cancel: function () {}, isRunning: function () { return false; } };
  let preparing = false;
  function cancelStartSequence() {
    seq.cancel();
    if (preparing) { preparing = false; syncTop(); broadcastState(); }
  }

  let phase = "idle"; // idle | running | paused | finished
  let remainMs = duration * 1000, timerId = null, lastTick = 0;
  let teams = {};
  function resetTeams() {
    teams = {};
    for (let i = 1; i <= 10; i++) teams[i] = { count: 0, best: 0, last: 0 };
  }
  resetTeams();
  let slots = [];
  for (let i = 1; i <= 10; i++) slots.push({ slot: i, connected: false });
  let serverOnline = null;

  const lastHitAt = {}; // seq 없는 구형 폰 전용 중복 방지
  const lastSeq = {}; // slot -> 마지막 seq (중복 패킷만 버림, 시간 쿨다운으로 legit 타격을 버리지 않음)
  const host = window.SharedSensor ? SharedSensor.createHost("strike", {
    onEvent(slot, event) {
      if (!event || event.type !== "hit") return;
      const hasSeq = Number.isFinite(event.seq);
      if (hasSeq) {
        if (lastSeq[slot] === event.seq) return;
        lastSeq[slot] = event.seq; // phase 무관 기록: 시작 전 타격의 재전송이 시작 후 세어지지 않게
      }
      if (phase !== "running") return;
      const t = teams[slot];
      if (!t) return;
      const now = Date.now();
      if (!hasSeq && lastHitAt[slot] && now - lastHitAt[slot] < 150) return;
      lastHitAt[slot] = now;
      const power = Math.max(0, Math.min(300, Math.round(Number(event.power) || 0)));
      const isNew = power > t.best && t.best > 0;
      t.count++;
      t.last = power;
      if (power > t.best) t.best = power;
      hitSound(power);
      renderTeams(slot, isNew);
      broadcastState();
    },
    onSlots(next) { slots = next; renderTeams(); renderSlots(); },
    onStatus(online) { serverOnline = online; renderServerStatus(); },
    onRoomChange(room, joinUrl) {
      $("roomCode").textContent = room || "----";
      try { if (window.drawQrToCanvas) drawQrToCanvas($("qrCanvas"), joinUrl); } catch (e) {}
    }
  }) : null;

  // 태블릿이 유일한 정답: 팀별 현황(teams)을 점수 변경·종료마다 방송한다.
  function buildState() {
    const remainSec = Math.max(0, Math.ceil(remainMs / 1000));
    const teamStatus = {};
    for (let i = 1; i <= 10; i++) {
      const t = teams[i];
      const detail = t.count + "회 · 최고 " + t.best + "점";
      const statusText = preparing ? "준비 중… · " + detail
        : phase === "running" ? "측정 중 · " + detail + " · 남은 " + remainSec + "초"
        : phase === "paused" ? "일시정지 · " + detail + " · 남은 " + remainSec + "초"
        : phase === "finished" ? "종료 · " + detail
        : "대기 중 · TV에서 시작하면 측정해요";
      teamStatus[i] = {
        count: mode === "count" ? t.count : t.best,
        target: null,
        remaining: remainSec,
        finished: phase === "finished",
        statusText
      };
    }
    return { phase, calibrations, mode, remainSec, teams: teamStatus };
  }
  function broadcastState() {
    if (host) host.setState(buildState());
  }
  function syncResetState() {
    if (!host) return;
    if (host.syncReset) host.syncReset(buildState());
    else host.setState(buildState());
  }
  function renderServerStatus() {
    const el = $("serverStatus");
    el.className = "server-status" + (serverOnline === true ? " online" : serverOnline === false ? " offline" : "");
    el.textContent = serverOnline === true ? "● 서버 연결됨" : serverOnline === false ? "● 서버 끊김 (자동 재연결 중)" : "서버 연결 중…";
  }
  if (host) {
    host.ready.then(() => {
      $("roomCode").textContent = host.room() || "----";
      try { if (window.drawQrToCanvas) drawQrToCanvas($("qrCanvas"), host.joinUrl()); } catch (e) {}
      syncResetState();
    }).catch(() => {});
  }

  function fmt(ms) {
    const sec = Math.max(0, Math.ceil(ms / 1000));
    return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
  }
  function syncTop() {
    const box = $("timerBox");
    box.textContent = fmt(remainMs);
    box.classList.toggle("urgent", phase === "running" && remainMs <= 10000);
    const startBtn = $("startBtn");
    startBtn.textContent = preparing ? "준비 중…" : phase === "running" ? "일시정지" : phase === "paused" ? "계속" : "시작";
    startBtn.disabled = preparing;
    $("modeCountBtn").classList.toggle("selected", mode === "count");
    $("modePowerBtn").classList.toggle("selected", mode === "power");
  }

  function gridCols(n) {
    if (n <= 1) return 1;
    if (n <= 2) return 2;
    if (n <= 4) return 2;
    if (n <= 6) return 3;
    if (n <= 8) return 4;
    return 5;
  }
  function renderTeams(hitSlot, isNew) {
    const grid = $("teamGrid");
    grid.style.gridTemplateColumns = `repeat(${gridCols(teamCount)}, 1fr)`;
    grid.innerHTML = "";
    const mainSize = teamCount <= 2 ? 190 : teamCount <= 4 ? 150 : teamCount <= 6 ? 118 : 92;
    for (let i = 1; i <= teamCount; i++) {
      const t = teams[i];
      const connected = slots.some((s) => s.slot === i && s.connected);
      const c = calibrations[i];
      const card = document.createElement("div");
      card.className = "team-card" + (i === hitSlot ? " hit" : "");
      card.style.setProperty("--team-color", TEAM_COLORS[i - 1]);
      const main = mode === "count"
        ? `${String(t.count).padStart(2, "0")}<small>회</small>`
        : `${String(t.best).padStart(3, "0")}<small>점</small>`;
      const sub = mode === "count"
        ? `<div class="team-sub">최고 파워 ${t.best}</div>`
        : `<div class="gauge"><div class="gauge-fill" style="width:${Math.min(100, t.last / 3)}%"></div></div>
           <div class="team-sub">직전 ${t.last}점 · ${t.count}회</div>`;
      card.innerHTML = `
        <div class="new-badge${i === hitSlot && isNew ? " show" : ""}">NEW!</div>
        <div class="team-head"><span class="conn-dot">${connected ? "🟢" : "⚪"}</span>${i}팀</div>
        <div class="team-main" style="font-size:${mainSize}px">${main}</div>
        ${sub}
        <div class="team-calib">민감도 ${c.sensitivity} · 배율 ${c.multiplier} · 쿨다운 ${c.cooldownMs}ms</div>`;
      grid.appendChild(card);
    }
  }

  function setPhase(next) {
    phase = next;
    syncTop();
    broadcastState();
  }
  let lastBroadcastRemainSec = null;
  function tick() {
    const now = Date.now();
    remainMs -= now - lastTick;
    lastTick = now;
    speakCount8(remainMs / 1000);
    if (remainMs <= 0) {
      remainMs = 0;
      clearInterval(timerId); timerId = null;
      setPhase("finished");
      if(soundGate("endWhistle")){if(soundOn&&window.FxSound&&FxSound.longAlarm)FxSound.longAlarm();else whistle();}
      showResult();
      return;
    }
    syncTop();
    const remainSec = Math.ceil(remainMs / 1000);
    if (remainSec !== lastBroadcastRemainSec) {
      lastBroadcastRemainSec = remainSec;
      broadcastState(); // 폰의 남은 시간 갱신 (초 단위)
    }
  }
  function beginRunning(playTone, useSyncReset) {
    lastTick = Date.now();
    timerId = setInterval(tick, 100);
    phase = "running";
    lastBroadcastRemainSec = Math.ceil(remainMs / 1000);
    syncTop();
    if (useSyncReset) syncResetState();
    else broadcastState();
    if (playTone) tone(880, 200, 0, 0.12);
  }
  $("startBtn").addEventListener("click", () => {
    if (preparing) return;
    if (phase === "running") {
      seq.cancel();
      clearInterval(timerId); timerId = null;
      setPhase("paused");
    } else if (phase === "paused") {
      // 일시정지 후 계속은 시퀀스 없이 즉시 재개
      beginRunning(true);
    } else {
      preparing = true;
      syncTop();
      broadcastState(); // 폰에 "준비 중" 표시
      const started = seq.run({
        delay: startDelay,
        appId: SOUND_APP_ID,
        soundDefaults: SOUND_DEFAULTS,
        startWhistle: true,
        onPhase: function (p) {
          if (p === "ready" || p === "wait") { preparing = true; syncTop(); }
        },
        onStart: function () {
          preparing = false;
          if (phase === "finished") { resetTeams(); remainMs = duration * 1000; renderTeams(); }
          for (const k in lastHitAt) delete lastHitAt[k];
          for (const k in lastSeq) delete lastSeq[k];
          beginRunning(false, true); // 시작 시 syncReset (삐 신호음은 시퀀스가 냄)
        }
      });
      if (!started) { preparing = false; syncTop(); broadcastState(); }
    }
  });
  $("resetBtn").addEventListener("click", () => {
    cancelStartSequence();
    clearInterval(timerId); timerId = null;
    resetTeams();
    for (const k in lastHitAt) delete lastHitAt[k];
    for (const k in lastSeq) delete lastSeq[k];
    remainMs = duration * 1000;
    renderTeams();
    phase = "idle";
    syncTop();
    syncResetState();
    showToast("초기화했습니다");
  });
  $("modeCountBtn").addEventListener("click", () => { mode = "count"; save(); syncTop(); renderTeams(); broadcastState(); });
  $("modePowerBtn").addEventListener("click", () => { mode = "power"; save(); syncTop(); renderTeams(); broadcastState(); });
  $("exitBtn").addEventListener("click", () => { cancelStartSequence(); location.href = "../../index.html"; });
  $("rankBtn").addEventListener("click", showResult);

  // ---- 결과창 ----
  function showResult() {
    const metric = (t) => mode === "count" ? t.count : t.best;
    const rows = [];
    for (let i = 1; i <= teamCount; i++) rows.push({ team: i, ...teams[i], score: metric(teams[i]) });
    rows.sort((a, b) => b.score - a.score || b.best - a.best);
    let rank = 0, prevScore = null;
    rows.forEach((r, idx) => {
      if (r.score !== prevScore) { rank = idx + 1; prevScore = r.score; }
      r.rank = rank;
    });
    const unit = mode === "count" ? "회" : "점";
    const medals = { 1: "🥇", 2: "🥈", 3: "🥉" };
    const podium = $("podium"), list = $("rankList");
    podium.innerHTML = ""; list.innerHTML = "";
    const top = rows.filter((r) => r.score > 0 && r.rank <= 3);
    if (!top.length) {
      const empty = document.createElement("div");
      empty.className = "podium-empty";
      empty.textContent = "아직 타격 기록이 없어요";
      podium.appendChild(empty);
    }
    [2, 1, 3].forEach((rankNo) => {
      const group = top.filter((r) => r.rank === rankNo);
      if (!group.length) return;
      const names = group.length >= 4
        ? `${group[0].team}팀 외 ${group.length - 1}팀`
        : group.map((r) => `${r.team}팀`).join(" · ");
      const sub = group.length === 1
        ? `${group[0].count}회 · 최고 ${group[0].best}점`
        : `${group.length}팀 공동 ${rankNo}위`;
      const card = document.createElement("div");
      card.className = "podium-card rank-" + rankNo;
      card.innerHTML = `<div class="medal">${medals[rankNo]}</div>
        <div class="p-team">${names}</div>
        <div class="p-score">${group[0].score}${unit}</div>
        <div class="team-sub">${sub}</div>`;
      podium.appendChild(card);
    });
    const maxScore = Math.max(1, ...rows.map((r) => r.score));
    rows.filter((r) => !(r.score > 0 && r.rank <= 3)).forEach((r) => {
      const row = document.createElement("div");
      row.className = "rank-row";
      row.innerHTML = `<span class="rank-badge">${r.rank}위</span><span class="rank-team">${r.team}팀</span><span class="rank-gauge"><i style="width:${Math.round(r.score / maxScore * 100)}%"></i></span><span class="rank-score">${r.score}${unit}</span>`;
      list.appendChild(row);
    });
    let king = null;
    for (let i = 1; i <= teamCount; i++) if (!king || teams[i].best > king.best) king = { team: i, best: teams[i].best };
    $("powerKing").textContent = king && king.best > 0
      ? `⚡ 오늘의 한방 파워왕: ${king.team}팀 ${king.best}점`
      : "⚡ 오늘의 한방 파워왕: 아직 기록 없음";
    $("resultModal").classList.add("open");
    tone(784, 220, 0, 0.12); tone(988, 220, 180, 0.12); tone(1175, 380, 360, 0.12);
  }
  $("resultCloseBtn").addEventListener("click", () => $("resultModal").classList.remove("open"));

  // ---- 세팅 모달 ----
  let scopeAll = true;
  const checkedTeams = new Set();
  function renderSlots() {
    const list = $("slotList");
    list.innerHTML = "";
    slots.forEach((s) => {
      const item = document.createElement("div");
      item.className = "slot-item";
      item.innerHTML = `<span>${s.connected ? "🟢" : "⚪"} ${s.slot}팀${s.connected ? "" : " 대기"}</span>`;
      if (s.connected) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ctrl-btn kick-btn danger";
        btn.textContent = "해제";
        btn.addEventListener("click", () => { if (host) host.kick(s.slot); });
        item.appendChild(btn);
      }
      list.appendChild(item);
    });
  }
  function renderCalibList() {
    const list = $("calibList");
    list.innerHTML = "";
    for (let i = 1; i <= 10; i++) {
      const c = calibrations[i];
      const div = document.createElement("div");
      div.textContent = `${i}팀 · 민감도 ${c.sensitivity} · 배율 ${c.multiplier} · ${c.cooldownMs}ms`;
      list.appendChild(div);
    }
  }
  function renderTeamChecks() {
    const wrap = $("teamChecks");
    wrap.classList.toggle("disabled", scopeAll);
    wrap.innerHTML = "";
    for (let i = 1; i <= 10; i++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ctrl-btn team-check" + (checkedTeams.has(i) ? " selected" : "");
      btn.textContent = i + "팀";
      btn.addEventListener("click", () => {
        checkedTeams.has(i) ? checkedTeams.delete(i) : checkedTeams.add(i);
        renderTeamChecks();
      });
      wrap.appendChild(btn);
    }
  }
  function renderStartDelay() {
    document.querySelectorAll("#startDelayRow [data-delay]").forEach((btn) => {
      btn.classList.toggle("selected", Number(btn.dataset.delay) === startDelay);
    });
  }
  function openSetting() {
    cancelStartSequence();
    $("durationInput").value = duration;
    $("teamCountInput").value = teamCount;
    renderSlots(); renderCalibList(); renderTeamChecks(); renderServerStatus(); renderStartDelay();
    if (host && host.room()) {
      $("roomCode").textContent = host.room();
      try { if (window.drawQrToCanvas) drawQrToCanvas($("qrCanvas"), host.joinUrl()); } catch (e) {}
    }
    $("settingModal").classList.add("open");
  }
  $("settingBtn").addEventListener("click", openSetting);
  $("settingCloseBtn").addEventListener("click", () => $("settingModal").classList.remove("open"));
  $("resetAllBtn").addEventListener("click", () => {
    if (!confirm("모든 기기 연결을 초기화할까요?")) return;
    cancelStartSequence();
    if (host) host.reset();
    syncResetState();
    showToast("전체 초기화했습니다");
  });
  $("newRoomBtn").addEventListener("click", () => {
    if (!host) return;
    if (!confirm("새 QR을 만들까요?\n지금 연결된 폰은 모두 해제되고, 새 QR을 다시 스캔해야 해요.")) return;
    const btn = $("newRoomBtn");
    btn.disabled = true;
    btn.textContent = "새 QR 만드는 중…";
    const restore = () => { btn.disabled = false; btn.textContent = "새 QR 만들기 (기존 연결 해제)"; };
    host.newRoom().then(() => {
      restore();
      syncResetState();
      showToast("새 QR을 만들었어요. 폰으로 다시 스캔해 주세요");
    }, () => {
      restore();
      showToast("새 QR 만들기에 실패했어요. 인터넷을 확인해 주세요");
    });
  });

  document.querySelectorAll("#startDelayRow [data-delay]").forEach((btn) => btn.addEventListener("click", () => {
    startDelay = Number(btn.dataset.delay);
    save(); renderStartDelay();
  }));
  document.querySelectorAll("[data-dur]").forEach((btn) => btn.addEventListener("click", () => {
    duration = Math.min(600, Math.max(5, duration + Number(btn.dataset.dur)));
    $("durationInput").value = duration;
    if (phase === "idle" || phase === "finished") remainMs = duration * 1000;
    save(); syncTop(); broadcastState();
  }));
  $("durationInput").addEventListener("change", () => {
    duration = Math.min(600, Math.max(5, Math.round(Number($("durationInput").value) || 60)));
    $("durationInput").value = duration;
    if (phase === "idle" || phase === "finished") remainMs = duration * 1000;
    save(); syncTop(); broadcastState();
  });
  document.querySelectorAll("[data-teams]").forEach((btn) => btn.addEventListener("click", () => {
    teamCount = Math.min(10, Math.max(1, teamCount + Number(btn.dataset.teams)));
    $("teamCountInput").value = teamCount;
    save(); renderTeams(); broadcastState();
  }));
  $("teamCountInput").addEventListener("change", () => {
    teamCount = Math.min(10, Math.max(1, Math.round(Number($("teamCountInput").value) || 4)));
    $("teamCountInput").value = teamCount;
    save(); renderTeams(); broadcastState();
  });

  $("scopeAllBtn").addEventListener("click", () => {
    scopeAll = true;
    $("scopeAllBtn").classList.add("selected");
    $("scopePickBtn").classList.remove("selected");
    renderTeamChecks();
  });
  $("scopePickBtn").addEventListener("click", () => {
    scopeAll = false;
    $("scopePickBtn").classList.add("selected");
    $("scopeAllBtn").classList.remove("selected");
    renderTeamChecks();
  });
  $("presetRow").querySelectorAll("[data-preset]").forEach((btn) => btn.addEventListener("click", () => {
    const p = PRESETS[btn.dataset.preset];
    $("sensInput").value = p.sensitivity;
    $("multInput").value = p.multiplier;
    $("coolInput").value = p.cooldownMs;
    showToast(btn.dataset.preset + " 프리셋을 불러왔습니다. 적용 버튼을 눌러 주세요");
  }));
  $("applyCalibBtn").addEventListener("click", () => {
    const calib = {
      sensitivity: Math.min(40, Math.max(1, Number($("sensInput").value) || 12)),
      multiplier: Math.min(3, Math.max(0.1, Number($("multInput").value) || 1)),
      cooldownMs: Math.min(350, Math.max(250, Math.round(Number($("coolInput").value) || 300)))
    };
    $("sensInput").value = calib.sensitivity;
    $("multInput").value = calib.multiplier;
    $("coolInput").value = calib.cooldownMs;
    const targets = scopeAll ? [1,2,3,4,5,6,7,8,9,10] : [...checkedTeams];
    if (!targets.length) { showToast("적용할 팀을 체크해 주세요"); return; }
    targets.forEach((i) => { calibrations[i] = { ...calib }; });
    save();
    renderCalibList(); renderTeams();
    broadcastState();
    showToast(scopeAll ? "전체 팀에 보정을 적용했습니다" : targets.length + "개 팀에 보정을 적용했습니다");
  });

  syncTop();
  renderTeams();
  renderServerStatus();
  renderStartDelay();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(() => {});
})();
