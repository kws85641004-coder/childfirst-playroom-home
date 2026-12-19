/* 아이퍼스트 플레이룸 공용 음성 안내(TTS) 설정
   홈 설정(ifirst_playroom_home_v1)의 ttsVoiceName / ttsRate / ttsVolume을
   모든 앱의 speechSynthesis.speak()에 공통 반영한다.
   - 목소리: 이름이 일치하는 목소리가 있을 때만 교체(없으면 기기 기본값 유지)
   - 속도: 앱이 정한 속도에 설정 배율(0.7~1.5)을 곱함(카운트다운 빠른 읽기 등 앱 의도 유지)
   - 볼륨: 설정값(0~1)으로 교체
   이 파일을 app.js보다 먼저 불러오면 된다. */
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
  synth.speak = function (utter) {
    return originalSpeak(apply(utter));
  };

  window.TtsSettings = { settings: settings, apply: apply };
})();
