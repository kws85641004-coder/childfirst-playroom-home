(function () {
  "use strict";
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_kick_mugunghwa_v1";
  const LANE_COLORS = ["#4ea8de", "#ef476f", "#52b788", "#ffd166", "#f77f00", "#a78bfa", "#22d3ee", "#f472b6", "#a3e635", "#facc15"];
  const SYLLABLES = ["무", "궁", "화", "꽃", "이", "피", "었", "습", "니", "다"];
  const SPEEDS = {
    slow:   { label: "초보", rateMin: 0.65, rateMax: 0.85, chantMin: 3000, chantMax: 5000, redMin: 1800, redMax: 2800 },
    normal: { label: "중급", rateMin: 0.95, rateMax: 1.25, chantMin: 2000, chantMax: 3500, redMin: 1400, redMax: 2300 },
    fast:   { label: "고수", rateMin: 1.35, rateMax: 1.75, chantMin: 1200, chantMax: 2200, redMin: 1000, redMax: 1800 }
  };
  const RED_GRACE_MS = 250; // 빨강 전환 직후 도착한 발차기는 초록으로 인정 (센서·통신 지연 보정)
  const params = new URLSearchParams(location.search);
  const isDevice = params.get("join") === "1";

  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");
  /* 소리 토글: 기본값=기존 동작 (공용 assets/sound-toggles.js) */
  const SOUND_APP_ID = "kick-mugunghwa";
  const SOUND_DEFAULTS = { readyVoice: true, startVoice: true, startWhistle: false, endWhistle: false };
  function soundToggleOn(key) {
    return window.SoundToggles
      ? SoundToggles.isEnabled(SOUND_APP_ID, key, SOUND_DEFAULTS)
      : soundOn && SOUND_DEFAULTS[key] === true;
  }
  function playStartWhistle() {
    if (window.SoundToggles) SoundToggles.playStartWhistle(SOUND_APP_ID, SOUND_DEFAULTS);
    else if (soundToggleOn("startWhistle") && window.FxSound) FxSound.whistle();
  }
  function playEndWhistle() {
    if (window.SoundToggles) SoundToggles.playEndWhistle(SOUND_APP_ID, SOUND_DEFAULTS);
    else if (soundToggleOn("endWhistle") && window.FxSound) FxSound.longAlarm();
  }
  function mountSoundToggles() {
    // mountButton은 [🔊 소리] 버튼을 반환하므로 설정 화면 상단에 실제로 배치해야 칩이 열린다.
    if (!window.SoundToggles || typeof SoundToggles.mountButton !== "function") return;
    const host = document.getElementById("soundToggleMount");
    const el = SoundToggles.mountButton(SOUND_APP_ID, { timer: false, defaults: SOUND_DEFAULTS });
    if (el && el.nodeType === 1 && !el.parentNode && host) host.appendChild(el);
  }
  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");

  function tone(freq, durMs, delayMs, vol, type) {
    if (!soundOn) return;
    if (window.FxSound && FxSound.tone) { FxSound.tone(freq, durMs, delayMs || 0, vol || 0.14, type || "sine"); return; }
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
  function speak(text, rate) {
    if (!soundOn || !("speechSynthesis" in window)) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "ko-KR";
      u.rate = rate || 1;
      u.volume = 1;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }
  function cancelSpeak() {
    if ("speechSynthesis" in window) { try { window.speechSynthesis.cancel(); } catch (e) {} }
  }

  // ================= 모바일 센서 뷰 (기존 strike 패턴) =================
  if (isDevice) {
    viewportWrap.style.display = "none";
    document.documentElement.classList.add("join-mode");
    $("mobileView").style.display = "block";
    const room = params.get("room") || "";
    // 폰=순수 센서: 자체 카운트/판단 없이 태블릿 패킷만 표시하고, 충격은 무조건 전송한다.
    let mySlot = null;
    let calib = { sensitivity: 12, multiplier: 1, cooldownMs: 300 };
    let lastState = null;
    let currentApp = null, lastResetSeq = null, lastSyncReset = false;
    let lastSentAt = 0, peak = 0, peakAt = 0;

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
        btn.textContent = "🔄 방금 하던 " + team + "번 바로 이어하기";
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
      $("teamSelectScreen").style.display = "none";
      $("sensorScreen").style.display = "flex";
      syncMobile();
    }
    function showTeamSelect(msg) {
      mySlot = null;
      lastState = null;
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
          SharedSensor.joinConfirm(slot + "번으로 입장할까요?\n이미 다른 기기가 연결돼 있으면 그 기기는 나가고 이 기기가 대신 연결돼요.", doJoin);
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
      leaveToTeamSelect("번호를 다시 선택하세요.");
    });
    $("lockExitBtn").addEventListener("click", function (e) {
      e.stopPropagation();
      leaveToTeamSelect("나갔어요. 다시 입장하려면 번호를 선택하세요.");
    });
    $("lockRelockBtn").addEventListener("click", function (e) {
      e.stopPropagation();
      if (mySlot) showTouchLock(); else hideTouchLock();
    });
    refreshResume();

    const dev = (window.SharedSensor && room) ? SharedSensor.createDevice("kick-mugunghwa", room, {
      onHostState(state) {
        if (!state) return;
        // syncReset/앱 전환: 이전 앱의 피크·쿨다운·캘리브레이션을 버린다 (strike 패턴)
        const app = state.app || state.sensorApp || null;
        const isReset = Boolean(state.syncReset) &&
          (state.resetSeq != null ? state.resetSeq !== lastResetSeq : !lastSyncReset);
        if (state.resetSeq != null) lastResetSeq = state.resetSeq;
        lastSyncReset = Boolean(state.syncReset);
        if (isReset || (app && currentApp && app !== currentApp)) {
          peak = 0; peakAt = 0; lastSentAt = 0;
          calib = { sensitivity: 12, multiplier: 1, cooldownMs: 300 };
        }
        if (app) currentApp = app;
        lastState = state; // syncReset 포함: 이전 앱 배지/숫자를 패킷 값으로 즉시 덮어쓴다
        if (mySlot && state.calibrations && state.calibrations[mySlot]) {
          calib = { sensitivity: 12, multiplier: 1, cooldownMs: 300, ...state.calibrations[mySlot] };
        }
        syncMobile();
      },
      onKicked(reason) {
        if (reason === "kicked" || reason === "reset") clearResumeSafe();
        mySlot = null; lastState = null;
        syncMobile();
        $("sensorScreen").style.display = "none";
        hideTouchLock();
        releaseWakeLock();
        const reconnect = () => {
          $("teamSelectScreen").style.display = "flex";
          $("mobileMsg").textContent = "연결이 해제됐어요. 번호를 다시 선택하세요.";
          if (reason !== "kicked" && reason !== "reset") refreshResume();
        };
        if (window.showDisconnect) window.showDisconnect(reason, reconnect);
        else reconnect();
      }
    }) : null;
    if (!dev) $("mobileMsg").textContent = "방 정보가 없어요. TV 화면의 QR을 다시 스캔해 주세요.";

    function packetStatus() {
      if (!lastState || !mySlot) return null;
      if (window.SharedSensor && SharedSensor.phoneStatus) {
        try { return SharedSensor.phoneStatus(lastState, mySlot); } catch (e) {}
      }
      const t = (lastState.teams && lastState.teams[mySlot]) || {};
      return {
        app: lastState.app, appLabel: lastState.appLabel, phase: lastState.phase,
        statusText: t.statusText, count: t.count, target: t.target,
        remaining: t.remaining, finished: t.finished
      };
    }
    function syncMobile() {
      const st = packetStatus() || {};
      const el = $("mobilePhase");
      const statusText = st.statusText || "";
      // 초록/빨강 표시는 패킷 statusText에 있을 때만 (다른 앱 패킷이어도 깨지지 않음)
      el.className = "mobile-phase"
        + (st.finished ? " green" : statusText.includes("🟢") ? " green"
          : statusText.includes("🔴") ? " red"
          : st.phase === "finished" ? " finished" : "");
      el.textContent = statusText || (st.appLabel ? st.appLabel + (st.phase === "running" ? " 진행 중" : "") : "대기 중");
      $("myProgress").textContent = (Number.isFinite(st.count) ? st.count : 0)
        + " / " + (Number.isFinite(st.target) ? st.target : "-");
      $("myRemain").textContent = Number.isFinite(st.remaining) ? st.remaining + "개" : "-";
      if (st.appLabel && $("mobileTitle")) $("mobileTitle").textContent = st.appLabel;
      if ($("mobileGuide")) {
        $("mobileGuide").textContent = st.appLabel
          ? st.appLabel + (st.phase === "running" ? " 진행 중" : "") + " · 미트에 폰을 단단히 붙이세요."
          : "미트에 폰을 단단히 붙이세요.";
      }
      if (mySlot) {
        const ownApp = !st.app || st.app === "kick-mugunghwa";
        $("mobileTeamLabel").textContent = ownApp && lastState && lastState.mode === "team"
          ? mySlot + "번 · " + (mySlot % 2 === 1 ? "🔵 청팀" : "🔴 홍팀")
          : mySlot + "번";
      }
    }

    const grid = $("mobileTeamGrid");
    for (let i = 1; i <= 10; i++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mobile-team-btn";
      btn.textContent = i + "번";
      btn.addEventListener("click", () => joinFlow(i, false));
      grid.appendChild(btn);
    }
    // 센서 권한·터치 잠금 핸들러는 위 공통 패턴(joinFlow/showTouchLock)이 담당한다.

    // 가속도 측정: phase/초록·빨강/완료 여부와 무관하게 무조건 전송, 판정은 TV(호스트)가 한다
    addEventListener("devicemotion", (e) => {
      if (!mySlot || !dev) return;
      const a = e.accelerationIncludingGravity;
      if (!a || a.x == null) return;
      const mag = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
      const impact = mag - 9.8;
      const now = Date.now();
      // 현재 앱이 반응 대결이면 피크 대기 없이 임계값 즉시 전송 (반응속도 보존, 판정은 태블릿)
      const curApp = lastState && (lastState.app || lastState.sensorApp);
      if (curApp === "kick-reaction") {
        const absImpact = Math.abs(impact);
        if (absImpact >= calib.sensitivity && now - lastSentAt >= 150) {
          lastSentAt = now; peak = 0;
          if (navigator.vibrate) navigator.vibrate(40);
          dev.send({ type: "hit", power: Math.min(300, Math.round(absImpact * 10)) }).catch(() => {});
        }
        return;
      }
      if (impact > peak) { peak = impact; peakAt = now; }
      const settled = now - peakAt > 120 || impact < calib.sensitivity * 0.4;
      if (peak >= calib.sensitivity && settled && now - lastSentAt >= Math.max(150, calib.cooldownMs)) {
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

  // ================= TV 호스트 =================
  mountSoundToggles(); // 호스트 전용 (?join=1은 위에서 반환)
  function fitStage() {
    const s = Math.min((viewportWrap.clientWidth || innerWidth) / 1280, (viewportWrap.clientHeight || innerHeight) / 800);
    stage.style.transform = "scale(" + (s > 0 ? s : 1) + ")";
  }
  new ResizeObserver(fitStage).observe(viewportWrap);
  addEventListener("resize", fitStage);
  fitStage();
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 2000);
  }

  // 설정 (로비)
  const settings = { mode: "solo", goal: 20, sensitivity: 12, speed: "normal" };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (s.mode === "solo" || s.mode === "team") settings.mode = s.mode;
    if (Number.isFinite(s.goal)) settings.goal = Math.min(50, Math.max(10, Math.round(s.goal / 5) * 5));
    if (Number.isFinite(s.sensitivity)) settings.sensitivity = Math.min(24, Math.max(4, Math.round(s.sensitivity)));
    if (SPEEDS[s.speed]) settings.speed = s.speed;
  } catch (e) {}
  function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) {} }
  function calibrations() {
    const out = {};
    for (let i = 1; i <= 10; i++) out[i] = { sensitivity: settings.sensitivity, multiplier: 1, cooldownMs: 300 };
    return out;
  }

  // 게임 상태
  let phase = "idle"; // idle | preparing | running | paused | finished
  let light = "off";  // off | green | red
  let lanes = [];     // {key, name, color, slots:[], progress, resets, hits}
  let elapsedMs = 0, elapsedTimer = null, lastElapsedTick = 0;
  let lightTimer = null, sylTimer = null, redStartedAt = 0, turnId = 0;
  let slots = [];
  for (let i = 1; i <= 10; i++) slots.push({ slot: i, connected: false });
  let serverOnline = null;
  let resultFinal = false, resumeAfterResult = false;
  const lastHitAt = {}; // slot -> ms (중복 타격 방지)

  const seq = window.StartSequence
    ? StartSequence.create({ soundOn: function () { return soundOn; } })
    : { run: function (o) { if (o && o.onStart) o.onStart(); return true; }, cancel: function () {} };

  const lastSeq = {}; // slot -> 마지막 seq (중복 패킷만 버림)
  const host = window.SharedSensor ? SharedSensor.createHost("kick-mugunghwa", {
    onEvent(slot, event) {
      if (!event || event.type !== "hit") return;
      const hasSeq = Number.isFinite(event.seq);
      if (hasSeq) {
        if (lastSeq[slot] === event.seq) return;
        lastSeq[slot] = event.seq;
      }
      applyHit(slot, false, hasSeq);
    },
    onSlots(next) {
      if (Array.isArray(next) && next.length) slots = next;
      renderSlots();
      renderLaneDots();
    },
    onStatus(online) { serverOnline = online; renderServerStatus(); },
    onRoomChange(room, joinUrl) {
      $("roomCode").textContent = room || "----";
      try { if (window.drawQrToCanvas) drawQrToCanvas($("qrCanvas"), joinUrl); } catch (e) {}
    }
  }) : null;

  let broadcastTimer = null;
  function buildState() {
    const progress = {};
    lanes.forEach((l) => { progress[l.key] = l.progress; });
    const teamsState = {};
    for (let slot = 1; slot <= 10; slot++) {
      const lane = laneOfSlot(slot);
      const count = lane ? lane.progress : 0;
      const finished = Boolean(lane && lane.progress >= settings.goal);
      teamsState[slot] = {
        count, target: settings.goal, remaining: Math.max(0, settings.goal - count), finished,
        statusText: finished ? "🏁 도착!"
          : phase === "running" && light === "green" ? "🟢 차세요!"
          : phase === "running" && light === "red" ? "🔴 멈춰!"
          : phase === "running" ? "준비…"
          : phase === "preparing" ? "준비하세요!"
          : phase === "paused" ? "일시정지"
          : phase === "finished" ? "종료" : "대기 중"
      };
    }
    return {
      phase: phase === "preparing" ? "idle" : phase,
      light, mode: settings.mode, goal: settings.goal,
      progress, teams: teamsState, calibrations: calibrations()
    };
  }
  function broadcastState(immediate) {
    if (!host) return;
    const send = () => { broadcastTimer = null; host.setState(buildState()); };
    if (immediate) { clearTimeout(broadcastTimer); send(); }
    else if (!broadcastTimer) broadcastTimer = setTimeout(send, 150); // 짧은 묶음, 최종 상태 보장
  }
  function syncResetState() { // 시작/초기화/재시작: 폰의 이전 앱 표시를 현재 상태로 강제 초기화
    if (!host) return;
    clearTimeout(broadcastTimer); broadcastTimer = null;
    if (host.syncReset) host.syncReset(buildState());
    else host.setState(buildState());
  }
  function renderServerStatus() {
    const el = $("serverStatus");
    el.className = "server-status" + (serverOnline === true ? " online" : serverOnline === false ? " offline" : "");
    el.textContent = serverOnline === true ? "● 서버 연결됨" : serverOnline === false ? "● 서버 끊김 (자동 재연결 중)" : "서버 연결 중…";
  }
  function drawQr() {
    if (host && host.room()) {
      $("roomCode").textContent = host.room();
      try { if (window.drawQrToCanvas) drawQrToCanvas($("qrCanvas"), host.joinUrl()); } catch (e) {}
    }
  }
  if (host) {
    host.ready.then(() => {
      drawQr();
      syncResetState(); // 앱 열림: 폰의 이전 앱 표시를 현재 상태로 강제 초기화
    }).catch(() => {});
  }

  // ---- 로비 렌더/설정 ----
  function connectedSlots() { return slots.filter((s) => s.connected).map((s) => s.slot); }
  function renderSlots() {
    const list = $("slotList");
    list.innerHTML = "";
    slots.forEach((s) => {
      const item = document.createElement("div");
      item.className = "slot-item" + (s.connected ? " connected" : "");
      const teamNote = settings.mode === "team" ? (s.slot % 2 === 1 ? " 청" : " 홍") : "";
      item.innerHTML = "<span>" + (s.connected ? "🟢" : "⚪") + " " + s.slot + "번" + teamNote + "</span>";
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
    const n = connectedSlots().length;
    $("connectedNote").textContent = n ? n + "대 연결됨" : "아직 없음 (연결 없이 수동으로도 가능)";
  }
  function renderSettings() {
    document.querySelectorAll("#modeRow [data-mode]").forEach((b) =>
      b.classList.toggle("selected", b.dataset.mode === settings.mode));
    document.querySelectorAll("#speedRow [data-speed]").forEach((b) =>
      b.classList.toggle("selected", b.dataset.speed === settings.speed));
    $("goalValue").textContent = settings.goal;
    $("goalRange").value = settings.goal;
    $("sensValue").textContent = settings.sensitivity;
    $("sensRange").value = settings.sensitivity;
    renderSlots();
  }
  document.querySelectorAll("#modeRow [data-mode]").forEach((b) => b.addEventListener("click", () => {
    settings.mode = b.dataset.mode; saveSettings(); renderSettings(); broadcastState(true);
  }));
  document.querySelectorAll("#speedRow [data-speed]").forEach((b) => b.addEventListener("click", () => {
    settings.speed = b.dataset.speed; saveSettings(); renderSettings();
  }));
  document.querySelectorAll("[data-goal-step]").forEach((b) => b.addEventListener("click", () => {
    settings.goal = Math.min(50, Math.max(10, settings.goal + Number(b.dataset.goalStep)));
    saveSettings(); renderSettings(); broadcastState(true);
  }));
  $("goalRange").addEventListener("input", () => {
    settings.goal = Number($("goalRange").value); saveSettings(); renderSettings(); broadcastState();
  });
  document.querySelectorAll("[data-sens-step]").forEach((b) => b.addEventListener("click", () => {
    settings.sensitivity = Math.min(24, Math.max(4, settings.sensitivity + Number(b.dataset.sensStep)));
    saveSettings(); renderSettings(); broadcastState(true);
  }));
  $("sensRange").addEventListener("input", () => {
    settings.sensitivity = Number($("sensRange").value); saveSettings(); renderSettings(); broadcastState();
  });
  $("resetAllBtn").addEventListener("click", () => {
    if (!confirm("모든 기기 연결을 초기화할까요?")) return;
    if (host) host.reset();
    syncResetState(); // 재입장 폰이 옛 상태를 받지 않게 현재 상태로 덮는다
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
      drawQr();
      syncResetState();
      showToast("새 QR을 만들었어요. 폰으로 다시 스캔해 주세요");
    }, () => {
      restore();
      showToast("새 QR 만들기에 실패했어요. 인터넷을 확인해 주세요");
    });
  });
  $("exitBtn").addEventListener("click", () => { stopGame(); location.href = "../../index.html"; });
  $("playExitBtn").addEventListener("click", () => { stopGame(); location.href = "../../index.html"; });

  // ---- 레인 구성/렌더 ----
  function buildLanes() {
    lanes = [];
    if (settings.mode === "team") {
      lanes.push({ key: "blue", name: "🔵 청팀", sub: "홀수 1·3·5·7·9번", color: "#4ea8de", slots: [1, 3, 5, 7, 9], progress: 0, resets: 0, hits: 0 });
      lanes.push({ key: "red", name: "🔴 홍팀", sub: "짝수 2·4·6·8·10번", color: "#ef476f", slots: [2, 4, 6, 8, 10], progress: 0, resets: 0, hits: 0 });
    } else {
      const joined = connectedSlots();
      const nums = joined.length ? joined : [1, 2, 3, 4];
      nums.forEach((n) => lanes.push({
        key: String(n), name: n + "번", sub: joined.length ? "" : "수동", color: LANE_COLORS[n - 1],
        slots: [n], progress: 0, resets: 0, hits: 0
      }));
    }
  }
  function laneOfSlot(slot) { return lanes.find((l) => l.slots.includes(slot)) || null; }
  function renderLanes() {
    const list = $("trackList");
    list.className = "track-list" + (lanes.length > 5 ? " compact" : lanes.length <= 2 ? " big" : "");
    list.innerHTML = "";
    lanes.forEach((lane) => {
      const el = document.createElement("div");
      el.className = "lane";
      el.id = "lane-" + lane.key;
      el.style.setProperty("--lane-color", lane.color);
      el.innerHTML =
        '<div class="lane-name"><span class="lane-dot"></span>' + lane.name +
          (lane.sub ? "<small>" + lane.sub + "</small>" : "") + "</div>" +
        '<div class="lane-track"><div class="lane-fill"></div><div class="lane-finish">🏁</div><div class="lane-runner">🥋</div></div>' +
        '<div class="lane-count"><span class="lane-num">0</span><small> / ' + settings.goal + "</small></div>" +
        '<button type="button" class="lane-manual" title="수동 발차기">👟</button>';
      el.querySelector(".lane-manual").addEventListener("click", () => applyHit(lane.slots[0], true));
      list.appendChild(el);
      updateLane(lane);
    });
    renderLaneDots();
  }
  function updateLane(lane) {
    const el = $("lane-" + lane.key);
    if (!el) return;
    const pct = Math.min(100, lane.progress / settings.goal * 100);
    el.querySelector(".lane-fill").style.width = pct + "%";
    el.querySelector(".lane-runner").style.left = "calc(" + pct + "% )";
    el.querySelector(".lane-num").textContent = lane.progress;
  }
  function renderLaneDots() {
    lanes.forEach((lane) => {
      const el = $("lane-" + lane.key);
      if (!el) return;
      const any = lane.slots.some((n) => slots.some((s) => s.slot === n && s.connected));
      const dot = el.querySelector(".lane-dot");
      if (dot) dot.textContent = any ? "🟢 " : "⚪ ";
    });
  }
  function lanePopup(lane, text, kind) {
    const el = $("lane-" + lane.key);
    if (!el) return;
    el.classList.remove("hit-plus", "hit-reset");
    void el.offsetWidth;
    el.classList.add(kind === "plus" ? "hit-plus" : "hit-reset");
    const pop = document.createElement("div");
    pop.className = "lane-popup " + kind;
    pop.textContent = text;
    el.appendChild(pop);
    setTimeout(() => pop.remove(), 900);
  }

  // ---- 진행 헤더 ----
  const phraseEl = $("phrase");
  SYLLABLES.forEach((syl, i) => {
    const span = document.createElement("span");
    span.className = "syl";
    span.textContent = syl;
    phraseEl.appendChild(span);
    if (i === 2 || i === 4) phraseEl.appendChild(document.createTextNode(" "));
  });
  function setSyllables(onCount) {
    phraseEl.querySelectorAll(".syl").forEach((el, i) => el.classList.toggle("on", i < onCount));
  }
  function fmtElapsed(ms) {
    const sec = Math.floor(ms / 1000);
    return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
  }
  function renderHead() {
    const badge = $("statusBadge"), sub = $("phraseSub"), tagger = $("tagger");
    stage.classList.toggle("light-green", phase === "running" && light === "green");
    stage.classList.toggle("light-red", phase === "running" && light === "red");
    phraseEl.classList.toggle("red", phase === "running" && light === "red");
    tagger.classList.toggle("front", phase === "running" && light === "red");
    badge.className = "status-badge" +
      (phase === "running" && light === "green" ? " green" : phase === "running" && light === "red" ? " red" : "");
    if (phase === "preparing") { badge.textContent = "준비 중"; sub.textContent = "술래가 등을 돌리면 차세요!"; sub.className = "phrase-sub"; $("taggerLabel").textContent = "술래"; }
    else if (phase === "running" && light === "green") { badge.textContent = "🟢 차세요!"; sub.textContent = "지금 차면 +1 전진!"; sub.className = "phrase-sub green"; $("taggerLabel").textContent = "술래 등 돌림"; }
    else if (phase === "running" && light === "red") { badge.textContent = "🔴 멈춰!"; sub.textContent = "차면 처음으로 돌아가요!"; sub.className = "phrase-sub red"; $("taggerLabel").textContent = "술래가 봤다!"; }
    else if (phase === "paused") { badge.textContent = "⏸ 일시정지"; sub.textContent = "계속을 누르면 다시 시작해요"; sub.className = "phrase-sub"; }
    else if (phase === "finished") { badge.textContent = "🏁 종료"; sub.textContent = "수고했어요!"; sub.className = "phrase-sub"; }
    else { badge.textContent = "대기 중"; sub.textContent = "준비하세요"; sub.className = "phrase-sub"; }
    $("elapsedValue").textContent = fmtElapsed(elapsedMs);
    $("goalNote").textContent = "목표 " + settings.goal + "회 · 술래 " + SPEEDS[settings.speed].label +
      " · " + (settings.mode === "team" ? "팀전" : "개인전");
    $("pauseBtn").textContent = phase === "paused" ? "▶ 계속" : "⏸ 일시정지";
    $("pauseBtn").disabled = phase === "preparing" || phase === "finished" || phase === "idle";
  }

  // ---- 술래 사이클 ----
  function clearCycleTimers() {
    turnId++;
    clearTimeout(lightTimer); lightTimer = null;
    clearInterval(sylTimer); sylTimer = null;
  }
  function startGreen() {
    if (phase !== "running") return;
    light = "green";
    const sp = SPEEDS[settings.speed];
    const id = ++turnId;
    setSyllables(0);
    renderHead();
    broadcastState(true);
    cancelSpeak();
    const toRed = () => {
      if (id !== turnId || phase !== "running" || light !== "green") return;
      clearTimeout(lightTimer); lightTimer = null;
      startRed();
    };
    if (soundOn && "speechSynthesis" in window) {
      const rate = sp.rateMin + Math.random() * (sp.rateMax - sp.rateMin);
      const expectedMs = 1800 / rate;
      let shown = 0;
      sylTimer = setInterval(() => {
        if (id !== turnId) return;
        shown = Math.min(SYLLABLES.length, shown + 1);
        setSyllables(shown);
        if (shown >= SYLLABLES.length) { clearInterval(sylTimer); sylTimer = null; }
      }, expectedMs / SYLLABLES.length);
      lightTimer = setTimeout(toRed, expectedMs + 600);
      try {
        const u = new SpeechSynthesisUtterance("무궁화 꽃이 피었습니다");
        u.lang = "ko-KR"; u.rate = rate; u.volume = 1;
        const pos = [0, 1, 2, 4, 5, 7, 8, 9, 10, 11];
        u.onboundary = (e) => {
          if (id !== turnId || !Number.isFinite(e.charIndex)) return;
          const n = pos.filter((x) => x <= e.charIndex).length;
          if (n > shown) { shown = n; setSyllables(shown); }
        };
        u.onend = toRed;
        u.onerror = toRed;
        window.speechSynthesis.speak(u);
      } catch (e) { /* 폴백 타이머가 전환 */ }
    } else {
      const chantMs = Math.round(sp.chantMin + Math.random() * (sp.chantMax - sp.chantMin));
      let shown = 0;
      sylTimer = setInterval(() => {
        if (id !== turnId) return;
        shown++;
        setSyllables(shown);
        if (shown >= SYLLABLES.length) { clearInterval(sylTimer); sylTimer = null; }
      }, chantMs / SYLLABLES.length);
      lightTimer = setTimeout(toRed, chantMs);
    }
  }
  function startRed() {
    if (phase !== "running") return;
    light = "red";
    redStartedAt = Date.now();
    clearInterval(sylTimer); sylTimer = null;
    setSyllables(SYLLABLES.length);
    renderHead();
    broadcastState(true);
    tone(1568, 260, 0, 0.2, "square");
    tone(1568, 260, 300, 0.14, "square");
    const sp = SPEEDS[settings.speed];
    const holdMs = Math.round(sp.redMin + Math.random() * (sp.redMax - sp.redMin));
    lightTimer = setTimeout(startGreen, holdMs);
  }

  // ---- 타격 판정 ----
  function applyHit(slot, manual, hasSeq) {
    if (phase !== "running") return;
    const now = Date.now();
    // seq 있으면 중복 패킷만 버린다. 시간 쿨다운은 seq 없는 구형 폰에만 적용해 legit 타격 유실 방지.
    if (!manual && !hasSeq && lastHitAt[slot] && now - lastHitAt[slot] < 250) return;
    lastHitAt[slot] = now;
    const lane = laneOfSlot(slot);
    if (!lane) return;
    lane.hits++;
    const isGreen = light === "green" || (light === "red" && now - redStartedAt < RED_GRACE_MS);
    if (isGreen) {
      lane.progress = Math.min(settings.goal, lane.progress + 1);
      updateLane(lane);
      lanePopup(lane, "+1", "plus");
      tone(660 + lane.progress * 12, 110, 0, 0.12, "triangle");
      broadcastState(false);
      if (lane.progress >= settings.goal) finishGame(lane);
    } else if (light === "red") {
      if (lane.progress > 0) {
        lane.progress = 0;
        lane.resets++;
        updateLane(lane);
        lanePopup(lane, "처음으로!", "reset");
        tone(520, 220, 0, 0.16, "sawtooth");
        tone(330, 320, 170, 0.16, "sawtooth");
        showToast("🔴 " + lane.name + " 빨강에 차서 처음으로!");
        broadcastState(false);
      }
    }
  }

  // ---- 게임 흐름 ----
  function startElapsed() {
    stopElapsed();
    lastElapsedTick = Date.now();
    elapsedTimer = setInterval(() => {
      const now = Date.now();
      elapsedMs += now - lastElapsedTick;
      lastElapsedTick = now;
      $("elapsedValue").textContent = fmtElapsed(elapsedMs);
    }, 200);
  }
  function stopElapsed() { clearInterval(elapsedTimer); elapsedTimer = null; }

  function startGame() {
    buildLanes();
    elapsedMs = 0;
    light = "off";
    phase = "preparing";
    $("lobbyView").style.display = "none";
    $("playView").style.display = "flex";
    $("resultModal").classList.remove("open");
    Object.keys(lastSeq).forEach((k) => delete lastSeq[k]);
    Object.keys(lastHitAt).forEach((k) => delete lastHitAt[k]);
    renderLanes();
    setSyllables(0);
    renderHead();
    syncResetState(); // 시작/다시하기/처음부터
    if (!connectedSlots().length) showToast("연결된 폰이 없어 수동 👟 버튼으로 진행해요");
    const started = seq.run({
      appId: SOUND_APP_ID, soundDefaults: SOUND_DEFAULTS,
      delay: 1.0,
      onStart: function () {
        if (phase !== "preparing") return;
        playStartWhistle(); // 기본 꺼짐
        phase = "running";
        startElapsed();
        startGreen();
      }
    });
    if (!started) { phase = "running"; startElapsed(); startGreen(); }
  }
  function pauseGame() {
    if (phase !== "running") return;
    phase = "paused";
    clearCycleTimers();
    cancelSpeak();
    stopElapsed();
    renderHead();
    broadcastState(true);
  }
  function resumeGame() {
    if (phase !== "paused") return;
    phase = "running";
    startElapsed();
    startGreen(); // 재개 시 술래 구호부터 다시 (공정·단순)
  }
  function stopGame() {
    seq.cancel();
    clearCycleTimers();
    cancelSpeak();
    stopElapsed();
    phase = "idle";
    light = "off";
    Object.keys(lastSeq).forEach((k) => delete lastSeq[k]);
    Object.keys(lastHitAt).forEach((k) => delete lastHitAt[k]);
    renderHead();
    syncResetState(); // 로비로/나가기: 폰 숫자·배지 초기화
  }
  function finishGame(winner) {
    phase = "finished";
    light = "off";
    clearCycleTimers();
    cancelSpeak();
    stopElapsed();
    setSyllables(SYLLABLES.length);
    renderHead();
    broadcastState(true);
    [523, 659, 784, 1046].forEach((f, i) => tone(f, 340, i * 170, 0.14));
    playEndWhistle(); // 기본 꺼짐: 우승 멜로디·음성은 그대로
    speak(winner.name.replace(/[🔵🔴]\s*/, "") + " 우승!", 1.05);
    setTimeout(() => showResult(true), 700);
  }

  $("startBtn").addEventListener("click", startGame);
  $("restartBtn").addEventListener("click", () => { seq.cancel(); clearCycleTimers(); cancelSpeak(); stopElapsed(); startGame(); });
  $("pauseBtn").addEventListener("click", () => { phase === "paused" ? resumeGame() : pauseGame(); });
  $("lobbyBtn").addEventListener("click", goLobby);
  $("rankBtn").addEventListener("click", () => {
    resumeAfterResult = phase === "running";
    if (phase === "running") pauseGame();
    showResult(phase === "finished");
  });
  function goLobby() {
    stopGame();
    $("resultModal").classList.remove("open");
    $("playView").style.display = "none";
    $("lobbyView").style.display = "flex";
    renderSettings();
  }

  // ---- 결과 순위 ----
  function rankedLanes() {
    const rows = lanes.slice().sort((a, b) =>
      b.progress - a.progress || a.resets - b.resets || b.hits - a.hits);
    let rank = 0, prev = null;
    rows.forEach((r, i) => {
      const key = r.progress + "/" + r.resets;
      if (key !== prev) { rank = i + 1; prev = key; }
      r.rank = rank;
    });
    return rows;
  }
  function showResult(final) {
    resultFinal = Boolean(final);
    const rows = rankedLanes();
    const medals = { 1: "🥇", 2: "🥈", 3: "🥉" };
    $("resultTitle").textContent = resultFinal && rows.length
      ? "🏆 " + rows[0].name + " 우승!"
      : "🏆 현재 순위";
    $("resultSub").textContent = "목표 " + settings.goal + "회 · 경과시간 " + fmtElapsed(elapsedMs) +
      " · 술래 " + SPEEDS[settings.speed].label + " · " + (settings.mode === "team" ? "팀전" : "개인전");
    const list = $("rankList");
    list.innerHTML = "";
    if (!rows.length) {
      list.innerHTML = '<div class="rank-row"><span class="rank-name">아직 참가자가 없어요</span></div>';
    }
    rows.forEach((r) => {
      const row = document.createElement("div");
      row.className = "rank-row" + (r.rank === 1 ? " first" : "");
      row.innerHTML =
        '<span class="rank-badge">' + (medals[r.rank] || "") + " " + r.rank + "위</span>" +
        '<span class="rank-name">' + r.name + "</span>" +
        '<span class="rank-score">' + r.progress + " / " + settings.goal + "회</span>" +
        '<span class="rank-reset">처음으로 ' + r.resets + "번</span>";
      list.appendChild(row);
    });
    $("resultAgainBtn").textContent = resultFinal ? "▶ 다시 하기" : "▶ 계속하기";
    $("resultModal").classList.add("open");
  }
  $("resultCloseBtn").addEventListener("click", () => {
    $("resultModal").classList.remove("open");
    if (resumeAfterResult && phase === "paused") resumeGame();
    resumeAfterResult = false;
  });
  $("resultLobbyBtn").addEventListener("click", () => { resumeAfterResult = false; goLobby(); });
  $("resultAgainBtn").addEventListener("click", () => {
    resumeAfterResult = false;
    $("resultModal").classList.remove("open");
    if (resultFinal) { seq.cancel(); clearCycleTimers(); cancelSpeak(); stopElapsed(); startGame(); }
    else if (phase === "paused") resumeGame();
  });

  renderSettings();
  renderServerStatus();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(() => {});
})();
