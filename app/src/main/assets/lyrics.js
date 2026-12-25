'use strict';
// Timed text only. No recording or audio transcription. Online lookup uses LRCLIB when enabled.
const lrcPrefix='rd.lrc.';
const lyricKey=(artist,title)=>lrcPrefix+[artist,title].map(s=>s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ')).join(' - ');
function parseLrc(data){
 const offset=Number(data.match(/\[offset:([+-]?\d+)\]/i)?.[1]||0);
 const time=(m,s)=>Math.round((Number(m)*60+Number(s.replace(',','.')))*1000)-offset;
 const rows=[];
 for(const raw of data.split(/\r?\n/)){
  const head=raw.match(/^\s*((?:\[\d{1,3}:\d{2}(?:[.,]\d{1,3})?\]\s*)+)(.*)$/);
  if(!head)continue;
  const stamps=Array.from(head[1].matchAll(/\[(\d+):([\d.,]+)\]/g),m=>time(m[1],m[2]));
  const parts=head[2].trim().split(/<(\d{1,3}):([0-5]\d(?:[.,]\d{1,3})?)>/);
  if(stamps.length*parts.length>12000 || rows.length+stamps.length>4096)throw Error('Large file');
  for(const start of stamps){
   const words=[];
   if(parts[0])words.push({start,text:parts[0]});
   for(let i=1;i<parts.length;i+=3)words.push({start:time(parts[i],parts[i+1])+start-stamps[0],text:parts[i+2]});
   rows.push({start,words,timed:parts.length>1});
  }
 }
 return rows.sort((a,b)=>a.start-b.start);
}
function sampleLines(lines){
 const rows=[];
 for(let i=0;i<38;i++){
  const start=i*6000,parts=lines[i%lines.length].split(' ');
  rows.push({start,timed:true,words:parts.map((w,j)=>({text:(j?' ':'')+w,start:start+5000*j/parts.length}))});
  if(i%6===4)rows.push({start:start+5200,words:[]});
 }
 return rows;
}
const samples=[
 sampleLines(['We let the headlights lead','Out past the county line','Your jacket on the seat','To where the river bends','And the city disappears','The last light follows us']),
 sampleLines(['The water holds the sky','A silver sail unfolds','We drift where the moonlight falls','The shore is out of sight','You trace the stars in blue','The wind will take us home'])
];
// Night Drive demonstrates line timing. Blue Hour retains word timing.
for(const cue of samples[0]){
 if(cue.words.length)cue.words=[{start:cue.start,text:cue.words.map(w=>w.text).join('')}];
 cue.timed=false;
}
const noteCue={note:true},noteGapMs=6000,noteDelayMs=400;
let expandedLyrics=false;
let lyricTrack,lyricLive,lyricRows=[],currentCue=null,activeCueIdx=-1,activeWords=[],lineEl=null,activeLineEnd=0,activePhraseEnd=0,activeNextStart=0,layer=0;
function nextNonEmptyStart(list,i){
 for(let j=i+1;j<list.length;j++)if(list[j]?.words.length)return list[j].start;
 return Infinity;
}
function cueIndex(list,p){
 let lo=0,hi=list.length;
 while(lo<hi){const mid=(lo+hi)>>1;if(list[mid].start<=p)lo=mid+1;else hi=mid}
 return lo-1;
}
function activeCueIndex(list,p){
 let i=cueIndex(list,p);
 while(i>=0&&!list[i]?.words.length)i--;
 return i;
}
const clamp01=v=>Math.max(0,Math.min(1,v));
const easeOut=v=>1-(1-v)**3;
const smoothstep=v=>v*v*(3-2*v);
const graphemeSeg=typeof Intl!=='undefined'&&Intl.Segmenter?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null;
const splitChars=text=>graphemeSeg?Array.from(graphemeSeg.segment(text),s=>s.segment):Array.from(text);
function applyLineSweep(el,fraction,feather){
 const f=clamp01(fraction);
 const edge=(f*(100+2*feather)-feather).toFixed(2)+'%';
 if(el.style.getPropertyValue('--edge')!==edge)el.style.setProperty('--edge',edge);
}
function applyWordWave(w,p){
 const settle=smoothstep(clamp01((p-w.end)/w.settleDur));
 const down=1-settle;
 for(const c of w.chars){
  const rise=easeOut(clamp01((p-c.start)/c.dur));
  const op=p>=c.end?'1':p<=c.start?'.38':(.38+.62*rise).toFixed(3);
  const liftVal=rise*down;
  const liftEm=liftVal>.002?(-liftVal*.10).toFixed(4)+'em':'0em';
  const glow=liftVal>.01?'0 0 .36em rgba(255,255,255,'+(liftVal*.42).toFixed(3)+')':'';
  if(c.lastOp!==op){c.el.style.opacity=op;c.lastOp=op}
  if(c.lastLift!==liftEm){c.el.style.transform='translate3d(0,'+liftEm+',0)';c.lastLift=liftEm}
  if(c.lastGlow!==glow){c.el.style.textShadow=glow;c.lastGlow=glow}
 }
}
function computeWordTiming(cue,lineEnd){
 const words=cue.words;
 const deltas=[];
 for(let j=0;j<words.length-1;j++){
  const d=words[j+1].start-words[j].start;
  if(d>0&&d<1200)deltas.push(d);
 }
 deltas.sort((a,b)=>a-b);
 const median=deltas.length?deltas[deltas.length>>1]:500;
 const pace=Math.max(260,Math.min(750,median));
 return words.map((word,j)=>{
  const nextStart=words[j+1]?.start;
  const len=Math.max(1,String(word.text||'').trim().length);
  const est=Math.min(pace*1.45,Math.max(260,Math.min(850,180+len*70)));
  let end;
  if(Number.isFinite(nextStart)){
   const gap=nextStart-word.start;
   end=gap>1200?word.start+Math.max(est,Math.min(1200,pace*2.2)):nextStart;
  }else{
   end=Math.min(lineEnd,word.start+est);
  }
  return {start:word.start,end:Math.max(word.start+120,end)};
 });
}
function fitLine(){
 const box=$('lyrics').children[layer];
 box.style.fontSize='';
 if(box.clientWidth && box.scrollWidth>box.clientWidth){
  const size=parseFloat(getComputedStyle(box).fontSize);
  box.style.fontSize=Math.max(9,size*(box.clientWidth-3)/box.scrollWidth)+'px';
 }
}
function renderLyrics(p){
 if(lyricTrack!==trackKey(item) || lyricLive!==live){
  lyricTrack=trackKey(item);lyricLive=live;
  lyricRows=[];activeCueIdx=-1;activeLineEnd=0;activePhraseEnd=0;activeNextStart=0;
  if(item && $('showLyrics').checked){
   if(!live)lyricRows=samples[index];
   else lyricRows=readyLyrics(item);
  }
 }
 const expanded=!mic && (live || !$('animate').checked);
 if(expanded!==expandedLyrics){
  expandedLyrics=expanded;
  $('sound').classList.toggle('lyricsOnly',expanded);
  if(currentCue)fitLine();
 }
 const i=activeCueIndex(lyricRows,p);
 const rawCue=i>=0?lyricRows[i]:null;
 if(i!==activeCueIdx){
  activeCueIdx=i;activeLineEnd=0;activePhraseEnd=0;activeNextStart=0;
  if(rawCue){
   const nextRowStart=lyricRows[i+1]?.start??Infinity;
   activeLineEnd=Math.min(nextRowStart,item?.duration_ms||Infinity,rawCue.end??rawCue.start+9500);
   const rawNext=nextNonEmptyStart(lyricRows,i);
   activeNextStart=Number.isFinite(rawNext)?rawNext:(item?.duration_ms||activeLineEnd);
   if(rawCue.timed&&rawCue.words.length){
    const timing=computeWordTiming(rawCue,activeLineEnd);
    const last=timing[timing.length-1];
    const settleDur=Math.max(200,Math.min(380,(last.end-last.start)*.4));
    activePhraseEnd=Math.min(activeNextStart,last.end+settleDur);
   }else activePhraseEnd=activeLineEnd;
  }
 }
 const inGap=!!rawCue&&(activeNextStart-activePhraseEnd>=noteGapMs)&&p>=activePhraseEnd+noteDelayMs;
 const cue=inGap?(expanded?noteCue:null):rawCue;
 if(cue!==currentCue){
  const layers=$('lyrics').children;
  layers[layer].classList.remove('active');
  $('sound').classList.toggle('singing',!!cue);
  currentCue=cue;activeWords=[];lineEl=null;
  if(cue){
   layer=1-layer;
   const box=layers[layer];
   if(cue.note){
    box.classList.remove('sweep');
    const ns='http://www.w3.org/2000/svg';
    const el=document.createElementNS(ns,'svg');
    el.setAttribute('class','note');
    el.setAttribute('viewBox','0 0 24 24');
    el.setAttribute('role','img');
    el.setAttribute('aria-label','Instrumental');
    const flag=document.createElementNS(ns,'path');
    flag.setAttribute('d','M11.6 2.8 H14.0 C17.6 2.8 19.6 4.9 19.6 8.6 V10.1 H17.3 V8.8 C17.3 6.7 16.0 5.5 14.0 5.4 V17.1 H11.6 Z');
    const head=document.createElementNS(ns,'ellipse');
    head.setAttribute('cx','9.7');
    head.setAttribute('cy','17.5');
    head.setAttribute('rx','4.4');
    head.setAttribute('ry','3.45');
    head.setAttribute('transform','rotate(-18 9.6 17.5)');
    el.append(flag,head);
    box.replaceChildren(el);
    box.style.fontSize='';
   }else{
    box.classList.toggle('sweep',!cue.timed);
    const frag=document.createDocumentFragment();
    if(cue.timed){
     const timing=computeWordTiming(cue,activeLineEnd);
     cue.words.forEach((word,j)=>{
      const m=String(word.text||'').match(/^(\s*)(\S[\s\S]*?)(\s*)$/);
      if(!m){frag.append(document.createTextNode(word.text));return}
      if(m[1])frag.append(document.createTextNode(m[1]));
      const wrap=document.createElement('span');
      wrap.className='word';
      const t=timing[j],dur=t.end-t.start;
      const parts=splitChars(m[2]),count=parts.length;
      const charDur=count===1?dur:Math.max(Math.min(180,dur),dur*Math.min(.55,1.8/count));
      const span=Math.max(0,dur-charDur);
      const chars=parts.map((ch,k)=>{
       const el=document.createElement('span');
       el.className='ch';
       el.textContent=ch;
       wrap.append(el);
       const start=count===1?t.start:t.start+(k/(count-1))*span;
       return {el,start,end:start+charDur,dur:Math.max(1,charDur),lastOp:'',lastLift:'',lastGlow:''};
      });
      const entry={end:t.end,settleDur:Math.max(200,Math.min(380,dur*.4)),chars};
      applyWordWave(entry,p);
      frag.append(wrap);
      if(m[3])frag.append(document.createTextNode(m[3]));
      activeWords.push(entry);
     });
    }else{
     const el=document.createElement('span');
     el.textContent=cue.words.map(w=>w.text).join('');
     applyLineSweep(el,(p-cue.start)/Math.max(1,activeLineEnd-cue.start),3.5);
     frag.append(el);
     lineEl=el;
    }
    box.replaceChildren(frag);
    fitLine();
   }
   box.classList.add('active');
  }
 }else if(cue&&!cue.note){
  if(cue.timed){
   for(const w of activeWords)applyWordWave(w,p);
  }else if(lineEl){
   applyLineSweep(lineEl,(p-cue.start)/Math.max(1,activeLineEnd-cue.start),3.5);
  }
 }
}
function setupLyrics(){
 const toggle=$('showLyrics'),files=$('lrcFiles'),status=$('lrcStatus');
 const keys=()=>Object.keys(store).filter(k=>k.startsWith(lrcPrefix));
 const refresh=(note='')=>{lyricTrack=null;status.textContent=note+keys().length+' imported · LRC, YAML or TTML · 256 KiB per file'};
 toggle.checked=store.showLyrics!=='0';
 $('catalog').checked=store.lookup==='1';
 $('catalog').onchange=()=>{store.lookup=$('catalog').checked?'1':'0';cancelLookups();memory.clear();missMemory.clear();refresh();warmCurrent()};
 toggle.onchange=()=>{store.showLyrics=toggle.checked?'1':'0';cancelLookups();refresh();warmCurrent()};
 $('importLrc').onclick=()=>files.click();
 files.onchange=async()=>{
  let ok=0,skip=0;
  for(const file of files.files){
   try{
    if(file.size>262144)throw Error();
    importTimed(file,await file.text());ok++;
   }catch{skip++}
  }
  files.value='';refresh(ok+' imported, '+skip+' skipped. ');warmCurrent();
 };
 let armed=false;
 $('forgetLrc').onclick=()=>{
  if(armed){keys().forEach(k=>store.removeItem(k));refresh();warmCurrent();armed=false;$('forgetLrc').textContent='Clear lyrics';return}
  armed=true;$('forgetLrc').textContent='Confirm clear';
  setTimeout(()=>{armed=false;$('forgetLrc').textContent='Clear lyrics'},3500);
 };
 new ResizeObserver(fitLine).observe($('lyrics'));
 refresh();
}
