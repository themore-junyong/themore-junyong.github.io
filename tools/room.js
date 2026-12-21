/* 수업 방 연결 (교육생 화면 공통)
   - 강사가 teacher.html에서 방을 만들어야 교육생이 쓸 수 있어요. 방 번호 + 이름은 이 휴대폰(localStorage tm-room-s)에 기억.
   - <script src="room.js" data-guard></script> : 방에 안 들어왔으면 첫 화면(방 번호 입력)으로 보냄, 오른쪽 위에 "방 1234 · 이름" 표시
   - 강사가 방을 종료(closed)하거나 강사 화면이 3분 넘게 꺼져 있으면(hb 멈춤) "수업이 끝났어요"로 끊김
   - TM_ROOM.send(도구, 제목, 내용) : 결과를 그 방 강사 화면으로 보냄(도구마다 1개, 다시 보내면 덮어씀). 강사만 읽을 수 있음 */
(function(){
  var V='10.12.2', G='https://www.gstatic.com/firebasejs/'+V, K='tm-room-s', STALE=10*60e3;
  var me=document.currentScript, GUARD=me&&me.hasAttribute('data-guard');
  var TEACH=/[?&]teach=1/.test(location.search); // 강사 미리보기: 방 없이 화면만 봄, 결과는 안 보냄
  /* 도구 안 화면(#해시, 예: ai.html#who)도 따라가기: 강사가 보낸 ?h=who 를 #who 로 바꿔 둠(페이지 스크립트보다 먼저) */
  (function(){var u=new URL(location.href),h=u.searchParams.get('h');if(!h||!/^[a-z0-9-]{1,20}$/.test(h))return;
    u.searchParams.delete('h');try{history.replaceState(null,'',u.pathname+u.search+'#'+h)}catch(e){}})();
  var fb=null;
  function get(){try{var r=JSON.parse(localStorage.getItem(K)||'null');return r&&r.pin&&r.nick?r:null}catch(e){return null}}
  function put(r){try{if(r)localStorage.setItem(K,JSON.stringify(r));else localStorage.removeItem(K)}catch(e){}}
  function boot(){
    if(fb)return fb;
    fb=Promise.all([import('./firebase-config.js'),import(G+'/firebase-app.js'),import(G+'/firebase-auth.js'),import(G+'/firebase-firestore.js')]).then(function(m){
      var app=m[1].initializeApp(m[0].firebaseConfig,'tm-room'),auth=m[2].getAuth(app);
      return auth.authStateReady().then(function(){return auth.currentUser||m[2].signInAnonymously(auth)})
        .then(function(u){return {F:m[3],db:m[3].getFirestore(app),uid:auth.currentUser.uid}});
    });
    fb.catch(function(){fb=null});
    return fb;
  }
  /* 저장이 멈추는 문제(학교 와이파이·화면 껐다 켬): Firestore 저장은 서버가 받았다고 답해야 끝나는데, 연결이 멈추면 오류도 없이 영영 기다림
     → 8초 안에 안 끝나면 연결을 한 번 끊었다 다시 붙이고(같은 저장이 다시 나감) 10초 더 기다림. 그래도 안 되면 timeout 오류 */
  function tmo(p,ms){return Promise.race([p,new Promise(function(_,j){setTimeout(function(){j(new Error('timeout'))},ms)})])}
  function write(b,ref,data){
    var p=b.F.setDoc(ref,data);
    return tmo(p,8000).catch(function(e){if(e.message!=='timeout')throw e;
      return b.F.disableNetwork(b.db).then(function(){return b.F.enableNetwork(b.db)}).then(function(){return tmo(p,10000)})});
  }
  /* 접속 실패 이유를 교육생이 알아듣게 */
  function why(e){var c=(e&&e.code)||'',m=(e&&e.message)||'';
    if(/too-many-requests/.test(c+m))return '같은 와이파이로 한꺼번에 많이 접속해서 잠깐 막혔어요. 휴대폰 데이터(LTE)로 바꾸고 다시 눌러 주세요';
    if(/network|offline|unavailable|timeout|fetch/i.test(c+m))return '인터넷 연결이 약해요. 와이파이를 껐다 켜거나 데이터로 바꾸고 다시 눌러 주세요';
    if(/permission|insufficient/i.test(c+m))return '지금은 보낼 수 없어요 (질문이 마감됐거나 방이 끝났어요)';
    return '연결이 잠깐 끊겼어요. 다시 눌러 주세요'}
  function alive(r){ // 방 문서 → 살아 있나
    if(!r)return '없는 방 번호예요. 강사 화면의 번호를 다시 확인해 주세요.';
    if(r.closed)return '강사님이 방을 종료했어요.';
    var now=Date.now();
    if(!r.exp||r.exp.toMillis()<now)return '시간이 지나 끝난 방이에요.';
    if(!r.hb||now-r.hb.toMillis()>STALE)return '강사 화면이 꺼져 있어요. 강사님이 방을 열면 다시 들어와 주세요.';
    return '';
  }
  function info(pin){ // 방 문서(조 이름 teams 포함). 없거나 끝났으면 bad에 이유
    return boot().then(function(b){return b.F.getDoc(b.F.doc(b.db,'rooms',pin))}).then(function(d){var r=d.exists()?d.data():null;return {bad:alive(r),teams:r&&Array.isArray(r.teams)?r.teams:[],ak:r&&typeof r.ak==='string'?r.ak:''}});
  }
  function check(pin){return info(pin).then(function(x){return x.bad})}
  /* 들어가기: 방 번호 + 이름 (+ 강사가 조 이름을 정해 둔 방이면 조) */
  function join(pin,nick,team){
    pin=String(pin||'').replace(/\D/g,'');nick=String(nick||'').trim().slice(0,12);team=String(team||'').slice(0,12);
    if(pin.length!==4)return Promise.reject(new Error('방 번호 4자리를 넣어 주세요'));
    if(!nick)return Promise.reject(new Error('이름(또는 번호)을 넣어 주세요'));
    return info(pin).then(function(x){if(x.bad)throw new Error(x.bad);if(x.teams.length&&x.teams.indexOf(team)<0)throw new Error('우리 조를 골라 주세요');
      var r={pin:pin,nick:nick,t:Date.now()};if(team)r.team=team;if(x.ak)r.ak=x.ak;put(r);useCode(r.ak);hello();return r});
  }
  /* AI 초대코드: 강사가 방을 만들 때 쓴 코드(방 문서 ak)를 교육생 휴대폰 tm-code에 넣어 둠 → 자소서·꼬꼬무·면접·AI 도구에서 코드 입력 칸이 안 뜸 */
  function useCode(ak){if(!ak)return false;var c=null;try{c=JSON.parse(localStorage.getItem('tm-code')||'null')}catch(e){}
    if(c&&c.code===ak&&c.ok)return false;try{localStorage.setItem('tm-code',JSON.stringify({code:ak,name:(c&&c.code===ak&&c.name)||'',ok:1,room:1}))}catch(e){}return true}
  (function(){var r=get();if(r&&r.ak&&!TEACH)useCode(r.ak)})();
  function setTeam(team){var r=get();if(!r)return;if(team)r.team=String(team).slice(0,12);else delete r.team;put(r);hello();var a=document.getElementById('tmRoomBadge');if(a)a.textContent=label(r)}
  function label(r){return '🏠 방 '+r.pin+' · '+(r.team?r.team+' · ':'')+r.nick}
  function toast(t,bad){var d=document.createElement('div');d.textContent=t;
    d.style.cssText='position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:90;background:'+(bad?'#c8432f':'#2e8b4c')+';color:#fff;font:700 15px system-ui;padding:10px 18px;border-radius:999px;box-shadow:0 4px 14px rgba(0,0,0,.2);max-width:90vw;text-align:center';
    document.body.appendChild(d);setTimeout(function(){d.remove()},2600)}
  function send(tool,title,body,quiet){
    var r=get();if(!r||TEACH)return Promise.resolve(false);
    return boot().then(function(b){
      return write(b,b.F.doc(b.db,'rooms',r.pin,'work',b.uid+'_'+tool),{tool:tool,nick:r.nick,team:r.team||'',title:String(title||'').slice(0,80),body:String(body||'').slice(0,6000),t:b.F.serverTimestamp()});
    }).then(function(){if(!quiet)toast('✔ 강사님께 보냈어요');return true},function(e){if(!quiet)toast('강사님께 보내지 못했어요. '+why(e),true);return false});
  }
  /* 게임 응답(아이스브레이킹 밸런스 선택·퀴즈 답): 방 문서 q가 열려 있을 때 ans/{q.id}_{uid} 1개(다시 보내면 덮어씀). 강사 노트북만 읽음 */
  function answer(qid,v){
    var r=get();if(!r||TEACH)return Promise.resolve(false);
    return boot().then(function(b){
      return write(b,b.F.doc(b.db,'rooms',r.pin,'ans',qid+'_'+b.uid),{q:String(qid),v:String(v).slice(0,80),nick:r.nick,team:r.team||'',t:b.F.serverTimestamp()});
    }).then(function(){return true},function(e){toast('보내지 못했어요. '+why(e),true);return false});
  }
  /* 접속 명단: 교육생마다 work/{uid}_join 1개(조·이름). 강사 화면·교실 도구가 조별 명단으로 씀 */
  function hello(){var r=get();if(!r||TEACH)return;try{if(sessionStorage.getItem('tm-hello')===r.pin+'|'+(r.team||'')+'|'+r.nick)return}catch(e){}
    boot().then(function(b){return b.F.setDoc(b.F.doc(b.db,'rooms',r.pin,'work',b.uid+'_join'),{tool:'join',nick:r.nick,team:r.team||'',title:'',body:'',t:b.F.serverTimestamp()})})
      .then(function(){try{sessionStorage.setItem('tm-hello',r.pin+'|'+(r.team||'')+'|'+r.nick)}catch(e){}},function(){})}
  function ended(why){
    put(null);
    var o=document.createElement('div');
    o.style.cssText='position:fixed;inset:0;z-index:99;background:rgba(0,0,0,.65);display:flex;align-items:center;justify-content:center;padding:16px';
    o.innerHTML='<div style="background:#fff;color:#222;border-radius:12px;padding:24px;max-width:420px;text-align:center;font-family:SCDream,system-ui;display:flex;flex-direction:column;gap:12px"><b style="font-size:1.4rem">수업이 끝났어요 👋</b><span>'+why+'</span><span style="color:#666;font-size:.9rem">내가 쓴 내용은 이 휴대폰에 그대로 남아 있어요.</span><button type="button" id="tmStay" style="background:#4e6bf1;color:#fff;padding:12px;border:0;border-radius:6px;font:inherit;font-weight:700;cursor:pointer">지금 화면 계속 보기</button><a href="./" style="color:#4e6bf1;padding:6px;text-decoration:none;font-weight:700">처음 화면으로</a></div>';
    document.body.appendChild(o);var sb=document.getElementById('tmStay');if(sb)sb.addEventListener('click',function(){o.remove()});
  }
  /* 강사가 '교육생 화면 바꾸기'를 누르면 방 문서 go={to,t}가 바뀜 → 들어와 있는 교육생 화면이 그 활동으로 넘어감(같은 지시는 한 번만) */
  function here(){var f=location.pathname.split('/').pop()||'';if(f==='index.html')f='';
    var q=location.search.replace(/([?&])(r|need|go)=[^&]*/g,'$1').replace(/[?&]+$/,'').replace(/\?&+/,'?');
    if(f===''){var v=new URLSearchParams(location.search).get('v');return location.hash==='#jaso'?'#jaso':v?'index.html?v='+v:'home'}
    var hh=(location.hash||'').slice(1);return f+q+(/^[a-z0-9-]{1,20}$/.test(hh)?(q?'&':'?')+'h='+hh:'')}
  function follow(r,room){
    var g=room&&room.go;if(!g||!g.to||!g.t||!g.t.toMillis)return;
    var key=r.pin+':'+g.t.toMillis(),seen='';try{seen=localStorage.getItem('tm-room-go')||''}catch(e){}
    if(seen===key)return;try{localStorage.setItem('tm-room-go',key)}catch(e){}
    if(g.to===here())return;
    var dest=g.to==='home'?'./':g.to.charAt(0)==='#'?'./'+g.to:g.to+(g.to.indexOf('?')<0?'?':'&')+'r='+r.pin;
    if(window.TM_HOLD){var e=document.getElementById('tmNext');if(e)e.remove();e=document.createElement('a');e.id='tmNext';e.href=dest;
      e.textContent='👉 강사님이 다음 활동을 열었어요. 결과를 다 봤으면 눌러요';
      e.style.cssText='position:fixed;left:8px;right:8px;bottom:max(12px,env(safe-area-inset-bottom,0px));z-index:60;background:#4e6bf1;color:#fff;font:700 15px system-ui;padding:14px;border-radius:10px;text-align:center;text-decoration:none;box-shadow:0 4px 14px rgba(0,0,0,.25)';
      document.body.appendChild(e);return}
    location.href=g.to==='home'?'./':g.to.charAt(0)==='#'?'./'+g.to:g.to+(g.to.indexOf('?')<0?'?':'&')+'r='+r.pin;
  }
  function codeSync(room){var r=get(),ak=room&&typeof room.ak==='string'?room.ak:'';if(!r||!ak)return;
    if(r.ak!==ak){r.ak=ak;put(r)}if(useCode(ak)&&/(intro|interview|ai)\.html$/.test(location.pathname))location.reload()}
  function soft(w){ // 강사 화면 신호만 멈춤: 교육생 화면은 그대로 두고 위에 작은 안내
    var e=document.getElementById('tmSoft');
    if(!w){if(e)e.remove();return}
    if(e)return;e=document.createElement('div');e.id='tmSoft';e.textContent='⏸ 강사 화면 연결이 잠시 멈췄어요. 지금 화면은 그대로 볼 수 있어요.';
    e.style.cssText='position:fixed;left:8px;right:8px;top:max(44px,calc(env(safe-area-inset-top,0px) + 44px));z-index:41;background:#fff4d6;color:#5a4300;border:1px solid #e8c766;font:700 13px system-ui;padding:8px 12px;border-radius:8px;text-align:center';
    document.body.appendChild(e)}
  var isStale=function(w){return w&&w.indexOf('꺼져')>=0};
  function watch(onlyFollow){
    var r=get();if(!r||TEACH)return;hello();
    boot().then(function(b){
      var last=null,done=false;
      var judge=function(){if(done||!get())return;var w=alive(last);if(isStale(w)){soft(w);return}soft('');if(w&&!onlyFollow){done=true;ended(w)}return w};
      b.F.onSnapshot(b.F.doc(b.db,'rooms',r.pin),function(d){last=d.exists()?d.data():null;if(judge())return;codeSync(last);follow(r,last)},function(){});
      if(onlyFollow)return;
      setInterval(function(){if(last!==null)judge()},30e3);
    }).catch(function(){});
  }
  function badge(){
    var r=get();if(!r)return;var a=document.createElement('a');a.href='./';a.id='tmRoomBadge';
    a.textContent=label(r);a.title='눌러서 조 바꾸기';a.addEventListener('click',function(e){e.preventDefault();teamPick()});
    a.style.cssText='position:fixed;top:max(8px,env(safe-area-inset-top,0px));right:max(8px,env(safe-area-inset-right,0px));z-index:40;background:#4e6bf1;color:#fff;font:700 13px system-ui;padding:6px 12px;border-radius:999px;text-decoration:none;opacity:.92';
    document.body.appendChild(a);
  }
  /* 조 바꾸기(자리 옮긴 교육생): 오른쪽 위 방 표시를 누르면 강사가 정한 조 이름 중에서 고름 */
  function teamPick(){
    var r=get();if(!r)return;var o=document.createElement('div');
    o.style.cssText='position:fixed;inset:0;z-index:95;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px';
    o.innerHTML='<div style="background:#fff;color:#222;border-radius:12px;padding:20px;width:min(420px,100%);font-family:SCDream,system-ui;display:flex;flex-direction:column;gap:12px"><b style="font-size:1.2rem">우리 조 바꾸기</b><div id="tmTP" style="display:grid;grid-template-columns:1fr 1fr;gap:8px">불러오는 중…</div><a href="./" style="color:#4e6bf1;font-weight:700;text-align:center">처음 화면으로</a><button style="border:1px solid #ccc;background:#fff;border-radius:6px;padding:10px;font:700 15px system-ui">닫기</button></div>';
    o.addEventListener('click',function(e){var t=e.target;if(t===o||t.tagName==='BUTTON'&&!t.dataset.t){o.remove();return}if(t.dataset&&t.dataset.t!=null){setTeam(t.dataset.t);o.remove();toast('✔ '+t.dataset.t+'(으)로 바꿨어요');try{window.dispatchEvent(new Event('tm-team'))}catch(x){}}});
    document.body.appendChild(o);
    info(r.pin).then(function(x){var b=document.getElementById('tmTP');if(!b)return;
      b.innerHTML=x.teams.length?x.teams.map(function(n){var on=n===r.team;return '<button data-t="'+String(n).replace(/[&<>"]/g,'')+'" style="border:2px solid #4e6bf1;background:'+(on?'#4e6bf1':'#fff')+';color:'+(on?'#fff':'#222')+';border-radius:8px;padding:14px;font:900 17px system-ui">'+String(n).replace(/[&<>"]/g,'')+'</button>'}).join(''):'<span style="grid-column:1/-1;color:#666">강사님이 아직 조 이름을 정하지 않았어요.</span>'},function(){});
  }
  function onRoom(cb){ // 방 문서 실시간(play.html: 강사 게임 화면 따라 보기)
    var r=get();if(!r)return;boot().then(function(b){b.F.onSnapshot(b.F.doc(b.db,'rooms',r.pin),function(d){cb(d.exists()?d.data():null)},function(){})}).catch(function(){});
  }
  window.TM_ROOM={fb:boot,write:write,why:why,get:get,join:join,check:check,send:send,answer:answer,info:info,setTeam:setTeam,teamPick:teamPick,leave:function(){put(null)},watch:watch,teach:TEACH,onRoom:onRoom};
  /* 강사 미리보기 탭에서 도구 안 화면을 바꾸면(#해시) 교육생도 같은 화면으로: 강사 노트북의 기본 Firebase 앱(방 주인)으로 go를 씀 */
  function teachGo(){
    var host=null;try{host=JSON.parse(localStorage.getItem('live-host')||'null')}catch(e){}if(!host||!host.pin)return;
    var f=location.pathname.split('/').pop()||'',hh=(location.hash||'').slice(1),u=new URL(location.href);u.searchParams.delete('teach');
    var q=u.search,to=f+q+(/^[a-z0-9-]{1,20}$/.test(hh)?(q?'&':'?')+'h='+hh:'');if(!/^[a-z]+\.html/.test(to))return;
    Promise.all([import('./firebase-config.js'),import(G+'/firebase-app.js'),import(G+'/firebase-auth.js'),import(G+'/firebase-firestore.js')]).then(function(m){
      var app=m[1].getApps().filter(function(a){return a.name==='[DEFAULT]'})[0]||m[1].initializeApp(m[0].firebaseConfig),auth=m[2].getAuth(app);
      return auth.authStateReady().then(function(){return auth.currentUser||m[2].signInAnonymously(auth)}).then(function(){
        var F=m[3];return F.updateDoc(F.doc(F.getFirestore(app),'rooms',host.pin),{go:{to:to,t:F.serverTimestamp()}})});
    }).then(function(){toast('✔ 교육생 화면도 이 화면으로 바꿨어요')},function(){});
  }
  /* 강사 미리보기에서 반 통계: 교육생 결과(work) 중 tools에 든 것만 실시간으로 (강사 노트북 기본 앱 = 방 주인만 읽힘) */
  function teachWork(tools,cb){
    var host=null;try{host=JSON.parse(localStorage.getItem('live-host')||'null')}catch(e){}if(!host||!host.pin)return false;
    Promise.all([import('./firebase-config.js'),import(G+'/firebase-app.js'),import(G+'/firebase-auth.js'),import(G+'/firebase-firestore.js')]).then(function(m){
      var app=m[1].getApps().filter(function(a){return a.name==='[DEFAULT]'})[0]||m[1].initializeApp(m[0].firebaseConfig),auth=m[2].getAuth(app);
      return auth.authStateReady().then(function(){return auth.currentUser||m[2].signInAnonymously(auth)}).then(function(){
        var F=m[3],db=F.getFirestore(app);
        F.onSnapshot(F.collection(db,'rooms',host.pin,'work'),function(s){var A=[];s.docs.forEach(function(d){var x=d.data();if(tools.indexOf(x.tool)>=0)A.push(x)});cb(A)},function(){});
        F.getDoc(F.doc(db,'rooms',host.pin)).then(function(d){var r=d.data()||{};cb(null,Array.isArray(r.teams)?r.teams:[])}).catch(function(){});
      });
    }).catch(function(){});
    return true;
  }
  window.TM_ROOM.teachWork=teachWork;
  function teachBeat(){
    var host=null;try{host=JSON.parse(localStorage.getItem('live-host')||'null')}catch(e){}if(!host||!host.pin)return;
    Promise.all([import('./firebase-config.js'),import(G+'/firebase-app.js'),import(G+'/firebase-auth.js'),import(G+'/firebase-firestore.js')]).then(function(m){
      var app=m[1].getApps().filter(function(a){return a.name==='[DEFAULT]'})[0]||m[1].initializeApp(m[0].firebaseConfig),auth=m[2].getAuth(app);
      return auth.authStateReady().then(function(){return auth.currentUser||m[2].signInAnonymously(auth)}).then(function(){
        var F=m[3];return F.updateDoc(F.doc(F.getFirestore(app),'rooms',host.pin),{hb:F.serverTimestamp()})});
    }).catch(function(){});
  }
  window.TM_ROOM.beat=teachBeat;
  if(TEACH){
    window.addEventListener('hashchange',teachGo);
    teachBeat();setInterval(teachBeat,60e3);document.addEventListener('visibilitychange',function(){if(!document.hidden)teachBeat()});
    var tb=function(){var a=document.createElement('div');a.textContent='👀 강사 미리보기 (교육생이 보는 화면 · 결과는 안 보냄)';
      a.style.cssText='position:fixed;top:max(8px,env(safe-area-inset-top,0px));right:max(8px,env(safe-area-inset-right,0px));z-index:40;background:#2e2e2e;color:#fff;font:700 13px system-ui;padding:6px 12px;border-radius:999px;opacity:.92';document.body.appendChild(a)};
    if(document.body)tb();else document.addEventListener('DOMContentLoaded',tb);
    return;
  }
  if(GUARD){
    var qr=(new URLSearchParams(location.search).get('r')||'').replace(/\D/g,'').slice(0,4), cur=get();
    if(cur&&qr&&qr!==cur.pin){put(null);cur=null}
    if(!cur){ // 방에 안 들어왔으면 첫 화면에서 방 번호·이름 → 들어오면 이 도구로 바로 돌아옴
      var f=(location.pathname.split('/').pop()||'')+location.search.replace(/([?&])r=\d*&?/,'$1').replace(/[?&]$/,'')+location.hash;
      location.replace('./?'+(qr?'r='+qr+'&':'')+'need=1&go='+encodeURIComponent(f));return}
    var hide=function(){var st=document.createElement('style');st.textContent='.top a[href="./"],.top a[href="index.html"],.top a[href="test.html"],[data-room-hide]{display:none!important}';document.head.appendChild(st)};hide(); /* 수업 방 교육생: 처음 화면·목록으로 돌아가는 버튼 숨김(강사가 화면을 이끔) */
    if(document.body)badge();else document.addEventListener('DOMContentLoaded',badge);
    watch();
  }
})();
