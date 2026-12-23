/* Original fixed-time canvas export wrapper; Mediabunny remains an unmodified MPL-2.0 dependency. */
(function(){
 'use strict';const fallback=ZYMediaExport.record.bind(ZYMediaExport);
 ZYMediaExport.record=async function(options){
   const {canvas,renderAt,signal,onProgress=()=>{}}=options,fps=Math.max(1,Math.min(60,Math.round(options.fps||24))),duration=Number(options.duration??6);
   if(!Number.isFinite(duration)||duration<.1||duration>Number.MAX_SAFE_INTEGER/1000)throw Error('导出时长需为有效正数');
   if(signal?.aborted)throw new DOMException('已取消','AbortError');
   if(typeof VideoEncoder!=='function')return fallback(options);
   const B=await import('../resources/vendor/mediabunny/mediabunny.min.mjs');
   const codec=await B.getFirstEncodableVideoCodec(['vp9','vp8'],{width:canvas.width,height:canvas.height});
   if(!codec)return fallback(options);
   const target=new B.BufferTarget(),output=new B.Output({format:new B.WebMOutputFormat(),target}),source=new B.CanvasSource(canvas,{codec,quality:new B.Quality({bitrate:6000000})});output.addVideoTrack(source,{frameRate:fps});
   let cancelled=false;const abort=()=>{cancelled=true;output.cancel().catch(()=>{});};signal?.addEventListener('abort',abort,{once:true});
   const check=()=>{if(cancelled||signal?.aborted)throw new DOMException('导出已取消','AbortError');};
   try{check();await output.start();const frames=Math.ceil(duration*fps);for(let i=0;i<frames;i++){check();await renderAt(i/fps);await source.add(i/fps,Math.min(1/fps,duration-i/fps));onProgress((i+1)/frames);await new Promise(resolve=>setTimeout(resolve,0));}check();await output.finalize();return{blob:new Blob([target.buffer],{type:'video/webm'}),extension:'webm',fps,duration,frames,mode:'frame-exact'};
   }catch(e){await output.cancel().catch(()=>{});throw e;}finally{signal?.removeEventListener('abort',abort);source.close();}
 };
})();
