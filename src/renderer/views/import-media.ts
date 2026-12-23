export async function importFile(project: string, file: File) {
  const api = window.studio.media;
  const start = await api.begin(project, file.name, file.size);
  if (!start.ok || !start.data) throw Error(start.error || '素材导入失败');
  const ticket = start.data;
  try {
    const step = 2 * 1024 * 1024;
    for (let i = 0; i < file.size; i += step) {
      const result = await api.write(ticket, new Uint8Array(await file.slice(i, i + step).arrayBuffer()));
      if (!result.ok) throw Error(result.error || '文件未保存');
      if (result.data) return result.data;
    }
    throw Error('素材未完成保存');
  } catch (e) {
    await api.abort(ticket);
    throw e;
  }
}
