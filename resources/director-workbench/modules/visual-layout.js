/* Fit previews to their actual host, preserving film aspect ratios. */
(function(){
 let observer,resizeObserver,frame=0;
 function attach(host){observer?.disconnect();resizeObserver?.disconnect();cancelAnimationFrame(frame);
   function fit(){cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{if(!host.isConnected)return;let changed=false;for(const el of host.querySelectorAll('#p3StageWrap,#plStage,#wpCanvasBox,#lpStageWrap')){
     const raw=el.style.aspectRatio||getComputedStyle(el).aspectRatio||'16 / 9',parts=raw.split('/').map(Number),r=parts.length===2?parts[0]/parts[1]:Number(raw)||16/9;
     const parentStyle=getComputedStyle(el.parentElement),maxW=el.parentElement.clientWidth-(parseFloat(parentStyle.paddingLeft)||0)-(parseFloat(parentStyle.paddingRight)||0),maxH=Math.max(210,Math.min(440,innerHeight*.44));if(!maxW)continue;const w=Math.max(1,Math.min(maxW,maxH*r,760)),h=w/r;
     for(const [k,v]of [['width',w.toFixed(2)+'px'],['height',h.toFixed(2)+'px']])if(el.style.getPropertyValue(k)!==v||el.style.getPropertyPriority(k)!=='important'){el.style.setProperty(k,v,'important');changed=true;}
   }if(changed)window.dispatchEvent(new Event('resize'));});}
   observer=new MutationObserver(fit);observer.observe(host,{childList:true,subtree:true,attributes:true,attributeFilter:['style']});resizeObserver=new ResizeObserver(fit);resizeObserver.observe(host);fit();
 }
 window.ZYVisualLayout={attach};
})();
