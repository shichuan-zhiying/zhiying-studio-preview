import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
// @ts-expect-error Embedded workbench modules are JavaScript.
import { probeMedia } from '../resources/drama-workbench-engine/lib/connection-probe.mjs';

const engine = join(__dirname, '../resources/drama-workbench-engine');
function fragment(file: string, start: string, end: string) {
  const text = readFileSync(join(engine, file), 'utf8');
  const begin = text.indexOf(start),
    finish = text.indexOf(end, begin);
  if (begin < 0 || finish < 0) throw new Error('Missing embedded function in ' + file);
  return text.slice(begin, finish);
}

describe('真实额度与未知额度', () => {
  test('新旧刷新并发、掉线、切换账号时，过期的响应不会覆盖当前数据', async () => {
    const load = fragment(
      'public/index.html',
      'let QUOTA = null, quotaAt = 0',
      "setInterval(() => { if ($('#quotaBar')",
    );
    let resolveFirst!: (value: unknown) => void;
    const first = new Promise((resolve) => {
      resolveFirst = resolve;
    });
    const api = vi
      .fn()
      .mockImplementationOnce(() => first)
      .mockResolvedValueOnce({ version: 2 })
      .mockRejectedValueOnce(Error('offline'))
      .mockResolvedValueOnce({ version: 3 });
    const account = { providerId: 'agy-official', model: 'sample' };
    const harness = runInNewContext(load + '\nfunction renderQuota(){};({load:loadQuota,value:()=>QUOTA})', {
      api,
      window: { creatorDesk: {} },
      info: { mock: false },
      PROV: { current: account },
    });
    const slow = harness.load(true);
    await harness.load(true);
    resolveFirst({ version: 1 });
    await slow;
    expect(harness.value()).toEqual({ version: 2 });
    await harness.load(true);
    expect(harness.value()).toBeNull();
    await harness.load(true);
    expect(harness.value()).toEqual({ version: 3 });
    account.providerId = 'codex-official';
    await harness.load(true);
    expect(harness.value()).toBeNull();
    expect(api).toHaveBeenCalledTimes(4);
  });
  test('速览环不会把未知比例或已重置的数据画成 0% 和 100%', () => {
    const strip = fragment('public/studio-embed-bridge.js', 'function renderLeftQuotaStrip()', '// =====');
    const el = {
      innerHTML: '',
      style: {},
      replaceChildren() {
        this.innerHTML = '';
      },
    };
    runInNewContext(strip + '\nrenderLeftQuotaStrip()', {
      document: { getElementById: () => el },
      buildQuotaSummary: () => [
        { windowKind: '5h', remainingPct: null },
        { windowKind: '7d', remainingPct: 100, resetTs: Date.now() - 1000 },
        { windowKind: '5h', remainingPct: 34 },
      ],
    });
    expect(el.innerHTML).toContain('34%');
    expect(el.innerHTML.match(/>—</g)).toHaveLength(2);
    expect(el.innerHTML).not.toMatch(/null%|NaN|>0%|>100%/);
  });
  const summary = fragment(
    'public/studio-embed-bridge.js',
    'function buildQuotaSummary()',
    'let emitStateTimer',
  );
  const original = fragment('public/index.html', 'function quotaPill(', 'function renderComposerState(');
  function read(data: unknown, mock = false, hasQuota = true) {
    const bar = {
      innerHTML: '',
      replaceChildren() {
        this.innerHTML = '';
      },
    };
    const rows = runInNewContext(summary + '\nbuildQuotaSummary()', {
      getInfo: () => ({ mock }),
      getCurrentQuota: () => data,
      window: { creatorDesk: { hasQuota: () => hasQuota } },
    });
    runInNewContext(original + '\nrenderQuota()', { QUOTA: data, info: { mock }, $: () => bar, esc: String });
    return { rows, raw: bar.innerHTML };
  }
  test('保留两类服务的 0% 和 100% 边界，同时换算秒与毫秒', () => {
    const t = Date.UTC(2030, 0, 1);
    const { rows } = read({
      agy: {
        groups: [
          {
            name: 'Gemini',
            buckets: [
              { window: '5h', remaining: 0, reset: t },
              { window: '7d', remaining: 1, reset: new Date(t).toISOString() },
            ],
          },
        ],
      },
      claude: {
        five: { utilization: 1, resetsAt: t / 1000 },
        week: { utilization: 0, resetsAt: String(t / 1000) },
      },
    });
    expect(rows.map((r: { remainingPct: number }) => r.remainingPct)).toEqual([0, 100, 0, 100]);
    expect(rows.map((r: { resetTs: number }) => r.resetTs)).toEqual([t, t, t, t]);
  });
  test('缺失、非数字和越界比例不产生虚构的剩余额度，仍保留窗口与时间信息', () => {
    const invalid = [undefined, null, '0', '', true, NaN, Infinity, -0.1, 1.01];
    const { rows, raw } = read({
      agy: {
        groups: [
          {
            name: 'Gemini',
            buckets: invalid.map((remaining) => ({ window: '5h', remaining, reset: '2030-01-01T00:00:00Z' })),
          },
        ],
      },
      claude: { five: {}, week: { utilization: null } },
    });
    expect(rows).toHaveLength(invalid.length + 2);
    for (const row of rows) expect(row).toMatchObject({ usedPct: null, remainingPct: null });
    expect(rows[0].resetTs).toBe(Date.UTC(2030, 0, 1));
    expect(raw.match(/额度未知/g)).toHaveLength(rows.length);
    expect(raw).not.toMatch(/%|NaN|Infinity/);
  });
  test('低余量保留有效数字，未知周期不会被表示为每周额度', () => {
    const { rows, raw } = read({
      agy: {
        groups: [
          null,
          { name: 'Alpha', buckets: [{ window: '24h', remaining: 0.003, reset: 'not-a-date' }, null] },
        ],
      },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      window: '24小时',
      windowKind: undefined,
      usedPct: 99.7,
      remainingPct: 0.3,
      resetTs: 0,
    });
    expect(raw).not.toMatch(/每周|Invalid Date/);
  });
  test('演示模式和没有订阅数据的写作账号不借用旧额度', () => {
    const data = { claude: { five: { utilization: 0.4 } } };
    expect(read(data, true)).toEqual({ rows: [], raw: '' });
    expect(read(data, false, false).rows).toEqual([]);
    expect(read({ agy: { groups: {} } }).rows).toEqual([]);
  });
});

describe('设置检测只读取本机模拟服务', () => {
  const sample = 'fixture-connection-123456';
  let target = '';
  let status = 200,
    payload: unknown,
    redirect = '';
  const calls: { method?: string; url?: string; authorized: boolean; body: string }[] = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    calls.push({
      method: req.method,
      url: req.url,
      authorized: req.headers.authorization === 'Bearer ' + sample,
      body,
    });
    if (redirect) res.setHeader('Location', redirect);
    res.setHeader('Content-Type', typeof payload === 'string' ? 'text/html' : 'application/json');
    res.statusCode = status;
    res.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
  });
  beforeAll(async () => {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw Error('No loopback fixture');
    target = 'http://127.0.0.1:' + addr.port;
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  });
  beforeEach(() => {
    status = 200;
    payload = { status: 'queued' };
    calls.length = 0;
    redirect = '';
  });

  const check = (base = target + '/api/v3', model = 'video-standard', video = true) =>
    probeMedia({ key: sample, base, model, video });
  test('原生与网关仅发送只读 GET，路径与实际查询协议一致', async () => {
    for (const [suffix, model] of [
      ['/api/v3', 'seedance'],
      ['/api/v3', 'studio-wy'],
      ['/v1/', 'studio-wy'],
      ['/brand/', 'studio-wy'],
    ]) {
      const r = await check(target + suffix, model);
      expect(r).toMatchObject({ ok: true, status: 200, reason: 'response' });
      expect(r.message).toContain('尚未验证');
    }
    expect(calls.map((v) => v.url)).toEqual([
      '/api/v3/contents/generations/tasks/cgt-workbench-check',
      '/v1/videos/task_workbench_check',
      '/v1/videos/task_workbench_check',
      '/brand/v1/videos/task_workbench_check',
    ]);
    for (const call of calls) expect(call).toMatchObject({ method: 'GET', authorized: true, body: '' });
  });

  test.each([
    [400, 'rejected'],
    [401, 'auth'],
    [402, 'payment'],
    [403, 'auth'],
    [404, 'not_found'],
    [405, 'not_found'],
    [408, 'timeout'],
    [422, 'rejected'],
    [429, 'rate_limit'],
    [500, 'upstream'],
    [502, 'upstream'],
    [503, 'upstream'],
    [504, 'timeout'],
  ] as const)('HTTP %i 不会被误判为已接通', async (code, reason) => {
    status = code;
    payload = { error: { message: 'untrusted response ' + sample } };
    for (const [model, video] of [
      ['studio-wy', true],
      ['video-standard', true],
      ['image', false],
    ] as const) {
      const r = await check(target + '/v1', model, video);
      expect(r).toMatchObject({ ok: false, status: code, reason });
      expect(JSON.stringify(r)).not.toContain(sample);
    }
  });
  test('缺失测试任务与缺失接口分开提示，两种均不代表有生成权限', async () => {
    status = 404;
    payload = { error: { code: 'TaskNotFound', message: 'Task cgt-workbench-check not found' } };
    expect(await check()).toMatchObject({ ok: false, status: 404, reason: 'task_missing' });
    expect(await check(target, 'studio-wy')).toMatchObject({
      ok: false,
      status: 404,
      reason: 'task_missing',
    });
    payload = '<html>404 page not found</html>';
    expect(await check()).toMatchObject({ ok: false, status: 404, reason: 'not_found' });
  });
  test('不跟随重定向，避免向二次地址传送凭据', async () => {
    status = 302;
    redirect = target + '/different-endpoint';
    expect(await check()).toMatchObject({ ok: false, status: 302, reason: 'redirect' });
    expect(calls).toHaveLength(1);
  });
  test('200 错误对象、空内容、HTML 和不相关 JSON 不能确认接口', async () => {
    for (const body of [
      { error: 'denied' },
      { success: false },
      { code: 401 },
      '<!doctype html>',
      '',
      null,
      {},
      [],
    ]) {
      payload = body;
      expect((await check()).ok).toBe(false);
      expect((await check(target, 'image', false)).ok).toBe(false);
    }
    status = 204;
    expect(await check()).toMatchObject({ ok: false, reason: 'unexpected' });
  });
  test('仅读取图像目录并过滤重复项、非图像模型、密钥回显和异常记录', async () => {
    payload = {
      data: [
        null,
        'x',
        { id: 'image-one' },
        { id: 'text-only' },
        { id: 'image-one' },
        { id: 'dall-e-3' },
        { id: 'image-' + sample },
        { id: 'image-invalid<tag>' },
      ],
    };
    const r = await check(target + '/v1', '', false);
    expect(r).toMatchObject({ ok: true, reason: 'catalog', imageModels: ['dall-e-3', 'image-one'] });
    expect(JSON.stringify(r)).not.toContain(sample);
    expect(calls).toEqual([{ method: 'GET', url: '/v1/models', authorized: true, body: '' }]);
  });
  test('含账号、密码或查询参数的地址不发请求', async () => {
    for (const url of [
      target + '/?key=not-allowed',
      target + '/#hash',
      target.replace('http://', 'http://u:p@'),
      'file:///no-op',
      'malformed',
    ]) {
      expect(await check(url)).toMatchObject({ ok: false, reason: 'address' });
    }
    expect(calls).toEqual([]);
  });
  test('超时与断网分别返回安全中文状态，错误原文不出现在结果中', async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new DOMException(sample, 'TimeoutError'))
      .mockRejectedValueOnce(Error(sample));
    vi.stubGlobal('fetch', fn);
    try {
      const a = await check(),
        b = await check();
      expect(a).toMatchObject({ ok: false, reason: 'timeout' });
      expect(b).toMatchObject({ ok: false, reason: 'network' });
      expect(JSON.stringify([a, b])).not.toContain(sample);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  test('本机 API 守卫在读取任何已保存内容前拒绝演示、错误方法和错误子路径', () => {
    // Execute only the route guard. The full server also initializes the real profile on import.
    const source = fragment(
      'server.mjs',
      "if (['secrets', 'ark'].includes(parts[1])",
      "if (parts[1] === 'secrets')",
    );
    function route(method: string, parts: string[], mock = false) {
      return runInNewContext('(function(){' + source + '})()', {
        req: { method },
        parts,
        cfg: { mock },
        res: {},
        send: (_: unknown, code: number, body: unknown) => ({ code, body }),
      });
    }
    for (const service of ['secrets', 'ark']) {
      const path = ['api', service, 'test'];
      for (const verb of ['GET', 'DELETE', 'HEAD', 'PUT'])
        expect(route(verb, path)).toMatchObject({ code: 405 });
      expect(route('POST', path, true)).toMatchObject({ code: 200, body: { ok: false, reason: 'demo' } });
      expect(route('POST', [...path, 'other'])).toMatchObject({ code: 404 });
      expect(route('POST', path)).toBeUndefined();
      expect(route('DELETE', ['api', service])).toBeUndefined();
    }
    expect(calls).toEqual([]);
  });
});
