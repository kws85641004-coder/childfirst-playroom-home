/* 아이퍼스트 플레이룸 앱별 소리 토글 공용 모듈
   저장: localStorage ifirst_sound_toggles_v1 = { appId: { readyVoice, startVoice,
         startWhistle, endWhistle, count8 } }
   사용법:
     SoundToggles.get(appId, defaults)            // 저장값(없으면 defaults, 기본 켜짐) 객체
     SoundToggles.isEnabled(appId, key, defaults) // 실제 재생 게이트 (홈 소리 끔이면 항상 false)
     SoundToggles.set(appId, key, value)          // 저장 + 'soundtoggleschange' 이벤트
     SoundToggles.mount(appId, { timer: true, defaults: {...}, container: el })
       - container 있으면 그 안에 '소리 설정' 가로 칩 섹션을 넣고 섹션을 반환
       - container 없으면 작은 [🔊 소리] 버튼을 반환(호출자가 배치),
         중앙 팝오버는 .stage 안(없으면 body)에 absolute로 붙는다
     SoundToggles.playStartWhistle(appId, defaults) // 게이트 통과 시에만 출발 휘슬, 재생 여부 반환
     SoundToggles.playEndWhistle(appId, defaults)   // 게이트 통과 시에만 종료 휘슬, 재생 여부 반환
   - ?join=1 / ?kiosk=1에서는 UI를 만들지 않고 빈 요소를 반환한다(소리 게이트는 호스트 기준).
   - get()은 홈 소리 끔이어도 저장값을 그대로 반환한다(UI 표시 상태용).
     홈 소리 끔 차단은 isEnabled()/재생 헬퍼에서만 한다. */
(function () {
  "use strict";

  var STORAGE_KEY = "ifirst_sound_toggles_v1";
  var HOME_KEY = "ifirst_playroom_home_v1";
  var KEYS = ["readyVoice", "startVoice", "startWhistle", "endWhistle", "count8"];
  var LABELS = {
    readyVoice: "준비 음성",
    startVoice: "시작 음성",
    startWhistle: "출발 휘슬",
    endWhistle: "종료 휘슬",
    count8: "8초 카운트"
  };

  function isGuestScreen() {
    try {
      var text = String(window.location.search || "") + String(window.location.hash || "");
      return /(?:^|[?&#])(join|kiosk)=1(?:&|#|$)/.test(text);
    } catch (e) { return false; }
  }

  function readAll() {
    try {
      var parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (e) { return {}; }
  }

  function homeSoundOn() {
    try {
      var home = JSON.parse(localStorage.getItem(HOME_KEY) || "{}");
      return !(home && home.soundOn === false);
    } catch (e) { return true; }
  }

  function normalizeAppId(appId) {
    return appId === null || appId === undefined || appId === "" ? "default" : String(appId);
  }

  function get(appId, defaults) {
    var saved = readAll()[normalizeAppId(appId)];
    if (!saved || typeof saved !== "object") saved = {};
    var d = defaults && typeof defaults === "object" ? defaults : {};
    var state = {};
    KEYS.forEach(function (key) {
      if (typeof saved[key] === "boolean") state[key] = saved[key];
      else if (typeof d[key] === "boolean") state[key] = d[key];
      else state[key] = true;
    });
    return state;
  }

  function isEnabled(appId, key, defaults) {
    if (KEYS.indexOf(key) < 0) return false;
    if (!homeSoundOn()) return false;
    return get(appId, defaults)[key] === true;
  }

  /* 마운트된 UI 목록: set()/storage 변경 시 같은 앱 칩 상태를 함께 맞춘다 */
  var mounted = [];
  function refreshMounted(appId) {
    mounted.forEach(function (entry) {
      if (!appId || entry.appId === appId) {
        try { entry.refresh(); } catch (e) {}
      }
    });
  }

  function set(appId, key, value) {
    var id = normalizeAppId(appId);
    if (KEYS.indexOf(key) < 0) return get(id);
    var all = readAll();
    var entry = all[id] && typeof all[id] === "object" ? all[id] : {};
    entry[key] = value === true;
    all[id] = entry;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(all)); } catch (e) {}
    var state = get(id);
    refreshMounted(id);
    var detail = { appId: id, key: key, value: entry[key], state: state };
    try {
      window.dispatchEvent(new CustomEvent("soundtoggleschange", { detail: detail }));
    } catch (e) {
      try {
        var ev = document.createEvent("CustomEvent");
        ev.initCustomEvent("soundtoggleschange", false, false, detail);
        window.dispatchEvent(ev);
      } catch (e2) {}
    }
    return state;
  }

  function playWhistle(appId, key, defaults, method) {
    if (!isEnabled(appId, key, defaults)) return false;
    var fx = window.FxSound;
    if (!fx || typeof fx[method] !== "function") return false;
    try { fx[method](); } catch (e) { return false; }
    return true;
  }
  function playStartWhistle(appId, defaults) {
    return playWhistle(appId, "startWhistle", defaults, "whistle");
  }
  function playEndWhistle(appId, defaults) {
    return playWhistle(appId, "endWhistle", defaults, "longAlarm");
  }

  /* ---- UI ---- */
  var styleInjected = false;
  function injectStyle() {
    if (styleInjected || document.getElementById("ifirst-sound-toggles-style")) {
      styleInjected = true;
      return;
    }
    styleInjected = true;
    var style = document.createElement("style");
    style.id = "ifirst-sound-toggles-style";
    style.textContent = [
      ".ifirst-sound-toggles{word-break:keep-all;font-family:inherit}",
      ".ifirst-sound-toggles-title{font-size:16px;font-weight:800;color:#e8edf5;margin:0 0 8px;word-break:keep-all}",
      ".ifirst-sound-toggles-chips{display:flex;flex-wrap:wrap;gap:8px}",
      ".ifirst-sound-chip{word-break:keep-all;white-space:nowrap;min-height:42px;padding:8px 14px;",
      "border-radius:999px;border:2px solid #3a465c;background:#1b2334;color:#8fa0b8;",
      "font:inherit;font-size:15px;font-weight:800;cursor:pointer;touch-action:manipulation}",
      ".ifirst-sound-chip::after{content:' 꺼짐';font-size:12px;font-weight:700;opacity:.75}",
      ".ifirst-sound-chip.on{border-color:#2dd4bf;background:rgba(45,212,191,.16);color:#e8fffb}",
      ".ifirst-sound-chip.on::after{content:' 켜짐';color:#2dd4bf;opacity:1}",
      ".ifirst-sound-chip:active{transform:scale(.97)}",
      ".ifirst-sound-btn{word-break:keep-all;white-space:nowrap;min-height:42px;padding:8px 14px;",
      "border-radius:999px;border:2px solid #3a465c;background:#1b2334;color:#e8edf5;",
      "font:inherit;font-size:15px;font-weight:800;cursor:pointer;touch-action:manipulation}",
      ".ifirst-sound-btn:active{transform:scale(.97)}",
      ".ifirst-sound-popover{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);",
      "z-index:9990;width:min(580px,92%);box-sizing:border-box;padding:20px 22px;border-radius:20px;",
      "border:2px solid #3a465c;background:rgba(13,18,30,.97);box-shadow:0 18px 50px rgba(0,0,0,.55);",
      "word-break:keep-all;font-family:inherit}",
      ".ifirst-sound-popover.fixed{position:fixed}",
      ".ifirst-sound-popover .ifirst-sound-toggles-title{font-size:20px;margin-bottom:12px}",
      ".ifirst-sound-popover .ifirst-sound-chip{min-height:48px;font-size:16px;padding:10px 16px}",
      ".ifirst-sound-close{display:block;margin:16px 0 0 auto;min-height:42px;padding:8px 20px;",
      "border-radius:999px;border:2px solid #3a465c;background:#1b2334;color:#e8edf5;",
      "font:inherit;font-size:15px;font-weight:800;cursor:pointer;word-break:keep-all;touch-action:manipulation}"
    ].join("");
    (document.head || document.documentElement).appendChild(style);
  }

  function buildChips(appId, opts) {
    var keys = ["readyVoice", "startVoice", "startWhistle", "endWhistle"];
    if (opts.timer === true) keys.push("count8");
    var wrap = document.createElement("div");
    wrap.className = "ifirst-sound-toggles-chips";
    var chips = {};
    keys.forEach(function (key) {
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "ifirst-sound-chip";
      chip.dataset.soundKey = key;
      chip.textContent = LABELS[key];
      chip.addEventListener("click", function () {
        set(appId, key, !get(appId, opts.defaults)[key]);
      });
      chips[key] = chip;
      wrap.appendChild(chip);
    });
    var refresh = function () {
      var state = get(appId, opts.defaults);
      keys.forEach(function (key) {
        var on = state[key] === true;
        chips[key].classList.toggle("on", on);
        chips[key].setAttribute("aria-pressed", on ? "true" : "false");
        chips[key].setAttribute("aria-label", LABELS[key] + (on ? " 켜짐" : " 꺼짐"));
      });
    };
    refresh();
    mounted.push({ appId: appId, refresh: refresh });
    return wrap;
  }

  function buildSection(appId, opts) {
    var section = document.createElement("div");
    section.className = "ifirst-sound-toggles";
    var title = document.createElement("div");
    title.className = "ifirst-sound-toggles-title";
    title.textContent = "소리 설정";
    section.appendChild(title);
    section.appendChild(buildChips(appId, opts));
    return section;
  }

  function mount(appId, opts) {
    opts = opts && typeof opts === "object" ? opts : {};
    if (isGuestScreen()) return document.createElement("span");
    var id = normalizeAppId(appId);
    injectStyle();

    if (opts.container) {
      var section = buildSection(id, opts);
      opts.container.appendChild(section);
      return section;
    }

    /* 조작 영역용 작은 버튼 + 중앙 팝오버. 버튼은 호출자가 배치한다. */
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ifirst-sound-btn";
    btn.textContent = "🔊 소리";
    btn.setAttribute("aria-haspopup", "true");
    btn.setAttribute("aria-expanded", "false");

    var popover = document.createElement("div");
    popover.className = "ifirst-sound-popover";
    popover.style.display = "none";
    popover.appendChild(buildSection(id, opts));
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "ifirst-sound-close";
    closeBtn.textContent = "닫기";
    popover.appendChild(closeBtn);

    var stage = document.querySelector(".stage");
    if (stage) {
      try {
        if (window.getComputedStyle(stage).position === "static") {
          stage.style.position = "relative";
        }
      } catch (e) {}
      stage.appendChild(popover);
    } else {
      popover.classList.add("fixed");
      (document.body || document.documentElement).appendChild(popover);
    }

    var close = function () {
      popover.style.display = "none";
      btn.setAttribute("aria-expanded", "false");
      document.removeEventListener("pointerdown", onOutside, true);
      document.removeEventListener("keydown", onKey, true);
    };
    var onOutside = function (e) {
      if (popover.contains(e.target) || btn.contains(e.target)) return;
      close();
    };
    var onKey = function (e) {
      if (e.key === "Escape") close();
    };
    closeBtn.addEventListener("click", close);
    btn.addEventListener("click", function () {
      if (popover.style.display !== "none") { close(); return; }
      refreshMounted(id);
      popover.style.display = "block";
      btn.setAttribute("aria-expanded", "true");
      document.addEventListener("pointerdown", onOutside, true);
      document.addEventListener("keydown", onKey, true);
    });
    return btn;
  }

  /* 다른 iframe(홈 등)에서 바뀐 저장값도 칩 표시에 반영한다 */
  try {
    window.addEventListener("storage", function (e) {
      if (!e || e.key === null || e.key === STORAGE_KEY) refreshMounted(null);
    });
  } catch (e) {}

  window.SoundToggles = {
    get: get,
    isEnabled: isEnabled,
    set: set,
    homeSoundOn: homeSoundOn,
    mount: mount,
    mountButton: mount,
    playStartWhistle: playStartWhistle,
    playEndWhistle: playEndWhistle
  };
})();
