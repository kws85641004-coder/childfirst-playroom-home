(function () {
  "use strict";
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_attendance_check_v1";
  const SHEET_API_URL = "https://script.google.com/macros/s/AKfycbwpteq1It2MQ3cZ07YDR1mXUnZP2Vt2MXSxLExriM6ZcwGx7awb85EZ7dy6plqDamB7ow/exec";
  // 주의: 시트 측 Apps Script가 action:'attendance'를 처리하는지는 미확인.
  // 전송은 시도하되, 로컬 상태가 화면 표시의 기준이다.

  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");

  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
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
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 2200);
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

  // ---------- 상태 ----------
  const SLOTS = ["2시부", "3시부", "4시부", "5시부", "6시부", "휴원", "결석", "초기화"];
  let pin = "0000";
  let students = [];           // {name, group}
  let attendance = {};         // { "YYYY-MM-DD": { "이름|group": status } }
  let selectedSlot = "2시부";
  let currentDate = todayStr();
  let syncStatus = "연동 상태 확인 중…";
  let unlocked = false;
  let pinInput = "";
  let pinMode = "unlock";      // unlock | change-old | change-new | change-confirm
  let pinNew = "";

  function todayStr() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (typeof s.pin === "string" && s.pin) pin = s.pin;
    if (Array.isArray(s.students)) students = s.students;
    if (s.attendance && typeof s.attendance === "object") attendance = s.attendance;
    if (SLOTS.includes(s.selectedSlot)) selectedSlot = s.selectedSlot;
  } catch (e) {}

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ pin, students, attendance, selectedSlot })); } catch (e) {}
  }

  // 이름에서 괄호 메모 분리: "김도아 (금2)" → {name:"김도아", memo:"금2"}
  function splitName(raw) {
    const text = String(raw || "").trim();
    const m = text.match(/^(.*?)\s*[(（]([^)）]*)[)）]\s*$/);
    if (m && m[1].trim()) return { name: m[1].trim(), memo: m[2].trim() };
    return { name: text, memo: "" };
  }
  function studentKey(st) { return st.name + "|" + (st.group || ""); }
  function dayMap() {
    if (!attendance[currentDate]) attendance[currentDate] = {};
    return attendance[currentDate];
  }

  // ---------- 명단 로드 ----------
  async function loadStudents() {
    syncStatus = "출석부 불러오는 중…";
    renderSync();
    try {
      const res = await fetch(SHEET_API_URL + "?action=all&t=" + Date.now(), { method: "GET" });
      if (!res.ok) throw new Error("http " + res.status);
      const data = await res.json();
      if (!data || !data.ok || !Array.isArray(data.students)) throw new Error("bad response");
      students = data.students
        .map((s) => ({ name: String(s.name || "").trim(), group: String(s.group || "").trim() }))
        .filter((s) => s.name);
      syncStatus = "🟢 구글 시트 연동됨 · 명단 " + students.length + "명 · 출석 기록은 시트 전송을 시도합니다(시트 반영 여부는 확인 필요)";
      save();
    } catch (e) {
      syncStatus = students.length
        ? "🟡 시트 연결 실패 · 저장된 명단 " + students.length + "명으로 표시 중"
        : "🔴 시트 연결 실패 · 명단이 없습니다. 새로고침을 눌러 다시 시도해 주세요";
    }
    renderSync();
    renderGrid();
  }

  // ---------- 시트 기록 전송 ----------
  function sendAttendance(st, status) {
    // status: "2시부".."6시부" | "휴원" | "결석" | "대기"(초기화)
    const payload = {
      action: "attendance",
      date: currentDate,
      timeSlot: /시부$/.test(status) ? status : "",
      name: st.name,
      group: st.group || "",
      status: status
    };
    fetch(SHEET_API_URL, {
      method: "POST", mode: "no-cors",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    }).catch(() => {
      syncStatus = "🟡 시트 전송 실패 · 이 기기에는 저장되어 있습니다";
      renderSync();
    });
  }

  // ---------- 렌더 ----------
  function renderSync() { $("syncLine").textContent = syncStatus; }

  function renderSlots() {
    const wrap = $("slotGroup");
    wrap.innerHTML = "";
    SLOTS.forEach((slot) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "slot-btn" + (slot === selectedSlot ? " selected" : "") +
        (slot === "휴원" ? " slot-rest" : slot === "결석" ? " slot-absent" : slot === "초기화" ? " slot-reset" : "");
      btn.textContent = slot;
      btn.addEventListener("click", () => { selectedSlot = slot; save(); renderSlots(); tone(880, 60); });
      wrap.appendChild(btn);
    });
  }

  function renderGrid() {
    const grid = $("studentGrid");
    grid.innerHTML = "";
    const map = dayMap();
    let checked = 0;
    if (!students.length) {
      const div = document.createElement("div");
      div.className = "empty-msg";
      div.textContent = "명단이 없습니다. 새로고침을 눌러 출석부를 불러와 주세요.";
      grid.appendChild(div);
    }
    students.forEach((st) => {
      const status = map[studentKey(st)] || "대기";
      if (status !== "대기") checked++;
      const parts = splitName(st.name);
      const card = document.createElement("button");
      card.type = "button";
      card.className = "student-card" +
        (/시부$/.test(status) ? " st-present" : status === "휴원" ? " st-rest" : status === "결석" ? " st-absent" : "");
      const nameEl = document.createElement("div");
      nameEl.className = "student-name";
      nameEl.textContent = parts.name;
      card.appendChild(nameEl);
      if (parts.memo) {
        const memoEl = document.createElement("div");
        memoEl.className = "student-memo";
        memoEl.textContent = "(" + parts.memo + ")";
        card.appendChild(memoEl);
      }
      if (st.group) {
        const groupEl = document.createElement("div");
        groupEl.className = "student-group";
        groupEl.textContent = st.group;
        card.appendChild(groupEl);
      }
      const statusEl = document.createElement("div");
      statusEl.className = "student-status";
      statusEl.textContent = status;
      card.appendChild(statusEl);
      card.addEventListener("click", () => onCardTap(st));
      grid.appendChild(card);
    });
    $("countBadge").textContent = "출석 " + checked + "/" + students.length + "명";
  }

  function onCardTap(st) {
    const map = dayMap();
    const key = studentKey(st);
    if (selectedSlot === "초기화") {
      delete map[key];
      save();
      sendAttendance(st, "대기");
      tone(520, 80);
    } else {
      map[key] = selectedSlot;
      save();
      sendAttendance(st, selectedSlot);
      tone(selectedSlot === "결석" ? 392 : selectedSlot === "휴원" ? 659 : 988, 90);
    }
    renderGrid();
  }

  // ---------- PIN ----------
  function renderPin() {
    const dots = pinInput.split("").map(() => "●").join("") + "○".repeat(Math.max(0, 4 - pinInput.length));
    $("pinDots").textContent = dots;
    const notes = {
      "unlock": "초등관 출석부를 불러옵니다. 코치 PIN을 입력해 주세요.",
      "change-old": "PIN 변경: 현재 PIN을 입력해 주세요.",
      "change-new": "PIN 변경: 새 PIN 4자리를 입력해 주세요.",
      "change-confirm": "PIN 변경: 새 PIN을 한 번 더 입력해 주세요."
    };
    $("authNote").textContent = notes[pinMode] || notes.unlock;
  }
  function onPinKey(k) {
    if (k === "지움") { pinInput = pinInput.slice(0, -1); renderPin(); return; }
    if (k === "취소") { pinInput = ""; pinMode = "unlock"; renderPin(); return; }
    if (pinInput.length >= 4) return;
    pinInput += k;
    tone(880, 50);
    renderPin();
    if (pinInput.length < 4) return;
    const entered = pinInput;
    pinInput = "";
    if (pinMode === "unlock") {
      if (entered === pin) { enterCheck(); }
      else { showToast("PIN이 맞지 않습니다."); tone(220, 180); renderPin(); }
    } else if (pinMode === "change-old") {
      if (entered === pin) { pinMode = "change-new"; }
      else { showToast("현재 PIN이 맞지 않습니다."); pinMode = "unlock"; }
      renderPin();
    } else if (pinMode === "change-new") {
      pinNew = entered; pinMode = "change-confirm"; renderPin();
    } else if (pinMode === "change-confirm") {
      if (entered === pinNew) { pin = pinNew; save(); showToast("PIN이 변경되었습니다."); }
      else showToast("새 PIN이 서로 다릅니다. 다시 시도해 주세요.");
      pinNew = ""; pinMode = "unlock"; renderPin();
    }
  }
  function buildPinPad() {
    const pad = $("pinPad");
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "취소", "0", "지움"].forEach((k) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pin-key";
      btn.textContent = k;
      btn.addEventListener("click", () => onPinKey(k));
      pad.appendChild(btn);
    });
  }

  function enterCheck() {
    unlocked = true;
    $("authView").style.display = "none";
    $("checkView").style.display = "";
    $("dateInput").value = currentDate;
    renderSlots();
    renderGrid();
    renderSync();
    loadStudents();
  }
  function lock() {
    unlocked = false;
    pinInput = ""; pinMode = "unlock";
    $("checkView").style.display = "none";
    $("authView").style.display = "";
    renderPin();
  }

  // ---------- 이벤트 ----------
  $("authExitBtn").addEventListener("click", () => { window.location.href = "../../index.html"; });
  $("checkExitBtn").addEventListener("click", () => { window.location.href = "../../index.html"; });
  $("pinChangeBtn").addEventListener("click", () => { pinMode = "change-old"; pinInput = ""; renderPin(); });
  $("lockBtn").addEventListener("click", lock);
  $("reloadBtn").addEventListener("click", () => { loadStudents(); showToast("출석부를 다시 불러옵니다."); });
  $("dateInput").addEventListener("change", (e) => {
    if (e.target.value) { currentDate = e.target.value; renderGrid(); }
  });

  buildPinPad();
  renderPin();
})();
