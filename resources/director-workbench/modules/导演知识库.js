/* Product-authored operational cards, with read/implemented boundaries. */
(function(){
 const cards=[
  {title:'追逐：路线先于镜头',type:'chase',text:'先交代前进方向，再跟随身体与脚步，最后看到制动和终点。步态按位移取相位；原时间线保留，生成独立试验片段。',status:'本机可执行'},
  {title:'攻防：双方共享同一事件',type:'fight',text:'保留起势、有效距离、手部防线、回应与收势。当前是六秒基本排练，复杂招式需要动捕或进一步人工编排。',status:'基础排练可执行'},
  {title:'对话：空间与眼线',type:'dialogue',text:'关系主镜交代两人位置，正反打保留同侧轴线和视线空间；切换摄影机不改变角色世界位置。',status:'本机可执行'},
  {title:'情绪：靠近有原因',type:'emotion',text:'推近发生在注意与情绪改变时，尾部留出反应。焦距、距离、起幅、落幅都有具体值。',status:'本机可执行'},
  {title:'揭示：分配观众知道的信息',type:'reveal',text:'先给局部线索，再改变观看范围；需要时保留遮挡与负空间，避免无理由环绕。',status:'镜头方案可执行'},
  {title:'动作审阅：检查中段与结果',type:'action',text:'用全身安全机位检查脚步、身体轮廓与接触。提示词、字段齐全或单张分镜不代表整段动作已经成立。',status:'人工检查配合预演'},
 ];
 window.ZYDirectorKnowledge={mount(host,{prepare,context,prompt}){const box=document.createElement('section');box.className='learning-card';const h=document.createElement('h3');h.textContent='导演方法库 · 从资料到可执行预演';const desc=document.createElement('p');desc.textContent='阅读记录、实现状态和成片质量分别核验。以下为本产品原创方法卡；不执行第三方技能脚本。';box.append(h,desc);const list=document.createElement('div');list.className='learning-shot-grid';for(const c of cards){const article=document.createElement('article'),title=document.createElement('strong'),p=document.createElement('p'),b=document.createElement('button');title.textContent=c.title;p.textContent=c.text;b.textContent='生成方案 · '+c.status;b.onclick=()=>{try{prepare(ZYFilmCore.toPlan(context().scene,{type:c.type,brief:prompt()||c.title}));}catch(e){box.querySelector('[role=status]').textContent=e.message;}};article.append(title,p,b);list.append(article);}const status=document.createElement('p');status.setAttribute('role','status');const source=document.createElement('a');source.href='./resources/导演学习核验.json';source.target='_blank';source.rel='noopener';source.textContent='查看来源、版本与逐项阅读核验';box.append(list,status,source);host.append(box);return box;},cards};
})();
