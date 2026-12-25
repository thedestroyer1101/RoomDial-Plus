'use strict';
const clean=s=>String(s||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
const wordRows=rows=>rows.some(row=>row.timed);
function timedRows(lines){
 if(!Array.isArray(lines)||lines.length>4096)throw Error();
 const rows=[];
 let budget=262144;
 for(const line of lines){
  const list=line?.words;
  const start=line?.start_ms??list?.[0]?.start_ms;
  if(!Number.isFinite(start))continue;
  let words=[],timed=false;
  if(Array.isArray(list)&&list.length&&list.length<=512){
   if((budget-=list.length)<0)throw Error();
   if(list.every((w,i)=>typeof w?.text==='string'&&Number.isFinite(w.start_ms)&&(!i||w.start_ms>=list[i-1].start_ms))){
    words=list.map(w=>({start:w.start_ms,text:w.text}));
    timed=true;
   }
  }
  if(!timed&&typeof line.text==='string'&&line.text.trim())words=[{start,text:line.text}];
  for(const w of words)if((budget-=w.text.length)<0)throw Error();
  rows.push({start,words,timed,end:Number.isFinite(line.end_ms)&&line.end_ms>start?line.end_ms:undefined});
 }
 if(!rows.some(r=>r.words.length))throw Error();
 return rows.sort((a,b)=>a.start-b.start);
}
function ttmlTime(s){
 if(!s)return;
 if(/^\d+(\.\d+)?ms$/.test(s))return parseFloat(s);
 if(/^\d+(\.\d+)?s$/.test(s))return Math.round(parseFloat(s)*1000);
 if(/^(\d+:)?\d+:\d+(\.\d+)?$/.test(s))return Math.round(s.split(':').reduce((t,n)=>60*t+Number(n),0)*1000);
}
function parseTtml(text){
 if(/<!DOCTYPE/i.test(text))throw Error();
 const xml=new DOMParser().parseFromString(text,'application/xml');
 if(xml.documentElement.localName!=='tt')throw Error();
 const lines=[];
 for(const p of xml.getElementsByTagNameNS('*','p')){
  let plain='',words=[];
  function walk(el){
   for(const node of el.childNodes){
    if(node.nodeType===3){
     const t=node.data.replace(/\s+/g,' ');
     plain+=t;if(words.length)words[words.length-1].text+=t;
    }else if(node.localName==='span' && !Array.from(node.attributes).some(a=>a.localName==='role'&&/bg|translat|roman/i.test(a.value))){
     const start_ms=ttmlTime(node.getAttribute('begin'));
     if(start_ms==null)walk(node);
     else{words.push({text:node.textContent,start_ms});plain+=node.textContent}
    }
   }
  }
  walk(p);
  lines.push({text:plain,words,start_ms:ttmlTime(p.getAttribute('begin')),end_ms:ttmlTime(p.getAttribute('end'))});
 }
 return timedRows(lines);
}
function importTimed(file,text,parseOnly=false){
 let artist,title,rows,kind;
 const stem=file.name.replace(/(?:\.lyricsfile)?\.(?:yaml|yml|lyricsfile|ttml|lrc)$/i,'');
 const split=stem.indexOf(' - ');
 if(/\.lrc$/i.test(file.name)){
  artist=text.match(/^\s*\[ar:([^\]]+)\]/im)?.[1];title=text.match(/^\s*\[ti:([^\]]+)\]/im)?.[1];
  rows=parseLrc(text);kind='lrc';
 }else if(/\.ttml$/i.test(file.name)){
  rows=parseTtml(text);kind='ttml';
 }else if(/\.(yaml|yml|lyricsfile)$/i.test(file.name)){
  const doc=jsyaml.load(text,{schema:jsyaml.JSON_SCHEMA});
  artist=doc.metadata?.artist;title=doc.metadata?.title;rows=timedRows(doc.lines);kind='yaml';
 }else throw Error();
 if(split>0){artist=artist||stem.slice(0,split);title=title||stem.slice(split+3)}
 if(parseOnly){if(!rows.some(c=>c.words.length))throw Error();return rows}
 if(!artist?.trim()||!title?.trim()||!rows.some(c=>c.words.length))throw Error();
 const key=lyricKey(artist,title);
 if(kind==='lrc')store.setItem(key,text);
 else store.setItem(lrcPrefix+kind+':'+key,JSON.stringify(rows));
}
function localRows(song){
 const keys=[...new Set([song.artists?.[0]?.name,artists(song)].filter(Boolean).map(a=>lyricKey(a,song.name)))];
 let fallback=[];
 for(const kind of ['yaml','ttml','lrc'])for(const key of keys){
  const raw=store.getItem(kind==='lrc'?key:lrcPrefix+kind+':'+key);
  if(!raw)continue;
  try{
   const rows=kind==='lrc'?parseLrc(raw):JSON.parse(raw);
   if(wordRows(rows))return rows;
   if(!fallback.length)fallback=rows;
  }catch{}
 }
 return fallback;
}
const projectURL = 'https://github.com/thedestroyer1101/RoomDial';
const lrclibAppId = 'wg_Zascj9TgVAG6lBIQ2u37_NS57immqqNEXZs_Gkx8';
let blockedUntil=0;
function parseRetryAfter(value){
 if(!value)return 60;
 const seconds=Number(value);
 if(Number.isFinite(seconds)&&seconds>=0)return seconds;
 const dateMs=Date.parse(value);
 if(Number.isFinite(dateMs))return Math.max(1,Math.ceil((dateMs-Date.now())/1000));
 return 60;
}
async function catalogFetch(url,signal,method='GET'){
 const headers={};
 if(new URL(url).origin==='https://lrclib.net'){
  if(!projectURL)throw Error('No public project URL configured');
  headers['Lrclib-Client']='RoomDial v1.0 ('+projectURL+')';
  if(lrclibAppId)headers['Lrclib-App-Id']=lrclibAppId;
 }
 const r=await fetch(url,{method,signal,headers,credentials:'omit',referrerPolicy:'no-referrer'});
 if(r.status===429||r.status===503){
  blockedUntil=Date.now()+1000*parseRetryAfter(r.headers.get('Retry-After'));
  const err=Error('LRCLIB rate limit');
  err.code='rate_limit';
  throw err;
 }
 if(r.status===404)return null;
 if(!r.ok)throw Error('LRCLIB HTTP '+r.status);
 return r.json();
}
function parseLrclibPayload(record){
 if(!record||record.instrumental)return null;
 let fallback=null;
 if(typeof record.lyricsfile==='string'&&record.lyricsfile.trim()){
  try{
   const doc=jsyaml.load(record.lyricsfile,{schema:jsyaml.JSON_SCHEMA});
   const rows=timedRows(doc?.lines);
   if(rows.some(r=>r.words.length)){
    const result={
     id:record.id,
     kind:wordRows(rows)?'word':'line',
     name:(record.id??'lrclib')+'.lyricsfile.yaml',
     text:record.lyricsfile,
     rows
    };
    if(result.kind==='word')return result;
    fallback=result;
   }
  }catch{}
 }
 if(typeof record.syncedLyrics==='string'&&record.syncedLyrics.trim()){
  try{
   const rows=parseLrc(record.syncedLyrics);
   if(rows.some(r=>r.words.length)){
    const result={
     id:record.id,
     kind:wordRows(rows)?'word':'line',
     name:(record.id??'lrclib')+'.lrc',
     text:record.syncedLyrics,
     rows
    };
    if(result.kind==='word'||!fallback)return result;
   }
  }catch{}
 }
 return fallback;
}
async function fetchSyncedLyrics(song,signal){
 const artist=song?.artists?.[0]?.name;
 if(!artist||!song?.name||!song?.duration_ms)return {status:'invalid',reason:'missing track details'};
 if(!projectURL)return {status:'error',reason:'set projectURL in catalog.js'};
 if(Date.now()<blockedUntil)return {status:'rate_limited',reason:'LRCLIB rate limit · try later'};
 const q=new URLSearchParams({track_name:song.name,artist_name:artist});
 let records;
 try{
  records=await catalogFetch('https://lrclib.net/api/v2/search?'+q,signal);
 }catch(e){
  if(e?.code==='rate_limit')return {status:'rate_limited',reason:'LRCLIB rate limit · try later'};
  if(signal?.aborted)return {status:'aborted',reason:'cancelled'};
  return {status:'error',reason:'LRCLIB unavailable'};
 }
 if(!Array.isArray(records)||!records.length)return {status:'miss',reason:'no synced match'};
 const targetTitle=clean(song.name);
 const targetArtists=[clean(artist),clean(artists(song))];
 const targetAlbum=clean(song.album?.name);
 const matches=records.filter(r=>
  r&&!r.instrumental&&
  Number.isFinite(r.duration)&&
  clean(r.trackName)===targetTitle&&
  targetArtists.includes(clean(r.artistName))&&
  Math.abs(r.duration*1000-song.duration_ms)<=2000
 );
 const score=r=>(clean(r.albumName)===targetAlbum?0:3000)+Math.abs(r.duration*1000-song.duration_ms);
 const wordMatch=matches.filter(r=>r.hasWordSync===true&&r.id!=null).sort((a,b)=>score(a)-score(b))[0];
 const lineMatch=matches.filter(r=>r.hasWordSync!==true&&r.hasSyncedLyrics===true&&r.id!=null).sort((a,b)=>score(a)-score(b))[0];
 const candidates=[wordMatch,lineMatch].filter(Boolean);
 if(!candidates.length)return {status:'miss',reason:'no synced match'};
 for(const candidate of candidates){
  let full;
  try{
   full=await catalogFetch('https://lrclib.net/api/get/'+encodeURIComponent(candidate.id),signal);
  }catch(e){
   if(e?.code==='rate_limit')return {status:'rate_limited',reason:'LRCLIB rate limit · try later'};
   if(signal?.aborted)return {status:'aborted',reason:'cancelled'};
   return {status:'error',reason:'LRCLIB unavailable'};
  }
  const parsed=parseLrclibPayload(full);
  if(parsed)return {status:'hit',...parsed};
 }
 return {status:'miss',reason:'no synced match'};
}
