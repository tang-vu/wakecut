(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const text=(id,s)=>{const node=$(id);if(node.textContent!==s) node.textContent=s;};
  const P=WakePhysics,S=WakeStore,D=WakeDraw,A=WakeSound,courses=WAKE_COURSES;
  const fmt=x=>x.toLocaleString('en-US'), pad=x=>String(x).padStart(2,'0');
  const diff=x=>x===0?'TIED':(x<0?'−':'+')+fmt(Math.abs(x));
  const $app=$('app');
  let mode,day,state,gates,me,rival,name,opponent,held=false,pointer=null,keyHeld=false,muted=false;
  let raceEpoch=0, countdownEnd=0,lastCount=0,nextFeed=0,cutoff=0,lastNudge=0;
  let swing=0,replayStart=0,prev=0,resumeAt=0,hot=false,resultGuard=0;
  const calls=['FOX','MANTA','ACE','HAWK','NOVA','SWIFT','KITE','VIPER','COMET','LYNX'];
  const clock=()=>performance.now();
  const course=()=>courses[S.courseIndex(day)];
  function view(v){
    mode=v;$app.dataset.view=v;
    for(const [id,views] of Object.entries({home:['home'],dock:['home'],mast:['home','board','live','result'],
        hud:['race','count'],countdown:['count'],break:['paused'],result:['result'],reviewPane:['replay'],board:['board'],live:['live']})){
      $(id).hidden=!views.includes(v);
    }
    $('sound').hidden=v==='live';
    if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
    text('brand',v==='home'?'AIR RACING':'WAKECUT');
  }
  function resetInputs(){held=false;pointer=null;keyHeld=false;}
  function home(){
    resetInputs(); A.stop(); view('home'); day=S.day();state=S.read(day);
    text('edition','15 gates  /  30 seconds  /  1 button');
    text('courseName',course().name);text('record',state.best.length?fmt(state.best[0].score):'—');
    text('pitch',state.last?'Beat '+state.last.name+'’s ghost. Fly through the center of each gate.':'Hit the gates. Set the pace for the next pilot.');
    $('flight').getContext('2d')?.clearRect(0,0,$('flight').width,$('flight').height);
    S.send({type:'idle',day});me=rival=null;
  }
  function rows(node,best){
    node.replaceChildren();
    if(!best.length){
      const p=document.createElement('p');p.className='empty';p.textContent='First flight still open. Set today’s pace.';node.append(p);return;
    }
    best.slice(0,10).forEach((record,i)=>{
      const div=document.createElement('div');div.className='scoreRow';
      for(const [tag,label] of [['b',pad(i+1)],['span',record.name],['small',record.perfect+' PERFECT'],['strong',fmt(record.score)]]){
        const el=document.createElement(tag);el.textContent=label;div.append(el);
      }
      node.append(div);
    });
  }
  function board(){
    day=S.day();state=S.read(day);view('board');cutoff=clock()+25000;
    text('boardCourse',course().name+'  /  '+state.runs+(state.runs===1?' flight':' flights'));rows($('scores'),state.best);
    text('scope',(state.persistent?'Local scores':'Memory only')+'  •  New course at local midnight');
  }
  function race(){
    resetInputs();day=S.day();state=S.read(day);gates=course().gates;
    const previous=state.last;
    opponent=previous?previous.name:'PACER';
    name=calls[state.runs%calls.length]+' '+String(state.runs+1).padStart(3,'0');
    me=P.aircraft();rival=previous?P.replay(gates,previous.trace):P.pacer(gates);
    text('pilot',name+' / YOU');text('enemy',opponent);
    text('points','0');text('opoints','0');text('delta','');text('gateCount','00 / 15');
    $('marks').replaceChildren(...gates.map(()=>document.createElement('i')));
    nextFeed=0;resumeAt=0;hot=false;
    countIn();
  }
  function countIn(){
    view('count');countdownEnd=clock()+(resumeAt?1200:2400);lastCount=0;
    animateCount(clock());
  }
  function animateCount(now){
    const cnt=Math.ceil((countdownEnd-now)/(resumeAt?400:800));
    if(cnt<1){hot=hot||held;view('race');raceEpoch=countdownEnd-resumeAt*1000/P.HZ;if(!resumeAt)A.start();nextFeed=0;return;}
    if(lastCount!==cnt){
      lastCount=cnt;text('numeral',String(cnt));
      text('instruction',cnt===3?'Aim for the lime diamonds':cnt===2?'Hold to climb  /  Release to dive':'Your jet is orange');
      A.count(cnt);
    }
    displayRace(now,true);
  }
  function feed(){
    // A compact recording of changes, plus the frame index. Late joiners
    // reconstruct the whole flight locally. Never send frames over a network.
    S.send({type:'pilot',day,tick:me.tick,trace:me.trace,ghost:rival.trace,name,opponent,mode});
  }
  function displayRace(now,counting=false){
    const t=me.tick/P.HZ;
    D.render($('flight'),me,rival,gates,me.tick,counting||t<1.55);
    text('time',(30-t).toFixed(1));$('gauge').style.width=t/30*100+'%';
    text('action',held?'↑ CLIMB':'↓ DIVE');
    text('advice',t<6?'Hold to climb  /  Release to dive':me.combo>=2?me.combo+' gate streak':'Aim for the center');
    if(now>=nextFeed){feed();nextFeed=now+100;}
  }
  function advance(now){
    if(mode!=='race')return;
    const tick=Math.min(P.END,Math.max(0,Math.floor((now-raceEpoch)*P.HZ/1000)));
    while(me.tick<tick){
      const e=P.step(me,held,gates);
      if(!e)continue;
      const i=me.events.length-1,other=rival.splits[i];
      A.gate(e.grade,me.combo,i);
      $('marks').children[i].className=e.grade;
      text('gateCount',pad(i+1)+' / 15');text('points',fmt(me.score));text('opoints',fmt(other));
      text('delta',diff(me.score-other));$('delta').style.color=me.score<other?'#ffb391':'var(--lime)';
    }
    if(me.tick===P.END)finish(now);
  }
  function finish(now){
    resetInputs();
    if(!hot||!me.trace.length){home();return;}
    const id=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    state=S.save({day,id,name,score:me.score,hits:me.hits,perfect:me.perfect,combo:me.best,trace:me.trace,splits:me.splits});
    const gap=me.score-rival.score;
    A.finish(gap>0);
    const deltas=me.events.map((e,i)=>e.points-rival.events[i].points);
    swing=deltas.reduce((idx,v,i)=>Math.abs(v)>=Math.abs(deltas[idx])?i:idx,0);
    text('headline',gap===0?'Dead heat':gap>0?opponent==='PACER'?'Pace beaten':'Duel won':opponent==='PACER'?'Flight logged':'Duel lost');
    text('placing',(state.rank?'Rank #'+state.rank+' today':'Flight '+state.runs)+'  /  '+course().name);
    text('pilotFinal',name+'   /   Score');text('total',fmt(me.score));
    text('versus','vs '+opponent);text('difference',diff(gap));$('difference').style.color=gap<0?'#ffb88c':'var(--lime)';
    $('breakdown').replaceChildren();
    for(const [title,value] of [['Gates',me.hits+'/15'],['Perfect',me.perfect],['Best streak',me.best]]){
      const d=document.createElement('div'),s=document.createElement('small'),v=document.createElement('strong');
      s.textContent=title;v.textContent=value;d.append(s,v);$('breakdown').append(d);
    }
    text('compare','YOU  /  '+opponent);
    const d=deltas[swing],e=me.events[swing],what=e.grade==='perfect'?'Dead center.':e.offset<0?'You flew high.':'You flew low.';
    text('insight','Gate '+pad(swing+1)+'  ·  '+what+' '+(d?'You '+(d<0?'lost ':'gained ')+fmt(Math.abs(d))+' points here.':'Both pilots matched every split.'));
    text('review','Replay gate '+pad(swing+1)+' at 0.5×');
    view('result');resultGuard=now+750;cutoff=now+16000;D.chart($('chart'),me,rival,gates,swing);
    feed();
  }
  function review(){
    if(mode!=='result')return;
    view('replay');replayStart=clock();text('replayTitle','Gate '+pad(swing+1)+'   /   '+me.events[swing].grade);
    A.menu();
  }
  function back(){view('result');cutoff=clock()+8500;D.chart($('chart'),me,rival,gates,swing);}
  function pause(){
    if(!['count','race'].includes(mode))return;
    resetInputs();resumeAt=me.tick;A.stop();view('paused');cutoff=clock()+20000;feed();
  }
  function resume(){
    if(mode!=='paused')return;
    A.unlock();countIn();
  }
  function frame(now){
    requestAnimationFrame(frame);
    if(mode==='live'){liveFrame(now);return;}
    if(mode==='home'){if(now-lastNudge>5000){lastNudge=now;if(S.day()!==day)home();}return;}
    if(['race','count'].includes(mode)&&prev>0&&now-prev>1500)pause();
    prev=now;
    if(mode==='count')animateCount(now);
    if(mode==='race'){
      advance(now);
      if(mode==='race'){
        A.frame(me.tick/P.HZ,me.y,me.v,me.down);displayRace(now);
      }
    }else if(mode==='replay'){
      const t=gates[swing].t-1.48+(now-replayStart)/2000;
      if(t>gates[swing].t+1.15)back();
      else D.render($('flight'),me,rival,gates,Math.round(t*P.HZ));
    }else if(['result','paused','board'].includes(mode)){
      if(now>=cutoff)home();
      else if(mode==='result')text('resetTime',(state.persistent?'':'Memory only  /  ')+'Your ghost races next  •  Home in '+Math.ceil((cutoff-now)/1000)+'s');
    }
  }
  // Spectator receives a fresh input prefix at 10 Hz. Interpolate playback
  // on its own RAF clock and re-simulate only when a new input edge arrives.
  let liveAt=-Infinity,liveMsg=null,cached='',liveRace=null,lastPoll=-Infinity;
  function idleWall(){
    day=S.day();state=S.read(day);gates=course().gates;liveMsg=null;cached='';
    text('liveCourse',course().name+'  /  '+state.runs+(state.runs===1?' flight':' flights'));
    rows($('wallRows'),state.best);
    const last=state.last;
    text('signal',last?'Last flight   /   Replay':'Exhibition   /   Pacer');
    text('liveHeading',last?last.name:'Set the pace');
    const a=last?P.replay(gates,last.trace):P.pacer(gates);
    liveRace={a,b:P.pacer(gates)};
    text('raceTicker',last?fmt(last.score)+' PTS   /   '+last.perfect+' PERFECT':'Hold to climb   /   Release to dive');
    text('liveCompare','15 gates. 30 seconds. Your flight sets the next challenge.');
  }
  function receive(m){
    if(m.type==='idle'){idleWall();return;}
    if(m.type!=='pilot'||!Array.isArray(m.trace)||!Array.isArray(m.ghost)||!Number.isInteger(m.tick)||m.tick<0||m.tick>P.END||typeof m.day!=='string')return;
    liveAt=clock();liveMsg=m;
    const key=JSON.stringify([m.day,m.name,m.trace,m.ghost]);
    if(key!==cached){
      cached=key;day=m.day;gates=course().gates;
      liveRace={a:P.replay(gates,m.trace),b:P.replay(gates,m.ghost)};
    }
    const {a,b}=liveRace,n=gates.filter(g=>g.t*P.HZ<=m.tick).length;
    const score=a.splits[n-1]||0,other=b.splits[n-1]||0;
    text('signal',m.mode==='result'?'Finish':m.mode==='paused'?'Paused':'Live race  /  '+(30-m.tick/P.HZ).toFixed(1)+' s');
    text('liveHeading',m.name+' vs '+m.opponent);
    text('raceTicker',fmt(score)+'  /  '+fmt(other)+'   •   '+diff(score-other));
    text('liveCompare','Gate '+pad(n)+' of 15   •   '+(score===other?'Neck and neck':(score>other?m.name:m.opponent)+' leads'));
    if(m.mode==='result'||m.mode==='count'){
      state=S.read(day);rows($('wallRows'),state.best);text('liveCourse',course().name+'  /  '+state.runs+(state.runs===1?' flight':' flights'));
    }
  }
  function liveFrame(now){
    if(liveMsg&&now-liveAt>(liveMsg.mode==='result'?16000:liveMsg.mode==='paused'?20000:2200))idleWall();
    if(!liveMsg&&now-lastPoll>2500){lastPoll=now;if(day!==S.day()||state.runs!==S.read(day).runs)idleWall();}
    const t=liveMsg?liveMsg.tick+(liveMsg.mode==='race'?Math.max(0,Math.min(15,Math.round((now-liveAt)*.12))):0):Math.floor(now*.12)%P.END;
    D.render($('raceView'),liveRace.a,liveRace.b,gates,Math.min(P.END,t));
  }
  function button(on){
    if(mode!=='count'&&mode!=='race')return;
    if(mode==='race')advance(clock());
    if(mode!=='count'&&mode!=='race')return;
    held=on;
    if(on)hot=true;
  }
  function begin(){
    A.unlock();prev=0;race();
  }
  function toggle(){
    A.unlock();muted=!muted;A.enable(!muted);if(!muted)A.menu();
    $('sound').querySelector('use').setAttribute('href',muted?'#mute':'#speaker');
    $('sound').setAttribute('aria-pressed',String(muted));$('sound').blur();
  }
  async function fullscreen(){
    try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}
    catch{text('memo','Fullscreen is unavailable in this browser.');setTimeout(()=>text('memo',''),2300);}
    $('fullscreen').blur();
  }
  $('spectate').addEventListener('click',()=>{ $('spectate').blur(); });
  $('fullscreen').onclick=fullscreen;$('sound').onclick=toggle;
  $('ranks').onclick=()=>{A.unlock();A.menu();board();};$('closeBoard').onclick=home;
  $('launch').onclick=()=>{if(mode==='home')begin();};
  $('pauseFlight').onclick=pause;$('resume').onclick=resume;$('abandon').onclick=home;
  $('again').onclick=begin;$('return').onclick=home;$('review').onclick=review;$('backResult').onclick=back;
  window.addEventListener('keydown',e=>{
    if(e.repeat||e.ctrlKey||e.metaKey||e.altKey)return;
    if(e.code==='KeyF'){fullscreen();return;}
    if(mode==='live')return;
    if(e.code==='KeyM'){toggle();return;}
    if(e.code==='KeyL'&&mode==='home'){board();return;}
    if(e.code==='Escape'||e.code==='KeyP'){
      if(mode==='paused')resume();else if(mode==='replay')back();
      else if(mode==='board'||mode==='result')home();else pause();
      return;
    }
    if(e.code!=='Space'&&e.code!=='ArrowUp'&&e.code!=='Enter')return;
    if(e.target.closest('button,a')&&(e.code==='Space'||e.code==='Enter'))return;
    e.preventDefault();
    if(mode==='result'&&clock()<resultGuard)return;
    if(mode==='home'||mode==='result'){begin();keyHeld=true;held=true;return;}
    if(mode==='board'){home();return;}
    if(mode==='paused'){resume();return;}
    if(mode==='replay'){back();return;}
    keyHeld=true;button(true);
  });
  window.addEventListener('keyup',e=>{
    if(!['Space','ArrowUp','Enter'].includes(e.code))return;
    keyHeld=false;button(pointer!==null);
  });
  $app.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0||e.target.closest('button:not(#launch),a'))return;
    if(mode==='home'&&(e.target.closest('#home'))){begin();pointer=e.pointerId;$app.setPointerCapture(pointer);held=true;return;}
    if(!['count','race'].includes(mode))return;
    e.preventDefault();pointer=e.pointerId;$app.setPointerCapture(pointer);button(true);
  });
  function release(e){if(pointer===e.pointerId){pointer=null;button(keyHeld);}}
  for(const event of ['pointerup','pointercancel','lostpointercapture'])$app.addEventListener(event,release);
  $app.addEventListener('contextmenu',e=>{if(mode==='race'||mode==='count')e.preventDefault();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
  addEventListener('blur',pause);
  addEventListener('resize',()=>{if(mode==='result')D.chart($('chart'),me,rival,gates,swing);});
  if(!document.fullscreenEnabled)$('fullscreen').hidden=true;
  if(new URLSearchParams(location.search).get('screen')==='live'){
    view('live');idleWall();S.listen(receive);S.send({type:'hello'});
  }else{
    home();S.listen(m=>{if(m.type==='hello'&&me)feed();});
  }
  requestAnimationFrame(frame);
  if('serviceWorker' in navigator&&/^https?:/.test(location.protocol))navigator.serviceWorker.register('./offline.js').catch(()=>{});
})();
