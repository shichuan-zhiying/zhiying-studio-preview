/* Same-origin local-study viewer embedded in the spatial workspace. */
(function(g){'use strict';const base=new URL('../',document.currentScript.src);let frame;
g.ZYVideoStudyOpenGaussian=async function(url,title){const source=new URL(url);if(source.origin!==location.origin||!decodeURIComponent(source.pathname).includes('/docs/东郊记忆/视频局部创作/'))throw Error('只能载入当前本机创作文件');const r=await fetch(source);if(!r.ok)throw Error('高斯文件读取失败');const blob=await r.blob();await ZYSpatialWorkspace.requestMode('gaussianStudio');await ZYGaussianStudio.importSource(blob,title+'.ply');};
function unmount(){if(frame){frame.src='about:blank';frame.remove();frame=null;}}
function mount(host){unmount();frame=document.createElement('iframe');frame.title='东郊记忆视频局部创作';frame.src=new URL('docs/东郊记忆/视频局部创作/index.html',base).href;frame.style.cssText='width:100%;height:1050px;border:0;border-radius:12px;background:#0b171e';host.replaceChildren(frame);}
ZYExt.register({id:'videoStudies',name:'视频局部创作',order:19,mount,unmount});})(window);
