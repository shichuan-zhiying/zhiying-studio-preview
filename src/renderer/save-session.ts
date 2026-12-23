type SaveHook = () => Promise<boolean | void>;
const drafts = new Set<SaveHook>(),
  canvases = new Set<SaveHook>();
export function onSave(area: 'drafts' | 'canvas', fn: SaveHook) {
  const set = area === 'drafts' ? drafts : canvases;
  set.add(fn);
  return () => {
    set.delete(fn);
  };
}
export async function flushSession(area?: 'drafts' | 'canvas') {
  const hooks =
    area === 'drafts' ? [...drafts] : area === 'canvas' ? [...canvases] : [...drafts, ...canvases];
  const results = await Promise.allSettled(hooks.map((save) => Promise.resolve().then(save)));
  return results.every((r) => r.status === 'fulfilled' && r.value !== false);
}
export function flushWriterFrame(target?: Window | null) {
  if (!target) return Promise.resolve(true);
  const request = crypto.randomUUID();
  return new Promise<boolean>((resolve) => {
    function done(value: boolean) {
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      resolve(value);
    }
    function onMessage(e: MessageEvent) {
      if (e.source === target && e.data?.type === 'saved-drafts' && e.data?.request === request)
        done(e.data.ok === true);
    }
    const timer = setTimeout(() => done(false), 5500);
    window.addEventListener('message', onMessage);
    target.postMessage({ channel: 'zy-workbench-bridge', type: 'flush-drafts', request }, '*');
  });
}
