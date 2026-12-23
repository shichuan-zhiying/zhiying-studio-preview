/* Original local photo/render review for room reconstruction. No scan or metric claim. */
(function (g) {
  'use strict';
  const KEY = 'room-reconstruction-review-v1';
  let active = null;
  let cached = { reference: null, render: null, note: '' };
  let saveQueue = Promise.resolve();

  function persist() {
    const data = { ...cached };
    saveQueue = saveQueue.catch(() => {}).then(() => ZYMediaStore.put(KEY, data));
    return saveQueue;
  }

  function unmount() {
    if (!active) return;
    if (active.saveTimer) { clearTimeout(active.saveTimer); persist().catch(() => {}); }
    active.dead = true;
    active.referenceBitmap?.close();
    active.renderBitmap?.close();
    active = null;
  }

  function mount(host) {
    unmount();
    const state = active = { host, dead: false, split: 50, referenceBitmap: null, renderBitmap: null };
    host.innerHTML = `<section class="room-review">
      <header><h2>房间重建对照</h2><p>把真实房间照片与同机位的三维渲染并排核对，记录需要修改的墙体、家具和材质。</p></header>
      <div class="room-review-guide"><strong>使用顺序</strong><ol><li>用自己的照片或已授权扫描资料建立房间参考。</li><li>在“三维橱窗”导入或手工搭建模型，调整到接近照片的机位，点击“送至房间对照”。</li><li>拖动分界线检查差异，写下修改意见，再回三维橱窗调整。</li></ol><p>这是人工视觉对照；没有相机位姿和实测尺寸时，不能据此声称厘米级误差或自动重建成功。社交平台的演示录屏不能当作原始扫描数据。</p></div>
      <div class="room-review-inputs"><label>真实参考照片<input id="rrReference" type="file" accept="image/png,image/jpeg,image/webp"></label><label>三维渲染图<input id="rrRender" type="file" accept="image/png,image/jpeg,image/webp"></label></div>
      <div class="room-review-canvas"><canvas id="rrCanvas" width="960" height="540" aria-label="参考照片与渲染图分割对照"></canvas></div>
      <div class="room-review-labels"><span>左侧：参考照片</span><span>右侧：三维渲染</span></div>
      <label class="room-review-slider">对照分界线 <input id="rrSplit" type="range" min="0" max="100" value="50"><output id="rrSplitValue">50%</output></label>
      <p id="rrInfo" class="room-review-info"></p>
      <label class="room-review-note">需要修改的地方<textarea id="rrNote" rows="4" maxlength="4000" placeholder="例如：左墙太短；窗的位置偏高；桌子朝向不对。"></textarea></label>
      <div class="sp-actions"><button id="rrExport">下载对照记录 ZIP</button><button id="rrClear">清空对照</button><button id="rrBack">返回三维橱窗</button></div>
      <p id="rrStatus" role="status">照片与记录保存在本机浏览器；下载 ZIP 可留作备份。</p>
    </section>`;
    const $ = id => host.querySelector('#' + id);
    const status = message => { if (!state.dead) $('rrStatus').textContent = message; };
    const canvas = $('rrCanvas');
    const ctx = canvas.getContext('2d');

    function drawBitmap(bitmap) {
      if (!bitmap) return;
      const scale = Math.min(canvas.width / bitmap.width, canvas.height / bitmap.height);
      const width = bitmap.width * scale;
      const height = bitmap.height * scale;
      ctx.drawImage(bitmap, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    }
    function draw() {
      ctx.fillStyle = '#101722';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const x = canvas.width * state.split / 100;
      if (state.referenceBitmap) {
        ctx.save(); ctx.beginPath(); ctx.rect(0, 0, x, canvas.height); ctx.clip();
        drawBitmap(state.referenceBitmap); ctx.restore();
      }
      if (state.renderBitmap) {
        ctx.save(); ctx.beginPath(); ctx.rect(x, 0, canvas.width - x, canvas.height); ctx.clip();
        drawBitmap(state.renderBitmap); ctx.restore();
      }
      if (!state.referenceBitmap && !state.renderBitmap) {
        ctx.fillStyle = '#bdc6d3'; ctx.font = '22px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('导入真实照片与三维渲染图', canvas.width / 2, canvas.height / 2);
      }
      ctx.strokeStyle = '#e9b45e'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke();
      $('rrSplitValue').textContent = state.split + '%';
      const a = state.referenceBitmap, b = state.renderBitmap;
      $('rrInfo').textContent = a && b
        ? '参考 ' + a.width + '×' + a.height + '；渲染 ' + b.width + '×' + b.height + '。' +
          (Math.abs(a.width / a.height - b.width / b.height) > .06 ? '两图画幅不同，建议先统一画幅并对齐机位。' : '请仍核对机位、焦距和裁切是否一致。')
        : '请先准备两张图片；真实照片应来自你拥有或获准使用的房间。';
    }
    async function useImage(kind, blob) {
      if (!blob || !['image/png', 'image/jpeg', 'image/webp'].includes(blob.type) || blob.size > 20 * 1024 * 1024) throw Error('请选择 20MB 以下 PNG/JPEG/WebP 图片');
      const bitmap = await createImageBitmap(blob);
      if (bitmap.width * bitmap.height > 32000000) { bitmap.close(); throw Error('图片最多 3200 万像素'); }
      if (state.dead) { bitmap.close(); return; }
      const key = kind === 'reference' ? 'referenceBitmap' : 'renderBitmap';
      state[key]?.close(); state[key] = bitmap; cached[kind] = blob; state.touched = true;
      draw(); await persist();
      status(kind === 'reference' ? '参考照片已导入，仅保存在本机。' : '渲染图已导入；请对齐机位后记录差异。');
    }
    const loadFile = kind => async e => {
      try { const file = e.target.files[0]; if (file) await useImage(kind, file); }
      catch (error) { status(error.message); }
    };
    $('rrReference').onchange = loadFile('reference');
    $('rrRender').onchange = loadFile('render');
    $('rrSplit').oninput = e => { state.split = Number(e.target.value); draw(); };
    $('rrNote').oninput = e => {
      cached.note = e.target.value; state.touched = true;
      clearTimeout(state.saveTimer);
      state.saveTimer = setTimeout(() => { state.saveTimer = null; persist().catch(error => status('记录保存失败：' + error.message)); }, 400);
    };
    $('rrBack').onclick = () => g.ZYSpatialWorkspace.requestMode('spatialWindow');
    $('rrClear').onclick = async () => {
      clearTimeout(state.saveTimer); state.saveTimer = null;
      state.referenceBitmap?.close(); state.renderBitmap?.close();
      state.referenceBitmap = state.renderBitmap = null;
      cached = { reference: null, render: null, note: '' }; state.touched = true;
      $('rrReference').value = $('rrRender').value = $('rrNote').value = '';
      draw();
      try { await persist(); status('对照记录已清空。'); } catch (error) { status('清空后保存失败：' + error.message); }
    };
    $('rrExport').onclick = async () => {
      if (!cached.reference || !cached.render) return status('请先导入参考照片和渲染图。');
      try {
        const report = { schema: 'zy-room-review/1', createdAt: new Date().toISOString(), cameraAlignment: 'manual-unverified', measurementAccuracy: 'not-measured', note: cached.note, reference: 'reference.' + cached.reference.type.split('/')[1].replace('jpeg', 'jpg'), render: 'render.' + cached.render.type.split('/')[1].replace('jpeg', 'jpg') };
        const entries = [
          { name: report.reference, blob: cached.reference },
          { name: report.render, blob: cached.render },
          { name: 'comparison.png', blob: await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('图片编码失败')), 'image/png')) },
          { name: 'review.json', blob: new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }) }
        ];
        ZYMediaExport.download(await ZYLocalZip.zip(entries), '房间重建对照.zip');
        status('对照包已下载：参考照片、渲染图、分割视图和记录均已包含。');
      } catch (error) { status('导出失败：' + error.message); }
    };
    $('rrNote').value = cached.note;
    draw();
    Promise.resolve(saveQueue).then(async () => {
      if (!cached.reference && !cached.render && !cached.note) {
        const data = await ZYMediaStore.get(KEY);
        if (!state.touched && data) cached = { reference: data.reference instanceof Blob ? data.reference : null, render: data.render instanceof Blob ? data.render : null, note: String(data.note || '').slice(0, 4000) };
      }
      if (state.dead || state.touched) return;
      $('rrNote').value = cached.note;
      for (const kind of ['reference', 'render']) if (cached[kind]) {
        const bitmap = await createImageBitmap(cached[kind]);
        if (state.dead) { bitmap.close(); return; }
        state[kind + 'Bitmap'] = bitmap;
      }
      draw();
    }).catch(error => status('旧记录未恢复：' + error.message));
    state.useImage = useImage;
  }

  g.ZYRoomCompare = { mount, unmount, async setRender(blob) {
    if (active) return active.useImage('render', blob);
    cached.render = blob;
    await persist();
  }, getState: () => active ? { reference: !!cached.reference, render: !!cached.render } : null };
  ZYExt.register({ id: 'roomCompare', name: '房间重建对照', order: 18, mount, unmount });
})(window);
