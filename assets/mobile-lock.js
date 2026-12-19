(function(){if(!/[?&](join|kiosk)=1/.test(location.search))return;
var st=document.createElement('style');st.textContent='html,body{overscroll-behavior:none;touch-action:none;user-select:none;-webkit-user-select:none;background:#000}';document.head.appendChild(st);
var done=false;
function fs(){if(done&&document.fullscreenElement)return;done=true;try{var p=document.documentElement.requestFullscreen({navigationUI:'hide'});if(p&&p.then)p.then(function(){try{screen.orientation.lock('portrait').catch(function(){});}catch(e){}}).catch(function(){});}catch(e){}}
addEventListener('pointerdown',fs);
history.pushState(null,'',location.href);addEventListener('popstate',function(){history.pushState(null,'',location.href);});
})();
