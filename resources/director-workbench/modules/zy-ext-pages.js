/* ============================================================================
 * 模块 5 · 扩展视图宿主  (把 4 个扩展模块集成进画布导航)
 * ----------------------------------------------------------------------------
 * 作用：
 *   - 在导航「世界演播室」之后注入「扩展工具箱」导航项 (data-view="zyext")
 *   - 在视图区注入 <section id="view-zyext">，内含 4 个 tab
 *   - tab 切换时调用 ZYExt.mount(id, host) 挂载对应模块
 *   - 暴露 window.ZYExtPages.show()，供 app.js 的 initNav 在激活该视图时调用
 *
 * 为什么放在 app.js 之后加载：
 *   - 依赖 ZYExt（契约层）与 app.js 的全局（UI/Generator/Config/Canvas）
 *   - 等 DOM 就绪后注入导航项与视图
 * ============================================================================ */
(function () {
  "use strict";
  function ready(fn) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn);
    else fn();
  }

  ready(function () {
    /* 1) 注入导航项（在世界演播室之后）。
       注意：扩展工具箱已从一级导航收敛到「创作页 · 实验工具」次级入口，
       因此这里不再注入一级导航项（避免与收敛方案冲突）。
       视图区与 tab 仍正常注入，由创作页实验工具按钮触发 ZYExtPages.show()。 */

    /* 2) 注入视图区 */
    var hostSection = document.getElementById("view-zyext");
    if (!hostSection) {
      hostSection = document.createElement("section");
      hostSection.className = "view";
      hostSection.id = "view-zyext";
      hostSection.setAttribute("aria-label", "扩展工具箱");
      hostSection.innerHTML =
        '<div class="sec-h" style="display:flex;align-items:center;gap:12px;margin:0 30px 14px;flex:none">' +
        '<h2 style="margin:0;font-size:15px;color:#dfe3ea">扩展工具箱</h2>' +
        '<span style="font-size:10px;color:#5b6069;font-family:monospace">创作流程 · 本地视觉工具 · 模型服务连接</span>' +
        '</div>' +
        '<div class="zyext-tabs" id="zyextTabs" style="display:flex;gap:6px;margin:0 30px 12px;flex-wrap:wrap"></div>' +
        '<div id="zyextHost" style="margin:0 30px;padding:16px;background:#0d0d10;border:1px solid rgba(255,255,255,.08);border-radius:12px;min-height:380px;overflow:auto"></div>';
      var anchor = document.getElementById("view-world");
      (anchor ? anchor.parentNode : document.body).appendChild(hostSection);
    }

    /* 3) tab 切换逻辑 —— 分组整合（把动态壁纸+视差放一起，其他能整合就整合） */
    var GROUPS = [
      { id: "visual", label: "🎨 视觉工坊", children: [
        { id: "creatorAssistant", label: "创作助手", desc: "受限操作、撤销重做与 Blender 工程" },
        { id: "localCapabilities", label: "本机检测", desc: "浏览器能力与本机服务状态" },
        { id: "videoStudio", label: "视频合成", desc: "本机素材合成与导出" },
        { id: "crowdStudio", label: "动态群演台", desc: "可复用动作、阵列、时间错位与重新布光预演" },
        { id: "shotSequence", label: "▤ 镜头编排", desc: "多镜头时间线 · 关键帧 · 撤销恢复 · 粗剪导出" },
        { id: "shotWorkflow", label: "▣ 镜头交付工作台", desc: "命名机位 · 构图偏差标注 · 蒙版修复 · 权利信息与交付包" },
        { id: "spatialStudio", label: "空间与高斯", desc: "GLB 橱窗、高斯场景、单图生成与视差运镜" },
        { id: "gaussianStudio", label: "◌ 高斯场景特效台", desc: "三维高斯导入 · 视点运镜 · 图片/视频导出 · 授权生成接口" },
        { id: "spatialWindow", label: "▣ 空间橱窗", desc: "离轴透视 · 鼠标或本机头部跟踪 · GLB 模型导入" },
        { id: "motionStudio", label: "◈ 原创动效短片", desc: "七款原创模板 · 悬浮手机 / 三角揭幕 / 几何动效 · 本地视频导出" },
        { id: "livingPhoto", label: "空间照片 · 动态照片", desc: "按住拖动 · 三维表面 / 点云 · 本机高斯 · 离线交互导出" },
        { id: "wallpaper3d", label: "3D 动态壁纸", desc: "星空粒子 + 禅意粒子流体 · Three.js 移植" },
        { id: "parallaxStudio", label: "视差海报工作室", desc: "多层视差 · 陀螺仪/鼠标/自动/滚动 · 借鉴 lan_parallax + SuperParallax" },
        { id: "product3d", label: "3D 产品台", desc: "真实 glTF 模型 / 图片转 3D · 360° 转台 · 光斑大字 · 导出 3D 视频" },
        { id: "lichtfeldBridge", label: "◇ LichtFeld 桥接台", desc: "GPLv3 原生 3DGS 工作台 · 部署门控 · 只读 MCP 状态 · PLY 回灌校验" }
      ]},
      { id: "video", label: "🎬 视频发布", children: [
        { id: "videoStudio", label: "视频合成发布", desc: "多轨时间轴 · canvas 合成 · WebM/MP4 导出" }
      ]},
      { id: "production", label: "🛠 制作工具", children: [
        { id: "pipeline", label: "制片流水线", desc: "复刻 OpenMontage 七阶段+质量门+预算闸门" },
        { id: "promptlab", label: "提示词实验室", desc: "复刻 prompt-optimizer 优化→对比→评分闭环" },
        { id: "swarm", label: "群体预演", desc: "复刻 MiroFish 上帝视角 what-if + 一致性置信度" },
        { id: "comfyBridge", label: "ComfyUI 工作流", desc: "对接自建 ComfyUI · 节点式扩散工作流 · GPL-3.0 可商用" },
        { id: "adDirector", label: "商业广告导演", desc: "产品动态广告 / UGC 带货 / 客户开发 · 自创实现" },
        { id: "scriptVideo", label: "稿转片", desc: "文字稿→自动分镜→逐镜出片+字幕 · 借鉴 GoMotion 自创实现" },
        { id: "oneClickEdit", label: "一键剪辑", desc: "视频参考+描述→ffmpeg.wasm 浏览器端一键成片 · 零上传隐私安全 · 自创实现" }
      ]},
      { id: "compliance", label: "⚖ 合规与证据", children: [
        { id: "evidence", label: "证据账本", desc: "复刻 REA 证据契约：强制写局限、副作用声明" },
        { id: "compliance", label: "内容合规自查", desc: "内容安全技术初筛 + 版权/专利/商标备案指引" },
        { id: "trustLedger", label: "创作存证 · 时间戳", desc: "创作过程录制 · SHA-256 链式哈希 · 对接 AIGC PAS 可信时间戳" }
      ]}
    ];
    /* 展平所有模块（供挂载查找） */
    var ALL_TABS = [];
    GROUPS.forEach(function (g) { g.children.forEach(function (c) { ALL_TABS.push(c); }); });
    var activeTab = "wallpaper3d"; /* 默认视觉工坊第一个 */

    function applyTabStyle(b, isOn) {      b.style.cssText = "padding:6px 12px;border-radius:7px;background:" +
        (isOn ? "rgba(22,85,224,.26)" : "rgba(255,255,255,.03)") +
        ";border:1.5px solid " + (isOn ? "#3b82f6" : "rgba(255,255,255,.1)") +
        ";color:" + (isOn ? "#93c5fd" : "#8e949f") +
        ";font-size:11.5px;cursor:pointer;font-family:inherit" +
        (isOn ? ";box-shadow:0 0 0 3px rgba(59,130,246,.22),0 2px 8px rgba(59,130,246,.25);font-weight:600" : "") +
        ";transition:all .15s";
      b.classList.toggle("on", isOn);
    }

    function showTab(id) {
      activeTab = id;
      document.getElementById('view-zyext')?.classList.toggle('shot-active',['shotWorkflow','shotSequence'].includes(id));
      /* 更新所有模块 tab 高亮（顶层+子级） */
      var bar = document.getElementById("zyextTabs");
      if (bar) bar.querySelectorAll(".zyext-tab, .zyext-subtab").forEach(function (b) {
        applyTabStyle(b, b.dataset.tab === id);
      });
      var host = document.getElementById("zyextHost");
      if (host) ZYExt.mount(id, host);
    }

    function renderTabs() {
      var bar = document.getElementById("zyextTabs");
      if (!bar) return;
      bar.textContent = "";
      GROUPS.forEach(function (g) {
        if ((document.body.dataset.focusedStudio === 'true' || new URLSearchParams(location.search).get('studio') === '1') && g.id !== 'visual') return;
        /* 顶层组标签 */
        var gb = document.createElement("div");
        gb.className = "zyext-group";
        gb.style.cssText = "display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:9px;background:rgba(255,255,255,.025);border:1px solid rgba(255,255,255,.06);margin-right:4px;margin-bottom:4px";
        gb.innerHTML = '<span style="font-size:11px;color:#6b7280;margin-right:2px">' + g.label + '</span>';
        var hasOn = g.children.some(function (c) { return c.id === activeTab; });
        g.children.forEach(function (t) {
          if(document.body.dataset.focusedStudio==='true'&&['localCapabilities','shotSequence','shotWorkflow','crowdStudio','gaussianStudio','spatialWindow'].includes(t.id))return;
          var b = document.createElement("button");
          b.type = "button";
          b.className = "zyext-subtab" + (activeTab === t.id ? " on" : "");
          b.dataset.tab = t.id;
          b.title = t.desc;
          b.textContent = t.label;
          applyTabStyle(b, activeTab === t.id);
          b.onclick = function () { showTab(t.id); };
          gb.appendChild(b);
        });
        bar.appendChild(gb);
      });
    }

    renderTabs();

    /* 全局 tab 样式函数（供 app.js 从首页切换时同步高亮） */
    window.ZYExtTabStyle = applyTabStyle;

    /* 4) 暴露给 app.js 的 initNav */
    window.ZYExtPages = {
      open: function(id){if(!ALL_TABS.some(t=>t.id===id))throw Error('未知工具');activeTab=id;renderTabs();UI.goTo('zyext');showTab(id);},
      show: function () {
        var host = document.getElementById("zyextHost");
        var sec = document.getElementById("view-zyext");
        if (sec) sec.classList.add("on");
        /* 若当前没有挂载模块，或挂载的模块已卸载（host 为空），则重新挂载 */
        var mounted = ZYExt.MOUNTED && ZYExt.MOUNTED();
        if (host && (!mounted || host.children.length === 0 || mounted.id !== activeTab)) {
          ZYExt.mount(activeTab, host);
        }
      }
    };

    /* 5) 默认首次挂载 */
    var host = document.getElementById("zyextHost");
    if (host && host.children.length === 0) ZYExt.mount(activeTab, host);
  });
})();
