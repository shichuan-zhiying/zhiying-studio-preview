// 视频提示词文档：两级结构 "生成组 → 分镜"。一组 = 视频模型一次生成（例如 Seedance 2.5 每组 4–30 秒），组内若干分镜。
//
// 文档格式（工作台写回时统一成这样）：
//   # 视频提示词
//   （公共设定）
//   ## 第1组（0秒到12秒）
//   参考图：@图片1、@图片2        ← 可选，本组要上传的图
//   （本组说明，可选）
//   ### 分镜1（0秒到2.5秒）
//   （分镜正文，可以是 ```text 代码块）
//
// 兼容旧文档：没有"第N组"标题时，只有分镜（## 分镜X…），或"分镜一（…）：正文"单行格式；显示时按视频模型时长自动分组。

export const VIDEO_MODELS = {
  'seedance-2.5': { name: 'Seedance 2.5', min: 4, max: 30 },
  custom: { name: '自定义', min: 4, max: 30 },
};
export function modelOf(vm) {
  const base = VIDEO_MODELS[vm?.id] || VIDEO_MODELS['seedance-2.5'];
  const min = Number(vm?.min) || base.min, max = Number(vm?.max) || base.max;
  return { id: VIDEO_MODELS[vm?.id] ? vm.id : 'seedance-2.5', name: vm?.id === 'custom' ? (vm.name || '自定义') : base.name, min: Math.min(min, max), max: Math.max(min, max) };
}

const TIME_RE = /[（(]\s*([\d.]+)\s*秒?\s*(?:到|至|-|–|—|~)\s*([\d.]+)\s*秒\s*[）)]/;
const NUM_RE = /^(分镜|镜头|Shot\s*|第\s*)\s*([一二三四五六七八九十百\d]+)/i;
const CLIP_HEAD = /^(#{2,4})\s*((?:第\s*[一二三四五六七八九十百\d]+\s*组|生成组|生成段)\s*.*)$/;
const SHOT_HEAD = /^(#{2,5})\s*((?:分镜|镜头|Shot)\s*[一二三四五六七八九十百\d]+.*)$/i;
const SHOT_LINE = /^\s*\**\s*((?:分镜|镜头)\s*[一二三四五六七八九十百\d]+\s*[（(][^）)]*[）)])\s*\**\s*[：:]?\s*(.*)$/;
export const REF_LINE = /^\s*(?:参考图|上传|需要上传)[：:].*$/m;
const CNUM = '零一二三四五六七八九';
const toCN = (n) => (n < 10 ? CNUM[n] : n < 20 ? '十' + (n % 10 ? CNUM[n % 10] : '') : CNUM[Math.floor(n / 10)] + '十' + (n % 10 ? CNUM[n % 10] : ''));
const fmtS = (x) => String(Math.round(x * 100) / 100);
export const timeOf = (title) => { const m = String(title).match(TIME_RE); return m ? [Number(m[1]), Number(m[2])] : null; };
const setTime = (title, a, b) => (TIME_RE.test(title) ? title.replace(TIME_RE, `（${fmtS(a)}秒到${fmtS(b)}秒）`) : `${title}（${fmtS(a)}秒到${fmtS(b)}秒）`);
const renumber = (title, i) => title.replace(NUM_RE, (m, w, num) => w + (/\d/.test(num) ? String(i) : toCN(i)));
const durOf = (shot) => { const t = timeOf(shot.title); return t ? Math.max(0, t[1] - t[0]) : 0; };

// 分镜正文：有代码块取代码块内容，否则取全文
export function shotBody(raw) {
  const m = String(raw).replace(/\r\n?/g,'\n').match(/```[a-zA-Z]*[ \t]*\r?\n([\s\S]*?)```/);
  return (m ? m[1] : raw).trim();
}
function setShotBody(raw, body) {
  return /```[a-zA-Z]*[ \t]*\r?\n[\s\S]*?```/.test(raw) ? raw.replace(/(```[a-zA-Z]*[ \t]*\r?\n)[\s\S]*?(```)/, (m, a, b) => `${a}${body}\n${b}`) : body;
}
export function setRefLine(text, refs) {
  const t = String(text || '').replace(REF_LINE, '').replace(/^\n+/, '');
  return refs?.length ? `参考图：${refs.map((n) => `@图片${n}`).join('、')}\n${t}`.trim() : t.trim();
}

export function parseDoc(md) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const titleLine = lines[0]?.startsWith('# ') ? lines[0] : null;
  const from = titleLine ? 1 : 0;
  const clipHeads = [], shotHeads = [];
  lines.forEach((l, i) => { let m; if ((m = l.match(CLIP_HEAD))) clipHeads.push({ i, title: m[2].trim() }); else if ((m = l.match(SHOT_HEAD))) shotHeads.push({ i, title: m[2].trim() }); });
  const shots = [];
  const takeShots = (heads, end) => heads.forEach((h, k) => {
    const e = k + 1 < heads.length ? heads[k + 1].i : end;
    shots.push({ title: h.title, raw: lines.slice(h.i + 1, e).join('\n').trim() });
  });
  if (clipHeads.length) {
    const clips = [];
    clipHeads.forEach((c, k) => {
      const end = k + 1 < clipHeads.length ? clipHeads[k + 1].i : lines.length;
      const inner = shotHeads.filter((s) => s.i > c.i && s.i < end);
      const firstShot = inner[0]?.i ?? end;
      const first = shots.length;
      takeShots(inner, end);
      clips.push({ title: c.title, intro: lines.slice(c.i + 1, firstShot).join('\n').trim(), shots: shots.slice(first).map((_, j) => first + j) });
    });
    return { titleLine, preamble: lines.slice(from, clipHeads[0].i).join('\n').trim(), clips, shots, grouped: true };
  }
  if (shotHeads.length) {
    takeShots(shotHeads, lines.length);
    return { titleLine, preamble: lines.slice(from, shotHeads[0].i).join('\n').trim(), clips: null, shots, grouped: false };
  }
  // 单行格式：分镜一（0秒到4秒）：正文
  const starts = [];
  lines.forEach((l, i) => { const m = l.match(SHOT_LINE); if (m) starts.push({ i, title: m[1].trim(), first: m[2] }); });
  starts.forEach((s, k) => shots.push({ title: s.title, raw: [s.first, ...lines.slice(s.i + 1, k + 1 < starts.length ? starts[k + 1].i : lines.length)].join('\n').trim() }));
  return { titleLine, preamble: lines.slice(from, starts[0]?.i ?? lines.length).join('\n').trim(), clips: null, shots, grouped: false };
}

// 按模型时长自动分组：依次装入，超过上限就开新组；单个分镜超过上限的自成一组；最后一组太短就并入前一组（不超上限时）
export function autoGroup(shots, model) {
  const groups = [];
  let cur = [], sum = 0;
  shots.forEach((s, i) => {
    const d = durOf(s);
    if (cur.length && sum + d > model.max + 1e-6) { groups.push(cur); cur = []; sum = 0; }
    cur.push(i); sum += d;
  });
  if (cur.length) groups.push(cur);
  if (groups.length > 1) {
    const last = groups.at(-1), prev = groups.at(-2);
    const ls = last.reduce((a, i) => a + durOf(shots[i]), 0), ps = prev.reduce((a, i) => a + durOf(shots[i]), 0);
    if (ls < model.min && ps + ls <= model.max + 1e-6) { prev.push(...last); groups.pop(); }
  }
  return groups.map((g) => ({ title: '第1组', intro: '', shots: g }));
}

// 确保有分组（旧文档按模型时长自动分组）
export function ensureClips(doc, model) {
  if (!doc.clips) doc.clips = doc.shots.length ? autoGroup(doc.shots, model) : [];
  return doc;
}

// 按 layout 重新排列：layout = [{ clip: 原组号(从1起)|null, shots: [原分镜号(从1起), …] }, …]
export function applyLayout(doc, layout) {
  const n = doc.shots.length;
  const all = layout.flatMap((c) => c.shots);
  if (all.length !== n || new Set(all).size !== n || all.some((x) => !(x >= 1 && x <= n))) throw new Error('分镜排列不对，请刷新后再试');
  const old = doc.clips || [];
  const shots = all.map((x) => doc.shots[x - 1]);
  let k = 0;
  doc.clips = layout.filter((c) => c.shots.length).map((c) => {
    const src = c.clip ? old[c.clip - 1] : null;
    const clip = { title: src?.title || '第1组', intro: src?.intro || '', shots: c.shots.map(() => k++) };
    return clip;
  });
  doc.shots = shots;
  return all; // 原分镜号的新顺序（用于预览图跟着走）
}

// 重编号 + 时间接续：分镜全片连续编号、时间从 0 接续（保持各自时长）；组标题 = 第N组（组起止时间）
export function normalize(doc) {
  let cum = 0;
  doc.shots.forEach((s, i) => {
    s.title = renumber(s.title, i + 1);
    const t = timeOf(s.title);
    if (t) { const d = Math.max(0, t[1] - t[0]); s.title = setTime(s.title, cum, cum + d); cum += d; }
  });
  (doc.clips || []).forEach((c, k) => {
    const ts = c.shots.map((i) => timeOf(doc.shots[i].title)).filter(Boolean);
    let title = /^第\s*[一二三四五六七八九十百\d]+\s*组/.test(c.title) ? c.title.replace(/^第\s*[一二三四五六七八九十百\d]+\s*组/, `第${k + 1}组`) : `第${k + 1}组`;
    if (ts.length) title = setTime(title.replace(TIME_RE, '').trim(), ts[0][0], ts.at(-1)[1]);
    c.title = title;
  });
  return doc;
}

export function buildDoc(doc) {
  const parts = [doc.titleLine || '# 视频提示词'];
  if (doc.preamble) parts.push(doc.preamble);
  for (const c of doc.clips || []) {
    parts.push(`## ${c.title}`);
    if (c.intro) parts.push(c.intro);
    for (const i of c.shots) parts.push(`### ${doc.shots[i].title}\n\n${doc.shots[i].raw}`);
  }
  return parts.join('\n\n') + '\n';
}

// 复制用：把分镜里"a秒到b秒"这样的全片时间换算成本组内从 0 开始的时间（只换算明显是全片时间的数字）
export function toClipTime(text, offset) {
  if (!offset) return text;
  return String(text).replace(/(\d+(?:\.\d+)?)\s*秒\s*(到|至|-|–|—|~)\s*(\d+(?:\.\d+)?)\s*秒/g, (m, a, sep, b) => {
    const x = Number(a), y = Number(b);
    return x >= offset - 1e-6 && y >= x ? `${fmtS(x - offset)}秒${sep}${fmtS(y - offset)}秒` : m;
  });
}
export { fmtS, durOf };


// 编辑时间线可以短于模型的一次请求，供复制面板和提交前的确认框共用。
export function clipPlan(shots, model) {
  const start = shots[0]?.time?.start ?? 0, end = shots.at(-1)?.time?.end ?? 0;
  const dur = Math.round((end - start) * 1000) / 1000;
  let warn = '';
  if (!shots.length) warn = '这一组没有分镜';
  else if (shots.some(s => !s.time || !Number.isFinite(s.time.start) || !Number.isFinite(s.time.end))) warn = '有分镜没写时间，无法核对时长';
  else if (shots.some(s => s.time.start < 0 || s.time.end <= s.time.start)) warn = '请把结束时间设在开始时间之后';
  else if (shots.some((s,i) => i && Math.abs(s.time.start-shots[i-1].time.end) > 0.001)) warn = '本组镜头的时间不连续，请检查分镜';
  const generationSec = dur > 0 ? Math.max(Math.ceil(model.min), Math.ceil(dur)) : -1;
  if (!warn && generationSec > model.max) warn = '超过 ' + model.name + ' 单次生成上限 ' + model.max + ' 秒';
  const lengthNote = warn || generationSec === dur ? '' : '申请 ' + generationSec + ' 秒素材，剪辑时取 ' + fmtS(dur) + ' 秒';
  return {start, end, dur, generationSec, warn, lengthNote};
}