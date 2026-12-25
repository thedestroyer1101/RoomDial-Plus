'use strict';
const $=id=>document.getElementById(id), store=localStorage, now=()=>performance.now();
const android=location.hostname==='appassets.androidplatform.net';
const redirect=android?'roomdial-wall://callback':'http://127.0.0.1:8765/';
const tracks=[
 {id:'a',name:'Night Drive',artists:[{name:'Lena Vale'}],album:{name:'Afterglow',release_date:'2025',images:[{url:'dusk.webp'}]},duration_ms:228000},
 {id:'b',name:'Blue Hour',artists:[{name:'Elliot Park'}],album:{name:'Still Water',release_date:'2026',images:[{url:'lake.webp'}]},duration_ms:204000}
];
// One OAuth grant per named listener, even when a developer app is shared.
const credentials=['client','access','refresh','until','blocked','quota'];
const accounts=JSON.parse(store.spotifyProfiles||'[]');
let active=accounts.find(p=>p.key===store.spotifyActive), editing=null;
function persist(){store.spotifyProfiles=JSON.stringify(accounts)}
if(!store.spotifyProfiles&&store.client&&store.refresh){
 active={key:'original',name:'My Spotify'};
 for(const k of credentials)active[k]=store[k];
 accounts.push(active);persist();store.spotifyActive=active.key;
}
if(store.spotifyProfiles)for(const k of credentials)delete store[k];
let sp=active||{};
function editor(p){
 editing=p;
 $('profileForm').hidden=false;
 $('nickname').value=p?.name||'';
 $('client').value=p?.client||'';
 $('remove').hidden=$('rename').hidden=!p;
 $('remove').textContent='Remove';
 $('login').textContent=p?'Reconnect':'Connect';
 $('nickname').focus();
}
function profiles(){
 $('listeners').replaceChildren();
 for(const p of accounts){
   const row=document.createElement('div');row.className='row listener';
   const pick=document.createElement('button'),edit=document.createElement('button');
   pick.textContent=p.name;
   if(live&&p===active){pick.className='selected';pick.setAttribute('aria-current','true')}
   pick.onclick=()=>{delete store.pending;activate(p)};
   edit.textContent='Edit';edit.setAttribute('aria-label','Edit '+p.name);
   edit.onclick=()=>editor(p);
   row.append(pick,edit);$('listeners').append(row)
 }
 $('profileForm').hidden=true;editing=null;
}
function activate(p){
 active=sp=p;store.spotifyActive=p.key;
 limited=Number(sp.blocked||0);
 $('device').textContent='';$('up').hidden=true;$('art').dataset.src='';
 useLive();
 if(!$('lights').hidden)$('switchpage').click();
 msg('Spotify · '+p.name)
}
function listenerName(){
 const name=$('nickname').value.trim();
 if(!name||accounts.some(p=>p!==editing&&p.name.toLowerCase()===name.toLowerCase())){
   msg('Choose a unique profile name');return ''
 }
 return name
}
$('addListener').onclick=()=>editor(null);
$('cancelProfile').onclick=profiles;
$('rename').onclick=()=>{
 const name=listenerName();if(!name)return;
 editing.name=name;persist();profiles();badge()
};
$('remove').onclick=()=>{
 if($('remove').textContent==='Remove'){$('remove').textContent='Confirm removal';return}
 delete store.pending;
 const removed=editing;
 accounts.splice(accounts.indexOf(removed),1);persist();
 if(active===removed){
   active=null;sp={};delete store.spotifyActive;limited=0;
   $('device').textContent='';uiDemo();openPanel()
 }
 profiles();msg('Removed '+removed.name+' from this display')
};
function badge(){
 $('source').textContent=live&&active?'Spotify · '+active.name:'DEMO'
}

let live=store.live==='1',index=0,item=null,playing=false,base=0,at=now(),repeat='off',shuffle=false;
let dragging=false,accent='#ff9874',upcoming='',queueAsked=false,toastID,pausedSince=now(),sleeping=false;
let session=0, timer,tokenTask,reading=false,writing=false,limited=Number(sp.blocked||0);
let minimal=store.minimal==='1';
let mic=null,context,analyser,bins,edges,pendingMic=false;
function msg(text){$('toast').textContent=text;$('toast').hidden=false;clearTimeout(toastID);toastID=setTimeout(()=>$('toast').hidden=true,3500)}
function setStatus(text){$('status').textContent=text}
function stamp(ms){let sec=Math.max(0,Math.floor(ms/1000));return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')}
function position(){return Math.min(item?.duration_ms||0,base+(playing?now()-at:0))}
function artists(song){return song?.artists?.map(a=>a.name).join(', ')||song?.show?.name||''}
function wake(){sleeping=false;$('clock').hidden=true;pausedSince=now()}
function marquee(){
 const t=$('title');t.classList.remove('slide');t.style.fontSize='';
 const w=t.parentElement.clientWidth;
 if(t.scrollWidth>w){
  if(minimal){
   const size=parseFloat(getComputedStyle(t).fontSize);
   t.style.fontSize=(size*Math.max(16/21,(w-1)/t.scrollWidth))+'px';
  }else t.style.fontSize='calc(11.5 * var(--u))';
 }
 const extra=t.scrollWidth-w;
 if(extra>2){t.style.setProperty('--shift',-extra+'px');t.style.setProperty('--speed',Math.max(6,extra/38)+'s');t.classList.add('slide')}
}
function upMarquee(){
 const s=$('upScroll'),wrap=$('upText');
 s.classList.remove('slide');
 if($('up').hidden)return;
 const cs=getComputedStyle(wrap);
 const w=wrap.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight);
 const extra=s.scrollWidth-w;
 if(extra>2){s.style.setProperty('--shift',-extra+'px');s.style.setProperty('--speed',Math.max(6,extra/38)+'s');s.classList.add('slide')}
}
document.fonts.ready.then(()=>{marquee();upMarquee()});
function theme(h,s){
 accent='hsl('+h+' '+Math.min(94,s+26)+'% 72%)';
 document.documentElement.style.setProperty('--accent',accent);
 document.documentElement.style.setProperty('--wash','hsl('+h+' '+s+'% 41%)');
}
function cover(src){
 const old=$('art');old.style.opacity='.25';
 if(!src){old.dataset.src='';old.style.opacity='0';theme(222,16);return}
 let im=new Image();
 if(src.startsWith('https:'))im.crossOrigin='anonymous';
 im.onload=()=>{
  if($('art').dataset.src!==src)return;
  const c=document.createElement('canvas');c.width=c.height=24;
  const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(im,0,0,24,24);
  try{
   let rgb=ctx.getImageData(0,0,24,24).data,score=new Float32Array(36);
   for(let i=0;i<rgb.length;i+=4){
    const r=rgb[i]/255,g=rgb[i+1]/255,b=rgb[i+2]/255,m=Math.max(r,g,b),d=m-Math.min(r,g,b);
    if(d<.09)continue;
    const hue=(360+60*(m===r?(g-b)/d:m===g?(b-r)/d+2:(r-g)/d+4))%360;
    score[Math.round(hue/10)%36]+=d*d*m;
   }
   let mx=Math.max(...score);theme(mx?score.indexOf(mx)*10:215,mx?62:10);
  }catch(e){theme(222,16)}
  im.id='art';im.alt=old.alt;im.dataset.src=src;old.replaceWith(im);
 };
 im.onerror=()=>{if(old.dataset.src!==src)return;if(im.crossOrigin){im.removeAttribute('crossorigin');im.src=src}else{old.style.opacity='0';theme(222,16)}};
 old.dataset.src=src;im.src=src;
}
function update(song,on,pos,mode,mix){
 let change=(song?.uri||song?.id)!==(item?.uri||item?.id)||song?.name!==item?.name;
 if(on||playing!==!!on||change)wake();
 item=song;playing=!!on;base=pos||0;at=now();repeat=mode||'off';shuffle=!!mix;
 if(change||!song){
  warmCurrent();
  upcoming='';queueAsked=false;
  $('title').textContent=item?.name||'Ready to play';
  $('artist').textContent=item?artists(item):'Start Spotify on your device';
  const album=item?.album;
  $('album').textContent=[album?.name,album?.release_date?.slice(0,4)].filter(Boolean).join('  ·  ');
  cover((album?.images||item?.images)?.[0]?.url);
  $('total').textContent=stamp(item?.duration_ms||0);marquee();
 }
 $('playIcon').setAttribute('d',playing?'M5 4h5v16H5zM14 4h5v16h-5z':'M6 3L21 12 6 21Z');
 $('play').setAttribute('aria-label',playing?'Pause':'Play');
 $('shuffle').classList.toggle('on',shuffle);$('repeat').classList.toggle('on',repeat!=='off');
 $('one').hidden=repeat!=='track';
 for(const button of document.querySelectorAll('main:first-of-type nav button,#seek'))button.disabled=!item;
 $('label').textContent=playing?'NOW PLAYING':item?'PAUSED':'STANDBY';
 badge();
}
function demoTrack(i,pos=0,on=true){index=(i+tracks.length)%tracks.length;update(tracks[index],on,pos,repeat,shuffle)}
function uiDemo(){
 cancelLookups();
 live=false;store.live='0';session++;clearTimeout(timer);reading=writing=false;tokenTask=null;
 repeat='off';shuffle=false;demoTrack(0,102000);setStatus('Silent demo · Two sample covers. No music playback.');closePanel()
}
function drawProgress(p){
 const fraction=item?.duration_ms?p/item.duration_ms:0;
 // Resize the fill itself so the rounded caps never get horizontally squeezed.
 const percent=Math.max(0,Math.min(1,fraction))*100+'%';
 $('fill').style.width=fraction>0?'max(var(--thickness), '+percent+')':'0px';
 $('dot').style.left=percent;
 const t=stamp(p);if($('elapsed').textContent!==t)$('elapsed').textContent=t;
 if(!dragging&&Math.abs(+$('seek').value-fraction*10000)>10)$('seek').value=Math.round(fraction*10000);
}
$('seek').oninput=()=>{dragging=true;drawProgress(+$('seek').value/10000*item.duration_ms)};
$('seek').onchange=()=>{dragging=false;command('seek',Math.round(+$('seek').value/10000*item.duration_ms))};
$('seek').onpointercancel=()=>dragging=false;
for(const id of ['shuffle','prev','play','next','repeat'])$(id).onclick=()=>command(id);
async function command(id,v){
 if(!item||writing)return;
 let pos=position(),rep=repeat==='off'?'context':repeat==='context'?'track':'off';
 if(!live){
  if(id==='next'||id==='prev')return demoTrack(id==='prev'&&pos>3000?index:index+1);
  update(item,id==='play'?!playing:playing,id==='seek'?v:pos,id==='repeat'?rep:repeat,id==='shuffle'?!shuffle:shuffle);return;
 }
 const paths={play:playing?'pause':'play',prev:'previous',next:'next',repeat:'repeat?state='+rep,shuffle:'shuffle?state='+!shuffle,seek:'seek?position_ms='+v};
 const gen=session;writing=true;
 try{
  await api('/'+paths[id],['next','prev'].includes(id)?'POST':'PUT');
  if(session!==gen)return;
  if(id!=='next'&&id!=='prev')update(item,id==='play'?!playing:playing,id==='seek'?v:position(),id==='repeat'?rep:repeat,id==='shuffle'?!shuffle:shuffle);
 }catch(e){if(gen===session)msg(e.message)}finally{if(gen===session){writing=false;plan(750)}}
}
// The microphone feeds only the local analyser. There is no playback or upload node.
const cv=$('bars'),ctx=cv.getContext('2d'),N=80,levels=new Float32Array(N);
function resize(){cv.width=Math.max(1,Math.floor(cv.clientWidth*Math.min(2,devicePixelRatio)));cv.height=Math.max(1,Math.floor($('sound').clientHeight*Math.min(2,devicePixelRatio)));marquee();upMarquee();if(currentCue)fitLine()}
window.addEventListener('resize',resize);resize();
window.releaseMic=function(){
 if(mic)mic.getTracks().forEach(t=>t.stop());
 if(context)context.close().catch(()=>{});
 $('roomMic').checked=false;mic=context=analyser=null;levels.fill(0);$('mic').classList.remove('on');$('mic').setAttribute('aria-pressed','false');
};
$('mic').onclick=async()=>{
 if(pendingMic)return;
 if(mic){releaseMic();msg('Room microphone off');return}
 pendingMic=true;$('roomMic').disabled=true;
 try{
  context=new AudioContext();await context.resume();
  const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false});
  if(!context||document.hidden){stream.getTracks().forEach(t=>t.stop());releaseMic();return}
  mic=stream;analyser=context.createAnalyser();analyser.fftSize=4096;analyser.minDecibels=-90;analyser.maxDecibels=-24;analyser.smoothingTimeConstant=.67;
  context.createMediaStreamSource(mic).connect(analyser);
  bins=new Uint8Array(analyser.frequencyBinCount);
  edges=Array.from({length:N+1},(_,i)=>Math.min(bins.length-1,Math.round(45*Math.pow(15500/45,i/N)*4096/context.sampleRate)));
  $('roomMic').checked=true;$('mic').classList.add('on');$('mic').setAttribute('aria-pressed','true');msg('Room microphone on');
  mic.getAudioTracks()[0].onended=()=>releaseMic();
 }catch(e){releaseMic();msg('Microphone unavailable. Check app and system permissions.')}finally{pendingMic=false;$('roomMic').disabled=false;$('roomMic').checked=!!mic}
};
// Finish a short, time-based fade before dropping to the idle timer.
const fadeLevels=new Float32Array(N);
let fading=false,fadeStart=0;
// Expand low and mid-level room sounds while retaining the existing noise gate.
function meterResponse(value,boost){
 const level=Math.max(0,(value-.06)*1.07);
 if(!boost)return level;
 const x=Math.min(1,level);
 return 1.65*x/(1+.65*x);
}
function spectrum(t){
 const pausedDemo=!mic&&!live&&!playing&&$('animate').checked;
 if(!pausedDemo)fading=false;
 else if(!fading&&levels.some(v=>v>0)){
  fading=true;fadeStart=t;fadeLevels.set(levels);
 }
 const fade=fading?Math.max(0,1-(t-fadeStart)/460)**2:0;

 const w=cv.width,h=cv.height,step=w/N;
 ctx.clearRect(0,0,w,h);
 if(!mic && (live||!$('animate').checked))return;
 if(analyser)analyser.getByteFrequencyData(bins);
 ctx.fillStyle=accent;
 for(let i=0;i<N;i++){
  let a=0;
  if(analyser){
   for(let j=edges[i];j<Math.max(edges[i]+1,edges[i+1]);j++)a=Math.max(a,bins[j]/255);
   a=meterResponse(a,minimal);
  }else if(playing){
   a=.09+.53*Math.pow(.5+.5*Math.sin(i*.19+t*.0017),2)+.18*Math.cos(i*.34-t*.003)+.12*Math.sin(i*1.13+t*.005);
   a=Math.min(.98,Math.max(.04,a));
  }
  if(pausedDemo)levels[i]=fadeLevels[i]*fade;
  else levels[i]+=(a-levels[i])*(a>levels[i]?.65:.29);
  const width=step*.64,ht=Math.max(width,levels[i]*(h-1));
  ctx.beginPath();if(ctx.roundRect)ctx.roundRect(i*step,h-ht,width,ht,width*.5);else ctx.rect(i*step,h-ht,width,ht);ctx.fill();
 }
 if(fading && !fade)fading=false;
}
let lastDraw=0,lastClock='';
function tick(t){
 if(document.hidden||$('music').hidden)return;
 if($('lights').hidden && $('selfie').hidden && !playing && $('idle').checked && now()-pausedSince>120000 && $('shade').hidden){
  if(!sleeping){sleeping=true;releaseMic();$('clock').hidden=false}
  let s=new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
  if(s!==lastClock){lastClock=s;$('clock').textContent=s}
 }else if(fading||(!playing&&!mic&&!live&&levels.some(v=>v>0))||t-lastDraw>=30){
  lastDraw=t;
  let p=position(),left=(item?.duration_ms||0)-p;
  if(!live&&playing&&left<=0){demoTrack(repeat==='track'?index:index+1);p=0;left=item.duration_ms}
  if(!dragging)drawProgress(p);
  renderLyrics(p);
  const near=playing && left<=20000 && repeat!=='track' && $('preview').checked;
  const next=live?upcoming:tracks[1-index].name+' · '+artists(tracks[1-index]);
  const show=!!(near&&next);
  const panel=$('up'),upScroll=$('upScroll');
  const textChanged=show&&upScroll.textContent!==next;
  if(textChanged)upScroll.textContent=next;
  // Measure only on entry or text change. Keep the animation running across playback polls.
  if(show && panel.hidden){
   const box=$('credits').getBoundingClientRect();
   panel.style.setProperty('--entry',(innerWidth-box.left-box.width*.52+1)+'px');
   panel.hidden=false;
   upMarquee();
  }else if(show && textChanged)upMarquee();
  else if(!show && !panel.hidden){panel.hidden=true;upScroll.classList.remove('slide')}
  $('device').hidden=!live||!!mic||!item||lyricRows.length>0;
  spectrum(t);
 }else if(playing&&lyricRows.length){
  renderLyrics(position());
 }
 scheduleFrame();
}
let frameId,slow;
function syncMusicView(){
 clearTimeout(slow);cancelAnimationFrame(frameId);
 if(!$('music').hidden&&!document.hidden){resize();tick(now())}
}
function scheduleFrame(){
 if(document.hidden||$('music').hidden)return;
 if(sleeping||(!playing&&!mic&&!fading)){slow=setTimeout(()=>tick(now()),sleeping?1000:250)}
 else frameId=requestAnimationFrame(tick)
}
document.addEventListener('visibilitychange',()=>{
 clearTimeout(slow);cancelAnimationFrame(frameId);clearTimeout(timer);
 if(document.hidden)releaseMic();else{scheduleFrame();if(live)plan(100)}
});
// Spotify Authorization Code + PKCE. No client secret.
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
const random=()=>b64(crypto.getRandomValues(new Uint8Array(48)));
$('login').onclick=async()=>{
 const name=listenerName(),key=editing?.key||random();if(!name)return;
 const id=$('client').value.trim();
 if(!/^[a-zA-Z0-9]{32}$/.test(id)){msg('Enter the 32-character Spotify Client ID');return}
 const verifier=random(),state=random();
 const challenge=b64(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
 store.pending=JSON.stringify({id,verifier,state,key,name,when:Date.now()});
 const q=new URLSearchParams({client_id:id,show_dialog:'true',redirect_uri:redirect,response_type:'code',scope:'user-read-playback-state user-modify-playback-state',state,code_challenge:challenge,code_challenge_method:'S256'});
 location.href='https://accounts.spotify.com/authorize?'+q;
};
async function getToken(data,gen){
 const r=await fetch('https://accounts.spotify.com/api/token',{method:'POST',body:new URLSearchParams(data),signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('Spotify sign-in expired or rejected. Connect again.');
 const o=await r.json();
 if(gen!==session)throw Error('Session changed');
 if(!o.access_token)throw Error('Missing Spotify token');
 const grant={client:data.client_id,access:o.access_token,until:Date.now()+1000*(o.expires_in-90)};
 if(o.refresh_token)grant.refresh=o.refresh_token;
 if(data.grant_type==='authorization_code'){
   if(!grant.refresh)throw Error('Please authorize Spotify again.');
   return grant
 }
 Object.assign(sp,grant);persist()
}
window.completeLogin=async function(query){
 try{
  const q=new URLSearchParams(query),info=JSON.parse(store.pending||'null');
  if(!info||q.get('state')!==info.state||Date.now()-info.when>600000)throw Error('Sign-in timed out. Try again.');
  delete store.pending;
  if(!q.get('code'))throw Error('Spotify sign-in cancelled.');
  const grant=await getToken({client_id:info.id,code:q.get('code'),redirect_uri:redirect,code_verifier:info.verifier,grant_type:'authorization_code'},session);
  if(!info.key||!info.name)throw Error('Please add this profile again.');
  const profile={...grant,key:info.key,name:info.name};
  const index=accounts.findIndex(p=>p.key===info.key);
  if(index<0)accounts.push(profile);else accounts[index]=profile;
  persist();activate(profile)
 }catch(e){msg(e.message);setStatus(e.message);if(live)plan(1000)}
};
async function api(path,method='GET',retry=true){
 const epoch=session;
 if(Date.now()<limited)throw Error('Spotify limit · Retry after '+new Date(limited).toLocaleTimeString());
 if(!sp.access||Date.now()>=Number(sp.until)){
   if(!sp.refresh)throw Error('Connect to Spotify again.');
   if(!tokenTask)tokenTask=getToken({client_id:sp.client,grant_type:'refresh_token',refresh_token:sp.refresh},session).finally(()=>{if(epoch===session)tokenTask=null});
   await tokenTask;
   if(epoch!==session)throw Error('Session changed');
 }
 const r=await fetch('https://api.spotify.com/v1/me/player'+path,{method,headers:{Authorization:'Bearer '+sp.access},signal:AbortSignal.timeout(11000)});
 if(epoch!==session)throw Error('Session changed');
 if(r.status===401&&retry){sp.until=0;return api(path,method,false)}
 if(r.status===429){
  limited=Date.now()+1000*(1+(Number(r.headers.get('Retry-After'))||90));sp.blocked=limited;
  if((await r.text()).includes('QUOTA_EXCEEDED')&&epoch===session)sp.quota='1';
  if(epoch===session)persist();
  throw Error('Spotify limit · Retry after '+new Date(limited).toLocaleTimeString())
 }
 if(r.status===403)throw Error('Access denied. Check Premium and Spotify app access.');
 if(r.status===404)throw Error('Play a track on your speaker first.');
 if(!r.ok)throw Error('Spotify error '+r.status);
 return r.status===204||method!=='GET'?null:r.json();
}
function plan(ms){
 clearTimeout(timer);
 if(live&&!document.hidden&&sp.quota!=='1')timer=setTimeout(poll,Math.max(ms,limited-Date.now()));
}
async function poll(){
 if(!live||reading||writing){plan(1000);return}
 const gen=session;reading=true;let delay=15000;
 try{
  const p=await api('');
  if(gen!==session||writing)return;
  update(p?.item||null,!!(p?.item&&p.is_playing),p?.progress_ms,p?.repeat_state,p?.shuffle_state);
  $('device').textContent=p?.device?.name?'Playing on '+p.device.name:'Tap the microphone for room levels';
  setStatus(p?.item?'Spotify · '+(p.device?.name||'Active device'):'Start Spotify playback on your phone or speaker.');
  let remaining=(item?.duration_ms||0)-position();
  delay=playing?Math.min(6500,Math.max(1800,remaining+500)):item?14000:22000;
  const preload=lyricsLookupEnabled();
  const early=preload && !askedEarly && remaining>27000;
  if(item&&playing&&(early||remaining<=27000)&&repeat!=='track'&&($('preview').checked||preload)&&!queueAsked){
   if(early)askedEarly=true;else queueAsked=true;
   let queue;
   try{queue=await api('/queue')}catch(e){if(gen===session)setStatus(e.message);return}
   const next=queue?.queue?.[0];
   if(gen===session&&item&&next&&(!queue.currently_playing||queue.currently_playing.uri===item.uri)){
    if(preload)warmSong(next,true);
    if(!early)upcoming=next.name+' · '+artists(next);
   }
  }
  if(remaining>30000){queueAsked=false;upcoming=''}
 }catch(e){
  if(gen!==session)return;
  setStatus(e.message);msg(e.message);delay=60000;
  if(!item){$('title').textContent='Connection issue';$('artist').textContent='Open settings for details';marquee()}
 }finally{if(gen===session){reading=false;plan(delay)}}
}
function useLive(){
 cancelLookups();
 live=true;store.live='1';session++;reading=writing=false;tokenTask=null;closePanel();
 update(null,false,0);setStatus('Checking Spotify…');
 if(sp.quota==='1'&&Date.now()>=limited)delete sp.quota;
 if(sp.quota==='1'){msg('Quota exceeded. Reopen after '+new Date(limited).toLocaleString());return}
 plan(10)
}
function applyMinimal(){
 document.body.classList.toggle('minimal',minimal);
 $('exitMinimal').hidden=!minimal;
 const sleeve=$('sleeve');
 if(minimal){
   sleeve.setAttribute('role','button');sleeve.tabIndex=0;
   sleeve.setAttribute('aria-label','Open RoomDial settings');
 }else{
   for(const key of ['role','tabindex','aria-label'])sleeve.removeAttribute(key);
 }
 dragging=false;
 resize();
}
$('minimal').onclick=$('exitMinimal').onclick=()=>{
 minimal=!minimal;store.minimal=minimal?'1':'0';applyMinimal();closePanel();
 if(minimal)msg('Tap the album cover to exit minimalist mode');
};
$('sleeve').onclick=()=>{if(minimal)openPanel()};
$('sleeve').onkeydown=e=>{if(minimal&&['Enter',' '].includes(e.key)){e.preventDefault();openPanel()}};
$('roomMic').onchange=()=>{if($('roomMic').checked!==!!mic)$('mic').click()};
applyMinimal();
function selectPane(name){
 for(const button of $('tabs').children){
   const selected=button.dataset.pane===name;
   button.setAttribute('aria-pressed',String(selected));
   $(button.dataset.pane+'Pane').hidden=!selected;
 }
 $('preferences').scrollTop=0;
}
for(const button of $('tabs').children)button.onclick=()=>selectPane(button.dataset.pane);
function openPanel(){
 profiles();selectPane($('lights').hidden?'spotify':'hue');
 $('roomMic').checked=!!mic;
 $('shade').hidden=false;
 if(!live)setStatus('Silent demo · No music playback.');
 $('demo').textContent=live?'Use demo':'Restart demo';
}
function closePanel(){$('picker').hidden=true;$('shade').hidden=true;wake()}
const beginLogin=$('login').onclick;
$('login').onclick=()=>beginLogin().catch(e=>msg(e.message));
$('clock').onclick=wake;$('close').onclick=closePanel;$('settings').onclick=openPanel;
$('shade').onclick=e=>{if(e.target===$('shade'))closePanel()};
$('source').onclick=()=>{if(live&&item?.external_urls?.spotify?.startsWith('https://open.spotify.com/'))location.href=item.external_urls.spotify;else openPanel()};
$('demo').onclick=uiDemo;
$('redirect').textContent=redirect;$('client').value=sp.client||'';
$('fullscreen').hidden=android;
$('fullscreen').onclick=()=>{if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen();closePanel()};
document.addEventListener('keydown',e=>{if(e.key==='Escape')closePanel()});
for(let id of ['idle','preview','animate']){
 if(store[id]!=null)$(id).checked=store[id]==='1';
 $(id).onchange=()=>store[id]=$(id).checked?'1':'0'
}
setupLyrics();setupLibrary();setupFolder();
if(location.search&&!android){
 const query=location.search;history.replaceState({},'',location.pathname);if(live&&sp.refresh)useLive();else uiDemo();completeLogin(query);
}else if(live&&sp.refresh)useLive();else uiDemo();
scheduleFrame();
