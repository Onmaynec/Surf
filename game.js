(() => {
  'use strict';
  const canvas = document.querySelector('#game');
  const ctx = canvas.getContext('2d');
  const $ = (s) => document.querySelector(s);
  const ui = {score:$('#score'),best:$('#best'),final:$('#finalScore'),start:$('#startOverlay'),pause:$('#pauseOverlay'),over:$('#gameOverOverlay')};
  const keys = new Set();
  const state = {running:false,paused:false,last:0,time:0,score:0,speed:260,spawn:0,starSpawn:0,sound:true,best:Number(localStorage.getItem('surf-best')||0),pointerX:null};
  const player = {x:0,y:0,w:38,h:58,vx:0,tilt:0};
  let obstacles=[],stars=[],foam=[];
  ui.best.textContent=state.best;

  function resize(){
    const r=canvas.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2);
    canvas.width=Math.round(r.width*dpr); canvas.height=Math.round(r.height*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0); player.y=r.height-105;
    if(!state.running) player.x=r.width/2;
  }
  new ResizeObserver(resize).observe(canvas);

  function reset(){
    const r=canvas.getBoundingClientRect();
    Object.assign(state,{running:true,paused:false,last:performance.now(),time:0,score:0,speed:260,spawn:0,starSpawn:0});
    Object.assign(player,{x:r.width/2,y:r.height-105,vx:0,tilt:0}); obstacles=[];stars=[];foam=[];ui.score.textContent='0';
    ui.start.classList.add('hidden');ui.pause.classList.add('hidden');ui.over.classList.add('hidden');
    requestAnimationFrame(loop);
  }
  function togglePause(force){
    if(!state.running)return; state.paused=force??!state.paused; ui.pause.classList.toggle('hidden',!state.paused); state.last=performance.now();
    if(!state.paused)requestAnimationFrame(loop);
  }
  function end(){
    state.running=false; state.best=Math.max(state.best,Math.floor(state.score));localStorage.setItem('surf-best',state.best);ui.best.textContent=state.best;ui.final.textContent=Math.floor(state.score);ui.over.classList.remove('hidden');beep(110,.22);
  }
  function beep(freq=440,d=.05){
    if(!state.sound)return; try{const a=new (window.AudioContext||window.webkitAudioContext)(),o=a.createOscillator(),g=a.createGain();o.frequency.value=freq;g.gain.setValueAtTime(.035,a.currentTime);g.gain.exponentialRampToValueAtTime(.001,a.currentTime+d);o.connect(g).connect(a.destination);o.start();o.stop(a.currentTime+d)}catch{}
  }
  function spawnObstacle(){
    const r=canvas.getBoundingClientRect(),types=['rock','buoy','kraken'];const type=types[Math.floor(Math.random()*types.length)];const size=type==='kraken'?50:36;
    obstacles.push({x:30+Math.random()*(r.width-60),y:-70,w:size,h:size,type,phase:Math.random()*6.28});
  }
  function spawnStar(){const r=canvas.getBoundingClientRect();stars.push({x:25+Math.random()*(r.width-50),y:-30,r:12,spin:0})}
  function hit(a,b,pad=7){return Math.abs(a.x-b.x)<(a.w+b.w)/2-pad&&Math.abs(a.y-b.y)<(a.h+b.h)/2-pad}
  function update(dt){
    const r=canvas.getBoundingClientRect();state.time+=dt;state.speed=Math.min(560,260+state.time*8);state.score+=dt*(state.speed/45);ui.score.textContent=Math.floor(state.score);
    let dir=(keys.has('ArrowLeft')||keys.has('KeyA')?-1:0)+(keys.has('ArrowRight')||keys.has('KeyD')?1:0);
    if(state.pointerX!==null)dir=Math.max(-1,Math.min(1,(state.pointerX-player.x)/70));
    player.vx+=(dir*880-player.vx*5.5)*dt;player.x+=player.vx*dt;player.x=Math.max(25,Math.min(r.width-25,player.x));player.tilt+=(dir*.45-player.tilt)*Math.min(1,dt*8);
    state.spawn-=dt;if(state.spawn<=0){spawnObstacle();state.spawn=Math.max(.34,1.05-state.time*.012)+Math.random()*.35}
    state.starSpawn-=dt;if(state.starSpawn<=0){spawnStar();state.starSpawn=1.8+Math.random()*2.4}
    obstacles.forEach(o=>{o.y+=state.speed*dt;o.phase+=dt*3});stars.forEach(s=>{s.y+=state.speed*.78*dt;s.spin+=dt*4});
    obstacles=obstacles.filter(o=>o.y<r.height+90);stars=stars.filter(s=>s.y<r.height+50);
    for(const o of obstacles){if(hit(player,o)){end();return}}
    stars=stars.filter(s=>{if(Math.hypot(s.x-player.x,s.y-player.y)<30){state.score+=100;beep(760,.06);return false}return true});
    foam.push({x:player.x+(Math.random()-.5)*16,y:player.y+29,r:2+Math.random()*5,a:.75});foam.forEach(f=>{f.y+=80*dt;f.r+=8*dt;f.a-=1.4*dt});foam=foam.filter(f=>f.a>0);
  }
  function drawWater(w,h,t){
    const g=ctx.createLinearGradient(0,0,0,h);g.addColorStop(0,'#48c6d9');g.addColorStop(.45,'#168fb8');g.addColorStop(1,'#075a88');ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
    ctx.lineWidth=2;for(let y=-30;y<h+40;y+=46){ctx.beginPath();for(let x=-20;x<w+30;x+=24){const yy=y+Math.sin(x*.025+t*1.7+y*.02)*7; x===-20?ctx.moveTo(x,yy):ctx.lineTo(x,yy)}ctx.strokeStyle='rgba(255,255,255,.12)';ctx.stroke()}
    const sun=ctx.createRadialGradient(w*.78,h*.15,0,w*.78,h*.15,w*.45);sun.addColorStop(0,'rgba(255,244,176,.18)');sun.addColorStop(1,'rgba(255,255,255,0)');ctx.fillStyle=sun;ctx.fillRect(0,0,w,h)
  }
  function drawStar(s){ctx.save();ctx.translate(s.x,s.y);ctx.rotate(s.spin);ctx.fillStyle='#ffe56b';ctx.shadowColor='#fff2a8';ctx.shadowBlur=14;ctx.beginPath();for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,r=i%2?5:12;ctx.lineTo(Math.cos(a)*r,Math.sin(a)*r)}ctx.closePath();ctx.fill();ctx.restore()}
  function drawObstacle(o){ctx.save();ctx.translate(o.x,o.y+Math.sin(o.phase)*3);ctx.textAlign='center';ctx.textBaseline='middle';ctx.font=`${o.w}px system-ui`;ctx.fillText(o.type==='rock'?'🪨':o.type==='buoy'?'🛟':'🐙',0,0);ctx.restore()}
  function drawPlayer(){ctx.save();ctx.translate(player.x,player.y);ctx.rotate(player.tilt);ctx.shadowColor='rgba(0,0,0,.25)';ctx.shadowBlur=10;ctx.fillStyle='#f4fbff';ctx.beginPath();ctx.ellipse(0,11,15,34,0,0,Math.PI*2);ctx.fill();ctx.fillStyle='#ffcb57';ctx.beginPath();ctx.arc(0,-8,12,0,Math.PI*2);ctx.fill();ctx.font='24px system-ui';ctx.textAlign='center';ctx.fillText('🏄',0,-7);ctx.restore()}
  function render(){const r=canvas.getBoundingClientRect();drawWater(r.width,r.height,state.time);stars.forEach(drawStar);obstacles.forEach(drawObstacle);foam.forEach(f=>{ctx.fillStyle=`rgba(255,255,255,${f.a})`;ctx.beginPath();ctx.arc(f.x,f.y,f.r,0,Math.PI*2);ctx.fill()});drawPlayer()}
  function loop(now){if(!state.running||state.paused)return;const dt=Math.min(.032,(now-state.last)/1000||0);state.last=now;update(dt);render();if(state.running)requestAnimationFrame(loop)}
  function setPointer(e){const r=canvas.getBoundingClientRect();state.pointerX=e.clientX-r.left}
  canvas.addEventListener('pointerdown',e=>{canvas.setPointerCapture(e.pointerId);setPointer(e)});canvas.addEventListener('pointermove',e=>{if(canvas.hasPointerCapture(e.pointerId))setPointer(e)});canvas.addEventListener('pointerup',()=>state.pointerX=null);canvas.addEventListener('pointercancel',()=>state.pointerX=null);
  addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight','Space'].includes(e.code))e.preventDefault();keys.add(e.code);if((e.code==='KeyP'||e.code==='Escape')&&!e.repeat)togglePause();if(e.code==='Space'&&!state.running)reset()});addEventListener('keyup',e=>keys.delete(e.code));
  const hold=(el,code)=>{el.addEventListener('pointerdown',e=>{e.preventDefault();keys.add(code)});['pointerup','pointercancel','pointerleave'].forEach(n=>el.addEventListener(n,()=>keys.delete(code)))};hold($('#leftButton'),'ArrowLeft');hold($('#rightButton'),'ArrowRight');
  $('#startButton').onclick=reset;$('#restartButton').onclick=reset;$('#resumeButton').onclick=()=>togglePause(false);$('#pauseButton').onclick=()=>togglePause();$('#soundButton').onclick=e=>{state.sound=!state.sound;e.currentTarget.textContent=state.sound?'🔊':'🔇';e.currentTarget.setAttribute('aria-label',state.sound?'Выключить звук':'Включить звук')};
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&state.running&&!state.paused)togglePause(true)});resize();render();
})();
