(function () {
  "use strict";
  var HOME_KEY = "ifirst_playroom_home_v1";
  var KEY = "ifirst_territory_battle_v1";
  var TEAMS = [
    { name: "청", color: "#2563eb" }, { name: "백", color: "#e5e7eb" },
    { name: "홍", color: "#dc2626" }, { name: "황", color: "#eab308" },
    { name: "녹", color: "#16a34a" }, { name: "보라", color: "#7c3aed" },
    { name: "주황", color: "#ea580c" }, { name: "분홍", color: "#ec4899" },
    { name: "하늘", color: "#38bdf8" }, { name: "연두", color: "#84cc16" }
  ];
  var STAR_COUNT = { 3: 3, 4: 5, 5: 8, 6: 12 };
  var DEFAULT_MISSIONS = [
    "전력질주 1바퀴", "옆으로 달리기", "뒤로 달리기", "두 발 모아 뛰기",
    "곰 걸음", "게 걸음", "한 발 깡충뛰기", "앞차기 5회 후 달리기", "버피 3회 후 달리기"
  ];

  var soundOn = true, tvPad = false;
  try {
    var home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  var cfg = { teamCount: 4, board: 5, minutes: 5, pick: "random", missionOn: true, missions: DEFAULT_MISSIONS.slice() };
  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (saved && typeof saved === "object") {
      if (saved.teamCount >= 2 && saved.teamCount <= 10) cfg.teamCount = saved.teamCount;
      if ([3, 4, 5, 6].indexOf(saved.board) >= 0) cfg.board = saved.board;
      if (saved.minutes >= 1 && saved.minutes <= 60) cfg.minutes = saved.minutes;
      if (["random", "pre", "post"].indexOf(saved.pick) >= 0) cfg.pick = saved.pick;
      if (typeof saved.missionOn === "boolean") cfg.missionOn = saved.missionOn;
      if (Array.isArray(saved.missions) && saved.missions.length) {
        cfg.missions = saved.missions.filter(function (m) { return typeof m === "string" && m.trim(); }).slice(0, 60);
        if (!cfg.missions.length) cfg.missions = DEFAULT_MISSIONS.slice();
      }
    }
  } catch (e) {}

  function $(id) { return document.getElementById(id); }
  var viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  stage.appendChild(toastEl);
  ["settingsBackdrop", "missionBackdrop", "modalBackdrop"].forEach(function (id) { stage.appendChild($(id)); });

  function fitStage() {
    var s = Math.min((viewportWrap.clientWidth || innerWidth) / 1280, (viewportWrap.clientHeight || innerHeight) / 800);
    stage.style.transform = "scale(" + (s > 0 ? s : 1) + ")";
  }
  new ResizeObserver(fitStage).observe(viewportWrap);
  addEventListener("resize", fitStage);

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(function () { toastEl.classList.remove("show"); }, 2200);
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} }
  function tone(freq, dur, vol, delay) { if (soundOn && window.FxSound) FxSound.tone(freq, dur, delay || 0, vol || 0.1); }
  function speak(text) {
    if (!soundOn || !("speechSynthesis" in window)) return;
    try {
      var u = new SpeechSynthesisUtterance(text);
      u.lang = "ko-KR"; u.rate = 1.0; u.volume = 1.0;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }

  // 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로.
  // 준비·시작 음성과 출발 휘슬은 기존에 없어 기본 꺼짐.
  var SOUND_APP_ID = "territory-battle";
  var SOUND_DEFAULTS = { readyVoice: false, startVoice: false, startWhistle: false, endWhistle: true, count8: false };
  function soundGate(key) {
    if (window.SoundToggles && typeof SoundToggles.isEnabled === "function") {
      return SoundToggles.isEnabled(SOUND_APP_ID, key, SOUND_DEFAULTS);
    }
    return SOUND_DEFAULTS[key] !== false && soundOn;
  }
  if (window.SoundToggles && typeof SoundToggles.mount === "function") {
    SoundToggles.mount(SOUND_APP_ID, { timer: true, defaults: SOUND_DEFAULTS, container: document.getElementById("soundToggleMount") });
  }
  // 시작 시퀀스(준비 음성 -> 시작 음성 -> 출발 휘슬 -> 입력/타이머 출발).
  // 토글 게이트·꺼짐 시 대기 생략·전부 꺼짐/soundOn false 시 깨우기 없이
  // 즉시 출발은 start-sequence.js가 appId/soundDefaults로 판단한다.
  var startSeq = window.StartSequence
    ? StartSequence.create({ soundOn: function () { return soundOn; } })
    : null;
  var startPending = false;
  function cancelStartSequence() {
    if (!startPending) return;
    startPending = false;
    if (startSeq) startSeq.cancel();
    paused = true; // 타이머·입력은 멈춘 채로 두고 '계속'으로 재개한다
    render();
  }
  // 8초 카운트 음성(기본 꺼짐): 토글을 켰을 때만 팔~일을 읽는다.
  var lastCount8Sec = null;
  function speakCount8(remain) {
    var whole = Math.ceil(remain);
    if (whole > 8) { lastCount8Sec = null; return; }
    if (whole < 1 || whole === lastCount8Sec || !soundGate("count8")) return;
    lastCount8Sec = whole;
    try {
      var u = new SpeechSynthesisUtterance(["", "일", "이", "삼", "사", "오", "육", "칠", "팔"][whole]);
      u.lang = "ko-KR"; u.rate = 1.2; u.volume = 1.0;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* ---------- 게임 상태 ---------- */
  var N = cfg.board;
  var cells = [];            // {owner:-1|팀, star, shield, feverMark}
  var bonus = [];            // 팀별 추가 점수
  var fever = [];            // 팀별 피버 대기 여부
  var cornerUnlocked = false;
  var pendingCell = -1;      // 차지할 칸 (랜덤/지목선)
  var awaitingTeam = -1;     // 지목후: 돌 놓을 팀
  var currentMission = "";
  var missionDrawn = false;
  var undoStack = [];
  var started = false, finished = false, paused = false;
  var remainSec = cfg.minutes * 60, endAt = 0, tickTimer = null, lastTickSec = -1;
  var rouletteTimer = null, rouletteCell = -1, justPlaced = -1;
  var modalOpen = false;

  function idx(r, c) { return r * N + c; }
  function isCorner(i) {
    var r = Math.floor(i / N), c = i % N;
    return (r === 0 || r === N - 1) && (c === 0 || c === N - 1);
  }
  function isLocked(i) { return isCorner(i) && !cornerUnlocked && cells[i].owner < 0; }
  function filledCount() { return cells.filter(function (x) { return x.owner >= 0; }).length; }
  function emptyPlayable() {
    var out = [];
    cells.forEach(function (x, i) { if (x.owner < 0 && !isLocked(i)) out.push(i); });
    return out;
  }
  function teamCells(t) { return cells.filter(function (x) { return x.owner === t; }).length; }
  function teamScore(t) { return teamCells(t) * 100 + (bonus[t] || 0); }
  function coordName(i) { return "ABCDEF"[Math.floor(i / N)] + (i % N + 1); }

  function checkCornerUnlock() {
    if (cornerUnlocked) return false;
    var total = N * N, filled = filledCount();
    var innerFull = cells.every(function (x, i) { return isCorner(i) || x.owner >= 0; });
    if (filled / total >= 0.5 || innerFull) { cornerUnlocked = true; return true; }
    return false;
  }

  function snapshot() {
    return JSON.stringify({
      cells: cells, bonus: bonus, fever: fever, cornerUnlocked: cornerUnlocked,
      pendingCell: pendingCell, awaitingTeam: awaitingTeam,
      currentMission: currentMission, missionDrawn: missionDrawn
    });
  }
  function restore(snap) {
    var s = JSON.parse(snap);
    cells = s.cells; bonus = s.bonus; fever = s.fever;
    cornerUnlocked = s.cornerUnlocked;
    pendingCell = s.pendingCell; awaitingTeam = s.awaitingTeam;
    currentMission = s.currentMission; missionDrawn = s.missionDrawn;
    justPlaced = -1;
  }

  function newGame() {
    N = cfg.board;
    cells = [];
    for (var i = 0; i < N * N; i++) cells.push({ owner: -1, star: false, shield: false, feverMark: false });
    var pool = [];
    cells.forEach(function (x, i) { if (!isCorner(i)) pool.push(i); });
    for (var k = pool.length - 1; k > 0; k--) {
      var j = Math.floor(Math.random() * (k + 1));
      var tmp = pool[k]; pool[k] = pool[j]; pool[j] = tmp;
    }
    pool.slice(0, STAR_COUNT[N]).forEach(function (i) { cells[i].star = true; });
    bonus = []; fever = [];
    for (var t = 0; t < cfg.teamCount; t++) { bonus.push(0); fever.push(false); }
    cornerUnlocked = false;
    pendingCell = -1; awaitingTeam = -1;
    currentMission = ""; missionDrawn = false;
    undoStack = [];
    if (rouletteTimer) { clearInterval(rouletteTimer); rouletteTimer = null; }
    // 보드만 세팅하고 출발 전에는 일시정지 상태로 둔다(입력·타이머 차단).
    // 실제 출발은 activateGame()에서만 일어난다.
    started = true; finished = false; paused = true;
    remainSec = cfg.minutes * 60;
    endAt = 0;
    lastTickSec = -1; justPlaced = -1; rouletteCell = -1; lastCount8Sec = null;
    startTick();
    render();
  }
  function activateGame() {
    startPending = false;
    if (finished) return;
    paused = false;
    endAt = Date.now() + remainSec * 1000;
    startTick();
    render();
  }
  // 대결 시작: 준비 TTS -> 시작 TTS -> 출발 휘슬 -> 입력/타이머 출발.
  // waitStartVoice로 시작 음성이 끝난 뒤 휘슬과 출발이 이어진다.
  // 꺼진 항목은 start-sequence가 대기를 생략하고, 전부 꺼짐이거나
  // soundOn이 false면 깨우기 없이 즉시 activateGame()으로 출발한다.
  function startBattle() {
    if (startPending) return; // 연타: 진행 중인 시퀀스를 다시 걸지 않는다
    newGame();
    if (!startSeq) { activateGame(); return; }
    startPending = true;
    render();
    startSeq.run({
      delay: 1.0,
      appId: SOUND_APP_ID,
      soundDefaults: SOUND_DEFAULTS,
      startWhistle: true,
      waitStartVoice: true,
      onStart: activateGame
    });
  }

  /* ---------- 타이머 ---------- */
  function fmt(sec) {
    sec = Math.max(0, Math.ceil(sec));
    return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
  }
  function startTick() {
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(function () {
      if (!started || finished || paused) return;
      remainSec = Math.max(0, (endAt - Date.now()) / 1000);
      var whole = Math.ceil(remainSec);
      speakCount8(remainSec);
      if (whole <= 10 && whole > 0 && whole !== lastTickSec) { lastTickSec = whole; tone(1500, 80, 0.08); }
      renderTimer();
      if (remainSec <= 0) finishGame("시간 종료!");
    }, 200);
  }
  function renderTimer() {
    var el = $("timerText");
    el.textContent = fmt(remainSec);
    el.classList.toggle("urgent", started && !finished && remainSec <= 30);
    el.classList.toggle("paused", paused);
    $("pauseBtn").textContent = startPending ? "중지" : paused ? "계속" : "일시정지";
  }

  /* ---------- 렌더 ---------- */
  function render() {
    renderTimer();
    renderTeams();
    renderBoard();
    renderBottom();
  }
  function winEnabled() {
    if (!started || finished || paused || startPending || rouletteTimer) return false;
    if (cfg.pick === "post") return awaitingTeam < 0;
    return pendingCell >= 0;
  }
  function renderTeams() {
    var scores = [];
    for (var t = 0; t < cfg.teamCount; t++) scores.push(teamScore(t));
    var max = Math.max.apply(null, scores.concat([0]));
    var leftCount = Math.ceil(cfg.teamCount / 2);
    [["leftTeams", 0, leftCount], ["rightTeams", leftCount, cfg.teamCount]].forEach(function (part) {
      var box = $(part[0]);
      box.innerHTML = "";
      for (var t = part[1]; t < part[2]; t++) {
        (function (t) {
          var card = document.createElement("div");
          card.className = "team-card" + (max > 0 && scores[t] === max ? " leader" : "");
          var head = document.createElement("div");
          head.className = "team-head";
          head.innerHTML = '<span class="team-dot" style="background:' + TEAMS[t].color + '"></span>' +
            (t + 1) + "팀 " + TEAMS[t].name + (max > 0 && scores[t] === max ? " 👑" : "") +
            (fever[t] ? " 🔥" : "");
          var stats = document.createElement("div");
          stats.className = "team-stats";
          stats.innerHTML = "칸 <b>" + teamCells(t) + "</b> · <b>" + scores[t] + "점</b>";
          var btn = document.createElement("button");
          btn.type = "button";
          btn.className = "win-btn";
          btn.textContent = (t + 1) + "팀 승";
          btn.style.background = TEAMS[t].color;
          if (t === 1 || t === 3 || t === 9) btn.style.color = "#1c2536";
          btn.disabled = !winEnabled();
          btn.addEventListener("click", function () { teamWin(t); });
          card.appendChild(head); card.appendChild(stats); card.appendChild(btn);
          box.appendChild(card);
        })(t);
      }
    });
  }
  function renderBoard() {
    var wrap = $("boardWrap");
    var size = Math.floor(Math.min(560, 600) / (N + 0.45));
    var grid = document.createElement("div");
    grid.className = "board-grid";
    grid.style.gridTemplateColumns = "30px repeat(" + N + ", " + size + "px)";
    grid.style.gridTemplateRows = "30px repeat(" + N + ", " + size + "px)";
    grid.appendChild(document.createElement("div"));
    for (var c = 0; c < N; c++) {
      var ch = document.createElement("div");
      ch.className = "coord"; ch.textContent = c + 1;
      grid.appendChild(ch);
    }
    for (var r = 0; r < N; r++) {
      var rh = document.createElement("div");
      rh.className = "coord"; rh.textContent = "ABCDEF"[r];
      grid.appendChild(rh);
      for (var c2 = 0; c2 < N; c2++) {
        (function (i) {
          var cell = cells[i];
          var el = document.createElement("div");
          el.className = "cell" + (cell.owner < 0 ? " empty" : "") +
            (isLocked(i) ? " locked" : "") +
            (i === pendingCell ? " pending" : "") +
            (i === rouletteCell ? " roulette" : "") +
            (i === justPlaced ? " just" : "");
          if (cell.owner >= 0) {
            var stone = document.createElement("div");
            stone.className = "stone";
            stone.style.background = TEAMS[cell.owner].color;
            stone.textContent = cell.shield ? "🛡️" : (cell.feverMark ? "🔥" : "");
            el.appendChild(stone);
          } else if (isLocked(i)) {
            el.innerHTML = '<span class="mark">🔒</span>';
          } else if (cell.star) {
            el.innerHTML = '<span class="mark star">★</span>';
          }
          el.addEventListener("click", function () { cellClick(i); });
          grid.appendChild(el);
        })(idx(r, c2));
      }
    }
    wrap.innerHTML = "";
    wrap.appendChild(grid);
  }
  function renderBottom() {
    var drawBtn = $("drawBtn");
    var label = cfg.pick === "random" ? "🎲 칸 뽑기" : "🥋 미션 뽑기";
    if (cfg.pick === "random" && cfg.missionOn) label = "🥋 미션·칸 뽑기";
    drawBtn.textContent = label + " (Space)";
    drawBtn.disabled = !started || finished || paused || startPending || !!rouletteTimer ||
      (cfg.pick === "random" && pendingCell >= 0) || awaitingTeam >= 0;
    $("drawGameBtn").disabled = !started || finished || paused || startPending;
    $("undoBtn").disabled = !undoStack.length || finished;
    $("missionToggleBtn").textContent = "미션 카드 " + (cfg.missionOn ? "ON" : "OFF");
    var badge = $("missionBadge");
    if (currentMission) {
      badge.style.display = "";
      badge.textContent = "🥋 " + currentMission;
    } else badge.style.display = "none";
    var hint = "";
    if (startPending) hint = "준비 중…";
    else if (!started) hint = "설정에서 경기를 시작하세요";
    else if (finished) hint = "경기가 끝났어요";
    else if (paused) hint = "일시정지 중이에요 (P)";
    else if (awaitingTeam >= 0) hint = (awaitingTeam + 1) + "팀 " + TEAMS[awaitingTeam].name + "팀, 돌을 놓을 빈 칸을 눌러 주세요!";
    else if (pendingCell >= 0) hint = coordName(pendingCell) + " 칸이 걸렸어요! 이긴 팀 버튼을 눌러 주세요";
    else if (cfg.pick === "pre") hint = "다음 판에 걸릴 빈 칸을 먼저 눌러 선택하세요";
    else if (cfg.pick === "post") hint = cfg.missionOn && !missionDrawn ? "미션을 뽑고 경기를 진행하세요" : "이긴 팀 버튼을 누른 뒤 빈 칸을 선택하세요";
    else hint = "칸 뽑기를 눌러 다음 칸을 정하세요";
    if (started && !finished && !startPending && !cornerUnlocked) hint += " · 🔒 모서리는 절반 이상 차면 열려요";
    $("hintText").textContent = hint;
  }

  /* ---------- 진행 ---------- */
  function drawMission() {
    if (!cfg.missions.length) return "";
    var m = cfg.missions[Math.floor(Math.random() * cfg.missions.length)];
    currentMission = m;
    missionDrawn = true;
    return m;
  }
  function showMissionModal(after, coordIdx) {
    var coord = (typeof coordIdx === "number" && coordIdx >= 0) ? coordIdx : pendingCell;
    var len = currentMission.length;
    var fs = len <= 10 ? 96 : len <= 16 ? 86 : len <= 24 ? 76 : 72;
    var title = coord >= 0 ? "🎯 " + coordName(coord) + " 칸 도전!" : "🥋 미션 카드";
    showModal(title, '<div class="mission-big" style="font-size:' + fs + 'px">' + esc(currentMission) + "</div>",
      [{ label: "닫기 / 경기 시작", primary: true, fn: after }], { boxClass: "mission-card-box" });
    speak(currentMission);
  }
  function roulette(after) {
    var pool = emptyPlayable();
    if (!pool.length) { showToast("놓을 수 있는 빈 칸이 없어요"); return; }
    var steps = 0, total = 14 + Math.floor(Math.random() * 6);
    tone(880, 70, 0.07);
    rouletteTimer = setInterval(function () {
      rouletteCell = pool[Math.floor(Math.random() * pool.length)];
      tone(1200, 40, 0.05);
      renderBoard();
      steps++;
      if (steps >= total) {
        clearInterval(rouletteTimer);
        rouletteTimer = null;
        pendingCell = rouletteCell;
        rouletteCell = -1;
        tone(1560, 140, 0.1); tone(2090, 180, 0.1, 130);
        showToast("🎲 " + coordName(pendingCell) + " 칸이 걸렸어요!");
        render();
        if (after) after(pendingCell);
      }
    }, 90);
    renderBottom();
  }
  function drawAction() {
    if (!started || finished || paused || startPending || rouletteTimer || awaitingTeam >= 0) return;
    if (cfg.pick === "random" && pendingCell >= 0) return;
    if (cfg.pick === "random") {
      if (cfg.missionOn && !missionDrawn) {
        drawMission();
        renderBottom();
        roulette(function (cellIdx) { showMissionModal(null, cellIdx); });
      } else roulette();
      return;
    }
    if (cfg.missionOn && !missionDrawn) {
      drawMission();
      renderBottom();
      showMissionModal(null);
      return;
    }
    else if (cfg.missionOn) { drawMission(); renderBottom(); showMissionModal(null); }
    else showToast(cfg.pick === "pre" ? "빈 칸을 눌러 선택하세요" : "이긴 팀 버튼을 눌러 주세요");
  }
  function cellClick(i) {
    if (!started || finished || paused || startPending || rouletteTimer) return;
    if (cells[i].owner >= 0) return;
    if (isLocked(i)) { showToast("🔒 모서리 칸은 아직 잠겨 있어요"); return; }
    if (cfg.pick === "post") {
      if (awaitingTeam < 0) { showToast("먼저 이긴 팀 버튼을 눌러 주세요"); return; }
      placeStone(awaitingTeam, i);
      return;
    }
    if (cfg.pick === "pre") {
      pendingCell = i;
      tone(1040, 70, 0.07);
      render();
      return;
    }
    showToast("🎲 칸 뽑기로 정해 주세요");
  }
  function teamWin(t) {
    if (!winEnabled()) return;
    if (cfg.pick === "post") {
      awaitingTeam = t;
      tone(1040, 80, 0.08);
      render();
      return;
    }
    placeStone(t, pendingCell);
  }
  function flipsFor(t, i) {
    var r = Math.floor(i / N), c = i % N, out = [];
    for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      var line = [], rr = r + dr, cc = c + dc;
      while (rr >= 0 && rr < N && cc >= 0 && cc < N) {
        var cell = cells[idx(rr, cc)];
        if (cell.owner < 0) { line = []; break; }
        if (cell.owner === t) break;
        if (cell.shield) { line = []; break; }
        line.push(idx(rr, cc));
        rr += dr; cc += dc;
      }
      if (rr < 0 || rr >= N || cc < 0 || cc >= N) line = [];
      else if (cells[idx(rr, cc)].owner !== t) line = [];
      out = out.concat(line);
    }
    return out;
  }
  function placeStone(t, i) {
    if (i < 0 || cells[i].owner >= 0 || isLocked(i)) return;
    undoStack.push(snapshot());
    if (undoStack.length > 100) undoStack.shift();
    var wasStar = cells[i].star === true;
    cells[i].owner = t;
    cells[i].star = false;
    if (fever[t]) {
      fever[t] = false;
      bonus[t] += 100;
      cells[i].feverMark = true;
      showToast("🔥 피버 타임! " + (t + 1) + "팀 칸 점수 2배 (+200점)");
    }
    var flips = flipsFor(t, i);
    flips.forEach(function (f) {
      if (cells[f].star) { wasStar = true; cells[f].star = false; }
      cells[f].owner = t; cells[f].feverMark = false;
    });
    justPlaced = i;
    pendingCell = -1; awaitingTeam = -1;
    currentMission = ""; missionDrawn = false;
    tone(660, 110, 0.11);
    if (flips.length) { tone(880, 110, 0.1, 90); tone(1320, 150, 0.1, 180); }
    var unlockedNow = checkCornerUnlock();
    render();
    var after = function () {
      if (unlockedNow) showToast("🔓 모서리 칸이 열렸어요!");
      if (filledCount() >= N * N) finishGame("보드가 가득 찼어요!");
      else render();
    };
    if (wasStar) starEffect(t, i, after);
    else after();
  }
  function starEffect(t, i, after) {
    var effects = ["fever", "bomb", "bonus", "shield"];
    var kind = effects[Math.floor(Math.random() * effects.length)];
    var title = "", body = "";
    if (kind === "fever") {
      fever[t] = true;
      title = "🔥 피버 타임!";
      body = (t + 1) + "팀의 다음 칸 점수가 2배(200점)가 돼요!";
    } else if (kind === "bonus") {
      bonus[t] += 100;
      title = "🎁 보너스!";
      body = (t + 1) + "팀 +100점!";
    } else if (kind === "shield") {
      cells[i].shield = true;
      title = "🛡️ 철벽!";
      body = coordName(i) + " 칸은 상대에게 뒤집히지 않아요!";
    } else {
      var r = Math.floor(i / N), c = i % N, targets = [];
      [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(function (d) {
        var rr = r + d[0], cc = c + d[1];
        if (rr < 0 || rr >= N || cc < 0 || cc >= N) return;
        var cell = cells[idx(rr, cc)];
        if (cell.owner >= 0 && cell.owner !== t && !cell.shield) targets.push(idx(rr, cc));
      });
      title = "💣 폭탄!";
      if (targets.length) {
        var victim = targets[Math.floor(Math.random() * targets.length)];
        body = coordName(victim) + " 칸의 상대 돌이 사라졌어요!";
        cells[victim].owner = -1;
        cells[victim].feverMark = false;
      } else {
        bonus[t] += 100;
        body = "제거할 상대 돌이 없어서 +100점!";
      }
    }
    tone(1560, 130, 0.11); tone(2090, 130, 0.11, 120); tone(2630, 200, 0.11, 240);
    render();
    showModal("★ 깜짝 효과 · " + title, esc(body), [{ label: "확인", primary: true, fn: after }], { boxClass: "star-box" });
    speak(title.replace(/[^가-힣 ]/g, ""));
  }
  function finishGame(reason) {
    if (finished) return;
    cancelStartSequence(); // 승부/시간 종료/보드 완료: 남은 시작 시퀀스 취소
    finished = true;
    paused = false;
    if (rouletteTimer) { clearInterval(rouletteTimer); rouletteTimer = null; }
    // 종료 휘슬 토글 게이트(홈 소리 끔 포함)는 공용 헬퍼가 판단한다.
    if (window.SoundToggles && typeof SoundToggles.playEndWhistle === "function") {
      SoundToggles.playEndWhistle(SOUND_APP_ID, SOUND_DEFAULTS);
    } else if (soundGate("endWhistle") && soundOn && window.FxSound && FxSound.longAlarm) FxSound.longAlarm();
    render();
    var ranking = [];
    for (var t = 0; t < cfg.teamCount; t++) ranking.push(t);
    ranking.sort(function (a, b) { return teamScore(b) - teamScore(a) || teamCells(b) - teamCells(a); });
    var top = teamScore(ranking[0]);
    var winners = ranking.filter(function (t) { return teamScore(t) === top; });
    var title = winners.length > 1
      ? "🤝 공동 우승!"
      : "👑 " + (winners[0] + 1) + "팀 " + TEAMS[winners[0]].name + "팀 우승!";
    var rows = ranking.map(function (t, i) {
      return "<tr><td>" + (i + 1) + "위</td><td><span class=\"dot\" style=\"background:" + TEAMS[t].color +
        "\"></span>" + (t + 1) + "팀 " + TEAMS[t].name + "</td><td>" + teamCells(t) + "칸</td><td>" +
        teamScore(t) + "점</td></tr>";
    }).join("");
    showModal(title, esc(reason) + '<table class="rank-table">' + rows + "</table>", [
      { label: "같은 설정으로 다시 하기", primary: true, fn: function () { startBattle(); } },
      { label: "설정", fn: function () { openSettings(); } }
    ]);
  }

  /* ---------- 모달 ---------- */
  function showModal(title, bodyHtml, buttons, opts) {
    modalOpen = true;
    $("modalBox").className = "modal-box" + (opts && opts.boxClass ? " " + opts.boxClass : "");
    $("modalTitle").textContent = title;
    $("modalBody").innerHTML = bodyHtml;
    var box = $("modalBtns");
    box.innerHTML = "";
    (buttons || [{ label: "확인", primary: true }]).forEach(function (b) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ctrl-btn" + (b.primary ? " primary" : "");
      btn.textContent = b.label;
      btn.addEventListener("click", function () {
        $("modalBackdrop").style.display = "none";
        modalOpen = false;
        if (b.fn) b.fn();
      });
      box.appendChild(btn);
    });
    $("modalBackdrop").style.display = "flex";
  }

  /* ---------- 설정 ---------- */
  function syncSettings() {
    var teamRow = $("teamRow");
    teamRow.innerHTML = "";
    for (var t = 2; t <= 10; t++) {
      (function (t) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "ctrl-btn opt" + (cfg.teamCount === t ? " selected" : "");
        b.textContent = t + "팀";
        b.addEventListener("click", function () { cfg.teamCount = t; save(); syncSettings(); });
        teamRow.appendChild(b);
      })(t);
    }
    document.querySelectorAll("#boardRow .opt").forEach(function (b) {
      b.classList.toggle("selected", Number(b.dataset.board) === cfg.board);
    });
    document.querySelectorAll("#timeRow .opt").forEach(function (b) {
      b.classList.toggle("selected", Number(b.dataset.min) === cfg.minutes);
    });
    document.querySelectorAll("#pickRow .opt").forEach(function (b) {
      b.classList.toggle("selected", b.dataset.pick === cfg.pick);
    });
    $("missionOnBtn").classList.toggle("selected", cfg.missionOn);
    $("missionOffBtn").classList.toggle("selected", !cfg.missionOn);
    $("settingsCloseBtn").disabled = !started;
  }
  function openSettings() {
    cancelStartSequence(); // 설정으로 빠지면 준비 시퀀스 중지(타이머가 모달 뒤에서 출발 방지)
    syncSettings();
    $("settingsBackdrop").style.display = "flex";
    modalOpen = true;
  }
  function closeSettings() {
    $("settingsBackdrop").style.display = "none";
    modalOpen = false;
  }
  document.querySelectorAll("#boardRow .opt").forEach(function (b) {
    b.addEventListener("click", function () { cfg.board = Number(b.dataset.board); save(); syncSettings(); });
  });
  document.querySelectorAll("#timeRow .opt").forEach(function (b) {
    b.addEventListener("click", function () {
      cfg.minutes = Number(b.dataset.min);
      $("customMin").value = "";
      save(); syncSettings();
    });
  });
  $("customMin").addEventListener("change", function () {
    var v = Math.round(Number(this.value));
    if (v >= 1 && v <= 60) { cfg.minutes = v; save(); syncSettings(); }
  });
  document.querySelectorAll("#pickRow .opt").forEach(function (b) {
    b.addEventListener("click", function () { cfg.pick = b.dataset.pick; save(); syncSettings(); });
  });
  $("missionOnBtn").addEventListener("click", function () { cfg.missionOn = true; save(); syncSettings(); renderBottom(); });
  $("missionOffBtn").addEventListener("click", function () { cfg.missionOn = false; save(); syncSettings(); renderBottom(); });
  $("settingsCloseBtn").addEventListener("click", closeSettings);
  $("startGameBtn").addEventListener("click", function () { closeSettings(); startBattle(); });
  $("settingsBtn").addEventListener("click", openSettings);

  /* ---------- 미션 목록 ---------- */
  function renderMissionList() {
    var list = $("missionList");
    list.innerHTML = "";
    cfg.missions.forEach(function (m, i) {
      var row = document.createElement("div");
      row.className = "mission-item";
      var span = document.createElement("span");
      span.textContent = m;
      var del = document.createElement("button");
      del.type = "button"; del.textContent = "✕";
      del.addEventListener("click", function () {
        if (cfg.missions.length <= 1) { showToast("미션 카드는 최소 1개가 필요해요"); return; }
        cfg.missions.splice(i, 1);
        save(); renderMissionList();
      });
      row.appendChild(span); row.appendChild(del);
      list.appendChild(row);
    });
  }
  function openMissions() { renderMissionList(); $("missionBackdrop").style.display = "flex"; modalOpen = true; }
  $("missionListBtn").addEventListener("click", openMissions);
  $("missionEditBtn").addEventListener("click", openMissions);
  $("missionCloseBtn").addEventListener("click", function () {
    $("missionBackdrop").style.display = "none";
    modalOpen = $("settingsBackdrop").style.display !== "none";
  });
  $("addMissionBtn").addEventListener("click", function () {
    var v = $("newMission").value.trim();
    if (!v) { showToast("미션을 입력해 주세요"); return; }
    cfg.missions.push(v);
    $("newMission").value = "";
    save(); renderMissionList();
  });
  $("newMission").addEventListener("keydown", function (e) { if (e.key === "Enter") $("addMissionBtn").click(); });
  $("resetMissionBtn").addEventListener("click", function () {
    cfg.missions = DEFAULT_MISSIONS.slice();
    save(); renderMissionList();
    showToast("미션 카드를 기본값으로 복원했어요");
  });

  /* ---------- 상단·하단 버튼 ---------- */
  $("homeBtn").addEventListener("click", function () {
    cancelStartSequence(); // 나가기: 대기/TTS 취소 후 이동
    location.href = "../../index.html";
  });
  $("pauseBtn").addEventListener("click", togglePause);
  function togglePause() {
    if (startPending) { cancelStartSequence(); return; } // 중지
    if (!started || finished) return;
    paused = !paused;
    if (paused) remainSec = Math.max(0, (endAt - Date.now()) / 1000);
    else endAt = Date.now() + remainSec * 1000;
    render();
  }
  $("plusMinBtn").addEventListener("click", function () {
    if (!started || finished || startPending) return;
    remainSec += 60;
    if (!paused) endAt += 60000;
    showToast("⏰ 1분 연장했어요");
    renderTimer();
  });
  $("undoBtn").addEventListener("click", undo);
  function undo() {
    if (!undoStack.length || finished || rouletteTimer) return;
    restore(undoStack.pop());
    tone(520, 90, 0.08);
    showToast("실행 취소했어요");
    render();
  }
  $("missionToggleBtn").addEventListener("click", function () {
    cfg.missionOn = !cfg.missionOn;
    if (!cfg.missionOn) { currentMission = ""; missionDrawn = false; }
    save(); renderBottom();
  });
  $("drawBtn").addEventListener("click", drawAction);
  $("drawGameBtn").addEventListener("click", function () {
    if (!started || finished || paused || startPending) return;
    if (rouletteTimer) { clearInterval(rouletteTimer); rouletteTimer = null; rouletteCell = -1; }
    pendingCell = -1; awaitingTeam = -1;
    currentMission = ""; missionDrawn = false;
    showToast("무승부! 다음 판으로 넘어가요");
    render();
  });
  $("missionBadge").addEventListener("click", function () {
    if (currentMission) showMissionModal(null);
  });

  document.addEventListener("keydown", function (e) {
    var tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (modalOpen) {
      if ((e.code === "Space" || e.key === "Enter") && $("modalBackdrop").style.display !== "none") {
        e.preventDefault();
        var primary = $("modalBtns").querySelector(".primary") || $("modalBtns").querySelector("button");
        if (primary) primary.click();
      }
      return;
    }
    if (e.code === "Space") { e.preventDefault(); drawAction(); return; }
    if (e.key >= "1" && e.key <= "9") { var t = Number(e.key) - 1; if (t < cfg.teamCount) teamWin(t); return; }
    if (e.key === "0") { if (cfg.teamCount >= 10) teamWin(9); return; }
    if (e.key === "z" || e.key === "Z") undo();
    if (e.key === "p" || e.key === "P") togglePause();
  });
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) return;
    if (startPending) { cancelStartSequence(); return; }
    if (started && !finished && !paused) togglePause();
  });
  // 강제 복구: start-sequence 자체 취소에 더해 앱 상태(startPending)도 정리해
  // 늦은 onStart로 타이머·입력이 출발하지 않게 한다.
  window.addEventListener("message", function (e) {
    var d = e && e.data;
    if (d === "FORCE_CLEANUP" || (d && typeof d === "object" && d.type === "FORCE_CLEANUP")) cancelStartSequence();
  });
  window.addEventListener("FORCE_CLEANUP", cancelStartSequence);

  if ("serviceWorker" in navigator) {
    addEventListener("load", function () { navigator.serviceWorker.register("../../sw.js").catch(function () {}); });
  }
  fitStage();
  newGame();
  paused = true;
  render();
  openSettings();
})();
