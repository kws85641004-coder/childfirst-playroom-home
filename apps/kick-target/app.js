(function () {
  "use strict";
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_kick_target_v1";
  const TEAM_COLORS = ["#4ea8de", "#ef476f", "#52b788", "#ffd166", "#f77f00", "#a78bfa", "#22d3ee", "#f472b6", "#a3e635", "#facc15"];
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
  function hitSound() { tone(170, 120, 0, 0.14, "triangle"); tone(75, 150, 0, 0.11, "sine"); }
  function completeSound() { [659, 784, 988, 1318].forEach((f, i) => tone(f, 260, i * 120, 0.13)); }
  function fanfare() { [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) => tone(f, 340, i * 160, 0.13)); }
  function fmtMs(ms, tenths) {
    const totalSec = Math.max(0, ms) / 1000;
    const sec = Math.floor(totalSec);
    const base = String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
    return tenths ? base + "." + Math.floor((totalSec - sec) * 10) : base;
  }

  // ================= 모바일 센서 뷰 (기존 strike 패턴) =================
  if (isDevice) {
    viewportWrap.style.display = "none";
    $("mobileView").style.display = "block";
    const room = params.get("room") || "";
    // 폰=순수 센서: 자체 카운트/완료 판단 없이 태블릿 패킷만 표시하고, 충격은 무조건 전송한다.
    let mySlot = null, calib = { ...DEFAULT_CALIB };
    let lastState = null;
    let lastSentAt = 0, peak = 0, peakAt = 0;

    const dev = (window.SharedSensor && room) ? SharedSensor.createDevice("kick-target", room, {
      onHostState(state) {
        if (!state) return;
        lastState = state; // syncReset 포함: 이전 앱 배지/숫자를 패킷 값으로 즉시 덮어쓴다
        if (mySlot && state.calibrations && state.calibrations[mySlot]) {
          calib = { ...DEFAULT_CALIB, ...state.calibrations[mySlot] };
        }
        syncMobile();
      },
      onKicked(reason) {
        mySlot = null; lastState = null;
        syncMobile();
        $("sensorScreen").style.display = "none";
        $("touchLock").style.display = "none";
        const reconnect = () => {
          $("teamSelectScreen").style.display = "flex";
          $("mobileMsg").textContent = "연결이 해제됐어요. 팀을 다시 선택하세요.";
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
      el.className = "mobile-phase"
        + (st.finished ? " done" : statusText.includes("🟢") ? " running"
          : statusText.includes("🔴") ? " finished"
          : st.phase === "running" ? " running" : st.phase === "finished" ? " finished" : "");
      el.textContent = statusText || (st.appLabel ? st.appLabel + (st.phase === "running" ? " 진행 중" : "") : "대기 중");
      $("myCount").textContent = (Number.isFinite(st.count) ? st.count : 0) + "회";
      $("myRemain").textContent = Number.isFinite(st.remaining) ? st.remaining + "개" : "-";
      if (st.appLabel && $("mobileTitle")) $("mobileTitle").textContent = st.appLabel;
      if ($("mobileGuide")) {
        $("mobileGuide").textContent = st.appLabel
          ? st.appLabel + (st.phase === "running" ? " 진행 중" : "") + " · 미트에 폰을 단단히 붙이세요."
          : "미트에 폰을 단단히 붙이세요.";
      }
      if (mySlot) $("mobileTeamLabel").textContent = mySlot + (st.app && st.app !== "kick-target" ? "번" : "팀");
    }

    const grid = $("mobileTeamGrid");
    for (let i = 1; i <= 10; i++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mobile-team-btn";
      btn.textContent = i + "팀";
      btn.addEventListener("click", () => {
        if (!dev) { $("mobileMsg").textContent = "서버에 연결할 수 없어요."; return; }
        const join = () => {
          $("mobileMsg").textContent = "연결 중…";
          dev.join(i).then(() => {
            mySlot = i;
            $("mobileTeamLabel").textContent = i + "팀";
            $("teamSelectScreen").style.display = "none";
            $("sensorScreen").style.display = "flex";
            syncMobile();
            maybeShowPermBtn();
          }).catch(() => {
            $("mobileMsg").textContent = "입장에 실패했어요. 잠시 후 다시 눌러 주세요.";
          });
        };
        if (SharedSensor.joinConfirm) {
          SharedSensor.joinConfirm(i + "팀으로 입장할까요?\n이미 다른 기기가 연결돼 있으면 그 기기는 나가고 이 기기가 대신 연결돼요.", join);
        } else join();
      });
      grid.appendChild(btn);
    }

    function maybeShowPermBtn() {
      if (typeof DeviceMotionEvent !== "undefined" && typeof DeviceMotionEvent.requestPermission === "function") {
        $("motionPermBtn").style.display = "block";
      }
    }
    $("motionPermBtn").addEventListener("click", () => {
      DeviceMotionEvent.requestPermission().then((r) => {
        if (r === "granted") $("motionPermBtn").style.display = "none";
      }).catch(() => {});
    });

    // 터치 잠금: 잠금 화면 3초 길게 누르면 해제
    $("lockBtn").addEventListener("click", () => { $("touchLock").style.display = "flex"; });
    let lockTimer = null;
    const lockEl = $("touchLock");
    lockEl.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      lockTimer = setTimeout(() => { lockEl.style.display = "none"; }, 3000);
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach((ev) =>
      lockEl.addEventListener(ev, () => { if (lockTimer) clearTimeout(lockTimer); }));

    // 가속도 측정: phase/완료 여부와 무관하게 민감도+쿨다운만 보고 무조건 전송 (판정은 태블릿)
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
        if (impact >= calib.sensitivity && now - lastSentAt >= 150) {
          lastSentAt = now; peak = 0;
          if (navigator.vibrate) navigator.vibrate(40);
          dev.send({ type: "hit", power: Math.min(300, Math.round(impact * 10)) }).catch(() => {});
        }
        return;
      }
      if (impact > peak) { peak = impact; peakAt = now; }
      const settled = now - peakAt > 120 || impact < calib.sensitivity * 0.4;
      if (peak >= calib.sensitivity && settled && now - lastSentAt >= calib.cooldownMs) {
        const power = Math.min(300, Math.round(peak * 10 * calib.multiplier));
        lastSentAt = now;
        peak = 0;
        if (navigator.vibrate) navigator.vibrate(40);
        dev.send({ type: "hit", power }).catch(() => {});
      } else if (peak > 0 && now - peakAt > 400) {
        peak = 0;
      }
    });

    if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(() => {});
    return;
  }

  // ================= TV 전광판 (호스트) =================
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
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 2000);
  }

  let goal = 30, sensitivity = 12, rankOn = true;
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (Number.isFinite(s.goal)) goal = Math.min(100, Math.max(10, Math.round(s.goal)));
    if (Number.isFinite(s.sensitivity)) sensitivity = Math.min(30, Math.max(4, Math.round(s.sensitivity)));
    if (typeof s.rankOn === "boolean") rankOn = s.rankOn;
  } catch (e) {}
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ goal, sensitivity, rankOn })); } catch (e) {}
  }
  function calibrations() {
    const cal = {};
    for (let i = 1; i <= 10; i++) cal[i] = { sensitivity, multiplier: 1.0, cooldownMs: 300 };
    return cal;
  }

  let phase = "idle"; // idle(로비) | countdown | running | finished
  let slots = [];
  for (let i = 1; i <= 10; i++) slots.push({ slot: i, connected: false });
  let serverOnline = null;
  let participants = []; // 시작 시점에 연결돼 있던 팀
  let teams = {}; // slot -> { count, doneAtMs }
  let startAt = 0, frozenMs = 0, timerId = null;
  let generation = 0; // 카운트다운/자동 종료 취소용

  const connectedSlots = () => slots.filter((s) => s.connected).map((s) => s.slot);
  const isConnected = (slot) => slots.some((s) => s.slot === slot && s.connected);
  const elapsedMs = () => phase === "running" ? performance.now() - startAt : frozenMs;
  const doneCount = () => participants.filter((slot) => teams[slot] && teams[slot].doneAtMs != null).length;

  const lastSeq = {}; // slot -> 마지막 seq (중복 패킷만 버림, 시간 쿨다운으로 legit 타격을 버리지 않음)
  const host = window.SharedSensor ? SharedSensor.createHost("kick-target", {
    onEvent(slot, event) {
      if (!event || event.type !== "hit") return;
      if (Number.isFinite(event.seq)) {
        if (lastSeq[slot] === event.seq) return;
        lastSeq[slot] = event.seq;
      }
      applyHit(slot);
    },
    onSlots(next) {
      if (Array.isArray(next) && next.length) slots = next;
      renderLobby();
      if (phase === "running" || phase === "countdown") renderTeams();
    },
    onStatus(online) { serverOnline = online; renderServerStatus(); },
    onRoomChange(room, joinUrl) {
      $("roomCode").textContent = room || "----";
      try { if (window.drawQrToCanvas) drawQrToCanvas($("qrCanvas"), joinUrl); } catch (e) {}
    }
  }) : null;

  let broadcastTimer = null;
  function buildState() {
    const counts = {};
    participants.forEach((slot) => { counts[slot] = teams[slot] ? teams[slot].count : 0; });
    const teamsState = {};
    for (let slot = 1; slot <= 10; slot++) {
      const t = teams[slot];
      const count = t ? t.count : 0;
      const finished = Boolean(t && t.doneAtMs != null);
      teamsState[slot] = {
        count, target: goal, remaining: Math.max(0, goal - count), finished,
        statusText: finished ? "✅ 목표 완료!"
          : phase === "countdown" ? "준비하세요!"
          : phase === "running" ? "🔥 측정 중!"
          : phase === "finished" ? "종료" : "대기 중"
      };
    }
    return {
      phase, goal, counts, teams: teamsState,
      completed: participants.filter((slot) => teams[slot] && teams[slot].doneAtMs != null),
      calibrations: calibrations()
    };
  }
  function broadcastState() {
    if (!host) return;
    clearTimeout(broadcastTimer); broadcastTimer = null;
    host.setState(buildState());
  }
  function syncResetState() { // 시작/초기화/재시작: 폰의 이전 앱 표시를 현재 상태로 강제 초기화
    if (!host) return;
    clearTimeout(broadcastTimer); broadcastTimer = null;
    if (host.syncReset) host.syncReset(buildState());
    else host.setState(buildState());
  }
  function broadcastSoon() { // 짧은 묶음 전송 (최종 상태는 타이머가 반드시 보냄)
    if (broadcastTimer) return;
    broadcastTimer = setTimeout(() => { broadcastTimer = null; broadcastState(); }, 150);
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
    host.ready.then(() => { drawQr(); broadcastState(); }).catch(() => {
      $("serverStatus").textContent = "● 서버 연결 실패 (자동 재시도 중)";
    });
  }

  // ---- 순위 계산: 완료 팀(시간 빠른 순) 먼저, 나머지는 개수 많은 순 ----
  function rankedRows() {
    const rows = participants.map((slot) => ({
      slot,
      count: teams[slot] ? teams[slot].count : 0,
      doneAtMs: teams[slot] ? teams[slot].doneAtMs : null
    }));
    rows.sort((a, b) => {
      if (a.doneAtMs != null && b.doneAtMs != null) return a.doneAtMs - b.doneAtMs || a.slot - b.slot;
      if (a.doneAtMs != null) return -1;
      if (b.doneAtMs != null) return 1;
      return b.count - a.count || a.slot - b.slot;
    });
    let rank = 0, prevKey = null;
    rows.forEach((r, idx) => {
      const key = r.doneAtMs != null ? "d" + Math.round(r.doneAtMs / 100) : "c" + r.count;
      if (key !== prevKey) { rank = idx + 1; prevKey = key; }
      r.rank = rank;
    });
    return rows;
  }

  // ---- 로비 ----
  function renderLobby() {
    const chips = $("teamChips");
    chips.innerHTML = "";
    for (let i = 1; i <= 10; i++) {
      const on = isConnected(i);
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "team-chip" + (on ? " on" : "");
      chip.style.setProperty("--team-color", TEAM_COLORS[i - 1]);
      chip.textContent = (on ? "🟢 " : "⚪ ") + i + "팀";
      chip.title = on ? i + "팀 연결 해제" : i + "팀 대기 중";
      if (on) chip.addEventListener("click", () => { if (host) host.kick(i); });
      chips.appendChild(chip);
    }
    const n = connectedSlots().length;
    $("connectedCount").textContent = "연결 " + n + "팀";
    $("goalInput").value = goal;
    $("sensInput").value = sensitivity;
    document.querySelectorAll("[data-goal-preset]").forEach((btn) =>
      btn.classList.toggle("selected", Number(btn.dataset.goalPreset) === goal));
    document.querySelectorAll("[data-sens-preset]").forEach((btn) =>
      btn.classList.toggle("selected", Number(btn.dataset.sensPreset) === sensitivity));
    $("rankOnBtn").classList.toggle("selected", rankOn);
    $("rankOffBtn").classList.toggle("selected", !rankOn);
    const startBtn = $("startBtn");
    startBtn.disabled = n === 0;
    $("startHint").textContent = n === 0
      ? "연결된 팀이 있어야 시작할 수 있어요. 미트 폰으로 QR을 찍어 주세요."
      : n + "팀 참가 · 목표 " + goal + "개 · 감도 " + sensitivity + " · 순위 " + (rankOn ? "켜짐" : "꺼짐");
    drawQr();
  }
  function setGoal(next) {
    goal = Math.min(100, Math.max(10, Math.round(next) || 30));
    save(); renderLobby(); broadcastState();
  }
  function setSensitivity(next) {
    sensitivity = Math.min(30, Math.max(4, Math.round(next) || 12));
    save(); renderLobby(); broadcastState();
  }
  document.querySelectorAll("[data-goal]").forEach((btn) =>
    btn.addEventListener("click", () => setGoal(goal + Number(btn.dataset.goal))));
  document.querySelectorAll("[data-goal-preset]").forEach((btn) =>
    btn.addEventListener("click", () => setGoal(Number(btn.dataset.goalPreset))));
  $("goalInput").addEventListener("change", () => setGoal(Number($("goalInput").value)));
  document.querySelectorAll("[data-sens]").forEach((btn) =>
    btn.addEventListener("click", () => setSensitivity(sensitivity + Number(btn.dataset.sens))));
  document.querySelectorAll("[data-sens-preset]").forEach((btn) =>
    btn.addEventListener("click", () => setSensitivity(Number(btn.dataset.sensPreset))));
  $("sensInput").addEventListener("change", () => setSensitivity(Number($("sensInput").value)));
  $("rankOnBtn").addEventListener("click", () => { rankOn = true; save(); renderLobby(); });
  $("rankOffBtn").addEventListener("click", () => { rankOn = false; save(); renderLobby(); });

  // 두 번 눌러 확인 (브라우저 confirm 대신)
  function armConfirm(btn, label, action) {
    if (btn.dataset.armed === "1") {
      btn.dataset.armed = "";
      btn.textContent = label;
      action();
      return;
    }
    btn.dataset.armed = "1";
    btn.textContent = "정말 할까요? 한 번 더";
    setTimeout(() => {
      if (btn.dataset.armed === "1") { btn.dataset.armed = ""; btn.textContent = label; }
    }, 3000);
  }
  $("resetAllBtn").addEventListener("click", () =>
    armConfirm($("resetAllBtn"), "전체 초기화 (연결 해제)", () => {
      if (host) host.reset();
      showToast("모든 기기 연결을 초기화했습니다");
    }));
  $("newRoomBtn").addEventListener("click", () => {
    if (!host) return;
    armConfirm($("newRoomBtn"), "새 QR 만들기 (기존 연결 해제)", () => {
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
  });
  const exit = () => { location.href = "../../index.html"; };
  $("exitBtn").addEventListener("click", exit);
  $("resultExitBtn").addEventListener("click", exit);

  // ---- 진행 화면 ----
  function showView(name) {
    $("lobbyView").style.display = name === "lobby" ? "flex" : "none";
    $("playView").style.display = name === "play" ? "flex" : "none";
    $("resultView").style.display = name === "result" ? "flex" : "none";
  }
  function gridCols(n) {
    if (n <= 1) return 1;
    if (n <= 2) return 2;
    if (n <= 4) return 2;
    if (n <= 6) return 3;
    if (n <= 8) return 4;
    return 5;
  }
  function syncPlayTop() {
    $("timerBox").textContent = fmtMs(elapsedMs());
    $("doneBox").textContent = "완료 " + doneCount() + "/" + participants.length + "팀";
    $("goalBox").textContent = "목표 " + goal + "개";
  }
  function renderTeams(hitSlot) {
    const grid = $("teamGrid");
    const n = participants.length;
    grid.style.gridTemplateColumns = `repeat(${gridCols(n)}, 1fr)`;
    grid.innerHTML = "";
    const remainSize = n <= 2 ? 250 : n <= 4 ? 185 : n <= 6 ? 150 : n <= 8 ? 125 : 108;
    const ranks = {};
    if (rankOn) rankedRows().forEach((r) => { ranks[r.slot] = r.rank; });
    participants.forEach((slot) => {
      const t = teams[slot] || { count: 0, doneAtMs: null };
      const remain = Math.max(0, goal - t.count);
      const done = t.doneAtMs != null;
      const card = document.createElement("div");
      card.className = "team-card" + (done ? " done" : "") + (slot === hitSlot ? " hit" : "");
      card.style.setProperty("--team-color", TEAM_COLORS[slot - 1]);
      card.title = "눌러서 수동 +1";
      const badgeStyle = n >= 7 ? ` style="font-size:18px;padding:2px 10px"` : "";
      card.innerHTML = `
        ${rankOn && (t.count > 0 || done) ? `<div class="rank-badge"${badgeStyle}>${ranks[slot]}위</div>` : ""}
        ${done ? `<div class="done-badge"${badgeStyle}>✅ 완료 ${fmtMs(t.doneAtMs, true)}</div>` : ""}
        <div class="team-head"><span class="conn-dot">${isConnected(slot) ? "🟢" : "⚪"}</span>${slot}팀</div>
        <div class="remain-label">${done ? "목표 달성!" : "남은 개수"}</div>
        <div class="team-remain" style="font-size:${remainSize}px">${remain}<small>개</small></div>
        <div class="team-sub">${t.count} / ${goal}개</div>
        <div class="progress"><div class="progress-fill" style="width:${Math.min(100, t.count / goal * 100)}%"></div></div>`;
      card.addEventListener("click", () => applyHit(slot));
      grid.appendChild(card);
    });
    syncPlayTop();
  }

  function applyHit(slot) {
    if (phase !== "running") return;
    const t = teams[slot];
    if (!t || t.doneAtMs != null || t.count >= goal) return;
    t.count++;
    hitSound();
    if (t.count >= goal) {
      t.doneAtMs = elapsedMs();
      completeSound();
      renderTeams(slot);
      broadcastState();
      showToast("🎉 " + slot + "팀 목표 완료! (" + fmtMs(t.doneAtMs, true) + ")");
      if (doneCount() === participants.length) {
        const gen = generation;
        setTimeout(() => { if (gen === generation && phase === "running") finishGame(true); }, 1500);
      }
      return;
    }
    renderTeams(slot);
    broadcastSoon();
  }

  function startCountdown() {
    const gen = ++generation;
    phase = "countdown";
    frozenMs = 0;
    Object.keys(lastSeq).forEach((k) => delete lastSeq[k]);
    showView("play");
    renderTeams();
    syncResetState(); // 시작/다시하기
    const overlay = $("countdown"), num = $("countdownNum");
    overlay.style.display = "flex";
    const steps = ["3", "2", "1"];
    steps.forEach((text, i) => {
      setTimeout(() => {
        if (gen !== generation) return;
        num.textContent = text;
        num.classList.remove("start", "pop");
        void num.offsetWidth;
        num.classList.add("pop");
        if (soundOn && window.FxSound && FxSound.countBeep) FxSound.countBeep();
        else tone(880, 180, 0, 0.12, "square");
      }, i * 850);
    });
    setTimeout(() => {
      if (gen !== generation) return;
      num.textContent = "시작!";
      num.classList.add("start");
      num.classList.remove("pop");
      void num.offsetWidth;
      num.classList.add("pop");
      if (soundOn && window.FxSound && FxSound.whistle) FxSound.whistle();
      else tone(1318, 420, 0, 0.14, "square");
      phase = "running";
      startAt = performance.now();
      clearInterval(timerId);
      timerId = setInterval(syncPlayTop, 100);
      renderTeams();
      broadcastState();
      setTimeout(() => { if (gen === generation) overlay.style.display = "none"; }, 650);
    }, steps.length * 850);
  }
  function beginGame() {
    const now = connectedSlots();
    if (!now.length) {
      showToast("연결된 팀이 없어요. 미트 폰으로 QR을 찍어 주세요.");
      showView("lobby");
      renderLobby();
      return;
    }
    participants = now;
    teams = {};
    participants.forEach((slot) => { teams[slot] = { count: 0, doneAtMs: null }; });
    startCountdown();
  }
  $("startBtn").addEventListener("click", beginGame);
  $("againBtn").addEventListener("click", beginGame);
  $("countdownCancelBtn").addEventListener("click", () => {
    generation++;
    phase = "idle";
    $("countdown").style.display = "none";
    showView("lobby");
    renderLobby();
    syncResetState();
  });

  function stopToLobby() {
    generation++;
    clearInterval(timerId); timerId = null;
    phase = "idle";
    frozenMs = 0;
    participants = [];
    teams = {};
    Object.keys(lastSeq).forEach((k) => delete lastSeq[k]);
    $("countdown").style.display = "none";
    showView("lobby");
    renderLobby();
    syncResetState(); // 그만하기/로비로: 폰 숫자·배지 초기화
  }
  $("stopBtn").addEventListener("click", () =>
    armConfirm($("stopBtn"), "그만하기", () => {
      stopToLobby();
      showToast("경기를 중단하고 로비로 돌아왔습니다");
    }));
  $("lobbyBtn").addEventListener("click", stopToLobby);
  $("finishBtn").addEventListener("click", () => { if (phase === "running") finishGame(false); });

  // ---- 결과 ----
  function finishGame(auto) {
    generation++;
    frozenMs = elapsedMs();
    clearInterval(timerId); timerId = null;
    phase = "finished";
    $("countdown").style.display = "none";
    broadcastState();
    renderResult(auto);
    showView("result");
    fanfare();
  }
  function renderResult(auto) {
    const rows = rankedRows();
    const done = rows.filter((r) => r.doneAtMs != null);
    $("resultTitle").textContent = rankOn ? "🏆 목표 채우기 결과" : "🎉 목표 채우기";
    $("resultSub").textContent = "목표 " + goal + "개 · " + participants.length + "팀 중 " + done.length + "팀 완료"
      + (auto ? " · 전원 완료!" : " · 경기 시간 " + fmtMs(frozenMs, true));
    const podium = $("podium"), list = $("rankList"), celebrate = $("celebrate");
    podium.innerHTML = ""; list.innerHTML = ""; celebrate.innerHTML = "";

    if (!rankOn) {
      podium.style.display = "none";
      list.style.display = "none";
      celebrate.style.display = "block";
      const chips = [...participants].sort((a, b) => a - b).map((slot) => {
        const t = teams[slot];
        return t && t.doneAtMs != null
          ? `<div class="celebrate-chip">✅ ${slot}팀 목표 달성!</div>`
          : `<div class="celebrate-chip wait">${slot}팀 ${t ? t.count : 0}/${goal}개 · 조금만 더!</div>`;
      }).join("");
      celebrate.innerHTML = `
        <div class="celebrate-emoji">${done.length === participants.length ? "🏆" : "🎉"}</div>
        <div class="celebrate-text">${done.length === participants.length ? "모두 목표를 채웠어요!" : "모두 수고했어요!"}</div>
        <div class="celebrate-chips">${chips}</div>`;
      return;
    }
    celebrate.style.display = "none";
    podium.style.display = "flex";
    list.style.display = "grid";
    const medals = { 1: "🥇", 2: "🥈", 3: "🥉" };
    const top = rows.filter((r) => r.rank <= 3 && (r.doneAtMs != null || r.count > 0));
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
        ? group[0].slot + "팀 외 " + (group.length - 1) + "팀"
        : group.map((r) => r.slot + "팀").join(" · ");
      const first = group[0];
      const score = first.doneAtMs != null ? fmtMs(first.doneAtMs, true) : first.count + "/" + goal + "개";
      const sub = group.length > 1 ? group.length + "팀 공동 " + rankNo + "위"
        : first.doneAtMs != null ? "목표 " + goal + "개 완료" : "목표까지 " + (goal - first.count) + "개";
      const card = document.createElement("div");
      card.className = "podium-card rank-" + rankNo;
      card.innerHTML = `<div class="medal">${medals[rankNo]}</div>
        <div class="p-team">${names}</div>
        <div class="p-score">${score}</div>
        <div class="p-sub">${sub}</div>`;
      podium.appendChild(card);
    });
    rows.filter((r) => !top.includes(r)).forEach((r) => {
      const row = document.createElement("div");
      row.className = "rank-row";
      const score = r.doneAtMs != null ? "✅ " + fmtMs(r.doneAtMs, true) : r.count + "/" + goal + "개";
      row.innerHTML = `<span class="r-badge">${r.rank}위</span><span>${r.slot}팀</span>
        <span class="rank-gauge"><i style="width:${Math.round(r.count / goal * 100)}%"></i></span>
        <span class="r-score">${score}</span>`;
      list.appendChild(row);
    });
  }

  renderLobby();
  renderServerStatus();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(() => {});
})();
