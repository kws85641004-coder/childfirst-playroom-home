(function(){
  var KEY="ifirst_fs_wanted";
  function wanted(){ try{return localStorage.getItem(KEY)==="1";}catch(e){return false;} }
  function tryEnter(){
    if(!wanted()||document.fullscreenElement) return;
    var el=document.documentElement;
    if(el.requestFullscreen){ var p=el.requestFullscreen(); if(p&&p.catch)p.catch(function(){}); }
  }
  document.addEventListener("pointerdown",function(){ tryEnter(); },{capture:true});
  document.addEventListener("keydown",function(){ tryEnter(); },{capture:true});
  window.__fsKeep={setWanted:function(v){try{localStorage.setItem(KEY,v?"1":"0");}catch(e){}},tryEnter:tryEnter};
})();
