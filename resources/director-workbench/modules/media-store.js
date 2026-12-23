/* 智影画布：本地媒体持久化。独立实现，不包含第三方源码。 */
(function () {
  'use strict';
  let opening;
  function db() {
    if (!opening) opening = new Promise((resolve, reject) => {
      const r = indexedDB.open('zy_canvas_assets', 1);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('assets')) r.result.createObjectStore('assets'); };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }).catch(e => { opening = null; throw e; });
    return opening;
  }
  async function put(key, value) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction('assets', 'readwrite');
      t.objectStore('assets').put(value, key);
      t.oncomplete = resolve; t.onerror = t.onabort = () => reject(t.error || new Error('素材保存失败'));
    });
  }
  async function get(key) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const r = d.transaction('assets').objectStore('assets').get(key);
      r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
    });
  }
  window.ZYMediaStore = { put, get };
})();
