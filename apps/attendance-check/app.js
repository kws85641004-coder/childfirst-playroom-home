(function () {
  "use strict";
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_attendance_check_v1";
  // 예전 웹앱 서버 API 재사용: 월 탭 이름 행 x 날짜 열 셀에 2/휴 기록
  const API_BASE = "https://dojang-playroom.onrender.com";
  let specToken = "";
  try { specToken = sessionStorage.getItem("dojo-spec-session") || ""; } catch (e) {}
  async function specFetch(path, options) {
    options = options || {};
    const headers = Object.assign({}, options.body ? { "Content-Type": "application/json" } : {},
      specToken ? { "x-spec-session": specToken } : {});
    const res = await fetch(API_BASE + path, Object.assign({}, options, { headers }));
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { specToken = ""; try { sessionStorage.removeItem("dojo-spec-session"); } catch (e) {} const err = new Error("unauthorized"); err.code = 401; throw err; }
    if (!res.ok) throw new Error(data.error || ("요청 실패 (" + res.status + ")"));
    return data;
  }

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
  const SLOTS = ["2시부", "3시부", "4시부", "5시부", "6시부", "휴원", "초기화"];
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
    const reqDate = currentDate;
    const beforeLoad = Object.assign({}, attendance[reqDate] || {});
    try {
      const q = "?date=" + encodeURIComponent(reqDate);
      const results = await Promise.all([
        specFetch("/api/spec/roster" + q),
        specFetch("/api/spec/attendance" + q)
      ]);
      const roster = results[0], att = results[1];
      const list = Array.isArray(roster.students) && roster.students.length
        ? roster.students
        : (roster.names || []).map((n) => ({ name: n, group: "" }));
      students = list.map((x) => ({ name: String(x.name || "").trim(), group: String(x.group || "").trim() })).filter((x) => x.name);
      const map = {};
      const marks = att.attendance || {};
      students.forEach((st) => {
        const mark = String(marks[st.name] || "").trim();
        if (mark) map[studentKey(st)] = markToStatus(mark);
      });
      const localNow = attendance[reqDate] || {};
      Object.keys(localNow).forEach((k) => { if (localNow[k] !== beforeLoad[k]) map[k] = localNow[k]; });
      Object.keys(beforeLoad).forEach((k) => { if (!(k in localNow)) delete map[k]; });
      attendance[reqDate] = map;
      syncStatus = "🟢 출석부 연동됨 · 명단 " + students.length + "명 · 누르면 시트 칸에 바로 기록됩니다";
      save();
    } catch (e) {
      if (e.code === 401) { lock(); showToast("인증이 만료됐어요. PIN을 다시 입력해 주세요."); return; }
      syncStatus = students.length
        ? "🟡 출석부 연결 실패 · 저장된 명단 " + students.length + "명으로 표시 중 (기록은 실패할 수 있어요)"
        : "🔴 출석부 연결 실패 · 새로고침을 눌러 다시 시도해 주세요";
    }
    renderSync();
    renderGrid();
  }
  function markToStatus(mark) {
    if (/^[2-6]$/.test(mark)) return mark + "시부";
    if (mark === "휴") return "휴원";
    if (mark === "결") return "휴원";
    return mark;
  }
  function statusToMark(status) {
    if (/^[2-6]시부$/.test(status)) return status[0];
    if (status === "휴원") return "휴";
    
    return "";
  }

  // ---------- 시트 기록 전송 ----------
  async function sendAttendance(st, status, prevStatus) {
    try {
      await specFetch("/api/spec/attendance", {
        method: "POST",
        body: JSON.stringify({ date: currentDate, studentName: st.name, mark: statusToMark(status) })
      });
    } catch (e) {
      const map = dayMap(), key = studentKey(st);
      if (prevStatus && prevStatus !== "대기") map[key] = prevStatus; else delete map[key];
      save(); renderGrid();
      if (e.code === 401) { lock(); showToast("인증이 만료됐어요. PIN을 다시 입력해 주세요."); }
      else showToast(e.message || "시트 저장 중 오류가 발생했어요.");
    }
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
    const prevStatus = map[key] || "대기";
    if (selectedSlot === "초기화") {
      delete map[key];
      save();
      sendAttendance(st, "대기", prevStatus);
      tone(520, 80);
    } else {
      map[key] = selectedSlot;
      save();
      sendAttendance(st, selectedSlot, prevStatus);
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
      authWithPin(entered);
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

  async function authWithPin(entered) {
    try {
      const res = await fetch(API_BASE + "/api/spec/auth", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: entered })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        showToast(data.error === "too_many_attempts" ? "입력을 여러 번 틀렸어요. 잠시 후 다시 시도해 주세요." : "PIN이 맞지 않습니다.");
        tone(220, 180); renderPin(); return;
      }
      specToken = data.token;
      try { sessionStorage.setItem("dojo-spec-session", specToken); } catch (e) {}
      enterCheck();
    } catch (e) { showToast("서버와 연결하지 못했어요."); renderPin(); }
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
  $("pinChangeBtn").addEventListener("click", () => { showToast("PIN은 예전 웹앱 서버 설정을 따릅니다."); });
  $("lockBtn").addEventListener("click", lock);
  $("reloadBtn").addEventListener("click", () => { loadStudents(); showToast("출석부를 다시 불러옵니다."); });
  $("dateInput").addEventListener("change", (e) => {
    if (e.target.value) { currentDate = e.target.value; renderGrid(); loadStudents(); }
  });

  buildPinPad();
  renderPin();
})();

try{if(specToken&&window.CoachSession&&CoachSession.has())enterCheck();}catch(e){}
