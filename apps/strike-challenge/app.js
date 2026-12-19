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
  if (isDevice) {
    viewportWrap.style.display = "none";
    $("mobileView").style.display = "block";
    const room = params.get("room") || "";
    let mySlot = null, phase = "idle", calib = { ...DEFAULT_CALIB };
    let myBest = 0, myCount = 0, lastSentAt = 0, peak = 0, peakAt = 0;

    const dev = window.SharedSensor ? SharedSensor.createDevice("strike", room, {
      onHostState(state) {
        if (!state) return;
        if (state.phase) phase = state.phase;
        if (mySlot && state.calibrations && state.calibrations[mySlot]) {
          calib = { ...DEFAULT_CALIB, ...state.calibrations[mySlot] };
        }
        syncMobile();
      },
      onKicked(reason) {
        mySlot = null;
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

    function syncMobile() {
      const el = $("mobilePhase");
      el.className = "mobile-phase" + (phase === "running" ? " running" : phase === "finished" ? " finished" : "");
      el.textContent = phase === "running" ? "🔥 측정 중!" : phase === "paused" ? "일시정지" : phase === "finished" ? "종료 (잠금)" : "대기 중";
      $("myBest").textContent = myBest + "점";
      $("myCount").textContent = myCount + "회";
    }

    const grid = $("mobileTeamGrid");
    for (let i = 1; i <= 10; i++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mobile-team-btn";
      btn.textContent = i + "팀";
      btn.addEventListener("click", () => {
        if (!dev) { $("mobileMsg").textContent = "서버에 연결할 수 없어요."; return; }
        SharedSensor.joinConfirm(i+"팀으로 입장할까요?\n이미 다른 기기가 연결돼 있으면 그 기기는 나가고 이 기기가 대신 연결돼요.",()=>{ $("mobileMsg").textContent = "연결 중…"; dev.join(i).then(() => {
          mySlot = i;
          myBest = 0; myCount = 0;
          $("mobileTeamLabel").textContent = i + "팀";
          $("teamSelectScreen").style.display = "none";
          $("sensorScreen").style.display = "flex";
          syncMobile();
          maybeShowPermBtn();
        }).catch(() => {
          $("mobileMsg").textContent = "입장에 실패했어요. 잠시 후 다시 눌러 주세요.";
        }); });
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

    // 터치 잠금: 잠금 화면 2초 길게 누르면 해제
    $("lockBtn").addEventListener("click", () => { $("touchLock").style.display = "flex"; });
    let lockTimer = null;
    const lockEl = $("touchLock");
    lockEl.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      lockTimer = setTimeout(() => { lockEl.style.display = "none"; }, 3000);
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach((ev) =>
      lockEl.addEventListener(ev, () => { if (lockTimer) clearTimeout(lockTimer); }));

    // 가속도 측정: 피크를 모아 쿨다운마다 전송
    addEventListener("devicemotion", (e) => {
      if (!mySlot || phase !== "running") return;
      const a = e.accelerationIncludingGravity;
      if (!a || a.x == null) return;
      const mag = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
      const impact = mag - 9.8;
      const now = Date.now();
      if (impact > peak) { peak = impact; peakAt = now; }
      const settled = now - peakAt > 120 || impact < calib.sensitivity * 0.4;
      if (peak >= calib.sensitivity && settled && now - lastSentAt >= calib.cooldownMs) {
        const power = Math.min(300, Math.round(peak * 10 * calib.multiplier));
        lastSentAt = now;
        peak = 0;
        myCount++;
        if (power > myBest) myBest = power;
        syncMobile();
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
  const seq = window.StartSequence
    ? StartSequence.create({ soundOn: function () { return soundOn; } })
    : { run: function (o) { if (o && o.onStart) o.onStart(); return true; }, cancel: function () {}, isRunning: function () { return false; } };
  let preparing = false;
  function cancelStartSequence() {
    seq.cancel();
    if (preparing) { preparing = false; syncTop(); }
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

  const host = window.SharedSensor ? SharedSensor.createHost("strike", {
    onEvent(slot, event) {
      if (!event || event.type !== "hit" || phase !== "running") return;
      const t = teams[slot];
      if (!t) return;
      const power = Math.max(0, Math.min(300, Math.round(Number(event.power) || 0)));
      const isNew = power > t.best && t.best > 0;
      t.count++;
      t.last = power;
      if (power > t.best) t.best = power;
      hitSound(power);
      renderTeams(slot, isNew);
    },
    onSlots(next) { slots = next; renderTeams(); renderSlots(); },
    onStatus(online) { serverOnline = online; renderServerStatus(); },
    onRoomChange(room, joinUrl) {
      $("roomCode").textContent = room || "----";
      try { if (window.drawQrToCanvas) drawQrToCanvas($("qrCanvas"), joinUrl); } catch (e) {}
    }
  }) : null;

  function broadcastState() {
    if (host) host.setState({ phase, calibrations });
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
      broadcastState();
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
  function tick() {
    const now = Date.now();
    remainMs -= now - lastTick;
    lastTick = now;
    if (remainMs <= 0) {
      remainMs = 0;
      clearInterval(timerId); timerId = null;
      setPhase("finished");
      if(soundOn&&window.FxSound&&FxSound.longAlarm)FxSound.longAlarm();else whistle();
      showResult();
      return;
    }
    syncTop();
  }
  function beginRunning(playTone) {
    lastTick = Date.now();
    timerId = setInterval(tick, 100);
    setPhase("running");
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
      const started = seq.run({
        delay: startDelay,
        onPhase: function (p) {
          if (p === "ready" || p === "wait") { preparing = true; syncTop(); }
        },
        onStart: function () {
          preparing = false;
          if (phase === "finished") { resetTeams(); remainMs = duration * 1000; renderTeams(); }
          beginRunning(false); // 삐 신호음은 시퀀스가 냄
        }
      });
      if (!started) { preparing = false; syncTop(); }
    }
  });
  $("resetBtn").addEventListener("click", () => {
    cancelStartSequence();
    clearInterval(timerId); timerId = null;
    resetTeams();
    remainMs = duration * 1000;
    renderTeams();
    setPhase("idle");
    showToast("초기화했습니다");
  });
  $("modeCountBtn").addEventListener("click", () => { mode = "count"; save(); syncTop(); renderTeams(); });
  $("modePowerBtn").addEventListener("click", () => { mode = "power"; save(); syncTop(); renderTeams(); });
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
      broadcastState();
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
    save(); syncTop();
  }));
  $("durationInput").addEventListener("change", () => {
    duration = Math.min(600, Math.max(5, Math.round(Number($("durationInput").value) || 60)));
    $("durationInput").value = duration;
    if (phase === "idle" || phase === "finished") remainMs = duration * 1000;
    save(); syncTop();
  });
  document.querySelectorAll("[data-teams]").forEach((btn) => btn.addEventListener("click", () => {
    teamCount = Math.min(10, Math.max(1, teamCount + Number(btn.dataset.teams)));
    $("teamCountInput").value = teamCount;
    save(); renderTeams();
  }));
  $("teamCountInput").addEventListener("change", () => {
    teamCount = Math.min(10, Math.max(1, Math.round(Number($("teamCountInput").value) || 4)));
    $("teamCountInput").value = teamCount;
    save(); renderTeams();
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
