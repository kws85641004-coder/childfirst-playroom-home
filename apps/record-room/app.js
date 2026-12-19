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
    { id: "jumprope", name: "줄넘기", unit: "회", durations: [30, 60, 120], lowerBetter: false },
    { id: "shuttle", name: "셔틀런", unit: "회", durations: null, lowerBetter: false },
    { id: "longjump", name: "제자리 멀리뛰기", unit: "cm", durations: null, lowerBetter: false },
    { id: "situp", name: "윗몸일으키기", unit: "회", durations: [30, 60], lowerBetter: false },
    { id: "kick", name: "발차기", unit: "회", units: ["회", "점"], durations: null, lowerBetter: false }
  ];

  // ---------- 상태 ----------
  let pin = "0000";
  let events = JSON.parse(JSON.stringify(DEFAULT_EVENTS));
  let students = []; // {name, group}
  let records = [];  // {date, group, name, category, event, duration, value, unit, rowNumber?, localId?}
  let syncStatus = "연동 상태 확인 중…";
  let selectedYear = new Date().getFullYear();
  let unlocked = !!(window.CoachSession && CoachSession.has());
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
  } catch (e) {}

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ pin, events, students, records, fEventId }));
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
          showManage();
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
  function showBoard() {
    $("boardView").style.display = "flex";
    $("manageView").style.display = "none";
    $("tabBoardBtn").classList.add("selected");
    $("tabManageBtn").classList.remove("selected");
    renderBoard();
  }
  function showManage() {
    $("boardView").style.display = "none";
    $("manageView").style.display = "flex";
    $("tabManageBtn").classList.add("selected");
    $("tabBoardBtn").classList.remove("selected");
    fillGroupSelect();
    fillEventSelect();
    renderRecordList();
  }
  function renderAll() {
    renderBoard();
    if ($("manageView").style.display !== "none") {
      fillGroupSelect();
      renderRecordList();
    }
  }

  // ---------- 이벤트 연결 ----------
  $("homeBtn").addEventListener("click", () => { location.href = "../../index.html"; });
  $("tabBoardBtn").addEventListener("click", showBoard);
  $("tabManageBtn").addEventListener("click", () => { if (unlocked) showManage(); else openPin("unlock"); });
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
    events.push({
      id: "custom_" + Date.now(), name, unit, durations,
      lowerBetter: $("evLowerBetter").checked, custom: true
    });
    save();
    $("eventModal").style.display = "none";
    $("evName").value = ""; $("evUnit").value = ""; $("evDurations").value = "";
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
