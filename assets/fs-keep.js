(function(){
  var KEY="ifirst_fs_wanted";
  function wanted(){ try{return localStorage.getItem(KEY)==="1";}catch(e){return false;} }
  function tryEnter(){
    if(window.top!==window.self) return;
    if(window.matchMedia&&(window.matchMedia("(display-mode: fullscreen)").matches||window.matchMedia("(display-mode: standalone)").matches)){ try{localStorage.setItem(KEY,"0");}catch(e){} return; }
    if(!wanted()||document.fullscreenElement) return;
    var el=document.documentElement;
    if(el.requestFullscreen){ var p=el.requestFullscreen(); if(p&&p.catch)p.catch(function(){}); }
  }
  document.addEventListener("pointerdown",function(){ tryEnter(); },{capture:true});
  document.addEventListener("keydown",function(){ tryEnter(); },{capture:true});
  if (window.top !== window.self && !/\/apps\//.test(location.pathname)) {
    try { window.parent.postMessage("ifirst-close-app", "*"); } catch (e) {}
  }
  window.__fsKeep={setWanted:function(v){try{localStorage.setItem(KEY,v?"1":"0");}catch(e){}},tryEnter:tryEnter};
})();
