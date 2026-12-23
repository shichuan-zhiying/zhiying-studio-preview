/* Standalone settings frame. The renderer receives status only. Credentials stay here. */
(() => {
  'use strict';
  const params = new URLSearchParams(location.search);
  if (params.get('embed') !== 'settings' || parent === window) return;
  const channel = 'zy-workbench-bridge';
  const pages = ['general', 'writer', 'image', 'video', 'skills'];
  let page = 'general',
    parentOrigin,
    currentInfo,
    providers,
    busy = false,
    confirming = false;
  let edits = () => false,
    onSave,
    previous = '',
    generation = 0,
    stopReading;
  const root = document.createElement('div');
  root.id = 'sa-root';
  root.tabIndex = -1;
  document.documentElement.classList.add('zy-settings-only');
  document.body.append(root);
  const el = (id) => document.getElementById('sa-' + id);
  const at = (id, fn) => {
    const button = el(id);
    if (button) button.onclick = fn;
  };
  const attr = (value) =>
    String(value ?? '').replace(
      /[<>&"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const trim = (value) => String(value ?? '').trim();
  const short = (value, n = 100) => trim(value).slice(0, n);
  const initial = pages.includes(params.get('tab')) ? params.get('tab') : 'general';
  const svg = (path, size = 16) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  const icons = {
    key: svg(
      '<path d="M20 5a6 6 0 0 1-7.8 9.1L9 17H6v3H3v-4l7-7A6 6 0 0 1 20 5Z"/><circle cx="16.5" cy="8" r=".75"/>',
      18,
    ),
    lock: svg(
      '<rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v3"/>',
      15,
    ),
    eye: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'),
    off: svg(
      '<path d="M3 3l18 18M9.5 5.3 12 5c6.5 0 10 7 10 7l-3.1 4.2M6 6.8 2 12s3.5 7 10 7l3-.5M10 10a3 3 0 0 0 4.2 4.2"/>',
    ),
    pulse: svg('<path d="M2 12h5l3.5-9 3.5 18 3-9h5"/>'),
    settings: svg(
      '<path d="M3 6h5m5 0h8M3 12h11m5 0h2M3 18h4m5 0h9"/><circle cx="10.5" cy="6" r="2.3"/><circle cx="16.5" cy="12" r="2.3"/><circle cx="9.5" cy="18" r="2.3"/>',
      18,
    ),
    down: svg('<path d="M6 9l6 6 6-6"/>', 15),
    plus: svg('<path d="M12 4v16m-8-8h16"/>', 15),
    back: svg('<path d="M11 5l-7 7 7 7m-7-7h16"/>', 15),
    info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.5"/>', 16),
    check: svg('<path d="M5 12l4 4L19 6"/>', 16),
    edit: svg('<path d="M4 20l4-1L20 7l-3-3L5 16zM14 7l3 3"/>', 16),
    remove: svg('<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>', 15),
    warning: svg('<path d="M12 3L1.8 20h20.4L12 3zm0 6v4m0 3v.25"/>', 19),
    spark: svg('<path d="M11 3q0 8-9 10 9 1 9 9 1-8 9-9-8-2-9-10m8-2v6m-3-3h6"/>', 18),
  };
  const desk = () => document.getElementById('sa-form');
  const localOnly = '只保存到本机，不会发起生成。';
  const demo = () =>
    currentInfo?.mock
      ? `<div class="sa-demo">${icons.info}当前为演示模式。可以保存本机设置，已停用在线检测和试用。</div>`
      : '';
  const disabledOnline = () => (currentInfo?.mock ? 'disabled' : '');
  const writerName = () => {
    const chosen = providers?.current || currentInfo?.writer;
    if (!chosen?.providerId) return '';
    if (chosen.providerId === 'agy-official')
      return !chosen.model ? '' : /claude/i.test(chosen.model) ? 'Claude' : 'Gemini';
    if (chosen.providerId === 'codex-official') return 'ChatGPT';
    if (chosen.providerId === 'claude-official') return 'Claude';
    return 'API';
  };
  const send = (type, other = {}) => {
    if (parentOrigin === undefined) return;
    // Electron file:// parents have an opaque origin. No URLs, project names, keys or raw server text cross this boundary.
    parent.postMessage({ channel, type, ...other }, parentOrigin === 'null' ? '*' : parentOrigin);
  };
  function publish(force = false) {
    if (!currentInfo || parentOrigin === undefined) return;
    const data = {
      tab: page,
      dirty: !!edits(),
      busy: !!(busy || confirming),
      confirming,
      mock: !!currentInfo.mock,
      writer: writerName(),
      image: !!currentInfo.hasOpenAIKey,
      video: !!currentInfo.hasArkKey,
      review: currentInfo.review?.enabled === true,
      quality: ['480p', '720p', '1080p', '4k'].includes(currentInfo.video?.resolution)
        ? currentInfo.video.resolution
        : '',
      gateway:
        !!currentInfo.arkBase &&
        normalized(currentInfo.arkBase) !== 'https://ark.cn-beijing.volces.com/api/v3',
      batch: Number(currentInfo.imageConcurrency) || 0,
    };
    const sig = JSON.stringify(data);
    if (force || previous !== sig) send('settings-state', data);
    previous = sig;
    const save = el('save');
    if (save) save.disabled = !!(busy || confirming || !data.dirty);
  }
  function feedback(text = '', tone = 'muted') {
    const node = el('feedback');
    if (!node) return;
    node.textContent = text || localOnly;
    node.dataset.tone = tone;
    node.setAttribute('role', tone === 'bad' ? 'alert' : 'status');
  }

  // Map known failure classes to short instructions. Remote errors sometimes repeat submitted headers.
  const failure = (err) => {
    const probeMessages = {
      task_missing: '服务未找到测试任务。接口已响应，仍无法确认密钥或生成权限。',
      redirect: '接口返回重定向。请核对并直接填写最终服务地址。',
      unexpected: '响应与所选接口格式不符，请核对地址和服务类型。',
      upstream: '服务端暂时异常，请稍后再试。',
      payment: '服务拒绝请求，请核对账号的余额和计费状态。',
      rejected: '服务未接受检测，请核对接口类型、地址和账号权限。',
      timeout: '服务响应超时，请稍后再试。',
      demo: '演示模式已停用在线检测。',
    };
    if (Object.hasOwn(probeMessages, err?.probe)) return probeMessages[err.probe];
    const msg = String(err?.message || '');
    if (err?.name === 'AbortError') return '已停止等待。已发出的请求可能仍在处理，请勿重复提交。';
    if (/401|403|密钥无效|没有权限|认证|unauthorized/i.test(msg))
      return '授权失败。请核对密钥，以及它是否有该模型的权限。';
    if (/429|限流/.test(msg)) return '服务正在限流，请稍后再试，或减少同时生成的数量。';
    if (/重新填写|地址已改/.test(msg)) return '地址有变，请重新填写这个服务的密钥。';
    if (/404|地址|格式错误|not found/i.test(msg)) return '未找到接口，请核对服务地址和接口类型。';
    if (/密钥|API key/i.test(msg)) return '请检查密钥。不要带引号、空格或换行。';
    if (/模型名|模型 ID/.test(msg)) return '请核对模型 ID，使用服务商提供的完整名称。';
    if (/连接|连不上|network|fetch|超时/i.test(msg)) return '连接失败。请检查地址和网络后重试。';
    return '操作未完成。请检查输入和服务状态后重试。';
  };
  async function apiRequest(path, body, method, signal) {
    const response = await fetch('/api/' + path, {
      method: method || (body ? 'POST' : 'GET'),
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal,
      redirect: 'error',
      cache: 'no-store',
      mode: 'same-origin',
      credentials: 'omit',
    });
    const data = await response.json();
    if (!response.ok || data?.ok === false) {
      const err = new Error(
        String(data?.status || response.status) + ' ' + (data?.error || data?.message || ''),
      );
      if (path === 'ark/test' || path === 'secrets/test') err.probe = data?.reason;
      throw err;
    }
    return data;
  }
  function confirmAction({ title, body, accept = '继续', danger = false, target = '' }) {
    if (confirming) return Promise.resolve(false);
    confirming = true;
    publish();
    return new Promise((resolve) => {
      const dlg = document.createElement('dialog');
      dlg.className = 'sa-ask';
      dlg.setAttribute('aria-labelledby', 'sa-ask-title');
      dlg.setAttribute('aria-describedby', 'sa-ask-body');
      dlg.innerHTML = `<div class="sa-alert-icon">${icons.warning}</div>
        <h3 id="sa-ask-title">${attr(title)}</h3><p id="sa-ask-body">${attr(body)}</p>
        ${target ? `<code>${attr(target)}</code>` : ''}
        <div class="sa-actions"><button type="button">取消</button>
        <button type="button" class="${danger ? 'sa-danger' : 'sa-primary'}">${attr(accept)}</button></div>`;
      document.body.append(dlg);
      const buttons = dlg.querySelectorAll('button');
      function done(ok) {
        dlg.close();
        dlg.remove();
        confirming = false;
        publish();
        resolve(ok);
      }
      buttons[0].onclick = () => done(false);
      buttons[1].onclick = () => done(true);
      dlg.oncancel = (e) => {
        e.preventDefault();
        done(false);
      };
      dlg.showModal();
      buttons[0].focus();
    });
  }
  async function operation(label, action, online = false) {
    if (busy || confirming || (online && currentInfo?.mock)) return;
    busy = true;
    const focus = document.activeElement;
    const frame = desk();
    if (frame) frame.disabled = true;
    let timer;
    const stop = el('stop');
    if (online) {
      stopReading = new AbortController();
      timer = setTimeout(() => stopReading?.abort(), 105000);
      if (stop) {
        stop.hidden = false;
        stop.onclick = () => stopReading?.abort();
      }
    }
    publish();
    feedback(label);
    try {
      await action(stopReading?.signal);
    } catch (err) {
      feedback(failure(err), err?.probe === 'task_missing' ? 'caution' : 'bad');
    } finally {
      clearTimeout(timer);
      stopReading = undefined;
      if (stop) {
        stop.hidden = true;
        stop.onclick = null;
      }
      busy = false;
      if (frame) frame.disabled = false;
      publish();
      if (focus?.isConnected && document.activeElement === document.body && !focus.disabled)
        focus.focus({ preventScroll: true });
    }
  }
  const footer = (label) => `<footer class="sa-footer">
    <div class="sa-notice">${icons.lock}<span id="sa-feedback" role="status" aria-live="polite">${localOnly}</span></div>
    <button type="button" hidden id="sa-stop" title="停止等待不会撤回已发出的请求">停止等待</button>
    ${label ? `<button id="sa-save" type="button" class="sa-primary" disabled>${label}</button>` : ''}
  </footer>`;
  function invalid(id, message) {
    const input = el(id);
    if (input) {
      const details = input.closest('details');
      if (details) details.open = true;
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', 'sa-feedback');
      input.focus();
      input.scrollIntoView({ block: 'nearest' });
    }
    feedback(message, 'bad');
    return null;
  }
  function assign(data) {
    currentInfo = data;
    if (typeof info !== 'undefined' && info) Object.assign(info, data);
  }
  function assignProviders(data) {
    providers = data;
    if (typeof PROV !== 'undefined') PROV = data;
  }
  const normalized = (value) => trim(value).replace(/\/+$/, '');
  function endpoint(value) {
    const raw = normalized(value);
    if (
      !/^https?:\/\/[^\s/?#\\]+(\/[^\s?#\\]*)?$/i.test(raw) ||
      /[\u0000-\u001f]|sk-[A-Za-z0-9_-]{10,}/.test(raw)
    )
      return null;
    try {
      const url = new URL(raw);
      if (url.username || url.password || url.hash || url.search || !url.hostname) return null;
      return {
        url: raw,
        host: url.host,
        plain: url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname),
      };
    } catch {
      return null;
    }
  }
  const addressHint = '请填写完整接口地址，不要包含密码、密钥或查询参数。';
  const customHint = '只在可信网络使用 HTTP。它会明文传输密钥。';
  const safeID = (id, limit = 80) =>
    typeof id === 'string' &&
    id.length <= limit &&
    /^[\w.\-:/]{2,}$/.test(id) &&
    !/(?:^sk-|AIza)[\w-]{9,}/i.test(id);
  const modelOptions = (list, limit = 80) => {
    const result = document.createDocumentFragment();
    for (const id of [...new Set(list)].filter((id) => safeID(id, limit)).slice(0, 160))
      result.append(new Option(id, id));
    return result;
  };
  function keyField(configured) {
    return `<div class="sa-secret">
      <input id="sa-key" type="password" autocomplete="new-password" spellcheck="false" autocapitalize="off"
        aria-label="API Key" placeholder="${configured ? '已保存 · 不更换请留空' : '粘贴服务商提供的 API Key'}">
      <button id="sa-eye" type="button" aria-label="显示本次输入的密钥" aria-pressed="false" title="显示本次输入的密钥">${icons.eye}</button>
    </div>`;
  }
  function bindKey() {
    const key = el('key'),
      button = el('eye');
    function mask(hide) {
      key.type = hide ? 'password' : 'text';
      button.innerHTML = hide ? icons.eye : icons.off;
      button.title = hide ? '显示本次输入的密钥' : '隐藏密钥';
      button.setAttribute('aria-label', button.title);
      button.setAttribute('aria-pressed', String(!hide));
    }
    button.onclick = () => mask(key.type === 'text');
    const group = button.closest('.sa-secret');
    group.addEventListener('focusout', (e) => {
      if (!group.contains(e.relatedTarget)) mask(true);
    });
    window.onblur = () => mask(true);
    key.oncopy = (e) => {
      if (key.type === 'password') e.preventDefault();
    };
    return () => mask(true);
  }
  function auth(target, configured, prior, media = true) {
    if (!target) return invalid('base', addressHint);
    const key = trim(el('key').value);
    if (!key && !configured) return invalid('key', '请填写服务商提供的 API Key。');
    if (!key && normalized(prior) !== target.url)
      return invalid('key', '服务地址有变。请重新输入这个地址对应的密钥。');
    if (key && (/\s/.test(key) || (media && !/^[\w\-.]{16,}$/.test(key))))
      return invalid('key', '请核对密钥格式，去掉额外的引号、空格或换行。');
    return { key, target };
  }
  function remoteCheck(target, detail, action = '检测连接', paid = false) {
    return confirmAction({
      title: paid ? '确认发起一次模型调用？' : '确认连接这个服务？',
      body: detail + (target.plain ? ' ' + customHint : ''),
      target: target.host,
      accept: action,
    });
  }

  // Image and video use different local endpoints and never borrow the writing credential.
  function media() {
    const video = page === 'video';
    const service = video ? '火山方舟' : 'OpenAI';
    const path = video ? 'ark' : 'secrets';
    const home = video ? 'https://ark.cn-beijing.volces.com/api/v3' : 'https://api.openai.com/v1';
    const savedEndpoint = () => normalized(video ? currentInfo.arkBase : currentInfo.baseUrl) || home;
    const cfg = currentInfo.video || {};
    const review = currentInfo.review || {};
    const max = Number(video ? cfg.maxConcurrency : currentInfo.maxConcurrency) || (video ? 10 : 20);
    const limit = video ? 80 : 60;
    let saved = savedEndpoint();
    let custom = saved !== home;
    let configured = !!(video ? currentInfo.hasArkKey : currentInfo.hasOpenAIKey);
    const storedBatch = video ? cfg.concurrency : currentInfo.imageConcurrency;
    const resChoices = ['480p', '720p', '1080p', '4k'];
    const initialQuality = resChoices.includes(cfg.resolution) ? cfg.resolution : '720p';
    const model = short(video ? cfg.model : currentInfo.imageModel, limit);
    const advise = video
      ? '火山方舟需开通对应的视频模型。公司接口请使用管理员提供的地址和模型 ID。'
      : '图片生成使用单独的密钥。订阅写作账号后，仍需在这里设置图片服务。';
    const reviewFields = `<div class="sa-group sa-review">
      <div class="sa-between">
        <label class="sa-main-copy" for="sa-verify"><b>自动验收图片</b><small>使用 Codex 检查画面。验收和重画可能额外计费。</small></label>
        <input id="sa-verify" type="checkbox" role="switch" ${review.enabled !== false ? 'checked' : ''}>
      </div>
      <details id="sa-advanced"><summary>验收模型与思考深度 ${icons.down}</summary>
        <div class="sa-subgrid"><label><span>验收模型</span>
          <input id="sa-review" list="sa-catalog" autocomplete="off" spellcheck="false" maxlength="80" value="${attr(review.model)}" placeholder="使用 Codex 默认模型">
          <datalist id="sa-catalog"></datalist></label>
        <label><span>思考深度</span><select id="sa-effort">
          ${[
            ['', '默认'],
            ['minimal', '最少'],
            ['low', '低'],
            ['medium', '中'],
            ['high', '高'],
          ]
            .map(
              ([id, name]) =>
                `<option value="${id}" ${review.effort === id ? 'selected' : ''}>${name}</option>`,
            )
            .join('')}
        </select></label></div>
        <div class="sa-inset"><small id="sa-catalog-hint">留空使用 Codex 默认模型。</small>
          <button type="button" id="sa-review-test" ${disabledOnline()}>试用验收模型</button></div>
      </details>
    </div>`;
    const videoFields = `<div class="sa-subgrid sa-video-row">
      <div><span class="sa-label" id="sa-res-label">分辨率</span>
        <div class="sa-segments sa-resolutions" role="group" aria-labelledby="sa-res-label">
          ${resChoices.map((value) => `<button type="button" data-quality="${value}" aria-pressed="${value === initialQuality}">${value === '4k' ? '4K' : value}</button>`).join('')}
        </div>
      </div>
      <label class="sa-audio"><span>同步声音</span>
        <input id="sa-audio" type="checkbox" role="switch" ${cfg.generateAudio !== false ? 'checked' : ''}>
      </label>
    </div>
    <small>分辨率和声音以模型支持为准。首帧生成沿用首张图的画幅。</small>`;

    root.innerHTML = `<fieldset id="sa-form">
      ${demo()}
      <section class="sa-group ss-connexion">
        <div class="sa-group-title"><h3>${icons.key}连接服务</h3>
          <span class="sa-tag" id="sa-status"></span>
          <button class="sa-link" id="sa-remove" type="button">移除密钥</button>
        </div>
        <div class="sa-advice">${advise}</div>
        <div class="sa-route">
          <div class="sa-segments" role="group" aria-label="服务地址">
            <button type="button" id="sa-native">${service}</button><button type="button" id="sa-custom">自定义接口</button>
          </div>
          <code id="sa-host"></code>
        </div>
        <label id="sa-base-wrap"><span>接口地址 <small>Base URL</small></span>
          <input id="sa-base" type="url" spellcheck="false" autocomplete="off" placeholder="${video ? '例如 https://gateway.example.com/api/v3' : '例如 https://gateway.example.com/v1'}"></label>
        <div class="sa-keyline">
          <label for="sa-key">API Key</label>
          <span id="sa-key-origin"></span>
        </div>
        <div class="sa-inline">
          ${keyField(configured)}
          <button type="button" class="sa-test" id="sa-test" ${disabledOnline()}>${icons.pulse}检测连接</button>
        </div>
        <div id="sa-test-state" class="sa-hint">${video ? '检测只查询任务接口，不会生成视频。' : '检测只读取模型目录，不会生成图片。'}</div>
      </section>
      <section class="sa-group">
        <div class="sa-group-title"><h3>${icons.settings}生成参数</h3></div>
        <div class="sa-subgrid">
          <label><span>模型 ID</span>
            <input id="sa-model" value="${attr(model)}" list="sa-models" spellcheck="false" autocomplete="off" maxlength="${limit}" placeholder="${video ? '输入模型 ID' : '输入模型 ID 或检测后选择'}">
            <datalist id="sa-models"></datalist>
          </label>
          <div><label for="sa-batch">同时生成</label>
            <div class="sa-count">
              <button type="button" id="sa-minus" aria-label="减少同时生成数量">−</button>
              <input id="sa-batch" type="number" inputmode="numeric" min="1" max="${max}" step="1" value="${Number(storedBatch) || 1}">
              <button type="button" id="sa-plus" aria-label="增加同时生成数量">+</button>
            </div>
          </div>
        </div>
        ${video ? videoFields : `<small>可手动填写模型 ID。遇到限流时，调低同时生成的张数（1–${max}）。</small>`}
      </section>
      ${video ? '' : reviewFields}
    </fieldset>${footer('保存设置')}`;
    const base = el('base'),
      input = el('key');
    const modelEl = el('model'),
      batch = el('batch');
    const hide = bindKey();
    const quality = () => root.querySelector('[data-quality][aria-pressed="true"]')?.dataset.quality;
    const destination = () => (custom ? normalized(base.value) : home);
    base.value = custom ? endpoint(saved)?.url || '' : '';
    const settingsValue = () =>
      video
        ? {
            video: {
              model: trim(modelEl.value),
              resolution: quality(),
              concurrency: Number(batch.value),
              generateAudio: el('audio').checked,
            },
          }
        : {
            imageModel: trim(modelEl.value),
            imageConcurrency: Number(batch.value),
            review: {
              enabled: el('verify').checked,
              model: trim(el('review').value),
              effort: el('effort').value,
            },
          };
    let baseline = JSON.stringify(settingsValue());
    let entryDestination;
    const needsKey = () => !!input.value || destination() !== saved;
    edits = () => needsKey() || baseline !== JSON.stringify(settingsValue());
    function identify() {
      const marker = el('status');
      marker.dataset.on = String(configured);
      marker.textContent = configured ? '已填密钥' : '未配置';
      el('remove').hidden = !configured;
      el('key-origin').textContent =
        !video && configured && currentInfo.keySource === '系统环境变量' ? '来自系统环境变量' : '';
      input.placeholder = configured ? '已保存 · 不更换请留空' : '粘贴服务商提供的 API Key';
    }
    function showHost() {
      const value = endpoint(destination());
      el('host').textContent = value?.host || (custom ? '使用提供给你的完整接口地址' : '');
      el('native').setAttribute('aria-pressed', String(!custom));
      el('custom').setAttribute('aria-pressed', String(custom));
      el('base-wrap').hidden = !custom;
      const hint = el('test-state');
      const changed = destination() !== saved;
      const reenter = configured && changed && !input.value;
      hint.textContent = reenter
        ? '更改地址后，请输入这个服务的密钥。'
        : value?.plain
          ? customHint
          : video
            ? '检测只查询任务接口，不会生成视频。'
            : '检测只读取模型目录，不会生成图片。';
      hint.dataset.tone = reenter || value?.plain ? 'caution' : 'muted';
      if (!video)
        el('models').replaceChildren(
          modelOptions(changed || input.value ? [] : currentInfo.imageModels || [], 60),
        );
    }
    function showBatch() {
      el('minus').disabled = Number(batch.value) <= 1;
      el('plus').disabled = Number(batch.value) >= max;
    }
    function route(flag) {
      if (custom === flag) return;
      custom = flag;
      hide();
      showHost();
      feedback();
      publish();
      if (custom) base.focus();
    }
    function bump(by) {
      const n = Number(batch.value);
      batch.value = String(Math.min(max, Math.max(1, Number.isInteger(n) ? n + by : 1)));
      batch.dispatchEvent(new Event('input', { bubbles: true }));
    }
    at('native', () => route(false));
    at('custom', () => route(true));
    at('minus', () => bump(-1));
    at('plus', () => bump(1));
    base.addEventListener('input', showHost);
    input.addEventListener('input', () => {
      entryDestination = trim(input.value) ? destination() : undefined;
      showHost();
    });
    batch.addEventListener('input', showBatch);
    if (video) {
      const qualities = root.querySelectorAll('[data-quality]');
      function flash() {
        const limited = /seedance[-_.]?2[-_.]?5[-_.]?flash/i.test(modelEl.value);
        for (const btn of qualities) btn.disabled = limited && ['1080p', '4k'].includes(btn.dataset.quality);
        if (limited && ['1080p', '4k'].includes(quality()))
          feedback('Flash 模型最高支持 720p，请调整分辨率。', 'bad');
      }
      for (const b of qualities)
        b.onclick = () => {
          qualities.forEach((t) => t.setAttribute('aria-pressed', String(b === t)));
          feedback();
          publish();
        };
      modelEl.addEventListener('input', () => {
        showHost();
        queueMicrotask(flash);
      });
      flash();
      el('models').replaceChildren(
        modelOptions([model, 'doubao-seedance-2-5-260628', 'doubao-seedance-2-5-flash-261115']),
      );
    } else {
      const catalog = currentInfo.reviewCatalog || {};
      el('catalog').replaceChildren(
        modelOptions([review.model, catalog.defaultModel, ...(catalog.models || [])]),
      );
      if (safeID(catalog.defaultModel))
        el('catalog-hint').textContent = 'Codex 默认模型 · ' + catalog.defaultModel;
      at('review-test', async () => {
        if (currentInfo.mock || busy) return;
        const id = trim(el('review').value);
        if (id && !safeID(id)) return invalid('review', '请核对验收模型 ID。');
        if (
          !(await confirmAction({
            title: '试用一次验收模型？',
            body: '将通过 Codex 发出一条简短的文字请求，可能扣费或消耗账号额度。这个测试无法确认模型是否支持看图。',
            target: id || 'Codex 默认模型',
            accept: '确认试用',
          }))
        )
          return;
        await operation(
          '正在等待 Codex 回复…',
          async (signal) => {
            await apiRequest(
              'review-test',
              { model: id, effort: el('effort').value, confirm: true },
              'POST',
              signal,
            );
            feedback('已收到文字回复。图片验收能力仍需实际验证。', 'good');
          },
          true,
        );
      });
    }
    identify();
    showBatch();
    showHost();

    const getAuth = () => auth(endpoint(destination()), configured, saved);
    const requestBody = ({ key, target }) => {
      const url = target.url === home ? '' : target.url;
      return video ? { arkApiKey: key, arkBaseUrl: url } : { openaiApiKey: key, openaiBaseUrl: url };
    };
    at('test', async () => {
      if (currentInfo.mock || busy) return;
      const account = getAuth();
      if (!account) return;
      const action = video
        ? '将使用密钥查询任务接口，不会提交视频任务。'
        : '将使用密钥读取模型目录，不会提交生图任务。';
      if (!(await remoteCheck(account.target, action + '请确认以下域名属于你信任的服务。'))) return;
      showHost();
      await operation(
        '检测中…',
        async (signal) => {
          const body = requestBody(account);
          if (video) body.model = trim(modelEl.value);
          const result = await apiRequest(path + '/test', body, 'POST', signal);
          const matches = new Set(
            (result.imageModels || []).filter(
              (id) => safeID(id, 60) && (!account.key || !id.includes(account.key)),
            ),
          );
          const target = el('test-state');
          target.textContent = video
            ? '接口已响应，尚未验证视频生成权限。'
            : matches.size
              ? '目录返回 ' + matches.size + ' 个图像模型。可在下方选择，出图权限尚未验证。'
              : '接口已响应，未找到图像模型。请核对权限或手动填写模型 ID。';
          target.dataset.tone = video || matches.size ? 'good' : 'caution';
          if (!video) el('models').replaceChildren(modelOptions([...matches], 60));
          feedback(needsKey() ? '检测完成。连接信息还未保存。' : '检测完成，未发起生成。');
        },
        true,
      );
    });
    at('remove', async () => {
      if (!configured || busy) return;
      const medium = video ? '视频' : '图片';
      if (
        !(await confirmAction({
          title: '移除' + medium + '密钥？',
          body: '将移除本机保存的密钥和服务地址。生成参数与其他账号会保留。系统环境变量中的密钥仍可能在下次启动时生效。',
          accept: '移除密钥',
          danger: true,
        }))
      )
        return;
      await operation('正在移除密钥…', async () => {
        await apiRequest(path, undefined, 'DELETE');
        configured = false;
        custom = false;
        saved = home;
        base.value = '';
        input.value = '';
        hide();
        if (video) Object.assign(currentInfo, { hasArkKey: false, arkBase: '' });
        else Object.assign(currentInfo, { hasOpenAIKey: false, baseUrl: home, keySource: '' });
        identify();
        showHost();
        feedback('已移除本机的' + medium + '密钥。', 'good');
      });
    });

    async function save() {
      if (busy || !edits()) return;
      const account = needsKey() ? getAuth() : null;
      if (needsKey() && !account) return;
      const id = trim(modelEl.value);
      if (id && !safeID(id, limit)) return invalid('model', '请核对模型 ID，不要在这里填写密钥。');
      if (id && !(video ? /^[\w.\-]{2,80}$/ : /^[\w.\-]{2,60}$/).test(id))
        return invalid('model', '模型 ID 请使用字母、数字、点、横线或下划线。');
      if (!Number.isInteger(Number(batch.value)) || +batch.value < 1 || +batch.value > max)
        return invalid('batch', '请输入 1 到 ' + max + ' 的整数。');
      if (video && /seedance[-_.]?2[-_.]?5[-_.]?flash/i.test(id) && ['1080p', '4k'].includes(quality()))
        return invalid('model', 'Flash 模型最高支持 720p，请调整分辨率。');
      if (!video && trim(el('review').value) && !safeID(trim(el('review').value)))
        return invalid('review', '请核对验收模型 ID。');
      if (
        account &&
        (account.target.plain ||
          account.target.url !== saved ||
          (configured && account.key) ||
          (entryDestination && entryDestination !== destination()))
      ) {
        if (
          !(await confirmAction({
            title: configured ? '替换已保存的连接？' : '保存这个服务？',
            body:
              '本次只保存到本机。后续生成时，密钥和创作内容将发往这个服务。' +
              (account.target.plain ? ' ' + customHint : ''),
            target: account.target.host,
            accept: '确认保存',
          }))
        )
          return;
      }
      await operation('正在保存…', async () => {
        const next = settingsValue();
        let keyCommitted = false;
        if (account) {
          await apiRequest(path, requestBody(account));
          saved = account.target.url;
          configured = true;
          custom = saved !== home;
          input.value = '';
          hide();
          if (video) Object.assign(currentInfo, { hasArkKey: true, arkBase: saved });
          else Object.assign(currentInfo, { hasOpenAIKey: true, baseUrl: saved, keySource: '工作台设置' });
          identify();
          showHost();
          keyCommitted = true;
        }
        if (baseline !== JSON.stringify(next)) {
          try {
            await apiRequest('settings', next);
          } catch (err) {
            if (keyCommitted) {
              feedback('连接已保存，但参数保存失败。' + failure(err), 'bad');
              return;
            }
            throw err;
          }
          baseline = JSON.stringify(next);
          if (video) Object.assign(currentInfo.video || {}, next.video);
          else Object.assign(currentInfo, next);
        }
        try {
          assign(await apiRequest('info'));
        } catch {
          feedback('已保存。本机状态未刷新，请稍后重新打开设置核对。', 'caution');
          return;
        }
        media();
        if (configured) send('settings-saved');
        feedback(keyCommitted ? '已保存连接，未发起生成。' : '已保存生成参数。', 'good');
      });
    }
    onSave = save;
    at('save', save);
  }

  const writerTypes = {
    'codex-api': ['OpenAI 兼容', '需支持 Responses 接口。地址通常以 /v1 结尾。'],
    'gemini-api': ['Gemini', '通过 Gemini 命令行调用。保存时会自动去掉地址末尾的 /v1 或 /v1beta。'],
    'claude-api': ['Claude 兼容', '支持直连或模型映射，常用于兼容 Claude 的公司服务。'],
  };
  function visibleText(value, limit = 60) {
    const s = short(value, limit);
    return /(?:sk-|AIza)[\w-]{10,}|Bearer\s|\?[^ ]*(?:token|key)=/i.test(s) ? '' : s;
  }
  async function fetchProviders() {
    const data = await apiRequest('providers');
    if (!data.current || !Array.isArray(data.providers)) throw Error();
    assignProviders(data);
  }
  function changedWriter() {
    publish();
    send('settings-writer-changed', { tab: page, writer: writerName() });
    send('settings-saved');
  }
  async function askDiscard() {
    return (
      !edits() ||
      (await confirmAction({
        title: '放弃未保存的修改？',
        body: '这一页未保存的内容会丢失。',
        accept: '放弃修改',
        danger: true,
      }))
    );
  }
  async function writerProbe(body, target) {
    if (currentInfo.mock || busy) return;
    if (!target) return invalid('base', addressHint);
    if (!body.model) return invalid('models', '请先填写要试用的模型 ID。');
    if (
      !(await remoteCheck(
        target,
        '将用「' + visibleText(body.model, 90) + '」发送简短的测试请求，可能计费。请确认以下域名和模型。',
        '确认试用',
        true,
      ))
    )
      return;
    await operation(
      '等待模型回复…',
      async (signal) => {
        await apiRequest('providers/probe', body, 'POST', signal);
        feedback('接口已响应测试请求。正式写作仍取决于模型权限与客户端配置。', 'good');
      },
      true,
    );
  }
  function writer(text = '') {
    const all = providers.providers;
    const custom = all.filter((p) => !p.builtin);
    const current = providers.current;
    const selected = all.find((p) => p.id === current.providerId);
    const entries = [];
    let selectedEntry = '';
    const options = all
      .map((p) => {
        const models = (p.models || [])
          .map((m) => {
            const key = String(entries.length);
            entries.push({ p, m });
            const chosen = p.id === current.providerId && String(m.id) === String(current.model);
            if (chosen) selectedEntry = key;
            return `<option value="${key}" ${chosen ? 'selected' : ''}>${attr(visibleText(p.name, 46))} · ${attr(visibleText(m.label || m.id, 74) || '默认模型')}</option>`;
          })
          .join('');
        return `<optgroup label="${attr(visibleText(p.name))}">${models}</optgroup>`;
      })
      .join('');
    const active = !!writerName();
    root.innerHTML = `<fieldset id="sa-form">
      ${demo()}
      ${
        !active && !currentInfo.mock
          ? `<section class="sa-group sa-welcome">
        <div class="sa-welcome-stack" aria-hidden="true">
          <svg viewBox="0 0 96 64" width="92" height="60" fill="none">
            <defs>
              <linearGradient id="sa-blue" x1="0%" y1="0%" x2="90%" y2="100%">
                <stop stop-color="#cdeeff"/><stop offset=".4" stop-color="#919bff"/><stop offset="1" stop-color="#6543e6"/>
              </linearGradient>
              <linearGradient id="sa-jade" x1="10%" y1="0%" x2="88%" y2="100%">
                <stop stop-color="#beffe9"/><stop offset=".42" stop-color="#45d2bf"/><stop offset="1" stop-color="#077879"/>
              </linearGradient>
              <linearGradient id="sa-glaze" x2="40%" y2="100%">
                <stop stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/>
              </linearGradient>
            </defs>
            <g transform="rotate(-10 30 30)">
              <rect x="7" y="6" width="49" height="49" rx="15" fill="url(#sa-blue)" stroke="url(#sa-glaze)" stroke-width="1.5"/>
              <path d="M30 13q2 15 17 17-15 3-17 18-3-15-18-18 15-2 18-17" fill="white"/>
              <path d="M43 13q1 5 6 6-5 1-6 6-1-5-6-6 5-1 6-6" fill="white"/>
            </g>
            <g transform="rotate(9 66 36)">
              <rect x="43" y="12" width="47" height="47" rx="14" fill="url(#sa-jade)" stroke="url(#sa-glaze)" stroke-width="1.5"/>
              <path d="M55 36v1m5-7v12m6-17v21m6-17v14m6-10v5" stroke="white" stroke-width="3.4" stroke-linecap="round"/>
            </g>
          </svg>
        </div>
        <div><h3>用自己的账号写作</h3><small>通过官方客户端登录 Gemini 或 ChatGPT，无需在这里填密码。</small></div>
        <button id="sa-connect" class="sa-primary" type="button">连接写作账号</button>
      </section>`
          : ''
      }
      <section class="sa-group sa-writer-home">
        <div class="sa-group-title">
          <h3>${icons.spark}工作台写作模型</h3>
          <span class="sa-tag" data-on="${active}">${active ? '已选择' : '待选择'}</span>
        </div>
        <div class="sa-advice">${active ? '切换模型后，已有剧本和分镜会保留。' : '已经登录官方客户端或添加了自定义服务？在下方选择模型。'}</div>
        <div class="sa-inline">
          <select id="sa-choice" aria-label="工作台写作模型">
            <option value="" disabled ${selectedEntry === '' ? 'selected' : ''}>${active ? '当前 · ' + attr(visibleText(selected?.name || '写作模型')) + ' · ' + attr(visibleText(current.model) || '默认模型') : '选择写作模型'}</option>
            ${options}
          </select>
          <button id="sa-select" class="sa-primary" type="button" disabled>用于写作</button>
        </div>
        <div class="sa-hint" id="sa-selection-note"></div>
      </section>
      <section class="sa-group sa-sources">
        <div class="sa-group-title"><h3>${icons.key}自定义 API</h3><button type="button" id="sa-add">${icons.plus}添加服务</button></div>
        <div class="sa-advice">已有公司或第三方接口？用服务商提供的密钥、接口地址和模型 ID 接入。</div>
        ${custom
          .map((p, i) => {
            const url = endpoint(p.baseUrl),
              site = endpoint(p.site);
            const desc = writerTypes[p.type]?.[0] || 'API';
            const name = visibleText(p.name) || '服务 ' + (i + 1);
            return `<div class="sa-source">
            <div class="sa-between"><span class="sa-provider-name"><b>${attr(name)}</b>
              ${p.id === current.providerId ? '<span class="sa-tag" data-on="true">已选择</span>' : ''}</span>
              <button type="button" class="sa-link" data-edit="${i}">${icons.edit}编辑</button></div>
            <div class="sa-hint">${attr(desc)} · ${attr(url?.host || '请检查接口地址')} · ${p.hasKey ? '已填密钥' : '待配置'}</div>
            ${visibleText(p.note, 100) ? `<small>${attr(visibleText(p.note, 100))}</small>` : ''}
            <div class="sa-chips">${(p.models || []).map((m, j) => `<button type="button" data-pid="${i}" data-mid="${j}" aria-pressed="${p.id === current.providerId && m.id === current.model}">${attr(visibleText(m.label || m.id, 80))}</button>`).join('')}</div>
            <div class="sa-source-actions">
              <button type="button" data-probe="${i}" ${disabledOnline()}>试用模型</button>
              ${site ? `<a rel="noopener noreferrer" target="_blank" href="${attr(site.url)}">服务商网站</a>` : ''}
              <button type="button" class="sa-remove sa-link" data-delete="${i}">${icons.remove}删除</button>
            </div>
          </div>`;
          })
          .join('')}
        ${
          custom.length
            ? ''
            : `<div class="sa-catalogue">
          ${Object.values(writerTypes)
            .map(([label, hint]) => `<div title="${attr(hint)}"><span></span>${label}</div>`)
            .join('')}
        </div>`
        }
      </section>
      <div class="sa-message">${icons.info}<p>这里的模型用于创作者工作台。写作、试用和自动验收可能消耗额度，具体以所选服务为准。</p></div>
    </fieldset>${footer()}`;
    at('connect', async () => {
      if (await askDiscard()) {
        if (edits()) {
          writer();
          publish();
        }
        send('writer-connect');
      }
    });
    const choice = el('choice');
    edits = () => choice.value !== selectedEntry;
    function selection() {
      const p = entries[choice.value]?.p;
      el('select').disabled = !edits() || !p;
      el('selection-note').textContent = !p
        ? '只需设置你要用的服务。也可以直接编辑剧本。'
        : !p.builtin
          ? '写作时会使用这个接口，按服务商规则计费。'
          : p.id === 'claude-official'
            ? '使用 Claude Code，需先通过官方客户端登录。'
            : '这里展示本机配置的模型清单，模型权限以登录账号为准。';
    }
    choice.addEventListener('change', selection);
    selection();
    const apply = async () => {
      const item = entries[choice.value];
      if (!item || !edits() || busy) return;
      const { p, m } = item;
      if (
        !(await confirmAction({
          title: '切换工作台写作模型？',
          body: '已有文档会保留。下次写作时，所需的项目内容将发给这个服务，可能消耗额度或产生费用。',
          target:
            (visibleText(p.name) || '自定义服务') +
            ' · ' +
            (visibleText(m.label || m.id) || '默认模型') +
            (p.builtin ? '' : ' · ' + (endpoint(p.baseUrl)?.host || '请核对接口')),
          accept: '用于写作',
        }))
      )
        return;
      await operation('正在切换写作模型…', async () => {
        const result = await apiRequest('providers/select', { providerId: p.id, model: m.id });
        assignProviders({ ...providers, current: result.current, label: result.label });
        writer('已选择写作模型，未发起调用。');
        changedWriter();
      });
    };
    onSave = apply;
    at('select', apply);
    at('add', async () => {
      if (await askDiscard()) writerForm();
    });
    root.querySelectorAll('[data-edit]').forEach(
      (b) =>
        (b.onclick = async () => {
          if (await askDiscard()) writerForm(custom[b.dataset.edit]);
        }),
    );
    root.querySelectorAll('[data-pid]').forEach(
      (b) =>
        (b.onclick = () => {
          const p = custom[b.dataset.pid],
            m = p.models[b.dataset.mid];
          choice.value = String(entries.findIndex((item) => item.p === p && item.m === m));
          selection();
          publish();
          choice.scrollIntoView({ block: 'nearest' });
          if (!el('select').disabled) el('select').focus();
        }),
    );
    root.querySelectorAll('[data-probe]').forEach(
      (b) =>
        (b.onclick = async () => {
          const p = custom[b.dataset.probe];
          const id = (current.providerId === p.id && current.model) || p.models?.[0]?.id;
          const model = p.mode === 'map' ? p.map?.[id] || p.map?.sonnet : id;
          await writerProbe({ id: p.id, model }, endpoint(p.baseUrl));
        }),
    );
    root.querySelectorAll('[data-delete]').forEach(
      (b) =>
        (b.onclick = async () => {
          if (!(await askDiscard())) return;
          const p = custom[b.dataset.delete];
          if (
            !(await confirmAction({
              title: '删除这个写作服务？',
              body: '本机保存的服务地址和 API Key 会一起删除。已有的项目与文档会保留。',
              target: visibleText(p.name) || '自定义服务',
              accept: '删除服务',
              danger: true,
            }))
          )
            return;
          await operation('正在移除服务…', async () => {
            const result = await apiRequest('providers/' + encodeURIComponent(p.id), undefined, 'DELETE');
            assignProviders(result);
            writer('已删除写作服务。');
            if (p.id === current.providerId) changedWriter();
          });
        }),
    );
    feedback(text || '保存设置不会提交作品。', text ? 'good' : 'muted');
  }

  function writerForm(provider) {
    const p = provider || {};
    const type = Object.hasOwn(writerTypes, p.type) ? p.type : 'codex-api';
    const prior = endpoint(p.baseUrl);
    const modelValues = p.mode === 'map' ? '' : (p.models || []).map((m) => m.id).join('\n');
    const slots = ['sonnet', 'opus', 'haiku'];
    root.innerHTML = `<fieldset id="sa-form">
      ${demo()}
      <section class="sa-group sa-edit">
        <div class="sa-group-title"><h3>${p.id ? '编辑写作服务' : '添加写作服务'}</h3>
          <button id="sa-back" type="button" class="sa-link">${icons.back}返回列表</button>
        </div>
        <div class="sa-pair">
          <label><span>服务名称</span><input id="sa-name" placeholder="例如 工作室写作" maxlength="40" value="${attr(visibleText(p.name, 40))}"></label>
          <label><span>接口类型</span><select id="sa-kind">
            ${Object.entries(writerTypes)
              .map(
                ([key, [label]]) =>
                  `<option value="${key}" ${key === type ? 'selected' : ''}>${label}</option>`,
              )
              .join('')}
          </select></label>
        </div>
        <label><span>接口地址 <small>Base URL</small></span>
          <input type="url" id="sa-base" value="${attr(prior?.url)}" autocomplete="off" placeholder="https://gateway.example.com/v1" spellcheck="false">
        </label>
        <div id="sa-kind-help" class="sa-hint"></div>
        <label for="sa-key">API Key</label>
        <div class="sa-inline">
          ${keyField(!!p.hasKey)}
          <button id="sa-model-fetch" type="button" ${disabledOnline()}>${icons.pulse}获取模型列表</button>
        </div>
        <label id="sa-mode-wrap"><span>接入方式</span>
          <select id="sa-mode"><option value="direct">直接指定模型</option><option value="map" ${p.mode === 'map' ? 'selected' : ''}>模型映射</option></select>
        </label>
        <div id="sa-direct">
          <label><span>模型 ID <small>每行一个，最多 50 个</small></span>
            <textarea id="sa-models" spellcheck="false" placeholder="填入完整模型 ID，或从获取的列表中选择" rows="2">${attr(modelValues)}</textarea>
          </label>
        </div>
        <div id="sa-map" class="sa-map">
          ${slots.map((k) => `<label><span>${k[0].toUpperCase() + k.slice(1)}</span><input id="sa-map-${k}" list="sa-fetched" value="${attr(p.map?.[k])}" placeholder="${k === 'sonnet' ? '必填' : '选填'}" spellcheck="false"></label>`).join('')}
          <datalist id="sa-fetched"></datalist>
        </div>
        <div class="sa-chips" id="sa-picks" hidden></div>
        <details ${p.note || p.site ? 'open' : ''}><summary>备注与网站（选填） ${icons.down}</summary>
          <div class="sa-pair">
            <label><span>备注</span><input id="sa-note" maxlength="100" value="${attr(visibleText(p.note, 100))}"></label>
            <label><span>服务商网站</span><input id="sa-site" type="url" maxlength="200" value="${attr(endpoint(p.site)?.url)}"></label>
          </div>
        </details>
        <div class="sa-inset"><small>试用会用第一个模型发送一次短请求，可能计费。</small>
        <button type="button" id="sa-probe" ${disabledOnline()}>试用模型</button></div>
      </section>
    </fieldset>${footer('保存服务')}`;
    const key = el('key'),
      base = el('base'),
      mode = el('mode'),
      kind = el('kind');
    const mapping = () => kind.value === 'claude-api' && mode.value === 'map';
    const names = () => [
      ...new Set(
        el('models')
          .value.split(/[\n,，]/)
          .map(trim)
          .filter(Boolean),
      ),
    ];
    const fields = () => ({
      id: p.id,
      type: kind.value,
      baseUrl: normalized(base.value),
      name: trim(el('name').value),
      mode: mapping() ? 'map' : 'direct',
      wireApi: 'responses',
      map: Object.fromEntries(slots.map((k) => [k, trim(el('map-' + k).value)])),
      models: names(),
      note: trim(el('note').value),
      site: trim(el('site').value),
    });
    const initial = JSON.stringify(fields());
    edits = () => !!key.value || JSON.stringify(fields()) !== initial;
    const mask = bindKey();
    function fieldsChanged() {
      el('mode-wrap').hidden = kind.value !== 'claude-api';
      el('map').hidden = !mapping();
      el('direct').hidden = mapping();
      el('kind-help').textContent = writerTypes[kind.value][1];
      el('picks').hidden = true;
      el('picks').replaceChildren();
      el('fetched').replaceChildren();
    }
    fieldsChanged();
    for (const node of [mode, kind, base, key]) node.addEventListener('input', fieldsChanged);
    at('back', async () => {
      if (!(await askDiscard())) return;
      mask();
      key.value = '';
      writer();
      el('add').focus();
      publish();
    });
    function connection() {
      let value = normalized(base.value);
      if (kind.value === 'gemini-api') value = value.replace(/\/(v1|v1beta)$/i, '');
      const account = auth(endpoint(value), !!p.hasKey, prior?.url, false);
      if (!account) return null;
      return {
        target: account.target,
        body: { id: p.id, type: kind.value, baseUrl: account.target.url, apiKey: account.key },
      };
    }
    at('model-fetch', async () => {
      if (currentInfo.mock || busy) return;
      const c = connection();
      if (!c) return;
      if (
        !(await remoteCheck(
          c.target,
          '将使用密钥读取对方的模型列表。请确认这个域名属于你信任的服务。',
          '获取列表',
        ))
      )
        return;
      await operation(
        '正在读取模型列表…',
        async (signal) => {
          const r = await apiRequest('providers/test', c.body, 'POST', signal);
          const models = [
            ...new Set(
              (r.models || []).filter(
                (m) => safeID(m, 120) && (!c.body.apiKey || !m.includes(c.body.apiKey)),
              ),
            ),
          ].slice(0, 160);
          if (!models.length) {
            feedback('未读取到模型列表。可以手动填写模型 ID。', 'caution');
            return;
          }
          el('fetched').replaceChildren(modelOptions(models, 120));
          const node = el('picks');
          node.hidden = mapping();
          node.replaceChildren();
          for (const id of models) {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = id;
            b.setAttribute('aria-pressed', String(names().includes(id)));
            b.onclick = () => {
              const chosen = names();
              const use = chosen.includes(id);
              if (!use && chosen.length >= 50) {
                feedback('最多可以添加 50 个模型。', 'bad');
                return;
              }
              el('models').value = (use ? chosen.filter((n) => n !== id) : [...chosen, id]).join('\n');
              b.setAttribute('aria-pressed', String(!use));
              feedback();
              publish();
            };
            node.append(b);
          }
          feedback('已读取模型列表，请选择需要的模型。', 'good');
        },
        true,
      );
    });
    el('models').oninput = () => {
      const chosen = names();
      for (const b of el('picks').querySelectorAll('button'))
        b.setAttribute('aria-pressed', String(chosen.includes(b.textContent)));
    };
    at('probe', async () => {
      const c = connection();
      if (!c) return;
      const id = mapping() ? fields().map.sonnet : names()[0];
      if (!id) return invalid(mapping() ? 'map-sonnet' : 'models', '请填写要试用的模型 ID。');
      await writerProbe({ ...c.body, model: id }, c.target);
    });
    async function save() {
      if (!edits() || busy) return;
      const values = fields();
      if (!values.name || !visibleText(values.name)) return invalid('name', '请填写服务名称。');
      const c = connection();
      if (!c) return;
      if (mapping() && !values.map.sonnet) return invalid('map-sonnet', '请填写 Sonnet 对应的模型。');
      if (!mapping() && (!values.models.length || values.models.length > 50))
        return invalid('models', '请填写 1 到 50 个模型 ID。');
      if (!mapping() && values.models.some((id) => !visibleText(id, 150)))
        return invalid('models', '请核对模型 ID，不要在这里粘贴密钥。');
      if (values.site && !endpoint(values.site)) return invalid('site', addressHint);
      if (values.note && !visibleText(values.note, 100)) return invalid('note', '备注中请不要包含密钥。');
      if (
        (c.target.url !== prior?.url || key.value || c.target.plain) &&
        !(await confirmAction({
          title: '保存写作服务？',
          body:
            '之后用这个服务写作时，密钥与所需的项目内容会发往这里。' +
            (c.target.plain ? ' ' + customHint : ''),
          target: c.target.host,
          accept: '确认保存',
        }))
      )
        return;
      await operation('正在保存写作服务…', async () => {
        const r = await apiRequest('providers', { ...values, ...c.body });
        key.value = '';
        mask();
        assignProviders(r);
        writer('已保存服务。选择模型并点击「用于写作」即可切换。');
        if (r.current?.providerId === r.id) changedWriter();
        el('choice').focus();
      });
    }
    onSave = save;
    at('save', save);
    feedback();
    el('name').focus();
    publish();
  }

  // Retain the engine's workflow and skill editor, including history and streamed updates.
  const skillDirty = () =>
    !!(
      WFdirty ||
      skDirty() ||
      trim(document.getElementById('skIns')?.value) ||
      [...document.querySelectorAll('.modal-bg input,.modal-bg textarea')].some((node) => node.value)
    );
  const skillEdits = async () => {
    if (!(await askDiscard())) return false;
    WFdirty = false;
    return true;
  };
  const managerObserver = new MutationObserver(() => {
    if (page !== 'skills') return;
    for (const row of root.querySelectorAll('.skrow:not([role])')) {
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.onkeydown = (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          row.click();
        }
      };
    }
    for (const card of root.querySelectorAll('.wfcard:not([data-sa])')) {
      card.dataset.sa = 'true';
      card.querySelector('.wft')?.setAttribute('aria-label', '步骤名称');
      card.querySelector('.wfd')?.setAttribute('aria-label', '步骤说明');
      card.querySelector('textarea')?.setAttribute('aria-label', '额外要求');
      const label = card.querySelector('.chips')?.previousElementSibling;
      if (label) label.textContent = '使用的技能';
      for (const chip of card.querySelectorAll('label.chip')) {
        chip.tabIndex = 0;
        chip.setAttribute('role', 'checkbox');
        chip.setAttribute('aria-checked', String(!!chip.querySelector('input')?.checked));
        chip.onkeydown = (e) => {
          if (e.target !== chip || !['Enter', ' '].includes(e.key)) return;
          e.preventDefault();
          const pos = [...root.querySelectorAll('.wfcard label.chip')].indexOf(chip);
          chip.click();
          queueMicrotask(() =>
            root.querySelectorAll('.wfcard label.chip')[pos]?.focus({ preventScroll: true }),
          );
        };
      }
    }
    if (currentInfo?.mock) for (const b of document.querySelectorAll('#skAiBtn,#nsAi')) b.disabled = true;
    const first = root.querySelector('.wf>p');
    if (first && !first.dataset.sa) {
      first.dataset.sa = 'true';
      first.textContent =
        '按顺序生成创作文档。你可以调整步骤、选择技能，并设置哪些步骤完成后需要先确认。剧本始终排在第一步，图片提示词必须保留。';
    }
    if (document.getElementById('skText')) {
      document.getElementById('skText').setAttribute('aria-label', '技能内容');
      document.getElementById('skIns')?.setAttribute('aria-label', '修改要求');
    }
    publish();
  });

  // The original workflow controls intentionally redraw all steps after a reorder.
  // Publish unsaved state after the redraw as well as after direct text input.
  let skillPending = 0;
  for (const fn of [
    'loadSkill',
    'saveSkillText',
    'wfSave',
    'wfReset',
    'resetSkill',
    'delSkill',
    'importSkill',
    'restoreHist',
    'switchTab',
  ]) {
    const original = window[fn];
    if (typeof original !== 'function') continue;
    window[fn] = async (...args) => {
      if (page !== 'skills') return;
      skillPending++;
      busy = true;
      root.inert = true;
      publish();
      const instruction = fn === 'saveSkillText' ? document.getElementById('skIns')?.value : '';
      try {
        await original(...args);
        if (instruction && document.getElementById('skIns'))
          document.getElementById('skIns').value = instruction;
      } catch {
        window.toast?.('暂时无法更新，请检查本机配置后重试。');
      } finally {
        skillPending--;
        if (!skillPending) {
          busy = false;
          root.inert = false;
        }
        publish();
      }
    };
  }

  // Electron does not provide a prompt() input dialog. Add steps to the same draft
  // that the existing workflow editor saves, so Cancel never writes a partial step.
  window.wfAdd = () => {
    if (page !== 'skills' || busy || confirming || !Array.isArray(WF)) return;
    confirming = true;
    publish();
    const box = document.createElement('dialog');
    box.className = 'sa-ask';
    box.setAttribute('aria-labelledby', 'sa-step-title');
    box.innerHTML = `<form><h3 id="sa-step-title">添加工作步骤</h3>
      <p>保存流程以后，新步骤会从下一次对话开始生效。</p>
      <input id="sa-step-name" maxlength="20" aria-label="步骤名称" placeholder="例如：角色台词表" autocomplete="off" required>
      <div class="sa-actions"><button type="button">取消</button>
      <button type="submit" class="sa-primary">添加步骤</button></div></form>`;
    document.body.append(box);
    const field = el('step-name');
    const close = () => {
      box.close();
      box.remove();
      confirming = false;
      publish();
    };
    box.oncancel = (e) => {
      e.preventDefault();
      close();
    };
    box.querySelector('button').onclick = close;
    box.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      const title = field.value.trim();
      if (!title) {
        field.focus();
        return;
      }
      WF.push({
        key: 'custom_' + Date.now().toString(36),
        title,
        desc: '',
        skills: [],
        instructions: '',
        enabled: true,
        checkpoint: false,
      });
      wfDirty();
      renderWorkflow();
      close();
      [...root.querySelectorAll('.wfcard .wfd')].at(-1)?.focus();
      const list = root.querySelector('#mBody');
      if (list) list.scrollTop = list.scrollHeight;
    };
    box.showModal();
    field.focus();
  };

  function skills() {
    WFdirty = false;
    WF = null;
    mTab = 'workflow';
    root.innerHTML = `<div class="sa-skill-head">
      <div class="sa-segments">
        <button id="tabWf" class="on" type="button">工作流程</button>
        <button id="tabSk" type="button">技能库</button>
      </div>
      <small>保存后，从下一次对话开始生效</small>
    </div>${demo()}<div class="mbody" id="mBody"></div>`;
    edits = skillDirty;
    managerObserver.observe(document.body, { childList: true, subtree: true });
    onSave = async () => {
      if (busy || confirming) return;
      if (mTab === 'workflow' && WFdirty) await window.wfSave();
      else if (mTab === 'skills' && skDirty() && skSel) await window.saveSkillText(skSel);
    };
    const switchTo = async (sub) => {
      if (mTab === sub || busy) return;
      if (!(await skillEdits())) return;
      await window.switchTab(sub);
    };
    document.getElementById('tabWf').onclick = () => switchTo('workflow');
    document.getElementById('tabSk').onclick = () => switchTo('skills');
    void window.switchTab('workflow');
  }
  // New skills and AI edits are the only actions here that can start a generation.
  // Ask before forwarding either click, even in engines without a built-in confirmation.
  const forwarded = new WeakSet();
  document.addEventListener(
    'click',
    async (event) => {
      if (page !== 'skills' || !(event.target instanceof Element)) return;
      const b = event.target.closest('button,.skrow');
      if (!b || forwarded.has(b)) return;
      const ai = ['nsAi', 'skAiBtn'].includes(b.id);
      const discard =
        edits() &&
        (b.matches('.skrow') ||
          /newSkill\(|importSkill\(|resetSkill\(|delSkill\(|restoreHist\(|\.modal-bg/.test(
            b.getAttribute('onclick') || '',
          ));
      if (!ai && !discard) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (ai) {
        if (currentInfo.mock) return;
        if (b.id === 'skAiBtn' && !trim(document.getElementById('skIns')?.value)) {
          document.getElementById('skIns')?.focus();
          return;
        }
        if (
          !(await confirmAction({
            title: '让写作模型处理技能？',
            body: '技能内容和修改要求会发送到当前写作服务，可能产生费用。手动修改的内容请先保存。',
            accept: '确认调用',
          }))
        )
          return;
      } else if (!(await askDiscard())) return;
      if (!b.isConnected) return;
      // The built-in row click prompts on a text difference. The user has already confirmed above.
      if (discard && b.matches('.skrow') && skDirty()) document.getElementById('skText').value = skText;
      forwarded.add(b);
      try {
        b.click();
      } finally {
        forwarded.delete(b);
      }
    },
    true,
  );

  function pendingError() {
    root.innerHTML = `<div class="sa-load-error">${icons.info}未能读取本机设置。<button type="button" id="sa-retry">重试</button></div>`;
    at('retry', () => navigate(page, true));
    edits = () => false;
    onSave = null;
    publish();
  }

  async function navigate(next, force = false) {
    if (!pages.includes(next) || busy || confirming) return;
    if (edits() && !force) {
      send('settings-transition-blocked', { tab: page });
      publish(true);
      return;
    }
    const revision = ++generation;
    managerObserver.disconnect();
    document.querySelectorAll('.modal-bg').forEach((bg) => bg.remove());
    if (page === 'skills') WFdirty = false;
    page = next;
    root.dataset.page = page;
    const secret = el('key');
    if (secret) secret.value = '';
    window.onblur = null;
    edits = () => false;
    onSave = null;
    root.replaceChildren();
    if (page === 'image' || page === 'video') media();
    else if (page === 'skills') skills();
    else if (page === 'writer') {
      root.innerHTML = '<div class="sa-load-error" role="status">读取本机配置…</div>';
      publish(true);
      try {
        await fetchProviders();
      } catch {
        if (revision === generation) pendingError();
        return;
      }
      if (revision !== generation) return;
      writer();
    }
    publish(true);
  }

  function input(e) {
    if (page === 'skills') {
      queueMicrotask(() => publish());
      return;
    }
    if (!root.contains(e.target)) return;
    e.target.removeAttribute('aria-invalid');
    if (!busy) feedback();
    publish();
  }
  document.addEventListener('input', input);
  document.addEventListener('change', input);
  window.addEventListener(
    'keydown',
    async (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      const mod = e.ctrlKey || e.metaKey;
      if (confirming) {
        if (e.key === 'Escape' || mod) e.stopImmediatePropagation();
        return;
      }
      if (e.key === 'Escape' || (mod && e.key === ',')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const modal = document.querySelector('.modal-bg');
        if (modal) {
          if (!modal.querySelector('input,textarea') || (await askDiscard())) modal.remove();
          publish();
        } else if (stopReading) stopReading.abort();
        else send('close-unified-settings');
      } else if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!busy && !document.querySelector('.modal-bg')) void onSave?.();
      }
    },
    true,
  );
  // Only the parent may navigate the form. Navigation never submits a form or performs a probe.
  window.addEventListener(
    'message',
    async (e) => {
      const d = e.data;
      if (d?.channel !== channel) return;
      const trusted =
        e.origin === 'null' || /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(e.origin);
      if (!trusted || e.source !== parent || (parentOrigin !== undefined && e.origin !== parentOrigin)) {
        e.stopImmediatePropagation();
        return;
      }
      if (d.type === 'settings-read') {
        parentOrigin = e.origin;
        publish(true);
      } else if (d.type === 'settings-navigate' || d.type === 'switch-settings-tab') {
        e.stopImmediatePropagation();
        if (!currentInfo || !pages.includes(d.tab)) return;
        if (busy || confirming) {
          send('settings-transition-blocked', { tab: page });
          publish(true);
          return;
        }
        if (d.tab !== page) await navigate(d.tab, d.discard === true);
        else publish(true);
      } else if (d.type === 'writer-selected') {
        e.stopImmediatePropagation();
        if (!currentInfo) return;
        try {
          const revision = generation;
          const next = await apiRequest('providers');
          if (busy || generation !== revision || edits()) return;
          assignProviders(next);
          if (page === 'writer') writer('已更新写作账号。');
          publish();
        } catch {
          feedback('写作账号已更改，重新打开设置可刷新。', 'caution');
        }
      }
    },
    true,
  );

  // This script is served only for ?embed=settings. Prevent the legacy boot hook from
  // rendering a second form or focusing a password input hidden behind the new form.
  let started = false;
  function start() {
    if (started || typeof info === 'undefined' || !info) return;
    started = true;
    assign(info);
    if (typeof PROV !== 'undefined' && PROV) providers = PROV;
    document.getElementById('zySettingsOnlyRoot')?.remove();
    void navigate(initial);
  }
  window.renderSettings = start;
  start();
  if (!started) window.addEventListener('zy-settings-overlay', start, { once: true });
})();
