// 项目文件夹结构、可配置的工作流程，以及据此生成的给模型的工作说明。
//
// <保存位置>/<项目名>/
//   剧本/剧本.md
//   提示词/分镜.md  图片提示词.md  视频提示词.md  配音音乐提示词.md  （以及自定义阶段的文档）
//   图片/            所有生成的图片（验收报告在 图片/验收/）
//   最终文档/        汇总交付文档
//   .workbench/      对话记录、状态、运行日志、版本快照、skills（内部使用）
//   .claude/CLAUDE.md  给 Claude 的工作说明（Claude Code 会自动读取）

export const IMG_DIR = '图片';
export const FINAL_DIR = '最终文档';
export const META = '.workbench';
export const SKILLS = `${META}/skills`;

// 核心阶段：key 固定（生图读 image、自动核对读 image/storyboard/video/sound），剧本和图片提示词不能停用
export const CORE = {
  story: { file: '剧本/剧本.md', locked: true },
  storyboard: { file: '提示词/分镜.md' },
  image: { file: '提示词/图片提示词.md', locked: true },
  video: { file: '提示词/视频提示词.md' },
  sound: { file: '提示词/配音音乐提示词.md' },
};

export const DEFAULT_STAGES = [
  { key: 'story', title: '剧本', skills: ['seedance-storyboard-s1'], enabled: true, checkpoint: true,
    desc: '剧本', instructions: '按 skill 的"流程 A 故事润色"整理剧本。' },
  { key: 'storyboard', title: '分镜', skills: ['drama-scene-blocking'], enabled: true, checkpoint: false,
    desc: '镜头表 + 场景空间圣经 + 人物站位 / 机位路线 + 镜头状态交接', instructions: '' },
  { key: 'image', title: '图片提示词', skills: ['drama-asset-image-prompts', 'drama-scene-blocking'], enabled: true, checkpoint: false,
    desc: '人物 / 场景 / 道具资产图 + 俯视站位图 + 每镜首帧关键帧', instructions: '首帧关键帧部分参考 drama-scene-blocking。' },
  { key: 'video', title: '视频提示词', skills: ['seedance-storyboard-s1'], enabled: true, checkpoint: false,
    desc: 'Seedance 2.5 分镜视频提示词', instructions: '按 skill 的"流程 B"生成分镜视频提示词。' },
  { key: 'sound', title: '配音音乐提示词', skills: ['drama-sound-music-prompts'], enabled: true, checkpoint: false,
    desc: '逐镜音效、配乐、混音', instructions: '' },
];

const safeName = (s) => String(s).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30) || '文档';
const fileOf = (st) => CORE[st.key]?.file || `提示词/${safeName(st.title)}.md`;

// 规范化用户保存的流程（补全核心阶段、去掉非法项）
export function normalizeStages(stages) {
  const list = Array.isArray(stages) && stages.length ? stages : DEFAULT_STAGES;
  const out = [];
  const seen = new Set();
  for (const s of list) {
    if (!s || typeof s.key !== 'string' || seen.has(s.key)) continue;
    if (!CORE[s.key] && !/^custom_[a-z0-9]+$/i.test(s.key)) continue;
    seen.add(s.key);
    const d = DEFAULT_STAGES.find((x) => x.key === s.key) || {};
    out.push({
      key: s.key,
      title: String(s.title || d.title || '新阶段').trim().slice(0, 20),
      desc: String(s.desc ?? d.desc ?? '').slice(0, 200),
      skills: Array.isArray(s.skills) ? s.skills.filter((x) => typeof x === 'string').slice(0, 6) : (d.skills || []),
      instructions: String(s.instructions ?? '').slice(0, 2000),
      enabled: CORE[s.key]?.locked ? true : s.enabled !== false,
      checkpoint: !!s.checkpoint,
    });
  }
  for (const d of DEFAULT_STAGES) if (CORE[d.key].locked && !seen.has(d.key)) out.splice(d.key === 'story' ? 0 : out.length, 0, { ...d });
  // 剧本永远第一个
  const i = out.findIndex((s) => s.key === 'story');
  if (i > 0) out.unshift(...out.splice(i, 1));
  // 自定义阶段文档名不能重复
  const files = new Set();
  for (const s of out) { let f = fileOf(s), n = 2; while (files.has(f)) f = `提示词/${safeName(s.title)}_${n++}.md`; s.file = f; files.add(f); }
  return out;
}

// 当前生效的文档列表与工作说明（live binding：其他模块 import 后会随 applyWorkflow 更新）
export let STAGES = normalizeStages(DEFAULT_STAGES);
export let DOCS = [];
export let GUIDE = '';
export const docByKey = (k) => DOCS.find((d) => d.key === k);

export function applyWorkflow(stages) {
  STAGES = normalizeStages(stages);
  DOCS = STAGES.filter((s) => s.enabled).map((s) => ({ key: s.key, title: s.title, file: s.file, skill: s.skills[0] || '', skills: s.skills }));
  GUIDE = buildGuide(DOCS, STAGES);
  return STAGES;
}

const sk = (name) => `${SKILLS}/${name}/SKILL.md`;

function buildGuide(docs, stages) {
  const st = (k) => stages.find((s) => s.key === k);
  const has = (k) => docs.some((d) => d.key === k);
  const rows = docs.map((d) => {
    const s = st(d.key);
    return `| ${d.title}${s.desc && s.desc !== d.title ? `（${s.desc}）` : ''} | ${d.file} | ${d.skills.length ? d.skills.map(sk).join('、') : '（无，按常识完成）'} |`;
  }).join('\n');
  const extra = docs.map((d) => ({ d, s: st(d.key) })).filter((x) => x.s.instructions.trim()).map((x) => `- 《${x.d.title}》：${x.s.instructions.trim()}`).join('\n');
  const rest = docs.filter((d) => d.key !== 'story');
  // 按"检查点"把后续文档分组：每组写完后停下请用户检查
  const groups = [];
  let cur = [];
  for (const d of rest) { cur.push(d.title); if (st(d.key).checkpoint) { groups.push(cur); cur = []; } }
  if (cur.length) groups.push(cur);
  const flow = groups.length
    ? groups.map((g, i) => `   ${i === 0 ? '用户确认剧本后' : '用户确认上一组后'}，在同一轮里按顺序写：${g.join(' → ')}${i < groups.length - 1 ? '，写完先停下请用户检查' : ''}。`).join('\n')
    : '   本流程只有剧本一份文档。';
  const fmt = [];
  if (has('image')) {
    fmt.push(`- 图片提示词文档里，每一张要生成的图单独一个三级标题，写成"### @图片N · 名称"（N 从 1 连续编号，即上传序号）；标题下一行写"尺寸：横版"或"尺寸：竖版"或"尺寸：方形"；需要以其他图为参考的，再写一行"参考：@图片1、@图片3"（只能引用编号更小的图；没有参考就不写这一行）；然后紧跟且只跟一个 \`\`\`text 代码块，里面是可直接复制的完整提示词。其他小节不要用"### @图片"开头的标题。`);
    const lockDocs = ['分镜', '视频提示词'].filter((t) => docs.some((d) => d.title === t || (t === '分镜' && d.key === 'storyboard') || (t === '视频提示词' && d.key === 'video')));
    fmt.push(`- 图片提示词文档里有一个"## 连续性锁"小节，表格列为：锁 ID | 对象 | 锁面短语 | 生效镜头。锁面短语单元格只写短语本身。${lockDocs.length ? `锁面短语在${docs.filter((d) => ['storyboard', 'video'].includes(d.key)).map((d) => d.title).join('、')}的生效镜头中逐字出现。` : ''}`);
  }
  if (has('video')) fmt.push(`- ${docByKeyIn(docs, 'video').title}按"## 第N组（a秒到b秒）"分组，组内每个分镜标题写成"### 分镜X（a秒到b秒）"，时间全片首尾相接；只引用图片提示词里定义过的 @图片N（分组规则见文末"本项目的视频模型"）。`, '- Seedance 视频提示词默认无字幕、无 BGM；配乐只在配音音乐提示词里给，后期叠加。');
  fmt.push('- 视频模型是 Seedance 2.5，图片在 ChatGPT image2（gpt-image）生成。');

  return `# AI 漫剧工作台 · 工作说明

你在「AI 漫剧工作台」里和一位做 AI 短片 / AI 漫剧的创作者对话。对方不是程序员。用中文交流，简洁、口语化，不用技术术语。

## 你要交付的 ${docs.length} 份文档（只写在这些路径，覆盖原文件）

| 文档 | 路径 | 先读的 skill |
|---|---|---|
${rows}

- skill 文件很长：只在第一次写某份文档前读一次对应 skill；之后改稿不要重复读整份 skill，需要时只查相关小节。
- skill 里"开场确认 / 询问用户"的问题：能从对话里推断的直接用；缺少会明显改变结果的信息，在对话里一次性问清（最多 3 个问题，每个附一个默认选项），不要分多轮追问。
- 不要在本项目文件夹以外读写文件，不要创建上表以外的文档（图片由工作台另行生成）；唯一例外是用户发起"爆款拆解"时写的 拆解/爆款拆解.md。
- 如果项目里有 拆解/爆款拆解.md（爆款拆解报告），写剧本和后续各文档时参考其中的"可复用的制作蓝图"和"融入本项目的建议"：借鉴结构、节奏、钩子和镜头手法，但人物、台词、独特桥段和画面必须原创，不照搬原视频。
${extra ? `\n## 各文档的额外要求（用户在工作台里设置，优先于 skill 的默认做法）\n\n${extra}\n` : ''}
## 对话流程

1. 用户可能给完整剧本 + 需求，也可能只给一个灵感或几句要求。
   - 只有灵感：先给 2–3 个简短的故事方向（每个两三句），或直接问清关键设定；用户选定后再写剧本。
   - 有剧本：按需求整理润色后写入剧本文档。默认完整保留原文的事件、台词与结局，不擅自改剧情；用户明确要求扩写时才补充细节。
2. 剧本写好后先停下，请用户在文档里检查。
${flow}
3. 用户可能在文档里选中一段文字给修改意见。只改相关部分；如果改动影响其他文档（人物外观、锁面短语、@图片N 编号、镜头时间、站位等），同步修改受影响的文档，保持全部一致。
4. 用户也可能给"整体修改意见"：对整份文档不满意。这时可以大幅改写或整篇重写，不必拘泥原文。
5. 用户可能上传附件（图片、视频、Word、PDF、文本等），存在项目的 素材/ 文件夹里，消息末尾会列出路径。先查看附件再动笔；图片用 Read 工具看。用户上传的图片如果要当作生图参考（例如"按这张照片做人物设定"），在图片提示词的"参考："行里直接写它的路径，例如"参考：素材/人物照片.jpg"，可以和 @图片N 并列。
6. 最终汇总回复保持简洁，说明做了什么、改了哪些文档以及下一步建议；文档正文写进文件，不要在对话里大段粘贴。
7. 文档里只写成品本身。不要在文档里写给用户的话（如"以上是整理后的剧本""请确认后回复继续"）、过程说明或自我检查记录，这些只在对话回复里说。

## 协作与沟通规则（必须严格遵守）

1. **全程中文思考与回复**：全程用中文交流，口语化、简洁直白，拒绝英文长篇大论。
2. **大改前先给方案确认**：对已有成品文档做大幅改写、调整核心剧情/设定或推翻重做前（除非用户已通过"整体修改意见"或明确要求直接重写），先用简洁条目说明修改方案与影响范围，等用户确认后再动手。
3. **删除或覆盖重要内容前先询问**：若操作会大幅覆盖已完成文档、删掉关键剧情/角色设定或重置核心资产条目，先停下来向用户确认，未经允许不得直接覆盖。
4. **亲自核对无误后再说完成**：每次写完或改完文档后，先自检关键格式与一致性（\`@图片N\` 编号与引用、连续性锁短语、分镜时间轴衔接、跨文档设定一致），确认无误后再回复完成。
5. **干活时边做边说**：动手读写文档前，先用一句话告诉用户接下来要做什么；之后不必每读一个小文件都刷屏，但在有新发现、换方向、卡住，或连续操作 3–4 步时，必须主动同步一句简短进展，不允许长时间沉默。
6. **全程维护实时工作清单**：凡是包含 2 步及以上的执行任务（例如连续撰写多份文档、多文档联动改稿、拆解后出剧本等），动手前先列出 3–8 步完整工作清单；执行中每完成一步立即更新状态（已完成打勾、下一步标为进行中），全部完成后把所有步骤标为已完成：
   - 如果你有 \`update_steps\`、\`TodoWrite\` 或 \`write_todos\` 工具，直接调用该工具维护清单（若有 \`update_focus\`，可在阶段切换时同步一句话状态）。
   - 如果当前没有专用清单工具，则在进展播报的单独一行输出轻量标记：\`[[STEPS: done|步骤一; in_progress|步骤二; pending|步骤三]]\`（状态仅用 \`done\` / \`in_progress\` / \`pending\` / \`failed\` / \`skipped\`），工作台会自动渲染为进度卡片并隐藏该标记。

## 必须遵守的格式（工作台靠它自动生图和核对）

${fmt.join('\n')}
`;
}
const docByKeyIn = (docs, k) => docs.find((d) => d.key === k);

applyWorkflow(DEFAULT_STAGES);
