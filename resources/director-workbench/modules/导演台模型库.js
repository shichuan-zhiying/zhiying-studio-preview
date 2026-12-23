/* Original procedural blocking models; no downloaded third-party model assets. */
(function(){
 const catalog={'小汽车':[4.5,1.6,1.9],'大巴车':[11,3.2,2.5],'房屋':[6,5,5],'大楼':[10,20,10],'大厦':[16,48,12],'屋内平面图':[10,2.8,8],'树木':[3,5,3],'山体':[30,20,25],'湖泊':[20,.05,12],'草地':[20,.05,20],'太阳':[2,2,2],'月亮':[2,2,2],'马棚':[8,4.5,6]};
 function create(T,p){if(!Object.hasOwn(catalog,p.type))return null;const g=new T.Group();const material=c=>new T.MeshStandardMaterial({color:c,roughness:.7}),add=(geo,c,x,y,z)=>{const m=new T.Mesh(geo,material(c));m.position.set(x,y,z);g.add(m);return m;},box=(w,h,d,x,y,z,c='#899eaf')=>add(new T.BoxGeometry(w,h,d),c,x,y,z),sphere=(r,x,y,z,c)=>add(new T.SphereGeometry(r,20,12),c,x,y,z);
   switch(p.type){
    case '小汽车':case '大巴车':{const bus=p.type==='大巴车',L=bus?11:4.5,H=bus?3.2:1.6,W=bus?2.5:1.9;box(L,H*.55,W,0,H*.5,0,bus?'#d5ae64':'#4f9db7');box(L*.65,H*.4,W*.9,-L*.05,H*.9,0,'#a8d1df');for(const x of [-L*.32,L*.32])for(const z of [-W*.51,W*.51]){const w=add(new T.CylinderGeometry(bus?.52:.35,bus?.52:.35,.22,20),'#242c36',x,bus?.52:.35,z);w.rotation.x=Math.PI/2;}break;}
    case '大楼':case '大厦':{const d=catalog[p.type];box(...d,0,d[1]/2,0,'#637e95');for(let y=1.5;y<d[1];y+=2.8)for(const x of [-d[0]*.32,0,d[0]*.32]){const m=box(d[0]*.17,1.3,.03,x,y,d[2]/2+.02,'#b0dce7');m.userData.noCollision=true;}break;}
    case '房屋':case '马棚':{const barn=p.type==='马棚',w=barn?8:6,h=barn?3:3.2,d=barn?6:5;box(w,h,.18,0,h/2,-d/2,'#b9ad94');box(.18,h,d,-w/2,h/2,0,'#b9ad94');box(.18,h,d,w/2,h/2,0,'#b9ad94');for(const x of [-w*.35,w*.35])box(w*.3,h,.18,x,h/2,d/2,'#b9ad94');box(w*.4,.7,.18,0,h-.35,d/2,'#b9ad94');const roof=add(new T.ConeGeometry(w*.76,1.8,4),'#77544d',0,h+.7,0);roof.rotation.y=Math.PI/4;roof.scale.z=d/w;break;}
    case '屋内平面图':box(10,.1,8,0,.05,0,'#c6c3ba');for(const x of [-5,5])box(.15,2.8,8,x,1.4,0);for(const z of [-4,4])box(10,2.8,.15,0,1.4,z);box(.15,2.8,3,0,1.4,-2.5);box(.15,2.8,3,0,1.4,2.5);box(4,2.8,.15,3,1.4,0);break;
    case '树木':add(new T.CylinderGeometry(.2,.35,3,12),'#87634c',0,1.5,0);sphere(1.5,0,3.5,0,'#4f815d');break;
    case '山体':{const m=add(new T.ConeGeometry(15,20,7),'#7a8f84',0,10,0);m.scale.z=.83;break;}
    case '湖泊':{const m=add(new T.CylinderGeometry(10,10,.04,64),'#348dab',0,.03,0);m.scale.z=.6;m.userData.noCollision=true;break;}
    case '草地':{const m=box(20,.04,20,0,.02,0,'#658d50');m.userData.noCollision=true;break;}
    case '太阳':case '月亮':{const sun=p.type==='太阳',m=sphere(1,0,1,0,sun?'#ffe29a':'#d1dcee');m.material.emissive.set(sun?'#ffa93b':'#64778f');m.material.emissiveIntensity=sun?1:.25;m.userData.noCollision=true;break;}
   }return g;
 }
 window.ZYDirectorModels={catalog,create};
})();
