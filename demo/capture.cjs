// Scripted demonstration using the public controls and the actual fixed-step game.
// Only the demo browser profile sees these input tracks. No data is shipped to the live board.
'use strict';
const {chromium}=require('playwright'), fs=require('node:fs'),path=require('node:path'),pilots=require('./pilots.json');
const url=process.env.BASE_URL||'http://127.0.0.1:8819/', out=process.env.FRAMES||'/tmp/capture';
const preview=!!process.env.PREVIEW, fps=30;
fs.mkdirSync(out,{recursive:true});
async function main(){
 const b=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
 const c=await b.newContext({viewport:{width:1280,height:720},timezoneId:'Asia/Ho_Chi_Minh'});
 await c.addInitScript(()=>{
   // Repeat the Friday event configuration on any recording date.
   const RealDate=Date;
   window.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[Date.UTC(2027,0,1,9)]));}};
   const queue=[];let now=0;
   window.requestAnimationFrame=fn=>queue.push(fn);
   Object.defineProperty(performance,'now',{value:()=>now});
   window.drawUntil=t=>{now=t;for(const fn of queue.splice(0))fn(now);};
 });
 const game=await c.newPage(),wall=await c.newPage();
 const errors=[];
 for(const page of [game,wall])page.on('pageerror',e=>errors.push(String(e)));
 await Promise.all([wall.goto(url+'?screen=live'),game.goto(url)]);
 for(const page of [game,wall])await page.evaluate(()=>document.fonts.ready);
 await game.evaluate(async (inputs)=>{
   const S=WakeStore,day=S.day(),gates=WAKE_COURSES[S.courseIndex(day)].gates;
   if(WAKE_COURSES[S.courseIndex(day)].name!=='Sunbreak')throw Error('Wrong course');
   const calls=['FOX','MANTA','ACE','HAWK','NOVA','SWIFT'];
   inputs.slice(0,6).forEach((trace,i)=>{
     const a=WakePhysics.replay(gates,trace);
     S.save({id:'demo'+i,name:calls[i]+' 00'+(i+1),day,score:a.score,hits:a.hits,perfect:a.perfect,combo:a.best,trace,splits:a.splits});
   });
 },pilots);
 await game.reload();await game.evaluate(()=>document.fonts.ready);
 await game.evaluate(inputs=>{
   const tracks=[inputs[6],inputs[7]];
   let flight=0,origin=0,index=0,last=0;
   window.launchDemo=(number,start)=>{
     document.getElementById(number?'again':'launch').click();
     flight=number;origin=start;index=0;last=start;
   };
   window.seekDemo=(t)=>{
     const goal=origin+2400+t*1000,seq=tracks[flight];
     const jump=at=>{while(last+300<at){last+=300;drawUntil(last);}last=at;drawUntil(at);};
     while(index<seq.length&&seq[index]/120<=t+1e-7){
       const at=origin+2400+seq[index]*1000/120+.0001;
       jump(at);
       document.body.dispatchEvent(new KeyboardEvent(index%2===0?'keydown':'keyup',{bubbles:true,code:'Space'}));index++;
     }
     jump(Math.max(last,goal+.0001));
   };
   window.drawUntil(0);
 },pilots);
 const screenshot=async (p,key)=>p.screenshot({path:path.join(out,key+'.jpg'),type:'jpeg',quality:92,timeout:8000});
 const batch=async (prefix,page,dur,step,samples)=>{
   const count=Math.round(dur*fps);
   for(let i=0;i<count;i++){
     await step(i/fps);
     if(preview&&!samples.includes(i))continue;
     await screenshot(page,prefix+String(i).padStart(4,'0'));
   }
   console.log(prefix,count,Date.now(),errors.slice(0,2));
 };
 await screenshot(game,'cover');
 await game.evaluate(()=>launchDemo(0,0));
 await batch('a',game,16.4,t=>game.evaluate(t=>seekDemo(t-2.4),t),[7,92,155,211,256,427,488]);
 await batch('b',game,1.9,t=>game.evaluate(t=>seekDemo(22.4+t),t),[1,26]);
 await batch('c',wall,4.6,async t=>{
   await game.evaluate(t=>seekDemo(24.3+t),t);await wall.evaluate(t=>drawUntil(t*1000),t);
 },[1,23,64,123]);
 await batch('d',game,1.2,t=>game.evaluate(t=>seekDemo(28.9+t),t),[12,35]);
 console.log('final actual',await game.evaluate(()=>WakeStore.read().last?.score));
 await screenshot(game,'finish');await game.evaluate(()=>document.getElementById('review').click());
 await batch('e',game,5.2,t=>game.evaluate(t=>drawUntil(32500.001+t*1000),t),[35,99]);
 await game.evaluate(()=>{drawUntil(37800.01);launchDemo(1,37800.01)});
 await batch('f',game,7.6,t=>game.evaluate(t=>seekDemo(t-2.4),t),[10,155,208]);
 await game.evaluate(()=>{document.getElementById('pauseFlight').click();document.getElementById('abandon').click();document.getElementById('ranks').click()});
 await screenshot(game,'scores');
 if(preview){
   await wall.setViewportSize({width:390,height:844});await wall.evaluate(()=>drawUntil(4900));await screenshot(wall,'mobile-wall');
 }
 await b.close();if(errors.length)throw Error(errors.slice(0,5).join(' '));
}
main().catch(err=>{console.error(err);process.exit(1)});
