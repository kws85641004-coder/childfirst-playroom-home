(function () {
  const HOME_KEY = "ifirst_playroom_home_v1";
  const assets = window.PoomsaeAssets || { base: "", sets: {} };
  let soundOn = true, tvPad = false;
  try {
    const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
    soundOn = home.soundOn !== false;
    tvPad = Boolean(home.tvPad);
  } catch (e) {}
  document.documentElement.style.setProperty("--tv-pad", tvPad ? "28px" : "0px");
  const $ = (id) => document.getElementById(id);
  const viewportWrap = $("viewportWrap"), stage = $("stage"), toastEl = $("toast");
  document.querySelectorAll(".modal-backdrop,.winner-overlay,.result-overlay").forEach((el) => stage.appendChild(el));
  stage.appendChild(toastEl);
  function fitStage() {
    const s = Math.min((viewportWrap.clientWidth || innerWidth) / 1280, (viewportWrap.clientHeight || innerHeight) / 800);
    stage.style.transform = `scale(${s > 0 ? s : 1})`;
  }
  new ResizeObserver(fitStage).observe(viewportWrap);
  addEventListener("resize", fitStage);
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 1600);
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
  function speak(text, onend) {
    if (!soundOn || !("speechSynthesis" in window)) { if (onend) onend(); return; }
    try {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "ko-KR";
      utter.rate = 0.95;
      if (onend) { utter.onend = onend; utter.onerror = onend; }
      speechSynthesis.speak(utter);
    } catch (e) { if (onend) onend(); }
  }
  const KEY = "ifirst_charades_v1";
  const DEFAULT_TOPICS = [{"id": "taekwondo", "name": "태권도", "icon": "🥋", "words": ["앞차기", "돌려차기", "옆차기", "뒤차기", "내려차기", "후려차기", "밀어차기", "뛰어앞차기", "뛰어돌려차기", "뛰어옆차기", "두발차기", "연속차기", "몸통지르기", "얼굴지르기", "두번지르기", "아래막기", "몸통막기", "얼굴막기", "손날막기", "바깥막기", "안막기", "헤쳐막기", "가위막기", "손날치기", "등주먹치기", "팔굽치기", "무릎치기", "바탕손막기", "주춤서기", "앞굽이"]}, {"id": "animals", "name": "동물", "icon": "🐯", "words": ["호랑이", "사자", "코끼리", "기린", "원숭이", "고릴라", "침팬지", "오랑우탄", "펭귄", "캥거루", "코알라", "판다", "북극곰", "반달곰", "불곰", "여우", "늑대", "하이에나", "치타", "표범", "재규어", "얼룩말", "코뿔소", "하마", "낙타", "사슴", "순록", "고라니", "멧돼지", "다람쥐"]}, {"id": "sports", "name": "운동·놀이", "icon": "🏃", "words": ["축구", "농구", "야구", "배구", "피구", "족구", "수영", "다이빙", "배드민턴", "탁구", "테니스", "볼링", "골프", "양궁", "사격", "펜싱", "복싱", "유도", "씨름", "레슬링", "역도", "체조", "리듬체조", "마라톤", "달리기", "이어달리기", "허들", "높이뛰기", "멀리뛰기", "줄다리기"]}, {"id": "food", "name": "음식", "icon": "🍔", "words": ["라면", "컵라면", "짜장면", "짬뽕", "우동", "냉면", "칼국수", "잔치국수", "비빔국수", "스파게티", "햄버거", "피자", "치킨", "돈가스", "탕수육", "만두", "군만두", "떡볶이", "순대", "어묵", "김밥", "삼각김밥", "주먹밥", "유부초밥", "초밥", "비빔밥", "볶음밥", "카레라이스", "오므라이스", "덮밥"]}, {"id": "jobs", "name": "직업", "icon": "🚒", "words": ["소방관", "경찰관", "의사", "간호사", "치과의사", "약사", "수의사", "구급대원", "선생님", "교장선생님", "태권도사범님", "유치원선생님", "요리사", "제빵사", "바리스타", "농부", "어부", "목수", "건축가", "정비사", "전기기사", "배관공", "청소원", "환경미화원", "우체부", "택배기사", "배달원", "버스기사", "택시기사", "기관사"]}, {"id": "characters", "name": "만화·캐릭터", "icon": "🎬", "words": ["뽀로로", "크롱", "루피", "에디", "포비", "패티", "해리포터", "도라에몽", "진구", "짱구", "흰둥이", "철수", "유리", "훈이", "맹구", "피카츄", "파이리", "꼬부기", "이상해씨", "잠만보", "이브이", "뮤츠", "마리오", "루이지", "피치공주", "쿠파", "요시", "커비", "소닉", "스티브"]}, {"id": "school", "name": "학교·교실", "icon": "🏫", "words": ["교실", "칠판", "분필", "지우개", "책상", "의자", "사물함", "신발장", "교탁", "시간표", "책가방", "필통", "연필", "샤프", "볼펜", "색연필", "크레파스", "사인펜", "형광펜", "연필깎이", "자", "삼각자", "각도기", "컴퍼스", "가위", "풀", "테이프", "스테이플러", "클립", "공책"]}, {"id": "vehicles", "name": "탈것·교통", "icon": "🚗", "words": ["자동차", "버스", "마을버스", "고속버스", "스쿨버스", "택시", "경찰차", "소방차", "구급차", "트럭", "덤프트럭", "레미콘", "포크레인", "불도저", "크레인", "지게차", "청소차", "견인차", "캠핑카", "스포츠카", "경주용차", "오픈카", "전기차", "오토바이", "스쿠터", "자전거", "세발자전거", "외발자전거", "킥보드", "유모차"]}, {"id": "nature", "name": "자연·날씨", "icon": "🌈", "words": ["해", "달", "별", "구름", "하늘", "무지개", "비", "소나기", "장마", "눈", "함박눈", "우박", "진눈깨비", "바람", "태풍", "회오리바람", "번개", "천둥", "안개", "서리", "이슬", "고드름", "얼음", "눈보라", "황사", "미세먼지", "봄", "여름", "가을", "겨울"]}, {"id": "instruments", "name": "악기·음악", "icon": "🎸", "words": ["피아노", "그랜드피아노", "전자피아노", "오르간", "아코디언", "멜로디언", "하모니카", "리코더", "플루트", "클라리넷", "오보에", "바순", "색소폰", "트럼펫", "트롬본", "호른", "튜바", "호루라기", "오카리나", "팬플루트", "바이올린", "비올라", "첼로", "콘트라베이스", "기타", "통기타", "일렉기타", "베이스기타", "우쿨렐레", "하프"]}, {"id": "places", "name": "장소·여행", "icon": "🎡", "words": ["집", "아파트", "학교", "태권도장", "학원", "유치원", "어린이집", "놀이터", "공원", "동물원", "식물원", "수족관", "놀이공원", "워터파크", "눈썰매장", "스키장", "스케이트장", "수영장", "축구장", "야구장", "농구장", "체육관", "볼링장", "영화관", "공연장", "박물관", "미술관", "과학관", "도서관", "서점"]}];
  let topics = JSON.parse(JSON.stringify(DEFAULT_TOPICS));
  let mode = "tv"; // tv | phone
  let topicId = topics[0].id;
  let roundSec = 30;
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (Array.isArray(s.topics) && s.topics.length) topics = s.topics;
    if (s.mode === "tv" || s.mode === "phone") mode = s.mode;
    if (s.topicId && topics.some((t) => t.id === s.topicId)) topicId = s.topicId;
    if ([30, 60, 90, 120].includes(s.roundSec)) roundSec = s.roundSec;
  } catch (e) {}

  const setupView = $("setupView"), waitView = $("waitView"), playView = $("playView"), resultView = $("resultView");
  let deck = [], deckIdx = 0;
  let correctCount = 0, passCount = 0;
  let played = []; // {word, ok}
  let remainSec = roundSec;
  let timerId = null, paused = false, playing = false;
  let modalMode = "add"; // add | edit

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ topics, mode, topicId, roundSec })); } catch (e) {}
  }
  function show(view) {
    [setupView, waitView, playView, resultView].forEach((v) => { v.style.display = v === view ? "flex" : "none"; });
  }
  function currentTopic() { return topics.find((t) => t.id === topicId) || topics[0]; }
  function fmt(sec) {
    return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
  }

  function syncSetup() {
    $("modeTvBtn").classList.toggle("selected", mode === "tv");
    $("modePhoneBtn").classList.toggle("selected", mode === "phone");
    const grid = $("topicGrid");
    grid.innerHTML = "";
    topics.forEach((topic) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "topic-btn" + (topic.id === topicId ? " selected" : "");
      btn.textContent = `${topic.icon || ""} ${topic.name}`.trim();
      btn.addEventListener("click", () => { topicId = topic.id; save(); syncSetup(); });
      grid.appendChild(btn);
    });
    const row = $("timeRow");
    row.innerHTML = "";
    [30, 60, 90, 120].forEach((sec) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-btn" + (sec === roundSec ? " selected" : "");
      btn.textContent = sec + "초";
      btn.addEventListener("click", () => { roundSec = sec; save(); syncSetup(); });
      row.appendChild(btn);
    });
  }

  // ---------- 주제 편집 ----------
  function openTopicModal(edit) {
    modalMode = edit ? "edit" : "add";
    $("topicModalTitle").textContent = edit ? "선택 주제 수정" : "새 주제";
    if (edit) {
      const topic = currentTopic();
      $("topicNameInput").value = topic.name;
      $("topicWordsInput").value = topic.words.join(", ");
    } else {
      $("topicNameInput").value = "";
      $("topicWordsInput").value = "";
    }
    $("topicModal").style.display = "flex";
  }
  function closeTopicModal() { $("topicModal").style.display = "none"; }
  $("addTopicBtn").addEventListener("click", () => openTopicModal(false));
  $("editTopicBtn").addEventListener("click", () => openTopicModal(true));
  $("topicCancelBtn").addEventListener("click", closeTopicModal);
  $("topicSaveBtn").addEventListener("click", () => {
    const name = $("topicNameInput").value.trim();
    const words = $("topicWordsInput").value.split(/[,\n]/).map((w) => w.trim()).filter(Boolean);
    if (!name) { showToast("주제 이름을 적어 주세요"); return; }
    if (words.length < 3) { showToast("단어를 3개 이상 적어 주세요"); return; }
    if (modalMode === "edit") {
      const topic = currentTopic();
      topic.name = name;
      topic.words = words;
    } else {
      const topic = { id: "custom-" + Date.now(), name, icon: "⭐", words };
      topics.push(topic);
      topicId = topic.id;
    }
    save();
    closeTopicModal();
    syncSetup();
    showToast("저장되었습니다");
  });
  $("resetTopicsBtn").addEventListener("click", () => {
    topics = JSON.parse(JSON.stringify(DEFAULT_TOPICS));
    topicId = topics[0].id;
    save();
    syncSetup();
    showToast("기본 주제로 되돌렸어요");
  });

  // ---------- 진행 ----------
  function syncWait() {
    $("waitMode").textContent = mode === "tv" ? "큰 화면 모드" : "폰 머리 모드";
    $("waitTime").textContent = fmt(roundSec);
    const topic = currentTopic();
    $("waitTopic").textContent = `${topic.icon || ""} ${topic.name} · 단어 ${topic.words.length}개`.trim();
  }
  function shuffleDeck() {
    deck = [...currentTopic().words];
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    deckIdx = 0;
  }
  function showWord() {
    if (deckIdx >= deck.length) shuffleDeck();
    const word = deck[deckIdx];
    const el = $("presentWord");
    el.textContent = word;
    el.style.fontSize = (word.length <= 4 ? 190 : word.length <= 6 ? 160 : word.length <= 8 ? 132 : 108) + "px";
  }
  function syncPlay() {
    $("remainInfo").textContent = "남은 시간 " + fmt(Math.max(0, remainSec));
    $("scoreInfo").textContent = `정답 ${correctCount} · 패스 ${passCount}`;
    $("pauseBtn").textContent = paused ? "계속" : "일시정지";
    $("correctBtn").disabled = paused;
    $("passBtn").disabled = paused;
  }
  function startRound() {
    shuffleDeck();
    correctCount = 0;
    passCount = 0;
    played = [];
    remainSec = roundSec;
    paused = false;
    playing = true;
    const topic = currentTopic();
    $("playTopic").textContent = `${topic.icon || ""} ${topic.name}`.trim();
    $("wordGuide").textContent = mode === "phone"
      ? "화면 왼쪽 터치 = 패스 · 오른쪽 터치 = 정답"
      : "키보드: 스페이스 정답 · X 패스";
    $("touchZones").style.display = mode === "phone" ? "flex" : "none";
    show(playView);
    showWord();
    syncPlay();
    if (timerId) clearInterval(timerId);
    timerId = setInterval(() => {
      if (paused) return;
      remainSec--;
      if (remainSec <= 0) {
        remainSec = 0;
        finishRound();
      }
      syncPlay();
    }, 1000);
  }
  function judge(ok) {
    if (!playing || paused) return;
    played.push({ word: deck[deckIdx], ok });
    if (ok) {
      correctCount++;
      tone(1046, 180, 0, 0.11);
      tone(1568, 320, 200, 0.11);
    } else {
      passCount++;
      tone(330, 200, 0, 0.1);
    }
    deckIdx++;
    showWord();
    syncPlay();
  }
  function finishRound() {
    playing = false;
    if (timerId) clearInterval(timerId);
    timerId = null;
    tone(440, 500, 0, 0.12);
    tone(440, 700, 560, 0.12);
    const topic = currentTopic();
    $("resultTopic").textContent = `${topic.icon || ""} ${topic.name}`.trim();
    $("resultScore").textContent = `정답 ${correctCount} · 패스 ${passCount}`;
    $("resultWords").textContent = played.length
      ? played.map((p) => (p.ok ? "○ " : "✕ ") + p.word).join("  ·  ")
      : "출제된 단어가 없어요";
    show(resultView);
  }
  function stopRound() {
    playing = false;
    if (timerId) clearInterval(timerId);
    timerId = null;
  }

  $("homeBtn").addEventListener("click", () => { location.href = "../../index.html"; });
  $("modeTvBtn").addEventListener("click", () => { mode = "tv"; save(); syncSetup(); });
  $("modePhoneBtn").addEventListener("click", () => { mode = "phone"; save(); syncSetup(); });
  $("switchBtn").addEventListener("click", () => { syncWait(); show(waitView); });
  $("waitExitBtn").addEventListener("click", () => { show(setupView); syncSetup(); });
  $("startBtn").addEventListener("click", startRound);
  $("correctBtn").addEventListener("click", () => judge(true));
  $("passBtn").addEventListener("click", () => judge(false));
  $("correctZone").addEventListener("click", () => judge(true));
  $("passZone").addEventListener("click", () => judge(false));
  $("pauseBtn").addEventListener("click", () => {
    if (!playing) return;
    paused = !paused;
    syncPlay();
  });
  $("playExitBtn").addEventListener("click", () => {
    stopRound();
    show(setupView);
    syncSetup();
  });
  $("againBtn").addEventListener("click", () => { syncWait(); show(waitView); });
  $("resultExitBtn").addEventListener("click", () => { show(setupView); syncSetup(); });
  document.addEventListener("keydown", (e) => {
    if (playView.style.display === "none") return;
    if (e.code === "Space") { e.preventDefault(); judge(true); }
    else if (e.key === "x" || e.key === "X") judge(false);
    else if (e.key === "p" || e.key === "P") {
      if (playing) { paused = !paused; syncPlay(); }
    }
  });

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  fitStage();
  syncSetup();
})();
