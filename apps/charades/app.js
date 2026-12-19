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
  const DEFAULT_TOPICS = [
    {
      id: "taekwondo", name: "태권도", icon: "🥋",
      words: ["앞차기", "돌려차기", "옆차기", "뒤차기", "내려차기", "후려차기", "밀어차기", "뛰어앞차기", "뛰어돌려차기", "뛰어옆차기", "두발차기", "연속차기", "몸통지르기", "얼굴지르기", "두번지르기", "아래막기", "몸통막기", "얼굴막기", "손날막기", "바깥막기", "안막기", "헤쳐막기", "가위막기", "손날치기", "등주먹치기", "팔굽치기", "무릎치기", "바탕손막기", "주춤서기", "앞굽이", "뒷굽이", "앞서기", "모아서기", "나란히서기", "학다리서기", "꼬아서기", "차렷", "경례", "준비자세", "기합", "품새", "태극1장", "태극2장", "태극3장", "태극4장", "태극5장", "태극6장", "태극7장", "태극8장", "고려품새", "겨루기", "송판격파", "주먹격파", "발차기격파", "공중격파", "낙법", "앞구르기", "뒤구르기", "옆돌기", "다리찢기", "도복", "흰띠", "노란띠", "초록띠", "파란띠", "빨간띠", "품띠", "검은띠", "띠묶기", "도복입기", "호구", "헤드기어", "팔보호대", "정강이보호대", "발보호대", "미트", "쌍미트", "샌드백", "격파판", "매트", "관장님", "사범님", "교범님", "심판", "선수", "승급심사", "승품심사", "국기원", "시범단", "태권체조", "줄넘기", "팔굽혀펴기", "윗몸일으키기", "제자리뛰기", "버피", "플랭크", "점수판", "금메달", "트로피", "시상식"]
    },
    {
      id: "animals", name: "동물", icon: "🐯",
      words: ["호랑이", "사자", "코끼리", "기린", "원숭이", "고릴라", "침팬지", "오랑우탄", "펭귄", "캥거루", "코알라", "판다", "북극곰", "반달곰", "불곰", "여우", "늑대", "하이에나", "치타", "표범", "재규어", "얼룩말", "코뿔소", "하마", "낙타", "사슴", "순록", "고라니", "멧돼지", "다람쥐", "청설모", "고슴도치", "너구리", "오소리", "수달", "비버", "두더지", "박쥐", "강아지", "고양이", "토끼", "햄스터", "기니피그", "돼지", "소", "말", "당나귀", "양", "염소", "닭", "병아리", "오리", "거위", "칠면조", "타조", "공작", "백조", "플라밍고", "독수리", "매", "부엉이", "올빼미", "앵무새", "참새", "비둘기", "까치", "까마귀", "갈매기", "펠리컨", "딱따구리", "벌새", "제비", "두루미", "황새", "돌고래", "고래", "범고래", "상어", "가오리", "물개", "바다표범", "바다사자", "해달", "해마", "문어", "오징어", "꽃게", "새우", "랍스터", "해파리", "불가사리", "악어", "거북이", "개구리", "두꺼비", "도마뱀", "카멜레온", "뱀", "달팽이", "공룡"]
    },
    {
      id: "sports", name: "운동·놀이", icon: "🏃",
      words: ["축구", "농구", "야구", "배구", "피구", "족구", "수영", "다이빙", "배드민턴", "탁구", "테니스", "볼링", "골프", "양궁", "사격", "펜싱", "복싱", "유도", "씨름", "레슬링", "역도", "체조", "리듬체조", "마라톤", "달리기", "이어달리기", "허들", "높이뛰기", "멀리뛰기", "줄다리기", "스키", "스노보드", "스케이트", "피겨스케이팅", "아이스하키", "컬링", "봅슬레이", "썰매", "자전거", "인라인스케이트", "스케이트보드", "킥보드", "암벽등반", "등산", "조깅", "스트레칭", "요가", "필라테스", "훌라후프", "턱걸이", "스쿼트", "런지", "줄넘기", "이단뛰기", "긴줄넘기", "제기차기", "팽이치기", "딱지치기", "구슬치기", "공기놀이", "비석치기", "사방치기", "고무줄놀이", "투호", "윷놀이", "연날리기", "널뛰기", "강강술래", "술래잡기", "얼음땡", "숨바꼭질", "보물찾기", "꼬리잡기", "수건돌리기", "무궁화꽃이피었습니다", "가위바위보", "참참참", "묵찌빠", "눈싸움", "눈사람", "모래성", "물놀이", "풍선배구", "물총놀이", "그네", "미끄럼틀", "시소", "정글짐", "트램펄린", "철봉", "평균대", "뜀틀", "매트운동", "공던지기", "공받기", "드리블", "슛", "홈런", "스파이크", "스트라이크"]
    },
    {
      id: "food", name: "음식", icon: "🍔",
      words: ["라면", "컵라면", "짜장면", "짬뽕", "우동", "냉면", "칼국수", "잔치국수", "비빔국수", "스파게티", "햄버거", "피자", "치킨", "돈가스", "탕수육", "만두", "군만두", "떡볶이", "순대", "어묵", "김밥", "삼각김밥", "주먹밥", "유부초밥", "초밥", "비빔밥", "볶음밥", "카레라이스", "오므라이스", "덮밥", "김치찌개", "된장찌개", "순두부찌개", "부대찌개", "미역국", "떡국", "갈비탕", "삼계탕", "설렁탕", "국밥", "불고기", "삼겹살", "갈비", "스테이크", "소시지", "핫도그", "계란말이", "달걀프라이", "계란찜", "김치", "감자튀김", "고구마", "군고구마", "옥수수", "붕어빵", "호떡", "호빵", "찐빵", "계란빵", "와플", "팬케이크", "토스트", "샌드위치", "식빵", "크루아상", "도넛", "머핀", "케이크", "쿠키", "마카롱", "아이스크림", "팥빙수", "솜사탕", "탕후루", "팝콘", "초콜릿", "사탕", "막대사탕", "젤리", "마시멜로", "송편", "인절미", "꿀떡", "약과", "사과", "바나나", "딸기", "포도", "수박", "참외", "멜론", "귤", "오렌지", "복숭아", "배", "감", "키위", "레몬", "우유", "주스"]
    },
    {
      id: "jobs", name: "직업", icon: "🚒",
      words: ["소방관", "경찰관", "의사", "간호사", "치과의사", "약사", "수의사", "구급대원", "선생님", "교장선생님", "태권도사범님", "유치원선생님", "요리사", "제빵사", "바리스타", "농부", "어부", "목수", "건축가", "정비사", "전기기사", "배관공", "청소원", "환경미화원", "우체부", "택배기사", "배달원", "버스기사", "택시기사", "기관사", "조종사", "승무원", "선장", "잠수부", "우주비행사", "과학자", "발명가", "로봇공학자", "프로그래머", "게이머", "유튜버", "가수", "배우", "개그맨", "마술사", "아나운서", "기자", "작가", "만화가", "웹툰작가", "화가", "조각가", "사진작가", "영화감독", "카메라감독", "음악가", "지휘자", "피아니스트", "바이올리니스트", "드러머", "무용수", "발레리나", "모델", "디자이너", "미용사", "재봉사", "축구선수", "야구선수", "농구선수", "수영선수", "태권도선수", "체조선수", "감독", "심판", "군인", "해군", "공군", "해경", "경호원", "탐정", "판사", "검사", "변호사", "대통령", "외교관", "은행원", "사서", "안내원", "사육사", "조련사", "정원사", "꽃집주인", "빵집주인", "서점주인", "고고학자", "탐험가", "기상캐스터", "통역사", "성우", "작곡가"]
    },
    {
      id: "characters", name: "만화·캐릭터", icon: "🎬",
      words: ["뽀로로", "크롱", "루피", "에디", "포비", "패티", "해리포터", "도라에몽", "진구", "짱구", "흰둥이", "철수", "유리", "훈이", "맹구", "피카츄", "파이리", "꼬부기", "이상해씨", "잠만보", "이브이", "뮤츠", "마리오", "루이지", "피치공주", "쿠파", "요시", "커비", "소닉", "스티브", "크리퍼", "둘리", "도우너", "또치", "희동이", "고길동", "하츄핑", "로미", "아기상어", "핑크퐁", "펭수", "타요", "로기", "라니", "가니", "폴리", "로이", "엠버", "헬리", "카봇", "또봇", "콩순이", "시크릿쥬쥬", "신비", "금비", "코난", "루피해적", "손오공", "나루토", "탄지로", "아이언맨", "스파이더맨", "헐크", "토르", "캡틴아메리카", "배트맨", "슈퍼맨", "원더우먼", "타노스", "쿵푸팬더", "엘사", "안나", "올라프", "미키마우스", "미니마우스", "도널드덕", "구피", "푸", "티거", "스티치", "버즈", "우디", "심바", "알라딘", "지니", "신데렐라", "백설공주", "인어공주", "라푼젤", "피터팬", "피노키오", "빨간모자", "미니언즈", "헬로키티", "쿠로미", "마이멜로디", "시나모롤", "폼폼푸린", "도깨비", "산타클로스"]
    },
    {
      id: "school", name: "학교·교실", icon: "🏫",
      words: ["교실", "칠판", "분필", "지우개", "책상", "의자", "사물함", "신발장", "교탁", "시간표", "책가방", "필통", "연필", "샤프", "볼펜", "색연필", "크레파스", "사인펜", "형광펜", "연필깎이", "자", "삼각자", "각도기", "컴퍼스", "가위", "풀", "테이프", "스테이플러", "클립", "공책", "교과서", "알림장", "일기장", "스케치북", "도화지", "색종이", "물감", "붓", "팔레트", "찰흙", "리코더", "실로폰", "멜로디언", "탬버린", "캐스터네츠", "트라이앵글", "국어", "수학", "과학", "사회", "영어", "음악", "미술", "체육", "도덕", "실과", "받아쓰기", "구구단", "시험", "숙제", "발표", "손들기", "줄서기", "청소", "빗자루", "쓰레받기", "걸레", "휴지통", "급식실", "식판", "숟가락", "젓가락", "우유급식", "쉬는시간", "점심시간", "방과후", "운동장", "조회대", "체육관", "도서관", "과학실", "음악실", "미술실", "보건실", "교무실", "교장실", "방송실", "컴퓨터실", "현장학습", "운동회", "학예회", "입학식", "졸업식", "방학", "개학", "반장", "짝꿍", "친구", "등교", "하교"]
    },
    {
      id: "vehicles", name: "탈것·교통", icon: "🚗",
      words: ["자동차", "버스", "마을버스", "고속버스", "스쿨버스", "택시", "경찰차", "소방차", "구급차", "트럭", "덤프트럭", "레미콘", "포크레인", "불도저", "크레인", "지게차", "청소차", "견인차", "캠핑카", "스포츠카", "경주용차", "오픈카", "전기차", "오토바이", "스쿠터", "자전거", "세발자전거", "외발자전거", "킥보드", "유모차", "휠체어", "기차", "증기기관차", "지하철", "모노레일", "트램", "케이블카", "곤돌라", "리프트", "에스컬레이터", "엘리베이터", "비행기", "여객기", "전투기", "경비행기", "헬리콥터", "열기구", "비행선", "글라이더", "패러글라이더", "낙하산", "드론", "로켓", "우주선", "우주왕복선", "인공위성", "배", "여객선", "유람선", "화물선", "어선", "요트", "보트", "모터보트", "고무보트", "카누", "카약", "뗏목", "나룻배", "잠수함", "항공모함", "해적선", "범선", "수상스키", "제트스키", "마차", "인력거", "썰매", "개썰매", "탱크", "장갑차", "트랙터", "경운기", "신호등", "횡단보도", "육교", "지하도", "터널", "다리", "고속도로", "주차장", "주유소", "충전소", "버스정류장", "기차역", "지하철역", "공항", "항구", "안전벨트", "헬멧"]
    },
    {
      id: "nature", name: "자연·날씨", icon: "🌈",
      words: ["해", "달", "별", "구름", "하늘", "무지개", "비", "소나기", "장마", "눈", "함박눈", "우박", "진눈깨비", "바람", "태풍", "회오리바람", "번개", "천둥", "안개", "서리", "이슬", "고드름", "얼음", "눈보라", "황사", "미세먼지", "봄", "여름", "가을", "겨울", "새벽", "아침", "낮", "저녁", "밤", "노을", "일출", "일몰", "보름달", "초승달", "별똥별", "은하수", "오로라", "산", "언덕", "계곡", "폭포", "강", "시냇물", "호수", "연못", "바다", "파도", "해변", "모래사장", "섬", "절벽", "동굴", "화산", "용암", "지진", "사막", "오아시스", "초원", "숲", "정글", "빙하", "남극", "북극", "지구", "우주", "태양", "나무", "소나무", "대나무", "야자수", "단풍나무", "은행나무", "벚나무", "잔디", "이끼", "버섯", "선인장", "갈대", "연꽃", "해바라기", "장미", "튤립", "민들레", "개나리", "진달래", "코스모스", "국화", "벚꽃", "나뭇잎", "낙엽", "도토리", "솔방울", "돌", "흙"]
    },
    {
      id: "instruments", name: "악기·음악", icon: "🎸",
      words: ["피아노", "그랜드피아노", "전자피아노", "오르간", "아코디언", "멜로디언", "하모니카", "리코더", "플루트", "클라리넷", "오보에", "바순", "색소폰", "트럼펫", "트롬본", "호른", "튜바", "호루라기", "오카리나", "팬플루트", "바이올린", "비올라", "첼로", "콘트라베이스", "기타", "통기타", "일렉기타", "베이스기타", "우쿨렐레", "하프", "밴조", "만돌린", "드럼", "작은북", "큰북", "팀파니", "심벌즈", "탬버린", "트라이앵글", "캐스터네츠", "마라카스", "봉고", "콩가", "젬베", "카혼", "실로폰", "마림바", "글로켄슈필", "핸드벨", "종", "가야금", "거문고", "해금", "아쟁", "대금", "소금", "단소", "피리", "태평소", "생황", "장구", "북", "소고", "꽹과리", "징", "박", "편종", "편경", "노래", "합창", "독창", "중창", "랩", "비트박스", "휘파람", "박수", "지휘", "지휘봉", "악보", "음표", "쉼표", "높은음자리표", "오선지", "메트로놈", "마이크", "스피커", "헤드폰", "이어폰", "오케스트라", "밴드", "사물놀이", "풍물놀이", "콘서트", "뮤지컬", "오페라", "동요", "자장가", "애국가", "응원가", "생일노래"]
    },
    {
      id: "places", name: "장소·여행", icon: "🎡",
      words: ["집", "아파트", "학교", "태권도장", "학원", "유치원", "어린이집", "놀이터", "공원", "동물원", "식물원", "수족관", "놀이공원", "워터파크", "눈썰매장", "스키장", "스케이트장", "수영장", "축구장", "야구장", "농구장", "체육관", "볼링장", "영화관", "공연장", "박물관", "미술관", "과학관", "도서관", "서점", "문구점", "장난감가게", "편의점", "마트", "백화점", "시장", "전통시장", "빵집", "떡집", "아이스크림가게", "식당", "분식집", "치킨집", "피자가게", "카페", "미용실", "세탁소", "꽃집", "약국", "병원", "치과", "동물병원", "소방서", "경찰서", "우체국", "은행", "주민센터", "시청", "법원", "교회", "성당", "절", "궁궐", "한옥마을", "민속촌", "성", "등대", "전망대", "타워", "다리", "해수욕장", "계곡", "캠핑장", "숲속", "농장", "목장", "과수원", "갯벌", "항구", "공항", "기차역", "버스터미널", "휴게소", "호텔", "리조트", "펜션", "찜질방", "목욕탕", "키즈카페", "방방장", "오락실", "노래방", "사진관", "만화방", "보드게임카페", "제주도", "서울", "부산", "경주", "남산"]
    }
  ];
  let topics = JSON.parse(JSON.stringify(DEFAULT_TOPICS));
  let mode = "tv"; // tv | phone
  let topicId = topics[0].id;
  let topicIds = [topicId];
  let roundSec = 30;
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    if (Array.isArray(s.topics) && s.topics.length) { topics = s.topics; if (!(s.v >= 2)) topics.forEach((t) => { const d = DEFAULT_TOPICS.find((x) => x.id === t.id); if (d && t.words.length <= 30) t.words = [...d.words]; }); }
    if (s.mode === "tv" || s.mode === "phone") mode = s.mode;
    if (s.topicId && topics.some((t) => t.id === s.topicId)) topicId = s.topicId;
    if (Array.isArray(s.topicIds)) topicIds = s.topicIds.filter((id) => topics.some((t) => t.id === id));
    if (!topicIds.length) topicIds = [topicId];
    if ([30, 60, 90, 120].includes(s.roundSec)) roundSec = s.roundSec;
  } catch (e) {}

  const setupView = $("setupView"), waitView = $("waitView"), playView = $("playView"), resultView = $("resultView"), countView = $("countView");
  let deck = [], deckIdx = 0;
  let correctCount = 0, passCount = 0;
  let played = []; // {word, ok}
  let remainSec = roundSec;
  let timerId = null, paused = false, playing = false;
  let modalMode = "add"; // add | edit
  let combo = 0, maxCombo = 0, countTimers = [];

  // 소리 토글(공용 assets/sound-toggles.js): 기본값은 기존 동작 그대로.
  // 출발 휘슬은 기존에 없어 기본 꺼짐(켜면 시작 시퀀스가 재생한다).
  const SOUND_APP_ID = "charades";
  const SOUND_DEFAULTS = { readyVoice: false, startVoice: false, startWhistle: false, endWhistle: true, count8: false };
  function soundGate(key) {
    if (window.SoundToggles && typeof SoundToggles.isEnabled === "function") {
      return SoundToggles.isEnabled(SOUND_APP_ID, key, SOUND_DEFAULTS);
    }
    return SOUND_DEFAULTS[key] !== false && soundOn;
  }
  function soundStored(key) {
    if (window.SoundToggles && typeof SoundToggles.get === "function") {
      const v = SoundToggles.get(SOUND_APP_ID, SOUND_DEFAULTS);
      if (v && typeof v[key] === "boolean") return v[key];
    }
    return null;
  }
  function soundSet(key, value) {
    if (window.SoundToggles && typeof SoundToggles.set === "function") SoundToggles.set(SOUND_APP_ID, key, value);
  }

  function mountSoundToggles() {
    if (window.SoundToggles && typeof SoundToggles.mountButton === "function") {
      const btn = SoundToggles.mountButton(SOUND_APP_ID, { timer: true, defaults: SOUND_DEFAULTS });
      const box = document.getElementById("soundToggleMount");
      if (box && btn && btn.nodeType === 1) box.appendChild(btn);
    }
  }
  mountSoundToggles();
  // 준비·시작 음성/출발 휘슬은 기존 3·2·1 카운트다운이 대신해 기본 꺼짐.
  // 토글을 켜면 시작 시퀀스(준비→시작→출발 휘슬)가 실제로 동작하고,
  // 카운트다운 연출은 그 순서 안에 그대로 끼워 넣는다(아래 startCountdown).
  function refreshSoundOn() {
    try {
      const home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
      soundOn = home.soundOn !== false;
    } catch (e) {}
    return soundOn;
  }
  const startSeq = window.StartSequence
    ? StartSequence.create({ soundOn: () => refreshSoundOn() })
    : null;
  let preparing = false, startGen = 0;
  // 연타/취소/나가기/FORCE_CLEANUP: 시퀀스·카운트다운 타이머를 함께 취소한다.
  // startGen을 올려 이미 예약된 콜백이 뒤늦게 라운드를 시작하지 못하게 한다.
  function cancelStartFlow() {
    startGen++;
    const wasPreparing = preparing;
    preparing = false;
    countTimers.forEach(clearTimeout);
    countTimers = [];
    if (startSeq && (wasPreparing || startSeq.isRunning())) startSeq.cancel();
  }
  function playEndWhistle() {
    if (!soundGate("endWhistle")) return;
    if (window.SoundToggles && typeof SoundToggles.playEndWhistle === "function"
      && SoundToggles.playEndWhistle(SOUND_APP_ID, SOUND_DEFAULTS)) return;
    // FxSound가 없을 때만 기존 종료 톤으로 폴백한다.
    tone(440, 500, 0, 0.12);
    tone(440, 700, 560, 0.12);
  }
  function onForceCleanup() {
    cancelStartFlow();
    stopRound();
    if ("speechSynthesis" in window) { try { speechSynthesis.cancel(); } catch (e) {} }
  }
  window.addEventListener("message", (e) => {
    const d = e && e.data;
    if (d === "FORCE_CLEANUP" || (d && typeof d === "object" && d.type === "FORCE_CLEANUP")) onForceCleanup();
  });
  window.addEventListener("FORCE_CLEANUP", onForceCleanup);
  window.addEventListener("ifirst-force-cleanup", onForceCleanup);

  // 8초 카운트 음성(기본 꺼짐): 토글을 켰을 때만 팔~일을 읽는다.
  let lastCount8Sec = null;
  function speakCount8(remain) {
    const whole = Math.ceil(remain);
    if (whole > 8) { lastCount8Sec = null; return; }
    if (whole < 1 || whole === lastCount8Sec || !soundGate("count8")) return;
    lastCount8Sec = whole;
    try {
      const u = new SpeechSynthesisUtterance(["", "일", "이", "삼", "사", "오", "육", "칠", "팔"][whole]);
      u.lang = "ko-KR"; u.rate = 1.2; u.volume = 1.0;
      speechSynthesis.speak(u);
    } catch (e) {}
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ v: 2, topics, mode, topicId, topicIds, roundSec })); } catch (e) {}
  }
  function show(view) {
    [setupView, waitView, playView, resultView, countView].forEach((v) => { v.style.display = v === view ? "flex" : "none"; });
  }
  function currentTopic() { return topics.find((t) => t.id === topicId) || topics[0]; }
  function selectedTopics() { const list = topics.filter((t) => topicIds.includes(t.id)); return list.length ? list : [currentTopic()]; }
  function topicLabel() { return selectedTopics().map((t) => `${t.icon || ""} ${t.name}`.trim()).join(" + "); }
  function allWords() { return [...new Set(selectedTopics().flatMap((t) => t.words))]; }
  const RECIPES = [
    { name: "🔥 인기 만화 + 학교 꿀잼 조합", desc: "만화·캐릭터 + 학교·교실 (60초)", topics: ["characters", "school"], duration: 60 },
    { name: "🥋 태권도장 스페셜", desc: "태권도 + 운동·놀이 + 동물 (60초)", topics: ["taekwondo", "sports", "animals"], duration: 60 },
    { name: "🐯 유치부 · 저학년 추천", desc: "동물 + 음식 + 만화·캐릭터 (90초)", topics: ["animals", "food", "characters"], duration: 90 },
    { name: "🎉 올스타 총출동 스피드전", desc: "모든 기본 주제 전체 섞기 (90초)", topics: DEFAULT_TOPICS.map((t) => t.id), duration: 90 }
  ];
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
      btn.className = "topic-btn" + (topicIds.includes(topic.id) ? " selected" : "");
      btn.textContent = `${topic.icon || ""} ${topic.name}`.trim();
      btn.addEventListener("click", () => {
        if (topicIds.includes(topic.id)) { if (topicIds.length > 1) topicIds = topicIds.filter((id) => id !== topic.id); }
        else topicIds.push(topic.id);
        topicId = topicIds[topicIds.length - 1];
        save(); syncSetup();
      });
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
    const n = recentWords().length;
    const rb = $("resetRecentBtn");
    if (rb) { rb.textContent = `🔄 리셋 (${n})`; rb.disabled = n === 0; }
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
      topicId = topic.id; topicIds = [topic.id];
    }
    save();
    closeTopicModal();
    syncSetup();
    showToast("저장되었습니다");
  });
  $("resetTopicsBtn").addEventListener("click", () => {
    topics = JSON.parse(JSON.stringify(DEFAULT_TOPICS));
    topicId = topics[0].id; topicIds = [topicId];
    save();
    syncSetup();
    showToast("기본 주제로 되돌렸어요");
  });

  // ---------- 진행 ----------
  function syncWait() {
    $("waitMode").textContent = mode === "tv" ? "큰 화면 모드" : "폰 머리 모드";
    $("waitTime").textContent = fmt(roundSec);
    $("waitTopic").textContent = `${topicLabel()} · 단어 ${allWords().length}개`;
  }
  function recentWords() {
    try { return (JSON.parse(localStorage.getItem("ifirst_charades_recent_v1") || "[]")).flat(); } catch (e) { return []; }
  }
  function taggedWords() {
    const seen = new Map();
    selectedTopics().forEach((t) => t.words.forEach((w) => { if (!seen.has(w)) seen.set(w, { word: w, topic: t }); }));
    return [...seen.values()];
  }
  function shuffleDeck() {
    const excluded = new Set(recentWords());
    const all = taggedWords();
    const pool = all.filter((x) => !excluded.has(x.word));
    deck = pool.length >= 3 ? [...pool] : all;
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    deckIdx = 0;
  }
  function showWord() {
    if (deckIdx >= deck.length) shuffleDeck();
    const word = deck[deckIdx].word;
    const wt = $("wordTopic");
    if (wt) wt.textContent = `[${deck[deckIdx].topic.icon || ""} ${deck[deckIdx].topic.name}]`;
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
    const fill = $("timeBarFill");
    if (fill) { fill.style.width = Math.max(0, Math.min(100, remainSec / roundSec * 100)) + "%"; fill.classList.toggle("urgent", remainSec <= 10); }
    $("remainInfo").classList.toggle("urgent", remainSec <= 10);
    const cb = $("comboBadge");
    if (cb) { cb.style.display = combo >= 2 ? "" : "none"; cb.textContent = `🔥 ${combo}연속`; }
    $("centerScore").textContent = correctCount;
    $("centerRemain").textContent = `정답 · 남은 문제 ${Math.max(0, deck.length - deckIdx)}개`;
  }
  function showStamp(ok) {
    const st = $("stamp");
    st.textContent = ok ? (combo >= 3 ? `🔥 ${combo}연속 정답!` : "⭕ 정답! +1") : "⏭ 패스!";
    st.className = "stamp" + (ok ? "" : " pass");
    st.style.display = "";
    clearTimeout(showStamp._t);
    showStamp._t = setTimeout(() => { st.style.display = "none"; }, 650);
    const wa = $("wordArea");
    wa.classList.remove("flash-ok", "flash-pass");
    void wa.offsetWidth;
    wa.classList.add(ok ? "flash-ok" : "flash-pass");
    setTimeout(() => wa.classList.remove("flash-ok", "flash-pass"), 350);
    if (ok) {
      const box = $("particles"); box.innerHTML = "";
      const colors = ["#ffd166", "#22c55e", "#38bdf8", "#f472b6", "#fb923c"];
      for (let i = 0; i < 36; i++) {
        const d = document.createElement("div");
        d.className = "particle";
        d.style.left = "50%"; d.style.top = "42%";
        d.style.background = colors[i % colors.length];
        const a = Math.random() * Math.PI * 2, dist = 180 + Math.random() * 340;
        d.style.setProperty("--dx", Math.cos(a) * dist + "px");
        d.style.setProperty("--dy", Math.sin(a) * dist + "px");
        box.appendChild(d);
      }
      setTimeout(() => { box.innerHTML = ""; }, 850);
    }
  }
  function startRound() {
    preparing = false;
    lastCount8Sec = null;
    shuffleDeck();
    correctCount = 0;
    passCount = 0;
    combo = 0; maxCombo = 0;
    played = [];
    remainSec = roundSec;
    paused = false;
    playing = true;
    $("playTopic").textContent = topicLabel();
    $("wordGuide").textContent = mode === "phone"
      ? "숙이면 정답 · 젖히면 패스 · 좌/우 터치도 가능"
      : "스페이스·리모컨 정답 · X·리모컨 패스";
    $("touchZones").style.display = mode === "phone" ? "flex" : "none";
    show(playView);
    showWord();
    syncPlay();
    if (timerId) clearInterval(timerId);
    timerId = setInterval(() => {
      if (paused) return;
      remainSec--;
      speakCount8(remainSec);
      if (remainSec <= 10 && remainSec > 0) tone(1200, 90, 0, 0.09);
      if (remainSec <= 0) {
        remainSec = 0;
        finishRound();
      }
      syncPlay();
    }, 1000);
  }
  function judge(ok) {
    if (!playing || paused) return;
    played.push({ word: deck[deckIdx].word, ok });
    if (ok) {
      correctCount++;
      combo++; if (combo > maxCombo) maxCombo = combo;
      tone(1046, 180, 0, 0.11);
      tone(1568, 320, 200, 0.11);
    } else {
      passCount++;
      combo = 0;
      tone(330, 200, 0, 0.1);
    }
    showStamp(ok);
    deckIdx++;
    showWord();
    syncPlay();
  }
  function finishRound() {
    if (!playing) return; // 시간 종료 중복 호출 시 종료 휘슬·기록 중복 방지
    playing = false;
    try {
      const rounds = JSON.parse(localStorage.getItem("ifirst_charades_recent_v1") || "[]");
      rounds.push(played.map((x) => x.word));
      localStorage.setItem("ifirst_charades_recent_v1", JSON.stringify(rounds.slice(-3)));
    } catch (e) {}
    if (timerId) clearInterval(timerId);
    timerId = null;
    refreshSoundOn();
    playEndWhistle(); // 시간 종료/완료 시 종료 휘슬(토글·홈 소리 게이트 적용)
    $("resultTopic").textContent = topicLabel();
    $("resultScore").textContent = `🎉 ${correctCount}개 맞췄어요!`;
    $("gradeBadge").textContent = (correctCount >= 20 ? "👑 전설의 표현왕" : correctCount >= 12 ? "🔥 환상의 팀워크" : correctCount >= 6 ? "⭐ 몸짓 에이스" : "👏 도전 완료!") + (maxCombo >= 2 ? ` · 최대 ${maxCombo}연속` : "");
    const oks = played.filter((x) => x.ok), passes = played.filter((x) => !x.ok);
    $("okTitle").textContent = `✅ 정답 (${oks.length})`;
    $("passTitle").textContent = `⏭ 패스 (${passes.length})`;
    const fillChips = (id, list, cls) => {
      const box = $(id); box.innerHTML = "";
      if (!list.length) { box.textContent = "없어요"; return; }
      list.forEach((x) => { const c = document.createElement("span"); c.className = "chip " + cls; c.textContent = x.word; box.appendChild(c); });
    };
    fillChips("okChips", oks, "ok");
    fillChips("passChips", passes, "pass");
    show(resultView);
  }
  function stopRound() {
    playing = false;
    if (timerId) clearInterval(timerId);
    timerId = null;
  }

  $("homeBtn").addEventListener("click", () => { cancelStartFlow(); stopRound(); location.href = "../../index.html"; });
  $("modeTvBtn").addEventListener("click", () => { mode = "tv"; save(); syncSetup(); });
  $("modePhoneBtn").addEventListener("click", () => { mode = "phone"; save(); syncSetup(); });
  $("switchBtn").addEventListener("click", () => { syncWait(); show(waitView); });
  $("waitExitBtn").addEventListener("click", () => { cancelStartFlow(); show(setupView); syncSetup(); });
  function showCountLabel(label) {
    const el = $("countNum");
    el.textContent = label;
    el.style.fontSize = (label === "출발!" || label === "준비") ? "220px" : "340px";
    el.style.animation = "none"; void el.offsetWidth; el.style.animation = "";
    if (label !== "준비") tone(label === "출발!" ? 1568 : 880, label === "출발!" ? 420 : 180, 0, 0.12);
  }
  // 기존 3·2·1 연출(800ms 간격) 그대로. 끝나면 done()을 부른다.
  function runCountdown321(gen, done) {
    ["3", "2", "1"].forEach((label, i) => {
      countTimers.push(setTimeout(() => {
        if (gen !== startGen) return;
        showCountLabel(label);
        if (label === "1") {
          countTimers.push(setTimeout(() => { if (gen === startGen) done(); }, 800));
        }
      }, i * 800));
    });
  }
  function showGoAndStart(gen) {
    if (gen !== startGen) return;
    showCountLabel("출발!");
    countTimers.push(setTimeout(() => { if (gen === startGen) startRound(); }, 650));
  }
  function startCountdown() {
    if (preparing || playing) return; // 연타 방지(시퀀스 자체 락과 이중)
    refreshSoundOn();
    preparing = true;
    const gen = ++startGen;
    show(countView);
    $("countGuide").textContent = mode === "phone" ? "스마트폰을 이마에 대고 준비하세요!" : "맞추는 친구들은 화면을 등지고 준비하세요!";
    countTimers.forEach(clearTimeout); countTimers = [];
    const readyOn = soundGate("readyVoice");
    const anyStartSound = readyOn || soundGate("startVoice") || soundGate("startWhistle");
    // 전부 꺼짐/홈 소리 꺼짐: 깨우기·음성 대기 없이 기존 카운트다운 즉시.
    // (시퀀스 모듈이 없을 때도 멈추지 않고 카운트다운으로 진행한다.)
    if (!anyStartSound || !startSeq) {
      runCountdown321(gen, () => showGoAndStart(gen));
      return;
    }
    // waitStartVoice: 시작 음성이 끝난 뒤 출발 휘슬 → onStart(출발!→제시어/타이머).
    // 음성이 나오는 동안에는 타이머가 시작되지 않아 시간이 줄지 않는다.
    const runSeq = (delay, onPhase) => startSeq.run({
      appId: SOUND_APP_ID,
      soundDefaults: SOUND_DEFAULTS,
      startWhistle: true,
      waitStartVoice: true,
      delay,
      onPhase,
      onStart: () => showGoAndStart(gen)
    });
    if (readyOn) {
      // 준비 음성 → (대기 구간에 3·2·1) → 시작 음성 → 출발 휘슬 → 출발!
      showCountLabel("준비");
      if (!runSeq(2.4, (phase) => {
        if (phase === "wait" && gen === startGen) runCountdown321(gen, () => {});
      })) runCountdown321(gen, () => showGoAndStart(gen));
      return;
    }
    // 준비 꺼짐: 준비 대기 없이 3·2·1 먼저 → 시작 음성/출발 휘슬 → 출발!
    runCountdown321(gen, () => {
      if (!runSeq(1.0)) showGoAndStart(gen);
    });
  }
  $("startBtn").addEventListener("click", startCountdown);
  $("countCancelBtn").addEventListener("click", () => {
    cancelStartFlow();
    syncWait(); show(waitView);
  });
  const resetRecentBtn = $("resetRecentBtn");
  if (resetRecentBtn) resetRecentBtn.addEventListener("click", () => {
    try { localStorage.removeItem("ifirst_charades_recent_v1"); } catch (e) {}
    showToast("최근 3판 제외 이력을 비웠어요");
    syncSetup();
  });
  $("correctBtn").addEventListener("click", () => judge(true));
  $("passBtn").addEventListener("click", () => judge(false));
  $("correctZone").addEventListener("click", () => judge(true));
  $("passZone").addEventListener("click", () => judge(false));
  $("pauseBtn").addEventListener("click", () => {
    if (!playing) return;
    paused = !paused;
    if (paused) cancelStartFlow(); // 중지 시 남은 시퀀스/음성 취소
    syncPlay();
  });
  $("playExitBtn").addEventListener("click", () => {
    cancelStartFlow();
    stopRound();
    show(setupView);
    syncSetup();
  });
  $("againBtn").addEventListener("click", () => { cancelStartFlow(); syncWait(); show(waitView); });
  $("resultExitBtn").addEventListener("click", () => { cancelStartFlow(); show(setupView); syncSetup(); });
  // 레시피 팝업
  const recipeBtn = $("recipeBtn");
  if (recipeBtn) recipeBtn.addEventListener("click", () => {
    const list = $("recipeList"); list.innerHTML = "";
    RECIPES.forEach((r) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "recipe-btn";
      b.innerHTML = "";
      const strong = document.createElement("strong"); strong.textContent = r.name;
      const span = document.createElement("span"); span.textContent = r.desc;
      b.append(strong, span);
      b.addEventListener("click", () => {
        topicIds = r.topics.filter((id) => topics.some((t) => t.id === id));
        if (!topicIds.length) topicIds = [topics[0].id];
        topicId = topicIds[0]; roundSec = r.duration;
        $("recipeModal").style.display = "none";
        save(); syncSetup(); showToast("레시피를 적용했어요");
      });
      list.appendChild(b);
    });
    $("recipeModal").style.display = "flex";
  });
  const recipeClose = $("recipeCloseBtn");
  if (recipeClose) recipeClose.addEventListener("click", () => { $("recipeModal").style.display = "none"; });

  // 기울기 판정 (폰 머리 모드)
  let tiltLock = false;
  function onTilt(e) {
    if (!playing || paused || mode !== "phone") return;
    const beta = Number(e.beta), gamma = Number(e.gamma);
    if (!Number.isFinite(beta)) return;
    if (!tiltLock) {
      if (beta > 55 && beta < 125) return;
      if (beta <= 42 || (gamma < -48 && gamma > -85)) { tiltLock = true; judge(true); }
      else if (beta >= 135 || (gamma > 48 && gamma < 85)) { tiltLock = true; judge(false); }
    } else if (beta > 60 && beta < 118 && Math.abs(gamma) < 30) tiltLock = false;
  }
  addEventListener("deviceorientation", onTilt);

  // 게임패드
  let lastPad = [];
  (function pollPad() {
    requestAnimationFrame(pollPad);
    if (!playing || paused || !navigator.getGamepads) return;
    const pad = [...navigator.getGamepads()].find(Boolean);
    if (!pad) return;
    const pressed = pad.buttons.map((b) => !!b.pressed);
    const just = (i) => pressed[i] && !lastPad[i];
    if (just(0) || just(15)) judge(true);
    else if (just(1) || just(14)) judge(false);
    lastPad = pressed;
  })();

  document.addEventListener("keydown", (e) => {
    if (playView.style.display === "none") return;
    if (["Space", "Enter", "ArrowRight", "PageDown"].includes(e.code)) { e.preventDefault(); judge(true); }
    else if (["KeyX", "ArrowLeft", "PageUp"].includes(e.code)) { e.preventDefault(); judge(false); }
    else if (e.key === "p" || e.key === "P") {
      if (playing) { paused = !paused; if (paused) cancelStartFlow(); syncPlay(); }
    }
  });

  if ("serviceWorker" in navigator) {
    addEventListener("load", () => navigator.serviceWorker.register("../../sw.js").catch(() => {}));
  }
  fitStage();
  syncSetup();
})();
