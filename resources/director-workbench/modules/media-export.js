/* Original local canvas export. No remote service or codec dependency. */
(function(){
  'use strict';
  window.ZYMediaExport={
    lockUI(container,except){const controls=[...container.querySelectorAll('button,input,select,textarea')].filter(el=>el.id!==except),values=controls.map(el=>el.disabled);controls.forEach(el=>el.disabled=true);return ()=>controls.forEach((el,i)=>el.disabled=values[i]);},
    download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),60000);},
    async record({canvas,duration=6,fps=24,renderAt,onProgress=()=>{},signal}){
      if(!window.MediaRecorder||!canvas.captureStream)throw Error('此浏览器不支持本地视频导出');
      if(signal?.aborted)throw new DOMException('已取消','AbortError');
      duration=Number(duration);if(!Number.isFinite(duration)||duration<.1||duration>Number.MAX_SAFE_INTEGER/1000)throw Error('导出时长需为有效正数');
      const mime=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm','video/mp4'].find(x=>MediaRecorder.isTypeSupported(x));
      if(!mime)throw Error('此浏览器没有可用的视频编码器');
      renderAt(0);
      const stream=canvas.captureStream(fps),chunks=[],recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:6000000});
      let raf=0,timer=0,settled=false;
      return new Promise((resolve,reject)=>{
        const clean=()=>{cancelAnimationFrame(raf);clearTimeout(timer);signal?.removeEventListener('abort',abort);document.removeEventListener('visibilitychange',visibility);stream.getTracks().forEach(t=>t.stop());};
        const fail=e=>{if(settled)return;settled=true;clean();try{if(recorder.state!=='inactive')recorder.stop();}catch(_){}reject(e);};
        const abort=()=>fail(new DOMException('导出已取消','AbortError'));
        const visibility=()=>{if(document.hidden)fail(Error('页面进入后台，导出已取消；请保持窗口可见后重试'));};
        signal?.addEventListener('abort',abort,{once:true});document.addEventListener('visibilitychange',visibility);
        recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};recorder.onerror=e=>fail(e.error||Error('视频编码失败'));
        recorder.onstop=async()=>{if(settled)return;settled=true;clean();try{let blob=new Blob(chunks,{type:recorder.mimeType});if(!blob.size)throw Error('导出文件为空');if(blob.type.includes('webm'))blob=await ZYWebMDuration.fix(blob,duration);resolve({blob,extension:blob.type.includes('mp4')?'mp4':'webm',duration,fps});}catch(e){reject(e);}};
        try{recorder.start(200);const start=performance.now();const tick=now=>{if(settled)return;try{const t=Math.max(0,Math.min(duration,(now-start)/1000));renderAt(t);onProgress(t/duration);if(t>=duration){recorder.stop();return;}raf=requestAnimationFrame(tick);}catch(e){fail(e);}};raf=requestAnimationFrame(tick);timer=setTimeout(()=>fail(Error('视频导出超时')),Math.min(2147483647,duration*1000+15000));}catch(e){fail(e);}
      });
    }
  };
})();
