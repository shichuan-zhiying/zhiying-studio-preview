import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { toClip } from '@shared/delivery';
import path from 'node:path';
import { atomicWriteText, atomicWriteJson, readJsonSafe } from '@main/storage/atomic';
import type { ProjectService } from './project-service';
import type { CanvasService } from './canvas-service';

// Original local walkthrough. No provider is used to create these documents.
export const exampleDocs: Record<string, string> = {
  '剧本/剧本.md': [
    '# 灯塔来信',
    '竖屏漫剧 · 20 秒 · 本地示例',
    '夜，旧灯塔。守灯人林晚刚拉下电闸，门缝里就滑进一封被海水浸透的信。',
    '她打开信封。纸上的字迹和她一模一样。',
    '林晚（轻声）　「明晚九点，别关灯。」',
    '钟声响起。她回头，墙上的日历向前翻了一天。',
    '海面沉入黑暗。林晚合上电闸，光束扫过礁石，照亮另一个抱着信封的自己。',
    '切黑。门外又响起三下敲门声。',
  ].join('\n\n'),
  '提示词/分镜.md': [
    '# 灯塔来信 · 分镜表',
    '| 镜号 | 时间 | 景别与运镜 | 动作与衔接 | 声音 |',
    '|---|---|---|---|---|',
    '| 01 | 0–5 秒 | 低机位近景，跟拍 | 左侧电闸落下，门右下滑入湿信封 | 断电声、风声 |',
    '| 02 | 5–10 秒 | 手部特写，微推 | 林晚拾起并拆开信封，视线向下 | 纸张摩擦、低声读信 |',
    '| 03 | 10–15 秒 | 过肩中景，移焦 | 视线转向墙上日历，纸页无风翻动 | 钟敲九下，海浪停歇 |',
    '| 04 | 15–20 秒 | 侧后方全景，横摇 | 合闸，远处礁石露出第二个林晚 | 电流声、三声敲门 |',
    '人物始终靠画面左侧。信封边缘有一处缺角，两位林晚穿同一件赭红色雨衣。',
  ].join('\n'),
  '提示词/图片提示词.md': [
    '# 图片提示词',
    '## 连续性锁\n| 编号 | 锁面短语 |\n|---|---|\n| A | 赭红色雨衣 |\n\n## 素材设定',
    '### @图片1 · 林晚角色设定',
    '尺寸：竖版',
    '```text\n成年守灯人，齐耳黑短发，赭红色雨衣，防水涂层，袖口两道白色反光条，左手戴旧铜表。冷调海港，纸张颗粒，硬边明暗，竖版 9:16。\n```',
    '### @图片2 · 灯塔场景',
    '尺寸：竖版',
    '```text\n旧灯塔值班室，左墙铜电闸，右侧木门与玻璃窗，圆形机械钟下挂日历，窗外可见一块三角礁石。深蓝雾气与暖黄光束，竖版 9:16。\n```',
    '### @图片3 · 湿信封道具',
    '尺寸：竖版',
    '```text\n象牙白旧信封，一角磨损，封口一枚暗红圆形火漆印，纸纤维吸水后边缘半透明。无文字，竖版 9:16。\n```',
  ].join('\n\n'),
  '提示词/视频提示词.md': [
    '# 视频提示词',
    '竖屏 9:16，深蓝海雾，暖黄灯束。保留手绘纸张质感，镜头稳定。',
    '## 第1组（0秒到5秒） · 熄灯',
    '参考图：@图片1、@图片2、@图片3',
    '### 分镜1（0秒到5秒）',
    '竖版 9:16。镜头跟随赭红色雨衣的袖口向下，铜闸咔嗒落下。门缝滑入湿信封，缓慢停在鞋尖。',
    '## 第2组（5秒到10秒） · 拆信',
    '参考图：@图片1、@图片3',
    '### 分镜2（5秒到10秒）',
    '竖版 9:16。左手铜表入画，指尖挑开暗红火漆，镜头慢慢推向她停住的手。林晚轻声读出信上的提醒。',
    '## 第3组（10秒到15秒） · 日历翻页',
    '参考图：@图片1、@图片2',
    '### 分镜3（10秒到15秒）',
    '竖版 9:16。林晚转头，焦点越过肩膀移到机械钟下，日历自己向前翻一页，末尾停顿半秒。',
    '## 第4组（15秒到20秒） · 礁石上的人',
    '参考图：@图片1、@图片2、@图片3',
    '### 分镜4（15秒到20秒）',
    '竖版 9:16。她抬手合闸，镜头跟随灯束摇向窗外。礁石上立着另一个穿赭红雨衣的林晚，手中同样握着湿信封。切黑。',
  ].join('\n\n'),
  '提示词/配音音乐提示词.md': [
    '# 配音与音乐',
    '林晚 · 成年女声，贴近话筒，声音压低，语气从困惑转为紧张。',
    '0–5 秒　风声从画面右侧进入，电闸落下后切掉低频嗡鸣。',
    '5–10 秒　纸张声后留半秒空白。林晚念出「明晚九点，别关灯。」在「九点」后停顿。',
    '10–15 秒　钟声与低音弦乐交叠，日历翻动时只保留纸页的声音。',
    '15–20 秒　电流由弱变强。第二个人影出现时音乐全停。切黑后留三次敲门声。',
  ].join('\n\n'),
};
let pending: Promise<string> | undefined;
type ImageJob = { n: number; name: string };
type SampleAssets = {
  collectImageJobs: (dir: string) => Promise<ImageJob[]>;
  jobKey: (j: ImageJob) => string;
};
const sampleId = 'lighthouse-v1';
const artwork = ['林晚角色设定', '灯塔场景', '湿信封道具'];
const sound = '素材/海雾与钟声.wav';
export function openExample(projects: ProjectService, canvas: CanvasService, resourcePath: string) {
  if (pending) return pending;
  pending = (async () => {
    const list = await projects.listProjects();
    const prefix = '示例 · 灯塔来信';
    let base = prefix,
      version = 2;
    for (const p of list.filter((p) => p.name.startsWith(prefix))) {
      const id = await readJsonSafe<{ source?: string }>(path.join(p.dirPath, '.workbench', '示例.json'), {});
      if (id.source === sampleId) return p.name;
    }
    while (list.some((p) => p.name === base)) base = prefix + ' ' + version++;
    const assets = path.join(resourcePath, 'assets', 'example');
    for (const file of [
      'storm.wav',
      'design-1.png',
      'design-2.png',
      'design-3.png',
      'boards-1.png',
      'boards-2.png',
      'boards-3.png',
      'boards-4.png',
    ]) {
      if (!(await fs.stat(path.join(assets, file)).catch(() => null))?.isFile())
        throw Error('示例素材不完整，请检查智影安装目录。');
    }
    const imageEngine = path.join(resourcePath, 'drama-workbench-engine', 'lib', 'images.mjs');
    const images = (await import(pathToFileURL(imageEngine).href)) as SampleAssets;
    const project = await projects.createProject({ name: base, kind: 'drama', aspectRatio: '9:16' });
    const root = project.dirPath;
    for (const [file, text] of Object.entries(exampleDocs))
      await atomicWriteText(path.join(root, file), text + '\n');
    const manifest = [];
    const items: Record<number, unknown> = {};
    for (const job of await images.collectImageJobs(root)) {
      if (!artwork[job.n - 1]) continue;
      const rel = '图片/图片' + job.n + '_' + artwork[job.n - 1] + '.png';
      await fs.copyFile(
        path.join(assets, 'design-' + job.n + '.png'),
        path.join(root, rel),
        fs.constants.COPYFILE_EXCL
      );
      const ref = {
        name: job.name,
        n: job.n,
        rel,
        key: images.jobKey(job),
        source: '本地示例',
        attempts: 0,
        problems: [],
      };
      manifest.push(ref);
      items[job.n] = { ...ref, state: '示例图', ready: true, attempt: 0, t: Date.now() };
    }
    await atomicWriteJson(path.join(root, '图片', '清单.json'), manifest);
    const stateFile = path.join(root, '.workbench', '状态.json');
    const state = await readJsonSafe<Record<string, unknown>>(stateFile, {});
    await atomicWriteJson(stateFile, { ...state, images: { items, progress: '' } });
    await fs.copyFile(path.join(assets, 'storm.wav'), path.join(root, sound), fs.constants.COPYFILE_EXCL);
    await atomicWriteJson(path.join(root, '.workbench', '对话.json'), [
      {
        role: 'assistant',
        time: new Date().toISOString(),
        example: sampleId,
        text: '**灯塔来信**\n\n林晚收到一封署名是自己的信。信上只写着一句「明晚九点，别关灯。」\n\n这集共 20 秒。点任一张分镜看大图，或打开画布里的剪辑器，试听海浪声和最后三次敲门声。',
      },
    ]);
    const doc = await canvas.syncFromProjectDocs(base);
    const frames = doc.nodes.filter((n) => n.data.kind === 'video_gen');
    for (const [i, node] of frames.entries()) {
      const rel = '图片/分镜首帧/镜头0' + (i + 1) + '.png';
      await fs.copyFile(
        path.join(assets, 'boards-' + (i + 1) + '.png'),
        path.join(root, rel),
        fs.constants.COPYFILE_EXCL
      );
      node.data.posterRel = rel;
      node.data.previewImageUrl = 'zy-media://local?path=' + encodeURIComponent(path.resolve(root, rel));
    }
    const pos = doc.nodes.find((n) => n.id === 'sync_script')?.position || { x: 80, y: 160 };
    doc.nodes.push(
      {
        id: 'sample_edit',
        type: 'studioNode',
        position: { x: pos.x, y: pos.y + 265 },
        data: {
          kind: 'editor',
          title: '20 秒分镜预演',
          status: 'idle',
          prompt: '调整镜头顺序、时长或声音后，可以导出静帧粗剪。',
          timelineClips: frames.map((n) => ({ ...toClip(n), fit: 'cover' as const })),
          soundtrackId: 'sample_sound',
          soundtrackGain: 0.76,
          zone: 'auto_workflow',
        },
      },
      {
        id: 'sample_sound',
        type: 'studioNode',
        position: { x: pos.x, y: pos.y + 570 },
        data: {
          kind: 'audio_voice',
          title: '海雾与钟声',
          prompt: '20 秒环境拟音，含水声、钟声和敲门声。',
          mediaRel: sound,
          previewAudioUrl: 'zy-media://local?path=' + encodeURIComponent(path.join(root, sound)),
          status: 'done',
          durationSec: 20,
          isImportedMedia: true,
          zone: 'auto_workflow',
        },
      }
    );
    const layout: Record<string, [number, number]> = {
      sync_script: [0, 0],
      sample_edit: [0, 270],
      sample_sound: [0, 570],
      sync_img_1: [389, 0],
      sync_img_2: [389, 424],
      sync_img_3: [653, 208],
      sync_vid_1: [1000, 0],
      sync_vid_2: [1260, 0],
      sync_vid_3: [1000, 424],
      sync_vid_4: [1260, 424],
    };
    for (const n of doc.nodes) if (layout[n.id]) n.position = { x: layout[n.id][0], y: layout[n.id][1] };
    doc.viewport = { x: 50, y: 72, zoom: 0.78 };
    const board = doc.boards?.find((b) => b.id === doc.activeBoardId);
    if (board) board.nodes = doc.nodes;
    await canvas.saveCanvas(base, doc);
    await atomicWriteJson(path.join(root, '.workbench', '示例.json'), { source: sampleId });
    return base;
  })().finally(() => {
    pending = undefined;
  });
  return pending;
}
