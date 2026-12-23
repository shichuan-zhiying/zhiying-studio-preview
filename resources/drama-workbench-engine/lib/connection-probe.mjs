import { isNewApiModel } from './seedance.mjs';

// A probe is always a GET. No request here creates an image, creates a video
// task or reads an existing project. Do not mirror untrusted response bodies.
const messages = {
  address: '接口地址格式不正确，请填写不含密钥和查询参数的服务地址。',
  missing_key: '请填写 API Key。',
  redirect: '服务返回重定向，请向服务商确认并直接填写最终接口地址。',
  network: '无法连接服务，请检查网络和接口地址。',
  timeout: '服务响应超时，请稍后再试。',
  auth: '密钥无效或没有访问权限，请核对密钥和账号权限。',
  payment: '服务拒绝请求，请核对账号余额或计费状态。',
  not_found: '未找到对应接口，请核对服务地址和接口类型。',
  task_missing: '接口未找到测试任务。已收到响应，仍无法确认密钥和生成权限。',
  rate_limit: '服务正在限流，请稍后再试。',
  upstream: '服务端暂时异常，请稍后重试。',
  rejected: '服务拒绝检测。请核对接口类型、地址和权限。',
  unexpected: '响应格式与所选接口不匹配，暂时无法确认连接。',
};
const failure = (reason, status = 0) => ({ ok: false, status, reason, message: messages[reason] });
const LIMIT = 2 * 1024 * 1024;

function safeTarget(base, video, model) {
  const raw = String(base || '')
    .trim()
    .replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/?#\\]+(\/[^\s?#\\]*)?$/i.test(raw)) return '';
  const endpoint = new URL(raw);
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) return '';
  if (!video) return raw + '/models';
  if (!isNewApiModel(model)) return raw + '/contents/generations/tasks/cgt-workbench-check';
  const v1 = raw.replace(/\/api\/v3$/, '/v1');
  return v1 + (/\/v1$/.test(v1) ? '' : '/v1') + '/videos/task_workbench_check';
}

async function responseJSON(response) {
  if (!response.body) return null;
  if (Number(response.headers.get('content-length')) > LIMIT) {
    await response.body.cancel();
    return null;
  }
  const parts = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > LIMIT) return null;
    parts.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  } catch {
    return null;
  }
}

function httpFailure(status) {
  if (status >= 300 && status < 400) return 'redirect';
  if (status === 401 || status === 403) return 'auth';
  if (status === 402) return 'payment';
  if (status === 404 || status === 405) return 'not_found';
  if (status === 408 || status === 504) return 'timeout';
  if (status === 429) return 'rate_limit';
  if (status >= 500) return 'upstream';
  return 'rejected';
}

function missingTask(data) {
  // A structured task-specific error is different from a generic 404 page.
  // Neither is proof that a real generation would be accepted.
  const text = [data?.code, data?.error?.code, data?.message, data?.error?.message]
    .filter((v) => typeof v === 'string')
    .map((s) => s.slice(0, 320))
    .join(' ');
  return /task.{0,110}?(?:not[\W_]*found|does[\W_]*not[\W_]*exist|not[\W_]*exist)|(?:not[\W_]*found|no[\W_]*such)[\W_]*(?:video[\W_]*)?task|任务.{0,60}(?:不存在|未找到)|未找到.{0,20}任务/i.test(
    text,
  );
}

export async function probeMedia({ base, key, model = '', video = false }) {
  if (!key || /\s/.test(key)) return failure('missing_key');
  let url;
  try {
    url = safeTarget(base, video, model);
  } catch {
    return failure('address');
  }
  if (!url) return failure('address');
  const signal = AbortSignal.timeout(12000);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
      redirect: 'manual',
      signal,
    });
    const status = response.status;
    if (!response.ok && !(video && [400, 404, 422].includes(status))) {
      await response.body?.cancel().catch(() => {});
      return failure(httpFailure(status), status);
    }
    const data = await responseJSON(response);
    if (video && missingTask(data)) return failure('task_missing', status);
    if (!response.ok) return failure(httpFailure(status), status);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return failure('unexpected', status);
    const embedded = Number(data?.error?.code ?? data.code);
    if (embedded >= 400 && embedded <= 599 && Number.isInteger(embedded))
      return failure(httpFailure(embedded), status);
    if (
      data.error ||
      data.success === false ||
      data.ok === false ||
      /^(?:error|failed|rejected)$/i.test(String(data.status))
    )
      return failure('rejected', status);
    if (video) {
      const task = data.data && typeof data.data === 'object' ? data.data : data;
      if (![task.id, task.task_id, task.status].some((v) => typeof v === 'string' && v.trim()))
        return failure('unexpected', status);
      return { ok: true, status, reason: 'response', message: '任务接口已响应，尚未验证视频生成权限。' };
    }
    if (!Array.isArray(data.data)) return failure('unexpected', status);
    const ids = data.data
      .map((entry) => entry?.id)
      .filter(
        (id) =>
          typeof id === 'string' &&
          /^[\w.\-]{2,60}$/.test(id) &&
          /image|dall-e|seedream|jimeng/i.test(id) &&
          !id.includes(key) &&
          !/(?:sk-|AIza)[\w-]{10,}/i.test(id),
      );
    const imageModels = [...new Set(ids)].sort().slice(0, 160);
    return {
      ok: true,
      status,
      reason: 'catalog',
      imageModels,
      message: imageModels.length
        ? '已读取模型目录，尚未验证出图权限。'
        : '目录中没有可识别的图像模型，请核对权限或手动填写模型 ID。',
    };
  } catch (err) {
    return failure(signal.aborted || err?.name === 'TimeoutError' ? 'timeout' : 'network');
  }
}
