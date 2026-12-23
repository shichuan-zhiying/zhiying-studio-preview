// 不花模型费用的机械核对，结果显示在文档编辑界面上。
// 入参字段：assets = 图片提示词，blocking = 分镜，storyboard = 视频提示词，sound = 配音音乐提示词
import { CORE } from './layout.mjs';

const FILES = { assets: CORE.image.file, blocking: CORE.storyboard.file, storyboard: CORE.video.file, sound: CORE.sound.file };
export const DOC_KEY_OF_FILE = { [FILES.assets]: 'image', [FILES.blocking]: 'storyboard', [FILES.storyboard]: 'video', [FILES.sound]: 'sound' };

const BANNED = ['电影感', '史诗', '8K', '8k', '4K大片', '杰作', '大师级', '大师杰作', '极致逼真', '超写实', '顶级', '绝美', '高级感', 'masterpiece', 'cinematic', 'epic', 'stunning'];

export function codeBlocks(md) {
  md = String(md || '').replace(/\r\n?/g, '\n');
  return [...md.matchAll(/```[a-zA-Z]*[ \t]*\r?\n([\s\S]*?)```/g)].map((m) => m[1]);
}

// 解析 "### @图片N · 名称" 条目
export function parseImageEntries(md, sourceFile) {
  md = String(md || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const entries = [];
  const re = /^###\s*@图片(\d+)\s*[·・.\-—:：]?\s*(.*)$/gm;
  const heads = [...md.matchAll(re)];
  heads.forEach((h, i) => {
    const start = h.index + h[0].length;
    const end = i + 1 < heads.length ? heads[i + 1].index : md.length;
    const body = md.slice(start, end);
    const size = body.match(/尺寸[：:]\s*(横版|竖版|方形)/)?.[1] || '横版';
    const refLine = body.split('\x60\x60\x60')[0].match(/^[ \t]*(?:参考图|参考图片|参考|引用)[：:][ \t]*(.+)$/m)?.[1] || '';
    const refs = [...refLine.matchAll(/@图片(\d+)/g)].map((m) => Number(m[1]));
    // 用户上传的素材图也可以当参考：参考：@图片1、素材/人物照片.jpg
    const assetRefs = refLine.split(/[、，,；;]/).map((s) => s.trim().replace(/[（(][^）)]*[）)]$/, '').trim()).filter((s) => s.startsWith('素材/'));
    const prompt = body.match(/```[a-zA-Z]*[ \t]*\r?\n([\s\S]*?)```/)?.[1]?.trim() || '';
    // 续集等直接沿用别的项目里已经生成好的图：复用：阿瑞斯同人1 / 图片3
    const rm = body.match(/复用[：:]\s*(.+?)\s*[\/／]\s*@?图片(\d+)/);
    const reuse = rm ? { project: rm[1].trim(), n: Number(rm[2]) } : null;
    entries.push({ n: Number(h[1]), name: h[2].trim(), size, refs, assetRefs, prompt, sourceFile, reuse });
  });
  return entries;
}

export function parseLocks(md) {
  const sec = md.split(/^##\s*连续性锁/m)[1];
  if (!sec) return [];
  const lines = sec.split('\n');
  const rows = [];
  let header = null;
  for (const line of lines) {
    if (/^##\s/.test(line)) break;
    if (!line.trim().startsWith('|')) { if (header && rows.length) break; continue; }
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    if (!header) { header = cells; continue; }
    const idx = header.findIndex((h) => h.includes('锁面'));
    if (idx >= 0 && cells[idx]) rows.push({ id: cells[0], phrase: cells[idx].replace(/^[「“"']|[」”"']$/g, '') });
  }
  return rows;
}

export function autocheck(files) {
  const issues = [];
  const add = (level, file, message) => issues.push({ level, file, message });
  const { assets = '', blocking = '', storyboard = '', sound = '' } = files;

  // 1. 连续性锁短语逐字出现
  const locks = parseLocks(assets);
  if (!locks.length) add('warning', FILES.assets, '没有找到"连续性锁"表，无法核对锁面短语。');
  for (const lock of locks) {
    for (const [file, text] of [[FILES.assets, assets], [FILES.blocking, blocking], [FILES.storyboard, storyboard]]) {
      if (!text.includes(lock.phrase)) add('error', file, `连续性锁 ${lock.id} 的锁面短语"${lock.phrase}"未逐字出现。`);
    }
  }

  // 2. @图片N 引用都有定义，编号连续
  const defined = new Map();
  for (const e of [...parseImageEntries(assets, FILES.assets), ...parseImageEntries(blocking, FILES.blocking)]) {
    if (defined.has(e.n)) add('error', e.sourceFile, `@图片${e.n} 被重复定义。`);
    defined.set(e.n, e);
    if (!e.prompt) add('error', e.sourceFile, `@图片${e.n} 没有找到提示词代码块。`);
    for (const r of e.refs) if (!defined.has(r) && r >= e.n) add('error', e.sourceFile, `@图片${e.n} 引用的参考 @图片${r} 必须是编号更小、已定义的图。`);
  }
  const nums = [...defined.keys()].sort((a, b) => a - b);
  nums.forEach((n, i) => { if (n !== i + 1) add('warning', FILES.assets,`@图片编号不连续：缺少 @图片${i + 1}。`); });
  for (const m of new Set([...storyboard.matchAll(/@图片(\d+)/g)].map((x) => Number(x[1])))) {
    if (!defined.has(m)) add('error', FILES.storyboard, `分镜引用了未定义的 @图片${m}。`);
  }

  // 3. 分镜时间首尾相接
  const shots = [...storyboard.matchAll(/分镜[一二三四五六七八九十百\d]+[（(]\s*([\d.]+)\s*秒\s*到\s*([\d.]+)\s*秒/g)].map((m) => [Number(m[1]), Number(m[2])]);
  if (!shots.length) add('warning', FILES.storyboard, '没有找到"分镜X（a秒到b秒）"格式的标题。');
  let prevEnd = null;
  for (const [a, b] of shots) {
    if (b <= a) add('error', FILES.storyboard, `分镜时间 ${a}秒到${b}秒 无效。`);
    if (prevEnd !== null && a !== 0 && Math.abs(a - prevEnd) > 0.001) add('error', FILES.storyboard, `分镜时间不连续：上一镜结束于 ${prevEnd} 秒，下一镜从 ${a} 秒开始。`);
    prevEnd = b;
  }

  // 4. 空洞词
  for (const [file, text] of [[FILES.assets, assets], [FILES.blocking, blocking], [FILES.storyboard, storyboard], [FILES.sound, sound]]) {
    const blocks = codeBlocks(text).join('\n');
    for (const w of BANNED) if (blocks.includes(w)) add('error', file, `可复制提示词里出现空洞词"${w}"。`);
    // 5. 未填模板
    if (/\[[^\]\n]{1,40}\]/.test(blocks.replace(/\[\d+(\.\d+)?[-–]\d+(\.\d+)?s?\]/g, ''))) add('warning', file, '可复制提示词里可能有未填的 [方括号] 模板项。');
    // 6. 方向词歧义
    const amb = text.match(/(?<!画面)(?<!她的)(?<!他的)(?<!的)(从左侧|从右侧|从左边|从右边)/g);
    if (amb) add('warning', file, `方向词可能有歧义："${[...new Set(amb)].join('、')}"，请写明"画面左/右"或带主体。`);
  }

  return { ok: !issues.some((i) => i.level === 'error'), errors: issues.filter((i) => i.level === 'error').length, issues };
}
