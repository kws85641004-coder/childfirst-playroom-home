(function () {
  "use strict";
  var HOME_KEY = "ifirst_playroom_home_v1";
  var KEY = "ifirst_safe_cracker_v1";
  var DEFAULT_EXERCISES = ["팔벌려뛰기", "스쿼트", "버피", "제자리뛰기", "하이니"];
  var TEAM_COLORS = ["#4ea8de", "#ef476f", "#ffd166", "#52b788", "#a78bfa", "#f77f00", "#38bdf8", "#fb7185", "#a3e635", "#facc15"];

  var soundOn = true, tvPad = false;
  try {
    var home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  var cfg = {
    mode: "coop", teamCount: 4, digits: 4, dup: false, gen: "auto",
    manualPw: "", manualTeamPws: [], chances: 10,
    penalty: { green: 3, yellow: 2, red: 1 },
    exerciseMode: "fixed", fixedExercise: DEFAULT_EXERCISES[0],
    exercises: DEFAULT_EXERCISES.slice()
  };
  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (saved && typeof saved === "object") {
      if (["coop", "same", "each"].indexOf(saved.mode) >= 0) cfg.mode = saved.mode;
      if (saved.teamCount >= 2 && saved.teamCount <= 10) cfg.teamCount = Math.round(saved.teamCount);
      if ([3, 4, 5].indexOf(saved.digits) >= 0) cfg.digits = saved.digits;
      cfg.dup = Boolean(saved.dup);
      if (saved.gen === "auto" || saved.gen === "manual") cfg.gen = saved.gen;
      cfg.manualPw = String(saved.manualPw || "").replace(/\D/g, "").slice(0, 5);
      if (Array.isArray(saved.manualTeamPws)) cfg.manualTeamPws = saved.manualTeamPws.map(function (v) { return String(v || "").replace(/\D/g, "").slice(0, 5); });
      if (saved.chances >= 3 && saved.chances <= 20) cfg.chances = Math.round(saved.chances);
      if (saved.penalty) ["green", "yellow", "red"].forEach(function (k) {
        var v = Number(saved.penalty[k]);
        if (isFinite(v)) cfg.penalty[k] = Math.min(20, Math.max(0, Math.round(v)));
      });
      if (saved.exerciseMode === "fixed" || saved.exerciseMode === "random") cfg.exerciseMode = saved.exerciseMode;
      if (Array.isArray(saved.exercises) && saved.exercises.length) {
        cfg.exercises = saved.exercises.map(function (v) { return String(v || "").trim(); }).filter(Boolean).slice(0, 20);
        if (!cfg.exercises.length) cfg.exercises = DEFAULT_EXERCISES.slice();
      }
      if (saved.fixedExercise) cfg.fixedExercise = String(saved.fixedExercise);
    }
  } catch (e) {}
  if (cfg.exercises.indexOf(cfg.fixedExercise) < 0) cfg.fixedExercise = cfg.exercises[0];

  /* 소리 토글: 기본값=기존 동작 (공용 assets/sound-toggles.js) */
  var SOUND_APP_ID = "safe-cracker";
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
    showToast._t = setTimeout(function () { toastEl.classList.remove("show"); }, 1900);
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} }
  function tone(freq, dur, vol) { if (soundOn && window.FxSound) FxSound.tone(freq, dur, 0, vol || 0.1); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  /* ---------- 설정 화면 ---------- */
  function syncSetup() {
    document.querySelectorAll("#modeRow .opt").forEach(function (b) { b.classList.toggle("selected", b.dataset.mode === cfg.mode); });
    document.querySelectorAll("#digitRow [data-digits]").forEach(function (b) { b.classList.toggle("selected", Number(b.dataset.digits) === cfg.digits); });
    document.querySelectorAll("#genRow .opt").forEach(function (b) { b.classList.toggle("selected", b.dataset.gen === cfg.gen); });
    document.querySelectorAll("#exerciseModeRow .opt").forEach(function (b) { b.classList.toggle("selected", b.dataset.exmode === cfg.exerciseMode); });
    $("dupBtn").textContent = "같은 숫자 허용 " + (cfg.dup ? "켜짐" : "꺼짐");
    $("dupBtn").classList.toggle("selected", cfg.dup);
    $("teamValue").textContent = cfg.teamCount + "팀";
    $("chanceValue").textContent = cfg.chances + "회";
    var teamOff = cfg.mode === "coop";
    $("teamMinus").disabled = teamOff || cfg.teamCount <= 2;
    $("teamPlus").disabled = teamOff || cfg.teamCount >= 10;
    $("chanceMinus").disabled = cfg.chances <= 3;
    $("chancePlus").disabled = cfg.chances >= 20;
    renderManual();
    renderPenalty();
    renderExercises();
    save();
  }

  function renderManual() {
    var area = $("manualArea");
    area.innerHTML = "";
    if (cfg.gen !== "manual") return;
    if (cfg.mode === "each") {
      var grid = document.createElement("div");
      grid.className = "manual-grid";
      for (var i = 0; i < cfg.teamCount; i++) {
        (function (idx) {
          var item = document.createElement("div");
          item.className = "manual-item";
          var label = document.createElement("span");
          label.textContent = (idx + 1) + "팀";
          var input = document.createElement("input");
          input.type = "password";
          input.className = "field-input pw-input";
          input.maxLength = cfg.digits;
          input.inputMode = "numeric";
          input.placeholder = "빈칸=자동";
          input.value = cfg.manualTeamPws[idx] || "";
          input.addEventListener("input", function () {
            input.value = input.value.replace(/\D/g, "").slice(0, cfg.digits);
            cfg.manualTeamPws[idx] = input.value;
            save();
          });
          item.appendChild(label); item.appendChild(input);
          grid.appendChild(item);
        })(i);
      }
      area.appendChild(grid);
    } else {
      var item2 = document.createElement("div");
      item2.className = "manual-item";
      var label2 = document.createElement("span");
      label2.textContent = "비밀번호";
      var input2 = document.createElement("input");
      input2.type = "password";
      input2.className = "field-input pw-input";
      input2.maxLength = cfg.digits;
      input2.inputMode = "numeric";
      input2.placeholder = cfg.digits + "자리 숫자";
      input2.value = cfg.manualPw.slice(0, cfg.digits);
      input2.addEventListener("input", function () {
        input2.value = input2.value.replace(/\D/g, "").slice(0, cfg.digits);
        cfg.manualPw = input2.value;
        save();
      });
      item2.appendChild(label2); item2.appendChild(input2);
      area.appendChild(item2);
    }
  }

  function renderPenalty() {
    var grid = $("penaltyGrid");
    grid.innerHTML = "";
    [["green", "🟢 딱 맞음"], ["yellow", "🟡 자리 틀림"], ["red", "🔴 없음"]].forEach(function (pair) {
      var k = pair[0];
      var box = document.createElement("div");
      box.className = "penalty-item " + k;
      var name = document.createElement("div");
      name.className = "penalty-name";
      name.textContent = pair[1];
      var ctrl = document.createElement("div");
      ctrl.className = "penalty-ctrl";
      var minus = document.createElement("button");
      minus.type = "button"; minus.className = "ctrl-btn step"; minus.textContent = "−";
      minus.disabled = cfg.penalty[k] <= 0;
      minus.addEventListener("click", function () { cfg.penalty[k] = Math.max(0, cfg.penalty[k] - 1); syncSetup(); });
      var val = document.createElement("span");
      val.className = "penalty-value";
      val.textContent = cfg.penalty[k] + "회";
      var plus = document.createElement("button");
      plus.type = "button"; plus.className = "ctrl-btn step"; plus.textContent = "+";
      plus.disabled = cfg.penalty[k] >= 20;
      plus.addEventListener("click", function () { cfg.penalty[k] = Math.min(20, cfg.penalty[k] + 1); syncSetup(); });
      ctrl.appendChild(minus); ctrl.appendChild(val); ctrl.appendChild(plus);
      box.appendChild(name); box.appendChild(ctrl);
      grid.appendChild(box);
    });
  }

  function renderExercises() {
    var list = $("exerciseList");
    list.innerHTML = "";
    cfg.exercises.forEach(function (name, idx) {
      var row = document.createElement("div");
      row.className = "exercise-row";
      var input = document.createElement("input");
      input.type = "text"; input.value = name; input.maxLength = 20;
      input.addEventListener("input", function () {
        cfg.exercises[idx] = input.value;
        save();
      });
      input.addEventListener("change", function () {
        var v = input.value.trim();
        if (!v) { input.value = cfg.exercises[idx] = name; }
        else cfg.exercises[idx] = v;
        if (cfg.fixedExercise === name) cfg.fixedExercise = cfg.exercises[idx];
        syncSetup();
      });
      var del = document.createElement("button");
      del.type = "button"; del.className = "ctrl-btn exercise-del"; del.textContent = "×";
      del.disabled = cfg.exercises.length <= 1;
      del.addEventListener("click", function () {
        cfg.exercises.splice(idx, 1);
        if (cfg.exercises.indexOf(cfg.fixedExercise) < 0) cfg.fixedExercise = cfg.exercises[0];
        syncSetup();
      });
      row.appendChild(input); row.appendChild(del);
      list.appendChild(row);
    });
    var sel = $("fixedExercise");
    sel.innerHTML = "";
    cfg.exercises.forEach(function (name) {
      var o = document.createElement("option");
      o.value = name; o.textContent = name;
      sel.appendChild(o);
    });
    sel.value = cfg.fixedExercise;
    sel.style.display = cfg.exerciseMode === "fixed" ? "" : "none";
  }

  document.querySelectorAll("#modeRow .opt").forEach(function (b) {
    b.addEventListener("click", function () { cfg.mode = b.dataset.mode; syncSetup(); });
  });
  document.querySelectorAll("#digitRow [data-digits]").forEach(function (b) {
    b.addEventListener("click", function () { cfg.digits = Number(b.dataset.digits); syncSetup(); });
  });
  document.querySelectorAll("#genRow .opt").forEach(function (b) {
    b.addEventListener("click", function () { cfg.gen = b.dataset.gen; syncSetup(); });
  });
  document.querySelectorAll("#exerciseModeRow .opt").forEach(function (b) {
    b.addEventListener("click", function () { cfg.exerciseMode = b.dataset.exmode; syncSetup(); });
  });
  $("dupBtn").addEventListener("click", function () { cfg.dup = !cfg.dup; syncSetup(); });
  $("teamMinus").addEventListener("click", function () { cfg.teamCount = Math.max(2, cfg.teamCount - 1); syncSetup(); });
  $("teamPlus").addEventListener("click", function () { cfg.teamCount = Math.min(10, cfg.teamCount + 1); syncSetup(); });
  $("chanceMinus").addEventListener("click", function () { cfg.chances = Math.max(3, cfg.chances - 1); syncSetup(); });
  $("chancePlus").addEventListener("click", function () { cfg.chances = Math.min(20, cfg.chances + 1); syncSetup(); });
  $("fixedExercise").addEventListener("change", function () { cfg.fixedExercise = this.value; save(); });
  $("addExerciseBtn").addEventListener("click", function () {
    var v = $("newExercise").value.trim();
    if (!v) { showToast("운동 이름을 입력해 주세요"); return; }
    cfg.exercises.push(v);
    $("newExercise").value = "";
    syncSetup();
  });
  $("newExercise").addEventListener("keydown", function (e) { if (e.key === "Enter") $("addExerciseBtn").click(); });
  $("homeBtn").addEventListener("click", function () { location.href = "../../index.html"; });
  $("playHomeBtn").addEventListener("click", function () { location.href = "../../index.html"; });
  $("playSettingBtn").addEventListener("click", function () {
    hideModal();
    $("playView").style.display = "none";
    $("setupView").style.display = "flex";
    syncSetup();
  });

  /* ---------- 게임 ---------- */
  var game = null;

  function genSecret() {
    var out = "";
    while (out.length < cfg.digits) {
      var d = String(Math.floor(Math.random() * 10));
      if (!cfg.dup && out.indexOf(d) >= 0) continue;
      out += d;
    }
    return out;
  }
  function validPw(pw) {
    if (!new RegExp("^\\d{" + cfg.digits + "}$").test(pw)) return false;
    if (!cfg.dup && new Set(pw.split("")).size !== pw.length) return false;
    return true;
  }
  function buildSecrets() {
    if (cfg.mode === "each") {
      var arr = [];
      for (var i = 0; i < cfg.teamCount; i++) {
        if (cfg.gen === "manual") {
          var v = (cfg.manualTeamPws[i] || "").trim();
          if (!v) { arr.push(genSecret()); continue; }
          if (!validPw(v)) return null;
          arr.push(v);
        } else arr.push(genSecret());
      }
      return arr;
    }
    if (cfg.gen === "manual") {
      if (!validPw(cfg.manualPw)) return null;
      return [cfg.manualPw];
    }
    return [genSecret()];
  }

  function judge(secret, guess) {
    var marks = new Array(cfg.digits).fill("red");
    var rest = {};
    var i;
    for (i = 0; i < cfg.digits; i++) {
      if (guess[i] === secret[i]) marks[i] = "green";
      else rest[secret[i]] = (rest[secret[i]] || 0) + 1;
    }
    for (i = 0; i < cfg.digits; i++) {
      if (marks[i] === "green") continue;
      if (rest[guess[i]] > 0) { marks[i] = "yellow"; rest[guess[i]]--; }
    }
    var counts = { green: 0, yellow: 0, red: 0 };
    marks.forEach(function (m) { counts[m]++; });
    return { marks: marks, counts: counts };
  }

  function teamCount() { return cfg.mode === "coop" ? 1 : cfg.teamCount; }
  function teamName(i) { return cfg.mode === "coop" ? "반 전체" : (i + 1) + "팀"; }
  function secretOf(i) { return cfg.mode === "each" ? game.secrets[i] : game.secrets[0]; }
  function historyOf(i) { return cfg.mode === "each" ? game.teams[i].history : game.sharedHistory; }

  function startGame() {
    var secrets = buildSecrets();
    if (!secrets) {
      showToast(cfg.dup ? "비밀번호를 " + cfg.digits + "자리 숫자로 입력해 주세요" : "비밀번호는 겹치지 않는 " + cfg.digits + "자리 숫자로 입력해 주세요");
      return;
    }
    game = {
      secrets: secrets,
      teams: [],
      sharedHistory: [],
      current: 0,
      input: "",
      over: false,
      busy: false
    };
    for (var i = 0; i < teamCount(); i++) game.teams.push({ used: 0, history: [], best: 0 });
    $("setupView").style.display = "none";
    $("playView").style.display = "flex";
    hideModal();
    speakToggleVoice("readyVoice", "준비"); // 기본 꺼짐
    speakToggleVoice("startVoice", "시작"); // 기본 꺼짐
    playStartWhistle(); // 기본 꺼짐
    renderPlay();
  }
  $("startBtn").addEventListener("click", startGame);

  function bestScore(history) {
    var best = 0;
    history.forEach(function (h) { best = Math.max(best, h.counts.green * 2 + h.counts.yellow); });
    return best;
  }
  function alarmLevel() {
    var ratio = bestScore(historyOf(game.current)) / (cfg.digits * 2);
    if (ratio >= 0.67) return { label: "🔴 위험", pct: 100, color: "#ef476f" };
    if (ratio >= 0.34) return { label: "🟡 주의", pct: 62, color: "#ffd166" };
    return { label: "🟢 조용", pct: Math.max(4, ratio * 100), color: "#22c55e" };
  }

  function renderPlay() {
    var i = game.current;
    var remain = cfg.chances - game.teams[i].used;
    $("turnBadge").textContent = teamName(i) + " 차례 · 남은 기회 " + remain + "/" + cfg.chances;
    $("turnBadge").style.background = cfg.mode === "coop" ? "#1d4ed8" : TEAM_COLORS[i % TEAM_COLORS.length];
    $("turnBadge").style.color = cfg.mode !== "coop" && (i === 2 || i === 9) ? "#071018" : "#fff";
    var alarm = alarmLevel();
    $("alarmLabel").textContent = "경보 " + alarm.label;
    $("alarmFill").style.width = alarm.pct + "%";
    $("alarmFill").style.background = alarm.color;
    $("safeIcon").textContent = game.over ? "🔓" : "🔐";

    var slots = $("slots");
    slots.innerHTML = "";
    for (var s = 0; s < cfg.digits; s++) {
      var slot = document.createElement("div");
      slot.className = "slot" + (game.input[s] ? " filled" : "");
      slot.textContent = game.input[s] || "·";
      slots.appendChild(slot);
    }

    $("teamTitle").textContent = cfg.mode === "coop" ? "협동 현황" : "팀 현황";
    var grid = $("teamGrid");
    grid.innerHTML = "";
    game.teams.forEach(function (t, idx) {
      var card = document.createElement("div");
      card.className = "team-card" + (idx === i && !game.over ? " current" : "") + (t.used >= cfg.chances ? " done" : "");
      var hist = historyOf(idx);
      var best = hist.length ? Math.round(bestScore(hist) / (cfg.digits * 2) * 100) : 0;
      card.innerHTML = '<span class="team-name" style="color:' + TEAM_COLORS[idx % TEAM_COLORS.length] + '">' + esc(teamName(idx)) + "</span>" +
        '<span class="team-info">남은 ' + (cfg.chances - t.used) + "회 · 근접 " + best + "%</span>";
      grid.appendChild(card);
    });

    $("historyTitle").textContent = cfg.mode === "each" ? teamName(i) + " 추리 기록" : "추리 기록";
    var histEl = $("history");
    histEl.innerHTML = "";
    var hist = historyOf(i);
    if (!hist.length) {
      var empty = document.createElement("div");
      empty.className = "history-empty";
      empty.textContent = "아직 추리 기록이 없어요. 숫자를 눌러 금고를 열어 보세요!";
      histEl.appendChild(empty);
    }
    hist.slice().reverse().forEach(function (h, ri) {
      var row = document.createElement("div");
      row.className = "history-row";
      var no = document.createElement("span");
      no.className = "history-no";
      no.textContent = (hist.length - ri) + ".";
      row.appendChild(no);
      h.guess.split("").forEach(function (d, di) {
        var chip = document.createElement("span");
        chip.className = "chip " + h.marks[di];
        chip.textContent = d;
        row.appendChild(chip);
      });
      if (cfg.mode === "same") {
        var who = document.createElement("span");
        who.className = "history-team";
        who.textContent = teamName(h.team);
        row.appendChild(who);
      }
      histEl.appendChild(row);
    });
  }

  /* 키패드 */
  var keypad = $("keypad");
  ["1", "2", "3", "4", "5", "6", "7", "8", "9", "erase", "0", "confirm"].forEach(function (k) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "key-btn" + (k === "erase" ? " erase" : k === "confirm" ? " confirm" : "");
    b.textContent = k === "erase" ? "지우기" : k === "confirm" ? "확인" : k;
    b.addEventListener("click", function () { pressKey(k); });
    keypad.appendChild(b);
  });

  function pressKey(k) {
    if (!game || game.over || game.busy) return;
    if (k === "erase") {
      game.input = game.input.slice(0, -1);
      tone(520, 60, 0.07);
      renderPlay();
      return;
    }
    if (k === "confirm") { submitGuess(); return; }
    if (game.input.length >= cfg.digits) return;
    if (!cfg.dup && game.input.indexOf(k) >= 0) { showToast("같은 숫자는 쓸 수 없어요"); return; }
    game.input += k;
    tone(880, 60, 0.08);
    renderPlay();
  }
  addEventListener("keydown", function (e) {
    if ($("playView").style.display === "none") return;
    if (/^[0-9]$/.test(e.key)) pressKey(e.key);
    else if (e.key === "Backspace") pressKey("erase");
    else if (e.key === "Enter") pressKey("confirm");
  });

  function chipsHtml(guess, marks) {
    return '<div class="chips">' + guess.split("").map(function (d, i) {
      return '<span class="chip ' + marks[i] + '">' + d + "</span>";
    }).join("") + "</div>";
  }

  function showModal(title, bodyHtml, buttons) {
    $("modalTitle").textContent = title;
    $("modalBody").innerHTML = bodyHtml;
    var btns = $("modalBtns");
    btns.innerHTML = "";
    buttons.forEach(function (b) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "modal-btn" + (b.secondary ? " secondary" : "");
      btn.textContent = b.label;
      btn.addEventListener("click", b.onClick);
      btns.appendChild(btn);
    });
    $("modalBackdrop").style.display = "flex";
  }
  function hideModal() { $("modalBackdrop").style.display = "none"; }

  function pickExercise() {
    if (cfg.exerciseMode === "random") return cfg.exercises[Math.floor(Math.random() * cfg.exercises.length)];
    return cfg.exercises.indexOf(cfg.fixedExercise) >= 0 ? cfg.fixedExercise : cfg.exercises[0];
  }

  function nextTurn() {
    for (var step = 1; step <= teamCount(); step++) {
      var idx = (game.current + step) % teamCount();
      if (game.teams[idx].used < cfg.chances) { game.current = idx; return true; }
    }
    return false;
  }

  function submitGuess() {
    if (game.input.length < cfg.digits) { showToast(cfg.digits + "자리를 모두 눌러 주세요"); return; }
    var i = game.current;
    var guess = game.input;
    var result = judge(secretOf(i), guess);
    game.teams[i].used++;
    var entry = { guess: guess, marks: result.marks, counts: result.counts, team: i };
    historyOf(i).push(entry);
    game.input = "";
    game.busy = true;
    renderPlay();

    if (result.counts.green === cfg.digits) {
      game.over = true;
      renderPlay();
      if (soundToggleOn("endWhistle")) {
        if (soundOn && window.FxSound && FxSound.longAlarm) FxSound.longAlarm();
        else tone(1174, 500, 0.14);
      }
      if (soundOn && "speechSynthesis" in window) {
        try {
          var u = new SpeechSynthesisUtterance("금고가 열렸어요!");
          u.lang = "ko-KR";
          speechSynthesis.speak(u);
        } catch (e) {}
      }
      showModal("🎉 금고가 열렸어요!",
        chipsHtml(guess, result.marks) +
        "<div>" + esc(teamName(i)) + (cfg.mode === "coop" ? " 모두 성공!" : " 우승!") + " 벌칙은 없어요.</div>",
        [
          { label: "다시 하기", onClick: function () { game.busy = false; startGame(); } },
          { label: "설정으로", secondary: true, onClick: function () { game.busy = false; $("playSettingBtn").click(); } }
        ]);
      return;
    }

    tone(330, 220, 0.12);
    var total = result.counts.green * cfg.penalty.green +
      result.counts.yellow * cfg.penalty.yellow +
      result.counts.red * cfg.penalty.red;
    var exercise = pickExercise();
    var summary = "🟢 " + result.counts.green + " · 🟡 " + result.counts.yellow + " · 🔴 " + result.counts.red;
    var body = chipsHtml(guess, result.marks) + "<div>" + summary + "</div>" +
      (total > 0
        ? '<div class="penalty-big">' + esc(exercise) + " " + total + "회!</div>"
        : "<div>벌칙 없음!</div>");
    showModal("🚨 경보! 아직 안 열렸어요", body, [
      {
        label: "운동 완료 · 다음 차례",
        onClick: function () {
          hideModal();
          game.busy = false;
          if (!nextTurn()) { failGame(); return; }
          renderPlay();
        }
      }
    ]);
  }

  function failGame() {
    game.over = true;
    renderPlay();
    var reveal;
    if (cfg.mode === "each") {
      reveal = game.secrets.map(function (pw, idx) {
        return "<div>" + esc(teamName(idx)) + " 금고: <b>" + pw + "</b></div>";
      }).join("");
    } else {
      reveal = "<div>금고 비밀번호는 <b>" + game.secrets[0] + "</b> 였어요.</div>";
    }
    showModal("🔒 기회를 모두 썼어요", reveal, [
      { label: "다시 하기", onClick: function () { startGame(); } },
      { label: "설정으로", secondary: true, onClick: function () { $("playSettingBtn").click(); } }
    ]);
  }

  if ("serviceWorker" in navigator) {
    addEventListener("load", function () { navigator.serviceWorker.register("../../sw.js").catch(function () {}); });
  }
  fitStage();
  mountSoundToggles();
  syncSetup();
})();
