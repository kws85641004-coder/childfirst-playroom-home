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
    stepBlue: () => tone(784, 120, 0, 0.11, "triangle"),
    stepRed: () => tone(659, 120, 0, 0.11, "triangle"),
    weak: () => tone(220, 200, 0, 0.09, "square"),
    fanfare: () => [523, 659, 784, 1046, 784, 1046].forEach((f, i) => tone(f, 340, i * 170, 0.13)),
    whistleEnd: () => { tone(1318, 260, 0, 0.12, "square"); tone(1318, 420, 320, 0.12, "square"); }
  };
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(() => {});

  const DEFAULT_CAL = { sensitivity: 12, multiplier: 1.0, cooldownMs: 300 };
  const KEY = "ifirst_relay_battle_v1";
  const teamOf = (slot) => (slot % 2 === 1 ? "blue" : "red");
  const settings = {
    goal: 30, timeLimit: 0, minPower: 80, startDelay: 1.5,
    calibrations: { blue: { ...DEFAULT_CAL }, red: { ...DEFAULT_CAL } }
  };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (s.goal > 0) settings.goal = Math.round(s.goal);
    if (Number.isFinite(s.timeLimit) && s.timeLimit >= 0) settings.timeLimit = Math.round(s.timeLimit);
    if (Number.isFinite(s.minPower)) settings.minPower = Math.min(300, Math.max(0, Math.round(s.minPower)));
    if ([0.5, 1, 1.5, 2, 2.5].includes(Number(s.startDelay))) settings.startDelay = Number(s.startDelay);
    if (s.calibrations) ["blue", "red"].forEach((team) => {
      const c = s.calibrations[team];
      if (c) settings.calibrations[team] = {
        sensitivity: Number(c.sensitivity) > 0 ? Number(c.sensitivity) : DEFAULT_CAL.sensitivity,
        multiplier: Number(c.multiplier) > 0 ? Number(c.multiplier) : DEFAULT_CAL.multiplier,
        cooldownMs: Number.isFinite(Number(c.cooldownMs)) ? Number(c.cooldownMs) : DEFAULT_CAL.cooldownMs
      };
    });
  } catch (e) {}
  function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) {} }
  function slotCalibrations() {
    const out = {};
    for (let i = 1; i <= 10; i++) out[i] = { ...settings.calibrations[teamOf(i)] };
    return out;
  }

  const params = new URLSearchParams(location.search);
  const isDevice = params.get("join") === "1";

  // ================= 모바일 센서 뷰 =================
  if (isDevice) {
    viewportWrap.style.display = "none";
    const deviceView = $("deviceView");
    deviceView.style.display = "flex";
    const room = params.get("room") || "";
    let mySlot = 0;
    let phase = "idle";
    let myCal = { ...DEFAULT_CAL };
    let myHits = 0, myBest = 0;
    let lastSendAt = 0, peak = 0, peakTimer = null;

    const grid = $("deviceTeamGrid");
    for (let i = 1; i <= 10; i++) {
      const team = teamOf(i);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "device-team-btn " + team;
      btn.innerHTML = i + "번<small>" + (team === "blue" ? "🔵 청팀" : "🔴 홍팀") + "</small>";
      btn.addEventListener("click", () => joinSlot(i));
      grid.appendChild(btn);
    }
    function setMsg(msg) { $("deviceMsg").textContent = msg || ""; }
    function syncDeviceStatus() {
      const el = $("deviceStatus");
      if (phase === "running") el.textContent = "🏃 경기 중! 힘차게 쳐 주세요";
      else if (phase === "paused") el.textContent = "⏸ 일시정지 중이에요";
      else if (phase === "finished") el.textContent = "🏁 종료! 수고했어요 (측정 잠금)";
      else el.textContent = "대기 중… TV에서 출발하면 측정해요";
    }
    const dev = (window.LiveSync && room) ? LiveSync.createDevice("strike", room, {
      onHostState(state) {
        if (!state) return;
        if (state.phase) phase = state.phase;
        if (state.calibrations && mySlot && state.calibrations[mySlot]) {
          myCal = { ...DEFAULT_CAL, ...state.calibrations[mySlot] };
        }
        syncDeviceStatus();
      },
      onKicked(reason) {
        mySlot = 0;
        $("devicePlay").style.display = "none";
        $("lockOverlay").style.display = "none";
        const reconnect = () => {
          $("devicePick").style.display = "flex";
          setMsg(reason === "replaced" ? "다른 기기가 교체 입장했어요. 번호를 다시 골라 주세요." : "연결이 해제됐어요. 번호를 다시 골라 주세요.");
        };
        if (window.showDisconnect) window.showDisconnect(reason, reconnect);
        else reconnect();
      }
    }) : null;
    if (!dev) setMsg("방 정보가 없어요. TV 화면의 QR을 다시 스캔해 주세요.");

    function joinSlot(slot) {
      if (!dev) return;
      const team = teamOf(slot);
      window.joinConfirm(slot+"번으로 입장할까요?\n이미 사용 중인 번호이면 기존 기기가 나가고 교체 입장됩니다.",()=>{ setMsg("입장 중… (서버 첫 연결은 조금 걸릴 수 있어요)"); Promise.resolve(dev.join(slot)).then(() => {
        mySlot = slot;
        myHits = 0; myBest = 0;
        $("deviceHits").textContent = "0";
        $("deviceBest").textContent = "0";
        const big = $("deviceTeamBig");
        big.textContent = slot + "번";
        big.className = "device-team-big " + team;
        $("deviceTeamName").textContent = team === "blue" ? "🔵 청팀" : "🔴 홍팀";
        $("devicePick").style.display = "none";
        $("devicePlay").style.display = "flex";
        setMsg("");
        syncDeviceStatus();
        if (typeof DeviceMotionEvent !== "undefined" && typeof DeviceMotionEvent.requestPermission === "function") {
          $("motionPermBtn").style.display = "";
        }
      }).catch(() => setMsg("입장에 실패했어요. 잠시 뒤 다시 눌러 주세요.")); });
    }
    $("motionPermBtn").addEventListener("click", () => {
      DeviceMotionEvent.requestPermission().then((r) => {
        if (r === "granted") $("motionPermBtn").style.display = "none";
        else setMsg("센서 권한이 거부됐어요. 브라우저 설정에서 허용해 주세요.");
      }).catch(() => {});
    });

    function flushPeak() {
      const p = peak;
      peak = 0;
      if (peakTimer) { clearTimeout(peakTimer); peakTimer = null; }
      if (!dev || !mySlot || phase !== "running") return;
      if (p < myCal.sensitivity) return;
      const now = Date.now();
      if (now - lastSendAt < myCal.cooldownMs) return;
      lastSendAt = now;
      const power = Math.min(300, Math.round(p * 10 * myCal.multiplier));
      dev.send({ type: "hit", power });
      myHits++;
      if (power > myBest) myBest = power;
      $("deviceHits").textContent = String(myHits);
      $("deviceBest").textContent = String(myBest);
      if (navigator.vibrate) navigator.vibrate(40);
    }
    addEventListener("devicemotion", (e) => {
      const a = e.accelerationIncludingGravity;
      if (!a || a.x == null) return;
      const mag = Math.abs(Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z) - 9.8);
      if (mag > peak) peak = mag;
      if (peak >= myCal.sensitivity) {
        if (mag < myCal.sensitivity * 0.6) flushPeak();
        else if (!peakTimer) peakTimer = setTimeout(flushPeak, 280);
      }
    });

    // 터치 잠금: 2초 길게 눌러 해제
    let lockHoldTimer = null;
    $("lockBtn").addEventListener("click", () => {
      $("lockOverlay").style.display = "flex";
      $("lockSub").textContent = "해제하려면 3초간 길게 누르세요";
    });
    const overlay = $("lockOverlay");
    overlay.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      $("lockSub").textContent = "누르는 중… 그대로 유지하세요";
      lockHoldTimer = setTimeout(() => {
        overlay.style.display = "none";
        lockHoldTimer = null;
      }, 3000);
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach((ev) => overlay.addEventListener(ev, () => {
      if (lockHoldTimer) { clearTimeout(lockHoldTimer); lockHoldTimer = null; }
      if (overlay.style.display !== "none") $("lockSub").textContent = "해제하려면 3초간 길게 누르세요";
    }));
    return;
  }

  // ================= TV 호스트 =================
  let phase = "idle"; // idle | running | paused | finished
  let counts = { blue: 0, red: 0 };
  let elapsedSec = 0;
  let slots = Array.from({ length: 10 }, (_, i) => ({ slot: i + 1, connected: false }));
  let serverOnline = false;
  let tickTimer = null, lastTickAt = 0;
  let calTarget = "blue";
  let startPending = false; // 준비 시퀀스 진행 중 (phase는 idle 유지 → 타격 차단)

  // 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로.
  // 출발 휘슬은 기존에 없어 기본 꺼짐(켜면 시작 시퀀스가 재생한다).
  const SOUND_APP_ID = "relay-battle";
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
    if (startPending) { startPending = false; renderBattle(); }
  }

  const host = window.LiveSync ? LiveSync.createHost("strike", {
    onEvent(slot, event) {
      if (event && event.type === "hit" && Number.isFinite(event.power)) applyHit(slot, event.power);
    },
    onSlots(next) {
      if (Array.isArray(next) && next.length) slots = next;
      renderTeamDots();
      renderSlotGrid();
    },
    onStatus(online) {
      serverOnline = Boolean(online);
      renderServerStatus();
    }
  }) : null;

  function hostState() {
    return { phase, calibrations: slotCalibrations(), minPower: settings.minPower };
  }
  function pushState() { if (host) host.setState(hostState()); }
  if (host) {
    host.ready.then(() => {
      renderServerStatus();
      $("roomCode").textContent = "방 코드 " + (host.room() || "----");
      if (window.drawQrToCanvas) drawQrToCanvas($("qrCanvas"), host.joinUrl());
      pushState();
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
  function remainSec() {
    return settings.timeLimit > 0 ? Math.max(0, settings.timeLimit - elapsedSec) : 0;
  }
  function renderLane(team) {
    const cap = team === "blue" ? "Blue" : "Red";
    const ratio = settings.goal > 0 ? Math.min(1, counts[team] / settings.goal) : 0;
    $("count" + cap).textContent = counts[team] + " / " + settings.goal;
    $("fill" + cap).style.width = (ratio * 100).toFixed(1) + "%";
    $("runner" + cap).style.left = (ratio * 100).toFixed(1) + "%";
  }
  function renderBattle() {
    renderLane("blue");
    renderLane("red");
    const timeBox = $("timeBox");
    if (settings.timeLimit > 0) {
      timeBox.textContent = fmtTime(remainSec());
      timeBox.classList.toggle("urgent", phase === "running" && remainSec() <= 10);
    } else {
      timeBox.textContent = fmtTime(elapsedSec);
      timeBox.classList.remove("urgent");
    }
    $("badgeBox").textContent = "목표 " + settings.goal + "회 · 최소 파워 " + settings.minPower +
      (settings.timeLimit > 0 ? "" : " · 무제한");
    const startBtn = $("startBtn");
    startBtn.textContent = startPending ? "준비 중…" :
      phase === "running" ? "⏸ 일시정지" :
      phase === "paused" ? "▶ 계속" :
      phase === "finished" ? "🏁 다시 출발!" : "🏁 릴레이 출발!";
    startBtn.disabled = startPending;
  }
  function renderTeamDots() {
    const wrap = $("teamDots");
    wrap.innerHTML = "";
    for (let i = 1; i <= 10; i++) {
      const s = slots.find((x) => x.slot === i);
      const chip = document.createElement("div");
      chip.className = "team-dot " + teamOf(i) + (s && s.connected ? " on" : "");
      chip.innerHTML = '<span class="dot"></span>' + i + "번";
      wrap.appendChild(chip);
    }
  }
  function lanePopup(team, text, cls) {
    const layer = $(team === "blue" ? "popupBlue" : "popupRed");
    const el = document.createElement("div");
    el.className = "lane-popup" + (cls ? " " + cls : "");
    el.textContent = text;
    const ratio = settings.goal > 0 ? Math.min(1, counts[team] / settings.goal) : 0;
    el.style.left = (8 + ratio * 84) + "%";
    el.style.top = "38%";
    layer.appendChild(el);
    setTimeout(() => el.remove(), 920);
    while (layer.children.length > 6) layer.firstChild.remove();
  }
  function advance(team, powerLabel) {
    if (phase !== "running") return;
    counts[team] = Math.min(settings.goal, counts[team] + 1);
    const cap = team === "blue" ? "Blue" : "Red";
    const runner = $("runner" + cap);
    runner.classList.remove("boost");
    void runner.offsetWidth;
    runner.classList.add("boost");
    const lane = $("lane" + cap);
    lane.classList.add("flash-" + team);
    setTimeout(() => lane.classList.remove("flash-" + team), 220);
    lanePopup(team, powerLabel ? "⚡ " + powerLabel : "+1", "spark");
    if (team === "blue") sfx.stepBlue(); else sfx.stepRed();
    renderBattle();
    if (counts[team] >= settings.goal) finish(team);
  }
  function applyHit(slot, power) {
    if (startPending || phase !== "running") return;
    power = Math.max(0, Math.round(power));
    const team = teamOf(slot);
    if (power < settings.minPower) {
      lanePopup(team, "파워 부족! (" + power + ")", "weak");
      sfx.weak();
      return;
    }
    advance(team, power);
  }

  let resultGen = 0;
  function resetBattle() {
    resultGen++;
    cancelStartSequence();
    phase = "idle";
    counts = { blue: 0, red: 0 };
    elapsedSec = 0;
    stopTick();
    renderBattle();
    pushState();
  }
  function startTick() {
    stopTick();
    lastTickAt = Date.now();
    tickTimer = setInterval(() => {
      if (phase !== "running") return;
      const now = Date.now();
      elapsedSec += (now - lastTickAt) / 1000;
      lastTickAt = now;
      if (settings.timeLimit > 0) speakCount8(settings.timeLimit - elapsedSec);
      if (settings.timeLimit > 0 && elapsedSec >= settings.timeLimit) {
        elapsedSec = settings.timeLimit;
        renderBattle();
        finish(null);
        return;
      }
      renderBattle();
    }, 100);
  }
  function stopTick() { if (tickTimer) clearInterval(tickTimer); tickTimer = null; }

  function beginWithSequence() {
    if (startPending) return;
    resetBattle(); // phase=idle로 초기화·전파 (준비 중 타격 차단)
    startPending = true;
    renderBattle();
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
        pushState();
      }
    });
    if (started === false) { startPending = false; renderBattle(); }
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
      beginWithSequence();
    }
  });
  $("resetBtn").addEventListener("click", () => { cancelStartSequence(); resetBattle(); showToast("초기화했어요"); });
  $("bluePlusBtn").addEventListener("click", () => {
    if (startPending || phase !== "running") { showToast("경기 중에만 전진할 수 있어요"); return; }
    advance("blue", 0);
  });
  $("redPlusBtn").addEventListener("click", () => {
    if (startPending || phase !== "running") { showToast("경기 중에만 전진할 수 있어요"); return; }
    advance("red", 0);
  });
  $("exitBtn").addEventListener("click", () => { cancelStartSequence(); location.href = "../../index.html"; });

  function finish(winner) {
    // winner: "blue" | "red" | null(시간 종료 → 횟수 비교)
    phase = "finished";
    stopTick();
    renderBattle();
    pushState();
    if (!winner) {
      winner = counts.blue > counts.red ? "blue" : counts.red > counts.blue ? "red" : "draw";
    }
    const title = $("resultTitle");
    title.className = "result-title" + (winner === "draw" ? "" : " " + winner);
    if (winner === "draw") {
      title.textContent = "🤝 무승부!";
      $("resultSub").textContent = "양 팀 모두 " + counts.blue + "회 · 기록 " + elapsedSec.toFixed(1) + "초";
      if (soundGate("endWhistle")) sfx.whistleEnd();
    } else {
      const loser = winner === "blue" ? "red" : "blue";
      title.textContent = winner === "blue" ? "🏆 청팀 우승!" : "🏆 홍팀 우승!";
      $("resultSub").textContent = "달성 기록 " + elapsedSec.toFixed(1) + "초 · 상대 남은 횟수 " +
        Math.max(0, settings.goal - counts[loser]) + "회";
      if (soundGate("endWhistle")) sfx.fanfare();
    }
    $("resultBlue").textContent = counts.blue + " / " + settings.goal;
    $("resultRed").textContent = counts.red + " / " + settings.goal;
    const gen = ++resultGen;
    setTimeout(() => { if (gen === resultGen) $("resultModal").style.display = "flex"; }, 650);
  }
  $("resultCloseBtn").addEventListener("click", () => { $("resultModal").style.display = "none"; });
  $("resultAgainBtn").addEventListener("click", () => {
    $("resultModal").style.display = "none";
    beginWithSequence();
  });

  // ================= 세팅 =================
  function renderSlotGrid() {
    const grid = $("slotGrid");
    grid.innerHTML = "";
    for (let i = 1; i <= 10; i++) {
      const s = slots.find((x) => x.slot === i);
      const on = Boolean(s && s.connected);
      const team = teamOf(i);
      const chip = document.createElement("div");
      chip.className = "slot-chip " + team + (on ? " on" : "");
      chip.innerHTML = '<div class="slot-name">' + i + "번 " + (team === "blue" ? "청" : "홍") +
        '</div><div class="slot-state">' + (on ? "🟢 연결됨" : "⚪ 대기") + "</div>";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ctrl-btn";
      btn.textContent = "강제 해제";
      btn.disabled = !on;
      btn.addEventListener("click", () => { if (host) host.kick(i); showToast(i + "번 연결을 해제했어요"); });
      chip.appendChild(btn);
      grid.appendChild(chip);
    }
  }
  function syncCalInputs() {
    const c = settings.calibrations[calTarget];
    $("calSensInput").value = c.sensitivity;
    $("calMultInput").value = c.multiplier;
    $("calCoolInput").value = c.cooldownMs;
    $("calBlueBtn").classList.toggle("selected", calTarget === "blue");
    $("calRedBtn").classList.toggle("selected", calTarget === "red");
  }
  function applyCalibration(cal) {
    settings.calibrations[calTarget] = { ...cal };
    saveSettings();
    pushState();
    showToast((calTarget === "blue" ? "청팀" : "홍팀") + " 보정을 적용했어요");
  }
  $("calBlueBtn").addEventListener("click", () => { calTarget = "blue"; syncCalInputs(); });
  $("calRedBtn").addEventListener("click", () => { calTarget = "red"; syncCalInputs(); });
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
    showToast("모든 번호 연결을 초기화했어요");
  });

  function syncSettingInputs() {
    document.querySelectorAll(".goal-btn").forEach((btn) => {
      btn.classList.toggle("selected", Number(btn.dataset.goal) === settings.goal);
    });
    $("goalInput").value = [20, 30, 50, 100].includes(settings.goal) ? "" : settings.goal;
    document.querySelectorAll(".time-btn").forEach((btn) => {
      btn.classList.toggle("selected", Number(btn.dataset.time) === settings.timeLimit);
    });
    $("timeInput").value = [0, 30, 60, 90].includes(settings.timeLimit) ? "" : settings.timeLimit;
    document.querySelectorAll(".min-power-btn").forEach((btn) => {
      btn.classList.toggle("selected", Number(btn.dataset.power) === settings.minPower);
    });
    $("minPowerSlider").value = settings.minPower;
    $("minPowerVal").textContent = settings.minPower;
    document.querySelectorAll(".start-delay-btn").forEach((btn) => {
      btn.classList.toggle("selected", Number(btn.dataset.delay) === settings.startDelay);
    });
  }
  function applySettingsToBattle() {
    saveSettings();
    syncSettingInputs();
    if (phase === "idle" || phase === "finished") resetBattle(); else renderBattle();
    pushState();
  }
  document.querySelectorAll(".goal-btn").forEach((btn) => {
    btn.addEventListener("click", () => { settings.goal = Number(btn.dataset.goal) || 30; applySettingsToBattle(); });
  });
  $("goalInput").addEventListener("change", () => {
    const v = Math.round(Number($("goalInput").value));
    if (v > 0) { settings.goal = Math.min(999, v); applySettingsToBattle(); }
    else syncSettingInputs();
  });
  document.querySelectorAll(".time-btn").forEach((btn) => {
    btn.addEventListener("click", () => { settings.timeLimit = Number(btn.dataset.time) || 0; applySettingsToBattle(); });
  });
  $("timeInput").addEventListener("change", () => {
    const v = Math.round(Number($("timeInput").value));
    if (v > 0) { settings.timeLimit = Math.min(1800, Math.max(5, v)); applySettingsToBattle(); }
    else syncSettingInputs();
  });
  document.querySelectorAll(".min-power-btn").forEach((btn) => {
    btn.addEventListener("click", () => { settings.minPower = Number(btn.dataset.power) || 0; applySettingsToBattle(); });
  });
  $("minPowerSlider").addEventListener("input", () => {
    settings.minPower = Math.min(300, Math.max(0, Math.round(Number($("minPowerSlider").value) || 0)));
    saveSettings();
    syncSettingInputs();
    renderBattle();
    pushState();
  });
  document.querySelectorAll(".start-delay-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      settings.startDelay = Number(btn.dataset.delay) || 1.0;
      saveSettings();
      syncSettingInputs();
    });
  });

  $("settingBtn").addEventListener("click", () => {
    cancelStartSequence();
    syncSettingInputs();
    renderSlotGrid();
    syncCalInputs();
    renderServerStatus();
    if (host && host.room()) {
      $("roomCode").textContent = "방 코드 " + host.room();
      if (window.drawQrToCanvas) drawQrToCanvas($("qrCanvas"), host.joinUrl());
    }
    $("settingModal").style.display = "flex";
  });
  $("settingCloseBtn").addEventListener("click", () => {
    $("settingModal").style.display = "none";
  });

  renderBattle();
  renderTeamDots();
  renderSlotGrid();
  pushState();
})();
