import type { AutocheckIssue, AutocheckResult } from '@shared/types';

const BANNED_WORDS = [
  '电影感',
  '史诗',
  '8K',
  '8k',
  '4K大片',
  '杰作',
  '大师级',
  '大师杰作',
  '极致逼真',
  '超写实',
  '顶级',
  '绝美',
  '高级感',
  'masterpiece',
  'cinematic',
  'epic',
  'stunning',
];

function extractCodeBlocks(md: string): string[] {
  return [...md.matchAll(/```[a-zA-Z]*\r?\n([\s\S]*?)```/g)].map((m) => m[1]);
}

interface ImagePromptEntry {
  n: number;
  name: string;
  refs: number[];
  prompt: string;
  sourceFile: string;
}

function parseImageEntries(md: string, sourceFile: string): ImagePromptEntry[] {
  const entries: ImagePromptEntry[] = [];
  const re = /^###\s*@图片(\d+)\s*[·・.\-—:：]?\s*(.*)$/gm;
  const heads = [...md.matchAll(re)];
  heads.forEach((h, i) => {
    const start = (h.index ?? 0) + h[0].length;
    const end = i + 1 < heads.length ? (heads[i + 1].index ?? md.length) : md.length;
    const body = md.slice(start, end);
    const refLine = body.match(/参考[：:]\s*(.+)/)?.[1] || '';
    const refs = [...refLine.matchAll(/@图片(\d+)/g)].map((m) => Number(m[1]));
    const prompt = body.match(/```[a-zA-Z]*\r?\n([\s\S]*?)```/)?.[1]?.trim() || '';
    entries.push({
      n: Number(h[1]),
      name: (h[2] || '').trim(),
      refs,
      prompt,
      sourceFile,
    });
  });
  return entries;
}

function parseContinuityLocks(md: string): Array<{ id: string; phrase: string }> {
  const sec = md.split(/^##\s*连续性锁/m)[1];
  if (!sec) return [];
  const lines = sec.split(/\r?\n/);
  const rows: Array<{ id: string; phrase: string }> = [];
  let header: string[] | null = null;
  for (const line of lines) {
    if (/^##\s/.test(line)) break;
    if (!line.trim().startsWith('|')) {
      if (header && rows.length) break;
      continue;
    }
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    if (!header) {
      header = cells;
      continue;
    }
    const idx = header.findIndex((h) => h.includes('锁面'));
    if (idx >= 0 && cells[idx]) {
      rows.push({ id: cells[0], phrase: cells[idx].replace(/^[「“"']|[」”"']$/g, '') });
    }
  }
  return rows;
}

export function runMechanicalAutocheck(files: {
  image?: string;
  storyboard?: string;
  video?: string;
  sound?: string;
}): AutocheckResult {
  const issues: AutocheckIssue[] = [];
  const add = (level: 'error' | 'warning', file: string, message: string) =>
    issues.push({ level, file, message });

  const imgText = files.image || '';
  const sbText = files.storyboard || '';
  const vidText = files.video || '';
  const sndText = files.sound || '';

  if (!imgText && !sbText && !vidText && !sndText) {
    return { ok: true, errors: 0, warnings: 0, issues: [] };
  }

  // 1. 连续性锁核对
  if (imgText) {
    const locks = parseContinuityLocks(imgText);
    if (!locks.length) {
      add('warning', '提示词/图片提示词.md', '未检测到「## 连续性锁」表格，无法自动校验角色/场景外观锁面短语。');
    }
    for (const lock of locks) {
      const checks: Array<[string, string]> = [
        ['提示词/图片提示词.md', imgText],
        ...(sbText ? ([['提示词/分镜.md', sbText]] as Array<[string, string]>) : []),
        ...(vidText ? ([['提示词/视频提示词.md', vidText]] as Array<[string, string]>) : []),
      ];
      for (const [file, text] of checks) {
        if (!text.includes(lock.phrase)) {
          add('error', file, `连续性锁 ${lock.id} 的锁面短语「${lock.phrase}」未逐字出现。`);
        }
      }
    }
  }

  // 2. @图片N 定义、连续性与防循环依赖
  const defined = new Map<number, ImagePromptEntry>();
  for (const e of [
    ...parseImageEntries(imgText, '提示词/图片提示词.md'),
    ...parseImageEntries(sbText, '提示词/分镜.md'),
  ]) {
    if (defined.has(e.n)) add('error', e.sourceFile, `@图片${e.n} 被重复定义。`);
    defined.set(e.n, e);
    if (!e.prompt) add('error', e.sourceFile, `@图片${e.n} 缺少提示词代码块。`);
    for (const r of e.refs) {
      if (!defined.has(r) && r >= e.n) {
        add('error', e.sourceFile, `@图片${e.n} 引用的参考 @图片${r} 必须是编号更小且已定义的图片。`);
      }
    }
  }
  const nums = Array.from(defined.keys()).sort((a, b) => a - b);
  nums.forEach((n, idx) => {
    if (n !== idx + 1) {
      add('warning', '提示词/图片提示词.md', `@图片编号不连续：缺少 @图片${idx + 1}。`);
    }
  });
  if (vidText && defined.size > 0) {
    const refsInVideo = new Set([...vidText.matchAll(/@图片(\d+)/g)].map((m) => Number(m[1])));
    for (const r of refsInVideo) {
      if (!defined.has(r)) add('error', '提示词/视频提示词.md', `视频提示词引用了未定义的 @图片${r}。`);
    }
  }

  // 3. 分镜时间首尾连续校验
  if (vidText) {
    const shots = [
      ...vidText.matchAll(/分镜[一二三四五六七八九十百\d]+[（(]\s*([\d.]+)\s*秒\s*到\s*([\d.]+)\s*秒/g),
    ].map((m) => [Number(m[1]), Number(m[2])]);
    let prevEnd: number | null = null;
    for (const [a, b] of shots) {
      if (b <= a) add('error', '提示词/视频提示词.md', `分镜时间 ${a}秒到${b}秒 无效。`);
      if (prevEnd !== null && a !== 0 && Math.abs(a - prevEnd) > 0.001) {
        add('error', '提示词/视频提示词.md', `分镜时间断层：上一镜结束于 ${prevEnd} 秒，下一镜从 ${a} 秒开始。`);
      }
      prevEnd = b;
    }
  }

  // 4. 空洞禁用词、未填模板、方向歧义
  const targets: Array<[string, string]> = [
    ['提示词/图片提示词.md', imgText],
    ['提示词/分镜.md', sbText],
    ['提示词/视频提示词.md', vidText],
    ['提示词/配音音乐提示词.md', sndText],
  ];
  for (const [file, text] of targets) {
    if (!text) continue;
    const blocks = extractCodeBlocks(text).join('\n');
    for (const w of BANNED_WORDS) {
      if (blocks.includes(w)) {
        add('error', file, `可复制提示词中出现空洞禁用词「${w}」。`);
      }
    }
    if (/\[[^\]\n]{1,40}\]/.test(blocks.replace(/\[\d+(\.\d+)?[-–]\d+(\.\d+)?s?\]/g, ''))) {
      add('warning', file, '提示词代码块内存在疑似未填写的 [方括号] 模板项。');
    }
    const amb = text.match(/(?<!画面)(?<!她的)(?<!他的)(?<!的)(从左侧|从右侧|从左边|从右边)/g);
    if (amb) {
      add('warning', file, `方向词存在歧义（${Array.from(new Set(amb)).join('、')}），建议写明“画面左/右”。`);
    }
  }

  const errors = issues.filter((i) => i.level === 'error').length;
  const warnings = issues.filter((i) => i.level === 'warning').length;
  return { ok: errors === 0, errors, warnings, issues };
}
