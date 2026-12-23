import type { CanvasNodeData, CanvasFlowNode } from './canvas-types';
import { countFor } from './production';

/** Export and timeline use durationSec. The render length is billed in whole seconds. */
export function videoLength(d: CanvasNodeData) {
  const planned = Math.round((d.durationSec ?? 5) * 1000) / 1000;
  const minimum = Math.max(4, Math.ceil(planned));
  const rendered = Math.max(minimum, d.generationSec ?? 0);
  return { planned, minimum, rendered };
}
export function validateVideo(d: CanvasNodeData, model: string) {
  const { planned, rendered } = videoLength(d);
  if (!(planned > 0) || !Number.isInteger(rendered) || rendered > 30)
    throw Error('请把镜头拆成不超过 30 秒的片段。');
  if (/seedance[-_.]?2[-_.]?(?:0|5[-_.]?flash)/i.test(model) && rendered > 15)
    throw Error('当前型号最长生成 15 秒。请拆分片段或换用 Seedance 2.5 标准版。');
  if (/seedance[-_.]?2[-_.]?5[-_.]?flash/i.test(model) && /1080p|4k/i.test(d.clarity || ''))
    throw Error('Seedance 2.5 Flash 最高支持 720P。请调整清晰度或换用标准版。');
  return rendered;
}
export const isKeyframeMode = (d: CanvasNodeData) =>
  d.videoMode === 'first_last' || d.videoMode === 'img2vid';
export function renderPlan(nodes: CanvasFlowNode[]) {
  const requested = nodes.reduce((s, n) => s + videoLength(n.data).rendered * countFor(n), 0);
  const planned = Number(nodes.reduce((s, n) => s + videoLength(n.data).planned, 0).toFixed(3));
  const variants = nodes.reduce((s, n) => s + countFor(n), 0);
  return { requested, planned, variants };
}


// A canvas video node can contain the director's global timecodes. Remote
// requests start at t=0 and should not ask a four-second model to wait 25 s.
export function localShotPrompt(input: string): string {
  const headings = /^[ \t]*#{2,5}[ \t]*((?:分镜|镜头|Shot)[ \t]*[零一二三四五六七八九十百\d]+)[ \t]*[（(][ \t]*(\d+(?:\.\d+)?)\s*(?:秒|s)?\s*(?:到|至|~|～|—|-|–)\s*(\d+(?:\.\d+)?)\s*(?:秒|s)\s*[）)][ \t]*/gim;
  const matches = [...input.matchAll(headings)];
  if (!matches.length) return input;
  const base = Number(matches[0][2]);
  const stamp = (value:string) => Math.round((Number(value)-base)*1000)/1000;
  if (matches.some(m => stamp(m[2])<0 || stamp(m[3])<=stamp(m[2]))) return input;
  return input.replace(headings, (_,heading,a,b) => matches.length===1 ? '' : heading+'（'+stamp(a)+'秒到'+stamp(b)+'秒）').replace(/\n{3,}/g,'\n\n').trim()
}
