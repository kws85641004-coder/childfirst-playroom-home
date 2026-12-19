(function () {
  "use strict";
  const HOME_KEY = "ifirst_playroom_home_v1";
  const ROSTER_KEY = "ifirst_face_roster_v1";
  const TEMPLATE_KEY = "ifirst_face_templates_v1"; // 구버전 평문 (마이그레이션 후 삭제)
  const TEMPLATE_ENC_KEY = "ifirst_face_templates_enc_v2";
  const RECORD_KEY = "ifirst_face_records_v1";
  const PIN_KEY = "ifirst_face_pin_v1";
  const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbwpteq1It2MQ3cZ07YDR1mXUnZP2Vt2MXSxLExriM6ZcwGx7awb85EZ7dy6plqDamB7ow/exec";
  const MATCH_THRESHOLD = 0.76;
  const MATCH_MARGIN = 0.10;
  const SAME_STUDENT_COOLDOWN_MS = 8000;
  const params = new URLSearchParams(location.search);
  const isKiosk = params.get("kiosk") === "1";
  const roomParam = params.get("room") || "";

  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("../../sw.js").catch(function () {});

  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  function fitStage() {
    const s = Math.min((viewportWrap.clientWidth || innerWidth) / 1280, (viewportWrap.clientHeight || innerHeight) / 800);
    stage.style.transform = "scale(" + (s > 0 ? s : 1) + ")";
  }
  new ResizeObserver(fitStage).observe(viewportWrap);
  addEventListener("resize", fitStage);
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 2200);
  }
  function tone(freq, durMs, delayMs, vol) {
    if (!soundOn) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = tone._ctx || (tone._ctx = new AC());
      if (ctx.state === "suspended") ctx.resume();
      const t0 = ctx.currentTime + (delayMs || 0) / 1000;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(vol || 0.1, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durMs / 1000);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + durMs / 1000 + 0.02);
    } catch (e) {}
  }
  function successSound() { tone(880, 180, 0, 0.12); tone(1318, 260, 150, 0.12); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function todayStr() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function timeStr(ts) {
    const d = new Date(ts);
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0") + ":" + String(d.getSeconds()).padStart(2, "0");
  }

  // ---------- 명단 ----------
  let roster = []; // [{name, group}]
  try {
    const cached = JSON.parse(localStorage.getItem(ROSTER_KEY) || "[]");
    if (Array.isArray(cached)) roster = cached;
  } catch (e) {}
  async function loadRoster() {
    try {
      const res = await fetch(APPS_SCRIPT_URL + "?action=all");
      const data = await res.json();
      const list = (data.students || data.roster || []).map((s) => ({
        name: String(s.name || "").trim(),
        group: String(s.group || s.classTime || "").trim()
      })).filter((s) => s.name);
      if (list.length) {
        roster = list;
        try { localStorage.setItem(ROSTER_KEY, JSON.stringify(roster)); } catch (e) {}
        return true;
      }
      return false;
    } catch (e) { return false; }
  }
  function groupOf(name) {
    const s = roster.find((r) => r.name === name);
    return s ? s.group : "";
  }

  // ---------- 얼굴 인식 모델 ----------
  let detector = null, session = null, modelsReady = false, modelsFailed = false, modelsLoading = null;
  async function loadModels() {
    if (modelsReady) return true;
    if (modelsLoading) return modelsLoading;
    modelsLoading = (async () => {
      try {
        const ort = window.ort;
        if (!ort || !ort.InferenceSession) throw new Error("ONNX Runtime 없음");
        ort.env.wasm.numThreads = 1;
        ort.env.wasm.proxy = false;
        const vision = await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs");
        const fileset = await vision.FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm");
        const [det, sess] = await Promise.all([
          vision.FaceLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
              delegate: "CPU"
            },
            runningMode: "VIDEO", numFaces: 1,
            minFaceDetectionConfidence: 0.65,
            minFacePresenceConfidence: 0.65,
            minTrackingConfidence: 0.65,
            outputFaceBlendshapes: false,
            outputFacialTransformationMatrixes: false
          }),
          ort.InferenceSession.create(
            "https://raw.githubusercontent.com/kws85641004-coder/dojang-playroom/main/models/mobilefacenet.onnx",
            { executionProviders: ["wasm"], graphOptimizationLevel: "all" })
        ]);
        detector = det; session = sess; modelsReady = true;
        return true;
      } catch (e) {
        console.warn("얼굴 모델 로딩 실패:", e);
        modelsFailed = true;
        return false;
      } finally { modelsLoading = null; }
    })();
    return modelsLoading;
  }
  function averagePoints(landmarks, indices, w, h) {
    const pts = indices.map((i) => landmarks[i]).filter(Boolean);
    return pts.reduce((sum, p) => ({ x: sum.x + p.x * w / pts.length, y: sum.y + p.y * h / pts.length }), { x: 0, y: 0 });
  }
  // 기존 face-kiosk.js와 동일한 5점 유사 변환 정렬 (112×112)
  function alignFace(source, w, h, landmarks) {
    if (!landmarks || landmarks.length < 292) throw new Error("얼굴을 다시 맞춰 주세요.");
    const src = [
      averagePoints(landmarks, [33, 133, 159, 145], w, h),
      averagePoints(landmarks, [362, 263, 386, 374], w, h),
      { x: landmarks[1].x * w, y: landmarks[1].y * h },
      { x: landmarks[61].x * w, y: landmarks[61].y * h },
      { x: landmarks[291].x * w, y: landmarks[291].y * h }
    ];
    const target = [{ x: 38.3, y: 51.7 }, { x: 73.5, y: 51.5 }, { x: 56, y: 71.7 }, { x: 41.5, y: 92.4 }, { x: 70.7, y: 92.2 }];
    const sc = src.reduce((s, p) => ({ x: s.x + p.x / src.length, y: s.y + p.y / src.length }), { x: 0, y: 0 });
    const tc = target.reduce((s, p) => ({ x: s.x + p.x / target.length, y: s.y + p.y / target.length }), { x: 0, y: 0 });
    let real = 0, imag = 0, denom = 0;
    for (let i = 0; i < src.length; i++) {
      const x = src[i].x - sc.x, y = src[i].y - sc.y;
      const u = target[i].x - tc.x, v = target[i].y - tc.y;
      real += x * u + y * v; imag += x * v - y * u; denom += x * x + y * y;
    }
    if (denom < 1) throw new Error("얼굴을 더 가까이 보여 주세요.");
    real /= denom; imag /= denom;
    const tx = tc.x - real * sc.x + imag * sc.y;
    const ty = tc.y - imag * sc.x - real * sc.y;
    const canvas = document.createElement("canvas");
    canvas.width = 112; canvas.height = 112;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.setTransform(real, imag, -imag, real, tx, ty);
    ctx.drawImage(source, 0, 0, w, h);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return canvas;
  }
  function normalizeVector(values) {
    let norm = 0;
    for (let i = 0; i < values.length; i++) norm += values[i] * values[i];
    norm = Math.sqrt(norm) || 1;
    return Float32Array.from(values, (v) => v / norm);
  }
  async function embeddingFrom(source, w, h, landmarks) {
    const canvas = alignFace(source, w, h, landmarks);
    const pixels = canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, 112, 112).data;
    const tensorData = new Float32Array(3 * 112 * 112);
    for (let y = 0; y < 112; y++) {
      for (let x = 0; x < 112; x++) {
        const s = (y * 112 + x) * 4, d = y * 112 + x;
        tensorData[d] = pixels[s] / 127.5 - 1;
        tensorData[112 * 112 + d] = pixels[s + 1] / 127.5 - 1;
        tensorData[2 * 112 * 112 + d] = pixels[s + 2] / 127.5 - 1;
      }
    }
    const input = new window.ort.Tensor("float32", tensorData, [1, 3, 112, 112]);
    const feeds = {};
    session.inputNames.forEach((n) => { feeds[n] = input; });
    const output = await session.run(feeds);
    const emb = output[session.outputNames[0]];
    if (!emb || emb.data.length < 128) throw new Error("얼굴 특징값을 만들 수 없어요.");
    return normalizeVector(emb.data.slice(0, 128));
  }
  function cosine(a, b) {
    let v = 0;
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) v += a[i] * b[i];
    return v;
  }
  function averagedEmbedding(vectors) {
    const out = new Float32Array(vectors[0].length);
    vectors.forEach((vec) => { for (let i = 0; i < out.length; i++) out[i] += vec[i] / vectors.length; });
    return normalizeVector(out);
  }
  let detectTs = 0;
  function detectLandmarks(source) {
    detectTs = Math.max(detectTs + 1, performance.now());
    const result = detector.detectForVideo(source, detectTs);
    const faces = result.faceLandmarks || [];
    return faces.length ? faces[0] : null;
  }
  function thumbnailFromVideo(video) {
    try {
      const c = document.createElement("canvas");
      c.width = 160; c.height = 160;
      const ctx = c.getContext("2d");
      const w = video.videoWidth, h = video.videoHeight, side = Math.min(w, h);
      ctx.drawImage(video, (w - side) / 2, (h - side) / 2, side, side, 0, 0, 160, 160);
      return c.toDataURL("image/jpeg", 0.72);
    } catch (e) { return ""; }
  }
  async function startCamera(videoEl) {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 800 } }, audio: false
    });
    videoEl.srcObject = stream;
    await videoEl.play();
    return stream;
  }

  // ---------- 템플릿 저장 (사범님 기기, AES-GCM 암호화) ----------
  let templates = {}; // name -> {vector:[], photo, group, updatedAt, consentAt, deletedAt}
  let templatesReady = Promise.resolve();
  let saveChain = Promise.resolve();
  function activeTemplates() {
    return Object.keys(templates).filter((name) => !templates[name].deletedAt);
  }
  function saveTemplates() {
    // 저장 순서를 지켜 이전 암호문이 최신 내용을 덮지 않게 함
    saveChain = saveChain.then(async () => {
      const snapshot = JSON.parse(JSON.stringify(templates));
      try {
        const key = await FaceCrypto.deviceKey();
        const envelope = await FaceCrypto.encryptJSON(key, snapshot);
        localStorage.setItem(TEMPLATE_ENC_KEY, JSON.stringify(envelope));
        localStorage.removeItem(TEMPLATE_KEY); // 평문 잔재 제거
      } catch (e) {
        // 암호화를 쓸 수 없는 기기에서는 평문으로 남기지 않고 알림만 함 (메모리에는 유지)
        showToast("암호화 저장을 쓸 수 없어 등록이 이 기기에 저장되지 않았어요.");
      }
    });
    return saveChain;
  }
  async function loadTemplates() {
    try {
      const encRaw = localStorage.getItem(TEMPLATE_ENC_KEY);
      if (encRaw) {
        const key = await FaceCrypto.deviceKey();
        templates = await FaceCrypto.decryptJSON(key, JSON.parse(encRaw)) || {};
        return;
      }
      const legacy = JSON.parse(localStorage.getItem(TEMPLATE_KEY) || "{}") || {};
      if (Object.keys(legacy).length) {
        templates = legacy;
        await saveTemplates(); // 평문 -> 암호문 마이그레이션 (saveTemplates가 평문 키 삭제)
      }
    } catch (e) {
      console.warn("얼굴 등록 불러오기 실패:", e);
      templates = {};
    }
  }

  if (isKiosk) initKiosk(); else initHost();

  // ============================================================
  // 입구 태블릿 (키오스크)
  // ============================================================
  function initKiosk() {
    viewportWrap.style.display = "none";
    toastEl.style.display = "none";
    const view = $("kioskView");
    view.style.display = "flex";
    const video = $("kioskVideo"), box = $("kioskCameraBox"), msg = $("kioskMessage"),
      status = $("kioskStatus"), placeholder = $("kioskPlaceholder");
    let kioskTemplates = []; // [{name, group, vector}]
    let kioskRoster = roster.slice();
    const recent = new Map();
    let dev = null, joined = false, scanning = false, busyUntil = 0, failShownAt = 0;

    function setMsg(text, kind) {
      msg.textContent = text;
      box.classList.toggle("success", kind === "success");
      box.classList.toggle("fail", kind === "fail");
    }
    function resetMsg() { setMsg("얼굴을 타원 안에 맞춰 주세요", ""); }

    async function sendRecognized(name, photo) {
      if (!dev || !joined) { setMsg("연결이 안 됐어요. 사범님께 알려 주세요", "fail"); return false; }
      try {
        const payload = { name: name, group: groupOf(name), at: Date.now(), photo: photo || "" };
        let event = { type: "recognized", name: payload.name, group: payload.group, at: payload.at, photo: "" };
        try {
          // 이름·사진은 방 키로 암호화해 서버에 평문으로 남기지 않음
          event = { type: "recognized", enc: await FaceCrypto.encryptJSON(await FaceCrypto.roomKey(roomParam), payload) };
        } catch (e) { event.photo = payload.photo; }
        await dev.send(event);
        return true;
      } catch (e) {
        setMsg("전송에 실패했어요. 다시 해주세요", "fail");
        return false;
      }
    }
    async function onRecognized(name, photo) {
      const now = Date.now();
      if (now < (recent.get(name) || 0)) return;
      recent.set(name, now + SAME_STUDENT_COOLDOWN_MS);
      busyUntil = now + 2600;
      setMsg(name + " 학생, 인식이 되었습니다!", "success");
      successSound();
      await sendRecognized(name, photo);
      setTimeout(() => { if (Date.now() >= busyUntil) resetMsg(); }, 2700);
    }

    async function scanLoop() {
      if (scanning) return;
      scanning = true;
      while (true) {
        await new Promise((r) => setTimeout(r, 350));
        if (!modelsReady || video.readyState < 2 || document.hidden) continue;
        if (Date.now() < busyUntil) continue;
        try {
          const landmarks = detectLandmarks(video);
          if (!landmarks) { if (box.classList.contains("fail")) resetMsg(); continue; }
          if (!kioskTemplates.length) {
            if (Date.now() - failShownAt > 3000) { failShownAt = Date.now(); setMsg("등록된 얼굴이 없어요. 이름 직접 선택을 눌러 주세요", "fail"); }
            continue;
          }
          const vector = await embeddingFrom(video, video.videoWidth, video.videoHeight, landmarks);
          let best = -Infinity, second = -1, candidate = "";
          kioskTemplates.forEach((t) => {
            const score = cosine(vector, t.vector);
            if (score > best) { second = Math.max(second, best); best = score; candidate = t.name; }
            else if (score > second) second = score;
          });
          if (best >= MATCH_THRESHOLD && best - second >= MATCH_MARGIN) {
            await onRecognized(candidate, thumbnailFromVideo(video));
          } else if (Date.now() - failShownAt > 2500) {
            failShownAt = Date.now();
            setMsg("다시 해주세요", "fail");
            setTimeout(() => { if (Date.now() >= busyUntil && box.classList.contains("fail")) resetMsg(); }, 1600);
          }
        } catch (e) { /* 프레임 건너뜀 */ }
      }
    }

    function renderNameGrid() {
      const grid = $("kioskNameGrid");
      grid.innerHTML = "";
      const names = kioskRoster;
      if (!names.length) {
        grid.innerHTML = '<div class="empty-msg">명단을 불러오지 못했어요.<br>사범님께 알려 주세요.</div>';
        return;
      }
      names.forEach((s) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "kiosk-name-btn";
        btn.textContent = s.name;
        btn.addEventListener("click", async () => {
          $("kioskManual").style.display = "none";
          await onRecognized(s.name, thumbnailFromVideo(video));
        });
        grid.appendChild(btn);
      });
    }
    $("kioskManualBtn").addEventListener("click", () => { renderNameGrid(); $("kioskManual").style.display = "flex"; });
    $("kioskManualCloseBtn").addEventListener("click", () => { $("kioskManual").style.display = "none"; });

    // 서버 연결 (슬롯 1 = 입구 태블릿)
    if (roomParam && window.LiveSync) {
      dev = LiveSync.createDevice("face", roomParam, {
        async onHostState(state) {
          if (!state) return;
          let list = Array.isArray(state.templates) ? state.templates : null;
          if (state.templatesEnc) {
            try {
              list = await FaceCrypto.decryptJSON(await FaceCrypto.roomKey(roomParam), state.templatesEnc);
            } catch (e) { list = null; }
          }
          if (Array.isArray(list)) {
            kioskTemplates = list.map((t) => ({ name: t.name, group: t.group || "", vector: normalizeVector(t.vector || []) }));
          }
          if (Array.isArray(state.roster) && state.roster.length) kioskRoster = state.roster;
          status.textContent = "🟢 사범님 태블릿과 연결됨 · 등록 얼굴 " + kioskTemplates.length + "명";
        },
        onKicked() {
          joined = false;
          status.textContent = "🔴 연결이 끊겼어요. 사범님께 알려 주세요.";
          setTimeout(connect, 3000);
        }
      });
      var connect = function () {
        dev.join(1).then(() => {
          joined = true;
          status.textContent = "🟢 사범님 태블릿과 연결됨";
        }).catch(() => {
          status.textContent = "🔴 서버 연결 실패 · 다시 시도 중… (처음 연결은 1분쯤 걸릴 수 있어요)";
          setTimeout(connect, 5000);
        });
      };
      connect();
    } else {
      status.textContent = "🔴 연결 주소가 없어요. 사범님 QR로 다시 들어와 주세요.";
    }

    loadRoster().then((ok) => { if (ok && !kioskRoster.length) kioskRoster = roster.slice(); });

    (async () => {
      setMsg("인식 기능을 준비하고 있어요…", "");
      const okModels = await loadModels();
      try {
        await startCamera(video);
        placeholder.style.display = "none";
      } catch (e) {
        placeholder.textContent = "카메라를 켤 수 없어요. 이름 직접 선택을 눌러 주세요.";
        setMsg("카메라 권한을 확인해 주세요", "fail");
        return;
      }
      if (!okModels) {
        setMsg("얼굴 인식을 불러오지 못했어요. 이름 직접 선택을 눌러 주세요", "fail");
        status.textContent = "⚠️ 수동 이름 선택 모드";
        return;
      }
      resetMsg();
      scanLoop();
    })();
  }

  // ============================================================
  // 사범님 태블릿 (호스트)
  // ============================================================
  function initHost() {
    let queue = []; // [{id,name,group,at,photo}]
    let records = [];
    try { records = JSON.parse(localStorage.getItem(RECORD_KEY) || "[]") || []; } catch (e) { records = []; }
    let selectedSlot = guessSlot();
    let selectedStudent = "";
    let unregOnly = false;
    let enrollStream = null;
    let capturing = false;

    function guessSlot() {
      const h = new Date().getHours();
      if (h < 15) return "2시부";
      if (h < 16) return "3시부";
      if (h < 17) return "4시부";
      if (h < 18) return "5시부";
      return "6시부";
    }
    function saveRecords() {
      try { localStorage.setItem(RECORD_KEY, JSON.stringify(records.slice(0, 500))); } catch (e) {}
    }

    // ---------- PIN ----------
    let pin = localStorage.getItem(PIN_KEY) || "0000";
    let pinInput = "", pinMode = "unlock"; // unlock | change-new | change-confirm
    let pinNew = "";
    const pinOverlay = $("pinOverlay");
    function renderPin() {
      $("pinDots").textContent = [0, 1, 2, 3].map((i) => (i < pinInput.length ? "●" : "○")).join(" ");
      $("pinMsg").textContent = pinMode === "change-new" ? "새 PIN 4자리를 입력하세요"
        : pinMode === "change-confirm" ? "새 PIN을 한 번 더 입력하세요" : "";
    }
    function pinDone() {
      if (pinMode === "unlock") {
        if (pinInput === pin) {
          sessionStorage.setItem("ifirst_face_unlocked", "1");
          pinOverlay.style.display = "none";
        } else { $("pinMsg").textContent = "PIN이 달라요. 다시 입력해 주세요."; }
      } else if (pinMode === "change-new") {
        pinNew = pinInput; pinMode = "change-confirm";
      } else {
        if (pinInput === pinNew) {
          pin = pinNew;
          localStorage.setItem(PIN_KEY, pin);
          pinMode = "unlock";
          pinOverlay.style.display = "none";
          showToast("PIN을 변경했습니다.");
        } else { pinMode = "change-new"; $("pinMsg").textContent = "서로 달라요. 처음부터 입력해 주세요."; }
      }
      pinInput = "";
      renderPin();
    }
    (function buildPinPad() {
      const pad = $("pinPad");
      ["1", "2", "3", "4", "5", "6", "7", "8", "9", "지우기", "0", "취소"].forEach((k) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "pin-key";
        btn.textContent = k;
        btn.addEventListener("click", () => {
          if (k === "지우기") pinInput = pinInput.slice(0, -1);
          else if (k === "취소") {
            if (pinMode !== "unlock") { pinMode = "unlock"; pinOverlay.style.display = "none"; }
            pinInput = "";
          } else if (pinInput.length < 4) {
            pinInput += k;
            if (pinInput.length === 4) { renderPin(); setTimeout(pinDone, 120); return; }
          }
          renderPin();
        });
        pad.appendChild(btn);
      });
    })();
    if (sessionStorage.getItem("ifirst_face_unlocked") === "1" || (window.CoachSession && CoachSession.has())) pinOverlay.style.display = "none";
    renderPin();
    $("pinChangeBtn").addEventListener("click", () => {
      pinMode = "change-new"; pinInput = "";
      pinOverlay.style.display = "flex";
      renderPin();
    });

    // ---------- 호스트 연결 ----------
    const connBadge = $("connBadge");
    let host = null;
    let kioskConnected = false;
    async function broadcastState() {
      if (!host) return;
      if (!kioskConnected) {
        // 입구 태블릿이 없을 때는 방 상태에 특징값·명단을 남기지 않음
        host.setState({ templates: [], roster: [] });
        return;
      }
      const list = activeTemplates().map((name) => ({
        name: name, group: templates[name].group || groupOf(name),
        // 사진은 전송하지 않고, 특징값은 소수 4자리로 줄여 암호화 전송
        vector: Array.from(templates[name].vector || [], (v) => Math.round(v * 10000) / 10000)
      }));
      try {
        const enc = await FaceCrypto.encryptJSON(await FaceCrypto.roomKey(host.room()), list);
        host.setState({ templatesEnc: enc, roster: roster });
      } catch (e) {
        host.setState({ templates: list, roster: roster });
      }
    }
    if (window.LiveSync) {
      host = LiveSync.createHost("face", {
        async onEvent(slot, event) {
          if (event && event.type === "recognized" && event.enc) {
            try {
              const payload = await FaceCrypto.decryptJSON(await FaceCrypto.roomKey(host.room()), event.enc);
              event = Object.assign({ type: "recognized" }, payload);
            } catch (e) { return; }
          }
          if (event && event.type === "recognized" && event.name) {
            queue.push({
              id: Date.now() + "-" + Math.random().toString(36).slice(2, 7),
              name: event.name, group: event.group || groupOf(event.name),
              at: event.at || Date.now(), photo: event.photo || ""
            });
            tone(1046, 160, 0, 0.1);
            renderQueue();
            showToast(event.name + " 학생이 대기열에 올라왔어요.");
          }
        },
        onSlots(slots) {
          const was = kioskConnected;
          kioskConnected = Array.isArray(slots) && slots.some((sl) => sl.slot === 1 && sl.connected);
          if (kioskConnected !== was) broadcastState();
        },
        onStatus(online) {
          connBadge.textContent = online ? "🟢 서버 연결됨" : "🟡 서버 연결 중…";
          connBadge.className = "conn-badge " + (online ? "online" : "offline");
        }
      });
      host.ready.then(() => { broadcastState(); }).catch(() => {
        connBadge.textContent = "🔴 서버 연결 실패";
        connBadge.className = "conn-badge offline";
      });
    } else {
      connBadge.textContent = "🔴 동기화 모듈 없음";
    }
    function kioskUrl() {
      const room = host ? host.room() : "";
      return location.origin + location.pathname + "?kiosk=1&room=" + (room || "");
    }
    $("qrBtn").addEventListener("click", () => {
      const url = kioskUrl();
      $("qrUrl").textContent = url;
      try { if (window.drawQrToCanvas) drawQrToCanvas($("qrCanvas"), url); } catch (e) {}
      $("qrModal").style.display = "flex";
    });
    $("qrCloseBtn").addEventListener("click", () => { $("qrModal").style.display = "none"; });
    $("homeBtn").addEventListener("click", () => { location.href = "../../index.html"; });

    // ---------- 탭 ----------
    function setTab(which) {
      $("tabQueueBtn").classList.toggle("selected", which === "queue");
      $("tabEnrollBtn").classList.toggle("selected", which === "enroll");
      $("tabArchiveBtn").classList.toggle("selected", which === "archive");
      $("queuePanel").style.display = which === "queue" ? "flex" : "none";
      $("enrollPanel").style.display = which === "enroll" ? "flex" : "none";
      $("archivePanel").style.display = which === "archive" ? "flex" : "none";
      if (which === "archive") renderArchive();
    }
    $("tabQueueBtn").addEventListener("click", () => setTab("queue"));
    $("tabEnrollBtn").addEventListener("click", () => setTab("enroll"));
    $("tabArchiveBtn").addEventListener("click", () => setTab("archive"));

    // ---------- 탭 ① 대기 승인 ----------
    (function buildSlots() {
      const row = $("slotRow");
      ["2시부", "3시부", "4시부", "5시부", "6시부"].forEach((slot) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "option-btn" + (slot === selectedSlot ? " selected" : "");
        btn.textContent = slot;
        btn.addEventListener("click", () => {
          selectedSlot = slot;
          row.querySelectorAll(".option-btn").forEach((b) => b.classList.toggle("selected", b.textContent === slot));
        });
        row.appendChild(btn);
      });
    })();
    function renderQueue() {
      $("queueCount").textContent = queue.length ? "(" + queue.length + "명)" : "";
      const list = $("queueList");
      list.innerHTML = "";
      if (!queue.length) {
        list.innerHTML = '<div class="empty-msg">대기 중인 학생이 없어요.<br>입구 태블릿에서 인식되면 여기에 올라옵니다.</div>';
        return;
      }
      queue.forEach((item) => {
        const card = document.createElement("div");
        card.className = "queue-card";
        const regPhoto = templates[item.name] && !templates[item.name].deletedAt && templates[item.name].photo;
        const photoHtml = item.photo || regPhoto
          ? '<img class="queue-photo" src="' + esc(item.photo || regPhoto) + '" alt="" />'
          : '<div class="queue-photo">🧒</div>';
        card.innerHTML = photoHtml +
          '<div class="queue-info"><div class="queue-name">' + esc(item.name) + '</div>' +
          '<div class="queue-meta">' + esc(item.group || "") + " · 인식 " + timeStr(item.at) + "</div></div>" +
          '<div class="queue-actions"><button type="button" class="ctrl-btn ok-btn">확인 OK</button>' +
          '<button type="button" class="ctrl-btn del-btn">오인식 삭제</button></div>';
        card.querySelector(".ok-btn").addEventListener("click", () => approve(item.id));
        card.querySelector(".del-btn").addEventListener("click", () => {
          queue = queue.filter((q) => q.id !== item.id);
          renderQueue();
          showToast(item.name + " 대기 항목을 삭제했어요.");
        });
        list.appendChild(card);
      });
    }
    async function approve(id) {
      const item = queue.find((q) => q.id === id);
      if (!item) return;
      queue = queue.filter((q) => q.id !== id);
      const record = {
        date: todayStr(), timeSlot: selectedSlot, name: item.name,
        group: item.group || groupOf(item.name), at: item.at, status: "전송 중"
      };
      records.unshift(record);
      saveRecords(); renderQueue(); renderRecords();
      try {
        await fetch(APPS_SCRIPT_URL, {
          method: "POST", mode: "no-cors",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({ action: "attendance", date: record.date, timeSlot: record.timeSlot, name: record.name, group: record.group })
        });
        record.status = "시트 전송됨";
      } catch (e) {
        record.status = "전송 실패(로컬 저장됨)";
      }
      saveRecords(); renderRecords();
      showToast(item.name + " " + selectedSlot + " 출석 기록 완료");
    }
    $("approveAllBtn").addEventListener("click", async () => {
      if (!queue.length) { showToast("승인할 대기 학생이 없어요."); return; }
      const ids = queue.map((q) => q.id);
      for (const id of ids) await approve(id);
    });
    function renderRecords() {
      const list = $("recordsList");
      list.innerHTML = "";
      if (!records.length) {
        list.innerHTML = '<div class="empty-msg" style="font-size:19px">아직 승인 기록이 없어요.</div>';
        return;
      }
      records.slice(0, 60).forEach((r) => {
        const row = document.createElement("div");
        row.className = "record-row";
        const failed = /실패/.test(r.status || "");
        row.innerHTML = esc(r.date) + " · " + esc(r.timeSlot) + " · <b>" + esc(r.name) + "</b> " + esc(r.group || "") +
          '<br><span class="rec-status' + (failed ? " failed" : "") + '">' + esc(r.status || "") + "</span> · " + timeStr(r.at);
        list.appendChild(row);
      });
    }
    $("csvBtn").addEventListener("click", () => {
      if (!records.length) { showToast("내보낼 기록이 없어요."); return; }
      const lines = ["날짜,타임,이름,부,인식시각,상태"].concat(records.map((r) =>
        [r.date, r.timeSlot, r.name, r.group || "", timeStr(r.at), r.status || ""]
          .map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(",")));
      const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "얼굴출석_" + todayStr() + ".csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    });

    // ---------- 탭 ② 얼굴 등록 ----------
    function renderStudents() {
      const list = $("studentList");
      const query = $("searchInput").value.trim();
      list.innerHTML = "";
      const names = roster.slice();
      Object.keys(templates).forEach((name) => {
        if (!names.some((s) => s.name === name)) names.push({ name: name, group: templates[name].group || "" });
      });
      const shown = names.filter((s) =>
        (!query || s.name.indexOf(query) >= 0) &&
        (!unregOnly || !templates[s.name] || templates[s.name].deletedAt));
      if (!shown.length) {
        list.innerHTML = '<div class="empty-msg" style="font-size:20px">표시할 학생이 없어요.<br>명단 새로고침을 눌러 보세요.</div>';
        return;
      }
      shown.forEach((s) => {
        const t = templates[s.name];
        const row = document.createElement("button");
        row.type = "button";
        row.className = "student-row" + (s.name === selectedStudent ? " selected" : "");
        row.innerHTML = (t && t.photo && !t.deletedAt
          ? '<img class="student-photo" src="' + esc(t.photo) + '" alt="" />'
          : '<div class="student-photo">🧒</div>') +
          '<div class="student-info"><div class="student-name">' + esc(s.name) + '</div>' +
          '<div class="student-meta">' + esc(s.group || "") + "</div></div>" +
          (t && t.deletedAt ? '<span class="reg-badge deleted">삭제됨 · 보관함 복원</span>'
            : t ? '<span class="reg-badge">등록됨</span>' : '<span class="reg-badge none">미등록</span>');
        row.addEventListener("click", () => {
          selectedStudent = s.name;
          $("consentCheck").checked = false;
          $("enrollTarget").textContent = s.name + (s.group ? " · " + s.group : "") +
            (t && t.deletedAt ? " (삭제됨 · 보관함에서 복원 가능)" : t ? " (재촬영 가능)" : "");
          renderStudents();
        });
        list.appendChild(row);
      });
    }
    async function refreshRosterUI() {
      $("rosterStatus").textContent = "명단 불러오는 중…";
      const ok = await loadRoster();
      $("rosterStatus").textContent = ok
        ? "출석부 명단 " + roster.length + "명 연동됨 · 등록 " + activeTemplates().length + "명"
        : "명단 연동 실패 · 저장된 명단 " + roster.length + "명 사용 중 (직접 입력도 가능)";
      renderStudents();
      broadcastState();
    }
    $("rosterReloadBtn").addEventListener("click", refreshRosterUI);
    $("searchInput").addEventListener("input", renderStudents);
    $("unregFilterBtn").addEventListener("click", () => {
      unregOnly = !unregOnly;
      $("unregFilterBtn").classList.toggle("selected", unregOnly);
      renderStudents();
    });
    $("manualAddBtn").addEventListener("click", () => {
      const name = $("manualNameInput").value.trim();
      if (!name) { showToast("이름을 입력해 주세요."); return; }
      if (!roster.some((s) => s.name === name)) {
        roster.push({ name: name, group: "" });
        try { localStorage.setItem(ROSTER_KEY, JSON.stringify(roster)); } catch (e) {}
      }
      $("manualNameInput").value = "";
      selectedStudent = name;
      $("enrollTarget").textContent = name;
      renderStudents();
      broadcastState();
    });

    function setEnrollStatus(text) { $("enrollStatus").textContent = text; }
    $("cameraToggleBtn").addEventListener("click", async () => {
      const video = $("enrollVideo");
      if (enrollStream) {
        enrollStream.getTracks().forEach((t) => t.stop());
        enrollStream = null;
        video.srcObject = null;
        $("enrollPlaceholder").style.display = "flex";
        $("cameraToggleBtn").textContent = "카메라 켜기";
        return;
      }
      try {
        enrollStream = await startCamera(video);
        $("enrollPlaceholder").style.display = "none";
        $("cameraToggleBtn").textContent = "카메라 끄기";
        setEnrollStatus("얼굴을 타원에 맞추고 촬영 등록을 눌러 주세요.");
      } catch (e) {
        setEnrollStatus("카메라를 켤 수 없어요. 권한을 확인하거나 사진 불러오기를 이용해 주세요.");
      }
    });
    async function ensureModelsOrGuide() {
      if (modelsReady) return true;
      setEnrollStatus("인식 모델을 불러오는 중… 처음 한 번은 시간이 걸려요.");
      const ok = await loadModels();
      if (!ok) setEnrollStatus("모델 로딩에 실패했어요. 네트워크 확인 후 다시 시도해 주세요. (수동 이름 선택 출석은 키오스크에서 가능)");
      return ok;
    }
    function requireConsent() {
      if ($("consentCheck").checked) return true;
      showToast("학생·보호자 동의 확인 체크가 필요해요.");
      setEnrollStatus("등록하려면 동의 확인 체크를 먼저 해 주세요.");
      return false;
    }
    async function registerTemplate(name, vector, photo) {
      await templatesReady;
      if (!requireConsent()) return;
      const now = Date.now();
      templates[name] = {
        vector: Array.from(vector), photo: photo || (templates[name] && templates[name].photo) || "",
        group: groupOf(name), updatedAt: now, consentAt: now, deletedAt: 0
      };
      saveTemplates();
      renderStudents();
      broadcastState();
      successSound();
      setEnrollStatus(name + " 얼굴 등록 완료! 입구 태블릿에 바로 반영됐어요.");
      showToast(name + " 얼굴 등록 완료");
    }
    $("captureBtn").addEventListener("click", async () => {
      if (capturing) return;
      if (!selectedStudent) { showToast("먼저 학생을 선택해 주세요."); return; }
      if (!requireConsent()) return;
      const video = $("enrollVideo");
      if (!enrollStream || video.readyState < 2) { showToast("먼저 카메라를 켜 주세요."); return; }
      if (!(await ensureModelsOrGuide())) return;
      capturing = true;
      try {
        const vectors = [];
        let tries = 0;
        while (vectors.length < 5 && tries < 40) {
          tries++;
          setEnrollStatus("촬영 중… " + (vectors.length + 1) + " / 5장 (얼굴을 타원에 맞춰 주세요)");
          const landmarks = detectLandmarks(video);
          if (landmarks) {
            try { vectors.push(await embeddingFrom(video, video.videoWidth, video.videoHeight, landmarks)); } catch (e) {}
          }
          await new Promise((r) => setTimeout(r, 420));
        }
        if (vectors.length < 3) {
          setEnrollStatus("얼굴을 충분히 잡지 못했어요. 밝은 곳에서 다시 촬영해 주세요.");
          return;
        }
        registerTemplate(selectedStudent, averagedEmbedding(vectors), thumbnailFromVideo(video));
      } finally { capturing = false; }
    });
    $("photoFileInput").addEventListener("change", async (ev) => {
      const file = ev.target.files && ev.target.files[0];
      ev.target.value = "";
      if (!file) return;
      if (!selectedStudent) { showToast("먼저 학생을 선택해 주세요."); return; }
      if (!requireConsent()) return;
      if (!(await ensureModelsOrGuide())) return;
      try {
        setEnrollStatus("사진에서 얼굴을 찾는 중…");
        const img = new Image();
        const url = URL.createObjectURL(file);
        await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = url; });
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
        canvas.getContext("2d").drawImage(img, 0, 0);
        const landmarks = detectLandmarks(canvas);
        if (!landmarks) { setEnrollStatus("사진에서 얼굴을 찾지 못했어요. 정면 얼굴 사진으로 다시 시도해 주세요."); return; }
        const vector = await embeddingFrom(canvas, canvas.width, canvas.height, landmarks);
        const thumb = document.createElement("canvas");
        thumb.width = 160; thumb.height = 160;
        const side = Math.min(canvas.width, canvas.height);
        thumb.getContext("2d").drawImage(canvas, (canvas.width - side) / 2, (canvas.height - side) / 2, side, side, 0, 0, 160, 160);
        registerTemplate(selectedStudent, vector, thumb.toDataURL("image/jpeg", 0.72));
        URL.revokeObjectURL(url);
      } catch (e) {
        setEnrollStatus("사진 등록에 실패했어요. 다른 사진으로 시도해 주세요.");
      }
    });
    $("deleteTemplateBtn").addEventListener("click", async () => {
      await templatesReady;
      if (!selectedStudent || !templates[selectedStudent] || templates[selectedStudent].deletedAt) {
        showToast("삭제할 등록이 없어요."); return;
      }
      if (!confirm(selectedStudent + " 얼굴 등록을 삭제할까요? 보관함에서 복원할 수 있어요.")) return;
      templates[selectedStudent].deletedAt = Date.now();
      saveTemplates();
      renderStudents();
      broadcastState();
      setEnrollStatus(selectedStudent + " 등록을 삭제했어요. 보관함에서 복원할 수 있어요.");
    });

    // ---------- 탭 ③ 등록사진 보관함 ----------
    let archiveDeletedOnly = false;
    function dateStr(ts) {
      if (!ts) return "-";
      const d = new Date(ts);
      return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }
    function renderArchive() {
      const grid = $("archiveGrid");
      const query = $("archiveSearchInput").value.trim();
      const names = Object.keys(templates)
        .filter((name) => Boolean(templates[name].deletedAt) === archiveDeletedOnly)
        .filter((name) => !query || name.indexOf(query) >= 0)
        .sort((a, b) => a.localeCompare(b, "ko"));
      $("archiveStatus").textContent = (archiveDeletedOnly ? "삭제된 사진 " : "등록사진 ") + names.length + "명";
      grid.innerHTML = "";
      if (!names.length) {
        grid.innerHTML = '<div class="empty-msg">' + (archiveDeletedOnly
          ? "삭제된 등록사진이 없어요." : "등록된 사진이 없어요.<br>② 얼굴 등록에서 먼저 등록해 주세요.") + "</div>";
        return;
      }
      names.forEach((name) => {
        const t = templates[name];
        const card = document.createElement("div");
        card.className = "archive-card" + (t.deletedAt ? " deleted" : "");
        card.innerHTML = (t.photo
          ? '<img class="archive-photo" src="' + esc(t.photo) + '" alt="" />'
          : '<div class="archive-photo">🧒</div>') +
          '<div class="archive-name">' + esc(name) + "</div>" +
          '<div class="archive-meta">' + esc(t.group || groupOf(name) || "") +
          "<br>등록 " + dateStr(t.updatedAt) + " · 동의 " + dateStr(t.consentAt) +
          (t.deletedAt ? "<br>삭제 " + dateStr(t.deletedAt) : "") + "</div>" +
          '<div class="archive-actions">' +
          '<button type="button" class="ctrl-btn view-btn">크게 보기</button>' +
          (t.deletedAt
            ? '<button type="button" class="ctrl-btn restore-btn">복원</button>' +
              '<button type="button" class="ctrl-btn danger-btn purge-btn">완전 삭제</button>'
            : '<button type="button" class="ctrl-btn retake-btn">재촬영</button>' +
              '<button type="button" class="ctrl-btn danger-btn del-btn">삭제</button>') +
          "</div>";
        card.querySelector(".view-btn").addEventListener("click", () => {
          $("photoModalTitle").textContent = name + " 등록사진";
          $("photoModalImg").src = t.photo || "";
          $("photoModalMeta").textContent = "등록 " + dateStr(t.updatedAt) + " · 동의 확인 " + dateStr(t.consentAt) +
            (t.deletedAt ? " · 삭제 " + dateStr(t.deletedAt) : "");
          $("photoModal").style.display = "flex";
        });
        const retake = card.querySelector(".retake-btn");
        if (retake) retake.addEventListener("click", () => {
          selectedStudent = name;
          $("consentCheck").checked = false;
          $("enrollTarget").textContent = name + (t.group ? " · " + t.group : "") + " (재촬영)";
          setTab("enroll");
          renderStudents();
          setEnrollStatus("재촬영하려면 동의 확인 체크 후 카메라를 켜 주세요.");
        });
        const del = card.querySelector(".del-btn");
        if (del) del.addEventListener("click", async () => {
          await templatesReady;
          if (!confirm(name + " 등록사진을 삭제할까요? 이 화면에서 복원할 수 있어요.")) return;
          templates[name].deletedAt = Date.now();
          saveTemplates(); renderArchive(); renderStudents(); broadcastState();
          showToast(name + " 등록을 삭제했어요.");
        });
        const restore = card.querySelector(".restore-btn");
        if (restore) restore.addEventListener("click", async () => {
          await templatesReady;
          templates[name].deletedAt = 0;
          saveTemplates(); renderArchive(); renderStudents(); broadcastState();
          showToast(name + " 등록을 복원했어요.");
        });
        const purge = card.querySelector(".purge-btn");
        if (purge) purge.addEventListener("click", async () => {
          await templatesReady;
          if (!confirm(name + " 얼굴 특징값과 사진을 완전히 지울까요? 되돌릴 수 없어요.")) return;
          delete templates[name];
          saveTemplates(); renderArchive(); renderStudents(); broadcastState();
          showToast(name + " 등록을 완전히 삭제했어요.");
        });
        grid.appendChild(card);
      });
    }
    $("archiveSearchInput").addEventListener("input", renderArchive);
    $("archiveDeletedBtn").addEventListener("click", () => {
      archiveDeletedOnly = !archiveDeletedOnly;
      $("archiveDeletedBtn").textContent = archiveDeletedOnly ? "등록사진 보기" : "삭제된 사진 보기";
      $("archiveDeletedBtn").classList.toggle("selected", archiveDeletedOnly);
      renderArchive();
    });
    $("photoModalCloseBtn").addEventListener("click", () => { $("photoModal").style.display = "none"; });

    renderQueue();
    renderRecords();
    renderStudents();
    templatesReady = loadTemplates().then(() => {
      renderStudents();
      renderArchive();
      broadcastState();
    });
    refreshRosterUI();
  }
})();
