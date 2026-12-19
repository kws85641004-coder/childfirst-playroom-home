(function(){if(!/[?&](join|kiosk)=1/.test(location.search))return;
var link=document.querySelector('link[rel="manifest"]');if(!link){link=document.createElement('link');link.rel='manifest';document.head.appendChild(link);}link.href='../../manifest-mobile.json';
var st=document.createElement('style');st.textContent='html,body{overscroll-behavior:none;touch-action:pan-y;user-select:none;-webkit-user-select:none;background:#000}.lock-overlay,.touch-lock{touch-action:none}.mobile-view,.device-view{width:100%!important}.touch-lock>div{white-space:nowrap}.touch-lock{font-size:min(34px,8vw)!important}';document.head.appendChild(st);
function lock(){try{var p=screen.orientation.lock('portrait-primary');if(p&&p.catch)p.catch(function(){try{screen.orientation.lock('portrait').catch(function(){});}catch(e){}});}catch(e){try{screen.orientation.lock('portrait').catch(function(){});}catch(e2){}}}
var released=false;
function fs(){if(released)return;if(document.fullscreenElement){lock();return;}try{var p=document.documentElement.requestFullscreen({navigationUI:'hide'});if(p&&p.then)p.then(lock).catch(function(){});}catch(e){}}
addEventListener('click',fs);
window.releaseMobileLock=function(){released=true;if(ov){ov.remove();ov=null;}try{if(document.fullscreenElement)document.exitFullscreen();}catch(e){}try{screen.orientation.unlock();}catch(e){}};
document.addEventListener('fullscreenchange',lock);
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')lock();});

var ov=null;
function checkOrient(){
  if(released){if(ov){ov.remove();ov=null;}return;}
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

history.pushState(null,'',location.href);addEventListener('popstate',function(){if(released)return;history.pushState(null,'',location.href);});
var jcBusy=false,jcGen=0;
window.joinConfirm=function(msg,ok){
  if(jcBusy)return;
  jcBusy=true;
  var gen=++jcGen,done=false,popup=null;
  var slot=parseInt(msg,10);
  var room=new URLSearchParams(location.search).get('room');
  function finish(proceed){
    if(done)return;
    done=true;jcBusy=false;jcGen++;
    if(popup){popup.remove();popup=null;}
    if(proceed){fs();ok();}
  }
  function show(){
    if(done||gen!==jcGen||popup)return;
    popup=document.createElement('div');
    popup.id='joinConfirmPopup';
    popup.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;z-index:9999';
    var card=document.createElement('div');
    card.style.cssText='background:#141923;color:#fff;padding:28px;border-radius:18px;max-width:86vw;text-align:center;font-size:20px;font-weight:800;line-height:1.5;word-break:keep-all';
    var msgEl=document.createElement('div');
    msgEl.style.cssText='white-space:pre-line';
    msgEl.textContent=msg;
    var btnRow=document.createElement('div');
    btnRow.style.cssText='display:flex;gap:12px;margin-top:22px';
    var noBtn=document.createElement('button');
    noBtn.type='button';noBtn.textContent='취소';
    noBtn.style.cssText='flex:1;padding:16px;font-size:20px;font-weight:900;border:none;border-radius:12px;background:#2a3040;color:#fff;white-space:nowrap';
    noBtn.onclick=function(e){e.stopPropagation();finish(false);};
    var yesBtn=document.createElement('button');
    yesBtn.type='button';yesBtn.textContent='입장';
    yesBtn.style.cssText='flex:1;padding:16px;font-size:20px;font-weight:900;border:none;border-radius:12px;background:#00df86;color:#071018;white-space:nowrap';
    yesBtn.onclick=function(e){e.stopPropagation();finish(true);};
    btnRow.appendChild(noBtn);btnRow.appendChild(yesBtn);
    card.appendChild(msgEl);card.appendChild(btnRow);
    popup.appendChild(card);
    document.body.appendChild(popup);
  }
  fetch('https://childfirst-playroom-live.onrender.com/api/live/strike/'+room+'/state')
    .then(function(r){return r.json();})
    .then(function(d){
      if(done||gen!==jcGen)return;
      var occ=d.slots&&d.slots.some(function(x){return x.slot===slot&&x.connected;});
      if(!occ){finish(true);return;}
      show();
    })
    .catch(function(){if(!done&&gen===jcGen)show();});
};
var dcOverlay=null;
window.showDisconnect=function(reason,onReconnect){
  var teacher=(reason==='kicked'||reason==='reset');
  if(dcOverlay){dcOverlay.remove();dcOverlay=null;}
  var stale=document.getElementById('joinConfirmPopup');
  if(stale)stale.remove();
  jcBusy=false;jcGen++;
  if(teacher){try{history.replaceState(null,'',location.pathname);}catch(e){}}
  var ov=document.createElement('div');
  ov.id='disconnectOverlay';
  ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.94);display:flex;align-items:center;justify-content:center;z-index:10001;padding:24px';
  var card=document.createElement('div');
  card.style.cssText='color:#fff;text-align:center;max-width:86vw;word-break:keep-all';
  var msgEl=document.createElement('div');
  msgEl.style.cssText='font-size:26px;font-weight:900;line-height:1.5;white-space:pre-line';
  msgEl.textContent=teacher?'창을 닫아 주세요.':'연결이 끊겼어요.';
  var btnRow=document.createElement('div');
  btnRow.style.cssText='display:flex;gap:12px;margin-top:28px;justify-content:center';
  function mkBtn(label,primary){
    var b=document.createElement('button');
    b.type='button';b.textContent=label;
    b.style.cssText='padding:16px 28px;font-size:20px;font-weight:900;border:none;border-radius:12px;white-space:nowrap;'+(primary?'background:#00df86;color:#071018':'background:#2a3040;color:#fff');
    return b;
  }
  if(!teacher){
    var reBtn=mkBtn('다시 접속',true);
    reBtn.onclick=function(e){e.stopPropagation();
      if(dcOverlay){dcOverlay.remove();dcOverlay=null;}
      if(onReconnect)onReconnect();
    };
    btnRow.appendChild(reBtn);
  }
  if(!teacher){
    var exitBtn=mkBtn('나가기',false);
    exitBtn.onclick=function(e){e.stopPropagation();if(window.releaseMobileLock)window.releaseMobileLock();try{window.close();}catch(e){}msgEl.textContent='창을 닫아 주세요.';};
    btnRow.appendChild(exitBtn);
  }
  card.appendChild(msgEl);card.appendChild(btnRow);
  ov.appendChild(card);
  document.body.appendChild(ov);
  dcOverlay=ov;
  if(teacher&&window.releaseMobileLock)window.releaseMobileLock();
};
})();
