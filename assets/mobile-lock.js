(function(){if(!/[?&](join|kiosk)=1/.test(location.search))return;
var link=document.querySelector('link[rel="manifest"]');if(!link){link=document.createElement('link');link.rel='manifest';document.head.appendChild(link);}link.href='../../manifest-mobile.json';
var st=document.createElement('style');st.textContent='html,body{overscroll-behavior:none;touch-action:pan-y;user-select:none;-webkit-user-select:none;background:#000}.lock-overlay,.touch-lock{touch-action:none}.mobile-view,.device-view{width:100%!important}';document.head.appendChild(st);
function lock(){try{var p=screen.orientation.lock('portrait-primary');if(p&&p.catch)p.catch(function(){try{screen.orientation.lock('portrait').catch(function(){});}catch(e){}});}catch(e){try{screen.orientation.lock('portrait').catch(function(){});}catch(e2){}}}
function fs(){if(document.fullscreenElement){lock();return;}try{var p=document.documentElement.requestFullscreen({navigationUI:'hide'});if(p&&p.then)p.then(lock).catch(function(){});}catch(e){}}
addEventListener('click',fs);
document.addEventListener('fullscreenchange',lock);
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')lock();});

var ov=null;
function checkOrient(){
  var landscape=window.innerWidth>window.innerHeight;
  if(landscape&&!ov){
    ov=document.createElement('div');
    ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.92);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:24px;z-index:10000;color:#fff;text-align:center;padding:24px;word-break:keep-all';
    ov.innerHTML='<div style="font-size:28px;font-weight:900;line-height:1.4">📱 휴대폰을 세로로 돌려 주세요</div><button style="padding:18px 28px;font-size:22px;font-weight:900;border:none;border-radius:14px;background:#00df86;color:#071018">세로 전체화면 켜기</button>';
    ov.querySelector('button').onclick=function(){fs();};
    document.body.appendChild(ov);
  } else if(!landscape&&ov){ov.remove();ov=null;}
}
addEventListener('resize',checkOrient);addEventListener('orientationchange',function(){setTimeout(checkOrient,100);});
if(document.body)checkOrient();else addEventListener('DOMContentLoaded',checkOrient);

history.pushState(null,'',location.href);addEventListener('popstate',function(){
var ov=null;
function checkOrient(){
  var landscape=window.innerWidth>window.innerHeight;
  if(landscape&&!ov){
    ov=document.createElement('div');
    ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.92);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:24px;z-index:10000;color:#fff;text-align:center;padding:24px;word-break:keep-all';
    ov.innerHTML='<div style="font-size:28px;font-weight:900;line-height:1.4">📱 휴대폰을 세로로 돌려 주세요</div><button style="padding:18px 28px;font-size:22px;font-weight:900;border:none;border-radius:14px;background:#00df86;color:#071018">세로 전체화면 켜기</button>';
    ov.querySelector('button').onclick=function(){fs();};
    document.body.appendChild(ov);
  } else if(!landscape&&ov){ov.remove();ov=null;}
}
addEventListener('resize',checkOrient);addEventListener('orientationchange',function(){setTimeout(checkOrient,100);});
if(document.body)checkOrient();else addEventListener('DOMContentLoaded',checkOrient);

history.pushState(null,'',location.href);});
window.joinConfirm=function(msg,ok){var slot=parseInt(msg,10);var room=new URLSearchParams(location.search).get('room');
fetch('https://childfirst-playroom-live.onrender.com/api/live/strike/'+room+'/state').then(function(r){return r.json();}).then(function(d){var occ=d.slots&&d.slots.some(function(x){return x.slot===slot&&x.connected;});if(!occ){fs();ok();return;}show();}).catch(function(){show();});
function show(){var d=document.createElement('div');d.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;z-index:9999';
d.innerHTML='<div style="background:#141923;color:#fff;padding:28px;border-radius:18px;max-width:86vw;text-align:center;font-size:20px;font-weight:800;line-height:1.5"><div style="white-space:pre-line"></div><div style="display:flex;gap:12px;margin-top:22px"><button id="jcNo" style="flex:1;padding:16px;font-size:20px;font-weight:900;border:none;border-radius:12px;background:#2a3040;color:#fff">취소</button><button id="jcYes" style="flex:1;padding:16px;font-size:20px;font-weight:900;border:none;border-radius:12px;background:#00df86;color:#071018">입장</button></div></div>';
d.querySelector('div div').textContent=msg;document.body.appendChild(d);
d.querySelector('#jcNo').onclick=function(){d.remove();};
d.querySelector('#jcYes').onclick=function(){d.remove();fs();ok();};}};
})();
