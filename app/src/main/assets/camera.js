'use strict';
const camera=(()=>{
 const page=$('selfie'),canvas=$('photo'),snap=$('shutter');
 let version=0,stream,video,frame,countdown,stampOn=store.stampCam!=='0',delay=false;
 $('stampCam').setAttribute('aria-pressed',stampOn);
 $('stampCam').onclick=()=>{stampOn=!stampOn;store.stampCam=stampOn?'1':'0';$('stampCam').setAttribute('aria-pressed',stampOn)};
 $('timerCam').onclick=()=>{delay=!delay;$('timerCam').setAttribute('aria-pressed',delay)};
 function stop(reason='Camera paused'){
   version++;
   clearTimeout(frame);clearTimeout(countdown);
   if(stream)stream.getTracks().forEach(t=>t.stop());
   if(video){video.pause();video.srcObject=null}
   stream=video=null;
   canvas.width=canvas.height=0;
   $('count').textContent='';snap.disabled=true;
   $('camNote').textContent=reason;$('camInfo').hidden=false;$('retryCam').hidden=false;$('hud').hidden=true;
 }
 function valid(n){return version===n&&!page.hidden&&!document.hidden}
 async function start(){
   if(page.hidden||document.hidden)return;
   stop('Opening camera…');$('retryCam').hidden=true;
   const n=version;
   try{
     const feed=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:android?{exact:'user'}:'user',width:{ideal:640},height:{ideal:480},frameRate:{ideal:15,max:20}}});
     if(!valid(n)){feed.getTracks().forEach(t=>t.stop());return}
     stream=feed;
     feed.getVideoTracks()[0].onended=()=>{if(version===n)stop('Camera disconnected')};
     video=document.createElement('video');video.muted=true;video.playsInline=true;video.srcObject=feed;
     await video.play();
     if(!valid(n))return;
     const w=640,h=480;
     canvas.width=w;canvas.height=h;
     const ctx=canvas.getContext('2d',{willReadFrequently:true,alpha:false});
     const edge=ctx.createRadialGradient(320,240,140,320,240,410);
     edge.addColorStop(0,'transparent');edge.addColorStop(1,'rgba(18,4,32,.4)');
     function paint(){
       if(!valid(n))return;
       if(video.readyState>=2&&video.videoWidth){
         const scale=Math.max(w/video.videoWidth,h/video.videoHeight),x=video.videoWidth*scale,y=video.videoHeight*scale;
         ctx.setTransform(-1,0,0,1,w,0);ctx.drawImage(video,(w-x)/2,(h-y)/2,x,y);ctx.resetTransform();
         const pixels=ctx.getImageData(0,0,w,h),d=pixels.data;
         // Compact-camera colour cast, coarse tonal steps and luminance noise.
         for(let i=0;i<d.length;i+=4){
           const noise=(Math.random()-.5)*20,avg=(d[i]+2*d[i+1]+d[i+2])/4;
           d[i]=Math.round((1.24*d[i]-.11*avg-6+noise)/5)*5;
           d[i+1]=Math.round((1.16*d[i+1]-.08*avg-3+noise)/5)*5;
           d[i+2]=Math.round((1.05*d[i+2]-.11*avg+12+noise)/7)*7;
         }
         ctx.putImageData(pixels,0,0);ctx.fillStyle=edge;ctx.fillRect(0,0,w,h);
         if(stampOn){
           const today=new Date(),pad=v=>String(v).padStart(2,'0');
           const date=pad(today.getMonth()+1)+' '+pad(today.getDate())+" '"+pad(today.getFullYear()%100);
           ctx.font='bold 24px monospace';ctx.textAlign='right';
           ctx.fillStyle='#55230f';ctx.fillText(date,616,456);ctx.fillStyle='#ff9d44';ctx.fillText(date,615,454);
         }
         if(!$('camInfo').hidden){$('camInfo').hidden=true;$('hud').hidden=false;snap.disabled=false}
       }
       frame=setTimeout(paint,70);
     }
     paint();
   }catch(e){if(version===n)stop(e.name==='NotAllowedError'?'Allow camera access in settings and try again.':'Front camera unavailable. Close other camera apps and retry.')}
 }
 snap.onclick=()=>{
   const n=version;
   if(!valid(n)||!stream)return;
   snap.disabled=true;
   function shoot(left){
     if(document.body.classList.contains("switching")){$("count").textContent="";snap.disabled=false;return}
     if(!valid(n))return;
     $('count').textContent=left||'';
     if(left){countdown=setTimeout(()=>shoot(left-1),1000);return}
     try{
       const url=canvas.toDataURL('image/jpeg',.74);
       if(android)window.Photos.save(url.split(',')[1]);
       else{const a=document.createElement('a');a.href=url;a.download='RoomDial-'+Date.now()+'.jpg';a.click()}
       canvas.animate([{opacity:.15},{opacity:1}],200);
     }catch(e){msg('Could not save photo')}
     snap.disabled=false;
   }
   shoot(delay?3:0);
 };
 $('retryCam').onclick=start;
 function pause(){if(!page.hidden||stream)stop()}
 document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
 window.addEventListener('pagehide',pause);
 window.pauseSelfie=pause;
 return {start,stop};
})();
