// Vector foreground, parallax islands, procedural exhaust and flight records.
(function(){
  'use strict';
  const sky=new Image();sky.src='assets/sky.png';
  const lime='#dcff55',ink='#00283b',ice='#8bf8ff',white='#fffef5',red='#ff5024';
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const {clamp,HZ}=WakePhysics;
  const mod=(v,m)=>((v%m)+m)%m;
  function prepare(canvas,dpr=1.7){
    const box=canvas.getBoundingClientRect(), ratio=Math.min(dpr,devicePixelRatio||1);
    let W=Math.round(box.width*ratio),H=Math.round(box.height*ratio);
    if(W<=0||H<=0)return;
    if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H;}
    const ctx=canvas.getContext('2d',{alpha:false});
    ctx.setTransform(ratio,0,0,ratio,0,0);
    return {c:ctx,w:box.width,h:box.height};
  }
  function poly(c,pts,fill,stroke,width=1){
    c.beginPath();c.moveTo(pts[0],pts[1]);
    for(let i=2;i<pts.length;i+=2)c.lineTo(pts[i],pts[i+1]);
    c.closePath();c.fillStyle=fill;c.fill();
    if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke();}
  }
  function sea(c,w,h,t){
    c.fillStyle='#207fb0';c.fillRect(0,0,w,h);
    if(sky.naturalWidth){
      const width=Math.max(w*1.14,h*sky.naturalWidth/sky.naturalHeight),height=width*sky.naturalHeight/sky.naturalWidth;
      c.drawImage(sky,-(width-w)*(.2+.62*t/30),(h-height)*.62,width,height);
    }
    // Two near-field ridges pass at different speeds.
    for(let j=0;j<2;j++){
      const speed=h*(j?.33:.15), span=h*(j?1.45:1.08);
      for(let i=-1;i<=Math.ceil(w/span)+1;i++){
        const x=i*span-mod(speed*t,span);
        c.save();c.translate(x,h);c.scale(span,h*(j?.145:.185));
        poly(c,[0,.02,.02,-.14,.1,-.2,.125,-.37,.19,-.39,.21,-.67,.29,-.76,.35,-.67,.37,-.44,.45,-.3,.5,-.12,.62,-.09,.68,.02],j?'#024356':'#17647d');
        poly(c,[.29,-.76,.35,-.67,.37,-.44,.45,-.3,.5,-.12,.32,-.25,.34,-.32,.28,-.46],j?'#16777d':'#31889b');
        c.restore();
      }
    }
    if(reduced)return;
    c.save();c.fillStyle='white';
    for(let i=0;i<48;i++){
      const px=mod(i*i*37.734-t*(w*(.24+.07*(i%11))),w+130)-100;
      const py=mod(i*65.109,100)*h*.01;
      c.globalAlpha=i%3===0?.42:.19;
      c.fillRect(px,py,Math.min(w,h)*(.017+.013*(i%7)),i%4===0?1.7:.8);
    }
    c.restore();
  }
  function jet(c,x,y,v,s,t,ghost){
    c.save();c.translate(x,y);c.rotate(v*.64);c.scale(s,s);c.lineJoin='round';
    const f=ghost?'#22def6':red,light=ghost?'#cfffff':white,shade=ghost?'#017eac':'#76302d';
    if(ghost)c.globalAlpha=.82;
    const cone=28+Math.sin(71*t)*6+Math.sin(13*t)*4;
    const flame=c.createLinearGradient(-45-cone,0,-40,0);
    flame.addColorStop(0,ghost?'#93ffff00':'#ff620000');flame.addColorStop(.7,ghost?'#3ddcff':'#ff9925');flame.addColorStop(1,'white');
    poly(c,[-42,-6,-45-cone,0,-42,7],flame);
    poly(c,[-42,-3,-55,0,-42,4],'#fff4b5');
    // Tailplane, fin, fuselage, canopy and swept starboard wing.
    poly(c,[-22,-5,-39,-35,-29,-35,-2,-8],light,ink,2.2);
    poly(c,[-38,-34,-29,-34,-17,-21,-31,-21],f);
    poly(c,[-42,1,-57,-13,-46,-14,-27,-4],f,ink,2);
    poly(c,[-45,-7,-35,-8,-34,8,-45,7],ink);
    poly(c,[-40,-9,5,-11,23,-8,59,2,42,7,-4,13,-36,9,-44,4],light,ink,2.7);
    poly(c,[-40,2,54,2,39,7,-9,13,-37,8],shade);
    poly(c,[11,-8,25,-7,57,2,31,5,20,3],f);
    poly(c,[-13,-10,-2,-17,10,-16,25,-7,12,-4,-4,-6],ink,ink,1.5);
    poly(c,[-7,-11,0,-15,10,-14,19,-9,6,-11],ice);
    poly(c,[-37,-9,-14,-6,-38,1],f);
    poly(c,[5,-2,-29,27,-44,26,-24,1],light,ink,2);
    poly(c,[-38,19,-19,16,-30,26,-43,25],f);
    poly(c,[-30,8,-9,1,-26,3],ink);
    c.restore();
  }
  function ribbon(c,a,tick,x,Y,speed,s,ghost=false){
    c.save();
    const end=tick,start=Math.max(0,end-Math.ceil((x+20)*HZ/speed));
    const trail=c.createLinearGradient(0,0,x,0);
    trail.addColorStop(0,ghost?'#112f5700':'#ffffff00');trail.addColorStop(1,ghost?ice:'#fffbed');
    c.beginPath();
    for(let i=start;i<=end;i+=2)c.lineTo(x-(tick-i)*speed/HZ,Y(a.path[i]));
    c.lineCap='round';c.lineJoin='round';
    if(ghost)c.setLineDash([9*s,8*s]);
    c.strokeStyle=ghost?'#095e92a8':'#e6481ab0';c.lineWidth=(ghost?9:15)*s;c.stroke();
    c.strokeStyle=trail;c.lineWidth=(ghost?4:6)*s;c.stroke();c.restore();
  }
  function label(c,x,y,text,color,size){
    c.save();c.font='800 '+size+'px Barlow, sans-serif';c.textAlign='center';c.textBaseline='middle';
    const ww=c.measureText(text).width+size*1.35;
    c.fillStyle=ink;c.fillRect(x-ww/2,y-size*.85,ww,size*1.7);
    c.fillStyle=color;c.fillText(text,x,y);c.restore();
  }
  function hoop(c,x,y,r,i,active,past,t){
    c.save();c.translate(x,y);
    const rx=r*.33;
    let color=past?(past.points?lime:'#ff7955'):active?lime:white;
    if(!active&&!past)c.globalAlpha=.84;
    c.beginPath();c.ellipse(0,0,rx,r+.05*r,0,0,Math.PI*2);
    c.fillStyle=past?'#082b4d19':active?'#20391840':'#16518844';c.fill();
    c.lineWidth=clamp(r*.2,6,21);c.strokeStyle=ink;c.stroke();
    c.lineWidth=clamp(r*.121,3,12);c.strokeStyle=color;c.stroke();
    c.setLineDash([r*.12,r*.84]);c.lineDashOffset=r*.07;c.strokeStyle=ink;c.stroke();c.setLineDash([]);
    if(!past){
      const d=r*.18;
      c.fillStyle=active?'#deff5555':'#cefffe40';c.fillRect(-rx,-r*.304,rx*2,r*.608);
      poly(c,[-d,0,0,-d,d,0,0,d],color,ink,Math.max(2,r*.05));
      if(active){
        const q=rx+r*(.24+.04*Math.sin(t*8));
        for(let z of [-1,1])poly(c,[z*q,0,z*(q+r*.22),-.15*r,z*(q+r*.22),.15*r],lime,ink,r*.036);
      }
      label(c,0,-r*1.42,String(i+1).padStart(2,'0'),color,clamp(.21*r,11,31));
    }
    c.restore();
  }
  function feedback(c,x,y,r,event,age){
    const f=age/.86;
    if(f>1)return;
    const b=event.grade==='perfect',miss=event.grade==='miss';
    c.save();c.globalAlpha=Math.min(1,(1-f)*4);
    if(!miss&&!reduced){
      for(let i=0;i<16;i++){
        let angle=i*2.39996,d=(.3+(i%5)*.25)*r*(1+f*1.6);
        c.save();c.translate(x+Math.cos(angle)*d,y+Math.sin(angle)*d);c.rotate(angle);
        c.fillStyle=i%2?'white':lime;c.fillRect(-r*.13,0,r*.26,r*.055);c.restore();
      }
    }
    const txt=miss?(event.offset>0?'TOO LOW':'TOO HIGH'):(b?'PERFECT':'GATE')+'  +'+event.points;
    const yy=y+(y<r*3.1?1:-1)*r*(.95+.2*f);
    c.font=clamp(.4*r,16,60)+'px Race, sans-serif';c.textAlign='center';
    c.lineJoin='round';c.lineWidth=5;c.strokeStyle=ink;c.strokeText(txt,x,yy);
    c.fillStyle=miss?'#ff9874':b?lime:white;c.fillText(txt,x,yy);c.restore();
  }
  function render(canvas,a,b,gates,tick,showLabels=false){
    const dim=prepare(canvas);
    if(!dim)return;
    const {c,w,h}=dim,t=tick/HZ, tall=w/h<.96;
    const H=h*(tall?.69:.81),s=clamp(Math.min(H/620,w/940),.56,2.6);
    const px=w*(tall?.235:.257),Y=v=>(h-H)/2+H*v,speed=w*(tall?.247:.226);
    sea(c,w,h,t);
    const r=H*.115;
    const X=time=>px+speed*(time-t);
    const next=gates.findIndex(g=>g.t>t);
    if(next>=0){
      const g=gates[next],gx=X(g.t);
      c.save();c.lineWidth=2*s;c.strokeStyle='#08374f80';c.setLineDash([5*s,7*s]);
      c.beginPath();c.moveTo(px,Y(g.y));c.lineTo(gx-r*.52,Y(g.y));c.stroke();c.restore();
    }
    for(let i=gates.length-1;i>=0;i--){
      const g=gates[i],x=X(g.t);
      if(x< -r||x>w+r)continue;
      hoop(c,x,Y(g.y),r,i,i===next,t>=g.t?a.events[i]:null,t);
    }
    if(t>26){
      const x=X(30);
      for(let i=0;i<40;i++)for(let j=0;j<2;j++){
        const sz=h/40;c.fillStyle=(i+j)%2?'#00182fc0':'#ffffffe0';c.fillRect(x+sz*j,i*sz,sz+.5,sz+.5);
      }
      label(c,x+h/40,h*.37,'FINISH',white,clamp(h*.026,12,40));
    }
    const y=Y(a.path[tick]),other=Y(b.path[tick]);
    const velocity=plane=>clamp((plane.path[tick]-plane.path[Math.max(0,tick-3)])*40,-.5,.5);
    ribbon(c,b,tick,px,Y,speed,s,true);
    ribbon(c,a,tick,px,Y,speed,s);
    jet(c,px,other,velocity(b),s*.8,t,true);
    if(Math.abs(other-y)>64*s)label(c,px-20*s,other+(other>y?38:-43)*s,'RIVAL',ice,Math.max(10,12*s));
    jet(c,px,y,velocity(a),s,t,false);
    c.beginPath();c.arc(px,y,4*s,0,Math.PI*2);c.fillStyle=lime;c.fill();c.lineWidth=1.8*s;c.strokeStyle=ink;c.stroke();
    if(showLabels)label(c,px,y-56*s,'YOU',lime,Math.max(13,16*s));
    const e=a.events.findLast(ev=>ev.tick<=tick);
    if(e)feedback(c,Math.max(px*.63,87*s),y,Math.min(r,w*.118),e,(tick-e.tick)/HZ);
  }
  function chart(canvas,a,b,gates,idx){
    const dims=prepare(canvas);if(!dims)return;
    const {c,w,h}=dims;
    c.fillStyle='#001929';c.fillRect(0,0,w,h);
    const x=t=>t/30*w, y=z=>z*h*.78+h*.018;
    const band=w*.049;
    c.fillStyle='#ffffff16';c.fillRect(x(gates[idx].t)-band/2,0,band,h);
    for(let i=0;i<gates.length;i++){
      const g=gates[i],cx=x(g.t);
      c.fillStyle='#97c9db33';c.fillRect(cx,0,1,h*.82);
      c.fillStyle='#acdeea70';c.fillRect(cx-2,y(g.y-.115),4,.23*h*.78);
      const grade=a.events[i].grade;
      c.fillStyle=grade==='perfect'?lime:grade==='miss'?red:white;c.fillRect(cx-band*.43,h*.87,band*.86,h*.042);
    }
    for(const track of [b,a]){
      c.beginPath();for(let i=0;i<=track.tick;i+=4)c.lineTo(x(i/HZ),y(track.path[i]));
      c.setLineDash(track===b?[4,4]:[]);c.strokeStyle=track===b?ice:lime;c.lineWidth=track===b?1.7:2.5;c.stroke();
    }
  }
  window.WakeDraw={render,chart};
})();
