'use strict';
(()=>{
 const music=document.querySelector('main'), panel=$('lights'), native=window.Hue;
 let rooms={}, scenes={}, id=store.hueRoom, busy='', last=now(), start, sliding=false, offline=false;
 const presets=['Sunset','Relax','Read','Energize','Nightlight','Concentrate'];
 if(!native){
   ['Living Room','Bedroom','Kitchen','Downstairs'].forEach((name,i)=>{
     rooms[i]={type:i===3?"Zone":"Room",name,state:{any_on:i!==1},action:{bri:165,scene:i+'-0'}};
     presets.forEach((name,j)=>scenes[i+'-'+j]={name,group:String(i),base:[165,95,200,254,8,225][j],
       tint:[{xy:[.58,.37]},{colormode:'ct',ct:454},{colormode:'ct',ct:300},{xy:[.19,.2]},{xy:[.4,.16]},{colormode:'ct',ct:210}][j]});
     rooms[i].base=165;
   });
 }
function palette(a){
 let rgb;
 if(a.colormode==='ct'&&a.ct){
  const t=10000/a.ct;
  rgb=[t<=66?255:329.7*Math.pow(t-60,-.133),t<=66?99.47*Math.log(t)-161:288*Math.pow(t-60,-.0755),t>=66?255:t<=19?0:138.5*Math.log(t-10)-305];
 }else if(a.colormode==='hs'&&a.hue!=null){
  const h=a.hue*6/65535;
  rgb=[0,4,2].map(i=>255*(1-a.sat/254*(1-Math.max(0,Math.min(1,Math.abs((i+h)%6-3)-1)))));
 }else if(a.xy?.[1]>0){
  const [x,y]=a.xy,z=1-x-y;
  const c=[1.656*x-.355*y-.255*z,-.707*x+1.655*y+.036*z,.052*x-.121*y+1.012*z];
  rgb=c.map(v=>255*Math.pow(Math.max(0,v)/Math.max(.001,...c),1/2.2));
 }
 if(!rgb||!rgb.every(Number.isFinite))return ['#ffb479','#773e54'];
 return [[.74,66],[.37,15]].map(([m,b])=>'rgb('+rgb.map(v=>Math.round(Math.min(255,Math.max(0,v))*m+b)).join(',')+')');
}
function visible(groups,hidden){
 return Object.fromEntries(Object.entries(groups).filter(([k,r])=>['Room','Zone'].includes(r.type)&&!hidden.includes(k)))
}
 const cloud=window.HueCloud;
 const remote=()=>!!cloud&&$('mode').value==='cloud';
 $('method').hidden=!cloud;
 $('mode').value=cloud&&store.mode==='cloud'?'cloud':'local';
 const paired=()=>remote()?(cloud.connected()?'Hue Cloud':''):native&&native.address();
 let refreshAt=0;
 function modeUI(){
   $('remote').hidden=!remote();
   $('setup').hidden=!native||remote();
   $('mode').disabled=!!busy;
   $('disconnect').hidden=!remote()||!cloud.connected();
   $('signin').disabled=$('disconnect').disabled=!!busy;
 }
 let allGroups=rooms, bulbs={};
 function representative(r){
   if(r?.tint)return r.tint;
   const lit=(r?.lights||[]).map(k=>bulbs[k]?.state).filter(b=>b?.on&&b.reachable!==false&&b.colormode);
   return lit.sort((a,b)=>(b.bri||1)-(a.bri||1))[0]||r?.action||{};
 }
 const list=document.createElement('details');
 $('setup').after(list);
 function filterGroups(){
   const pref=remote()?'cloudHidden':'localHidden';
   const hidden=JSON.parse(store[pref]||'[]');
   rooms=visible(allGroups,hidden);
   const label=document.createElement('summary');
   label.textContent='Rooms and zones · '+Object.keys(rooms).length+' shown';
   list.replaceChildren(label);
   for(const [k,r] of Object.entries(visible(allGroups,[]))){
     const row=document.createElement('label'),box=document.createElement('input');
     box.type='checkbox';box.checked=!hidden.includes(k);
     box.onchange=()=>{
       store[pref]=JSON.stringify(box.checked?hidden.filter(v=>v!==k):hidden.concat(k));
       filterGroups();draw()
     };
     row.append(box,' '+r.name+' · '+r.type);list.append(row)
   }
 }
 $('mode').onchange=()=>{
   held.clear();clearTimeout(refreshTimer);
   store.mode=$('mode').value; allGroups={};filterGroups();scenes={};offline=false;
   $('picker').hidden=true;draw();read(true);
 };
 $('signin').onclick=()=>{ $('cloudStatus').textContent='Complete sign-in in your browser.';cloud.login() };
 $('disconnect').onclick=()=>send('forget');
 window.cloudReply=(error,data)=>{
   if(!remote())return;
   if(!busy){
     allGroups={};filterGroups();scenes={};busy='pairCloud';
   }
   $('cloudStatus').textContent=error||(busy==='forget'?'Disconnected on this phone.':data.groups?'Connected · '+Object.values(data.groups).filter(r=>['Zone','Room'].includes(r.type)).length+' rooms and zones':'Updating…');
   refreshAt=now()+(error?120000:30000);
   window.hueReply(error,data);
 };
 $('setup').hidden=!native;
 $('ip').value=native?native.address():'';
 for(const k of ['home','delay']){
   if(store[k])$(k).value=store[k];
   $(k).onchange=()=>store[k]=$(k).value;
 }
 for(const [target,source] of [['options','settings'],['backroom','prev'],['nextroom','next']])
   $(target).innerHTML=$(source).innerHTML;
 $('options').onclick=openPanel;
 function meter($=document.getElementById.bind(document)){
   $('percent').textContent=$('level').value+'%';
   $('level').style.setProperty('--value',($('level').value-1)*100/99+'%');
 }
 function draw(){
   modeUI();
   const keys=Object.keys(rooms);
   if(!rooms[id])id=rooms[store.hueRoom]?store.hueRoom:keys[0];
   render(panel,id);
 }
 function render(panel,id){
   const $=key=>panel.querySelector('#'+key)||document.getElementById(key);
   const r=current(id), on=!!r?.state.any_on,keys=Object.keys(rooms);
   const fade=panel.isConnected&&!panel.hidden&&!motion&&panel.dataset.group===id&&!reduced.matches;
   panel.dataset.group=id;
   function caption(el,value){
     if(el.textContent===value)return;
     if(fade&&el.textContent){
       const old=el.cloneNode(true);
       old.removeAttribute('id');old.className='outgoingCaption';
       const box=el.getBoundingClientRect(),parent=panel.getBoundingClientRect();
       Object.assign(old.style,{position:'absolute',top:(box.top-parent.top)+'px',left:(box.left-parent.left)+'px',width:box.width+'px',font:getComputedStyle(el).font,color:getComputedStyle(el).color,letterSpacing:getComputedStyle(el).letterSpacing,whiteSpace:'nowrap',overflow:'hidden',pointerEvents:'none'});
       panel.append(old);
       old.animate([{opacity:1},{opacity:0,transform:'translateY(-5px)'}],240).onfinish=()=>old.remove();
       el.animate([{opacity:0,transform:'translateY(5px)'},{opacity:1,transform:'none'}],390);
     }
     el.textContent=value;
   }
   $('connection').textContent=native?(paired()||(remote()?'Sign in required':'No Bridge')):'PC demo · sample rooms';
   $('forget').hidden=!paired();
   $('link').textContent=!native?'DEMO':offline?'OFFLINE':paired()?(remote()?'CLOUD':'HUE'):'SETUP';
   if(r) $('link').textContent+=' · '+r.type.toUpperCase();
   $('room').textContent=r?r.name:Object.keys(allGroups).length?'None selected':paired()?(busy?'Connecting…':'No rooms'):'Philips Hue';
   caption($('scene'),r?(on?(scenes[r.action.scene]?.name||'Lights on'):'Lights off'):Object.keys(allGroups).length?'Choose rooms and zones in Settings':paired()?'Check Bridge settings':remote()?'Tap to sign in':'Tap to pair your Bridge');
   $('power').setAttribute('aria-pressed',on);
   caption($('pstate'),r?(on?'ON':'OFF'):'SETTINGS');
   $('choose').textContent=r?'Scenes':'Settings';
   $('level').disabled=!r||offline;
   $('power').disabled=!!r&&offline;
   $('backroom').disabled=$('nextroom').disabled=keys.length<2;
   if(!sliding){
     $('level').value=r?Math.round((r.action.bri||1)*100/254):1;
     meter($);
   }
   const [accent,sky]=palette(representative(r));
   panel.style.setProperty('--sky',on?sky:'#303442');
   panel.style.setProperty('--accent',on?accent:'#b6bfd1');
   if(panel.isConnected)for(const b of $('choices').children)b.classList.toggle('on',on&&b.dataset.key===r?.action.scene);
 }
 function send(op,value='',payload={}){
   if(busy){draw();msg('Bridge busy. Try again shortly.');return}
   busy=op;
   modeUI();
   (remote()?cloud:native).run(op,value,JSON.stringify(payload));
 }
 function read(all=false){
   if(!busy&&paired()&&!sliding)send('read',all||!Object.keys(rooms).length?'all':'');
 }
 const pending=[], held=new Map();
 let refreshTimer;
 const memoryKey=k=>'hue11.'+(remote()?'cloud':native?native.address():'demo')+'.'+k;
 function remember(k,r){
   const selected=r.action.scene;
   store[memoryKey(k)]=JSON.stringify({scene:selected,bri:r.action.bri,base:r.base,color:r.tint});
 }
 function hydrate(data){
   if(data.scenes)scenes=data.scenes;
   for(const s of data.catalog||[]){
     let key=s.id_v1?.split('/').pop();
     if(!key&&s.metadata?.name){
       const matches=Object.keys(scenes).filter(k=>scenes[k].name===s.metadata.name);
       if(matches.length===1)key=matches[0];
     }
     const entry=scenes[key];
     if(!entry)continue;
     entry.rid=s.id;
     const actions=(s.actions||[]).map(x=>x.action).filter(x=>x?.on?.on!==false&&x?.dimming);
     const best=actions.sort((a,b)=>b.dimming.brightness-a.dimming.brightness)[0];
     if(best){
       entry.base=Math.max(1,Math.round(2.54*best.dimming.brightness));
       const xy=best.color?.xy;
       if(xy)entry.tint={xy:[xy.x,xy.y]};
       else if(best.color_temperature?.mirek)entry.tint={colormode:'ct',ct:best.color_temperature.mirek};
     }
     if(['static','dynamic_palette'].includes(s.status?.active)&&data.groups[entry.group])
       data.groups[entry.group].action.scene=key;
   }
   for(const [k,r] of Object.entries(data.groups)){
     if(!['Room','Zone'].includes(r.type))continue;
     const mem=JSON.parse(store[memoryKey(k)]||'{}'),a=r.action;
     const selected=[a.scene,mem.scene].find(x=>scenes[x]?.group==k);
     a.scene=selected;
     r.base=scenes[selected]?.base||(selected===mem.scene?mem.base:0);
     const guard=held.get(k);
     if(guard&&now()<guard.until){
       a.bri=guard.bri||a.bri;
       r.state.any_on=guard.on;
       a.scene=guard.scene;
       r.base=mem.base||r.base;
     }else held.delete(k);
     if(!r.state.any_on)a.bri=r.base||mem.bri||(a.bri>3?a.bri:165);
     else if(!r.base&&a.bri>3)r.base=a.bri;
     r.tint=r.state.any_on?undefined:mem.color;
     remember(k,r);
   }
   bulbs=data.lights||{};allGroups=data.groups;filterGroups();
 }
 function project(r,body){
   const next={...r,state:{...r.state,any_on:body.on!==false},action:{...r.action}};
   const a=next.action;
   if(body.scene){
     const s=scenes[body.scene];
     const same=a.scene===body.scene;
     a.scene=body.scene;
     next.base=s?.base||(same?r.base:0);
     a.bri=next.base||a.bri;
     next.tint=s?.tint||(same?r.tint:null);
   }
   if(body.bri){a.bri=body.bri;if(!body.scene)next.base=body.bri;}
   if(body.on===false)next.tint=representative(r);
   return next;
 }
 function current(k){
   let r=rooms[k];
   if(r)for(const job of pending)if(job.k===k)r=project(r,job.body);
   return r;
 }
 function pump(){
   if(busy||!pending.length)return;
   const {k,body}=pending[0];
   send('set',k,body);
 }
 function change(body){
   const r=current(id);
   if(!r)return;
   const selected=body.scene||r.action.scene;
   if(body.on!==false&&selected&&scenes[selected]){
     body.scene=selected;
     if(scenes[selected].rid)body.dynamic=scenes[selected].rid;
   }else if(body.on&&!body.bri){
     body.bri=r.base||(r.action.bri>3?r.action.bri:165);
   }
   if(!native){
     rooms[id]=project(r,body);
     remember(id,rooms[id]);draw();return;
   }
   clearTimeout(refreshTimer);
   const tail=pending[pending.length-1];
   if(body.bri&&tail?.k===id&&tail.body.bri&&pending.length>(busy==='set'?1:0))tail.body=body;
   else pending.push({k:id,body});
   draw();pump();
 }
 window.hueReply=(error,data)=>{
   const op=busy;busy='';
   if(op==='set'){
     const job=pending.shift();
     if(job&&!error&&rooms[job.k]){
       const k=job.k,r=project(rooms[k],job.body);
       rooms[k]=allGroups[k]=r;
       remember(k,r);
       held.set(k,{until:now()+4200,bri:job.body.bri||r.base||0,on:r.state.any_on,scene:r.action.scene});
     }
     if(!pending.length)refreshTimer=setTimeout(()=>read(),1100);
   }
   if(error){
     if(!offline||op!=='read')msg(error);
     offline=op==='read'||op==='pairCloud';draw();$('connection').textContent=error;pump();return
   }
   offline=false;
   if(op==='pair'||op==='forget'){held.clear();allGroups={};filterGroups();scenes={};if(op==='pair')msg('Bridge paired')}
   if(data.groups)hydrate(data);
   draw();pump();
   if(op==='pair')read(true);
 };
 $('pair').onclick=()=>send('pair',$('ip').value.trim());
 $('forget').onclick=()=>send('forget');
 $('power').onclick=()=>rooms[id]?change({on:!current(id).state.any_on}):openPanel();
 $('level').oninput=()=>{sliding=true;meter()};
 $('level').onchange=()=>{sliding=false;change({on:true,bri:Math.round($('level').value*2.54)})};
 $('level').onpointercancel=()=>{sliding=false;draw()};
 const selfie=$('selfie'),pages=[music,panel,selfie];
 let currentPage=music;
 music.prepend($('wash'));
 let startTime=0, motion=null, suppress=false;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 function begin(axis,sign){
   const horizontal=axis==='X',from=currentPage;
   let to=pages[(pages.indexOf(from)-sign+pages.length)%pages.length], next;
   if(horizontal){
     const keys=Object.keys(rooms);
     if(from!==panel||keys.length<2)return;
     next=keys[(keys.indexOf(id)-sign+keys.length)%keys.length];
     to=panel.cloneNode(true);to.querySelectorAll('.outgoingCaption').forEach(el=>el.remove());
     to.setAttribute('aria-hidden','true');to.inert=true;
     render(to,next);
     panel.after(to);
   }else{
     to.hidden=false;
     if(to===panel)draw();else if(to===music)syncMusicView();
   }
   motion={from,to,axis,sign,next,size:horizontal?innerWidth:innerHeight};
   document.body.classList.add('switching');
   move(0);
 }
 function move(distance){
   const {from,to,axis,sign,size}=motion;
   const progress=Math.min(1,Math.max(0,distance*sign/size));
   const paint=(el,offset)=>{
     const v=Math.abs(offset);
     el.style.transform='translate'+axis+'('+(offset*104)+'%) scale('+(1-.055*v)+')';
     el.style.borderRadius=(Math.min(1,v*5)*24)+'px';
     el.style.opacity=1-.23*v;
   };
   paint(from,progress*sign);paint(to,(progress-1)*sign);
 }
 function settle(commit){
   const m=motion;
   if(!m||m.finishing)return;
   m.finishing=true;
   const duration=reduced.matches?0:320;
   for(const el of [m.from,m.to]){
     el.getBoundingClientRect();
     el.style.transition='all '+duration+'ms cubic-bezier(.2,.82,.22,1)';
   }
   move(commit?m.sign*m.size:0);
   setTimeout(()=>{
     if(m.next){
       m.to.remove();
       if(commit&&rooms[m.next]){store.hueRoom=id=m.next;draw()}
     }else if(commit)show(m.to);
     else {m.to.hidden=true;if(m.to===music)syncMusicView()}
     for(const el of [m.from,m.to]){
       for(const k of ['transform','transition','border-radius','opacity'])el.style.removeProperty(k);
     }
     panel.getBoundingClientRect();
     document.body.classList.remove('switching');
     motion=null;last=now();
   },duration);
 }
 function step(n){
   if(motion)return;
   begin('X',-n);
   settle(true);
 }
 document.addEventListener('click',e=>{
   if(motion||(suppress&&e.detail)){e.preventDefault();e.stopImmediatePropagation();suppress=false}
 },true);
 document.addEventListener('pointerdown',e=>{
   if(motion||!e.isPrimary)return;
   suppress=false;
   last=startTime=now();start=null;
   if($('shade').hidden&&$('picker').hidden&&$('clock').hidden&&!e.target.closest('input,select,#track,#dim'))start=e
 },true);
 function drag(e){
   if(!start||start.pointerId!==e.pointerId)return;
   const x=e.clientX-start.clientX,y=e.clientY-start.clientY;
   if(!motion){
     if(Math.max(Math.abs(x),Math.abs(y))<12)return;
     if(Math.abs(y)>1.2*Math.abs(x))begin('Y',Math.sign(y));
     else if(Math.abs(x)>1.2*Math.abs(y))begin('X',Math.sign(x));
     else return;
   }
   if(!motion)return;
   suppress=true;
   const d=motion.axis==='X'?x:y;
   if(!reduced.matches)move(d);
   return d*motion.sign;
 }
 document.addEventListener('pointermove',drag);
 document.addEventListener('pointercancel',e=>{
   if(start?.pointerId===e.pointerId){start=null;settle(false)}
 });
 document.addEventListener('pointerup',e=>{
   if(start?.pointerId!==e.pointerId)return;
   const distance=drag(e);start=null;last=now();
   if(motion)settle(distance>Math.min(96,.19*motion.size)||(distance>32&&distance/(last-startTime)>.42));
 });
 window.addEventListener('blur',()=>{start=null;settle(false)});
 $('backroom').onclick=()=>step(-1);
 $('nextroom').onclick=()=>step(1);
 $('choose').onclick=()=>{
   if(!rooms[id])return openPanel();
   const list=$('choices');list.textContent='';
   for(const [key,s] of Object.entries(scenes)){
     if(String(s.group)!==id||s.recycle)continue;
     const b=document.createElement('button');b.textContent=s.name;b.dataset.key=key;
     b.onclick=()=>{$('picker').hidden=true;change({scene:key})};list.append(b)
   }
   if(!list.children.length)return msg('No saved scenes for this room');
   draw();$('picker').hidden=false
 };
 $('done').onclick=()=>$('picker').hidden=true;
 $('picker').onclick=e=>{if(e.target===$('picker'))$('done').click()};
 function show(target){
   if(currentPage===selfie&&target!==selfie)camera.stop();
   currentPage=target;
   for(const el of pages)el.hidden=el!==target;
   $('switchpage').textContent=target===music?'Lighting':'Now Playing';
   last=now();wake();
   if(target===panel){draw();read(true)}
   else if(target===selfie)camera.start();
   syncMusicView();
 }
 $('switchpage').onclick=()=>{closePanel();show(currentPage===music?panel:music)};
 $('openCam').onclick=()=>{closePanel();show(selfie)};
 $('leaveCam').onclick=()=>show($('home').value==='lights'?panel:music);
 window.dashboardBack=()=>{
   if(currentPage===selfie&&!motion)$('leaveCam').click();
   else closePanel();
 };
 setInterval(()=>{
   if(motion||document.hidden||!$('shade').hidden||!$('picker').hidden||sliding)return;
   const delay=Number($('delay').value);
   const home=$('home').value==='lights'?panel:music;
   if(delay&&now()-last>=delay*1000&&currentPage!==home)show(home)
 },500);
 setInterval(()=>{if(!motion&&!panel.hidden&&!document.hidden&&$('clock').hidden&&(!remote()||now()>=refreshAt))read()},5000);
 filterGroups();draw();show($('home').value==='lights'?panel:music)
})();
