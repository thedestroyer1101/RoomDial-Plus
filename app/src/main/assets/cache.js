'use strict';
const maxCache=50*1024*1024;
const negativeCacheTTL=7*24*60*60*1000;
const memory=new Map(),missMemory=new Map(),inFlight=new Map(),controllers=new Map();
let askedEarly=false,epoch=0,dbReady,lastMissCount=0;
const onlineLyricsEnabled=()=>$('catalog').checked&&$('showLyrics').checked;
const trackKey=s=>'track:'+(s?.id||s?.uri||[s?.name,artists(s),s?.duration_ms].join('|'));
function cancelLookups(){
 epoch++;
 for(const c of controllers.values())c.abort();
 controllers.clear();inFlight.clear();askedEarly=false;
 $('catalogStatus').textContent='';
}
function readyLyrics(song){
 const own=localRows(song),auto=lyricsLookupEnabled()&&memory.get(trackKey(song));
 return own.length && (wordRows(own)||!auto||!wordRows(auto))?own:auto||own;
}
function transact(names,mode,fn){
 return dbReady.then(db=>new Promise((resolve,reject)=>{
  const list=Array.isArray(names)?names:[names];
  const tx=db.transaction(list,mode);
  const stores=list.map(n=>tx.objectStore(n));
  let value;
  tx.oncomplete=()=>resolve(value);
  tx.onabort=()=>reject(tx.error);
  fn(stores.length===1?stores[0]:stores,v=>value=v);
 }));
}
function showTotals({size=0,count=0}={},misses=lastMissCount){
 lastMissCount=misses;
 $('cacheStats').textContent=count+' cached · '+(size/1048576).toFixed(2)+' / 50 MiB'+(misses?' · '+misses+' unavailable':'');
}
function stats(){
 return transact(['files','misses'],'readonly',([files,misses])=>{
  let totals={},missCount=0;
  files.get('totals').onsuccess=e=>totals=e.target.result||{};
  misses.count().onsuccess=e=>{missCount=e.target.result||0;showTotals(totals,missCount)};
 });
}
async function saveFile(key,file,token){
 const bytes=new TextEncoder().encode(file.text);
 if(bytes.length>262144||token!==epoch)return;
 let totalsData,missCount=lastMissCount;
 await transact(['files','misses'],'readwrite',([s,misses])=>{
  if(token!==epoch)return;
  misses.delete(key);
  const old=s.get(key);
  s.get('totals').onsuccess=e=>{
   const data=e.target.result||{key:'totals',size:0,count:0};
   data.size+=bytes.length-(old.result?.bytes?.length||0);
   if(!old.result)data.count++;
   s.put({key,name:file.name,local:!!file.local,bytes,time:Date.now()});
   function finish(){
    s.put(data);
    totalsData=data;
    misses.count().onsuccess=ev=>missCount=ev.target.result||0;
   }
   if(data.size<=maxCache){finish();return}
   s.index('time').openCursor().onsuccess=event=>{
    const c=event.target.result;
    if(!c||data.size<=maxCache){finish();return}
    if(c.value.key!==key&&c.value.key!=='totals'&&c.value.bytes){
     data.size-=c.value.bytes.length;data.count--;c.delete();
    }
    c.continue();
   };
  };
 });
 if(totalsData&&token===epoch)showTotals(totalsData,missCount);
}
function cachedFile(key){
 return transact('files','readwrite',(s,done)=>{
  s.get(key).onsuccess=e=>{
   const r=e.target.result;
   if(r?.bytes){r.time=Date.now();s.put(r);done({name:r.name,local:!!r.local,text:new TextDecoder().decode(r.bytes)})}
  };
 });
}
function cachedMiss(key){
 return transact('misses','readwrite',(s,done)=>{
  s.get(key).onsuccess=e=>{
   const r=e.target.result;
   if(!r)return;
   if(r.expiresAt<=Date.now()){s.delete(key);return}
   done(r);
  };
 });
}
async function saveMiss(key,reason,token){
 if(token!==epoch)return;
 const nowMs=Date.now();
 const entry={key,reason:reason||'no synced match',time:nowMs,expiresAt:nowMs+negativeCacheTTL};
 missMemory.set(key,entry);
 while(missMemory.size>256)missMemory.delete(missMemory.keys().next().value);
 await transact('misses','readwrite',s=>{if(token===epoch)s.put(entry)});
 if(token===epoch)stats().catch(()=>{});
}
function rememberRows(key,rows){
 memory.set(key,rows);
 while(memory.size>4){
  const old=[...memory.keys()].find(k=>k!==trackKey(item)&&k!==key);
  if(!old)break;
  memory.delete(old);
 }
 if(item&&trackKey(item)===key)lyricTrack=null;
}
function describeResult(song,res,next){
 const prefix=(next?'Next · ':'Current · ')+song.name+' · ';
 if(res.status==='hit'){
  const timing=res.kind==='word'?'word timing':'line timing';
  return prefix+timing+(res.cached?' (cached)':'');
 }
 if(res.status==='miss')return prefix+(res.reason||'no synced match')+(res.cached?' (cached)':'');
 if(res.status==='rate_limited'||res.status==='error'||res.status==='invalid')return prefix+res.reason;
 return '';
}
async function loadSong(song,token){
 const key=trackKey(song);
 let hit;
 try{hit=await cachedFile(key)}catch{}
 if(hit&&(hit.local?folderEnabled():onlineLyricsEnabled())){
  try{
   const rows=importTimed(hit,hit.text,true);
   if(token!==epoch)return {status:'stale'};
   rememberRows(key,rows);
   return {status:'hit',kind:wordRows(rows)?'word':'line',cached:true};
  }catch{}
 }
 if(token!==epoch)return {status:'stale'};
 if(folderEnabled()){
  try{
   const file=await folderSong(song);
   if(token!==epoch)return {status:'stale'};
   if(file){
    rememberRows(key,file.rows);
    try{await saveFile(key,file,token)}catch{msg('Cache unavailable · using memory')}
    return file;
   }
  }catch{if(token===epoch)folderUi('Folder permission expired. Choose the folder again.')}
 }
 if(token!==epoch||!onlineLyricsEnabled())return {status:token===epoch?'miss':'stale',reason:'no local match'};
 let miss;
 try{miss=await cachedMiss(key)}catch{}
 if(miss){
  if(token!==epoch)return {status:'stale'};
  missMemory.set(key,miss);
  return {status:'miss',reason:miss.reason,cached:true};
 }
 if(token!==epoch||!onlineLyricsEnabled())return {status:'stale'};
 const controller=new AbortController();
 controllers.set(key,controller);
 const timeout=setTimeout(()=>controller.abort(),18000);
 let res;
 try{
  res=await fetchSyncedLyrics(song,controller.signal);
 }finally{
  clearTimeout(timeout);
  if(controllers.get(key)===controller)controllers.delete(key);
 }
 if(token!==epoch)return {status:'stale'};
 if(res.status==='hit'){
  rememberRows(key,res.rows);
  missMemory.delete(key);
  try{await saveFile(key,{name:res.name,text:res.text},token)}catch{msg('Cache unavailable · using memory')}
  return res;
 }
 if(res.status==='miss'){
  try{await saveMiss(key,res.reason,token)}catch{
   const nowMs=Date.now();
   missMemory.set(key,{key,reason:res.reason,time:nowMs,expiresAt:nowMs+negativeCacheTTL});
  }
 }
 return res;
}
async function warmSong(song,next=false){
 if(!song||song.type==='episode'||!lyricsLookupEnabled())return;
 const key=trackKey(song),token=epoch;
 const local=localRows(song);
 if(wordRows(local)){
  if(!next)$('catalogStatus').textContent='Current · '+song.name+' · local word timing';
  return;
 }
 if(memory.has(key)){
  if(!next){
   cachedFile(key).catch(()=>{});
   $('catalogStatus').textContent=describeResult(song,{status:'hit',kind:wordRows(memory.get(key))?'word':'line',cached:true},false);
  }
  return;
 }
 const cachedM=missMemory.get(key);
 if(cachedM&&!folderEnabled()){
  if(cachedM.expiresAt>Date.now()){
   if(!next)$('catalogStatus').textContent=describeResult(song,{status:'miss',reason:cachedM.reason,cached:true},false);
   return;
  }
  missMemory.delete(key);
 }
 if(!next)$('catalogStatus').textContent='Checking lyrics for '+song.name+'…';
 if(!inFlight.has(key))inFlight.set(key,loadSong(song,token));
 try{
  const res=await inFlight.get(key);
  if(token===epoch&&(next||trackKey(item)===key)&&res.status!=='stale'&&res.status!=='aborted'){
   const text=describeResult(song,res,next);
   $('catalogStatus').textContent=text;
  }
 }catch{
  if(token===epoch)$('catalogStatus').textContent=(next?'Next · ':'Current · ')+song.name+' · LRCLIB unavailable';
 }finally{if(token===epoch)inFlight.delete(key)}
}
function warmCurrent(){
 askedEarly=false;
 if(!lyricsLookupEnabled()){$('catalogStatus').textContent='';return}
 if(!live||!item){$('catalogStatus').textContent='Waiting for a Spotify track';return}
 warmSong(item);
}
async function resetCache(){
 cancelLookups();
 memory.clear();missMemory.clear();lyricTrack=null;
 await transact(['files','misses'],'readwrite',([files,misses])=>{files.clear();misses.clear()});
 await stats();
}
function setupLibrary(){
 dbReady=new Promise((resolve,reject)=>{
  const req=indexedDB.open('roomdial-files',2);
  req.onupgradeneeded=()=>{
   const db=req.result;
   if(!db.objectStoreNames.contains('files'))db.createObjectStore('files',{keyPath:'key'}).createIndex('time','time');
   if(!db.objectStoreNames.contains('misses'))db.createObjectStore('misses',{keyPath:'key'}).createIndex('time','time');
   if(!db.objectStoreNames.contains('prefs'))db.createObjectStore('prefs');
  };
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
 });
 $('clearCache').onclick=()=>resetCache().then(()=>{msg('Cache cleared')}).catch(()=>msg('Cache unavailable'));
 stats().catch(()=>msg('Cache unavailable'));
}
