(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_referee_board_v1";
  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const isJoin = params.get("join") === "1";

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
  function speak(text) {
    if (!soundOn || !("speechSynthesis" in window)) return;
    try {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "ko-KR";
      utter.rate = 1.05;
      speechSynthesis.speak(utter);
    } catch (e) {}
  }

  // ================= 모바일 심판 뷰 =================
  if (isJoin) {
    $("viewportWrap").style.display = "none";
    const joinView = $("joinView");
    joinView.style.display = "flex";
    const room = params.get("room") || "";
    let mySlot = null;
    let pendingSlot = null;
    let hostState = null;

    const grid = $("joinGrid");
    for (let n = 1; n <= 10; n++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "join-court-btn";
      btn.textContent = n + "경기장";
      btn.addEventListener("click", () => {
        pendingSlot = n;
        $("joinConfirmText").textContent =
          n + "경기장 심판으로 입장할까요?\n이미 다른 심판이 있으면 교체됩니다.";
        $("joinConfirm").style.display = "flex";
      });
      grid.appendChild(btn);
    }
    $("joinCancelBtn").addEventListener("click", () => {
      $("joinConfirm").style.display = "none";
      pendingSlot = null;
    });
    $("joinOkBtn").addEventListener("click", () => {
      $("joinConfirm").style.display = "none";
      if (pendingSlot) enterCourt(pendingSlot);
      pendingSlot = null;
    });

    const dev = (window.LiveSync && room)
      ? LiveSync.createDevice("referee", room, {
          onHostState(state) { hostState = state; syncJoinPanel(); },
          onKicked() {
            mySlot = null;
            $("joinPanel").style.display = "none";
            $("joinSelect").style.display = "block";
            $("joinMsg").textContent = "연결이 해제되었습니다. 경기장을 다시 선택해 주세요.";
            if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
          }
        })
      : null;
    if (!dev) $("joinMsg").textContent = "QR 주소가 올바르지 않습니다. 전광판의 QR을 다시 찍어 주세요.";

    function enterCourt(n) {
      if (!dev) return;
      $("joinMsg").textContent = n + "경기장 연결 중…";
      dev.join(n).then(() => {
        mySlot = n;
        $("joinMsg").textContent = "";
        $("joinSelect").style.display = "none";
        $("joinPanel").style.display = "flex";
        $("joinCourt").textContent = n + "경기장 심판";
        $("joinConn").textContent = "🟢 연결됨";
        syncJoinPanel();
        if (navigator.vibrate) navigator.vibrate(60);
      }).catch(() => {
        $("joinMsg").textContent = "연결에 실패했습니다. 잠시 후 다시 눌러 주세요. (서버 첫 연결은 시간이 걸릴 수 있어요)";
      });
    }

    function syncJoinPanel() {
      if (!mySlot) return;
      const st = hostState || {};
      const sc = (st.scores && st.scores[mySlot]) || { blue: 0, red: 0 };
      $("joinBlueScore").textContent = sc.blue;
      $("joinRedScore").textContent = sc.red;
      $("bluePlusBtn").textContent = (st.blueName || "청") + " 득점 +1";
      $("blueMinusBtn").textContent = (st.blueName || "청") + " 감점 −1";
      $("redPlusBtn").textContent = (st.redName || "홍") + " 득점 +1";
      $("redMinusBtn").textContent = (st.redName || "홍") + " 감점 −1";
      const rules = [];
      if (st.scoreRule) rules.push("득점 기준: " + st.scoreRule);
      if (st.penaltyRule) rules.push("감점 사유: " + st.penaltyRule);
      $("joinRules").textContent = rules.join("\n");
      $("joinRules").style.whiteSpace = "pre-line";
    }

    function sendScore(side, delta) {
      if (!dev || !mySlot) return;
      if (navigator.vibrate) navigator.vibrate(delta > 0 ? 50 : [40, 40, 40]);
      // 낙관적 표시: 호스트 상태가 곧 다시 동기화됨
      if (hostState && hostState.scores && hostState.scores[mySlot]) {
        const sc = hostState.scores[mySlot];
        sc[side] = Math.max(0, (sc[side] || 0) + delta);
        syncJoinPanel();
      }
      dev.send({ type: "score", side: side, delta: delta }).then(() => {
        $("joinConn").textContent = "🟢 연결됨";
      }).catch(() => {
        $("joinConn").textContent = "🔴 연결 끊김 — 다시 눌러 보세요";
      });
    }
    $("bluePlusBtn").addEventListener("click", () => sendScore("blue", 1));
    $("blueMinusBtn").addEventListener("click", () => sendScore("blue", -1));
    $("redPlusBtn").addEventListener("click", () => sendScore("red", 1));
    $("redMinusBtn").addEventListener("click", () => sendScore("red", -1));
    $("joinLeaveBtn").addEventListener("click", () => {
      if (dev) dev.leave();
      mySlot = null;
      $("joinPanel").style.display = "none";
      $("joinSelect").style.display = "block";
      $("joinMsg").textContent = "";
    });
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(() => {});
    return;
  }

  // ================= TV 전광판 (호스트) =================
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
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
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 1800);
  }

  // ---- 상태 ----
  const settings = {
    roundSec: 90, voiceCount: false, courtCount: 10,
    blueName: "청", redName: "홍", judgeCount: 1, rounds: 1,
    scoreRule: "", penaltyRule: ""
  };
  let scores = {};
  for (let n = 1; n <= 10; n++) scores[n] = { blue: 0, red: 0 };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    Object.keys(settings).forEach((k) => { if (s[k] !== undefined) settings[k] = s[k]; });
    if (s.scores) for (let n = 1; n <= 10; n++) {
      if (s.scores[n]) scores[n] = { blue: Math.max(0, s.scores[n].blue | 0), red: Math.max(0, s.scores[n].red | 0) };
    }
  } catch (e) {}
  settings.roundSec = Math.min(3600, Math.max(10, settings.roundSec | 0 || 90));
  settings.courtCount = Math.min(10, Math.max(1, settings.courtCount | 0 || 10));

  let phase = "idle"; // idle | running | paused | finished
  let remainSec = settings.roundSec;
  let endAt = 0;
  let tickTimer = null;
  let lastSpoken = null;
  let slots = [];
  for (let n = 1; n <= 10; n++) slots.push({ slot: n, connected: false });
  let serverOnline = false;

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ ...settings, scores })); } catch (e) {}
  }
  function fmt(sec) {
    sec = Math.max(0, Math.ceil(sec));
    return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
  }

  // ---- 공용 동기화 호스트 ----
  let host = null;
  function pushState() {
    if (!host) return;
    host.setState({
      phase: phase,
      scores: scores,
      blueName: settings.blueName, redName: settings.redName,
      scoreRule: settings.scoreRule, penaltyRule: settings.penaltyRule,
      courtCount: settings.courtCount
    });
  }
  if (window.LiveSync) {
    host = LiveSync.createHost("referee", {
      onEvent(slot, event) {
        if (!event || event.type !== "score") return;
        if (event.side !== "blue" && event.side !== "red") return;
        applyScore(slot, event.side, event.delta === -1 ? -1 : 1, true);
      },
      onSlots(list) {
        if (Array.isArray(list) && list.length) slots = list;
        renderDots();
        renderSlotList();
      },
      onStatus(online) {
        serverOnline = online;
        renderServerStatus();
      }
    });
    host.ready.then(() => {
      serverOnline = true;
      renderServerStatus();
      drawQr();
      pushState();
    }).catch(() => renderServerStatus());
  }

  function drawQr() {
    if (!host || !host.room()) return;
    $("roomCode").textContent = "방 코드 " + host.room();
    if (window.drawQrToCanvas) {
      try { window.drawQrToCanvas($("qrCanvas"), host.joinUrl()); } catch (e) {}
    }
  }
  function renderServerStatus() {
    $("serverStatus").textContent = serverOnline
      ? "🟢 서버 연결됨 — 심판 폰으로 QR을 찍어 입장하세요"
      : "서버 연결 중… (무료 서버라 첫 연결은 30초쯤 걸릴 수 있어요)";
  }

  // ---- 전광판 렌더 ----
  const COLS = { 1: 1, 2: 2, 3: 3, 4: 2, 5: 3, 6: 3, 7: 4, 8: 4, 9: 5, 10: 5 };
  const SCORE_SIZE = { 1: 300, 2: 240, 3: 190, 4: 190, 5: 160, 6: 150, 7: 130, 8: 125, 9: 110, 10: 110 };
  const courtGrid = $("courtGrid");

  function renderBoard() {
    const n = settings.courtCount;
    courtGrid.style.gridTemplateColumns = `repeat(${COLS[n]}, 1fr)`;
    courtGrid.style.setProperty("--score-size", SCORE_SIZE[n] + "px");
    courtGrid.innerHTML = "";
    for (let i = 1; i <= n; i++) {
      const card = document.createElement("div");
      card.className = "court-card";
      card.id = "courtCard" + i;
      card.innerHTML =
        `<div class="court-head"><div class="court-name">${i}경기장</div>` +
        `<div class="court-dot" id="courtDot${i}">⚪</div></div>` +
        `<div class="court-score">` +
        `<div class="score-num blue" data-court="${i}" data-side="blue">${scores[i].blue}</div>` +
        `<div class="score-colon">:</div>` +
        `<div class="score-num red" data-court="${i}" data-side="red">${scores[i].red}</div>` +
        `</div>` +
        `<div class="court-names"><span class="blue-text"></span><span class="red-text"></span></div>`;
      card.querySelector(".blue-text").textContent = settings.blueName;
      card.querySelector(".red-text").textContent = settings.redName;
      courtGrid.appendChild(card);
    }
    courtGrid.querySelectorAll(".score-num").forEach((el) => {
      let pressTimer = null;
      const start = (e) => {
        e.preventDefault();
        pressTimer = setTimeout(() => openFix(Number(el.dataset.court), el.dataset.side), 600);
      };
      const cancel = () => { if (pressTimer) clearTimeout(pressTimer); pressTimer = null; };
      el.addEventListener("pointerdown", start);
      el.addEventListener("pointerup", cancel);
      el.addEventListener("pointerleave", cancel);
      el.addEventListener("pointercancel", cancel);
      el.addEventListener("contextmenu", (e) => e.preventDefault());
    });
    renderDots();
    $("roundLabel").textContent = settings.rounds > 1 ? `총 ${settings.rounds}라운드` : "1라운드";
  }
  function renderDots() {
    slots.forEach((s) => {
      const dot = $("courtDot" + s.slot);
      if (dot) dot.textContent = s.connected ? "🟢" : "⚪";
    });
  }
  function renderScores() {
    for (let i = 1; i <= settings.courtCount; i++) {
      const card = $("courtCard" + i);
      if (!card) continue;
      card.querySelector(".score-num.blue").textContent = scores[i].blue;
      card.querySelector(".score-num.red").textContent = scores[i].red;
    }
  }

  function applyScore(court, side, delta, flash) {
    if (!scores[court]) return;
    scores[court][side] = Math.max(0, scores[court][side] + delta);
    renderScores();
    save();
    pushState();
    if (flash) {
      const card = $("courtCard" + court);
      if (card) {
        const cls = side === "blue" ? "flash-blue" : "flash-red";
        card.classList.add(cls);
        setTimeout(() => card.classList.remove(cls), 450);
      }
      tone(delta > 0 ? 990 : 440, 110, 0, 0.09);
    }
  }

  // ---- 수동 보정 팝업 ----
  let fixCourt = null, fixSide = null;
  function openFix(court, side) {
    fixCourt = court; fixSide = side;
    $("fixTitle").textContent =
      `${court}경기장 ${side === "blue" ? settings.blueName : settings.redName} 점수 보정 (현재 ${scores[court][side]}점)`;
    $("fixModal").classList.add("open");
  }
  $("fixPlusBtn").addEventListener("click", () => { applyScore(fixCourt, fixSide, 1, true); openFix(fixCourt, fixSide); });
  $("fixMinusBtn").addEventListener("click", () => { applyScore(fixCourt, fixSide, -1, true); openFix(fixCourt, fixSide); });
  $("fixCloseBtn").addEventListener("click", () => $("fixModal").classList.remove("open"));

  // ---- 타이머 ----
  const hugeTimer = $("hugeTimer"), timerToggleBtn = $("timerToggleBtn");
  function renderTimer() {
    hugeTimer.textContent = fmt(remainSec);
    hugeTimer.classList.toggle("warn", phase === "running" && remainSec <= 10 && remainSec > 0);
    hugeTimer.classList.toggle("finished", phase === "finished");
    timerToggleBtn.textContent = phase === "running" ? "⏸ 일시정지" : phase === "paused" ? "▶ 계속" : "▶ 시작";
  }
  function stopTick() { if (tickTimer) clearInterval(tickTimer); tickTimer = null; }
  function tick() {
    remainSec = Math.max(0, (endAt - Date.now()) / 1000);
    const whole = Math.ceil(remainSec);
    if (settings.voiceCount && whole <= 10 && whole >= 1 && whole !== lastSpoken) {
      lastSpoken = whole;
      speak(String(whole));
    }
    if (remainSec <= 0) {
      stopTick();
      phase = "finished";
      remainSec = 0;
      tone(220, 650, 0, 0.16, "square");
      tone(220, 650, 750, 0.16, "square");
      if (settings.voiceCount) speak("종료");
      pushState();
    }
    renderTimer();
  }
  timerToggleBtn.addEventListener("click", () => {
    if (phase === "running") {
      phase = "paused";
      remainSec = Math.max(0, (endAt - Date.now()) / 1000);
      stopTick();
    } else {
      if (phase === "finished" || remainSec <= 0) remainSec = settings.roundSec;
      phase = "running";
      lastSpoken = null;
      endAt = Date.now() + remainSec * 1000;
      stopTick();
      tickTimer = setInterval(tick, 100);
      tone(880, 140, 0, 0.1);
    }
    renderTimer();
    pushState();
  });
  $("timerResetBtn").addEventListener("click", () => {
    stopTick();
    phase = "idle";
    remainSec = settings.roundSec;
    lastSpoken = null;
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    renderTimer();
    pushState();
  });
  $("exitBtn").addEventListener("click", () => { location.href = "../../index.html"; });

  // ---- 세팅 모달 ----
  const settingsModal = $("settingsModal");
  $("settingsBtn").addEventListener("click", () => {
    syncSettingsUI();
    drawQr();
    renderSlotList();
    renderServerStatus();
    settingsModal.classList.add("open");
  });
  $("settingsCloseBtn").addEventListener("click", () => settingsModal.classList.remove("open"));
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("selected", b === btn));
      $("tabMatch").style.display = btn.dataset.tab === "match" ? "flex" : "none";
      $("tabQr").style.display = btn.dataset.tab === "qr" ? "flex" : "none";
      $("tabRules").style.display = btn.dataset.tab === "rules" ? "flex" : "none";
      if (btn.dataset.tab === "qr") { drawQr(); renderSlotList(); }
    });
  });

  const courtCountRow = $("courtCountRow");
  for (let n = 1; n <= 10; n++) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "option-btn";
    btn.textContent = n;
    btn.dataset.count = n;
    btn.addEventListener("click", () => {
      settings.courtCount = n;
      save(); renderBoard(); syncSettingsUI(); pushState();
    });
    courtCountRow.appendChild(btn);
  }

  function setRoundSec(v) {
    settings.roundSec = Math.min(3600, Math.max(10, Math.round(v) || 90));
    if (phase === "idle" || phase === "finished") {
      phase = "idle";
      remainSec = settings.roundSec;
      renderTimer();
    }
    save(); syncSettingsUI();
  }
  $("roundSecInput").addEventListener("change", (e) => setRoundSec(Number(e.target.value)));
  $("roundMinusBtn").addEventListener("click", () => setRoundSec(settings.roundSec - 10));
  $("roundPlusBtn").addEventListener("click", () => setRoundSec(settings.roundSec + 10));
  $("voiceToggleBtn").addEventListener("click", () => {
    settings.voiceCount = !settings.voiceCount;
    save(); syncSettingsUI();
  });
  $("scoreResetBtn").addEventListener("click", () => {
    for (let n = 1; n <= 10; n++) scores[n] = { blue: 0, red: 0 };
    renderScores(); save(); pushState();
    showToast("모든 경기장 점수를 초기화했습니다");
  });

  function bindText(id, key, after) {
    $(id).addEventListener("input", (e) => {
      settings[key] = e.target.value;
      save();
      if (after) after();
      pushState();
    });
  }
  bindText("blueNameInput", "blueName", renderBoard);
  bindText("redNameInput", "redName", renderBoard);
  bindText("scoreRuleInput", "scoreRule");
  bindText("penaltyRuleInput", "penaltyRule");
  $("judgeCountInput").addEventListener("change", (e) => {
    settings.judgeCount = Math.min(9, Math.max(1, Number(e.target.value) | 0 || 1));
    save(); syncSettingsUI();
  });
  $("roundsInput").addEventListener("change", (e) => {
    settings.rounds = Math.min(9, Math.max(1, Number(e.target.value) | 0 || 1));
    save(); syncSettingsUI(); renderBoard();
  });

  function syncSettingsUI() {
    $("roundSecInput").value = settings.roundSec;
    courtCountRow.querySelectorAll(".option-btn").forEach((b) =>
      b.classList.toggle("selected", Number(b.dataset.count) === settings.courtCount));
    const vt = $("voiceToggleBtn");
    vt.textContent = settings.voiceCount ? "숫자 음성 켜짐" : "숫자 음성 꺼짐";
    vt.classList.toggle("selected", settings.voiceCount);
    $("blueNameInput").value = settings.blueName;
    $("redNameInput").value = settings.redName;
    $("judgeCountInput").value = settings.judgeCount;
    $("roundsInput").value = settings.rounds;
    $("scoreRuleInput").value = settings.scoreRule;
    $("penaltyRuleInput").value = settings.penaltyRule;
  }

  // ---- QR 탭: 연결 현황 ----
  function renderSlotList() {
    const list = $("slotList");
    if (!list) return;
    list.innerHTML = "";
    slots.forEach((s) => {
      const row = document.createElement("div");
      row.className = "slot-row";
      row.innerHTML =
        `<div class="slot-name">${s.slot}경기장</div>` +
        `<div class="slot-state${s.connected ? " on" : ""}">${s.connected ? "🟢 연결됨" : "⚪ 없음"}</div>`;
      const kick = document.createElement("button");
      kick.type = "button";
      kick.className = "ctrl-btn slot-kick";
      kick.textContent = "강제 해제";
      kick.disabled = !s.connected;
      kick.addEventListener("click", () => {
        if (host) host.kick(s.slot);
        showToast(s.slot + "경기장 심판을 해제했습니다");
      });
      row.appendChild(kick);
      list.appendChild(row);
    });
  }
  $("resetAllBtn").addEventListener("click", () => {
    if (host) host.reset();
    showToast("모든 심판 연결을 해제했습니다. QR을 다시 찍어 입장하세요");
  });

  renderBoard();
  renderTimer();
  syncSettingsUI();
  renderSlotList();
  renderServerStatus();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(() => {});
})();
