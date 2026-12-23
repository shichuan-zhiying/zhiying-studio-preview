import type { WebContents } from 'electron';

export async function verifySampleUI(contents: WebContents) {
  const read = (query: string) => contents.executeJavaScript(query);
  const wait = async (name: string, fn: () => Promise<boolean>) => {
    for (let i = 0; i < 70; i++) {
      if (await fn()) return;
      await new Promise((done) => setTimeout(done, 160));
    }
    const state = await read(
      '[document.visibilityState,document.querySelectorAll(".react-flow__node").length,document.querySelectorAll(".react-flow__node img").length,document.querySelectorAll(".dc-summary").length]'
    );
    throw Error('没有加载 ' + name + ' ' + JSON.stringify(state));
  };
  // This only runs under ZY_SMOKE_TEST, after the isolated empty library has been verified.
  contents.setAudioMuted(true);
  await read('document.querySelector("[data-example]").click()');
  await wait('示例对话', async () => {
    const frame = contents.mainFrame.framesInSubtree.find((f) => f.url.includes('embed=studio'));
    if (!frame) return false;
    return frame
      .executeJavaScript(
        '!!document.querySelector(".zy-composer-card") && typeof P !== "undefined" && !!P && P.docs?.filter(x=>x.mtime).length>=5'
      )
      .then(Boolean)
      .catch(() => false);
  });
  await wait('画布入口', () => read('!!document.querySelector("[data-step=canvas]:not(:disabled)")'));
  await read('document.querySelector("[data-step=canvas]").click()');
  await wait('画布与分镜图', () =>
    read(
      'document.querySelectorAll(".react-flow__node").length>=10 && [...document.querySelectorAll(".react-flow__node img")].filter(x=>x.naturalWidth>0).length>=4'
    )
  );
  await read(
    'document.querySelector(".react-flow__node[data-id=sample_edit]").dispatchEvent(new MouseEvent("click",{bubbles:true,button:0}))'
  );
  await wait('剪辑器', () =>
    read(
      '!!document.querySelector(".cut-main:not(:disabled)") && !!document.querySelector(".dc-open:not(:disabled)")'
    )
  );
  await read('document.querySelector(".dc-open").click()');
  await wait('本地检查', () => read('!!document.querySelector(".dc-summary")'));
  const sample = await read('document.querySelector(".dc-summary").innerText');
  if (!sample.includes('4 段静帧') || !sample.includes('00:20.00')) throw Error('示例素材或时长错误');
  return { documents: 5, frames: 4, seconds: 20 };
}
