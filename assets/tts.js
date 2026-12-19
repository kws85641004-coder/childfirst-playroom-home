/* 아이퍼스트 플레이룸 공용 음성 안내(TTS) 설정
   홈 설정(ifirst_playroom_home_v1)의 ttsVoiceName / ttsRate / ttsVolume을
   모든 앱의 speechSynthesis.speak()에 공통 반영한다.
   - 목소리: 이름이 일치하는 목소리가 있을 때만 교체(없으면 기기 기본값 유지)
   - 속도: 앱이 정한 속도에 설정 배율(0.7~1.5)을 곱함(카운트다운 빠른 읽기 등 앱 의도 유지)
   - 볼륨: 설정값(0~1)으로 교체
   이 파일을 app.js보다 먼저 불러오면 된다.
   블루투스 깨우기(assets/bt-wake.js가 이 파일보다 먼저 로드된 경우):
   - 마지막 오디오 후 2.5초 이상 공백인 첫 발화만 BtWake.ensureSpeakerAwake()
     완료 뒤로 지연시킨다. 끄기·상시 모드, 연속 발화·재생 중 큐잉·효과음
     직후 발화에는 대기를 걸지 않고 그 자리에서 바로 발화한다.
   - utter.__ifirstForceWake === true인 발화(8초 카운트 첫 숫자를 선행 시간만큼
     앞당긴 경우)는 공백이 아직 2.5초에 못 미쳐도 깨우기를 강제해, 음성이
     정시(앞당긴 만큼 뒤)에 닿게 한다. 끄기·상시·소리 끔이면 강제해도 즉시.
   - 대기 중 새 발화가 오면 최신 것만 발화한다(seq 가드). speechSynthesis
     .cancel()/.pause()가 오면 대기 중 발화를 버리고, 자기가 건 깨우기(seq)만
     취소해 시작 시퀀스·테스트 재생의 대기를 끊지 않는다.
   - 발화 시작/종료 시 BtWake.markAudio()로 오디오 시점을 기록한다.
   - BtWake가 없으면 기존과 동일하게 즉시 발화한다. */
(function () {
  "use strict";
  if (!("speechSynthesis" in window) || window.__ifirstTtsPatched) return;
  window.__ifirstTtsPatched = true;

  function settings() {
    var s = {};
    try { s = JSON.parse(localStorage.getItem("ifirst_playroom_home_v1") || "{}") || {}; } catch (e) {}
    var rate = Number(s.ttsRate);
    var volume = Number(s.ttsVolume);
    return {
      voiceName: typeof s.ttsVoiceName === "string" ? s.ttsVoiceName : "",
      rate: rate >= 0.7 && rate <= 1.5 ? rate : 1,
      volume: volume >= 0 && volume <= 1 ? volume : 1
    };
  }

  function apply(utter) {
    if (!utter) return utter;
    var cfg = settings();
    try {
      if (cfg.voiceName) {
        var voices = window.speechSynthesis.getVoices() || [];
        for (var i = 0; i < voices.length; i++) {
          if (voices[i].name === cfg.voiceName) { utter.voice = voices[i]; break; }
        }
      }
      var baseRate = Number(utter.rate) > 0 ? Number(utter.rate) : 1;
      utter.rate = Math.min(3, Math.max(0.3, baseRate * cfg.rate));
      utter.volume = cfg.volume;
      if (!utter.lang) utter.lang = "ko-KR";
    } catch (e) {}
    return utter;
  }

  var synth = window.speechSynthesis;
  var originalSpeak = synth.speak.bind(synth);
  var originalCancel = typeof synth.cancel === "function" ? synth.cancel.bind(synth) : null;
  var originalPause = typeof synth.pause === "function" ? synth.pause.bind(synth) : null;

  function btWake() {
    var w = window.BtWake;
    return (w && typeof w.ensureSpeakerAwake === "function" && typeof w.shouldWake === "function") ? w : null;
  }
  function markAudio() {
    try { if (window.BtWake && typeof window.BtWake.markAudio === "function") window.BtWake.markAudio(); } catch (e) {}
  }
  function trackUtter(utter) {
    // 긴 발화 뒤 바로 이어지는 발화가 공백으로 오인되지 않게 시작/종료를 기록한다.
    // 앱이 이미 건 핸들러(onend로 다음 동작 진행 등)는 그대로 이어서 호출한다.
    if (!utter || utter.__ifirstWakeTracked) return;
    try {
      utter.__ifirstWakeTracked = true;
      ["onstart", "onend", "onerror"].forEach(function (name) {
        var prev = utter[name];
        utter[name] = function (ev) {
          markAudio();
          if (typeof prev === "function") return prev.call(this, ev);
        };
      });
    } catch (e) {}
  }
  function speakNow(utter) {
    trackUtter(utter);
    markAudio();
    return originalSpeak(apply(utter));
  }

  var wakeSeq = 0;       // 대기 중 발화 세대: 최신 것만 발화
  var wakePromise = null; // 진행 중인 깨우기(연속 호출이 신호를 다시 내지 않게 공유)
  var wakeToken = null;   // 자기가 건 BtWake 요청 seq(취소 범위 한정용)
  function dropPendingWake() {
    if (!wakePromise) return;
    wakeSeq++;
    wakePromise = null;
    var seq = wakeToken && typeof wakeToken.seq === "number" ? wakeToken.seq : null;
    wakeToken = null;
    try {
      if (window.BtWake && typeof window.BtWake.cancelPending === "function") {
        if (seq !== null) window.BtWake.cancelPending(seq);
        else window.BtWake.cancelPending();
      }
    } catch (e) {}
  }

  synth.speak = function (utter) {
    var wake = btWake();
    var forceWake = !!(utter && utter.__ifirstForceWake);
    var needWake = false;
    if (wake && !synth.speaking && !synth.pending) {
      try {
        // 끄기·상시·소리 끔이면 wakeLeadMs가 0이라 강제 발화도 즉시 나간다.
        needWake = forceWake
          ? (typeof wake.wakeLeadMs === "function" ? wake.wakeLeadMs() > 0 : !!wake.shouldWake())
          : !!wake.shouldWake();
      } catch (e) { needWake = false; }
    }
    if (!needWake) {
      // 대기 중인 옛 발화가 있으면 버리고(최신 우선) 이 발화는 기다리지 않는다.
      // 예: 깨우기 대기 중 효과음이 나갔거나 시작 음성이 동시 발화해야 할 때.
      dropPendingWake();
      return speakNow(utter);
    }
    // 깨우기가 필요한 첫 발화: 완료 후 최신 것만 발화
    var seq = ++wakeSeq;
    if (!wakePromise) {
      wakeToken = {};
      try { wakePromise = Promise.resolve(wake.ensureSpeakerAwake({ force: forceWake, token: wakeToken })); }
      catch (e) { wakePromise = null; wakeToken = null; return speakNow(utter); }
    }
    var pending = wakePromise;
    var settle = function (res) {
      if (wakePromise === pending) { wakePromise = null; wakeToken = null; }
      if (seq !== wakeSeq) return;               // 더 새로운 발화/취소가 있음
      if (res && res.cancelled) return;          // 취소된 깨우기: 늦은 음성 방지
      speakNow(utter);
    };
    pending.then(settle, function () {
      if (wakePromise === pending) { wakePromise = null; wakeToken = null; }
      if (seq === wakeSeq) speakNow(utter);     // 깨우기 실패해도 음성은 낸다
    });
  };

  if (originalCancel) {
    synth.cancel = function () {
      dropPendingWake();
      return originalCancel();
    };
  }
  if (originalPause) {
    synth.pause = function () {
      dropPendingWake(); // 대기 중 발화가 일시정지 뒤 늦게 나오지 않게
      return originalPause();
    };
  }

  window.TtsSettings = { settings: settings, apply: apply };
})();
