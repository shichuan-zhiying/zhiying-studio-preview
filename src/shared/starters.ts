/** Original local writing exercises. Do not include a studio's client projects in this catalogue. */
export type StoryId = 'crane' | 'bird';
export type StarterStory = {
  name: string;
  genre: string;
  lead: string;
  seed: string;
  reference: string;
  fixed: string;
  sound: string;
  shots: [string, string, string, string][];
};
export const stories: Record<StoryId, StarterStory> = {
  crane: {
    name:'斩雨',
    genre:'东方武侠',
    lead:'她拔刀斩断了雨，整座城终于听见了求救声。',
    seed:'女刀客白岑十年前在山门失去了听觉。从那天起，城里的雨就没有停过。今天，她发现雨点打在刀鞘上的节奏，像极了师父当年教她的暗号。',
    reference:'水墨群山之间，戴宽檐竹笠的白衣成年女刀客站在画面右侧，黑色刀鞘系一缕红绸。山门陷在远处的雾里，朱红日蚀投下冷光，一只丹顶鹤穿过云海。用完整大色块写出雾气的层次，线条干净，少纹理。不要文字。',
    fixed:'宽檐竹笠、白衣、刀鞘上一缕红绸',
    sound:'风雨逐渐抽空低频。三短一长的敲击先用雨滴，再用刀柄，最后由地下传出。收刀那一刻只有一声呼吸。结尾的「救我」极远，音量要能用手机听清。',
    shots:[
      ['雨落刀鞘','特写，定镜','雨滴在黑色刀鞘上敲了三短一长。女刀客用指腹接住第五滴。','三短一长。没有配乐。'],
      ['山门下','背侧近景，跟手','她俯身，以刀柄轻叩石阶，同样三短一长。水洼里的倒影比她迟了一拍。','刀柄打在石头上。第四声从脚下回了两次。'],
      ['斩雨','远景，横移','她横刀切过屋檐投下的雨帘。雨被截成上下两层，半空露出倒悬的旧城。','出刀时骤然静音。红绸破风。'],
      ['井底','主观镜头，缓慢俯视','倒影的嘴形第一次动了。她把耳朵贴近雨水，水下的一只手也贴了过来。','倒影极轻地说「救我。」']
    ]
  },
  bird: {
    name:'云上邮差',
    genre:'科幻冒险',
    lead:'最后一班鲸船送到的，是一座城消失前的声音。',
    seed:'海水淹没旧城后，浮岛居民再也没听见地铁进站。实习邮差阿远每天替人分拣声音。今天他拿到一张没有收件人的车票，背面只印着「全城」。',
    reference:'群岛漂浮在晴朗的蓝色云海上方。穿金黄短夹克、肩挎棕皮邮袋的成年男邮差倚在高处等鲸船。一艘白色机械鲸穿越天光，金色涡轮藏在翅膀里。大块钴蓝阴影与暖色逆光，二维手绘动画，轮廓清楚。不要文字。',
    fixed:'黄色飞行夹克、棕色邮袋、白色鲸船',
    sound:'先用低沉的鲸鸣和风，过渡到售票钳清脆的咔嗒声。把报站和轮轨声从窄频推向环绕。末尾在脚步声中落一颗钢琴音。',
    shots:[
      ['靠站','仰拍大全景','白色鲸船停在浮岛边，橙色涡轮熄火。年轻邮差伸手，接到一张卷角旧车票。','鲸鸣下降，机舱锁扣弹开。'],
      ['收件人','俯拍特写','车票上没有人名，只有一张旧城地铁线路图。邮差望向远处没有轨道的天桥。','邮差疑惑地念「全城？」'],
      ['检票','肩后近景，轻推','邮差对着广播喇叭夹出一个圆孔。圆孔中映出地下列车驶进站台的灯。','咔嗒。报站声响起「列车即将进站。」'],
      ['等车的人','固定远景','屋顶的居民一个接一个站到天桥边，沿着早就不存在的黄线，整齐地退后了一步。','许多双鞋同时后退。留一秒空白。']
    ]
  },
};
export const starterId = (id:unknown): id is StoryId => id==='bird'||id==='crane';
export function starterDocuments(id:StoryId,name:string,aspect:string){
  const a=stories[id],wide=aspect==='16:9',ratio=wide?'横屏':aspect==='1:1'?'方形':'竖屏';
  const script=['# '+name,a.seed], table=['# '+name+' · 分镜表','','| 镜号 | 时间 | 景别 | 画面 | 声音 |','|---|---|---|---|---|'];
  const camera=['# 视频提示词',ratio+' '+aspect+'，手绘动画，参考图用于角色、色彩和美术风格。出现主角时保持 '+a.fixed+'。不同镜头独立构图，镜头内动作连贯，轮廓清楚。'];
  const voice=['# 配音与音乐',a.sound];
  a.shots.forEach(([title,framing,action,audio],idx)=>{
    const n=idx+1, range=(idx*5)+'秒到'+(n*5)+'秒';
    script.push('## '+String(n).padStart(2,'0')+'　'+title, action, audio);
    table.push('| '+n+' | '+range+' | '+framing+' | '+action+' | '+audio+' |');
    camera.push('## 第'+n+'组（'+range+'）','参考图：@图片1','### 分镜'+n+'（'+range+'）',framing+'。'+action+'不生成文字，留对白和配乐给后期。');
    voice.push(range+'　'+audio);
  });
  table.push('','主角造型　'+a.fixed);
  return {
   '剧本/剧本.md':script.join('\n\n'),
   '提示词/分镜.md':table.join('\n'),
   '提示词/图片提示词.md':['# 图片提示词','## 连续性锁','| 角色 | 锁面短语 |\n|---|---|\n| 主角 | '+a.fixed+' |','### @图片1 · 美术风格设定','尺寸：横版','```text\n'+a.reference+'\n```'].join('\n\n'),
   '提示词/视频提示词.md':camera.join('\n\n'),
   '提示词/配音音乐提示词.md':voice.join('\n\n'),
  };
}
