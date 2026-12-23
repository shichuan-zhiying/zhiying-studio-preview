// Write each result as soon as it arrives. Other failures must not discard completed takes.
export async function gatherTakes(count, make, save, onProgress) {
  const completed = new Map(),
    failures = [];
  const files = () => [...completed.entries()].sort(([a], [b]) => a - b).map(([, file]) => file);
  let next = 0;
  async function worker() {
    while (next < count) {
      const index = next++;
      try {
        const bytes = await make(index);
        const rel = await save(bytes, index);
        completed.set(index, rel);
        await onProgress(files());
      } catch (e) {
        failures.push(String(e?.message || '生成失败'));
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(2, count) }, () => worker()));
  const rels = files();
  if (!rels.length) throw Error(failures[0] || '没有收到可保存的图片。');
  return { rels, partial: rels.length < count, reason: failures[0] || '' };
}
