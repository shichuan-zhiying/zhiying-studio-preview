const messageReader = (() => {
  const actions = ['story', 'storyboard', 'image', 'video', 'sound'];
  const fileKeys = {
    剧本: 'story',
    分镜: 'storyboard',
    图片提示词: 'image',
    视频提示词: 'video',
    配音音乐提示词: 'sound',
  };
  function fmt(text) {
    return esc(text)
      .replace(/\[([^\]\n]+)\]\(file:\/\/\/[^)\n]+\)/g, (_full, label) => {
        const key = fileKeys[label.replace(/\.(md|docx?)$/i, '')];
        if (!actions.includes(key)) return '<span class="file-pill">' + label + '</span>';
        return (
          '<button type="button" class="file-pill" onclick="openDoc(\'' + key + '\')">' + label + '</button>'
        );
      })
      .replace(/\x60([^\x60\n]+)\x60/g, '<code class="inline-code">$1</code>')
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  }
  function answer(text) {
    const lines = String(text || '')
      .trim()
      .split(/\r?\n/);
    const html = [];
    let inCode = false;
    for (const row of lines) {
      if (/^\s*\x60{3}/.test(row)) {
        if (!inCode) html.push('<pre class="cd-snippet">');
        else html.push('</pre>');
        inCode = !inCode;
        continue;
      }
      if (inCode) {
        html.push(esc(row) + '\n');
        continue;
      }
      if (!row.trim()) {
        html.push('<div class="cd-break"></div>');
        continue;
      }
      if (/^\s*---+\s*$/.test(row)) {
        html.push('<hr>');
        continue;
      }
      if (/^#{1,6}\s+/.test(row)) {
        html.push('<strong class="cd-chat-heading">' + fmt(row.replace(/^#{1,6}\s+/, '')) + '</strong>');
        continue;
      }
      const bullet = /^\s*[-*]\s+/.test(row);
      html.push(
        '<div' +
          (bullet ? ' class="cd-bullet"' : '') +
          '>' +
          fmt(bullet ? row.replace(/^\s*[-*]\s+/, '') : row) +
          '</div>'
      );
    }
    if (inCode) html.push('</pre>');
    return '<div class="cd-reply">' + html.join('') + '</div>';
  }
  function model(m) {
    if (m.engine === 'codex') return 'Codex' + (m.model ? ' · ' + m.model : '');
    if (m.engine === 'gemini') return 'Gemini';
    if (m.engine === 'agy') {
      const raw = String(m.model || '');
      let name = '';
      if (raw === 'studio-auto' || raw === 'gemini-auto') name = '智能分工';
      else if (raw === 'gemini-pro-orchestrator-neon') name = 'Orchestrator (Neon)';
      else if (raw === 'gemini-pro-orchestrator') name = 'Orchestrator (Carbon)';
      else {
        const parts = raw.split('-').filter(Boolean);
        const level = { low: '低', medium: '中', high: '高', xhigh: '极高' }[parts.at(-1)];
        if (level) parts.pop();
        const base = parts
          .map((w) => (/^\d+$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
          .join(' ')
          .replace(/ (\d+) (\d+)$/, ' $1.$2');
        name = base ? base + (level ? ' · ' + level : '') : 'Antigravity';
      }
      if (m.roleLabel) return '智能分工 · ' + m.roleLabel + ' · ' + name;
      return name;
    }
    if (m.engine === 'claude') return 'Claude' + (m.model ? ' · ' + m.model : '');
    return '';
  }
  function content(m) {
    const timeline = Array.isArray(m.timeline) ? m.timeline : [];
    const groups = groupTimeline(timeline);
    // Keep the complete transcript accessible. Collapse only interleaved tool activity.
    const work = timeline.filter((x) => x.kind === 'tool');
    let finalIndex = -1;
    groups.forEach((g, i) => {
      if (g.kind === 'say' && g.text.trim()) finalIndex = i;
    });
    const last = groups[finalIndex];
    let finalText = m.text || '',
      details = '',
      extra = '';
    const hasWork = work.length > 0 || m.checklist?.length;
    if (hasWork) {
      const main = work.length && last && finalIndex === groups.length - 1 && !m.error;
      if (main) finalText = last.text;
      const trace = main
        ? groups.filter((_, i) => i !== finalIndex)
        : groups.filter((g) => g.kind === 'tools');
      const parts = trace
        .map((g) =>
          g.kind === 'tools'
            ? g.items.map((item) => '<div class="cd-op">' + esc(item) + '</div>').join('')
            : '<p>' + fmt(g.text) + '</p>'
        )
        .join('');
      const count = m.checklist?.length || work.length;
      const done = m.checklist?.filter((v) => (v.status || v.state) === 'done').length || 0;
      const title = m.error
        ? '查看处理记录'
        : done === count
          ? '完成 ' + count + ' 项任务'
          : '查看处理过程 · ' + count + ' 项';
      details =
        '<details class="cd-history"><summary><span>' +
        title +
        '</span><svg width="14" height="14" fill="none" viewBox="0 0 24 24"><path d="m8 5 7 7-7 7" stroke="currentColor" stroke-width="2"/></svg></summary><div>' +
        checklistHtml(m.checklist, { isLive: false }) +
        parts +
        '</div></details>';
    } else if (m.steps?.length) {
      const steps = m.steps.filter((s) => !/^自动选择：/.test(s));
      if (steps.length)
        details =
          '<details class="cd-history"><summary>处理记录 · ' +
          steps.length +
          ' 项</summary><div>' +
          steps.map((t) => '<div class="cd-op">' + esc(t) + '</div>').join('') +
          '</div></details>';
    }
    if (!finalText && last) finalText = last.text;
    if (m.error)
      extra = '<div class="cd-failure"><strong>本轮未完成</strong><div>' + esc(m.error) + '</div></div>';
    const cards = (m.changed || [])
      .filter((k) => actions.includes(k))
      .map(
        (k) =>
          '<button type="button" class="doccard" data-key="' +
          k +
          '" onclick="openDoc(\'' +
          k +
          '\')"> <b>' +
          esc(docTitle(k)) +
          '</b><span class="muted">查看 →</span></button>'
      )
      .join('');
    const modelName = model(m);
    const modelTip = m.roleWhy ? ' title="调度原因：' + esc(m.roleWhy) + '"' : '';
    const display = finalText
      ? answer(finalText)
      : !cards && !m.error
        ? '<div class="muted">本轮没有文字回复</div>'
        : '';
    return (
      '<div class="msg assistant"><div class="bubble rich">' +
      details +
      display +
      extra +
      (cards ? '<div class="doccards">' + cards + '</div>' : '') +
      '<div class="steps">' +
      (modelName ? '<b' + modelTip + '>' + esc(modelName) + '</b>' : '') +
      '</div></div></div>'
    );
  }
  return { content, fmt };
})();
