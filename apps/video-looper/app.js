(function () {
  "use strict";
  var HOME_KEY = "ifirst_playroom_home_v1";
  var KEY = "ifirst_video_looper_v1";
  var SETS_KEY = "ifirst_video_looper_sets_v1";
  var RATES = [0.5, 0.75, 1, 1.25, 1.5];

  var soundOn = true, tvPad = false;
  try {
    var home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  function $(id) { return document.getElementById(id); }
  var viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  stage.appendChild(toastEl);
  stage.appendChild($("setsModal"));

  function fitStage() {
    var s = Math.min((viewportWrap.clientWidth || innerWidth) / 1280, (viewportWrap.clientHeight || innerHeight) / 800);
    stage.style.transform = "scale(" + (s > 0 ? s : 1) + ")";
  }
  new ResizeObserver(fitStage).observe(viewportWrap);
  addEventListener("resize", fitStage);

  var toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove("show"); }, 2400);
  }

  // ---------- state ----------
  var source = null; // {type:'youtube', videoId, url, title} | {type:'file', name}
  var segments = [];
  var currentIdx = -1, repeatDone = 0;
  var playMode = "seq"; // seq | one
  var restSec = 0, rate = 1, mirrored = false, collapsed = false;
  var previewing = false, restTimer = null, restLeft = 0;
  var editIdx = -1, editRepeat = 3; // 0 = infinite
  var sets = [];
  try { sets = JSON.parse(localStorage.getItem(SETS_KEY) || "[]"); if (!Array.isArray(sets)) sets = []; } catch (e) { sets = []; }
  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (Array.isArray(saved.segments)) segments = saved.segments.filter(validSeg);
    if (saved.playMode === "one") playMode = "one";
    if ([0, 3, 5].indexOf(saved.restSec) >= 0) restSec = saved.restSec;
    if (RATES.indexOf(saved.rate) >= 0) rate = saved.rate;
    mirrored = Boolean(saved.mirrored);
  } catch (e) {}
  function validSeg(s) { return s && isFinite(s.start) && isFinite(s.end) && s.end > s.start; }
  function saveState() {
    try { localStorage.setItem(KEY, JSON.stringify({ segments: segments, playMode: playMode, restSec: restSec, rate: rate, mirrored: mirrored })); } catch (e) {}
  }
  function saveSets() { try { localStorage.setItem(SETS_KEY, JSON.stringify(sets)); } catch (e) {} }

  // ---------- player abstraction ----------
  var ytPlayer = null, ytReady = false, ytPendingId = null;
  var filePlayer = $("filePlayer"), fileUrl = null;
  function isYt() { return source && source.type === "youtube"; }
  function curTime() {
    try {
      if (isYt()) return ytReady && ytPlayer ? (ytPlayer.getCurrentTime() || 0) : 0;
      return filePlayer.currentTime || 0;
    } catch (e) { return 0; }
  }
  function duration() {
    try {
      if (isYt()) return ytReady && ytPlayer ? (ytPlayer.getDuration() || 0) : 0;
      return isFinite(filePlayer.duration) ? filePlayer.duration : 0;
    } catch (e) { return 0; }
  }
  function isPlaying() {
    try {
      if (isYt()) return ytReady && ytPlayer && ytPlayer.getPlayerState() === 1;
      return !filePlayer.paused && !filePlayer.ended;
    } catch (e) { return false; }
  }
  function play() {
    try {
      if (isYt()) { if (ytReady) ytPlayer.playVideo(); }
      else filePlayer.play().catch(function () {});
    } catch (e) {}
  }
  function pause() {
    try {
      if (isYt()) { if (ytReady) ytPlayer.pauseVideo(); }
      else filePlayer.pause();
    } catch (e) {}
  }
  function seekTo(t) {
    try {
      if (isYt()) { if (ytReady) ytPlayer.seekTo(Math.max(0, t), true); }
      else filePlayer.currentTime = Math.max(0, t);
    } catch (e) {}
  }
  function applyRate() {
    try {
      if (isYt()) { if (ytReady) ytPlayer.setPlaybackRate(rate); }
      else filePlayer.playbackRate = rate;
    } catch (e) {}
  }

  function loadYtApi() {
    if (window.YT && window.YT.Player) { createYtPlayer(); return; }
    if (document.getElementById("ytApiScript")) return;
    var tag = document.createElement("script");
    tag.id = "ytApiScript";
    tag.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(tag);
    var prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function () { if (prev) prev(); createYtPlayer(); };
  }
  function createYtPlayer() {
    if (ytPlayer) { if (ytPendingId) { ytPlayer.loadVideoById(ytPendingId); ytPendingId = null; } return; }
    ytPlayer = new window.YT.Player("ytPlayer", {
      width: "100%", height: "100%",
      videoId: ytPendingId || "",
      playerVars: { rel: 0, playsinline: 1 },
      events: {
        onReady: function () {
          ytReady = true;
          applyRate();
          if (ytPendingId) { ytPlayer.loadVideoById(ytPendingId); ytPendingId = null; }
          updateTitle();
        },
        onStateChange: function () { updateTitle(); syncPlayBtn(); }
      }
    });
    ytPendingId = null;
  }
  function updateTitle() {
    if (isYt() && ytReady && ytPlayer && ytPlayer.getVideoData) {
      var t = ytPlayer.getVideoData().title;
      if (t) { source.title = t; $("videoTitle").textContent = t; }
    }
  }
  function parseYtId(url) {
    var m = String(url || "").trim().match(/(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
    if (m) return m[1];
    if (/^[A-Za-z0-9_-]{11}$/.test(String(url || "").trim())) return String(url).trim();
    return null;
  }

  function showPlayView() {
    $("loadView").style.display = "none";
    $("playView").style.display = "flex";
    renderSegments(); syncControls();
  }
  function openYoutube(url, title) {
    var id = parseYtId(url);
    if (!id) { showToast("유튜브 링크를 확인해 주세요"); return false; }
    stopRest(); previewing = false; currentIdx = -1;
    source = { type: "youtube", videoId: id, url: url, title: title || "유튜브 영상" };
    filePlayer.style.display = "none"; filePlayer.pause();
    $("ytPlayer").style.display = "";
    $("videoTitle").textContent = source.title;
    showPlayView();
    if (ytReady && ytPlayer) { ytPlayer.loadVideoById(id); applyRate(); }
    else { ytPendingId = id; loadYtApi(); }
    return true;
  }
  function openFile(file) {
    if (!file) return;
    stopRest(); previewing = false; currentIdx = -1;
    if (fileUrl) URL.revokeObjectURL(fileUrl);
    fileUrl = URL.createObjectURL(file);
    source = { type: "file", name: file.name, title: file.name };
    if (ytReady && ytPlayer) ytPlayer.pauseVideo();
    $("ytPlayer").style.display = "none";
    filePlayer.style.display = "";
    filePlayer.src = fileUrl;
    filePlayer.playbackRate = rate;
    $("videoTitle").textContent = file.name;
    showPlayView();
    play();
  }

  // ---------- time format ----------
  function fmt(t) {
    t = Math.max(0, t || 0);
    var m = Math.floor(t / 60), s = t - m * 60;
    return m + ":" + (s < 10 ? "0" : "") + s.toFixed(1);
  }
  function parseTime(str) {
    str = String(str || "").trim();
    if (!str) return NaN;
    if (str.indexOf(":") >= 0) {
      var parts = str.split(":");
      var m = Number(parts[0]), s = Number(parts[1]);
      if (!isFinite(m) || !isFinite(s)) return NaN;
      return m * 60 + s;
    }
    var v = Number(str);
    return isFinite(v) ? v : NaN;
  }

  // ---------- segments ----------
  function renderSegments() {
    var list = $("segList");
    list.innerHTML = "";
    if (!segments.length) {
      var empty = document.createElement("div");
      empty.className = "set-empty";
      empty.textContent = "아직 구간이 없어요. 위 버튼으로 구간을 추가하세요.";
      list.appendChild(empty);
      return;
    }
    segments.forEach(function (seg, i) {
      var row = document.createElement("div");
      row.className = "seg-row" + (i === currentIdx ? " current" : "");
      var head = document.createElement("div"); head.className = "seg-head";
      var name = document.createElement("div"); name.className = "seg-name";
      name.textContent = (i + 1) + ". " + (seg.name || "구간 " + (i + 1));
      var time = document.createElement("div"); time.className = "seg-time";
      time.textContent = fmt(seg.start) + " ~ " + fmt(seg.end);
      head.appendChild(name); head.appendChild(time);
      row.appendChild(head);
      var ctrl = document.createElement("div"); ctrl.className = "seg-ctrl";
      ctrl.innerHTML =
        '<button type="button" class="ctrl-btn" data-act="repMinus">−</button>' +
        '<span class="seg-rep">' + (seg.repeat === 0 ? "×∞" : "×" + seg.repeat) + "</span>" +
        '<button type="button" class="ctrl-btn" data-act="repPlus">+</button>' +
        '<button type="button" class="ctrl-btn" data-act="up">↑</button>' +
        '<button type="button" class="ctrl-btn" data-act="down">↓</button>' +
        '<button type="button" class="ctrl-btn" data-act="edit">수정</button>' +
        '<button type="button" class="ctrl-btn" data-act="del">삭제</button>';
      ctrl.addEventListener("click", function (e) {
        var btn = e.target.closest("[data-act]");
        if (!btn) return;
        e.stopPropagation();
        var act = btn.dataset.act;
        if (act === "repMinus") seg.repeat = seg.repeat === 0 ? 20 : Math.max(1, seg.repeat - 1);
        else if (act === "repPlus") seg.repeat = seg.repeat === 0 ? 0 : (seg.repeat >= 20 ? 0 : seg.repeat + 1);
        else if (act === "up" && i > 0) { segments.splice(i - 1, 0, segments.splice(i, 1)[0]); if (currentIdx === i) currentIdx--; else if (currentIdx === i - 1) currentIdx++; }
        else if (act === "down" && i < segments.length - 1) { segments.splice(i + 1, 0, segments.splice(i, 1)[0]); if (currentIdx === i) currentIdx++; else if (currentIdx === i + 1) currentIdx--; }
        else if (act === "edit") { openSegForm(i); return; }
        else if (act === "del") { segments.splice(i, 1); if (currentIdx === i) { currentIdx = -1; stopRest(); } else if (currentIdx > i) currentIdx--; }
        saveState(); renderSegments(); syncStatus();
      });
      row.appendChild(ctrl);
      row.addEventListener("click", function () { startSegment(i); });
      list.appendChild(row);
    });
  }

  function openSegForm(idx) {
    editIdx = idx;
    var seg = idx >= 0 ? segments[idx] : null;
    var now = curTime();
    $("segName").value = seg ? (seg.name || "") : "";
    $("segStart").value = fmt(seg ? seg.start : now);
    $("segEnd").value = fmt(seg ? seg.end : Math.min(now + 10, duration() || now + 10));
    editRepeat = seg ? seg.repeat : 3;
    syncRepValue();
    $("segForm").style.display = "";
    $("segName").focus();
  }
  function closeSegForm() { $("segForm").style.display = "none"; editIdx = -1; }
  function syncRepValue() { $("repValue").textContent = editRepeat === 0 ? "무한(∞)" : editRepeat + "회"; }
  function adjustTimeInput(id, delta) {
    var v = parseTime($(id).value);
    if (!isFinite(v)) v = 0;
    $(id).value = fmt(Math.max(0, v + delta));
  }

  // ---------- playback engine ----------
  function startSegment(i) {
    if (i < 0 || i >= segments.length) return;
    stopRest(); previewing = false;
    currentIdx = i; repeatDone = 0;
    seekTo(segments[i].start);
    play();
    renderSegments(); syncStatus(); syncPlayBtn();
  }
  function stopRest() {
    if (restTimer) { clearInterval(restTimer); restTimer = null; }
    restLeft = 0;
  }
  function onSegmentEnd() {
    var seg = segments[currentIdx];
    if (!seg) return;
    repeatDone++;
    var moreRepeats = seg.repeat === 0 || repeatDone < seg.repeat;
    if (moreRepeats) {
      if (restSec > 0) {
        pause();
        restLeft = restSec;
        syncStatus();
        restTimer = setInterval(function () {
          restLeft--;
          if (restLeft <= 0) {
            stopRest();
            seekTo(seg.start); play(); syncStatus();
          } else syncStatus();
        }, 1000);
      } else {
        seekTo(seg.start); play(); syncStatus();
      }
      return;
    }
    if (playMode === "seq" && currentIdx < segments.length - 1) {
      startSegment(currentIdx + 1);
    } else if (playMode === "one") {
      repeatDone = 0;
      seekTo(seg.start); play(); syncStatus();
    } else {
      pause();
      showToast("모든 구간이 끝났어요");
      syncStatus(); syncPlayBtn();
    }
  }
  setInterval(function () {
    if (!source) return;
    var t = curTime(), d = duration();
    $("curTime").textContent = fmt(t);
    $("durTime").textContent = fmt(d);
    if (d > 0 && document.activeElement !== $("seekBar")) $("seekBar").value = Math.round(t / d * 1000);
    if (previewing) {
      var pEnd = parseTime($("segEnd").value);
      if (isFinite(pEnd) && t >= pEnd) { previewing = false; pause(); showToast("미리 보기 끝"); syncPlayBtn(); }
      return;
    }
    if (currentIdx >= 0 && !restTimer && isPlaying()) {
      var seg = segments[currentIdx];
      if (seg && t >= seg.end - 0.05) onSegmentEnd();
    }
    syncPlayBtn();
  }, 120);

  function syncStatus() {
    var el = $("statusLabel");
    if (restTimer) { el.textContent = "쉼 " + restLeft + "초 대기 중..."; return; }
    if (currentIdx >= 0 && segments[currentIdx]) {
      var seg = segments[currentIdx];
      el.textContent = (currentIdx + 1) + ". " + (seg.name || "구간 " + (currentIdx + 1)) + " · " +
        (repeatDone + 1) + "/" + (seg.repeat === 0 ? "∞" : seg.repeat) + "회째";
    } else el.textContent = "자유 재생";
  }
  function syncPlayBtn() {
    $("playPauseBtn").textContent = isPlaying() ? "⏸ 정지" : "▶ 재생";
  }
  function syncControls() {
    $("modeBtn").textContent = playMode === "seq" ? "순서대로" : "한 구간 반복";
    $("restBtn").textContent = restSec === 0 ? "쉼 없음" : "쉼 " + restSec + "초";
    $("mirrorBtn").classList.toggle("selected", mirrored);
    $("playerBox").classList.toggle("mirrored", mirrored);
    $("collapseBtn").textContent = collapsed ? "목록 펼치기" : "목록 접기";
    $("playGrid").classList.toggle("collapsed", collapsed);
    document.querySelectorAll("#rateRow .ctrl-btn").forEach(function (b) {
      b.classList.toggle("selected", Number(b.dataset.rate) === rate);
    });
    syncStatus(); syncPlayBtn();
  }

  // ---------- sets ----------
  function renderSetList(el, inModal) {
    el.innerHTML = "";
    if (!sets.length) {
      var empty = document.createElement("div");
      empty.className = "set-empty";
      empty.textContent = "저장된 세트가 없어요.";
      el.appendChild(empty);
      return;
    }
    sets.forEach(function (set, i) {
      var row = document.createElement("div"); row.className = "set-row";
      var name = document.createElement("div"); name.className = "set-name"; name.textContent = set.name;
      var meta = document.createElement("div"); meta.className = "set-meta";
      meta.textContent = (set.type === "youtube" ? "유튜브" : "내 파일") + " · 구간 " + (set.segments || []).length + "개";
      var open = document.createElement("button"); open.type = "button"; open.className = "ctrl-btn primary"; open.textContent = "열기";
      open.addEventListener("click", function () { loadSet(i); });
      var del = document.createElement("button"); del.type = "button"; del.className = "ctrl-btn"; del.textContent = "삭제";
      del.addEventListener("click", function () {
        sets.splice(i, 1); saveSets(); renderAllSets();
        showToast("세트를 삭제했어요");
      });
      row.appendChild(name); row.appendChild(meta); row.appendChild(open); row.appendChild(del);
      el.appendChild(row);
    });
  }
  function renderAllSets() { renderSetList($("loadSetList"), false); renderSetList($("modalSetList"), true); }
  function loadSet(i) {
    var set = sets[i];
    if (!set) return;
    segments = (set.segments || []).filter(validSeg).map(function (s) {
      return { name: s.name || "", start: s.start, end: s.end, repeat: s.repeat || 3 };
    });
    saveState();
    $("setsModal").style.display = "none";
    if (set.type === "youtube" && set.url) {
      if (openYoutube(set.url, set.title || set.name)) showToast("세트를 불러왔어요: " + set.name);
    } else {
      renderSegments(); syncStatus();
      showToast("구간을 불러왔어요. 영상 파일을 다시 선택해 주세요");
      $("loadView").style.display = "flex";
      $("playView").style.display = "none";
    }
  }

  // ---------- events ----------
  $("homeBtn").addEventListener("click", function () { location.href = "../../index.html"; });
  $("playHomeBtn").addEventListener("click", function () { pause(); location.href = "../../index.html"; });
  $("ytLoadBtn").addEventListener("click", function () { openYoutube($("ytUrl").value.trim()); });
  $("ytUrl").addEventListener("keydown", function (e) { if (e.key === "Enter") openYoutube($("ytUrl").value.trim()); });
  $("fileInput").addEventListener("change", function (e) { openFile(e.target.files[0]); e.target.value = ""; });
  $("otherBtn").addEventListener("click", function () {
    pause(); stopRest(); currentIdx = -1;
    $("playView").style.display = "none";
    $("loadView").style.display = "flex";
    renderAllSets();
  });
  $("mirrorBtn").addEventListener("click", function () { mirrored = !mirrored; saveState(); syncControls(); });
  $("collapseBtn").addEventListener("click", function () { collapsed = !collapsed; syncControls(); });
  $("addSegBtn").addEventListener("click", function () { openSegForm(-1); });
  $("cancelSegBtn").addEventListener("click", closeSegForm);
  $("startMinus").addEventListener("click", function () { adjustTimeInput("segStart", -1); });
  $("startPlus").addEventListener("click", function () { adjustTimeInput("segStart", 1); });
  $("endMinus").addEventListener("click", function () { adjustTimeInput("segEnd", -1); });
  $("endPlus").addEventListener("click", function () { adjustTimeInput("segEnd", 1); });
  $("startNow").addEventListener("click", function () { $("segStart").value = fmt(curTime()); });
  $("endNow").addEventListener("click", function () { $("segEnd").value = fmt(curTime()); });
  $("repMinus").addEventListener("click", function () { editRepeat = editRepeat === 0 ? 20 : Math.max(1, editRepeat - 1); syncRepValue(); });
  $("repPlus").addEventListener("click", function () { editRepeat = editRepeat === 0 ? 0 : Math.min(20, editRepeat + 1); syncRepValue(); });
  $("repInf").addEventListener("click", function () { editRepeat = editRepeat === 0 ? 3 : 0; syncRepValue(); });
  $("previewBtn").addEventListener("click", function () {
    var s = parseTime($("segStart").value), e = parseTime($("segEnd").value);
    if (!isFinite(s) || !isFinite(e) || e <= s) { showToast("시작·끝 시간을 확인해 주세요"); return; }
    stopRest(); previewing = true;
    seekTo(s); play(); syncPlayBtn();
  });
  $("saveSegBtn").addEventListener("click", function () {
    var s = parseTime($("segStart").value), e = parseTime($("segEnd").value);
    if (!isFinite(s) || !isFinite(e) || e <= s) { showToast("끝 시간은 시작 시간보다 뒤여야 해요"); return; }
    var seg = { name: $("segName").value.trim() || "구간 " + (segments.length + 1), start: Math.round(s * 10) / 10, end: Math.round(e * 10) / 10, repeat: editRepeat };
    if (editIdx >= 0) segments[editIdx] = seg; else segments.push(seg);
    saveState(); closeSegForm(); renderSegments();
    showToast("구간을 저장했어요");
  });
  $("playPauseBtn").addEventListener("click", function () {
    if (restTimer) { stopRest(); if (currentIdx >= 0) { seekTo(segments[currentIdx].start); play(); } syncStatus(); return; }
    if (isPlaying()) pause(); else play();
    setTimeout(syncPlayBtn, 150);
  });
  $("prevBtn").addEventListener("click", function () {
    if (!segments.length) { showToast("구간이 없어요"); return; }
    startSegment(currentIdx > 0 ? currentIdx - 1 : 0);
  });
  $("nextBtn").addEventListener("click", function () {
    if (!segments.length) { showToast("구간이 없어요"); return; }
    startSegment(currentIdx >= 0 && currentIdx < segments.length - 1 ? currentIdx + 1 : (currentIdx < 0 ? 0 : currentIdx));
  });
  $("modeBtn").addEventListener("click", function () { playMode = playMode === "seq" ? "one" : "seq"; saveState(); syncControls(); });
  $("restBtn").addEventListener("click", function () {
    restSec = restSec === 0 ? 3 : restSec === 3 ? 5 : 0;
    saveState(); syncControls();
  });
  var rateRow = $("rateRow");
  RATES.forEach(function (r) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "ctrl-btn"; b.dataset.rate = r;
    b.textContent = r + "×";
    b.addEventListener("click", function () { rate = r; applyRate(); saveState(); syncControls(); });
    rateRow.appendChild(b);
  });
  $("seekBar").addEventListener("input", function (e) {
    var d = duration();
    if (d > 0) seekTo(d * Number(e.target.value) / 1000);
  });
  $("setsBtn").addEventListener("click", function () { renderAllSets(); $("setsModal").style.display = "flex"; });
  $("closeSetsBtn").addEventListener("click", function () { $("setsModal").style.display = "none"; });
  $("saveSetBtn").addEventListener("click", function () {
    var name = $("setName").value.trim();
    if (!name) { showToast("세트 이름을 입력해 주세요"); return; }
    if (!source) { showToast("먼저 영상을 불러와 주세요"); return; }
    var set = {
      name: name, type: source.type,
      url: source.type === "youtube" ? source.url : "",
      title: source.title || "",
      segments: segments.map(function (s) { return { name: s.name, start: s.start, end: s.end, repeat: s.repeat }; })
    };
    var exist = sets.findIndex(function (s) { return s.name === name; });
    if (exist >= 0) sets[exist] = set; else sets.push(set);
    saveSets(); renderAllSets();
    showToast("세트를 저장했어요: " + name);
  });
  document.addEventListener("keydown", function (e) {
    if ($("playView").style.display === "none") return;
    var tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.code === "Space") { e.preventDefault(); $("playPauseBtn").click(); }
    else if (e.key === "ArrowLeft") $("prevBtn").click();
    else if (e.key === "ArrowRight") $("nextBtn").click();
  });
  document.addEventListener("visibilitychange", function () { if (document.hidden) pause(); });

  if ("serviceWorker" in navigator) {
    addEventListener("load", function () { navigator.serviceWorker.register("../../sw.js").catch(function () {}); });
  }
  fitStage();
  renderAllSets();
  syncControls();
})();
