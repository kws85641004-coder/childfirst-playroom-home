/* 아이퍼스트 플레이룸 시작 시퀀스: (블루투스 깨우기) -> 준비 음성 -> 대기 -> 시작 음성+시작
   - assets/bt-wake.js가 있으면 준비 음성 앞 예비 틱음을 BtWake.ensureSpeakerAwake()로
     통합한다. 대기는 워밍업/예비 신호음 모드에서 마지막 오디오 후 2.5초 이상
     공백일 때만 걸리고, off·keep·소리 꺼짐·최근 소리 후에는 준비 음성이
     그 자리에서 바로 나간다(무조건 대기 금지).
     기존 preTickOn 설정은 bt-wake가 없을 때의 폴백 틱음에만 적용된다.
   - bt-wake가 없으면 기존 동작 그대로: preTickOn이면 틱음(1500Hz) 후 290ms 뒤 준비 음성.
   사용법:
     var seq = StartSequence.create({ soundOn: function(){ return homeSoundOn; } });
     seq.run({ delay: 1.0, onStart: function(){ ...실제 시작... }, onPhase: function(p){} });
     seq.cancel(); // 일시정지/초기화/나가기 시
   - delay: 준비 음성 종료 후 대기 초 (0.5~2.0, 기본 1.0)
   - soundOn이 false면 음성·신호음 없이 대기 후 시작
   - 실행 중 중복 run()은 무시(락)
   - 소리 토글(assets/sound-toggles.js): run({ appId, soundDefaults, startWhistle })로 연결한다.
     readyVoice 꺼짐이면 준비 음성+대기를 생략하고, startVoice 꺼짐이면 시작 음성만
     생략한다(타이밍 유지). 둘 다 꺼짐이고 출발 휘슬도 꺼짐/없음이면 블루투스 깨우기
     선행 대기 없이 즉시 onStart. startWhistle===true일 때만 시작 시점에 출발 휘슬을
     울린다(기본 false라 기존 앱 동작은 그대로). appId가 없으면 기존 동작 유지.
*/
(function () {
  "use strict";
  var audioCtx = null;
  /* 강제 복구(FORCE_CLEANUP) 시 진행 중인 모든 시퀀스를 취소한다.
     깨우기 대기가 cancelled로 풀려도 generation 가드가 준비 음성을 막는다. */
  var activeCancels = [];
  var forceCleanupBound = false;
  function bindForceCleanup() {
    if (forceCleanupBound) return;
    forceCleanupBound = true;
    var onCleanup = function () {
      activeCancels.slice().forEach(function (fn) { try { fn(); } catch (e) {} });
    };
    window.addEventListener("message", function (e) {
      var d = e && e.data;
      if (d === "FORCE_CLEANUP" || (d && typeof d === "object" && d.type === "FORCE_CLEANUP")) onCleanup();
    });
    window.addEventListener("FORCE_CLEANUP", onCleanup);
    window.addEventListener("ifirst-force-cleanup", onCleanup);
  }
  function ctx() {
    if (!audioCtx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
    return audioCtx;
  }
  function whistle() {
    if (window.FxSound) { FxSound.whistle(); return; }
    var ac = ctx();
    if (!ac) return;
    var t = ac.currentTime;
    var osc = ac.createOscillator();
    var gain = ac.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(1318, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
    gain.gain.setValueAtTime(0.25, t + 0.28);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
    osc.connect(gain).connect(ac.destination);
    osc.start(t);
    osc.stop(t + 0.4);
  }
  function btWake() {
    return (window.BtWake && typeof window.BtWake.ensureSpeakerAwake === "function") ? window.BtWake : null;
  }
  function markAudio() {
    try { if (window.BtWake && typeof window.BtWake.markAudio === "function") window.BtWake.markAudio(); } catch (e) {}
  }
  /* 첫 소리(준비/시작 음성·출발 휘슬) 앞 블루투스 깨우기 선행 대기 후 next() 실행.
     깨우기가 필요 없으면(끄기·상시·최근 소리 후) 그 자리에서 바로 실행한다. */
  function wakeThen(next, alive) {
    var wake = btWake();
    if (wake) {
      var needWake = false;
      try {
        needWake = typeof wake.nextWakeDelayMs === "function"
          ? wake.nextWakeDelayMs(0) > 0
          : (typeof wake.shouldWake === "function" && !!wake.shouldWake());
      } catch (e) { needWake = false; }
      if (!needWake) {
        if (!alive || alive()) next();
        return;
      }
      var proceed = function () {
        if (alive && !alive()) return; // 취소(리셋/나가기/일시정지) 뒤 늦은 음성 방지
        markAudio(); // tts.js가 첫 음성에 깨우기를 또 걸지 않게
        next();
      };
      try {
        // cancelled로 resolve돼도 이 시퀀스가 살아 있으면 음성은 진행한다.
        // 실제 취소는 seq.cancel()의 generation 가드가 막으므로 흐름이 멈추지 않는다.
        Promise.resolve(wake.ensureSpeakerAwake()).then(proceed, proceed);
        return;
      } catch (e) { /* 아래 기존 틱음 경로로 폴백 */ }
    }
    var preTick = true;
    try {
      var h = JSON.parse(localStorage.getItem("ifirst_playroom_home_v1") || "{}");
      preTick = h.preTickOn !== false;
    } catch (e) {}
    if (preTick && window.FxSound) {
      FxSound.tone(1500, 90, 0, 0.12);
      setTimeout(function () { if (!alive || alive()) next(); }, 290);
      return;
    }
    next();
  }
  function speakReady(done, alive) {
    wakeThen(function () { speakReadyVoice(done); }, alive);
  }
  /* 소리 토글 게이트: SoundToggles가 있으면 그걸 쓰고, 없으면 저장값을 직접 읽는다.
     appId가 없는 기존 호출은 게이트 없이 기존 동작을 유지한다. */
  function toggleEnabled(appId, key, defaults) {
    if (!appId) return true;
    if (window.SoundToggles && typeof window.SoundToggles.isEnabled === "function") {
      return window.SoundToggles.isEnabled(appId, key, defaults);
    }
    try {
      var home = JSON.parse(localStorage.getItem("ifirst_playroom_home_v1") || "{}");
      if (home && home.soundOn === false) return false;
      var all = JSON.parse(localStorage.getItem("ifirst_sound_toggles_v1") || "{}");
      var saved = all && typeof all === "object" ? all[appId] : null;
      if (saved && typeof saved[key] === "boolean") return saved[key];
    } catch (e) {}
    return !(defaults && defaults[key] === false);
  }
  function playStartWhistle(appId, defaults) {
    if (appId && window.SoundToggles && typeof window.SoundToggles.playStartWhistle === "function") {
      window.SoundToggles.playStartWhistle(appId, defaults);
      return;
    }
    whistle();
  }
  function speakReadyVoice(done) {
    if (!("speechSynthesis" in window)) { done(); return; }
    try {
      window.speechSynthesis.cancel();
      markAudio(); // tts.js가 준비 음성에 깨우기 대기를 또 걸지 않게
      var u = new SpeechSynthesisUtterance("준비");
      u.lang = "ko-KR"; u.rate = 1.0; u.volume = 1.0;
      var finished = false;
      var startedAt = Date.now();
      var finish = function () {
        if (finished) return;
        finished = true;
        var remain = 800 - (Date.now() - startedAt);
        if (remain > 0) setTimeout(done, remain);
        else done();
      };
      u.onend = finish;
      u.onerror = finish;
      window.speechSynthesis.speak(u);
      setTimeout(finish, 2500);
    } catch (e) { done(); }
  }
  function speakStart(done) {
    if (!("speechSynthesis" in window)) { if (done) done(); return; }
    try {
      var u = new SpeechSynthesisUtterance("시작");
      u.lang = "ko-KR"; u.rate = 1.0; u.volume = 1.0;
      if (done) {
        var finished = false;
        var finish = function () { if (!finished) { finished = true; done(); } };
        u.onend = finish; u.onerror = finish;
        setTimeout(finish, 1800);
      }
      markAudio(); // 시작 음성은 onStart와 동시여야 하므로 tts.js 깨우기 대기를 걸지 않는다
      window.speechSynthesis.speak(u);
    } catch (e) { if (done) done(); }
  }
  function create(opts) {
    opts = opts || {};
    var soundOn = typeof opts.soundOn === "function" ? opts.soundOn : function () { return true; };
    var running = false;
    var timer = null;
    var generation = 0;
    function cancel() {
      generation++;
      running = false;
      try { if (window.BtWake && typeof window.BtWake.cancelPending === "function") window.BtWake.cancelPending(); } catch (e) {}
      if (timer) { clearTimeout(timer); timer = null; }
      if ("speechSynthesis" in window) { try { window.speechSynthesis.cancel(); } catch (e) {} }
    }
    bindForceCleanup();
    activeCancels.push(cancel);
    function run(runOpts) {
      runOpts = runOpts || {};
      if (running) return false;
      running = true;
      var gen = ++generation;
      var delay = (typeof runOpts.delay === 'number' && runOpts.delay >= 0.5 && runOpts.delay <= 3.0) ? runOpts.delay : 1.0;
      var onStart = typeof runOpts.onStart === "function" ? runOpts.onStart : function () {};
      var onPhase = typeof runOpts.onPhase === "function" ? runOpts.onPhase : function () {};
      var alive = function () { return running && gen === generation; };
      /* 소리 토글: appId가 있을 때만 게이트를 적용한다(없으면 기존 동작).
         create()에 준 appId/soundDefaults/startWhistle도 폴백으로 받는다. */
      var appId = runOpts.appId || opts.appId || null;
      var soundDefaults = runOpts.soundDefaults || opts.soundDefaults || null;
      var wantWhistle = runOpts.startWhistle === true || opts.startWhistle === true;
      var on = soundOn();
      var readyOn = on && toggleEnabled(appId, "readyVoice", soundDefaults);
      var startOn = on && toggleEnabled(appId, "startVoice", soundDefaults);
      var whistleOn = wantWhistle && on && toggleEnabled(appId, "startWhistle", soundDefaults);
      onPhase("ready");
      var startNow = function () {
        if (!alive()) return;
        onPhase("start");
        if (runOpts.waitStartVoice === true && startOn) {
          speakStart(function () {
            if (!alive()) return;
            running = false;
            if (whistleOn) playStartWhistle(appId, soundDefaults);
            onStart();
          });
        } else {
          running = false;
          if (startOn) speakStart();
          if (whistleOn) playStartWhistle(appId, soundDefaults);
          onStart();
        }
      };
      if (!appId) {
        /* 기존 호출: 준비 음성(소리 켬) -> 대기 -> 시작 음성+시작 그대로 */
        var afterVoice = function () {
          if (!alive()) return;
          onPhase("wait");
          timer = setTimeout(function () {
            timer = null;
            startNow();
          }, delay * 1000);
        };
        if (on) speakReady(afterVoice, alive);
        else afterVoice();
        return true;
      }
      if (!readyOn && !startOn && !whistleOn) {
        /* 낼 소리가 없으면 깨우기 선행 대기 없이 즉시 시작 */
        startNow();
        return true;
      }
      if (!readyOn) {
        /* 준비 음성+대기 생략: 첫 소리(시작 음성/출발 휘슬) 앞 깨우기만 거친다 */
        wakeThen(startNow, alive);
        return true;
      }
      speakReady(function () {
        if (!alive()) return;
        onPhase("wait");
        timer = setTimeout(function () {
          timer = null;
          startNow();
        }, delay * 1000);
      }, alive);
      return true;
    }
    return { run: run, cancel: cancel, isRunning: function () { return running; } };
  }
  window.StartSequence = { create: create };
})();
