(function () {
  "use strict";
  var HOME_KEY = "ifirst_playroom_home_v1";
  var KEY = "ifirst_card_match_v1";
  var SETS = [
    { id: "terms", name: "태권도 용어", items: [
      "차렷", "경례", "도복", "품새", "겨루기",
      "격파", "띠", "사범님", "기합", "태극",
      "준비", "바로"
    ]},
    { id: "motions", name: "태권도 동작", items: [
      "앞차기", "돌려차기", "옆차기", "뒤차기", "막기",
      "지르기", "서기", "뛰기", "돌기", "앉기",
      "손날", "주먹"
    ]},
    { id: "animal-food", name: "동물·음식", items: [
      "사자", "토끼", "판다", "펭귄", "사과",
      "바나나", "포도", "수박", "피자", "햄버거",
      "아이스크림", "딸기"
    ]}
  ];
  var GRADES = ["S", "A", "B", "C", "D"];

  var soundOn = true, tvPad = false;
  try {
    var home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  var cfg = {
    mode: "coop", cards: 20, preview: 5, hold: 2, pos: "center",
    setId: "terms", scoreMode: "combo",
    customSets: [],
    rewards: { S: "👑 전설의 기억왕!", A: "🔥 환상의 기억력!", B: "⭐ 기억 에이스!", C: "👏 잘했어요!", D: "💪 다음엔 더 잘할 수 있어요!" }
  };
  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (saved && typeof saved === "object") {
      if (["coop", "turn", "split"].indexOf(saved.mode) >= 0) cfg.mode = saved.mode;
      if ([12, 16, 20].indexOf(saved.cards) >= 0) cfg.cards = saved.cards;
      if ([0, 3, 5, 10, 15].indexOf(saved.preview) >= 0) cfg.preview = saved.preview;
      if ([1, 2, 3].indexOf(saved.hold) >= 0) cfg.hold = saved.hold;
      if (saved.pos === "center" || saved.pos === "bottom") cfg.pos = saved.pos;
      if (saved.scoreMode === "combo" || saved.scoreMode === "flat") cfg.scoreMode = saved.scoreMode;
      if (Array.isArray(saved.customSets)) {
        cfg.customSets = saved.customSets.filter(function (s) {
          return s && s.id && s.name && Array.isArray(s.items) && s.items.length >= 10;
        }).slice(0, 10);
      }
      if (saved.setId) cfg.setId = String(saved.setId);
      if (saved.rewards) GRADES.forEach(function (g) {
        if (typeof saved.rewards[g] === "string" && saved.rewards[g].trim()) cfg.rewards[g] = saved.rewards[g];
      });
    }
  } catch (e) {}

  /* 소리 토글: 기본값=기존 동작 (공용 assets/sound-toggles.js) */
  var SOUND_APP_ID = "card-match";
  var SOUND_DEFAULTS = { readyVoice: false, startVoice: false, startWhistle: false, endWhistle: true };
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
  function speakToggleVoice(key, text) {
    if (!soundToggleOn(key) || !("speechSynthesis" in window)) return;
    try {
      var u = new SpeechSynthesisUtterance(text);
      u.lang = "ko-KR"; u.rate = 1.0; u.volume = 1.0;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }
  function mountSoundToggles() {
    if (window.SoundToggles) SoundToggles.mount(SOUND_APP_ID, { timer: false, defaults: SOUND_DEFAULTS, container: document.getElementById("soundToggleMount") });
  }
  function $(id) { return document.getElementById(id); }
  var viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  stage.appendChild(toastEl);
  stage.appendChild($("modalBackdrop"));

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
    showToast._t = setTimeout(function () { toastEl.classList.remove("show"); }, 2100);
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} }
  function tone(freq, dur, vol, delay) { if (soundOn && window.FxSound) FxSound.tone(freq, dur, delay || 0, vol || 0.1); }
  function esc(s) { return String(s).replace(/[&<>\"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function allSets() {
    return SETS.concat(cfg.customSets.map(function (s) {
      return { id: s.id, name: s.name, items: s.items.slice(), custom: true };
    }));
  }
  function currentSet() {
    var sets = allSets();
    for (var i = 0; i < sets.length; i++) if (sets[i].id === cfg.setId) return sets[i];
    return sets[0];
  }

  /* ---------- 설정 화면 ---------- */
  function markRow(rowId, attr, value) {
    document.querySelectorAll("#" + rowId + " [data-" + attr + "]").forEach(function (b) {
      b.classList.toggle("selected", String(b.dataset[attr]) === String(value));
    });
  }
  function buildSetRow() {
    var row = $("setRow");
    row.innerHTML = "";
    allSets().forEach(function (s) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ctrl-btn opt" + (s.id === cfg.setId ? " selected" : "");
      b.textContent = s.name;
      b.addEventListener("click", function () {
        cfg.setId = s.id; save(); buildSetRow(); syncCustomBox();
      });
      row.appendChild(b);
    });
  }
  function syncCustomBox() {
    var set = currentSet();
    var isCustom = Boolean(set.custom);
    $("deleteSetBtn").disabled = !isCustom;
    if (isCustom) {
      $("customName").value = set.name;
      $("customItems").value = set.items.join("\n");
    }
  }
  function buildRewards() {
    var grid = $("rewardGrid");
    grid.innerHTML = "";
    GRADES.forEach(function (g) {
      var row = document.createElement("div");
      row.className = "reward-row";
      var badge = document.createElement("div");
      badge.className = "reward-grade";
      badge.textContent = g;
      var input = document.createElement("input");
      input.type = "text";
      input.maxLength = 40;
      input.value = cfg.rewards[g];
      input.setAttribute("aria-label", g + "등급 보상 문구");
      input.addEventListener("input", function () { cfg.rewards[g] = input.value; save(); });
      row.appendChild(badge); row.appendChild(input);
      grid.appendChild(row);
    });
  }
  function syncSetup() {
    markRow("modeRow", "mode", cfg.mode);
    markRow("cardRow", "cards", cfg.cards);
    markRow("previewRow", "preview", cfg.preview);
    markRow("holdRow", "hold", cfg.hold);
    markRow("posRow", "pos", cfg.pos);
    markRow("posRow", "score", cfg.scoreMode);
    buildSetRow();
    syncCustomBox();
  }
  function bindRow(rowId, attr, apply) {
    document.querySelectorAll("#" + rowId + " [data-" + attr + "]").forEach(function (b) {
      b.addEventListener("click", function () { apply(b.dataset[attr]); save(); syncSetup(); });
    });
  }
  bindRow("modeRow", "mode", function (v) { cfg.mode = v; });
  bindRow("cardRow", "cards", function (v) { cfg.cards = Number(v); });
  bindRow("previewRow", "preview", function (v) { cfg.preview = Number(v); });
  bindRow("holdRow", "hold", function (v) { cfg.hold = Number(v); });
  bindRow("posRow", "pos", function (v) { cfg.pos = v; });
  bindRow("posRow", "score", function (v) { cfg.scoreMode = v; });

  $("saveSetBtn").addEventListener("click", function () {
    var name = $("customName").value.trim();
    var items = $("customItems").value.split("\n").map(function (s) { return s.trim(); }).filter(Boolean);
    items = items.filter(function (v, i) { return items.indexOf(v) === i; });
    if (!name) { showToast("세트 이름을 입력해 주세요"); return; }
    if (items.length < 10) { showToast("단어를 10개 이상 입력해 주세요 (지금 " + items.length + "개)"); return; }
    var set = currentSet();
    if (set.custom) {
      cfg.customSets.forEach(function (s) { if (s.id === set.id) { s.name = name; s.items = items.slice(0, 20); } });
      showToast("세트를 수정했어요");
    } else {
      var id = "custom-" + Date.now();
      cfg.customSets.push({ id: id, name: name, items: items.slice(0, 20) });
      cfg.setId = id;
      showToast("내 세트를 저장했어요");
    }
    save(); syncSetup();
  });
  $("deleteSetBtn").addEventListener("click", function () {
    var set = currentSet();
    if (!set.custom) return;
    cfg.customSets = cfg.customSets.filter(function (s) { return s.id !== set.id; });
    cfg.setId = SETS[0].id;
    $("customName").value = ""; $("customItems").value = "";
    save(); syncSetup();
    showToast("세트를 삭제했어요");
  });

  /* ---------- 진행 화면 ---------- */
  var boards = [];        // 보드 상태 배열 (협동/차례 1개, 동시 2개)
  var turnTeam = 0;       // 차례 모드 현재 팀 (0 청, 1 홍)
  var teamScores = [0, 0];
  var teamFound = [0, 0];
  var startedAt = 0, elapsedTimer = null, previewTimer = null, playing = false, finished = false;
  var pairsTotal = 10;

  function fmtTime(sec) {
    var m = Math.floor(sec / 60), s = Math.floor(sec % 60);
    return m + ":" + (s < 10 ? "0" : "") + s;
  }
  function elapsedSec() { return startedAt ? (Date.now() - startedAt) / 1000 : 0; }

  function gridCols() { return cfg.cards === 20 ? 5 : 4; }
  function adjacentPairs(deck, cols) {
    var n = 0;
    for (var i = 0; i < deck.length; i++) {
      if (i % cols !== cols - 1 && i + 1 < deck.length && deck[i].pair === deck[i + 1].pair) n++;
      if (i + cols < deck.length && deck[i].pair === deck[i + cols].pair) n++;
    }
    return n;
  }
  function shuffleNoAdjacent(deck) {
    var cols = gridCols(), best = null, bestScore = Infinity;
    for (var attempt = 0; attempt < 50; attempt++) {
      var cand = shuffle(deck);
      var score = adjacentPairs(cand, cols);
      if (score === 0) return cand;
      if (score < bestScore) { bestScore = score; best = cand; }
    }
    // 남은 인접 쌍은 전체 인접 수가 줄어드는 스왑으로 해소
    var result = best.slice();
    for (var iter = 0; iter < 200 && adjacentPairs(result, cols) > 0; iter++) {
      var cur = adjacentPairs(result, cols), improved = false;
      outer:
      for (var i = 0; i < result.length; i++) {
        var partners = [];
        if (i % cols !== cols - 1 && i + 1 < result.length && result[i].pair === result[i + 1].pair) partners.push(i + 1);
        if (i + cols < result.length && result[i].pair === result[i + cols].pair) partners.push(i + cols);
        for (var pi = 0; pi < partners.length; pi++) {
          var j = partners[pi];
          for (var k = 0; k < result.length; k++) {
            if (k === i || k === j) continue;
            var t = result[j]; result[j] = result[k]; result[k] = t;
            if (adjacentPairs(result, cols) < cur) { improved = true; break outer; }
            t = result[j]; result[j] = result[k]; result[k] = t;
          }
        }
      }
      if (!improved) break;
    }
    return result;
  }
  function textUnits(s) {
    // 글자 폭 어림: 한글·이모지 1em, 영문·숫자 0.56em, 공백 0.32em
    var u = 0;
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i);
      if (code === 32) u += 0.32;
      else if (code >= 33 && code <= 126) u += 0.56;
      else if (code >= 0xd800 && code <= 0xdbff) { u += 1; i++; } // 서로게이트 쌍(이모지 등) 1자로
      else u += 1;
    }
    return u;
  }
  function labelFontSize(label) {
    var words = String(label).trim().split(/\s+/);
    var len = Math.max.apply(null, words.map(function (w) { return w.length; }));
    var base = len <= 1 ? 64 : len <= 3 ? 58 : len <= 5 ? 44 : 34;
    if (words.length > 1) base = Math.round(base * 0.9);
    var scale = cfg.cards === 12 ? 1 : cfg.cards === 16 ? 0.88 : 0.8;
    if (cfg.mode === "split") scale *= 0.58;
    var fs = Math.round(base * scale);
    // keep-all이라 단어가 중간에서 끊기지 않도록, 가장 긴 단어가 카드 안쪽 폭에
    // 들어갈 때까지 줄인다 (예: 아이스크림 5자). 줄 수×줄높이가 카드 높이를
    // 넘는 긴 문구도 함께 줄인다.
    var size = cardSize();
    var innerW = size.w - 22; // 테두리 3+3 + 패딩 6+6 + 여유 4
    var innerH = size.h - 18;
    var maxWord = Math.max.apply(null, words.map(textUnits));
    if (maxWord > 0) fs = Math.min(fs, Math.floor(innerW / maxWord));
    while (fs > 8) {
      var lines = 1, lineU = 0;
      for (var i = 0; i < words.length; i++) {
        var wu = textUnits(words[i]);
        if (lineU > 0 && (lineU + 0.32 + wu) * fs > innerW) { lines++; lineU = wu; }
        else lineU += (lineU > 0 ? 0.32 : 0) + wu;
      }
      if (lines * fs * 1.15 <= innerH) break;
      fs--;
    }
    return fs + "px";
  }
  function makeDeck() {
    var set = currentSet();
    var picked = shuffle(set.items).slice(0, pairsTotal);
    var deck = [];
    picked.forEach(function (it, i) {
      deck.push({ pair: i, label: it });
      deck.push({ pair: i, label: it });
    });
    return shuffleNoAdjacent(deck);
  }

  function cardSize() {
    // 보드 영역 높이(약 600px) 안에 들어가도록 카드 크기 계산
    var cols = cfg.cards === 20 ? 5 : 4;
    var rows = cfg.cards / cols;
    if (cfg.mode === "split") {
      var w = Math.floor((560 - (cols - 1) * 11) / cols);
      var h = Math.floor((520 - (rows - 1) * 11) / rows);
      return { cols: cols, w: w, h: h };
    }
    var w2 = cfg.cards === 20 ? 196 : 228;
    // tvPad(위아래 28px씩 추가)일 때는 보드 영역이 578px로 줄어 590px 보드가 넘친다
    var h2 = Math.floor(((tvPad ? 566 : 590) - (rows - 1) * 11) / rows);
    return { cols: cols, w: w2, h: h2 };
  }

  function buildBoard(teamIdx) {
    var size = cardSize();
    var wrap = document.createElement("div");
    wrap.className = "board-wrap";
    if (cfg.mode === "split") {
      var label = document.createElement("div");
      label.className = "board-label " + (teamIdx === 0 ? "blue" : "red");
      label.textContent = teamIdx === 0 ? "🔵 청팀" : "🔴 홍팀";
      wrap.appendChild(label);
    }
    var boardEl = document.createElement("div");
    boardEl.className = "board" + (cfg.mode === "split" ? " split" : "");
    boardEl.style.gridTemplateColumns = "repeat(" + size.cols + ", " + size.w + "px)";
    wrap.appendChild(boardEl);

    var board = {
      team: teamIdx, el: boardEl, cards: [], open: [], lock: true,
      found: 0, combo: 0, maxCombo: 0, misses: 0, done: false
    };
    makeDeck().forEach(function (data, idx) {
      var card = document.createElement("div");
      card.className = "card";
      card.style.width = size.w + "px";
      card.style.height = size.h + "px";
      card.innerHTML =
        '<div class="card-inner">' +
          '<div class="card-face card-back"><div class="num">' + (idx + 1) + "</div></div>" +
          '<div class="card-face card-front"><div class="label" style="font-size:' + labelFontSize(data.label) + '">' + esc(data.label) + "</div></div>" +
        "</div>";
      var entry = { el: card, pair: data.pair, label: data.label, state: "down" };
      card.addEventListener("pointerdown", function (e) {
        e.preventDefault();
        onCardTap(board, entry);
      });
      boardEl.appendChild(card);
      board.cards.push(entry);
    });
    boards.push(board);
    return wrap;
  }

  function chip(text, cls) {
    return '<div class="status-chip ' + (cls || "") + '">' + text + "</div>";
  }
  function renderStatus(previewLeft) {
    var bar = $("statusBar");
    if (previewLeft != null) {
      bar.innerHTML = chip("👀 외워요! " + previewLeft + "초", "preview");
      return;
    }
    var html = "";
    if (cfg.mode === "coop") {
      var b = boards[0];
      html += chip("⭐ 점수 " + teamScores[0]);
      if (b && b.combo >= 2) html += chip("🔥 " + b.combo + "연속!", "combo");
      html += chip("🃏 찾은 짝 " + (b ? b.found : 0) + "/" + pairsTotal);
    } else if (cfg.mode === "turn") {
      html += chip("🔵 청팀 " + teamScores[0] + "점 · " + teamFound[0] + "짝", turnTeam === 0 ? "turn-blue" : "blue");
      html += chip(turnTeam === 0 ? "🔵 청팀 차례" : "🔴 홍팀 차례");
      html += chip("🔴 홍팀 " + teamScores[1] + "점 · " + teamFound[1] + "짝", turnTeam === 1 ? "turn-red" : "red");
      var tb = boards[0];
      if (tb && tb.combo >= 2) html += chip("🔥 " + tb.combo + "연속!", "combo");
    } else {
      html += chip("🔵 청팀 " + teamScores[0] + "점 · " + teamFound[0] + "/" + pairsTotal + "짝", "blue");
      if (boards[0] && boards[0].combo >= 2) html += chip("🔥 청 " + boards[0].combo + "연속!", "combo");
      html += chip("🔴 홍팀 " + teamScores[1] + "점 · " + teamFound[1] + "/" + pairsTotal + "짝", "red");
      if (boards[1] && boards[1].combo >= 2) html += chip("🔥 홍 " + boards[1].combo + "연속!", "combo");
    }
    html += chip("⏱ " + fmtTime(elapsedSec()));
    bar.innerHTML = html;
  }

  function scoreFor(board) {
    return cfg.scoreMode === "flat" ? 10 : board.combo * 10;
  }

  function onCardTap(board, entry) {
    if (!playing || finished || board.lock || board.done) return;
    if (entry.state !== "down") return;
    entry.state = "up";
    entry.el.classList.add("flipped");
    tone(660, 70, 0.07);
    board.open.push(entry);
    if (board.open.length < 2) return;
    board.lock = true;
    var a = board.open[0], b = board.open[1];
    board.open = [];
    if (a.pair === b.pair) {
      setTimeout(function () {
        a.state = b.state = "matched";
        a.el.classList.add("matched"); b.el.classList.add("matched");
        board.found++;
        board.combo++;
        board.maxCombo = Math.max(board.maxCombo, board.combo);
        var team = cfg.mode === "split" ? board.team : (cfg.mode === "turn" ? turnTeam : 0);
        teamScores[team] += scoreFor(board);
        teamFound[team] = cfg.mode === "split" ? board.found : teamFound[team] + 1;
        tone(880, 110, 0.11); tone(1174, 140, 0.11, 90); tone(1568, 180, 0.1, 190);
        if (soundOn && "speechSynthesis" in window && board.combo >= 3) {
          try {
            var u = new SpeechSynthesisUtterance(board.combo + "연속!");
            u.lang = "ko-KR"; u.rate = 1.1;
            window.speechSynthesis.speak(u);
          } catch (e) {}
        }
        board.lock = false;
        renderStatus();
        checkFinish(board);
      }, 380);
    } else {
      board.misses++;
      board.combo = 0;
      a.el.classList.add("wrong"); b.el.classList.add("wrong");
      tone(220, 160, 0.09);
      setTimeout(function () {
        a.state = b.state = "down";
        a.el.classList.remove("flipped", "wrong");
        b.el.classList.remove("flipped", "wrong");
        board.lock = false;
        if (cfg.mode === "turn") turnTeam = 1 - turnTeam;
        renderStatus();
      }, cfg.hold * 1000);
    }
  }

  function gradeOf(board) {
    var eff = pairsTotal / (pairsTotal + board.misses);
    if (eff >= 0.8) return "S";
    if (eff >= 0.65) return "A";
    if (eff >= 0.5) return "B";
    if (eff >= 0.35) return "C";
    return "D";
  }

  function checkFinish(board) {
    if (board.found < pairsTotal) return;
    board.done = true;
    if (cfg.mode === "split" && boards.some(function (x) { return !x.done; })) {
      showToast((board.team === 0 ? "🔵 청팀" : "🔴 홍팀") + " 먼저 완성!");
      return;
    }
    finishGame();
  }

  function showModal(title, bodyHtml, btns) {
    $("modalTitle").textContent = title;
    $("modalBody").innerHTML = bodyHtml;
    var box = $("modalBtns");
    box.innerHTML = "";
    btns.forEach(function (btn) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ctrl-btn" + (btn.primary ? " primary" : "");
      b.textContent = btn.label;
      b.addEventListener("click", function () {
        $("modalBackdrop").style.display = "none";
        btn.onClick();
      });
      box.appendChild(b);
    });
    $("modalBackdrop").style.display = "flex";
  }

  function finishGame() {
    finished = true;
    playing = false;
    clearInterval(elapsedTimer); elapsedTimer = null;
    renderStatus();
    if (soundToggleOn("endWhistle") && soundOn && window.FxSound && FxSound.longAlarm) FxSound.longAlarm();
    var time = fmtTime(elapsedSec());
    var title, body;
    if (cfg.mode === "coop") {
      var b = boards[0];
      var g = gradeOf(b);
      title = "🎉 모두 찾았어요!";
      body = '<div class="grade">' + g + "등급</div>" +
        esc(cfg.rewards[g] || "") + "<br>⭐ 총점 " + teamScores[0] + "점 · 🔥 최대 " + b.maxCombo + "연속 · ⏱ " + time;
    } else {
      var winner = teamScores[0] === teamScores[1] ? -1 : (teamScores[0] > teamScores[1] ? 0 : 1);
      title = winner < 0 ? "🤝 무승부!" : (winner === 0 ? "🔵 청팀 승리!" : "🔴 홍팀 승리!");
      body = "🔵 청팀 " + teamScores[0] + "점 (" + teamFound[0] + "짝) · 🔴 홍팀 " + teamScores[1] + "점 (" + teamFound[1] + "짝)<br>⏱ " + time;
      if (winner >= 0 && cfg.rewards.S) body += "<br>" + esc(cfg.rewards.S);
    }
    showModal(title, body, [
      { label: "다시 하기", primary: true, onClick: startGame },
      { label: "설정으로", onClick: goSetup }
    ]);
  }

  function stopTimers() {
    clearInterval(elapsedTimer); elapsedTimer = null;
    clearInterval(previewTimer); previewTimer = null;
  }

  function startGame() {
    speakToggleVoice("readyVoice", "준비"); // 기본 꺼짐
    stopTimers();
    boards = [];
    turnTeam = 0;
    teamScores = [0, 0];
    teamFound = [0, 0];
    pairsTotal = cfg.cards / 2;
    finished = false;
    playing = false;
    startedAt = 0;
    $("modalBackdrop").style.display = "none";
    $("setupView").style.display = "none";
    $("playView").style.display = "flex";
    var area = $("boardArea");
    area.innerHTML = "";
    area.className = "board-area" + (cfg.pos === "bottom" ? " bottom" : "");
    if (cfg.mode === "split") {
      area.appendChild(buildBoard(0));
      area.appendChild(buildBoard(1));
    } else {
      area.appendChild(buildBoard(0));
    }
    $("skipPreviewBtn").style.display = cfg.preview > 0 ? "" : "none";
    if (cfg.preview > 0) {
      boards.forEach(function (bd) {
        bd.cards.forEach(function (c) { c.el.classList.add("flipped"); });
      });
      var left = cfg.preview;
      renderStatus(left);
      tone(880, 120, 0.1);
      previewTimer = setInterval(function () {
        left--;
        if (left > 0) {
          renderStatus(left);
          tone(880, 100, 0.09);
        } else {
          finishPreview();
        }
      }, 1000);
    } else {
      boards.forEach(function (bd) { bd.lock = false; });
      beginPlay();
    }
  }
  function finishPreview() {
    if (!previewTimer) return;
    clearInterval(previewTimer); previewTimer = null;
    $("skipPreviewBtn").style.display = "none";
    boards.forEach(function (bd) {
      bd.cards.forEach(function (c) { c.el.classList.remove("flipped"); });
      bd.lock = false;
    });
    beginPlay();
  }
  function beginPlay() {
    speakToggleVoice("startVoice", "시작"); // 기본 꺼짐
    playStartWhistle(); // 기본 꺼짐
    playing = true;
    startedAt = Date.now();
    renderStatus();
    elapsedTimer = setInterval(function () { if (playing) renderStatus(); }, 500);
  }

  function goSetup() {
    stopTimers();
    $("skipPreviewBtn").style.display = "none";
    playing = false;
    $("modalBackdrop").style.display = "none";
    $("playView").style.display = "none";
    $("setupView").style.display = "flex";
    syncSetup();
  }

  $("homeBtn").addEventListener("click", function () { location.href = "../../index.html"; });
  $("playHomeBtn").addEventListener("click", function () { location.href = "../../index.html"; });
  $("playSettingBtn").addEventListener("click", goSetup);
  $("startBtn").addEventListener("click", startGame);
  $("skipPreviewBtn").addEventListener("click", finishPreview);
  document.addEventListener("visibilitychange", function () {
    // 탭이 숨겨져도 카드 상태는 그대로 유지 (타이머 표시는 복귀 시 갱신)
    if (!document.hidden && playing) renderStatus();
  });

  if ("serviceWorker" in navigator) {
    addEventListener("load", function () { navigator.serviceWorker.register("../../sw.js").catch(function () {}); });
  }
  fitStage();
  mountSoundToggles();
  buildRewards();
  syncSetup();
})();
