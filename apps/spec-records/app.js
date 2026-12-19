(function () {
  "use strict";
  const HOME_KEY = "ifirst_playroom_home_v1";
  const KEY = "ifirst_spec_records_v1";
  const DEFAULT_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbwpteq1It2MQ3cZ07YDR1mXUnZP2Vt2MXSxLExriM6ZcwGx7awb85EZ7dy6plqDamB7ow/exec";
  const CATEGORIES = ["행사", "대회", "심사", "합숙", "체험학습", "기타"];
  const API_BASE = "https://dojang-playroom.onrender.com";
  let specToken = ""; try { specToken = sessionStorage.getItem("dojo-spec-session") || ""; } catch (e) {}
  let serverYear = null, serverLoaded = false;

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
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cleanName = (name) => String(name || "").replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
  const todayStr = () => {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  };
  function suggestSemester() {
    const d = new Date();
    const yy = String(d.getFullYear()).slice(2);
    return yy + "년 " + (d.getMonth() + 1 <= 6 ? "1학기" : "2학기");
  }
  function semesterOf(date, memo) {
    const m = String(memo || "").match(/\[원본시기:(\d{2})년([12]학기)\]/);
    if (m) return m[1] + "년 " + m[2];
    const d = String(date || "");
    if (/^\d{4}-\d{2}/.test(d)) return d.slice(2, 4) + "년 " + (Number(d.slice(5, 7)) <= 6 ? "1학기" : "2학기");
    return suggestSemester();
  }
  const isServerId = (id) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(String(id || ""));
  async function specFetch(path, options) {
    options = options || {};
    const headers = Object.assign({}, options.body ? { "Content-Type": "application/json" } : {}, specToken ? { "x-spec-session": specToken } : {});
    const res = await fetch(API_BASE + path, Object.assign({}, options, { headers }));
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { specToken = ""; try { sessionStorage.removeItem("dojo-spec-session"); } catch (e) {} const err = new Error("unauthorized"); err.code = 401; throw err; }
    if (!res.ok) throw new Error(data.error || ("요청 실패 (" + res.status + ")"));
    return data;
  }
  const uid = () => "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  // ---------- 상태 ----------
  let state = { pin: "0000", scriptUrl: DEFAULT_SCRIPT_URL, semesters: [], current: "", data: {}, students: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (saved && typeof saved === "object") state = Object.assign(state, saved);
  } catch (e) {}
  if (!Array.isArray(state.semesters) || !state.semesters.length) state.semesters = [suggestSemester()];
  if (!state.current || !state.semesters.includes(state.current)) state.current = state.semesters[0];
  if (!state.data || typeof state.data !== "object") state.data = {};
  state.semesters.forEach((s) => { if (!Array.isArray(state.data[s])) state.data[s] = []; });
  if (!Array.isArray(state.students)) state.students = [];

  let syncText = "기기 저장 사용 중";
  let unlocked = !!specToken;
  let minCount = 0;
  let detailCategory = "전체";
  let detailSort = "stars";
  let detailOnlyWithRecords = false;
  let detailSelectedName = "";
  let checkedNames = new Set();
  let groupPick = "전체";
  let editingId = null;

  const records = () => state.data[state.current] || (state.data[state.current] = []);

  function saveLocal() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  }
  function saveAll() { saveLocal(); }
  async function loadServerRecords() {
    if (!specToken) return false;
    try {
      const data = await specFetch("/api/spec/records");
      serverYear = data.year || null;
      const serverIds = new Set();
      const grouped = {};
      (data.records || []).forEach((r) => {
        serverIds.add(r.id);
        const sem = semesterOf(r.date, r.memo);
        (grouped[sem] = grouped[sem] || []).push({
          id: r.id, date: String(r.date || "").slice(0, 10), event: r.title || "",
          category: r.kind === "스펙" ? "기타" : (r.kind || "기타"), kind: r.kind || "",
          name: r.studentName || "", group: groupOf(r.studentName), result: r.result || "",
          memo: r.memo || "", sourceYear: r.sourceYear || null, server: true
        });
      });
      // 기기에만 있는 기록은 보존
      Object.keys(state.data).forEach((sem) => {
        (state.data[sem] || []).forEach((r) => {
          if (!serverIds.has(r.id) && !r.server) (grouped[sem] = grouped[sem] || []).push(r);
        });
      });
      state.data = grouped;
      const sems = Object.keys(grouped).sort();
      if (!sems.includes(suggestSemester())) sems.push(suggestSemester());
      state.semesters = sems.sort();
      if (!state.semesters.includes(state.current)) state.current = suggestSemester();
      state.semesters.forEach((sem) => { if (!Array.isArray(state.data[sem])) state.data[sem] = []; });
      serverLoaded = true;
      syncText = "🟢 옛 서버 기록 연동됨 · 전체 " + (data.records || []).length + "건";
      saveLocal(); renderSemesters(); renderSync();
      const cur = Object.entries(views).find(([, el]) => el.style.display !== "none");
      if (cur) showView(cur[0]);
      return true;
    } catch (e) {
      if (e.code === 401) { unlocked = false; syncText = "🟡 인증 만료 · 관리에서 PIN을 다시 입력해 주세요"; }
      else syncText = "🟡 옛 서버 연결 실패 · 기기 기록 사용 중";
      renderSync();
      return false;
    }
  }
  function renderSync() {
    $("entrySyncLine").textContent = syncText + " · 명단 " + state.students.length + "명";
    $("manageSyncLine").textContent = syncText;
  }

  // ---------- 명단 연동 ----------
  async function loadRoster() {
    if (specToken) {
      try {
        const roster = await specFetch("/api/spec/roster");
        const list = (roster.students || []).map((x) => ({ name: String(x.name || "").trim(), group: String(x.group || "미분류").trim() })).filter((x) => x.name);
        if (list.length) { state.students = list; saveLocal(); }
      } catch (e) {}
    }
    try {
      const res = await fetch(DEFAULT_SCRIPT_URL + "?action=all&t=" + Date.now());
      const data = await res.json();
      if (data && data.ok && Array.isArray(data.students)) {
        state.students = data.students
          .map((s) => ({ name: String(s.name || "").trim(), group: String(s.group || "미분류").trim() }))
          .filter((s) => s.name);
        saveLocal();
        syncText = "🟢 출석부 명단 연동됨 · " + state.students.length + "명";
      } else {
        syncText = "🟡 명단 응답 확인 필요 · 저장된 명단 사용 중";
      }
    } catch (e) {
      syncText = state.students.length ? "🟡 명단 연동 실패 · 저장된 명단 " + state.students.length + "명 사용 중" : "🟡 명단 연동 실패 · 인터넷 연결 확인";
    }
    renderSync();
    renderStudentList();
    renderGroupSelect();
    if ($("detailView").style.display !== "none") renderDetail(true);
  }

  // ---------- 화면 전환 ----------
  const views = { entry: $("entryView"), rank: $("rankView"), detail: $("detailView"), manage: $("manageView") };
  function showView(name) {
    Object.entries(views).forEach(([k, el]) => { el.style.display = k === name ? "" : "none"; });
    if (name === "entry") renderEntry();
    if (name === "rank") renderRank();
    if (name === "detail") renderDetail();
    if (name === "manage") renderManage();
  }
  document.querySelectorAll("[data-back]").forEach((b) => b.addEventListener("click", () => { tone(660, 70); showView("entry"); }));
  $("exitBtn").addEventListener("click", () => { window.location.href = "../../index.html"; });
  $("goRankBtn").addEventListener("click", () => { tone(880, 90); showView("rank"); });
  $("goDetailBtn").addEventListener("click", () => { tone(880, 90); showView("detail"); });

  function renderEntry() {
    const recs = records();
    const people = new Set(recs.map((r) => cleanName(r.name))).size;
    $("entryRankSub").textContent = state.current + " · 스티커 " + recs.length + "개 · " + people + "명";
    $("entryDetailSub").textContent = state.current + " · 학생별 스펙 프로필";
    renderSync();
  }

  // ---------- 학기 ----------
  function renderSemesters() {
    const sel = $("semesterSelect");
    sel.innerHTML = state.semesters.map((s) => '<option value="' + esc(s) + '"' + (s === state.current ? " selected" : "") + ">" + esc(s) + "</option>").join("");
  }
  $("semesterSelect").addEventListener("change", (e) => {
    state.current = e.target.value;
    if (!Array.isArray(state.data[state.current])) state.data[state.current] = [];
    checkedNames.clear();
    saveLocal();
    const cur = Object.entries(views).find(([, el]) => el.style.display !== "none");
    showView(cur ? cur[0] : "entry");
  });
  $("newSemesterBtn").addEventListener("click", () => {
    $("semesterNameInput").value = suggestSemester();
    $("semesterModal").style.display = "flex";
    setTimeout(() => $("semesterNameInput").focus(), 50);
  });
  $("semesterCancelBtn").addEventListener("click", () => { $("semesterModal").style.display = "none"; });
  $("semesterAddBtn").addEventListener("click", () => {
    const name = $("semesterNameInput").value.trim();
    if (!name) { showToast("학기 이름을 입력해 주세요"); return; }
    if (!state.semesters.includes(name)) state.semesters.push(name);
    if (!Array.isArray(state.data[name])) state.data[name] = [];
    state.current = name;
    $("semesterModal").style.display = "none";
    renderSemesters();
    saveAll(false);
    showView("entry");
    showToast(name + " 학기로 전환했습니다");
  });

  // ---------- 순위표 ----------
  const MIN_OPTIONS = [[0, "전체"], [1, "1개 이상"], [3, "3개 이상"], [5, "5개 이상"], [10, "10개 이상"]];
  function renderMinFilter() {
    $("minFilter").innerHTML = MIN_OPTIONS.map(([v, label]) =>
      '<button type="button" class="chip-btn' + (minCount === v ? " selected" : "") + '" data-min="' + v + '">' + label + "</button>").join("");
    $("minFilter").querySelectorAll("[data-min]").forEach((b) => b.addEventListener("click", () => {
      minCount = Number(b.dataset.min); renderRank();
    }));
  }
  function groupOf(name) {
    const st = state.students.find((s) => cleanName(s.name) === cleanName(name));
    return st ? st.group : "";
  }
  function renderRank() {
    renderMinFilter();
    const counts = new Map();
    records().forEach((r) => {
      const key = cleanName(r.name);
      if (!key) return;
      if (!counts.has(key)) counts.set(key, { name: key, group: r.group || groupOf(r.name), count: 0 });
      counts.get(key).count++;
    });
    let rows = [...counts.values()].filter((r) => r.count >= Math.max(minCount, 1) || (minCount === 0 && r.count > 0));
    rows.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "ko"));
    let rank = 0, prev = null;
    rows.forEach((r, i) => { if (r.count !== prev) { rank = i + 1; prev = r.count; } r.rank = rank; });
    $("rankSummary").textContent = state.current + " · " + rows.length + "명";
    $("rankList").innerHTML = rows.length ? rows.map((r) =>
      '<div class="rank-row' + (r.rank <= 3 ? " rank-" + r.rank : "") + '">' +
      '<span class="col-rank">' + (r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : r.rank) + "</span>" +
      '<span class="col-name">' + esc(r.name) + "</span>" +
      '<span class="col-group">' + esc(r.group || "") + "</span>" +
      '<span class="col-value">⭐ ' + r.count + "개</span></div>"
    ).join("") : '<div class="empty-msg">아직 스티커 기록이 없습니다.<br/>🔒 관리에서 등록해 주세요.</div>';
  }

  // ---------- 상세 기록표 ----------
  function renderCategoryFilter() {
    const cats = ["전체", ...CATEGORIES];
    $("categoryFilter").innerHTML = cats.map((c) =>
      '<button type="button" class="chip-btn' + (detailCategory === c ? " selected" : "") + '" data-cat="' + esc(c) + '">' + esc(c) + "</button>").join("");
    $("categoryFilter").querySelectorAll("[data-cat]").forEach((b) => b.addEventListener("click", () => {
      detailCategory = b.dataset.cat; renderDetail();
    }));
  }
  function detailGroupOrder(group) {
    const m = String(group || "").match(/\d+/);
    return m ? Number(m[0]) : 999;
  }
  function renderDetailControls() {
    $("detailSort").querySelectorAll("[data-sort]").forEach((b) => {
      const selected = b.dataset.sort === detailSort;
      b.classList.toggle("selected", selected);
      b.setAttribute("aria-pressed", selected ? "true" : "false");
    });
    const only = $("detailOnlyToggle");
    only.classList.toggle("selected", detailOnlyWithRecords);
    only.setAttribute("aria-pressed", detailOnlyWithRecords ? "true" : "false");
  }
  function renderDetail(preserveSelection) {
    renderCategoryFilter();
    renderDetailControls();
    const q = $("detailSearch").value.trim().toLowerCase();
    const byStudent = new Map();
    const ensureStudent = (rawName, group) => {
      const key = cleanName(rawName);
      if (!key) return null;
      if (!byStudent.has(key)) byStudent.set(key, { name: key, group: group || "", allItems: [], timelineItems: [] });
      const student = byStudent.get(key);
      if (!student.group && group) student.group = group;
      return student;
    };
    state.students.forEach((st) => ensureStudent(st.name, st.group));
    records().forEach((r) => {
      const student = ensureStudent(r.name, r.group || groupOf(r.name));
      if (student) student.allItems.push(r);
    });

    let students = [...byStudent.values()].map((student) => {
      const categoryItems = detailCategory === "전체"
        ? student.allItems
        : student.allItems.filter((r) => r.category === detailCategory);
      const nameMatch = !q || student.name.toLowerCase().includes(q) || String(student.group || "").toLowerCase().includes(q);
      const recordMatches = q ? categoryItems.filter((r) =>
        [r.event, r.date, r.category, r.result].some((v) => String(v || "").toLowerCase().includes(q))) : [];
      student.timelineItems = [...(nameMatch ? categoryItems : recordMatches)]
        .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
      student.matches = categoryItems.length > 0 || detailCategory === "전체";
      if (q) student.matches = student.matches && (nameMatch || recordMatches.length > 0);
      if (detailOnlyWithRecords) student.matches = student.matches && student.allItems.length > 0;
      return student;
    }).filter((student) => student.matches);

    if (detailSort === "name") {
      students.sort((a, b) => a.name.localeCompare(b.name, "ko"));
    } else if (detailSort === "group") {
      students.sort((a, b) =>
        detailGroupOrder(a.group) - detailGroupOrder(b.group) ||
        String(a.group || "").localeCompare(String(b.group || ""), "ko") ||
        b.allItems.length - a.allItems.length ||
        a.name.localeCompare(b.name, "ko"));
    } else {
      students.sort((a, b) => b.allItems.length - a.allItems.length || a.name.localeCompare(b.name, "ko"));
    }

    if (!preserveSelection || !students.some((student) => student.name === detailSelectedName)) {
      detailSelectedName = students.length ? students[0].name : "";
    }
    const selected = students.find((student) => student.name === detailSelectedName) || null;

    const listEl = $("detailStudentList");
    const prevListScroll = preserveSelection ? listEl.scrollTop : 0;
    let lastGroup = null;
    listEl.innerHTML = students.length ? students.map((student) => {
      let groupHead = "";
      if (detailSort === "group" && student.group !== lastGroup) {
        lastGroup = student.group;
        groupHead = '<div class="detail-group-head">' + esc(student.group || "부 정보 없음") + "</div>";
      }
      return groupHead +
        '<button type="button" class="detail-student-row' + (selected && student.name === selected.name ? " selected" : "") + '" data-detail-name="' + esc(student.name) + '">' +
        '<span class="detail-row-name">' + esc(student.name) + "</span>" +
        '<span class="detail-row-group">' + esc(student.group || "") + "</span>" +
        '<span class="detail-row-stars">★ ' + student.allItems.length + "개</span></button>";
    }).join("") : '<div class="detail-empty">조건에 맞는 학생이 없습니다.</div>';
    listEl.scrollTop = prevListScroll;
    listEl.querySelectorAll("[data-detail-name]").forEach((b) => b.addEventListener("click", () => {
      detailSelectedName = b.dataset.detailName;
      tone(660, 60);
      renderDetail(true);
    }));

    if (!selected) {
      $("detailProfile").innerHTML = '<div class="detail-no-record">조건에 맞는 학생이 없습니다.</div>';
      return;
    }
    const categoryCounts = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
    selected.allItems.forEach((r) => {
      categoryCounts[CATEGORIES.includes(r.category) ? r.category : "기타"]++;
    });
    const summary = CATEGORIES.map((c) =>
      '<span class="detail-summary-badge' + (categoryCounts[c] ? "" : " zero") + '">' + esc(c) + " " + categoryCounts[c] + "</span>").join("");
    const timeline = selected.timelineItems.length ? selected.timelineItems.map((r) => {
      const category = CATEGORIES.includes(r.category) ? r.category : "기타";
      const result = String(r.result || "").trim();
      return '<article class="detail-record">' +
        '<div class="detail-record-date">' + esc(String(r.date || "").slice(0, 10)) + "</div>" +
        '<div class="detail-record-cat cat-' + esc(category) + '">' + esc(category) + "</div>" +
        '<div class="detail-record-main"><div class="detail-record-title">' + esc(r.event || "기록") + "</div>" +
        (result ? '<div class="detail-record-result">' + esc(result) + "</div>" : "") +
        "</div></article>";
    }).join("") : '<div class="detail-no-record">' +
      (selected.allItems.length ? "조건에 맞는 스펙 기록이 없습니다" : "아직 등록된 스펙 기록이 없습니다") + "</div>";

    $("detailProfile").innerHTML =
      '<div class="detail-profile-head"><div class="detail-profile-main">' +
      '<div class="detail-profile-name" style="font-size:' + (selected.name.length <= 4 ? 52 : selected.name.length <= 6 ? 44 : selected.name.length <= 8 ? 36 : 30) + 'px">' + esc(selected.name) + "</div>" +
      (selected.group ? '<div class="detail-profile-group">' + esc(selected.group) + "</div>" : "") +
      '<div class="detail-profile-total">★ ' + selected.allItems.length + "개</div></div>" +
      '<div class="detail-category-summary">' + summary + "</div></div>" +
      '<div class="detail-timeline">' + timeline + "</div>";
  }
  $("detailSearch").addEventListener("input", () => renderDetail());
  $("detailSort").querySelectorAll("[data-sort]").forEach((b) => b.addEventListener("click", () => {
    detailSort = b.dataset.sort;
    tone(660, 60);
    renderDetail();
  }));
  $("detailOnlyToggle").addEventListener("click", () => {
    detailOnlyWithRecords = !detailOnlyWithRecords;
    tone(660, 60);
    renderDetail();
  });

  // ---------- PIN ----------
  let pinMode = "unlock"; // unlock | change-new | change-confirm
  let pinInput = "", pinNew = "";
  function openPin(mode) {
    pinMode = mode; pinInput = ""; pinNew = "";
    $("pinTitle").textContent = mode === "unlock" ? "🔒 관리 PIN 입력" : "새 PIN 4자리 입력";
    renderPinDots();
    $("pinModal").style.display = "flex";
  }
  function renderPinDots() {
    $("pinDots").textContent = "●".repeat(pinInput.length) + "○".repeat(4 - pinInput.length);
  }
  (function buildPinPad() {
    const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "지움", "0", "←"];
    $("pinPad").innerHTML = keys.map((k) => '<button type="button" class="pin-key" data-key="' + k + '">' + k + "</button>").join("");
    $("pinPad").querySelectorAll("[data-key]").forEach((b) => b.addEventListener("click", () => {
      const k = b.dataset.key;
      if (k === "지움") pinInput = "";
      else if (k === "←") pinInput = pinInput.slice(0, -1);
      else if (pinInput.length < 4) pinInput += k;
      tone(760, 50);
      renderPinDots();
      if (pinInput.length === 4) setTimeout(pinComplete, 120);
    }));
  })();
  function pinComplete() {
    if (pinMode === "unlock") {
      const entered = pinInput;
      pinInput = ""; renderPinDots();
      fetch(API_BASE + "/api/spec/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin: entered }) })
        .then((res) => res.json().catch(() => ({})).then((data) => ({ res, data })))
        .then(async ({ res, data }) => {
          if (!res.ok || !data.token) { showToast(data.error === "too_many_attempts" ? "입력을 여러 번 틀렸어요. 잠시 후 다시 시도해 주세요." : "PIN이 맞지 않습니다."); tone(220, 180); return; }
          specToken = data.token;
          try { sessionStorage.setItem("dojo-spec-session", specToken); } catch (e) {}
          unlocked = true;
          $("pinModal").style.display = "none";
          tone(1046, 120);
          showView("manage");
          await loadRoster();
          await loadServerRecords();
        })
        .catch(() => showToast("서버와 연결하지 못했어요."));
    } else if (pinMode === "change-new") {
      pinNew = pinInput; pinInput = "";
      pinMode = "change-confirm";
      $("pinTitle").textContent = "새 PIN 다시 입력";
      renderPinDots();
    } else {
      if (pinInput === pinNew) {
        state.pin = pinNew;
        saveLocal();
        $("pinModal").style.display = "none";
        showToast("PIN이 변경됐습니다");
      } else {
        showToast("두 PIN이 다릅니다. 처음부터 다시 입력해 주세요");
        pinMode = "change-new"; pinInput = ""; pinNew = "";
        $("pinTitle").textContent = "새 PIN 4자리 입력";
        renderPinDots();
      }
    }
  }
  $("pinCancelBtn").addEventListener("click", () => { $("pinModal").style.display = "none"; });
  $("manageBtn").addEventListener("click", () => {
    if (unlocked) showView("manage");
    else openPin("unlock");
  });
  $("pinChangeBtn").addEventListener("click", () => showToast("PIN은 예전 웹앱 서버 설정을 따릅니다."));

  // ---------- 관리 ----------
  function renderGroupSelect() {
    const groups = ["전체", ...new Set(state.students.map((s) => s.group).filter(Boolean))];
    if (!groups.includes(groupPick)) groupPick = "전체";
    $("groupSelect").innerHTML = groups.map((g) =>
      '<button type="button" class="chip-btn' + (groupPick === g ? " selected" : "") + '" data-group="' + esc(g) + '">' + esc(g) + "</button>").join("");
    $("groupSelect").querySelectorAll("[data-group]").forEach((b) => b.addEventListener("click", () => {
      groupPick = b.dataset.group;
      renderGroupSelect(); renderStudentList();
    }));
  }
  function visibleStudents() {
    return state.students.filter((s) => groupPick === "전체" || s.group === groupPick);
  }
  function renderStudentList() {
    const list = visibleStudents();
    $("studentList").innerHTML = list.length ? list.map((s) => {
      const checked = checkedNames.has(s.name);
      return '<button type="button" class="student-check' + (checked ? " checked" : "") + '" data-name="' + esc(s.name) + '">' +
        "<span>" + (checked ? "☑" : "☐") + '</span><span class="sc-name">' + esc(cleanName(s.name)) + '</span><span class="sc-group">' + esc(s.group) + "</span></button>";
    }).join("") : '<div class="empty-msg" style="font-size:20px">명단이 없습니다.<br/>인터넷 연결 후 새로고침해 주세요.</div>';
    $("studentList").querySelectorAll("[data-name]").forEach((b) => b.addEventListener("click", () => {
      const name = b.dataset.name;
      if (checkedNames.has(name)) checkedNames.delete(name); else checkedNames.add(name);
      tone(700, 50);
      renderStudentList();
    }));
    $("checkCount").textContent = checkedNames.size + "명 선택";
  }
  $("checkAllBtn").addEventListener("click", () => { visibleStudents().forEach((s) => checkedNames.add(s.name)); renderStudentList(); });
  $("checkNoneBtn").addEventListener("click", () => { checkedNames.clear(); renderStudentList(); });

  $("bulkSaveBtn").addEventListener("click", async () => {
    const date = $("regDate").value || todayStr();
    const event = $("regEvent").value.trim();
    const category = $("regCategory").value;
    if (!event) { showToast("행사명을 입력해 주세요"); return; }
    if (!checkedNames.size) { showToast("학생을 선택해 주세요"); return; }
    const names = [...checkedNames];
    if (specToken) {
      try {
        const batchId = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : ("batch-" + Date.now());
        const resp = await specFetch("/api/spec/records/batch", { method: "POST", body: JSON.stringify({
          batchId, year: serverYear || undefined,
          records: names.map((name) => ({ date, studentName: name, kind: category, title: event, result: "", memo: "" }))
        }) });
        checkedNames.clear();
        tone(1046, 140);
        showToast(names.length + "명에게 스티커를 등록했습니다 ⭐");
        await loadServerRecords();
        state.current = semesterOf(date); renderSemesters(); showView("manage");
        return;
      } catch (e) {
        if (e.code === 401) { unlocked = false; showToast("인증이 만료됐어요. PIN을 다시 입력해 주세요."); openPin("unlock"); }
        else showToast("서버 저장 실패: " + e.message);
        return;
      }
    }
    const recs = records();
    names.forEach((name) => {
      const st = state.students.find((x) => x.name === name);
      recs.push({ id: uid(), date, event, category, name, group: st ? st.group : "" });
    });
    checkedNames.clear();
    saveAll();
    tone(1046, 140);
    showToast(names.length + "명에게 스티커를 등록했습니다 ⭐ (기기 저장)");
    renderManage();
  });

  function renderManage() {
    if (!$("regDate").value) $("regDate").value = todayStr();
    renderGroupSelect();
    renderStudentList();
    renderRecordList();
    renderSync();
  }
  function renderRecordList() {
    const q = $("manageSearch").value.trim().toLowerCase();
    let recs = [...records()].sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(a.name).localeCompare(String(b.name), "ko"));
    if (q) recs = recs.filter((r) => (r.name || "").toLowerCase().includes(q) || (r.event || "").toLowerCase().includes(q) || (r.date || "").includes(q));
    $("manageCount").textContent = "· " + state.current + " · 총 " + records().length + "건";
    $("recordList").innerHTML = recs.length ? recs.map((r) =>
      '<button type="button" class="record-row" data-id="' + esc(r.id) + '"><span class="record-main">' +
      '<span class="record-title">⭐ ' + esc(cleanName(r.name)) + " · " + esc(r.event) + "</span><br/>" +
      '<span class="record-sub">' + esc(r.date) + " · " + esc(r.category) + (r.group ? " · " + esc(r.group) : "") + "</span></span></button>"
    ).join("") : '<div class="empty-msg" style="font-size:21px">기록이 없습니다.</div>';
    $("recordList").querySelectorAll("[data-id]").forEach((b) => b.addEventListener("click", () => openEdit(b.dataset.id)));
  }
  $("manageSearch").addEventListener("input", renderRecordList);

  // ---------- 기록 수정 ----------
  function openEdit(id) {
    const r = records().find((x) => x.id === id);
    if (!r) return;
    editingId = id;
    $("editName").value = r.name;
    $("editDate").value = r.date;
    $("editEvent").value = r.event;
    $("editCategory").value = CATEGORIES.includes(r.category) ? r.category : "기타";
    $("editModal").style.display = "flex";
  }
  function sameEventRecords(r) {
    return records().filter((x) => x.date === r.date && x.event === r.event);
  }
  async function applyEdit(all) {
    const r = records().find((x) => x.id === editingId);
    if (!r) return;
    const date = $("editDate").value || r.date;
    const event = $("editEvent").value.trim();
    const category = $("editCategory").value;
    if (!event) { showToast("행사명을 입력해 주세요"); return; }
    const targets = all ? sameEventRecords(r) : [r];
    if (specToken && targets.some((t) => t.server)) {
      try {
        for (const t of targets.filter((x) => x.server)) {
          await specFetch("/api/spec/records/" + encodeURIComponent(t.id), { method: "PUT", body: JSON.stringify({
            date, studentName: all ? t.name : ($("editName").value.trim() || t.name),
            kind: category, title: event, result: t.result || "", memo: t.memo || ""
          }) });
        }
      } catch (e) {
        showToast(e.code === 401 ? "인증이 만료됐어요. PIN을 다시 입력해 주세요." : "서버 수정 실패: " + e.message);
        if (e.code === 401) { unlocked = false; openPin("unlock"); }
        return;
      }
      $("editModal").style.display = "none";
      showToast(targets.length + "건 수정했습니다");
      await loadServerRecords();
      state.current = semesterOf(date); renderSemesters(); showView("manage");
      return;
    }
    targets.forEach((t) => { t.date = date; t.event = event; t.category = category; });
    if (!all) r.name = $("editName").value.trim() || r.name;
    $("editModal").style.display = "none";
    saveAll();
    showToast(targets.length + "건 수정했습니다");
    renderManage();
  }
  $("editSaveBtn").addEventListener("click", () => applyEdit(false));
  $("editSaveAllBtn").addEventListener("click", () => applyEdit(true));
  $("editCancelBtn").addEventListener("click", () => { $("editModal").style.display = "none"; });
  $("editDeleteBtn").addEventListener("click", async () => {
    const r = records().find((x) => x.id === editingId);
    if (specToken && r && r.server) {
      try { await specFetch("/api/spec/records/" + encodeURIComponent(r.id), { method: "DELETE" }); }
      catch (e) { showToast("서버 삭제 실패: " + e.message); return; }
      $("editModal").style.display = "none";
      showToast("기록을 삭제했습니다");
      await loadServerRecords(); showView("manage");
      return;
    }
    state.data[state.current] = records().filter((x) => x.id !== editingId);
    $("editModal").style.display = "none";
    saveAll();
    showToast("기록을 삭제했습니다");
    renderManage();
  });
  $("editDeleteAllBtn").addEventListener("click", () => {
    const r = records().find((x) => x.id === editingId);
    if (!r) return;
    const n = sameEventRecords(r).length;
    $("editModal").style.display = "none";
    confirmBox("같은 행사 전체 삭제", r.date + " '" + r.event + "' 기록 " + n + "건을 모두 삭제할까요?", () => {
      const targets = records().filter((x) => x.date === r.date && x.event === r.event);
      (async () => {
        if (specToken) {
          for (const t of targets.filter((x) => x.server)) {
            try { await specFetch("/api/spec/records/" + encodeURIComponent(t.id), { method: "DELETE" }); } catch (e) {}
          }
          await loadServerRecords(); showView("manage");
        } else {
          state.data[state.current] = records().filter((x) => !(x.date === r.date && x.event === r.event));
          saveAll(); renderManage();
        }
        showToast(n + "건 삭제했습니다");
      })();
    });
  });

  // ---------- 확인 팝업 ----------
  let confirmCb = null;
  function confirmBox(title, text, cb) {
    $("confirmTitle").textContent = title;
    $("confirmText").textContent = text;
    confirmCb = cb;
    $("confirmModal").style.display = "flex";
  }
  $("confirmNoBtn").addEventListener("click", () => { $("confirmModal").style.display = "none"; confirmCb = null; });
  $("confirmYesBtn").addEventListener("click", () => {
    $("confirmModal").style.display = "none";
    const cb = confirmCb; confirmCb = null;
    if (cb) cb();
  });

  $("semesterClearBtn").addEventListener("click", () => {
    const n = records().length;
    confirmBox("현재 학기 일괄 삭제", state.current + " 기록 " + n + "건을 모두 삭제합니다. 계속할까요?", () => {
      confirmBox("정말 삭제할까요?", "삭제하면 되돌릴 수 없습니다. " + state.current + " 기록 " + n + "건을 삭제합니다.", () => {
        const targets = records().slice();
        (async () => {
          if (specToken) {
            for (const t of targets.filter((x) => x.server)) {
              try { await specFetch("/api/spec/records/" + encodeURIComponent(t.id), { method: "DELETE" }); } catch (e) {}
            }
            await loadServerRecords(); showView("manage");
          } else {
            state.data[state.current] = [];
            saveAll(); renderManage();
          }
          showToast(state.current + " 기록을 모두 삭제했습니다");
        })();
      });
    });
  });

  // ---------- CSV / 시트 불러오기 ----------
  $("csvBtn").addEventListener("click", () => {
    const rows = [["학기", "날짜", "행사명", "분류", "이름", "부"]];
    [...records()].sort((a, b) => String(a.date).localeCompare(String(b.date)))
      .forEach((r) => rows.push([state.current, r.date, r.event, r.category, cleanName(r.name), r.group || ""]));
    const csv = "﻿" + rows.map((row) => row.map((c) => '"' + String(c == null ? "" : c).replace(/"/g, '""') + '"').join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = "스펙쌓기_" + state.current + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    showToast("CSV 파일을 내보냈습니다");
  });
  $("sheetLoadBtn").addEventListener("click", async () => {
    if (!specToken) { showToast("먼저 관리 PIN으로 인증해 주세요"); openPin("unlock"); return; }
    syncText = "옛 서버에서 불러오는 중…"; renderSync();
    const ok = await loadServerRecords();
    if (ok) { showToast("옛 서버 기록을 불러왔습니다"); showView("manage"); }
    else showToast("불러오지 못했습니다. 기기 기록은 그대로입니다");
  });

  // ---------- 시작 ----------
  renderSemesters();
  saveLocal();
  showView("entry");
  loadRoster().then(() => { if (specToken) loadServerRecords(); });
})();
