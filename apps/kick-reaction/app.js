(function () {
  "use strict";
  var HOME_KEY = "ifirst_playroom_home_v1";
  var KEY = "ifirst_kick_reaction_v1";
  var TEAM_COLORS = ["#4ea8de", "#ef476f", "#52b788", "#ffd166", "#f77f00",
    "#a78bfa", "#22d3ee", "#f472b6", "#a3e635", "#facc15"];
  var PENALTY = 1.0;          // 부정출발·놓침 기록 (초)
  var SIGNAL_WINDOW_MS = 1000; // 신호 후 이 안에 도착해야 유효
  var FALSE_FLOOR_SEC = 0.1;   // 신호 직후 이보다 빠르면 신호 전 킥으로 판정
  var DEFAULT_CAL = { sensitivity: 12, multiplier: 1.0, cooldownMs: 300 };

  var params = new URLSearchParams(location.search);
  var isDevice = params.get("join") === "1";

  var soundOn = true, tvPad = false;
  try {
    var home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  /* 소리 토글: 기본값=기존 동작 (공용 assets/sound-toggles.js) */
  var SOUND_APP_ID = "kick-reaction";
  var SOUND_DEFAULTS = { readyVoice: true, startVoice: false, startWhistle: true, endWhistle: true };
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
  function $(id) { return document.getElementById(id); }
  var viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");

  function tone(freq, dur, vol, delay) {
    if (soundOn && window.FxSound) FxSound.tone(freq, dur, delay || 0, vol || 0.12);
  }
  function speak(text) {
    if (!soundOn || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = "ko-KR"; u.rate = 1.1; u.volume = 1.0;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }
  function fmtSec(sec) { return sec.toFixed(3); }
  function recordText(rec) {
    if (!rec) return "—";
    if (rec.kind === "false") return "부정출발";
    if (rec.kind === "miss") return "놓침";
    return fmtSec(rec.score) + "초";
  }

  // ================= 모바일 센서 뷰 =================
  // 폰은 순수 센서다. phase/종료 여부로 전송을 막지 않고(판정은 태블릿),
  // 화면 문구·숫자는 태블릿 패킷(phoneStatus)만 표시한다.
  // 현재 앱이 반응 대결일 때만 피크 대기 없이 임계값에서 즉시 전송한다.
  if (isDevice) {
    viewportWrap.style.display = "none";
    document.documentElement.classList.add("join-mode");
    $("mobileView").style.display = "block";
    var room = params.get("room") || "";
    var mySlot = null;
    var currentApp = null;
    var lastHostState = null;
    var lastResetSeq = null, lastSyncReset = false;
    var calib = { sensitivity: DEFAULT_CAL.sensitivity, multiplier: 1.0, cooldownMs: DEFAULT_CAL.cooldownMs };
    var peak = 0, peakAt = 0, lastSentAt = 0;
    var titleEl = document.querySelector(".mobile-title");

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

    function resetCalib() {
      calib = { sensitivity: DEFAULT_CAL.sensitivity, multiplier: 1.0, cooldownMs: DEFAULT_CAL.cooldownMs };
    }
    function clearMobileDisplay() {
      if (titleEl) titleEl.textContent = "미트 센서";
      $("mobileRound").textContent = "";
      var el = $("mobilePhase");
      el.className = "mobile-phase";
      el.textContent = "대기 중";
      $("myLast").textContent = "—";
      $("myAvg").textContent = "—";
    }
    function phoneStatusOf(state) {
      if (window.SharedSensor && SharedSensor.phoneStatus) {
        try { return SharedSensor.phoneStatus(state, mySlot) || {}; } catch (e) {}
      }
      var team = (state && mySlot && state.teams && state.teams[mySlot]) || {};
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
      if (titleEl) titleEl.textContent = status.appLabel || "미트 센서";
      $("mobileRound").textContent = status.appLabel
        ? status.appLabel + (status.phase === "running" ? " 진행 중"
          : (status.finished || status.phase === "finished") ? " 종료" : "")
        : "";
      var el = $("mobilePhase");
      var cls = "mobile-phase";
      if (status.finished || status.phase === "finished") cls += " finished";
      else if (status.phase === "running") {
        cls += (status.app === "kick-reaction" && status.statusText &&
          status.statusText.indexOf("준비") === 0) ? " ready" : " signal";
      }
      el.className = cls;
      el.textContent = status.statusText ||
        (status.phase === "running" ? "측정 중"
          : status.phase === "paused" ? "일시정지"
          : status.phase === "finished" ? "종료" : "대기 중");
      $("myLast").textContent = (!mySlot || status.count == null) ? "—" : String(status.count);
      var remain = status.remaining != null ? status.remaining : status.target;
      $("myAvg").textContent = (!mySlot || remain == null) ? "—" : String(remain);
    }
    function applyHostState(state) {
      if (!state) return;
      lastHostState = state;
      var status = phoneStatusOf(state);
      if (!status.app && state.sensorApp) status.app = state.sensorApp;
      var isReset = Boolean(status.syncReset) &&
        (status.resetSeq != null ? status.resetSeq !== lastResetSeq : !lastSyncReset);
      if (status.resetSeq != null) lastResetSeq = status.resetSeq;
      lastSyncReset = Boolean(status.syncReset);
      if (isReset || (status.app && currentApp && status.app !== currentApp)) {
        peak = 0; peakAt = 0; lastSentAt = 0;
        resetCalib();
        clearMobileDisplay();
      }
      if (status.app) currentApp = status.app;
      if (mySlot && state.calibrations && state.calibrations[mySlot]) {
        var c = state.calibrations[mySlot];
        calib = {
          sensitivity: Number(c.sensitivity) > 0 ? Number(c.sensitivity) : DEFAULT_CAL.sensitivity,
          multiplier: Number(c.multiplier) > 0 ? Number(c.multiplier) : 1.0,
          cooldownMs: Number.isFinite(Number(c.cooldownMs)) ? Number(c.cooldownMs) : DEFAULT_CAL.cooldownMs
        };
      } else if (Number(state.sensitivity) > 0) {
        calib.sensitivity = Number(state.sensitivity);
      }
      renderMobile(status);
    }

    var dev = (window.SharedSensor && room) ? SharedSensor.createDevice("kick-reaction", room, {
      onHostState: applyHostState,
      onKicked: function (reason) {
        if (reason === "kicked" || reason === "reset") clearResumeSafe();
        mySlot = null;
        peak = 0; peakAt = 0;
        clearMobileDisplay();
        $("sensorScreen").style.display = "none";
        hideTouchLock();
        releaseWakeLock();
        var reconnect = function () {
          $("teamSelectScreen").style.display = "flex";
          $("mobileMsg").textContent = "연결이 해제됐어요. 팀을 다시 선택하세요.";
          if (reason !== "kicked" && reason !== "reset") refreshResume();
        };
        if (window.showDisconnect) window.showDisconnect(reason, reconnect);
        else reconnect();
      }
    }) : null;
    if (!dev) $("mobileMsg").textContent = "방 정보가 없어요. TV 화면의 QR을 다시 스캔해 주세요.";

    var grid = $("mobileTeamGrid");
    for (var i = 1; i <= 10; i++) {
      (function (slot) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mobile-team-btn";
        btn.textContent = slot + "팀";
        btn.addEventListener("click", function () { joinFlow(slot, false); });
        grid.appendChild(btn);
      })(i);
    }

    // 센서 권한·터치 잠금 핸들러는 위 공통 패턴(joinFlow/showTouchLock)이 담당한다.

    addEventListener("devicemotion", function (e) {
      if (!mySlot || !dev) return;
      var a = e.accelerationIncludingGravity;
      if (!a || a.x == null) return;
      var mag = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
      var impact = Math.abs(mag - 9.8);
      var now = Date.now();

      if (currentApp === "kick-reaction") {
        // 반응 대결: 임계값을 넘는 순간 즉시 전송 (피크 대기는 반응속도를 늦춘다).
        // 판당 1회 판정은 태블릿이 하며, 폰은 짧은 하드웨어 쿨다운만 둔다.
        if (impact >= calib.sensitivity && now - lastSentAt >= 150) {
          lastSentAt = now;
          if (navigator.vibrate) navigator.vibrate(40);
          dev.send({
            type: "hit",
            power: Math.min(300, Math.round(impact * 10 * calib.multiplier))
          }).catch(function () {});
        }
        return;
      }

      // 다른 앱 호스트 호환: 피크 수집 전송 (phase와 무관하게 항상 전송)
      if (impact > peak) { peak = impact; peakAt = now; }
      var settled = now - peakAt > 120 || impact < calib.sensitivity * 0.4;
      if (peak >= calib.sensitivity && settled &&
          now - lastSentAt >= Math.max(150, calib.cooldownMs)) {
        var power = Math.min(300, Math.round(peak * 10 * calib.multiplier));
        lastSentAt = now;
        peak = 0;
        if (navigator.vibrate) navigator.vibrate(40);
        dev.send({ type: "hit", power: power }).catch(function () {});
      } else if (peak > 0 && peak < calib.sensitivity && now - peakAt > 400) {
        peak = 0; // 임계값 이상 피크는 쿨다운(보스 최대 3000ms) 종료까지 보존해 유실 방지
      }
    });

    if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(function () {});
    return;
  }

  // ================= TV 호스트 =================
  mountSoundToggles(); // 호스트 전용 (?join=1은 위에서 반환)
  function fitStage() {
    var s = Math.min((viewportWrap.clientWidth || innerWidth) / 1280,
      (viewportWrap.clientHeight || innerHeight) / 800);
    stage.style.transform = "scale(" + (s > 0 ? s : 1) + ")";
  }
  new ResizeObserver(fitStage).observe(viewportWrap);
  addEventListener("resize", fitStage);
  fitStage();

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(function () { toastEl.classList.remove("show"); }, 2000);
  }

  var cfg = { sensitivity: 12, rounds: 5 };
  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (Number(saved.sensitivity) >= 4 && Number(saved.sensitivity) <= 30) {
      cfg.sensitivity = Math.round(Number(saved.sensitivity));
    }
    if ([3, 5, 10].indexOf(Number(saved.rounds)) >= 0) cfg.rounds = Number(saved.rounds);
  } catch (e) {}
  function save() { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} }

  // phase: lobby | ready | signal | roundEnd | finished
  var phase = "lobby";
  var participants = [];        // 경기 시작 시점의 연결팀 슬롯
  var records = {};             // slot -> [{score, kind}] 완료된 판
  var current = {};             // slot -> {score, kind} | null (진행 중인 판)
  var round = 0;                // 0-based
  var signalAt = 0;
  var signalTimer = null, deadlineTimer = null, nextTimer = null;
  var slots = [];
  for (var s = 1; s <= 10; s++) slots.push({ slot: s, connected: false });
  var serverOnline = null;

  function connectedSlots() {
    return slots.filter(function (x) { return x.connected; })
      .map(function (x) { return x.slot; }).sort(function (a, b) { return a - b; });
  }
  function isConnected(slot) {
    return slots.some(function (x) { return x.slot === slot && x.connected; });
  }
  function avgOf(slot) {
    var list = records[slot] || [];
    if (!list.length) return null;
    var sum = list.reduce(function (acc, r) { return acc + r.score; }, 0);
    return sum / list.length;
  }

  var host = window.SharedSensor ? SharedSensor.createHost("kick-reaction", {
    onEvent: function (slot, event) {
      if (!event || event.type !== "hit") return;
      var hasSeq = Number.isFinite(event.seq);
      if (hasSeq) {
        if (lastSeq[slot] === event.seq) return; // 중복 패킷만 버림
        lastSeq[slot] = event.seq;
      }
      onHit(slot, hasSeq);
    },
    onSlots: function (next) {
      if (Array.isArray(next) && next.length) slots = next;
      renderSlots();
      if (phase === "ready" || phase === "signal" || phase === "roundEnd") renderTeams();
    },
    onStatus: function (online) {
      serverOnline = Boolean(online);
      renderServerStatus();
    },
    onRoomChange: function (room, joinUrl) {
      $("roomCode").textContent = room || "----";
      try { if (window.drawQrToCanvas) drawQrToCanvas($("qrCanvas"), joinUrl); } catch (e) {}
    }
  }) : null;

  // 태블릿이 유일한 정답: 팀별 현황(teams)을 매 판정·종료마다 방송한다.
  // phase는 공용 규약(idle/running/paused/finished)으로 맞춘다.
  var lastHitAt = {}; // seq 없는 구형 폰 전용 중복 방지
  var lastSeq = {}; // slot -> 마지막 seq (중복 패킷만 버림, 시간 쿨다운으로 legit 타격을 버리지 않음)
  function buildState() {
    var calibrations = {};
    var teams = {};
    var results = {};
    for (var i = 1; i <= 10; i++) {
      calibrations[i] = { sensitivity: cfg.sensitivity, multiplier: 1.0, cooldownMs: 300 };
      var inGame = participants.indexOf(i) >= 0;
      var list = records[i] || [];
      var completed = (inGame && phase !== "lobby") ? list.length : 0;
      var last = inGame ? (current[i] || list[list.length - 1] || null) : null;
      var avg = inGame ? avgOf(i) : null;
      var detail = last
        ? "직전 " + recordText(last) + (avg == null ? "" : " · 평균 " + fmtSec(avg) + "초")
        : "";
      var statusText;
      if (phase === "lobby") statusText = "대기 중 · TV에서 시작하면 측정해요";
      else if (!inGame) statusText = "대기 중 · 다음 경기부터 참가해요";
      else if (phase === "ready") {
        statusText = current[i]
          ? "판정 완료 · " + recordText(current[i])
          : "준비… 차지 마세요! (" + (round + 1) + "/" + cfg.rounds + "판)";
      } else if (phase === "signal") {
        statusText = current[i]
          ? "판정 완료 · " + recordText(current[i])
          : "차! 지금! (" + (round + 1) + "/" + cfg.rounds + "판)";
      } else if (phase === "roundEnd") {
        statusText = (round + 1) + "판 종료" + (detail ? " · " + detail : "");
      } else {
        statusText = "경기 종료" + (avg == null ? "" : " · 평균 " + fmtSec(avg) + "초");
      }
      teams[i] = {
        count: completed,
        target: cfg.rounds,
        remaining: Math.max(0, cfg.rounds - completed),
        finished: phase === "finished",
        statusText: statusText
      };
      if (inGame) {
        results[i] = {
          last: recordText(last),
          avg: avg == null ? "—" : fmtSec(avg) + "초"
        };
      }
    }
    return {
      phase: phase === "lobby" ? "idle"
        : (phase === "ready" || phase === "signal") ? "running"
        : phase === "roundEnd" ? "paused" : "finished",
      kickPhase: phase === "ready" ? "ready"
        : phase === "signal" ? "signal"
        : phase === "roundEnd" ? "roundEnd" : null,
      round: round + 1,
      totalRounds: cfg.rounds,
      sensitivity: cfg.sensitivity,
      calibrations: calibrations,
      teams: teams,
      results: results
    };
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
    var el = $("serverStatus");
    el.className = "server-status" +
      (serverOnline === true ? " online" : serverOnline === false ? " offline" : "");
    el.textContent = serverOnline === true ? "● 서버 연결됨"
      : serverOnline === false ? "● 서버 끊김 (자동 재연결 중)" : "서버 연결 중…";
  }
  function drawQr() {
    if (host && host.room()) {
      $("roomCode").textContent = host.room();
      try {
        if (window.drawQrToCanvas) drawQrToCanvas($("qrCanvas"), host.joinUrl());
      } catch (e) {}
    }
  }
  if (host) {
    host.ready.then(function () { drawQr(); syncResetState(); }).catch(function () {});
  }

  // ---- 로비 ----
  function renderSlots() {
    var list = $("slotList");
    list.innerHTML = "";
    slots.forEach(function (item) {
      var div = document.createElement("div");
      div.className = "slot-item" + (item.connected ? " connected" : "");
      var label = document.createElement("span");
      label.textContent = (item.connected ? "🟢 " : "⚪ ") + item.slot + "팀" +
        (item.connected ? "" : " 대기");
      div.appendChild(label);
      if (item.connected) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ctrl-btn kick-btn danger";
        btn.textContent = "해제";
        btn.addEventListener("click", function () { if (host) host.kick(item.slot); });
        div.appendChild(btn);
      }
      list.appendChild(div);
    });
    var n = connectedSlots().length;
    $("startBtn").textContent = n
      ? "⚡ 대결 시작 (연결 " + n + "팀)"
      : "⚡ 대결 시작 (연결된 팀 없음)";
  }
  function renderCfg() {
    $("sensValue").textContent = cfg.sensitivity;
    document.querySelectorAll("#roundsRow [data-rounds]").forEach(function (btn) {
      btn.classList.toggle("selected", Number(btn.dataset.rounds) === cfg.rounds);
    });
  }
  $("sensMinusBtn").addEventListener("click", function () {
    cfg.sensitivity = Math.max(4, cfg.sensitivity - 1);
    save(); renderCfg(); broadcastState();
  });
  $("sensPlusBtn").addEventListener("click", function () {
    cfg.sensitivity = Math.min(30, cfg.sensitivity + 1);
    save(); renderCfg(); broadcastState();
  });
  document.querySelectorAll("#roundsRow [data-rounds]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      cfg.rounds = Number(btn.dataset.rounds);
      save(); renderCfg(); broadcastState();
    });
  });
  $("resetAllBtn").addEventListener("click", function () {
    if (!confirm("모든 기기 연결을 초기화할까요?")) return;
    if (host) host.reset();
    syncResetState();
    showToast("전체 초기화했습니다");
  });
  $("newRoomBtn").addEventListener("click", function () {
    if (!host) return;
    if (!confirm("새 QR을 만들까요?\n지금 연결된 폰은 모두 해제되고, 새 QR을 다시 스캔해야 해요.")) return;
    var btn = $("newRoomBtn");
    btn.disabled = true;
    btn.textContent = "새 QR 만드는 중…";
    var restore = function () { btn.disabled = false; btn.textContent = "새 QR 만들기 (기존 연결 해제)"; };
    host.newRoom().then(function () {
      restore();
      drawQr();
      syncResetState();
      showToast("새 QR을 만들었어요. 폰으로 다시 스캔해 주세요");
    }, function () {
      restore();
      showToast("새 QR 만들기에 실패했어요. 인터넷을 확인해 주세요");
    });
  });

  // ---- 화면 전환 ----
  function showView(name) {
    $("lobbyView").style.display = name === "lobby" ? "flex" : "none";
    $("playView").style.display = name === "play" ? "flex" : "none";
    $("resultView").style.display = name === "result" ? "flex" : "none";
    $("lobbyBtn").style.display = name === "lobby" ? "none" : "";
    if (name === "lobby") { drawQr(); renderSlots(); renderCfg(); }
  }
  function setStatus(text) { $("statusPill").textContent = text; }
  function clearTimers() {
    [signalTimer, deadlineTimer, nextTimer].forEach(function (t) {
      if (t) clearTimeout(t);
    });
    signalTimer = deadlineTimer = nextTimer = null;
  }
  function goLobby() {
    clearTimers();
    lastHitAt = {}; lastSeq = {};
    phase = "lobby";
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setStatus("로비");
    showView("lobby");
    syncResetState();
  }
  $("lobbyBtn").addEventListener("click", goLobby);
  $("resultLobbyBtn").addEventListener("click", goLobby);
  $("exitBtn").addEventListener("click", function () {
    clearTimers();
    location.href = "../../index.html";
  });

  // ---- 경기 진행 ----
  function startGame() {
    var joined = connectedSlots();
    if (!joined.length) {
      showToast("연결된 팀이 없어요. 폰으로 QR을 찍어 먼저 연결해 주세요");
      showView("lobby");
      return;
    }
    clearTimers();
    participants = joined;
    records = {};
    participants.forEach(function (slot) { records[slot] = []; });
    round = 0;
    showView("play");
    beginRound();
  }
  $("startBtn").addEventListener("click", startGame);
  $("againBtn").addEventListener("click", startGame);

  function beginRound() {
    clearTimers();
    lastHitAt = {}; lastSeq = {}; // 새 판: 이전 판 중복 방지 기록이 첫 타격을 버리지 않게
    current = {};
    participants.forEach(function (slot) { current[slot] = null; });
    phase = "ready";
    setStatus((round + 1) + " / " + cfg.rounds + "판 · 준비");
    renderBanner();
    renderTeams();
    syncResetState(); // 새 판 시작마다 폰 표시·쿨다운 초기화
    if (soundToggleOn("readyVoice")) speak("준비");
    var delay = 1500 + Math.random() * 3000; // 1.5~4.5초 랜덤
    signalTimer = setTimeout(fireSignal, delay);
  }

  function fireSignal() {
    if (phase !== "ready") return;
    phase = "signal";
    signalAt = performance.now();
    setStatus((round + 1) + " / " + cfg.rounds + "판 · 차!");
    renderBanner();
    renderTeams();
    broadcastState();
    if (soundToggleOn("startWhistle")) {
      if (soundOn && window.FxSound && FxSound.whistle) FxSound.whistle();
      else tone(2200, 420, 0.3);
    }
    if (soundToggleOn("startVoice")) speak("시작"); // 기본 꺼짐
    deadlineTimer = setTimeout(endRound, SIGNAL_WINDOW_MS);
  }

  function onHit(slot, hasSeq) {
    if (phase !== "ready" && phase !== "signal") return;
    if (participants.indexOf(slot) < 0) return;
    if (current[slot]) return; // 판마다 첫 타격만 기록 (태블릿 판정)
    var nowMs = Date.now();
    if (!hasSeq && lastHitAt[slot] && nowMs - lastHitAt[slot] < 150) return; // 중복 방지
    lastHitAt[slot] = nowMs;
    if (phase === "ready") {
      current[slot] = { score: PENALTY, kind: "false" };
      tone(180, 320, 0.22, 0);
    } else {
      var dt = (performance.now() - signalAt) / 1000;
      if (dt < FALSE_FLOOR_SEC) {
        current[slot] = { score: PENALTY, kind: "false" };
        tone(180, 320, 0.22, 0);
      } else {
        current[slot] = { score: Math.min(PENALTY, Math.round(dt * 1000) / 1000), kind: "ok" };
        tone(1250, 90, 0.14, 0);
      }
    }
    renderTeams();
    broadcastState();
    if (participants.every(function (s) { return current[s]; })) endRound();
  }

  function endRound() {
    if (phase !== "ready" && phase !== "signal") return;
    clearTimers();
    participants.forEach(function (slot) {
      if (!current[slot]) current[slot] = { score: PENALTY, kind: "miss" };
      records[slot].push(current[slot]);
    });
    phase = "roundEnd";
    var lastRound = round + 1 >= cfg.rounds;
    setStatus((round + 1) + " / " + cfg.rounds + "판 종료");
    renderBanner();
    renderTeams();
    broadcastState();
    tone(784, 180, 0.14, 0);
    tone(988, 260, 0.14, 170);
    $("nextBtn").textContent = lastRound ? "결과 보기 ▶" : "다음 판 ▶";
    $("nextBtn").style.display = "";
    nextTimer = setTimeout(advance, 2800);
  }
  function advance() {
    if (phase !== "roundEnd") return;
    clearTimers();
    $("nextBtn").style.display = "none";
    if (round + 1 >= cfg.rounds) finish();
    else { round++; beginRound(); }
  }
  $("nextBtn").addEventListener("click", advance);

  function finish() {
    clearTimers();
    phase = "finished";
    setStatus("경기 종료");
    showView("result");
    renderResult();
    broadcastState();
    if (soundToggleOn("endWhistle")) {
      if (soundOn && window.FxSound && FxSound.longAlarm) FxSound.longAlarm();
      else { tone(784, 220, 0.14, 0); tone(988, 220, 0.14, 180); tone(1175, 380, 0.14, 360); }
    }
  }

  // ---- 진행 화면 ----
  function roundWinner() {
    var best = null;
    participants.forEach(function (slot) {
      var rec = current[slot];
      if (rec && rec.kind === "ok" && (!best || rec.score < best.score)) {
        best = { slot: slot, score: rec.score };
      }
    });
    return best;
  }
  function renderBanner() {
    var banner = $("signalBanner"), text = $("signalText"), sub = $("signalSub");
    $("nextBtn").style.display = phase === "roundEnd" ? "" : "none";
    if (phase === "ready") {
      banner.className = "signal-banner ready";
      text.textContent = "준비…";
      sub.textContent = (round + 1) + "판 · 신호 전에 차면 부정출발!";
    } else if (phase === "signal") {
      banner.className = "signal-banner signal";
      text.textContent = "차!";
      sub.textContent = (round + 1) + "판 · 지금 차세요!";
    } else if (phase === "roundEnd") {
      banner.className = "signal-banner end";
      text.textContent = (round + 1) + "판 종료";
      var winner = roundWinner();
      sub.textContent = winner
        ? "가장 빠름: " + winner.slot + "팀 " + fmtSec(winner.score) + "초"
        : "유효 기록 없음 (부정출발·놓침 1.000초)";
    }
  }
  function gridCols(n) {
    if (n <= 1) return 1;
    if (n <= 2) return 2;
    if (n <= 4) return 2;
    if (n <= 6) return 3;
    if (n <= 8) return 4;
    return 5;
  }
  function renderTeams() {
    var grid = $("teamGrid");
    var n = participants.length;
    grid.style.gridTemplateColumns = "repeat(" + gridCols(n) + ", 1fr)";
    grid.innerHTML = "";
    var mainSize = n <= 2 ? 120 : n <= 4 ? 96 : n <= 6 ? 76 : 60;
    var winner = phase === "roundEnd" ? roundWinner() : null;
    participants.forEach(function (slot) {
      var rec = current[slot];
      var card = document.createElement("div");
      card.className = "team-card" +
        (winner && winner.slot === slot ? " winner" : "") +
        (rec && rec.kind === "false" ? " false" : "");
      card.style.setProperty("--team-color", TEAM_COLORS[slot - 1]);

      var mainHtml, mainCls = "team-main";
      if (rec && rec.kind === "ok") mainHtml = fmtSec(rec.score) + "<small>초</small>";
      else if (rec && rec.kind === "false") { mainHtml = "부정출발"; mainCls += " bad"; }
      else if (rec && rec.kind === "miss") { mainHtml = "놓침"; mainCls += " bad"; }
      else if (phase === "signal") { mainHtml = "차!"; }
      else { mainHtml = "대기…"; mainCls += " waiting"; }

      var avg = avgOf(slot);
      var chips = "";
      for (var r = 0; r < cfg.rounds; r++) {
        var done = records[slot] && records[slot][r];
        // roundEnd에서는 방금 판 기록이 records에 이미 들어 있다
        var isCurrent = r === round && phase !== "roundEnd";
        if (done) {
          var label = done.kind === "ok" ? fmtSec(done.score)
            : done.kind === "false" ? "부정" : "놓침";
          chips += '<span class="chip ' + done.kind + '"><b>' + (r + 1) + "판</b>" + label + "</span>";
        } else if (isCurrent) {
          var cur = current[slot];
          var curLabel = !cur ? "…"
            : cur.kind === "ok" ? fmtSec(cur.score)
            : cur.kind === "false" ? "부정" : "놓침";
          chips += '<span class="chip current"><b>' + (r + 1) + "판</b>" + curLabel + "</span>";
        } else {
          chips += '<span class="chip future"><b>' + (r + 1) + "판</b>—</span>";
        }
      }

      card.innerHTML =
        '<div class="team-head"><span class="conn-dot">' +
          (isConnected(slot) ? "🟢" : "⚪") + "</span>" + slot + "팀</div>" +
        '<div class="' + mainCls + '" style="font-size:' + mainSize + 'px">' + mainHtml + "</div>" +
        '<div class="team-avg">평균 ' + (avg == null ? "—" : fmtSec(avg) + "초") + "</div>" +
        '<div class="chips">' + chips + "</div>";
      grid.appendChild(card);
    });
  }

  // ---- 결과 (평균 순위) ----
  function renderResult() {
    var rows = participants.map(function (slot) {
      var list = records[slot] || [];
      var okScores = list.filter(function (r) { return r.kind === "ok"; })
        .map(function (r) { return r.score; });
      return {
        slot: slot,
        avg: avgOf(slot) == null ? PENALTY : avgOf(slot),
        best: okScores.length ? Math.min.apply(null, okScores) : null,
        falseCount: list.filter(function (r) { return r.kind === "false"; }).length,
        missCount: list.filter(function (r) { return r.kind === "miss"; }).length
      };
    });
    rows.sort(function (a, b) {
      return a.avg - b.avg ||
        (a.best == null ? 9 : a.best) - (b.best == null ? 9 : b.best) ||
        a.slot - b.slot;
    });
    var rank = 0, prevAvg = null;
    rows.forEach(function (row, idx) {
      var key = Math.round(row.avg * 1000);
      if (key !== prevAvg) { rank = idx + 1; prevAvg = key; }
      row.rank = rank;
    });

    var medals = { 1: "🥇", 2: "🥈", 3: "🥉" };
    var podium = $("podium"), list = $("rankList");
    podium.innerHTML = "";
    list.innerHTML = "";
    var top = rows.filter(function (r) { return r.rank <= 3; });
    if (!top.length) {
      var empty = document.createElement("div");
      empty.className = "podium-empty";
      empty.textContent = "기록이 없어요";
      podium.appendChild(empty);
    }
    [2, 1, 3].forEach(function (rankNo) {
      var group = top.filter(function (r) { return r.rank === rankNo; });
      if (!group.length) return;
      var names = group.length >= 4
        ? group[0].slot + "팀 외 " + (group.length - 1) + "팀"
        : group.map(function (r) { return r.slot + "팀"; }).join(" · ");
      var sub = group.length === 1
        ? "최고 " + (group[0].best == null ? "—" : fmtSec(group[0].best) + "초")
        : group.length + "팀 공동 " + rankNo + "위";
      var card = document.createElement("div");
      card.className = "podium-card rank-" + rankNo;
      card.innerHTML = '<div class="medal">' + medals[rankNo] + "</div>" +
        '<div class="p-team">' + names + "</div>" +
        '<div class="p-score">평균 ' + fmtSec(group[0].avg) + "초</div>" +
        '<div class="p-sub">' + sub + "</div>";
      podium.appendChild(card);
    });
    rows.filter(function (r) { return r.rank > 3; }).forEach(function (r) {
      var detail = "최고 " + (r.best == null ? "—" : fmtSec(r.best) + "초") +
        (r.falseCount ? " · 부정 " + r.falseCount : "") +
        (r.missCount ? " · 놓침 " + r.missCount : "");
      var row = document.createElement("div");
      row.className = "rank-row";
      row.innerHTML = '<span class="rank-badge">' + r.rank + "위</span>" +
        "<span>" + r.slot + "팀</span>" +
        '<span class="rank-detail">' + detail + "</span>" +
        '<span class="rank-score">평균 ' + fmtSec(r.avg) + "초</span>";
      list.appendChild(row);
    });
  }

  renderCfg();
  renderSlots();
  renderServerStatus();
  showView("lobby");
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(function () {});
})();
