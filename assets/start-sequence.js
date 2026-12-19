/* 아이퍼스트 플레이룸 시작 시퀀스: 준비 음성 -> 대기 -> 시작 신호음 -> 시작
   사용법:
     var seq = StartSequence.create({ soundOn: function(){ return homeSoundOn; } });
     seq.run({ delay: 1.0, onStart: function(){ ...실제 시작... }, onPhase: function(p){} });
     seq.cancel(); // 일시정지/초기화/나가기 시
   - delay: 준비 음성 종료 후 대기 초 (0.5~2.0, 기본 1.0)
   - soundOn이 false면 음성·신호음 없이 대기 후 시작
   - 실행 중 중복 run()은 무시(락)
*/
(function () {
  "use strict";
  var audioCtx = null;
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
  function speakReady(done, alive) {
    var preTick = true;
    try {
      var h = JSON.parse(localStorage.getItem("ifirst_playroom_home_v1") || "{}");
      preTick = h.preTickOn !== false;
    } catch (e) {}
    if (preTick && window.FxSound) {
      FxSound.tone(1500, 90, 0, 0.12);
      setTimeout(function () { if (!alive || alive()) speakReadyVoice(done); }, 290);
      return;
    }
    speakReadyVoice(done);
  }
  function speakReadyVoice(done) {
    if (!("speechSynthesis" in window)) { done(); return; }
    try {
      window.speechSynthesis.cancel();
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
      if (timer) { clearTimeout(timer); timer = null; }
      if ("speechSynthesis" in window) { try { window.speechSynthesis.cancel(); } catch (e) {} }
    }
    function run(runOpts) {
      runOpts = runOpts || {};
      if (running) return false;
      running = true;
      var gen = ++generation;
      var delay = (typeof runOpts.delay === 'number' && runOpts.delay >= 0.5 && runOpts.delay <= 3.0) ? runOpts.delay : 1.0;
      var onStart = typeof runOpts.onStart === "function" ? runOpts.onStart : function () {};
      var onPhase = typeof runOpts.onPhase === "function" ? runOpts.onPhase : function () {};
      var alive = function () { return running && gen === generation; };
      onPhase("ready");
      var afterVoice = function () {
        if (!alive()) return;
        onPhase("wait");
        timer = setTimeout(function () {
          timer = null;
          if (!alive()) return;
          onPhase("start");
          if (runOpts.waitStartVoice === true && soundOn()) {
            speakStart(function () {
              if (!alive()) return;
              running = false;
              onStart();
            });
          } else {
            running = false;
            if (soundOn()) speakStart();
            onStart();
          }
        }, delay * 1000);
      };
      if (soundOn()) speakReady(afterVoice, alive);
      else afterVoice();
      return true;
    }
    return { run: run, cancel: cancel, isRunning: function () { return running; } };
  }
  window.StartSequence = { create: create };
})();
