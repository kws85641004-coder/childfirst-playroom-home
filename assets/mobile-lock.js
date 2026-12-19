(function(){if(!/[?&](join|kiosk)=1/.test(location.search))return;
var st=document.createElement('style');st.textContent='html,body{overscroll-behavior:none;touch-action:none;user-select:none;-webkit-user-select:none;background:#000}';document.head.appendChild(st);
function fs(){try{if(!document.fullscreenElement)document.documentElement.requestFullscreen({navigationUI:'hide'}).catch(function(){});}catch(e){}try{screen.orientation&&screen.orientation.lock&&screen.orientation.lock('portrait').catch(function(){});}catch(e){}}
addEventListener('pointerdown',fs);fs();
history.pushState(null,'',location.href);addEventListener('popstate',function(){history.pushState(null,'',location.href);});
})();
