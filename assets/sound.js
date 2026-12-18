/* 아이퍼스트 플레이룸 공용 효과음: 마스터 게인 + 리미터(컴프레서)로
   배경음악 위에서도 찢어짐 없이 크게 들리게 한다.
   볼륨은 홈 상태 ifirst_playroom_home_v1.fxVolume (0.5~2.0, 기본 1.5) */
(function () {
  "use strict";
  var ctx = null, master = null;
  function volume() {
    try {
      var s = JSON.parse(localStorage.getItem("ifirst_playroom_home_v1") || "{}");
      var v = Number(s.fxVolume);
      if (v >= 1.0 && v <= 2.0) return v;
    } catch (e) {}
    return 2.0;
  }
  function ensure() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      var comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.knee.value = 6;
      comp.ratio.value = 20;
      comp.attack.value = 0.002;
      comp.release.value = 0.12;
      master = ctx.createGain();
      master.connect(comp).connect(ctx.destination);
    }
    if (ctx.state === "suspended") ctx.resume();
    master.gain.value = volume();
    return ctx;
  }
  function tone(freq, durMs, delayMs, vol, type) {
    var ac = ensure();
    if (!ac) return;
    var t = ac.currentTime + (delayMs || 0) / 1000;
    var osc = ac.createOscillator();
    var gain = ac.createGain();
    osc.type = type || "square";
    osc.frequency.setValueAtTime(freq, t);
    var peak = vol || 0.3;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + 0.012);
    gain.gain.setValueAtTime(peak, t + Math.max(0.012, durMs / 1000 - 0.04));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + durMs / 1000);
    osc.connect(gain).connect(master);
    osc.start(t);
    osc.stop(t + durMs / 1000 + 0.05);
  }
  window.FxSound = {
    tone: tone,
    /* 시작 신호음: 2.4kHz 더블 펄스 */
    /* 출발음: 사용자 녹음 삐 소리 (없으면 높은 부저) */
    whistle: function () {
      if (window.StartSoundDataUri) { this.playDataUri(window.StartSoundDataUri, null, true); return; }
      tone(1100, 600, 0, 0.30); tone(2200, 600, 0, 0.11); tone(3300, 600, 0, 0.05);
    },
    /* 카운트 부저 */
    countBeep: function () { tone(2200, 170, 0, 0.32); },
    countBeepTen: function () { tone(2800, 150, 0, 0.34); tone(2800, 230, 190, 0.34); },
    /* 셔틀런 삐 */
    shuttleBeep: function () { tone(2200, 260, 0, 0.34); },
    shuttleLevelUp: function () { tone(2200, 170, 0, 0.34); tone(2800, 260, 220, 0.34); },
    /* 타이머 종료 알람: 길고 크게 3연타 */
    endAlarm: function () {
      tone(2400, 320, 0, 0.38); tone(2400, 320, 380, 0.38); tone(2800, 520, 760, 0.38);
    },
    /* 종료 알람 길게: 외부 음악을 눌러 주도록 약 3.5초 반복 */
    longAlarm: function () {
      if (window.EndSoundDataUri) { this.playDataUri(window.EndSoundDataUri, null, true); return; }
      for (var i = 0; i < 6; i++) {
        tone(i % 2 ? 2800 : 2400, 420, i * 560, 0.4);
      }
    },
    /* 녹음 음성 파일을 부스트 버스로 재생 */
    playDataUri: function (uri, done, noPrimer) {
      var ac = ensure();
      if (!ac) { if (done) done(); return; }
      var finish = function () { if (done) { var d = done; done = null; d(); } };
      try {
        var b64 = uri.split(",")[1];
        var bin = atob(b64);
        var buf = new ArrayBuffer(bin.length);
        var view = new Uint8Array(buf);
        for (var i = 0; i < bin.length; i++) view[i] = bin.charCodeAt(i);
        ac.decodeAudioData(buf, function (audio) {
          var src = ac.createBufferSource();
          src.buffer = audio;
          var g = ac.createGain();
          g.gain.value = 0.9;
          src.connect(g).connect(master);
          src.onended = finish;
          // 블루투스(뮤직 쉐어) 스피커 깨우기: gain 0.001 미세 신호를 350ms 흘린 뒤 음성 시작.
          // 대기 시간은 음성 onended 시점부터 세므로 finish는 onended가 기준이다.
          src.start();
          setTimeout(finish, (audio.duration + 0.3) * 1000);
        }, finish);
      } catch (e) { finish(); }
      setTimeout(finish, 3000);
    },
    /* 카운트다운 마지막 3초 */
    tickBeep: function () { tone(2000, 140, 0, 0.3); }
  };

  /* 블루투스 절전 방지 노이즈: HTML5 audio loop, MediaSession 미등록 */
  var noiseAudio = null;
  function homeState() {
    try { return JSON.parse(localStorage.getItem("ifirst_playroom_home_v1") || "{}"); } catch (e) { return {}; }
  }
  function noiseWanted() {
    var h = homeState();
    return h.soundOn !== false && h.btNoiseOn !== false;
  }
  function startNoise() {
    if (!window.BtNoiseDataUri || !noiseWanted() || document.visibilityState !== "visible") return;
    if (!noiseAudio) {
      noiseAudio = new Audio(window.BtNoiseDataUri);
      noiseAudio.loop = true;
      noiseAudio.volume = 1.0;
    }
    if (noiseAudio.paused) noiseAudio.play().catch(function () {});
  }
  function stopNoise() { if (noiseAudio && !noiseAudio.paused) noiseAudio.pause(); }
  document.addEventListener("pointerdown", startNoise, { capture: true });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") startNoise(); else stopNoise();
  });
  window.FxSoundNoise = { start: startNoise, stop: stopNoise };
})();
