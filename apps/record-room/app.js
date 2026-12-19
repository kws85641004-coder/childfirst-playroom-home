(function () {
  "use strict";
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_record_room_v1";
  const SHEET_API_URL = "https://script.google.com/macros/s/AKfycbwpteq1It2MQ3cZ07YDR1mXUnZP2Vt2MXSxLExriM6ZcwGx7awb85EZ7dy6plqDamB7ow/exec";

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
    stage.style.transform = "scale(" + (s > 0 ? s : 1) + ")";
  }
  new ResizeObserver(fitStage).observe(viewportWrap);
  addEventListener("resize", fitStage);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(() => {});

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 2000);
  }
  function tone(freq, durMs) {
    if (!soundOn) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = tone._ctx || (tone._ctx = new AC());
      if (ctx.state === "suspended") ctx.resume();
      const t0 = ctx.currentTime;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.1, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durMs / 1000);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + durMs / 1000 + 0.02);
    } catch (e) {}
  }

  // ---------- 종목 ----------
  const DEFAULT_EVENTS = [
    { id: "jumprope", name: "줄넘기", unit: "회", durations: [30, 60, 120], lowerBetter: false, defaultGoal: 100 },
    { id: "shuttle", name: "셔틀런", unit: "회", durations: null, lowerBetter: false, defaultGoal: 50 },
    { id: "longjump", name: "제자리 멀리뛰기", unit: "cm", durations: null, lowerBetter: false, defaultGoal: 150 },
    { id: "situp", name: "윗몸일으키기", unit: "회", durations: [30, 60], lowerBetter: false, defaultGoal: 30 },
    { id: "kick", name: "발차기", unit: "회", units: ["회", "점"], durations: null, lowerBetter: false, defaultGoal: 50 }
  ];

  // ---------- 상태 ----------
  let pin = "0000";
  let events = JSON.parse(JSON.stringify(DEFAULT_EVENTS));
  let students = []; // {name, group}
  let records = [];  // {date, group, name, category, event, duration, value, unit, rowNumber?, localId?}
  let syncStatus = "연동 상태 확인 중…";
  let selectedYear = new Date().getFullYear();
  let unlocked = !!(window.CoachSession && CoachSession.has());
  let goals = {}; // "이름|종목|시간" -> 개인 목표
  let currentTab = "board";
  let pendingTab = "manage";
  let qGroup = "all", qEventId = null, qDuration = null;
  let tPeriod = "month", tGroup = "all", tEventId = null, tDuration = null;
  let gSearch = "", gName = "", gPeriod = 6, gEventId = null, gDuration = null;
  let editing = null; // 수정 중인 record 참조

  // 필터
  let fEventId = events[0].id;
  let fDuration = null; // null=전체
  let fPeriod = "all";  // all | year | month | 30d
  let fGroup = "all";
  let fName = "";

  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (typeof s.pin === "string" && s.pin) pin = s.pin;
    if (Array.isArray(s.events) && s.events.length) events = s.events;
    if (Array.isArray(s.students)) students = s.students;
    if (Array.isArray(s.records)) records = s.records;
    if (s.fEventId && events.some((e) => e.id === s.fEventId)) fEventId = s.fEventId;
    if (s.goals && typeof s.goals === "object") goals = s.goals;
  } catch (e) {}

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ pin, events, students, records, fEventId, goals }));
    } catch (e) {}
  }
  function currentEvent() { return events.find((e) => e.id === fEventId) || events[0]; }
  function eventByName(name) { return events.find((e) => e.name === name); }
  function fmtNum(v) {
    const n = Number(v);
    if (!isFinite(n)) return String(v);
    return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
  }
  function todayStr() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function parseDate(s) {
    const d = new Date(String(s || "").slice(0, 10) + "T00:00:00");
    return isNaN(d) ? null : d;
  }

  // ---------- 구글 시트 연동 ----------
  function setSyncStatus(msg) {
    syncStatus = msg;
    $("boardSyncLine").textContent = msg;
    $("manageSyncLine").textContent = msg;
  }
  function syncFromSheet() {
    setSyncStatus("🔄 구글 시트에서 명단·기록 불러오는 중…");
    return fetch(SHEET_API_URL + "?action=all&t=" + Date.now())
      .then((r) => r.json())
      .then((j) => {
        if (!j || j.ok === false) throw new Error("bad response");
        if (Array.isArray(j.students)) students = j.students.filter((s) => s && s.name);
        if (Array.isArray(j.records)) {
          // 시트에 아직 반영 안 된 로컬 전용 기록(rowNumber 없음)은 유지
          const sheetRecords = j.records.filter((r) => r && r.name && r.event);
          const recKey = (r) => [r.date, r.group, r.name, r.event, r.duration || "", r.value, r.unit || ""].join("|");
          const sheetKeys = sheetRecords.map(recKey);
          const localOnly = records.filter((r) => {
            if (r.rowNumber) return false;
            const k = recKey(r);
            const idx = sheetKeys.indexOf(k);
            if (idx >= 0) { sheetKeys.splice(idx, 1); return false; }
            return true;
          });
          records = sheetRecords.concat(localOnly);
        }
        save();
        setSyncStatus("🟢 구글 시트 연동됨 · 명단 " + students.length + "명 · 기록 " + records.length + "건 · " + new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }));
        (function(){if(document.getElementById('recordYearSelect'))return;var sel=document.createElement('select');sel.id='recordYearSelect';sel.className='field-input';var cy=new Date().getFullYear();for(var y=cy;y>=cy-3;y--){var o=document.createElement('option');o.value=y;o.textContent=y+'년'+(y<cy?' (읽기 전용)':'');sel.appendChild(o)}sel.value=selectedYear;sel.onchange=function(){selectedYear=Number(sel.value);renderAll()};var bar=document.querySelector('.filter-bar');if(bar)bar.appendChild(sel)})();
  renderAll();
      })
      .catch(() => {
        setSyncStatus("🟡 시트 연결 실패 — 저장된 로컬 자료로 표시 중 (명단 " + students.length + "명 · 기록 " + records.length + "건)");
        renderAll();
      });
  }
  function postToSheet(payload) {
    return fetch(SHEET_API_URL, {
      method: "POST",
      mode: "no-cors",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify(payload)
    }).then(() => {
      setTimeout(syncFromSheet, 1200);
    }).catch(() => {
      setSyncStatus("🟡 시트 전송 실패 — 로컬에만 저장됨");
    });
  }

  // ---------- 필터/순위 계산 ----------
  function filteredRecords() {
    const ev = currentEvent();
    const now = new Date();
    return records.filter((r) => {
      const yd = parseDate(r.date); if (!yd || yd.getFullYear() !== selectedYear) return false;
      if (r.event !== ev.name) return false;
      if (ev.durations && fDuration != null && Number(r.duration) !== fDuration) return false;
      if (fGroup !== "all" && r.group !== fGroup) return false;
      if (fName && String(r.name).indexOf(fName) === -1) return false;
      const d = parseDate(r.date);
      if (fPeriod === "year" && (!d || d.getFullYear() !== now.getFullYear())) return false;
      if (fPeriod === "month" && (!d || d.getFullYear() !== now.getFullYear() || d.getMonth() !== now.getMonth())) return false;
      if (fPeriod === "30d" && (!d || (now - d) > 30 * 86400000)) return false;
      return true;
    });
  }
  function better(a, b, lowerBetter) { return lowerBetter ? a < b : a > b; }

  function renderBoard() {
    const ev = currentEvent();
    // 종목 칩
    const ef = $("eventFilter");
    ef.innerHTML = "";
    events.forEach((e) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip-btn" + (e.id === fEventId ? " selected" : "");
      b.textContent = e.name;
      b.addEventListener("click", () => { fEventId = e.id; fDuration = null; save(); renderBoard(); });
      ef.appendChild(b);
    });
    // 시간 칩
    const df = $("durationFilter");
    df.innerHTML = "";
    if (ev.durations) {
      const mk = (label, val) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip-btn small" + (fDuration === val ? " selected" : "");
        b.textContent = label;
        b.addEventListener("click", () => { fDuration = val; renderBoard(); });
        df.appendChild(b);
      };
      mk("시간 전체", null);
      ev.durations.forEach((d) => mk(d + "초", d));
    }
    // 기간 칩
    const pf = $("periodFilter");
    pf.innerHTML = "";
    [["all", "전체 기간"], ["year", "올해"], ["month", "이번 달"], ["30d", "최근 30일"]].forEach(([val, label]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip-btn small" + (fPeriod === val ? " selected" : "");
      b.textContent = label;
      b.addEventListener("click", () => { fPeriod = val; renderBoard(); });
      pf.appendChild(b);
    });
    // 부 칩
    const gf = $("groupFilter");
    gf.innerHTML = "";
    const groups = [...new Set(students.map((s) => s.group).filter(Boolean))];
    records.forEach((r) => { if (r.group && !groups.includes(r.group)) groups.push(r.group); });
    [["all", "전체 부"]].concat(groups.map((g) => [g, g])).forEach(([val, label]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip-btn small" + (fGroup === val ? " selected" : "");
      b.textContent = label;
      b.addEventListener("click", () => { fGroup = val; renderBoard(); });
      gf.appendChild(b);
    });

    // 학생별 최고 기록
    const list = filteredRecords();
    const byStudent = new Map();
    list.forEach((r) => {
      const key = r.name + "|" + (r.group || "");
      const cur = byStudent.get(key);
      if (!cur || better(Number(r.value), Number(cur.best.value), ev.lowerBetter)) {
        byStudent.set(key, { name: r.name, group: r.group || "", best: r, all: cur ? cur.all.concat(r) : [r] });
      } else {
        cur.all.push(r);
      }
    });
    const rows = [...byStudent.values()].sort((a, b) =>
      ev.lowerBetter ? Number(a.best.value) - Number(b.best.value) : Number(b.best.value) - Number(a.best.value));

    // 요약
    $("sumCount").textContent = list.length;
    $("sumPeople").textContent = rows.length + "명";
    const unit = (rows[0] && rows[0].best.unit) || ev.unit;
    $("sumBest").textContent = rows.length ? fmtNum(rows[0].best.value) + unit : "-";
    $("sumAvg").textContent = rows.length
      ? fmtNum(rows.reduce((a, r) => a + Number(r.best.value), 0) / rows.length) + unit : "-";

    // 순위표 (동점 공동순위)
    const rl = $("rankList");
    rl.innerHTML = "";
    if (!rows.length) {
      rl.innerHTML = '<div class="empty-msg">아직 기록이 없어요. 기록 입력·관리에서 첫 기록을 넣어 보세요!</div>';
      return;
    }
    const medals = { 1: "🥇", 2: "🥈", 3: "🥉" };
    let rank = 0, prevValue = null;
    rows.forEach((row, i) => {
      const v = Number(row.best.value);
      if (prevValue === null || v !== prevValue) { rank = i + 1; prevValue = v; }
      const div = document.createElement("div");
      div.className = "rank-row" + (rank <= 3 ? " rank-" + rank : "");
      // NEW 배지: 최고 기록이 최근 7일 내 + 이전 기록보다 향상
      let badge = "";
      const bestDate = parseDate(row.best.date);
      if (bestDate && (Date.now() - bestDate) <= 7 * 86400000) {
        const earlier = row.all.filter((r) => r !== row.best && parseDate(r.date) && parseDate(r.date) < bestDate);
        if (earlier.length) {
          const prevBest = earlier.reduce((acc, r) =>
            better(Number(r.value), acc, ev.lowerBetter) ? Number(r.value) : acc,
            Number(earlier[0].value));
          const diff = ev.lowerBetter ? prevBest - v : v - prevBest;
          if (diff > 0) badge = '<span class="new-badge">NEW! (+' + fmtNum(diff) + ")</span>";
        }
      }
      div.innerHTML =
        '<span class="col-rank">' + (medals[rank] || rank) + "</span>" +
        '<span class="col-name"></span>' +
        '<span class="col-group"></span>' +
        '<span class="col-value">' + fmtNum(v) + (row.best.unit || ev.unit) + badge + "</span>" +
        '<span class="col-date">' + String(row.best.date || "").slice(0, 10) + "</span>";
      div.querySelector(".col-name").textContent = row.name;
      div.querySelector(".col-group").textContent = row.group;
      rl.appendChild(div);
    });
  }

  // ---------- 관리 폼 ----------
  function groupList() {
    const groups = [...new Set(students.map((s) => s.group).filter(Boolean))];
    return groups.length ? groups : ["2시부", "3시부", "4시부", "5시부"];
  }
  function fillGroupSelect() {
    const sel = $("inGroup");
    const prev = sel.value;
    sel.innerHTML = "";
    groupList().forEach((g) => {
      const o = document.createElement("option");
      o.value = g; o.textContent = g;
      sel.appendChild(o);
    });
    if (prev && groupList().includes(prev)) sel.value = prev;
    fillNameSelect();
  }
  function fillNameSelect() {
    const sel = $("inName");
    const prev = sel.value;
    sel.innerHTML = "";
    students.filter((s) => s.group === $("inGroup").value).forEach((s) => {
      const o = document.createElement("option");
      o.value = s.name; o.textContent = s.name;
      sel.appendChild(o);
    });
    const custom = document.createElement("option");
    custom.value = "__custom__"; custom.textContent = "직접 입력…";
    sel.appendChild(custom);
    if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
    $("customNameField").style.display = sel.value === "__custom__" ? "" : "none";
  }
  function fillEventSelect() {
    const sel = $("inEvent");
    const prev = sel.value;
    sel.innerHTML = "";
    events.forEach((e) => {
      const o = document.createElement("option");
      o.value = e.id; o.textContent = e.name;
      sel.appendChild(o);
    });
    if (prev && events.some((e) => e.id === prev)) sel.value = prev;
    syncFormEventFields();
  }
  function formEvent() { return events.find((e) => e.id === $("inEvent").value) || events[0]; }
  function syncFormEventFields() {
    const ev = formEvent();
    if (ev.durations) {
      $("durationField").style.display = "";
      const sel = $("inDuration");
      const prev = sel.value;
      sel.innerHTML = "";
      ev.durations.forEach((d) => {
        const o = document.createElement("option");
        o.value = d; o.textContent = d + "초";
        sel.appendChild(o);
      });
      if (prev && ev.durations.includes(Number(prev))) sel.value = prev;
    } else {
      $("durationField").style.display = "none";
    }
    if (ev.units && ev.units.length > 1) {
      $("unitField").style.display = "";
      const sel = $("inUnit");
      const prev = sel.value;
      sel.innerHTML = "";
      ev.units.forEach((u) => {
        const o = document.createElement("option");
        o.value = u; o.textContent = u;
        sel.appendChild(o);
      });
      if (prev && ev.units.includes(prev)) sel.value = prev;
    } else {
      $("unitField").style.display = "none";
    }
    $("valueLabel").textContent = "기록 (" + (ev.units ? $("inUnit").value || ev.unit : ev.unit) + ")";
  }

  function renderRecordList() {
    const rl = $("recordList");
    rl.innerHTML = "";
    const sorted = records.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
    if (!sorted.length) {
      rl.innerHTML = '<div class="empty-msg">기록이 없어요</div>';
      return;
    }
    sorted.slice(0, 200).forEach((r) => {
      const div = document.createElement("div");
      div.className = "record-row";
      div.innerHTML =
        '<div class="record-main"><div class="record-title"></div><div class="record-sub"></div></div>' +
        '<div class="record-value">' + fmtNum(r.value) + (r.unit || "") + "</div>" +
        '<button type="button" class="ctrl-btn edit-btn">수정</button>' +
        '<button type="button" class="ctrl-btn danger del-btn">삭제</button>';
      div.querySelector(".record-title").textContent = r.name + " · " + r.event + (r.duration ? " " + r.duration + "초" : "");
      div.querySelector(".record-sub").textContent = String(r.date || "").slice(0, 10) + " · " + (r.group || "");
      div.querySelector(".edit-btn").addEventListener("click", () => startEdit(r));
      div.querySelector(".del-btn").addEventListener("click", () => deleteRecord(r));
      rl.appendChild(div);
    });
  }

  function startEdit(r) {
    editing = r;
    $("formTitle").textContent = "기록 수정";
    $("saveRecordBtn").textContent = "수정 저장";
    $("cancelEditBtn").style.display = "";
    if (groupList().includes(r.group)) $("inGroup").value = r.group;
    fillNameSelect();
    if ([...$("inName").options].some((o) => o.value === r.name)) {
      $("inName").value = r.name;
      $("customNameField").style.display = "none";
    } else {
      $("inName").value = "__custom__";
      $("inNameCustom").value = r.name;
      $("customNameField").style.display = "";
    }
    $("inDate").value = String(r.date || todayStr()).slice(0, 10);
    const ev = eventByName(r.event);
    if (ev) $("inEvent").value = ev.id;
    syncFormEventFields();
    if (r.duration) $("inDuration").value = r.duration;
    if (r.unit && [...$("inUnit").options].some((o) => o.value === r.unit)) $("inUnit").value = r.unit;
    $("inValue").value = r.value;
    showToast("수정할 기록을 불러왔어요");
  }
  function cancelEdit() {
    editing = null;
    $("formTitle").textContent = "기록 입력";
    $("saveRecordBtn").textContent = "저장";
    $("cancelEditBtn").style.display = "none";
    $("inValue").value = "";
  }

  function saveRecord() { if (selectedYear < new Date().getFullYear()) { showToast('이전 연도는 읽기 전용입니다.'); return; }
    const ev = formEvent();
    const name = $("inName").value === "__custom__" ? $("inNameCustom").value.trim() : $("inName").value;
    const value = Number($("inValue").value);
    if (!name) { showToast("이름을 선택하거나 입력해 주세요"); return; }
    if (!$("inValue").value || !isFinite(value)) { showToast("기록 값을 입력해 주세요"); return; }
    const rec = {
      date: $("inDate").value || todayStr(),
      group: $("inGroup").value,
      name,
      category: ev.name,
      event: ev.name,
      duration: ev.durations ? Number($("inDuration").value) : "",
      value,
      unit: ev.units ? $("inUnit").value : ev.unit
    };
    if (editing) {
      const rowNumber = editing.rowNumber;
      Object.assign(editing, rec);
      save();
      if (rowNumber) postToSheet(Object.assign({ action: "update", rowNumber }, rec));
      showToast("기록을 수정했어요");
      cancelEdit();
    } else {
      rec.localId = "local_" + Date.now();
      records.push(rec);
      save();
      postToSheet(Object.assign({ action: "add" }, rec));
      showToast(name + " 기록 저장! " + fmtNum(value) + rec.unit);
      tone(880, 180);
      $("inValue").value = "";
    }
    renderAll();
  }
  function deleteRecord(r) { if (selectedYear < new Date().getFullYear()) { showToast('이전 연도는 읽기 전용입니다.'); return; }
    if (!confirm(r.name + " · " + r.event + " " + fmtNum(r.value) + (r.unit || "") + " 기록을 삭제할까요?")) return;
    records = records.filter((x) => x !== r);
    save();
    if (r.rowNumber) postToSheet({ action: "delete", rowNumber: r.rowNumber });
    if (editing === r) cancelEdit();
    showToast("기록을 삭제했어요");
    renderAll();
  }

  function exportCsv() {
    const head = ["측정일", "부", "이름", "종목", "시간(초)", "기록", "단위"];
    const lines = [head.join(",")].concat(
      records.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)))
        .map((r) => [r.date, r.group, r.name, r.event, r.duration || "", r.value, r.unit || ""]
          .map((v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"').join(","))
    );
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "기록실_" + todayStr() + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    showToast("CSV 파일을 내려받았어요");
  }


  // ---------- 공통 헬퍼 (빠른 입력·기록표·성장) ----------
  const FALLBACK_GOALS = { "줄넘기": 100, "셔틀런": 50, "제자리 멀리뛰기": 150, "윗몸일으키기": 30, "발차기": 50, "팔굽혀펴기": 20, "스쿼트": 30, "50m 달리기": 10, "플랭크": 60 };
  function isReadOnlyYear() { return selectedYear < new Date().getFullYear(); }
  function evOf(id) { return events.find((e) => e.id === id) || events[0]; }
  function goalKey(name, ev, duration) { return name + "|" + ev.name + "|" + (duration || ""); }
  function goalFor(name, ev, duration) {
    const g = Number(goals[goalKey(name, ev, duration)]);
    if (isFinite(g) && g > 0) return g;
    const d = Number(ev.defaultGoal);
    return isFinite(d) && d > 0 ? d : (FALLBACK_GOALS[ev.name] || 0);
  }
  function eventRecords(ev, duration) {
    return records.filter((r) => r.event === ev.name &&
      (!ev.durations || duration == null || Number(r.duration) === Number(duration)));
  }
  function bestOf(list, lowerBetter) {
    if (!list.length) return null;
    return list.reduce((acc, r) => better(Number(r.value), Number(acc.value), lowerBetter) ? r : acc, list[0]);
  }
  function fillSelect(sel, items, value) {
    sel.innerHTML = "";
    items.forEach(([v, label]) => {
      const o = document.createElement("option");
      o.value = v; o.textContent = label;
      sel.appendChild(o);
    });
    if (items.some(([v]) => String(v) === String(value))) sel.value = value;
    return sel.value;
  }
  function fillGroupFilter(sel, value) {
    const groups = [...new Set(students.map((x) => x.group).filter(Boolean))];
    records.forEach((r) => { if (r.group && !groups.includes(r.group)) groups.push(r.group); });
    const list = groups.length ? groups : groupList();
    return fillSelect(sel, [["all", "전체"]].concat(list.map((g) => [g, g])), value);
  }
  function syncDurationSelect(fieldEl, sel, ev, value) {
    if (ev.durations && ev.durations.length) {
      fieldEl.style.display = "";
      let v = ev.durations.includes(Number(value)) ? Number(value) : null;
      if (v == null) {
        // 기록이 가장 많은 시간을 기본으로 (지난 기록이 바로 보이게)
        v = ev.durations.slice().sort((a, b) =>
          records.filter((r) => r.event === ev.name && Number(r.duration) === b).length -
          records.filter((r) => r.event === ev.name && Number(r.duration) === a).length)[0];
      }
      fillSelect(sel, ev.durations.map((d) => [d, d + "초"]), v);
      return Number(sel.value);
    }
    fieldEl.style.display = "none";
    return null;
  }
  function rosterNames(group) {
    let list = students.filter((x) => group === "all" || x.group === group)
      .map((x) => ({ name: x.name, group: x.group || "" }));
    if (!list.length) {
      const seen = new Map();
      records.forEach((r) => { if (group === "all" || r.group === group) seen.set(r.name, r.group || ""); });
      list = [...seen.entries()].map(([name, g]) => ({ name, group: g }));
    }
    return list;
  }
  function diffBadge(cur, prev, lowerBetter) {
    if (prev == null || !isFinite(prev)) return "";
    const diff = Math.round((cur - prev) * 10) / 10;
    if (diff === 0) return '<span class="diff-badge flat">=</span>';
    const improved = lowerBetter ? diff < 0 : diff > 0;
    const arrow = diff > 0 ? "▲" : "▼";
    return '<span class="diff-badge ' + (improved ? "up" : "down") + '">' + arrow + fmtNum(Math.abs(diff)) + "</span>";
  }

  // ---------- 빠른 입력 ----------
  function renderQuick() {
    if (!qEventId || !events.some((e) => e.id === qEventId)) qEventId = fEventId;
    if (!$("qDate").value) $("qDate").value = todayStr();
    qGroup = fillGroupFilter($("qGroup"), qGroup);
    fillSelect($("qEvent"), events.map((e) => [e.id, e.name]), qEventId);
    qEventId = $("qEvent").value;
    const ev = evOf(qEventId);
    qDuration = syncDurationSelect($("qDurationField"), $("qDuration"), ev, qDuration);
    const date = $("qDate").value || todayStr();
    const roster = rosterNames(qGroup);
    const evRecs = eventRecords(ev, qDuration);
    const grid = $("quickGrid");
    grid.innerHTML = "";
    if (!roster.length) {
      grid.innerHTML = '<div class="empty-msg">명단이 없어요. 먼저 새로고침으로 명단을 불러와 주세요.</div>';
    }
    roster.forEach((st) => {
      const mine = evRecs.filter((r) => r.name === st.name)
        .sort((a, b) => String(a.date).localeCompare(String(b.date)));
      const todayRec = mine.filter((r) => String(r.date).slice(0, 10) === date).pop() || null;
      const prevRec = mine.filter((r) => String(r.date).slice(0, 10) < date).pop() || null;
      const card = document.createElement("div");
      card.className = "quick-card" + (todayRec ? " done" : "");
      card.innerHTML =
        '<div class="quick-name"></div>' +
        '<div class="quick-prev">' + (prevRec ? "지난 " + fmtNum(prevRec.value) + (prevRec.unit || ev.unit) : "지난 기록 없음") + "</div>" +
        '<div class="quick-input-row"><input type="number" inputmode="decimal" class="quick-input" placeholder="0" /><span class="quick-unit">' + ev.unit + '</span><span class="quick-badge"></span></div>';
      card.querySelector(".quick-name").textContent = st.name + (st.group ? " · " + st.group : "");
      const input = card.querySelector(".quick-input");
      const badge = card.querySelector(".quick-badge");
      if (todayRec) {
        input.value = todayRec.value;
        input.dataset.saved = String(todayRec.value);
        badge.innerHTML = diffBadge(Number(todayRec.value), prevRec ? Number(prevRec.value) : null, ev.lowerBetter);
      }
      input.disabled = isReadOnlyYear();
      const commit = () => {
        if (isReadOnlyYear()) { showToast("이전 연도는 읽기 전용입니다."); return; }
        const raw = input.value.trim();
        if (!raw || input.dataset.saved === raw) return;
        const value = Number(raw);
        if (!isFinite(value)) return;
        const existing = records.filter((r) => r.name === st.name && r.event === ev.name &&
          String(r.date).slice(0, 10) === date &&
          (!ev.durations || Number(r.duration) === Number(qDuration))).pop();
        if (existing) {
          existing.value = value; existing.unit = ev.unit; existing.group = st.group || existing.group;
          if (existing.rowNumber) postToSheet(Object.assign({ action: "update", rowNumber: existing.rowNumber }, existing));
        } else {
          const rec = { date, group: st.group, name: st.name, category: ev.name, event: ev.name,
            duration: ev.durations ? Number(qDuration) : "", value, unit: ev.unit, localId: "local_" + Date.now() + "_" + st.name };
          records.push(rec);
          postToSheet(Object.assign({ action: "add" }, rec));
        }
        input.dataset.saved = raw;
        card.classList.add("done");
        badge.innerHTML = diffBadge(value, prevRec ? Number(prevRec.value) : null, ev.lowerBetter);
        save();
        tone(880, 120);
        renderQuickSummary(ev, date);
      };
      input.addEventListener("change", commit);
      input.addEventListener("keydown", (e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        commit();
        const inputs = [...grid.querySelectorAll(".quick-input")];
        const next = inputs[inputs.indexOf(input) + 1];
        if (next) { next.focus(); next.select(); }
      });
      grid.appendChild(card);
    });
    renderQuickSummary(ev, date);
  }
  function renderQuickSummary(ev, date) {
    const list = eventRecords(ev, qDuration).filter((r) => String(r.date).slice(0, 10) === date &&
      (qGroup === "all" || r.group === qGroup));
    const sum = list.reduce((a, r) => a + Number(r.value), 0);
    const best = bestOf(list, ev.lowerBetter);
    const achieved = list.filter((r) => {
      const g = goalFor(r.name, ev, qDuration);
      return g > 0 && (ev.lowerBetter ? Number(r.value) <= g : Number(r.value) >= g);
    }).length;
    $("quickSummary").innerHTML =
      "<span>입력 <b>" + list.length + "명</b></span><span>합계 <b>" + fmtNum(sum) + "</b></span>" +
      "<span>평균 <b>" + (list.length ? fmtNum(sum / list.length) : "-") + "</b></span>" +
      "<span>최고 <b>" + (best ? fmtNum(best.value) + ev.unit : "-") + "</b></span>" +
      "<span>목표 달성 <b>" + achieved + "명</b></span>";
  }

  // ---------- 기록표 ----------
  function renderTable() {
    if (!tEventId || !events.some((e) => e.id === tEventId)) tEventId = fEventId;
    const pf = $("tablePeriodFilter");
    pf.innerHTML = "";
    [["month", "이번 달"], ["3m", "최근 3개월"], ["year", "올해"]].forEach(([val, label]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip-btn small" + (tPeriod === val ? " selected" : "");
      b.textContent = label;
      b.addEventListener("click", () => { tPeriod = val; renderTable(); });
      pf.appendChild(b);
    });
    fillSelect($("tEvent"), events.map((e) => [e.id, e.name]), tEventId);
    tEventId = $("tEvent").value;
    const ev = evOf(tEventId);
    tDuration = syncDurationSelect($("tDurationField"), $("tDuration"), ev, tDuration);
    tGroup = fillGroupFilter($("tGroup"), tGroup);
    const now = new Date();
    const from = tPeriod === "month" ? new Date(now.getFullYear(), now.getMonth(), 1)
      : tPeriod === "3m" ? new Date(now.getTime() - 92 * 86400000)
      : new Date(now.getFullYear(), 0, 1);
    const list = eventRecords(ev, tDuration).filter((r) => {
      const d = parseDate(r.date);
      return d && d >= from && d.getFullYear() === selectedYear && (tGroup === "all" || r.group === tGroup);
    });
    const dates = [...new Set(list.map((r) => String(r.date).slice(0, 10)))].sort();
    const byName = new Map();
    list.forEach((r) => {
      if (!byName.has(r.name)) byName.set(r.name, { name: r.name, group: r.group || "", recs: [] });
      byName.get(r.name).recs.push(r);
    });
    const wrap = $("recordTableWrap");
    if (!dates.length || !byName.size) {
      wrap.innerHTML = '<div class="empty-msg">이 기간에는 기록이 없어요.</div>';
      return;
    }
    let html = '<table class="record-table"><thead><tr><th class="sticky-col">이름</th>' +
      dates.map((d) => "<th>" + Number(d.slice(5, 7)) + "/" + Number(d.slice(8, 10)) + "</th>").join("") +
      "<th>횟수</th><th>합계</th><th>평균</th><th>최고</th><th>목표</th><th>달성률</th></tr></thead><tbody>";
    [...byName.values()].sort((a, b) => a.name.localeCompare(b.name, "ko")).forEach((row) => {
      const best = bestOf(row.recs, ev.lowerBetter);
      const sum = row.recs.reduce((a, r) => a + Number(r.value), 0);
      const goal = goalFor(row.name, ev, tDuration);
      const rate = goal > 0 && best ? Math.round((ev.lowerBetter ? goal / Number(best.value) : Number(best.value) / goal) * 100) : null;
      html += '<tr><td class="sticky-col table-name"></td>';
      dates.forEach((d) => {
        const dayRecs = row.recs.filter((r) => String(r.date).slice(0, 10) === d);
        const dayBest = bestOf(dayRecs, ev.lowerBetter);
        const isBest = dayBest && best && Number(dayBest.value) === Number(best.value);
        html += '<td class="' + (isBest ? "cell-best" : "") + '">' + (dayBest ? fmtNum(dayBest.value) : "-") + "</td>";
      });
      html += "<td>" + row.recs.length + "</td><td>" + fmtNum(sum) + "</td><td>" + fmtNum(sum / row.recs.length) + "</td>" +
        '<td class="cell-best">' + fmtNum(best.value) + ev.unit + "</td>" +
        '<td><button type="button" class="goal-btn" data-goal-name="">' + (goal > 0 ? fmtNum(goal) + ev.unit : "설정") + "</button></td>" +
        "<td>" + (rate == null ? "-" : rate + "%") + "</td></tr>";
    });
    html += "</tbody></table>";
    wrap.innerHTML = html;
    const names = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name, "ko"));
    wrap.querySelectorAll(".table-name").forEach((td, i) => { td.textContent = names[i].name + (names[i].group ? " · " + names[i].group : ""); });
    wrap.querySelectorAll(".goal-btn").forEach((btn, i) => {
      btn.addEventListener("click", () => {
        const name = names[i].name;
        const cur = goalFor(name, ev, tDuration);
        const input = prompt(name + " 학생의 " + ev.name + " 목표 (" + ev.unit + ")", cur > 0 ? cur : "");
        if (input == null) return;
        const v = Number(input);
        if (!isFinite(v) || v <= 0) { delete goals[goalKey(name, ev, tDuration)]; }
        else goals[goalKey(name, ev, tDuration)] = v;
        save();
        renderTable();
      });
    });
  }

  // ---------- 성장 그래프 ----------
  function renderGrowth() {
    if (!gEventId || !events.some((e) => e.id === gEventId)) gEventId = fEventId;
    fillSelect($("gEvent"), events.map((e) => [e.id, e.name]), gEventId);
    gEventId = $("gEvent").value;
    const ev = evOf(gEventId);
    gDuration = syncDurationSelect($("gDurationField"), $("gDuration"), ev, gDuration);
    const pf = $("growthPeriodFilter");
    pf.innerHTML = "";
    [[3, "3개월"], [6, "6개월"], [12, "1년"]].forEach(([val, label]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip-btn small" + (gPeriod === val ? " selected" : "");
      b.textContent = label;
      b.addEventListener("click", () => { gPeriod = val; renderGrowth(); });
      pf.appendChild(b);
    });
    const names = rosterNames("all").filter((x) => !gSearch || x.name.indexOf(gSearch) !== -1);
    const box = $("growthStudents");
    box.innerHTML = "";
    names.forEach((st) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "growth-student" + (gName === st.name ? " selected" : "");
      b.textContent = st.name + (st.group ? " · " + st.group : "");
      b.addEventListener("click", () => { gName = st.name; renderGrowth(); });
      box.appendChild(b);
    });
    if (!gName && names.length) gName = names[0].name;
    $("growthName").textContent = gName ? gName + " · " + ev.name + (gDuration ? " " + gDuration + "초" : "") : "학생을 선택해 주세요";
    const from = new Date(Date.now() - gPeriod * 30.44 * 86400000);
    const mine = eventRecords(ev, gDuration).filter((r) => r.name === gName && parseDate(r.date) && parseDate(r.date) >= from)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    // 날짜별 최고값 한 점
    const byDate = new Map();
    mine.forEach((r) => {
      const d = String(r.date).slice(0, 10);
      const cur = byDate.get(d);
      if (!cur || better(Number(r.value), Number(cur.value), ev.lowerBetter)) byDate.set(d, r);
    });
    const points = [...byDate.entries()].map(([d, r]) => ({ date: d, value: Number(r.value) }));
    const chart = $("growthChart");
    const badge = $("growthBadge");
    if (!points.length) {
      chart.innerHTML = '<div class="empty-msg">이 기간에는 기록이 없어요.</div>';
      badge.textContent = "";
      return;
    }
    const first = points[0].value, last = points[points.length - 1].value;
    const change = Math.round((last - first) * 10) / 10;
    const improved = ev.lowerBetter ? change < 0 : change > 0;
    badge.innerHTML = points.length < 2 ? "첫 기록 " + fmtNum(first) + ev.unit
      : "처음보다 " + (change === 0 ? "=" : (change > 0 ? "▲" : "▼") + fmtNum(Math.abs(change))) + ev.unit;
    badge.className = "growth-badge " + (change === 0 ? "flat" : improved ? "up" : "down");
    const W = 760, H = 380, padL = 64, padR = 30, padT = 36, padB = 48;
    const vals = points.map((x) => x.value);
    let min = Math.min(...vals), max = Math.max(...vals);
    if (min === max) { min -= 1; max += 1; }
    const span = max - min; min -= span * 0.12; max += span * 0.12;
    const x = (i) => padL + (points.length === 1 ? (W - padL - padR) / 2 : i * (W - padL - padR) / (points.length - 1));
    const y = (v) => padT + (max - v) / (max - min) * (H - padT - padB);
    const line = points.map((pt, i) => x(i).toFixed(1) + "," + y(pt.value).toFixed(1)).join(" ");
    let svg = '<svg viewBox="0 0 ' + W + " " + H + '" class="growth-svg" role="img">';
    [0, 0.5, 1].forEach((t) => {
      const v = min + (max - min) * t, yy = y(v);
      svg += '<line x1="' + padL + '" y1="' + yy + '" x2="' + (W - padR) + '" y2="' + yy + '" class="grid-line"/>' +
        '<text x="' + (padL - 10) + '" y="' + (yy + 6) + '" class="axis-text" text-anchor="end">' + fmtNum(v) + "</text>";
    });
    if (points.length > 1) svg += '<polyline points="' + line + '" class="growth-line"/>';
    points.forEach((pt, i) => {
      svg += '<circle cx="' + x(i) + '" cy="' + y(pt.value) + '" r="8" class="growth-dot"/>' +
        '<text x="' + x(i) + '" y="' + (y(pt.value) - 16) + '" class="point-text" text-anchor="middle">' + fmtNum(pt.value) + "</text>" +
        '<text x="' + x(i) + '" y="' + (H - 14) + '" class="axis-text" text-anchor="middle">' +
        Number(pt.date.slice(5, 7)) + "/" + Number(pt.date.slice(8, 10)) + "</text>";
    });
    svg += "</svg>";
    chart.innerHTML = svg;
  }

  // ---------- PIN ----------
  let pinMode = "unlock"; // unlock | change-new | change-confirm
  let pinBuffer = "";
  let pinFirst = "";
  function openPin(mode) {
    pinMode = mode;
    pinBuffer = "";
    pinFirst = "";
    $("pinTitle").textContent =
      mode === "unlock" ? "🔒 PIN 입력" :
      mode === "change-new" ? "새 PIN 입력 (4자리)" : "새 PIN 한 번 더 입력";
    renderPinDots();
    $("pinModal").style.display = "flex";
  }
  function renderPinDots() {
    $("pinDots").textContent = [0, 1, 2, 3].map((i) => (i < pinBuffer.length ? "●" : "○")).join(" ");
  }
  function pinPress(key) {
    if (key === "del") { pinBuffer = pinBuffer.slice(0, -1); renderPinDots(); return; }
    if (pinBuffer.length >= 4) return;
    pinBuffer += key;
    renderPinDots();
    if (pinBuffer.length < 4) return;
    setTimeout(() => {
      if (pinMode === "unlock") {
        if (pinBuffer === pin) {
          unlocked = true;
          $("pinModal").style.display = "none";
          showTab(pendingTab);
          tone(880, 150);
        } else {
          showToast("PIN이 맞지 않아요");
          pinBuffer = ""; renderPinDots();
        }
      } else if (pinMode === "change-new") {
        pinFirst = pinBuffer;
        pinMode = "change-confirm";
        pinBuffer = "";
        $("pinTitle").textContent = "새 PIN 한 번 더 입력";
        renderPinDots();
      } else {
        if (pinBuffer === pinFirst) {
          pin = pinBuffer;
          save();
          $("pinModal").style.display = "none";
          showToast("PIN을 변경했어요");
        } else {
          showToast("두 번 입력한 PIN이 달라요. 다시 해 주세요");
          openPin("change-new");
        }
      }
    }, 150);
  }
  (function buildPinPad() {
    const pad = $("pinPad");
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "del"].forEach((k) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pin-key";
      b.textContent = k === "del" ? "⌫" : k;
      b.style.visibility = k === "" ? "hidden" : "";
      b.addEventListener("click", () => pinPress(k));
      pad.appendChild(b);
    });
  })();

  // ---------- 탭 ----------
  const TAB_VIEWS = { board: "boardView", quick: "quickView", table: "tableView", growth: "growthView", manage: "manageView" };
  const TAB_BTNS = { board: "tabBoardBtn", quick: "tabQuickBtn", table: "tabTableBtn", growth: "tabGrowthBtn", manage: "tabManageBtn" };
  function showTab(tab) {
    if ((tab === "quick" || tab === "manage") && !unlocked && !(window.CoachSession && CoachSession.has())) {
      pendingTab = tab;
      openPin("unlock");
      return;
    }
    if (window.CoachSession && CoachSession.has()) unlocked = true;
    currentTab = tab;
    Object.entries(TAB_VIEWS).forEach(([key, id]) => { $(id).style.display = key === tab ? "flex" : "none"; });
    Object.entries(TAB_BTNS).forEach(([key, id]) => { $(id).classList.toggle("selected", key === tab); });
    if (tab === "board") renderBoard();
    else if (tab === "quick") renderQuick();
    else if (tab === "table") renderTable();
    else if (tab === "growth") renderGrowth();
    else if (tab === "manage") { fillGroupSelect(); fillEventSelect(); renderRecordList(); }
  }
  function showBoard() { showTab("board"); }
  function showManage() { showTab("manage"); }
  function renderAll() {
    renderBoard();
    if (currentTab === "quick") {
      // 입력 중 시트 동기화가 화면을 다시 그려 포커스·입력값을 날리지 않게 보호
      const ae = document.activeElement;
      if (!(ae && ae.classList && ae.classList.contains("quick-input"))) renderQuick();
    }
    else if (currentTab === "table") renderTable();
    else if (currentTab === "growth") renderGrowth();
    else if (currentTab === "manage") { fillGroupSelect(); renderRecordList(); }
  }

  // ---------- 이벤트 연결 ----------
  $("homeBtn").addEventListener("click", () => { location.href = "../../index.html"; });
  $("tabBoardBtn").addEventListener("click", () => showTab("board"));
  $("tabQuickBtn").addEventListener("click", () => showTab("quick"));
  $("tabTableBtn").addEventListener("click", () => showTab("table"));
  $("tabGrowthBtn").addEventListener("click", () => showTab("growth"));
  $("tabManageBtn").addEventListener("click", () => showTab("manage"));
  $("qDate").addEventListener("change", renderQuick);
  $("qGroup").addEventListener("change", (e) => { qGroup = e.target.value; renderQuick(); });
  $("qEvent").addEventListener("change", (e) => { qEventId = e.target.value; qDuration = null; renderQuick(); });
  $("qDuration").addEventListener("change", (e) => { qDuration = Number(e.target.value); renderQuick(); });
  $("tEvent").addEventListener("change", (e) => { tEventId = e.target.value; tDuration = null; renderTable(); });
  $("tDuration").addEventListener("change", (e) => { tDuration = Number(e.target.value); renderTable(); });
  $("tGroup").addEventListener("change", (e) => { tGroup = e.target.value; renderTable(); });
  $("gEvent").addEventListener("change", (e) => { gEventId = e.target.value; gDuration = null; renderGrowth(); });
  $("gDuration").addEventListener("change", (e) => { gDuration = Number(e.target.value); renderGrowth(); });
  $("growthSearch").addEventListener("input", (e) => { gSearch = e.target.value.trim(); renderGrowth(); });
  function openTimerOverlay(title, src) {
    $("timerTitle").textContent = title;
    $("timerFrame").src = src;
    $("timerOverlay").style.display = "flex";
  }
  $("openStopwatchBtn").addEventListener("click", () => openTimerOverlay("⏱ 스톱워치", "../stopwatch/index.html"));
  $("openTimerBtn").addEventListener("click", () => openTimerOverlay("⏲ 수업 타이머", "../class-timer/index.html"));
  $("timerCloseBtn").addEventListener("click", () => {
    $("timerOverlay").style.display = "none";
    $("timerFrame").src = "about:blank";
  });
  document.querySelectorAll("[data-quick-add]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const [name, unit, lower] = btn.dataset.quickAdd.split("|");
      $("evName").value = name;
      $("evUnit").value = unit;
      $("evLowerBetter").checked = lower === "1";
      if (!$("evGoal").value && FALLBACK_GOALS[name]) $("evGoal").value = FALLBACK_GOALS[name];
      showToast("'" + name + "' 정보를 채웠어요. 추가를 눌러 주세요");
    });
  });
  $("pinCancelBtn").addEventListener("click", () => { $("pinModal").style.display = "none"; });
  $("nameSearch").addEventListener("input", (e) => { fName = e.target.value.trim(); renderBoard(); });
  $("inGroup").addEventListener("change", fillNameSelect);
  $("inName").addEventListener("change", () => {
    $("customNameField").style.display = $("inName").value === "__custom__" ? "" : "none";
  });
  $("inEvent").addEventListener("change", syncFormEventFields);
  $("inUnit").addEventListener("change", syncFormEventFields);
  $("saveRecordBtn").addEventListener("click", saveRecord);
  $("cancelEditBtn").addEventListener("click", cancelEdit);
  $("syncBtn").addEventListener("click", syncFromSheet);
  $("csvBtn").addEventListener("click", exportCsv);
  $("changePinBtn").addEventListener("click", () => openPin("change-new"));
  $("addEventBtn").addEventListener("click", () => { $("eventModal").style.display = "flex"; });
  $("deleteEventBtn").addEventListener("click", () => {
    const ev = formEvent();
    if (!ev.custom) { showToast("기본 종목은 삭제할 수 없어요"); return; }
    if (!confirm("'" + ev.name + "' 종목을 삭제할까요? (기존 기록은 남아요)")) return;
    events = events.filter((e) => e.id !== ev.id);
    if (fEventId === ev.id) fEventId = events[0].id;
    save();
    fillEventSelect();
    renderBoard();
    showToast("종목을 삭제했어요");
  });
  $("evCancelBtn").addEventListener("click", () => { $("eventModal").style.display = "none"; });
  $("evUseDuration").addEventListener("change", (e) => {
    $("evDurationsField").style.display = e.target.checked ? "" : "none";
  });
  $("evSaveBtn").addEventListener("click", () => {
    const name = $("evName").value.trim();
    const unit = $("evUnit").value.trim() || "회";
    if (!name) { showToast("종목 이름을 입력해 주세요"); return; }
    if (events.some((e) => e.name === name)) { showToast("이미 있는 종목이에요"); return; }
    let durations = null;
    if ($("evUseDuration").checked) {
      durations = $("evDurations").value.split(/[,\s]+/).map(Number).filter((n) => n > 0);
      if (!durations.length) durations = [30, 60];
    }
    const goalVal = Number($("evGoal").value);
    events.push({
      id: "custom_" + Date.now(), name, unit, durations,
      lowerBetter: $("evLowerBetter").checked, custom: true,
      defaultGoal: isFinite(goalVal) && goalVal > 0 ? goalVal : (FALLBACK_GOALS[name] || 0)
    });
    save();
    $("eventModal").style.display = "none";
    $("evName").value = ""; $("evUnit").value = ""; $("evDurations").value = ""; $("evGoal").value = "";
    $("evUseDuration").checked = false; $("evLowerBetter").checked = false;
    $("evDurationsField").style.display = "none";
    fillEventSelect();
    renderBoard();
    showToast("'" + name + "' 종목을 추가했어요");
  });

  // ---------- 시작 ----------
  $("inDate").value = todayStr();
  fillGroupSelect();
  fillEventSelect();
  showBoard();
  setSyncStatus(syncStatus);
  syncFromSheet();
})();
