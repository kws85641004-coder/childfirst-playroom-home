(function () {
  "use strict";
  const HOME_KEY = "ifirst_playroom_home_v1";
  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");
  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  function fitStage() {
    const s = Math.min((viewportWrap.clientWidth || innerWidth) / 1280, (viewportWrap.clientHeight || innerHeight) / 800);
    stage.style.transform = `scale(${s > 0 ? s : 1})`;
  }
  new ResizeObserver(fitStage).observe(viewportWrap);
  addEventListener("resize", fitStage);
  fitStage();
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 1800);
  }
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
  const sfx = {
    hit: () => { tone(160, 140, 0, 0.16, "triangle"); tone(72, 220, 0, 0.22, "sine"); tone(48, 300, 30, 0.18, "sine"); },
    crit: () => { tone(880, 160, 0, 0.12); tone(1318, 220, 90, 0.12); tone(60, 320, 0, 0.26, "sine"); },
    super: () => { tone(880, 160, 0, 0.13); tone(1174, 160, 90, 0.13); tone(1760, 320, 180, 0.14); tone(45, 450, 0, 0.3, "sine"); },
    shield: () => tone(720, 180, 0, 0.1, "square"),
    combo: () => { tone(659, 150, 0, 0.13); tone(988, 150, 110, 0.13); tone(1318, 300, 220, 0.14); },
    warn: () => { tone(196, 320, 0, 0.2, "square"); tone(196, 320, 380, 0.2, "square"); tone(147, 600, 760, 0.22, "square"); },
    fanfare: () => [523, 659, 784, 1046, 784, 1046].forEach((f, i) => tone(f, 340, i * 170, 0.13)),
    fail: () => { tone(392, 300, 0, 0.11); tone(330, 300, 260, 0.11); tone(262, 520, 520, 0.11); }
  };
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(() => {});

  const BOSSES = [
    { name: "화염 골렘", emoji: "🔥", key: "fire" },
    { name: "얼음 예티 거인", emoji: "❄️", key: "ice" },
    { name: "천둥 도깨비", emoji: "⚡", key: "thunder" },
    { name: "어둠의 드래곤 마왕", emoji: "🐲", key: "dark" }
  ];
  function bossImg(boss, kind) {
    const set = window.BossImages && window.BossImages[boss.key];
    return set ? set[kind] : "";
  }
  const DEFAULT_CAL = { sensitivity: 12, multiplier: 1.0, cooldownMs: 300 };
  const KEY = "ifirst_boss_challenge_v1";
  const settings = {
    bossIdx: 0, maxHp: 3000, timeSec: 120, mode: "normal",
    cutline: 120, crit1: 150, crit2: 200, teamCount: 4, startDelay: 1.5, calibrations: {}
  };
  for (let i = 1; i <= 10; i++) settings.calibrations[i] = { ...DEFAULT_CAL };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (Number.isInteger(s.bossIdx) && BOSSES[s.bossIdx]) settings.bossIdx = s.bossIdx;
    if (s.maxHp > 0) settings.maxHp = s.maxHp;
    if (s.timeSec > 0) settings.timeSec = s.timeSec;
    if (s.mode === "hard" || s.mode === "normal") settings.mode = s.mode;
    if (Number.isFinite(s.cutline)) settings.cutline = s.cutline;
    if (s.crit1 > 0) settings.crit1 = s.crit1;
    if (s.crit2 > 0) settings.crit2 = s.crit2;
    if (s.teamCount >= 1 && s.teamCount <= 10) settings.teamCount = s.teamCount;
    if ([0.5, 1, 1.5, 2, 2.5].includes(Number(s.startDelay))) settings.startDelay = Number(s.startDelay);
    if (s.calibrations) for (let i = 1; i <= 10; i++) {
      const c = s.calibrations[i];
      if (c) settings.calibrations[i] = {
        sensitivity: Number(c.sensitivity) > 0 ? Number(c.sensitivity) : DEFAULT_CAL.sensitivity,
        multiplier: Number(c.multiplier) > 0 ? Number(c.multiplier) : DEFAULT_CAL.multiplier,
        cooldownMs: Number.isFinite(Number(c.cooldownMs)) ? Number(c.cooldownMs) : DEFAULT_CAL.cooldownMs
      };
    }
  } catch (e) {}
  function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) {} }

  const params = new URLSearchParams(location.search);
  const isDevice = params.get("join") === "1";

  // ================= 모바일 센서 뷰 =================
  // 폰은 순수 센서다. phase/종료 여부로 전송을 막지 않고(판정은 태블릿),
  // 화면 문구·숫자는 태블릿 패킷(phoneStatus)만 표시한다.
  // 현재 앱이 반응 대결일 때만 피크 대기 없이 임계값에서 즉시 전송한다.
  if (isDevice) {
    viewportWrap.style.display = "none";
    document.documentElement.classList.add("join-mode");
    const deviceView = $("deviceView");
    deviceView.style.display = "flex";
    const room = params.get("room") || "";
    let mySlot = 0;
    let myCal = { ...DEFAULT_CAL };
    let currentApp = null, lastHostState = null;
    let lastResetSeq = null, lastSyncReset = false;
    let lastSendAt = 0, peak = 0, peakTimer = null;
    const titleEl = document.querySelector(".device-title");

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
    function setJoinMsg(text) { var el = $("deviceMsg"); if (el) el.textContent = text || ""; }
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
      $("lockOverlay").style.display = "flex";
    }
    function hideTouchLock() {
      lockUnlocked = false;
      cancelLockHold();
      setLockGauge(0);
      $("lockOverlay").style.display = "none";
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
      peak = 0; lastSendAt = 0;
      if (peakTimer) { clearTimeout(peakTimer); peakTimer = null; }
      clearDeviceDisplay();
      $("deviceTeamBig").textContent = slot + "팀";
      $("devicePick").style.display = "none";
      $("devicePlay").style.display = "flex";
      setJoinMsg("");
      if (lastHostState) applyHostState(lastHostState);
    }
    function showTeamSelect(msg) {
      mySlot = 0;
      peak = 0;
      if (peakTimer) { clearTimeout(peakTimer); peakTimer = null; }
      $("devicePlay").style.display = "none";
      $("devicePick").style.display = "flex";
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
    var lockEl = $("lockOverlay");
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

    const grid = $("deviceTeamGrid");
    for (let i = 1; i <= 10; i++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "device-team-btn";
      btn.textContent = i + "팀";
      btn.addEventListener("click", () => joinTeam(i));
      grid.appendChild(btn);
    }
    function setMsg(msg) { $("deviceMsg").textContent = msg || ""; }
    function clearDeviceDisplay() {
      if (titleEl) titleEl.textContent = "미트 센서";
      $("deviceStatus").textContent = "대기 중";
      $("deviceHits").textContent = "—";
      $("deviceBest").textContent = "—";
    }
    function phoneStatusOf(state) {
      if (window.SharedSensor && SharedSensor.phoneStatus) {
        try { return SharedSensor.phoneStatus(state, mySlot || null) || {}; } catch (e) {}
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
    function renderDevice(status) {
      status = status || {};
      if (titleEl) {
        titleEl.textContent = status.appLabel
          ? status.appLabel + (status.phase === "running" ? " 진행 중"
            : (status.finished || status.phase === "finished") ? " 종료" : "")
          : "미트 센서";
      }
      $("deviceStatus").textContent = status.statusText ||
        (status.phase === "running" ? "측정 중"
          : status.phase === "paused" ? "일시정지"
          : status.phase === "finished" ? "종료" : "대기 중");
      $("deviceHits").textContent = (!mySlot || status.count == null) ? "—" : String(status.count);
      const remain = status.remaining != null ? status.remaining : status.target;
      $("deviceBest").textContent = (!mySlot || remain == null) ? "—" : String(remain);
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
        peak = 0;
        if (peakTimer) { clearTimeout(peakTimer); peakTimer = null; }
        lastSendAt = 0;
        myCal = { ...DEFAULT_CAL };
        clearDeviceDisplay();
      }
      if (status.app) currentApp = status.app;
      if (mySlot && state.calibrations && state.calibrations[mySlot]) {
        const c = state.calibrations[mySlot];
        myCal = {
          sensitivity: Number(c.sensitivity) > 0 ? Number(c.sensitivity) : DEFAULT_CAL.sensitivity,
          multiplier: Number(c.multiplier) > 0 ? Number(c.multiplier) : DEFAULT_CAL.multiplier,
          cooldownMs: Number.isFinite(Number(c.cooldownMs)) ? Number(c.cooldownMs) : DEFAULT_CAL.cooldownMs
        };
      } else if (Number(state.sensitivity) > 0) {
        myCal.sensitivity = Number(state.sensitivity);
      }
      renderDevice(status);
    }
    const dev = (window.SharedSensor && room) ? SharedSensor.createDevice("boss", room, {
      onHostState: applyHostState,
      onKicked(reason) {
        if (reason === "kicked" || reason === "reset") clearResumeSafe();
        mySlot = 0;
        peak = 0;
        if (peakTimer) { clearTimeout(peakTimer); peakTimer = null; }
        clearDeviceDisplay();
        $("devicePlay").style.display = "none";
        hideTouchLock();
        releaseWakeLock();
        const reconnect = () => {
          $("devicePick").style.display = "flex";
          setMsg(reason === "replaced" ? "다른 기기가 교체 입장했어요. 팀을 다시 골라 주세요." : "연결이 해제됐어요. 팀을 다시 골라 주세요.");
          if (reason !== "kicked" && reason !== "reset") refreshResume();
        };
        if (window.showDisconnect) window.showDisconnect(reason, reconnect);
        else reconnect();
      }
    }) : null;
    if (!dev) setMsg("방 정보가 없어요. TV 화면의 QR을 다시 스캔해 주세요.");

    function joinTeam(slot) { joinFlow(slot, false); }
    // 센서 권한·터치 잠금 핸들러는 위 공통 패턴(joinFlow/showTouchLock)이 담당한다.

    function flushPeak() {
      if (peakTimer) { clearTimeout(peakTimer); peakTimer = null; }
      if (!dev || !mySlot) { peak = 0; return; }
      if (peak < myCal.sensitivity) { peak = 0; return; }
      const now = Date.now();
      const waitMs = Math.max(150, myCal.cooldownMs) - (now - lastSendAt);
      if (waitMs > 0) {
        // 쿨다운 중 타격 유실 방지: 피크를 버리지 않고 쿨다운 종료 시점에 전송한다.
        // 그 사이 더 큰 타격이 오면 peak가 갱신되어 더 큰 값으로 나간다.
        peakTimer = setTimeout(flushPeak, waitMs);
        return;
      }
      const p = peak;
      peak = 0;
      lastSendAt = now;
      const power = Math.min(300, Math.round(p * 10 * myCal.multiplier));
      dev.send({ type: "hit", power }).catch(() => {});
      if (navigator.vibrate) navigator.vibrate(40);
    }
    // phase와 무관하게 항상 전송한다 (판정은 태블릿).
    // 반응 대결일 때만 임계값 즉시 전송, 그 외에는 피크 수집 전송.
    addEventListener("devicemotion", (e) => {
      if (!mySlot || !dev) return;
      const a = e.accelerationIncludingGravity;
      if (!a || a.x == null) return;
      const mag = Math.abs(Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z) - 9.8);
      if (currentApp === "kick-reaction") {
        const now = Date.now();
        if (mag >= myCal.sensitivity && now - lastSendAt >= 150) {
          lastSendAt = now;
          if (navigator.vibrate) navigator.vibrate(40);
          dev.send({ type: "hit", power: Math.min(300, Math.round(mag * 10 * myCal.multiplier)) }).catch(() => {});
        }
        return;
      }
      if (mag > peak) peak = mag;
      if (peak >= myCal.sensitivity) {
        if (mag < myCal.sensitivity * 0.6) flushPeak();
        else if (!peakTimer) peakTimer = setTimeout(flushPeak, 280);
      }
    });

    return;
  }

  // ================= TV 호스트 =================
  let phase = "idle"; // idle | running | paused | finished
  let hp = settings.maxHp;
  let lowTransformed = false;
  let remainSec = settings.timeSec;
  let elapsedSec = 0;
  let totalHits = 0;
  let stats = {};
  let slots = Array.from({ length: 10 }, (_, i) => ({ slot: i + 1, connected: false }));
  let serverOnline = false;
  let tickTimer = null, lastTickAt = 0;
  let recentHits = []; // {slot, at}
  let hitComboCount = 0, hitComboTimer = null;
  let lastComboAt = 0;
  let calTarget = 0; // 0 = 전체
  let startPending = false; // 준비 시퀀스 진행 중 (phase는 idle 유지 → 타격·응원 차단)

  // 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로.
  // 출발 휘슬은 기존에 없어 기본 꺼짐(켜면 시작 시퀀스가 재생한다).
  const SOUND_APP_ID = "boss-challenge";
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
    : { run: function (o) { if (o && o.onStart) o.onStart(); return true; }, cancel: function () {} };
  function cancelStartSequence() {
    seq.cancel();
    if (startPending) { startPending = false; renderBattle(); pushState(); }
  }

  function freshStats() {
    stats = {};
    for (let i = 1; i <= 10; i++) stats[i] = { hits: 0, totalDamage: 0, bestPower: 0, bestCrit: 0 };
  }
  freshStats();

  const host = window.SharedSensor ? SharedSensor.createHost("boss", {
    onEvent(slot, event) {
      if (!event || event.type !== "hit" || !Number.isFinite(event.power)) return;
      const hasSeq = Number.isFinite(event.seq);
      if (hasSeq) {
        if (lastSeq[slot] === event.seq) return; // 중복 패킷만 버림
        lastSeq[slot] = event.seq;
      }
      applyHit(slot, event.power, hasSeq);
    },
    onSlots(next) {
      if (Array.isArray(next) && next.length) slots = next;
      renderTeamDots();
      renderSlotGrid();
    },
    onStatus(online) {
      serverOnline = Boolean(online);
      renderServerStatus();
    },
    onRoomChange(room, joinUrl) {
      $("roomCode").textContent = "방 코드 " + (room || "----");
      if (window.drawQrToCanvas) drawQrToCanvas($("qrCanvas"), joinUrl);
    }
  }) : null;

  // 태블릿이 유일한 정답: 팀별 현황(teams)을 데미지 변경·종료마다 방송한다.
  function hostState() {
    const boss = BOSSES[settings.bossIdx];
    const hpLeft = Math.max(0, Math.ceil(hp));
    const teamStatus = {};
    for (let i = 1; i <= 10; i++) {
      const st = stats[i] || { hits: 0, totalDamage: 0 };
      const detail = "내 데미지 " + st.totalDamage + " · " + st.hits + "회";
      const statusText = startPending ? "준비 중… · " + detail
        : phase === "running" ? "전투 중 · " + boss.name + " HP " + hpLeft + " · " + detail
        : phase === "paused" ? "일시정지 · " + boss.name + " HP " + hpLeft + " · " + detail
        : phase === "finished" ? (hp <= 0
            ? "종료 · 보스 클리어! · " + detail
            : "종료 · 남은 HP " + hpLeft + " · " + detail)
        : "대기 중 · TV에서 시작하면 측정해요";
      teamStatus[i] = {
        count: st.totalDamage,
        target: null,
        remaining: hpLeft,
        finished: phase === "finished",
        statusText
      };
    }
    return {
      phase, calibrations: settings.calibrations,
      bossName: boss.name, hp: hpLeft, maxHp: settings.maxHp,
      remainSec: Math.max(0, Math.ceil(remainSec)),
      teams: teamStatus
    };
  }
  let pushTimer = null;
  function pushState() {
    if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
    if (host) host.setState(hostState());
  }
  // 타격이 잦아 짧은 trailing throttle로 묶되, 최종 상태는 반드시 나간다.
  function schedulePushState() {
    if (pushTimer) return;
    pushTimer = setTimeout(() => { pushTimer = null; pushState(); }, 120);
  }
  function syncResetState() {
    if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
    if (!host) return;
    if (host.syncReset) host.syncReset(hostState());
    else host.setState(hostState());
  }
  if (host) {
    host.ready.then(() => {
      renderServerStatus();
      const url = host.joinUrl();
      $("roomCode").textContent = "방 코드 " + (host.room() || "----");
      if (window.drawQrToCanvas) drawQrToCanvas($("qrCanvas"), url);
      syncResetState();
    }).catch(() => {
      $("serverStatus").textContent = "서버 연결 실패 — 인터넷을 확인하고 새로고침해 주세요. (무료 서버 첫 연결은 30초쯤 걸릴 수 있어요)";
    });
  } else {
    $("serverStatus").textContent = "동기화 모듈을 불러오지 못했어요. 새로고침해 주세요.";
  }
  function renderServerStatus() {
    const el = $("serverStatus");
    if (serverOnline) {
      el.textContent = "🟢 서버 연결됨";
      el.classList.add("online");
    } else {
      el.textContent = "서버 연결 중… (무료 서버라 첫 연결은 30초쯤 걸릴 수 있어요)";
      el.classList.remove("online");
    }
  }

  function fmtTime(sec) {
    const s = Math.max(0, Math.ceil(sec));
    return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  }
  function renderBattle() {
    const boss = BOSSES[settings.bossIdx];
    const ratioNow = settings.maxHp > 0 ? Math.max(0, hp / settings.maxHp) : 0;
    const isLow = hp > 0 && ratioNow <= 0.3;
    const imgEl = $("bossEmoji");
    const wantSrc = bossImg(boss, isLow ? "low" : "normal");
    if (wantSrc && imgEl.getAttribute("src") !== wantSrc) imgEl.src = wantSrc;
    imgEl.alt = boss.name;
    const bgSrc = bossImg(boss, "bg");
    if (bgSrc && stage.dataset.bossBg !== boss.key) {
      stage.dataset.bossBg = boss.key;
      stage.style.backgroundImage = "linear-gradient(rgba(5,8,14,.42),rgba(5,8,14,.55)),url(" + bgSrc + ")";
    }
    if (isLow && !lowTransformed) {
      lowTransformed = true;
      if (phase === "running" || phase === "paused") {
        const area = $("bossArea");
        area.classList.remove("low-transform"); void area.offsetWidth; area.classList.add("low-transform");
        shakeBoss();
        sfx.warn();
        showToast("⚠️ 보스가 폭주했어요!");
      }
    } else if (!isLow) {
      lowTransformed = false;
    }
    $("hpBossName").textContent = boss.name + (settings.mode === "hard" ? " 🛡️" : "");
    $("hpText").textContent = Math.max(0, Math.ceil(hp)) + " / " + settings.maxHp;
    const ratio = settings.maxHp > 0 ? Math.max(0, hp / settings.maxHp) : 0;
    const fill = $("hpFill");
    fill.style.width = (ratio * 100).toFixed(1) + "%";
    fill.classList.toggle("low", ratio <= 0.2);
    const timeBox = $("timeBox");
    timeBox.textContent = fmtTime(remainSec);
    timeBox.classList.toggle("urgent", phase === "running" && remainSec <= 10);
    $("bossArea").classList.toggle("low", isLow);
    const ring = $("bossRing");
    ring.classList.toggle("shield", settings.mode === "hard" && hp > 0);
    ring.classList.toggle("rage", hp > 0 && ratio <= 0.5 && ratio > 0.2);
    ring.classList.toggle("final", hp > 0 && ratio <= 0.2);
    $("bossState").textContent =
      hp <= 0 ? "💥 보스를 쓰러뜨렸어요!" :
      ratio <= 0.2 ? "🔥 마지막 일격 찬스!" :
      ratio <= 0.3 ? "⚠️ 보스가 폭주했어요!" :
      ratio <= 0.5 ? "😡 보스가 분노했어요!" :
      settings.mode === "hard" ? "🛡️ 방어막! 커트라인 " + settings.cutline + " 이상만 관통" : "";
    const startBtn = $("startBtn");
    startBtn.textContent = startPending ? "준비 중…" :
      phase === "running" ? "⏸ 일시정지" :
      phase === "paused" ? "▶ 계속" :
      phase === "finished" ? "▶ 다시 시작" : "▶ 시작";
    startBtn.disabled = startPending;
  }
  function renderTeamDots() {
    const wrap = $("teamDots");
    wrap.innerHTML = "";
    for (let i = 1; i <= settings.teamCount; i++) {
      const s = slots.find((x) => x.slot === i);
      const chip = document.createElement("div");
      chip.className = "team-dot" + (s && s.connected ? " on" : "");
      chip.innerHTML = '<span class="dot"></span>' + i + "팀";
      wrap.appendChild(chip);
    }
  }
  function popup(text, cls, badge) {
    const layer = $("popupLayer");
    const el = document.createElement("div");
    el.className = "dmg-popup" + (cls ? " " + cls : "");
    if (badge) {
      const b = document.createElement("span"); b.className = "crit-badge"; b.textContent = badge;
      const n = document.createElement("span"); n.textContent = text;
      el.appendChild(b); el.appendChild(n);
    } else el.textContent = text;
    const zone = Math.random();
    let x, y, dx;
    if (zone < 0.4) { x = 11 + Math.random() * 13; y = 26 + Math.random() * 42; dx = -(35 + Math.random() * 45); }
    else if (zone < 0.8) { x = 76 + Math.random() * 13; y = 26 + Math.random() * 42; dx = 35 + Math.random() * 45; }
    else { x = 34 + Math.random() * 32; y = 7 + Math.random() * 9; dx = (Math.random() - 0.5) * 120; }
    el.style.left = x + "%";
    el.style.top = y + "%";
    el.style.setProperty("--dx", dx + "px");
    el.style.setProperty("--rot", ((Math.random() - 0.5) * 14).toFixed(1) + "deg");
    layer.appendChild(el);
    setTimeout(() => el.remove(), 1050);
    while (layer.children.length > 10) layer.firstChild.remove();
    return { x, y };
  }
  function spawnParticles(xPct, yPct, tier) {
    const layer = $("particleLayer");
    const count = tier === "crit" ? 30 : tier === "strong" ? 17 : 9;
    const colors = tier === "crit" ? ["#fde68a", "#fb923c", "#ef4444", "#fff7ed"]
      : tier === "strong" ? ["#fde68a", "#fbbf24", "#fb923c"] : ["#ffffff", "#e2e8f0", "#fde68a"];
    for (let i = 0; i < count; i++) {
      const p = document.createElement("span");
      p.className = "spark" + (tier === "crit" && i % 3 === 0 ? " bolt" : "");
      const ang = Math.random() * Math.PI * 2;
      const dist = (tier === "crit" ? 150 : tier === "strong" ? 110 : 75) * (0.45 + Math.random() * 0.75);
      p.style.left = xPct + "%"; p.style.top = yPct + "%";
      p.style.background = colors[i % colors.length];
      p.style.setProperty("--px", Math.cos(ang) * dist + "px");
      p.style.setProperty("--py", (Math.sin(ang) * dist - 45) + "px");
      p.style.setProperty("--pr", (Math.random() * 360).toFixed(0) + "deg");
      const size = tier === "crit" ? 9 + Math.random() * 9 : 6 + Math.random() * 7;
      p.style.width = size + "px"; p.style.height = (size * (p.classList.contains("bolt") ? 2.6 : 1)) + "px";
      layer.appendChild(p);
      setTimeout(() => p.remove(), 760);
    }
    while (layer.children.length > 140) layer.firstChild.remove();
  }
  function hitFx(tier) {
    const area = $("bossArea");
    // 타격 지점: 보스 몸통 주변(얼굴 정중앙 회피)
    const side = Math.random() < 0.5 ? -1 : 1;
    const hx = 50 + side * (13 + Math.random() * 17);
    const hy = 34 + Math.random() * 36;
    const ring = document.createElement("div");
    ring.className = "impact-ring tier-" + tier;
    ring.style.left = hx + "%"; ring.style.top = hy + "%";
    area.appendChild(ring); setTimeout(() => ring.remove(), 520);
    const slash = document.createElement("div");
    slash.className = "slash tier-" + tier;
    slash.style.left = hx + "%"; slash.style.top = hy + "%";
    slash.style.setProperty("--sr", ((Math.random() - 0.5) * 90).toFixed(0) + "deg");
    area.appendChild(slash); setTimeout(() => slash.remove(), 420);
    spawnParticles(hx, hy, tier);
    area.classList.remove("hit-shake", "hit-shake-hard");
    void area.offsetWidth;
    area.classList.add(tier === "normal" ? "hit-shake" : "hit-shake-hard");
  }
  function bumpCombo() {
    hitComboCount++;
    const el = $("hitCombo");
    if (hitComboCount >= 2) {
      el.textContent = hitComboCount + " HIT!";
      el.classList.add("show");
      el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop");
    }
    clearTimeout(hitComboTimer);
    hitComboTimer = setTimeout(resetCombo, 2000);
  }
  function resetCombo() {
    hitComboCount = 0;
    clearTimeout(hitComboTimer); hitComboTimer = null;
    const el = $("hitCombo");
    el.classList.remove("show", "pop"); el.textContent = "";
  }
  function shakeBoss(tier) {
    const el = $("bossEmoji");
    el.classList.remove("shake", "hit-normal", "hit-strong", "hit-crit");
    void el.offsetWidth;
    el.classList.add(tier === "crit" ? "hit-crit" : tier === "strong" ? "hit-strong" : "hit-normal");
  }
  function dealDamage(amount) {
    hp = Math.max(0, hp - amount);
    if (hp <= 0 && phase === "running") finish(true);
  }
  function checkCombo(slot) {
    const now = Date.now();
    recentHits = recentHits.filter((h) => now - h.at <= 1000);
    recentHits.push({ slot, at: now });
    const teams = new Set(recentHits.map((h) => h.slot));
    if (teams.size >= 2 && now - lastComboAt >= 2000 && phase === "running") {
      lastComboAt = now;
      const bonus = teams.size * 20;
      const banner = $("comboBanner");
      banner.textContent = "🔥 합동 필살기! +" + bonus;
      banner.classList.remove("show");
      void banner.offsetWidth;
      banner.classList.add("show");
      popup("+" + bonus, "super", "🔥 합동 필살기");
      sfx.combo();
      dealDamage(bonus);
    }
  }
  const lastHitAt = {}; // seq 없는 구형 폰 전용 중복 방지
  const lastSeq = {}; // slot -> 마지막 seq (중복 패킷만 버림, 시간 쿨다운으로 legit 타격을 버리지 않음)
  function applyHit(slot, power, hasSeq) {
    if (startPending || phase !== "running" || hp <= 0) return;
    const nowMs = Date.now();
    if (!hasSeq && lastHitAt[slot] && nowMs - lastHitAt[slot] < 150) return;
    lastHitAt[slot] = nowMs;
    power = Math.max(0, Math.round(power));
    totalHits++;
    const st = stats[slot];
    if (st) {
      st.hits++;
      if (power > st.bestPower) st.bestPower = power;
    }
    if (settings.mode === "hard" && power < settings.cutline) {
      popup("🛡️ 0", "blocked");
      sfx.shield();
      renderBattle();
      schedulePushState();
      return;
    }
    let mult = 1, cls = "", tier = "normal", badge = "";
    if (power >= settings.crit2) {
      mult = settings.mode === "hard" ? 3.0 : 2.0;
      cls = "super"; tier = "crit";
      badge = settings.mode === "hard" ? "MEGA CRITICAL!" : "CRITICAL!";
    } else if (power >= settings.crit1) {
      mult = 1.5;
      cls = "crit"; tier = "strong";
    }
    const damage = Math.round(power * mult);
    if (st) {
      st.totalDamage += damage;
      if (mult > 1 && damage > st.bestCrit) st.bestCrit = damage;
    }
    popup("-" + damage, cls, badge);
    shakeBoss(tier); hitFx(tier); bumpCombo();
    if (cls === "super") sfx.super();
    else if (cls === "crit") sfx.crit();
    else sfx.hit();
    dealDamage(damage);
    if (phase === "running") checkCombo(slot);
    renderBattle();
    if (phase === "finished") pushState(); // 최종 상태 즉시 보장
    else schedulePushState();
  }

  let resultGen = 0;
  function resetBattle() {
    resultGen++;
    cancelStartSequence();
    phase = "idle";
    hp = settings.maxHp;
    remainSec = settings.timeSec;
    elapsedSec = 0;
    totalHits = 0;
    recentHits = [];
    lastComboAt = 0;
    for (const k in lastHitAt) delete lastHitAt[k];
    for (const k in lastSeq) delete lastSeq[k];
    resetCombo();
    freshStats();
    stopTick();
    renderBattle();
    syncResetState();
  }
  function startTick() {
    stopTick();
    lastTickAt = Date.now();
    tickTimer = setInterval(() => {
      if (phase !== "running") return;
      const now = Date.now();
      const dt = (now - lastTickAt) / 1000;
      lastTickAt = now;
      remainSec -= dt;
      elapsedSec += dt;
      speakCount8(remainSec);
      if (remainSec <= 0) {
        remainSec = 0;
        renderBattle();
        finish(hp <= 0);
        return;
      }
      renderBattle();
    }, 100);
  }
  function stopTick() { if (tickTimer) clearInterval(tickTimer); tickTimer = null; }

  function beginBattleWithSequence() {
    if (startPending) return;
    resetBattle(); // phase=idle로 초기화·syncReset (준비 중 타격·응원 차단)
    startPending = true;
    renderBattle();
    pushState(); // 폰에 "준비 중" 표시
    const started = seq.run({
      delay: settings.startDelay,
      appId: SOUND_APP_ID,
      soundDefaults: SOUND_DEFAULTS,
      startWhistle: true,
      onPhase: function () {},
      onStart: function () {
        startPending = false;
        phase = "running";
        startTick();
        renderBattle();
        syncResetState(); // 시작 시 폰 표시·쿨다운 초기화
      }
    });
    if (started === false) { startPending = false; renderBattle(); pushState(); }
  }
  $("startBtn").addEventListener("click", () => {
    if (startPending) return;
    if (phase === "running") {
      cancelStartSequence();
      phase = "paused";
      renderBattle();
      pushState();
    } else if (phase === "paused") {
      // 일시정지 후 계속은 시퀀스 없이 즉시 재개
      phase = "running";
      lastTickAt = Date.now();
      renderBattle();
      pushState();
    } else {
      beginBattleWithSequence();
    }
  });
  $("resetBtn").addEventListener("click", () => { cancelStartSequence(); resetBattle(); showToast("초기화했어요"); });
  $("cheerBtn").addEventListener("click", () => {
    if (startPending || phase !== "running" || hp <= 0) { showToast("전투 중에만 응원 타격할 수 있어요"); return; }
    totalHits++;
    popup("-30", "cheer");
    shakeBoss("normal"); hitFx("normal"); bumpCombo();
    sfx.crit();
    dealDamage(30);
    renderBattle();
    if (phase === "finished") pushState();
    else schedulePushState();
  });
  $("exitBtn").addEventListener("click", () => { cancelStartSequence(); location.href = "../../index.html"; });

  function finish(cleared) {
    phase = "finished";
    stopTick();
    renderBattle();
    pushState();
    if (soundGate("endWhistle")) { if (cleared) sfx.fanfare(); else sfx.fail(); }
    const remainPct = settings.maxHp > 0 ? Math.round((hp / settings.maxHp) * 100) : 0;
    $("resultTitle").textContent = cleared ? "🎉 보스 클리어!" : "💪 아쉬워요! 다음엔 꼭!";
    $("resultSub").textContent = cleared
      ? "클리어 타임 " + fmtTime(elapsedSec) + " · 총 타격 " + totalHits + "회"
      : "남은 HP " + remainPct + "% · 총 타격 " + totalHits + "회";
    const teams = [];
    for (let i = 1; i <= settings.teamCount; i++) teams.push({ team: i, ...stats[i] });
    const best = (key) => teams.reduce((a, b) => (b[key] > (a ? a[key] : 0) ? b : a), null);
    const mvp = best("totalDamage"), powerKing = best("bestCrit"), hitKing = best("hits");
    $("awardMvp").textContent = mvp ? mvp.team + "팀 (" + mvp.totalDamage + ")" : "-";
    $("awardPower").textContent = powerKing ? powerKing.team + "팀 (" + powerKing.bestCrit + ")" : "없음";
    $("awardHits").textContent = hitKing ? hitKing.team + "팀 (" + hitKing.hits + "회)" : "-";
    const table = $("resultTable");
    table.innerHTML = '<div class="result-row head"><div>팀</div><div>타격 수</div><div>누적 데미지</div><div>최고 파워</div></div>';
    teams.forEach((t) => {
      const row = document.createElement("div");
      row.className = "result-row";
      row.innerHTML = '<div class="team-cell">' + t.team + "팀</div><div>" + t.hits + "회</div><div>" +
        t.totalDamage + "</div><div>" + t.bestPower + "</div>";
      table.appendChild(row);
    });
    const gen = ++resultGen;
    setTimeout(() => { if (gen === resultGen) $("resultModal").style.display = "flex"; }, cleared ? 700 : 300);
  }
  $("resultCloseBtn").addEventListener("click", () => { $("resultModal").style.display = "none"; });
  $("resultAgainBtn").addEventListener("click", () => {
    $("resultModal").style.display = "none";
    beginBattleWithSequence();
  });

  // ================= 세팅 =================
  function renderSlotGrid() {
    const grid = $("slotGrid");
    grid.innerHTML = "";
    for (let i = 1; i <= 10; i++) {
      const s = slots.find((x) => x.slot === i);
      const on = Boolean(s && s.connected);
      const chip = document.createElement("div");
      chip.className = "slot-chip" + (on ? " on" : "");
      chip.innerHTML = '<div class="slot-name">' + i + '팀</div><div class="slot-state">' +
        (on ? "🟢 연결됨" : "⚪ 대기") + "</div>";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ctrl-btn";
      btn.textContent = "강제 해제";
      btn.disabled = !on;
      btn.addEventListener("click", () => { if (host) host.kick(i); showToast(i + "팀 연결을 해제했어요"); });
      chip.appendChild(btn);
      grid.appendChild(chip);
    }
  }
  function renderCalTargets() {
    const row = $("calTargetRow");
    row.innerHTML = "";
    const mk = (value, label) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cal-target" + (calTarget === value ? " selected" : "");
      btn.textContent = label;
      btn.addEventListener("click", () => { calTarget = value; renderCalTargets(); syncCalInputs(); });
      row.appendChild(btn);
    };
    mk(0, "전체");
    for (let i = 1; i <= settings.teamCount; i++) mk(i, i + "팀");
    if (calTarget > settings.teamCount) calTarget = 0;
  }
  function syncCalInputs() {
    const c = calTarget === 0 ? settings.calibrations[1] : settings.calibrations[calTarget];
    $("calSensInput").value = c.sensitivity;
    $("calMultInput").value = c.multiplier;
    $("calCoolInput").value = c.cooldownMs;
  }
  function applyCalibration(cal) {
    const targets = calTarget === 0
      ? Array.from({ length: 10 }, (_, i) => i + 1)
      : [calTarget];
    targets.forEach((i) => { settings.calibrations[i] = { ...cal }; });
    saveSettings();
    pushState();
    showToast((calTarget === 0 ? "전체 팀" : calTarget + "팀") + " 보정을 적용했어요");
  }
  $("calApplyBtn").addEventListener("click", () => {
    applyCalibration({
      sensitivity: Math.max(1, Number($("calSensInput").value) || DEFAULT_CAL.sensitivity),
      multiplier: Math.max(0.1, Number($("calMultInput").value) || DEFAULT_CAL.multiplier),
      cooldownMs: Math.max(0, Number($("calCoolInput").value) || 0)
    });
  });
  $("calPresetBtn").addEventListener("click", () => {
    const cal = { sensitivity: 8, multiplier: 1.4, cooldownMs: Number($("calCoolInput").value) || DEFAULT_CAL.cooldownMs };
    $("calSensInput").value = cal.sensitivity;
    $("calMultInput").value = cal.multiplier;
    applyCalibration(cal);
  });
  $("resetAllBtn").addEventListener("click", () => {
    if (host) host.reset();
    syncResetState();
    showToast("모든 팀 연결을 초기화했어요");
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

  function buildBossGrid() {
    const grid = $("bossGrid");
    grid.innerHTML = "";
    BOSSES.forEach((boss, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "boss-pick" + (settings.bossIdx === idx ? " selected" : "");
      const thumb = bossImg(boss, "normal");
      btn.innerHTML = (thumb ? '<img class="pick-img" src="' + thumb + '" alt="" />' : '<span class="pick-emoji">' + boss.emoji + "</span>") + boss.name;
      btn.addEventListener("click", () => {
        settings.bossIdx = idx;
        saveSettings();
        buildBossGrid();
        if (phase === "idle" || phase === "finished") resetBattle();
        else { renderBattle(); pushState(); }
      });
      grid.appendChild(btn);
    });
  }
  function syncSettingInputs() {
    $("hpInput").value = settings.maxHp;
    $("timeInput").value = settings.timeSec;
    $("teamCountInput").value = settings.teamCount;
    $("cutlineInput").value = settings.cutline;
    $("crit1Input").value = settings.crit1;
    $("crit2Input").value = settings.crit2;
    $("modeNormalBtn").classList.toggle("selected", settings.mode === "normal");
    $("modeHardBtn").classList.toggle("selected", settings.mode === "hard");
    document.querySelectorAll(".start-delay-btn").forEach((btn) => {
      btn.classList.toggle("selected", Number(btn.dataset.delay) === settings.startDelay);
    });
  }
  function readSettingInputs() {
    settings.maxHp = Math.min(99999, Math.max(100, Number($("hpInput").value) || 3000));
    settings.timeSec = Math.min(1800, Math.max(10, Number($("timeInput").value) || 120));
    settings.teamCount = Math.min(10, Math.max(1, Math.round(Number($("teamCountInput").value) || 4)));
    settings.cutline = Math.min(300, Math.max(0, Number($("cutlineInput").value) || 0));
    settings.crit1 = Math.min(300, Math.max(10, Number($("crit1Input").value) || 150));
    settings.crit2 = Math.min(300, Math.max(settings.crit1, Number($("crit2Input").value) || 200));
    saveSettings();
    syncSettingInputs();
    renderTeamDots();
    renderCalTargets();
    if (phase === "idle" || phase === "finished") resetBattle();
    else { renderBattle(); pushState(); }
  }
  ["hpInput", "timeInput", "teamCountInput", "cutlineInput", "crit1Input", "crit2Input"].forEach((id) => {
    $(id).addEventListener("change", readSettingInputs);
  });
  $("modeNormalBtn").addEventListener("click", () => { settings.mode = "normal"; saveSettings(); syncSettingInputs(); renderBattle(); pushState(); });
  $("modeHardBtn").addEventListener("click", () => { settings.mode = "hard"; saveSettings(); syncSettingInputs(); renderBattle(); pushState(); });
  document.querySelectorAll(".start-delay-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      settings.startDelay = Number(btn.dataset.delay) || 1.0;
      saveSettings();
      syncSettingInputs();
    });
  });

  $("settingBtn").addEventListener("click", () => {
    cancelStartSequence();
    buildBossGrid();
    syncSettingInputs();
    renderSlotGrid();
    renderCalTargets();
    syncCalInputs();
    renderServerStatus();
    if (host && host.room()) {
      $("roomCode").textContent = "방 코드 " + host.room();
      if (window.drawQrToCanvas) drawQrToCanvas($("qrCanvas"), host.joinUrl());
    }
    $("settingModal").style.display = "flex";
  });
  $("settingCloseBtn").addEventListener("click", () => {
    readSettingInputs();
    $("settingModal").style.display = "none";
  });

  renderBattle();
  renderTeamDots();
  renderSlotGrid();
  pushState();
})();
