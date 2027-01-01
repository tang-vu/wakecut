/* The race clock is an integer. Only input edges get recorded. Replay, practice
   pace, score calculation and the live pilot all go through the same step. */
(function (root) {
  'use strict';
  const HZ=120, END=30*HZ, K=1-Math.exp(-1/(HZ*.16));
  const clamp=(z,lo,hi)=>Math.max(lo,Math.min(hi,z));
  function aircraft(){
    return {tick:0,y:.5,v:0,down:false,score:0,hits:0,perfect:0,combo:0,best:0,
      trace:[],splits:[], path:new Float32Array(END+1).fill(.5),events:[]};
  }
  function step(a,down,gates){
    if(a.tick>=END) return;
    if(a.down!==down) a.trace.push(a.tick);
    a.down=down;
    a.v+=((down?-.5:.5)-a.v)*K;
    a.y+=a.v/HZ;
    if(a.y<.08||a.y>.92) {a.y=clamp(a.y,.08,.92);a.v=0;}
    a.tick++;
    a.path[a.tick]=a.y;
    const i=a.events.length, gate=gates[i];
    if(!gate||a.tick!==Math.round(gate.t*HZ)) return;
    const offset=a.y-gate.y, d=Math.abs(offset);
    const grade=d<=.035?'perfect':d<=.115?'hit':'miss';
    const points=grade==='perfect'?1000:grade==='hit'?Math.round(300+600*(.115-d)/.080):0;
    a.hits+=Number(points>0);
    a.perfect+=Number(grade==='perfect');
    a.combo=points>0?a.combo+1:0;
    a.best=Math.max(a.best,a.combo);
    a.score+=points;
    a.splits.push(a.score);
    const event={tick:a.tick,grade,points,offset};
    a.events.push(event);
    return event;
  }
  function fly(gates,control){
    const a=aircraft();
    while(a.tick<END) step(a,control(a),gates);
    return a;
  }
  function replay(gates,trace){
    let i=0,down=false;
    return fly(gates,({tick})=>{while(i<trace.length&&trace[i]===tick){down=!down;i++;}return down;});
  }
  // First visitor only. This visibly labelled pace plane is never ranked.
  function pacer(gates){
    let held=false;
    return fly(gates,a=>{
      if(a.tick%36===0){
        const t=a.tick/HZ+.3,i=gates.findIndex(g=>g.t>t);
        const g=gates[i]||gates[gates.length-1],p=gates[i-1]||{t:0,y:.5};
        const target=p.y+(g.y-p.y)*clamp((t-p.t)/(g.t-p.t),0,1)+.046*Math.sin(2.4*t+.2);
        held=a.y+a.v*.16>target;
      }
      return held;
    });
  }
  root.WakePhysics={HZ,END,aircraft,step,fly,replay,pacer,clamp};
})(typeof window==='object'?window:globalThis);
