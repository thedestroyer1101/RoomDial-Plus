'use strict';
// Local lyric libraries are optional. Only matching files in the top directory are opened.
let folderHandle;
const folderEnabled=()=>store.folderOn==='1';
const lyricsLookupEnabled=()=>$('showLyrics').checked&&(folderEnabled()||onlineLyricsEnabled());
function folderUi(note){
 $('folderOff').hidden=!folderEnabled();
 $('folderPick').textContent=folderEnabled()?'Change folder':'Choose folder';
 $('folderStatus').textContent=note||(folderEnabled()?'Folder connected · Match by Artist - Title or Spotify track ID.':'Choose a dedicated lyrics folder to match tracks automatically.');
}
async function folderChanged(enabled){
 if(enabled)store.folderOn='1';else delete store.folderOn;
 folderUi();
 try{await resetCache()}catch{msg('Could not reset the lyric cache')}
 warmCurrent();
}
async function setupFolder(){
 if(!android&&!window.showDirectoryPicker){
   $('folderRow').hidden=true;
   $('folderStatus').textContent='Use Import lyrics in this browser.';
   delete store.folderOn;return;
 }
 folderUi();
 $('folderPick').onclick=async()=>{
   if(android){location.href='roomfolder://connect';return}
   try{
     const handle=await window.showDirectoryPicker({mode:'read'});
     await transact('prefs','readwrite',s=>s.put(handle,'lyrics'));
     folderHandle=handle;await folderChanged(true);
   }catch(e){if(e.name!=='AbortError')folderUi('Folder access unavailable. Use Import lyrics.')}
 };
 $('folderOff').onclick=async()=>{
   if(android){location.href='roomfolder://disconnect';return}
   folderHandle=null;
   try{await transact('prefs','readwrite',s=>s.delete('lyrics'))}catch{}
   await folderChanged(false);
 };
}
async function folderFiles(song){
 const names=[...new Set([song.artists?.[0]?.name,artists(song)].filter(Boolean).map(a=>a+' - '+song.name))];
 if(android){
   const params=new URLSearchParams({key:names[0]||'',full:names[1]||'',id:song.id||''});
   const response=await fetch('/library?'+params,{cache:'no-store'});
   const list=await response.json();
   if(!Array.isArray(list))throw Error('Missing access');
   return list;
 }
 if(!folderHandle)folderHandle=await transact('prefs','readonly',(s,done)=>{
   s.get('lyrics').onsuccess=e=>done(e.target.result);
 });
 if(!folderHandle||await folderHandle.queryPermission({mode:'read'})!=='granted')throw Error('Missing access');
 const keys=names.map(clean),list=[];
 for await(const [name,handle] of folderHandle.entries()){
   if(handle.kind!=='file')continue;
   const stem=name.replace(/(?:\.lyricsfile)?\.(?:yaml|yml|lyricsfile|ttml|lrc)$/i,'');
   if(stem===name||(!keys.includes(clean(stem))&&stem!==song.id))continue;
   const file=await handle.getFile();
   if(file.size<=262144)list.push({name,text:await file.text()});
   if(list.length===8)break;
 }
 return list;
}
async function folderSong(song){
 const list=await folderFiles(song);
 const rank=name=>/\.lrc$/i.test(name)?2:/\.ttml$/i.test(name)?1:0;
 let best;
 for(const file of list.sort((a,b)=>rank(a.name)-rank(b.name))){
   try{
     const rows=importTimed(file,file.text,true);
     const hit={...file,rows,status:'hit',kind:wordRows(rows)?'word':'line',local:true};
     if(wordRows(rows))return hit;
     if(!best)best=hit;
   }catch{}
 }
 return best;
}
