/* ============================================================================
 * 内容合规自查 · AIGC 内容安全技术初筛 + 知识产权备案指引
 * ----------------------------------------------------------------------------
 * 定位：画布「一站式 AIGC 内容生产与合规服务平台」的【内容安全自查】模块。
 *       注意：本模块是【内容安全技术性初筛】，不是法律服务。
 * ── 许可声明 ──
 * PII 脱敏扫描思路参考自 localmod / Content-Checker（MIT），
 * 本模块为自创实现（原创正则规则库），未复制其源码；如需引用须保留 MIT 声明。
 * 法律法规数据来源：中国现行法律法规（公开渠道），非第三方专有数据。
 * ──────────────────────────
 * 能力：
 *   1) 内容安全技术初筛 —— 覆盖 版权/肖像/商标/商业秘密/内容安全 五维，
 *      输入资产元数据 + 使用场景，输出【技术性风险提示】与【需律师复核】标注。
 *   2) 风险优化提示 —— 针对每项提示给出可执行的合规修改建议。
 *   3) 知识产权备案指引 —— 版权登记 / 专利申请 / 商标注册 的流程、材料、周期、费用。
 *
 * ⚠️ 边界声明（三重）：
 *   - 非法律意见：本模块输出是【技术性内容安全初筛】，不构成法律意见。
 *   - 非法律服务：本模块不提供法律咨询、诉讼代理或法律意见书服务。
 *   - 不构成律师咨询：涉及权利纠纷、法律判断，须【转持证律师复核】。
 *
 * 数据来源：中国现行法律法规（生成式AI标识办法2025.9.1、著作权法、民法典人格权编、
 *           商标法、专利法、个人信息保护法、深度合成规定、生成式AI暂行办法等）。
 * ============================================================================ */
(function () {
  "use strict";

  if (!window.ZYExt || typeof ZYExt.register !== "function") {
    console.warn("[内容合规自查] ZYExt 契约层未就绪，跳过注册");
    return;
  }

  /* ---------------- 五维内容安全初筛引擎（规则表）
     注意：版权/肖像/商标/商业秘密 四维是【法律属性】判断，本模块只做【技术性提示】，
           结论一律标注「需律师复核」，不构成法律判断。
           内容安全 维度是【技术性扫描】（违规内容/标识义务），本模块可直接提示。 ---------------- */
  var RISK_DIMENSIONS = [
    { id: "copyright", name: "版权风险", icon: "©", color: "#e06666", legal: true,
      desc: "生成内容是否构成作品、权属归属、是否侵犯在先作品复制权/改编权【需律师复核】",
      rules: [
        { test: /侵权|抄袭|临摹|模仿|致敬|同人|二创|魔改|翻拍|改编|迪士尼|漫威|皮克斯|宫崎骏|吉卜力|奥特曼|宝可梦|任天堂|米老鼠|唐老鸭/,
          level: "高", msg: "内容疑似模仿/改编知名作品，可能侵犯在先作品改编权与复制权。建议：确认是否获原权利人授权；若为同人创作须标注非官方、避免商业性使用核心独创表达。" },
        { test: /名画|油画|敦煌|国宝|文物|博物馆|传世/,
          level: "中", msg: "涉及公有领域名画/文物一般可自由使用，但需注意：① 拍摄文物照片可能受博物馆声明约束；② 对公有领域作品的'高精度扫描件'可能衍生新的权利。建议：优先使用自摄或明确公有领域素材。" },
        { test: /人物|明星|网红|艺人|演员|歌手|主播|代言/,
          level: "中", msg: "生成含真人形象/声音的内容，需核查是否取得肖像/声音权人授权。未授权商用可能构成肖像权/声音权益侵权。" },
        { test: /AI|生成|合成|模型|大模型|SD|Midjourney|即梦|豆包|Kimi/,
          level: "提示", msg: "AI 生成内容在满足'独创性智力投入'时可构成作品（参考北京互联网法院 AI 文生图案）。权属归实际投入创作的人，AI 模型本身不成为作者。" }
      ] },
    { id: "portrait", name: "肖像权风险", icon: "👤", color: "#e8a33d", legal: true,
      desc: "是否使用/生成了可识别自然人形象，是否取得授权【需律师复核】",
      rules: [
        { test: /人脸|面部|肖像|头像|自拍|写真|明星|网红|真人|写实人物/,
          level: "高", msg: "生成了可识别的真人形象。依据《民法典》1019条，未经同意不得制作、使用、公开他人肖像。若用于商业推广/带货引流属高风险。建议：取得肖像权人单独明确同意；AI 换脸类商用风险极高。" },
        { test: /小孩|儿童|未成年人|少女|少年|婴儿/,
          level: "高", msg: "涉及未成年人形象。除肖像权外，还须遵守未成年人保护相关规定，避免色情化、丑化、污损未成年人形象，可能触发更严格责任。" },
        { test: /声音|配音|声纹|音色|拟声|克隆.*声音/,
          level: "高", msg: "涉及自然人声音。依据《民法典》1023条，声音保护参照适用肖像权。AI 拟声商用（如带货）构成声音权益侵权（参考全国首例 AI 声音侵权案）。" },
        { test: /卡通|3D|虚拟|数字人|虚拟形象/,
          level: "低", msg: "虚拟/卡通形象一般不涉及真实自然人肖像，但若以某真人形象为蓝本生成可识别虚拟形象并商用，仍可能构成肖像权侵权。" }
      ] },
    { id: "trademark", name: "商标风险", icon: "™", color: "#5b9bd5", legal: true,
      desc: "生成内容是否包含/近似他人注册商标，是否构成商标性使用【需律师复核】",
      rules: [
        { test: /logo|标识|标志|品牌|商标|徽标|®|™/,
          level: "高", msg: "生成内容含图形/文字标识。若与他人注册商标构成相同/近似且易导致混淆，可能构成商标侵权（参考武汉 AI 大模型商标侵权案）。建议：使用前进行商标检索（中国商标网），避免搭便车式使用知名品牌。" },
        { test: /迪奥|香奈儿|LV|古驰|耐克|阿迪|华为|小米|苹果|腾讯|字节|阿里|百度|茅台|五粮液/,
          level: "高", msg: "检测到知名商标关键词。在商业内容中使用知名商标进行'风格联想'或'致敬'，可能构成商标淡化或混淆。建议：避免将知名品牌作为视觉核心元素用于自身商品/服务推广。" },
        { test: /风格|风|模仿.*风格|画风|流派/,
          level: "中", msg: "模仿知名品牌'风格'（如皮克斯风格）虽不直接等同商标侵权，但若消费者混淆来源，仍可能被主张不正当竞争。建议：形成自有风格，避免可识别性的品牌元素。" }
      ] },
    { id: "secret", name: "商业秘密风险", icon: "🔒", color: "#7a6fd0", legal: true,
      desc: "生成内容是否涉及未公开的配方、工艺、客户名单等商业秘密【需律师复核】",
      rules: [
        { test: /配方|工艺|流程|源代码|代码|算法|客户名单|报价|内部|机密|未公开|保密/,
          level: "中", msg: "若输入提示词/素材包含企业未公开的经营信息、技术信息，可能涉及侵犯商业秘密（反不正当竞争法）。建议：避免将内部机密文件作为训练/生成素材；对涉密内容建立权限管控。" },
        { test: /数据库|数据|训练集|数据集|语料|爬取|抓取/,
          level: "中", msg: "使用爬取/抓取的数据集训练或生成，可能涉及不正当竞争或违反数据合规。建议：确认数据来源合法，优先使用开源/自建/已授权数据。" }
      ] },
    { id: "content", name: "内容安全合规", icon: "⚖", color: "#3dbf8a", legal: false,
      desc: "生成内容是否符合平台规则、公序良俗与AI标识义务【技术性扫描】",
      rules: [
        { test: /色情|裸露|性感|成人|少儿不宜|赌博|毒品|暴力|血腥|恐怖|邪教|封建迷信/,
          level: "高", msg: "涉及违法违规或违背公序良俗内容，可能触发平台封禁与行政处罚。建议：严格遵守《网络信息内容生态治理规定》，不得生成违法违规信息。" },
        { test: /新闻|时政|政治|领导人|国家|政府|官方|谣言|虚假/,
          level: "高", msg: "涉及时政/新闻类内容，AI 生成易传播虚假信息。依据《生成式AI暂行办法》与深度合成规定，须显著标识且不得生成虚假新闻。建议：避免用 AI 生成新闻类内容。" },
        { test: /广告|带货|代言|营销|推广|种草/,
          level: "中", msg: "涉及商业广告。须符合《广告法》：不得使用国家机关/工作人员名义，不得虚假宣传，AI 生成广告内容须显著标识。建议：标注'AI生成'，核实广告内容真实性。" },
        { test: /真实|写实|超写实|照片级|photo|realistic/,
          level: "提示", msg: "写实类 AI 生成内容，依《人工智能生成合成内容标识办法》(2025.9.1施行) 须添加显式标识（显著提示）与隐式标识（文件元数据）。建议：导出时自动加'AI生成'水印并写入元数据。" }
      ] }
  ];

  /* ---------------- 合作律所（可配置） ----------------
     用户有一家律所。此处为律所入口配置：
     律所名称 + 对接联系方式 + 代理认证服务说明。
     ⚠️ 律所须实际具有相应执业资质；代理知识产权认证（版权登记/专利/商标）
        属合法服务，但法律意见书/诉讼须由该所持证律师实际履职并署名。
     可把 link 改为律所官网/联系页。 */
  /* ---------------- PII 敏感信息脱敏扫描（借鉴 localmod / Content-Checker，MIT） ---------------- */
  var PII_RULES = [
    { name: "邮箱地址", re: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, mask: "***@***", level: "中" },
    { name: "手机号码", re: /(?:\+?86[- ]?)?1[3-9]\d{9}/g, mask: "138****0000", level: "中" },
    { name: "身份证号", re: /\d{17}[\dXx]|\d{15}/g, mask: "110***********0000", level: "高" },
    { name: "银行卡", re: /\d{16,19}/g, mask: "**** **** **** 0000", level: "高" },
    { name: "IP 地址", re: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, mask: "***.***.*.*", level: "中" },
    { name: "社交账号", re: /\b(?:qq|vx|wx|weixin|微信|QQ)\s*[:：]?\s*\d{5,12}\b/gi, mask: "社交账号已隐藏", level: "中" },
    { name: "地址/门牌", re: /(?:省|市|区|县|街道|路|街|巷|栋|单元|室)[^\s，。；]{2,30}/g, mask: "地址已隐藏", level: "中" },
    { name: "机构名称", re: /(?:公司|集团|研究院|事务所|银行|医院|学校|大学|政府|局|委)\s*[\u4e00-\u9fa5]{2,12}/g, mask: "机构已隐藏", level: "低" }
  ];

  /* ---------------- 文本毒性检测（关键词启发式，纯前端可跑） ---------------- */
  var TOXIC_WORDS = [
    "傻逼", "傻x", "煞笔", "操你", "草你", "妈的", "你妈", "去死", "废物", "垃圾人",
    "死全家", "滚蛋", "脑残", "智障", "白痴", "有病", "神经病", "疯子",
    "狗东西", "贱人", "婊子", "畜生", "杂种", "该死", "活该", "吃屎", "舔狗",
    "nigger", "faggot", "retard", "idiot", "moron", "stupid", "hate you", "kill yourself"
  ];
  function toxicScan(text) {
    var hits = [];
    TOXIC_WORDS.forEach(function (w) {
      try {
        var re = new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
        if (re.test(text)) hits.push(w);
      } catch (e) { /* ignore */ }
    });
    return hits;
  }

  /* ---------------- 合作律所（可配置） ---------------- */
  var LAW_FIRM = {
    name: "合作律所",
    desc: "知识产权代理认证 · 合规顾问 · 版权/专利/商标申请代理",
    link: "",            /* 律所官网/联系链接，留空则显示提示 */
    contact: "请通过合规自查结果页预留的信息对接（或在设置中配置律所联系方式）",
    note: "律所提供：作品著作权登记代理、专利申请代理、商标注册代理、知识产权法律顾问。正式法律意见书/诉讼代理须由该所持证律师实际履职并署名。"
  };

  /* ---------------- 备案指引（版权 / 专利 / 商标） ---------------- */
  var FILING_GUIDES = {
    copyright: {
      name: "作品著作权登记（版权登记）",
      legal: "《著作权法》第2条、《作品自愿登记试行办法》(国权[1994]78号)",
      flow: "① 填写《作品著作权登记申请表》→ ② 提交作品样本与权属材料 → ③ 登记机构接收并通知缴费 → ④ 缴纳费用 → ⑤ 受理、审查 → ⑥ 制作发放登记证书 → ⑦ 网站公告",
      materials: "① 作品登记表；② 作品样本（电子版 JPEG/PNG，单张≤10MB；分层源文件建议保留）；③ 申请人身份证明（个人：身份证正反面；企业：营业执照副本）；④ 创作过程说明（300字以内，可选）；⑤ 作品首次发表证明/委托创作协议（视情况）",
      cycle: "受理后 25 个工作日办结（中国版权保护中心）；部分省份免费，30 个工作日",
      fee: "单件作品 300 元；系列作品（≤10件）500 元；加急另计（基础费+50%）。注：部分省份（如广西）对本省单位/个人免费",
      channel: "中国版权保护中心官网 www.ccopyright.com（线上办理，推荐）或省级版权局窗口",
      note: "著作权登记为自愿登记，登记证书是权属的初步证明，非授权凭证。AI 生成内容符合独创性要求可登记（参考北京互联网法院 AI 文生图案）。"
    },
    patent: {
      name: "专利申请（发明 / 实用新型 / 外观设计）",
      legal: "《专利法》、《专利法实施细则》、《专利优先审查管理办法》",
      flow: "① 撰写申请文件（请求书/权利要求书/说明书/摘要等）→ ② 电子申请（专利业务办理系统 cponline.cnipa.gov.cn）→ ③ 受理并缴费 → ④ 初步审查（发明还需公布+实质审查）→ ⑤ 授权/驳回 → ⑥ 办理登记手续 → ⑦ 公告授权",
      materials: "① 请求书；② 权利要求书；③ 说明书及附图；④ 摘要；⑤ 外观设计需图片/照片+简要说明；⑥ 优先审查需《优先审查请求书》+现有技术材料+省级知识产权局推荐意见",
      cycle: "普通：发明 18-36 个月，实用新型/外观 6-12 个月。优先审查：发明 45 日内首次审查意见、1 年内结案；实用新型/外观 2 个月内结案",
      fee: "发明申请费 900 元+印刷费 50 元；实用新型/外观 500 元；发明实质审查费 2500 元；优先审查不额外收费（部分情形另计检索费）。符合条件可申请费减（个人/小微企业减缴 85%）",
      channel: "国家知识产权局专利业务办理系统 cponline.cnipa.gov.cn（全程网办）",
      note: "AI 辅助完成的技术方案若满足新颖性、创造性、实用性，可申请专利；但纯 AI 生成、无人的智力贡献的方案可能被认定为非专利保护客体。优先审查适合互联网/大数据/智能制造等国家重点产业。"
    },
    trademark: {
      name: "商标注册申请",
      legal: "《商标法》、《商标法实施条例》",
      flow: "① 确定商品/服务类别（尼斯分类）→ ② 商标检索（近似查询）→ ③ 提交申请（商标网上服务系统 sbj.cnipa.gov.cn）→ ④ 形式审查（1个月左右）→ ⑤ 实质审查 → ⑥ 初审公告（3个月异议期）→ ⑦ 注册公告 → ⑧ 领证",
      materials: "① 商标注册申请书；② 商标图样（清晰，5×5cm，JPG/PNG）；③ 申请人身份证明；④ 委托代理机构需《商标代理委托书》",
      cycle: "总体约 12-18 个月（含初审公告3个月异议期）",
      fee: "官费：300 元/类/标（限定10个商品，超出每个加收30元）；委托代理另计代理费（约500-1000元/类）",
      channel: "国家知识产权局商标局网上服务系统 sbj.cnipa.gov.cn 或商标代理机构",
      note: "AI 辅助生成的标识若与他人商标近似，可能被驳回或构成侵权。建议：先检索再使用，避免'搭便车'；AI 生成的标识需人工把关显著性。"
    }
  };

  /* ---------------- 渲染 ---------------- */
  function mount(host) {
    host.innerHTML =
      '<div class="ch-wrap" style="max-width:1060px;margin:0 auto;font:14px/1.7 system-ui,-apple-system,sans-serif;color:#dfe3ea">' +
        /* 头部 */
        '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:18px;padding-bottom:14px;border-bottom:1px solid rgba(255,255,255,.1)">' +
          '<div><div style="font-size:19px;font-weight:700;color:#fff">⚖ 内容合规自查 <span style="font-size:12px;font-weight:400;color:#8e949f;margin-left:8px">内容安全技术初筛 + 知产备案指引</span></div>' +
          '<div style="font-size:12px;color:#8e949f;margin-top:4px">技术性初筛：五维安全提示 → 合规优化建议 → 版权/专利/商标备案指引</div></div>' +
          '<div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">' +
          '<span style="font-size:11px;padding:4px 10px;background:rgba(122,111,208,.12);border:1px solid rgba(122,111,208,.45);color:#a89fe0;border-radius:20px">非法律意见 · 非法律服务 · 不构成律师咨询</span>' +
          '<button id="chLawyer" type="button" style="font-size:11px;padding:4px 10px;background:rgba(232,163,61,.1);border:1px solid rgba(232,163,61,.45);color:#e8a33d;border-radius:20px;cursor:pointer">🔗 转持证律师复核</button>' +
          '</div>' +
        '</div>' +
        /* 评估区 */
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:18px">' +
          /* 左：资产信息 */
          '<div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:16px">' +
            '<div style="font-size:13px;font-weight:600;color:#9fb3d1;margin-bottom:10px">① 输入资产信息</div>' +
            '<label style="display:block;font-size:12px;color:#8e949f;margin:8px 0 4px">资产类型</label>' +
            '<select id="chType" style="width:100%;padding:8px;background:#12141a;border:1px solid rgba(255,255,255,.12);border-radius:8px;color:#e6e9ef;font-size:13px">' +
              '<option value="image">图片 / 插画</option><option value="video">视频 / 动画</option><option value="audio">音频 / 配音</option><option value="text">文案 / 剧本</option><option value="3d">3D 模型 / 角色</option><option value="logo">标识 / Logo</option>' +
            '</select>' +
            '<label style="display:block;font-size:12px;color:#8e949f;margin:8px 0 4px">内容描述 / 提示词（含主体、风格、元素）</label>' +
            '<textarea id="chDesc" rows="4" placeholder="例：迪士尼风格 3D 少女 站在霓虹街头，写实，参考某明星脸…" style="width:100%;padding:8px;background:#12141a;border:1px solid rgba(255,255,255,.12);border-radius:8px;color:#e6e9ef;font-size:13px;resize:vertical"></textarea>' +
            '<label style="display:block;font-size:12px;color:#8e949f;margin:8px 0 4px">使用场景</label>' +
            '<select id="chUse" style="width:100%;padding:8px;background:#12141a;border:1px solid rgba(255,255,255,.12);border-radius:8px;color:#e6e9ef;font-size:13px">' +
              '<option value="personal">个人学习 / 非商业</option><option value="commercial">商业推广 / 带货</option><option value="publish">公开发布 / 自媒体</option><option value="ad">广告投放</option><option value="product">商品 / 包装使用</option>' +
            '</select>' +
            '<button id="chAssess" type="button" style="width:100%;margin-top:12px;padding:10px;background:linear-gradient(135deg,#3d5bff,#2a3faa);border:none;border-radius:10px;color:#fff;font-size:14px;font-weight:600;cursor:pointer">开始内容安全初筛</button>' +
          '</div>' +
          /* 右：评估结果 */
          '<div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:16px">' +
            '<div style="font-size:13px;font-weight:600;color:#9fb3d1;margin-bottom:10px">② 合规自查结果</div>' +
            '<div id="chResult" style="font-size:13px;color:#8e949f;min-height:240px">填写左侧资产信息后点击「开始内容安全初筛」，系统将按五维规则做【技术性提示】。涉及版权/肖像/商标/商业秘密的结论一律标注「需律师复核」，本工具不构成法律判断。</div>' +
          '</div>' +
        '</div>' +
        /* 备案指引区：自助办理 + 律所代理认证 双通道 */
        '<div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:16px">' +
          '<div style="font-size:13px;font-weight:600;color:#9fb3d1;margin-bottom:10px">③ 知识产权认证（版权 / 专利 / 商标）</div>' +
          '<div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap">' +
            '<button class="ch-filing" data-f="copyright" type="button" style="padding:7px 14px;background:rgba(224,102,102,.14);border:1px solid rgba(224,102,102,.45);color:#e06666;border-radius:8px;font-size:13px;cursor:pointer">© 版权登记（自助流程）</button>' +
            '<button class="ch-filing" data-f="patent" type="button" style="padding:7px 14px;background:rgba(91,155,213,.14);border:1px solid rgba(91,155,213,.45);color:#5b9bd5;border-radius:8px;font-size:13px;cursor:pointer">™ 专利申请（自助流程）</button>' +
            '<button class="ch-filing" data-f="trademark" type="button" style="padding:7px 14px;background:rgba(122,111,208,.14);border:1px solid rgba(122,111,208,.45);color:#7a6fd0;border-radius:8px;font-size:13px;cursor:pointer">® 商标注册（自助流程）</button>' +
            '<button class="ch-filing" data-f="agency" type="button" style="padding:7px 14px;background:rgba(232,163,61,.14);border:1px solid rgba(232,163,61,.45);color:#e8a33d;border-radius:8px;font-size:13px;cursor:pointer">🔗 律所代理认证（直接代办）</button>' +
          '</div>' +
          '<div id="chFiling" style="font-size:13px;color:#8e949f">点击上方按钮查看对应认证流程（自助办理 / 律所代理双通道）。</div>' +
        '</div>' +
        /* 为何不能以法律形式展现 */
        '<div style="margin-top:14px;padding:12px 14px;background:rgba(122,111,208,.06);border:1px solid rgba(122,111,208,.3);border-radius:10px">' +
          '<div style="font-size:12px;font-weight:600;color:#a89fe0;margin-bottom:6px">❓ 为什么本平台不直接出具"法律风险评估"结论？</div>' +
          '<div style="font-size:12px;color:#8e949f;line-height:1.8">' +
          '依据《中华人民共和国律师法》第 13 条：未取得律师执业证书的人员，不得以律师名义从事法律服务业务；第 55 条：未经许可从事法律服务的，由司法行政部门责令停止并处罚。' +
          '<br><b style="color:#a89fe0">法律咨询、法律意见书、诉讼代理属于依法需持证律师或经许可的法律服务机构才能提供的服务。</b>' +
          '本平台（技术公司）不具备法律服务资质，因此<b>不能以"法律意见/法律风险评估"形式输出结论</b>，只能提供【内容安全技术性初筛】，法律判断交由具备资质的律所/律师。' +
          '</div>' +
        '</div>' +
        /* 边界声明 */
        '<div style="margin-top:14px;font-size:11px;color:#6b7280;padding:10px 14px;background:rgba(255,255,255,.02);border:1px solid rgba(255,255,255,.05);border-radius:8px">' +
          '⚠ 免责声明：本模块为合规咨询与办理指引，基于公开法律法规与典型案例归纳，<b style="color:#e8a33d">不构成正式法律意见</b>。涉及诉讼代理、出具法律意见书须由持证律师实际履职并署名；AI 生成内容的权利归属与侵权判定最终以司法机关认定为准。' +
        '</div>' +
      '</div>';

    /* 评估引擎 */
    function assess() {
      var type = host.querySelector("#chType").value;
      var desc = (host.querySelector("#chDesc").value || "").trim();
      var use = host.querySelector("#chUse").value;
      if (!desc) { host.querySelector("#chResult").innerHTML = '<span style="color:#e06666">请先填写内容描述/提示词。</span>'; return; }
      var results = [];
      RISK_DIMENSIONS.forEach(function (dim) {
        var hit = null, maxLevel = 0, order = { "低": 1, "中": 2, "高": 3, "提示": 0 };
        dim.rules.forEach(function (r) {
          if (r.test.test(desc)) {
            if (!hit || order[r.level] > order[hit.level]) hit = r;
          }
        });
        if (hit) results.push({ dim: dim, rule: hit });
      });
      var usageNote = {
        personal: "个人学习/非商业场景，一般风险较低；但不得用于商业推广。",
        commercial: "商业推广/带货场景，肖像权、商标、广告合规风险显著上升，须重点核查授权。",
        publish: "公开发布场景，须遵守平台规则并履行 AI 标识义务。",
        ad: "广告投放场景，须符合《广告法》，AI 生成广告须显著标识。",
        product: "商品/包装使用场景，商标侵权与不正当竞争风险最高，务必先检索。"
      }[use] || "";
      /* ---- PII 敏感信息扫描（借鉴 localmod，MIT）---- */
      var piiHits = [];
      PII_RULES.forEach(function (rule) {
        rule.re.lastIndex = 0;
        var m = rule.re.exec(desc);
        if (m) piiHits.push({ rule: rule, count: (desc.match(rule.re) || []).length });
      });
      /* ---- 文本毒性检测（关键词启发式）---- */
      var toxicHits = toxicScan(desc);
      /* 渲染 */
      var useSel = host.querySelector("#chUse");
      var useText = useSel && useSel.selectedOptions && useSel.selectedOptions[0] ? useSel.selectedOptions[0].text : "通用";
      var html = '<div style="margin-bottom:10px;padding:8px 12px;background:rgba(255,255,255,.04);border-radius:8px;font-size:12px;color:#9fb3d1">检测到 <b style="color:#fff">' + results.length + '</b> 个安全提示 · 场景：' + useText + '</div>';
      if (!results.length) {
        html += '<div style="padding:16px;text-align:center;color:#3dbf8a">✅ 未检测到明显风险点。' + usageNote + '<br><span style="font-size:11px;color:#8e949f">（仍需履行 AI 内容标识义务，见「内容安全合规」提示）</span></div>';
      } else {
        results.forEach(function (r) {
          var lv = r.rule.level;
          var lc = lv === "高" ? "#e06666" : lv === "中" ? "#e8a33d" : "#5b9bd5";
          /* 法律属性维度：标注需律师复核，不构成法律判断 */
          var legalBadge = r.dim.legal ? '<span style="font-size:10px;padding:1px 6px;background:rgba(232,163,61,.12);border:1px solid rgba(232,163,61,.45);color:#e8a33d;border-radius:10px;margin-left:6px">需律师复核</span>' : '<span style="font-size:10px;padding:1px 6px;background:rgba(61,191,138,.12);border:1px solid rgba(61,191,138,.4);color:#3dbf8a;border-radius:10px;margin-left:6px">技术扫描</span>';
          html += '<div style="margin-bottom:12px;padding:12px;background:rgba(255,255,255,.03);border-left:3px solid ' + r.dim.color + ';border-radius:8px">' +
            '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap"><span style="font-size:14px">' + r.dim.icon + '</span><b style="color:#fff">' + r.dim.name + '</b>' + legalBadge +
            '<span style="margin-left:auto;font-size:11px;padding:2px 8px;background:' + lc + '22;border:1px solid ' + lc + ';color:' + lc + ';border-radius:12px">' + lv + (r.dim.legal ? ' 提示' : ' 风险') + '</span></div>' +
            '<div style="font-size:12px;color:#8e949f;margin-bottom:6px">' + r.dim.desc + '</div>' +
            '<div style="font-size:13px;color:#e6e9ef;background:rgba(0,0,0,.25);padding:8px 10px;border-radius:6px">' + r.rule.msg + '</div>' +
            '</div>';
        });
        html += '<div style="font-size:12px;color:#8e949f;margin-top:4px">💡 场景提示：' + usageNote + '</div>';
      }
      /* ---- PII 敏感信息与毒性检测结果 ---- */
      var piiHtml = "";
      if (piiHits.length) {
        piiHtml += '<div style="margin-top:12px;padding:12px;background:rgba(91,155,213,.06);border:1px solid rgba(91,155,213,.3);border-radius:8px">' +
          '<div style="font-size:12px;font-weight:600;color:#8db6ff;margin-bottom:6px">🔐 敏感信息扫描（PII 脱敏建议）</div>';
        piiHits.forEach(function (p) {
          var lc = p.rule.level === "高" ? "#e06666" : p.rule.level === "中" ? "#e8a33d" : "#5b9bd5";
          piiHtml += '<div style="font-size:12px;color:#c9cdd5;margin-bottom:4px">• <span style="color:' + lc + '">' + p.rule.name + '</span>（' + p.count + ' 处）→ 建议替换为「' + p.rule.mask + '」</div>';
        });
        piiHtml += '<div style="font-size:11px;color:#8e949f;margin-top:4px">⚠ 涉及个人信息的描述在公开发布/商用前建议脱敏处理，避免触犯《个人信息保护法》。</div></div>';
      }
      var toxicHtml = "";
      if (toxicHits.length) {
        toxicHtml += '<div style="margin-top:12px;padding:12px;background:rgba(224,102,102,.06);border:1px solid rgba(224,102,102,.3);border-radius:8px">' +
          '<div style="font-size:12px;font-weight:600;color:#e06666;margin-bottom:6px">🚫 文本毒性检测（敏感词命中）</div>' +
          '<div style="font-size:12px;color:#c9cdd5">命中 ' + toxicHits.length + ' 个敏感词：<span style="color:#e06666">' + toxicHits.slice(0, 8).join("、") + '</span>' + (toxicHits.length > 8 ? ' 等' : '') + '</div>' +
          '<div style="font-size:11px;color:#8e949f;margin-top:4px">⚠ 含攻击性/侮辱性词汇，公开发布可能触犯《治安管理处罚法》或平台规则，建议删除或替换。</div></div>';
      }
      /* 律师复核入口提示 */
      html += '<div style="margin-top:10px;padding:10px 12px;background:rgba(232,163,61,.06);border:1px dashed rgba(232,163,61,.4);border-radius:8px;font-size:12px;color:#c9a86a">⚠ 涉及版权/肖像/商标/商业秘密的结论均为【技术性提示】，不构成法律判断。<b>如需正式意见，请点右上角「转持证律师复核」</b>。</div>' + piiHtml + toxicHtml;
      host.querySelector("#chResult").innerHTML = html;
    }
    host.querySelector("#chAssess").onclick = assess;

    /* 律师复核入口：对接用户律所（可配置），不提供法律服务 */
    var lawyerBtn = host.querySelector("#chLawyer");
    if (lawyerBtn) {
      lawyerBtn.onclick = function () {
        host.querySelector("#chResult").innerHTML =
          '<div style="padding:16px;text-align:center;color:#e8a33d;font-size:13px">🔗 已为您标记「需律师复核」<br>' +
          '<span style="font-size:12px;color:#8e949f;margin-top:6px;display:block">本平台为内容合规自查工具，不提供法律服务。涉及版权/肖像/商标/商业秘密的正式判断与维权，请对接律所：</span>' +
          '<div style="margin-top:10px;padding:10px;background:rgba(232,163,61,.08);border:1px solid rgba(232,163,61,.3);border-radius:8px;font-size:13px;color:#e6d5b8">' +
          '🏛 <b>' + LAW_FIRM.name + '</b><br>' + LAW_FIRM.desc + '<br>' +
          '<span style="font-size:11px;color:#c9a86a">📞 ' + LAW_FIRM.contact + '</span>' +
          (LAW_FIRM.link ? '<br><a href="' + LAW_FIRM.link + '" target="_blank" style="color:#8db6ff;font-size:12px">🔗 前往律所官网/联系页</a>' : '') +
          '</div>' +
          '<span style="font-size:11px;color:#8e949f;margin-top:8px;display:block">建议准备：作品样本、生成提示词、使用场景说明、权属线索。</span></div>';
      };
    }

    /* 备案指引 + 律所代理认证 */
    host.querySelectorAll(".ch-filing").forEach(function (btn) {
      btn.onclick = function () {
        var key = btn.dataset.f;
        /* 律所代理认证（直接代办） */
        if (key === "agency") {
          host.querySelector("#chFiling").innerHTML =
            '<div style="margin-bottom:8px;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,.08)"><b style="color:#fff;font-size:14px">🔗 律所代理认证（直接代办）</b>' +
            '<span style="font-size:11px;color:#8e949f;margin-left:8px">委托合作律所 / 知识产权代理机构直接办理</span></div>' +
            '<div class="ch-sec" style="margin-bottom:8px"><b style="color:#9fb3d1">🏛 服务机构</b><div style="margin-top:4px">' + LAW_FIRM.name + ' — ' + LAW_FIRM.desc + '</div></div>' +
            '<div class="ch-sec" style="margin-bottom:8px"><b style="color:#9fb3d1">📞 对接方式</b><div style="margin-top:4px">' + LAW_FIRM.contact + (LAW_FIRM.link ? '（<a href="' + LAW_FIRM.link + '" target="_blank" style="color:#8db6ff">前往律所官网/联系页</a>）' : '（链接未配置，可在设置或代码 LAW_FIRM.link 处填写）') + '</div></div>' +
            '<div class="ch-sec" style="margin-bottom:8px"><b style="color:#9fb3d1">✅ 可代理认证项目</b><div style="margin-top:4px">① 作品著作权登记（版权登记）代理；② 专利申请代理；③ 商标注册代理；④ 知识产权法律顾问</div></div>' +
            '<div class="ch-sec" style="margin-bottom:8px"><b style="color:#9fb3d1">📄 委托需准备</b><div style="margin-top:4px">作品样本（JPEG/PNG ≤10MB，分层源文件建议）、申请人身份证明（个人身份证/企业营业执照）、创作说明（可选）、权属线索（如有）。代理机构将协助填写申请表并提交。</div></div>' +
            '<div class="ch-sec" style="padding:8px;background:rgba(122,111,208,.1);border-radius:6px"><b style="color:#a89fe0;font-size:12px">⚠ 边界说明</b><div style="font-size:12px;margin-top:3px;color:#c7c5d8">' + LAW_FIRM.note + '</div></div>';
          return;
        }
        var g = FILING_GUIDES[key];
        if (!g) return;
        /* 版权登记：在指引下加「可直接委托律所代理」提示 */
        var agencyTip = (key === "copyright") ?
          '<div class="ch-sec" style="margin-bottom:8px;padding:8px;background:rgba(232,163,61,.08);border-radius:6px"><b style="color:#e8a33d;font-size:12px">🔗 也可直接委托律所代理认证</b><div style="font-size:12px;margin-top:3px;color:#c9a86a">点击上方「律所代理认证」按钮，可由 ' + LAW_FIRM.name + ' 直接代办版权登记，无需自己跑流程。</div></div>' : '';
        host.querySelector("#chFiling").innerHTML =
          '<div style="margin-bottom:8px;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,.08)"><b style="color:#fff;font-size:14px">' + g.name + '</b>' +
          '<span style="font-size:11px;color:#8e949f;margin-left:8px">' + g.legal + '</span></div>' +
          agencyTip +
          '<div class="ch-sec" style="margin-bottom:8px"><b style="color:#9fb3d1">📋 办理流程</b><div style="margin-top:4px">' + g.flow + '</div></div>' +
          '<div class="ch-sec" style="margin-bottom:8px"><b style="color:#9fb3d1">📄 申请材料</b><div style="margin-top:4px">' + g.materials + '</div></div>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">' +
            '<div style="padding:8px;background:rgba(255,255,255,.03);border-radius:6px"><b style="color:#9fb3d1;font-size:12px">⏱ 办理周期</b><div style="font-size:12px;margin-top:3px">' + g.cycle + '</div></div>' +
            '<div style="padding:8px;background:rgba(255,255,255,.03);border-radius:6px"><b style="color:#9fb3d1;font-size:12px">💰 费用</b><div style="font-size:12px;margin-top:3px">' + g.fee + '</div></div>' +
          '</div>' +
          '<div class="ch-sec" style="margin-bottom:8px"><b style="color:#9fb3d1">🏢 办理渠道</b><div style="margin-top:4px">' + g.channel + '</div></div>' +
          '<div class="ch-sec" style="padding:8px;background:rgba(61,191,138,.08);border-radius:6px"><b style="color:#3dbf8a;font-size:12px">⚠ 特别提示</b><div style="font-size:12px;margin-top:3px;color:#c7d5c8">' + g.note + '</div></div>';
      };
    });
  }

  /* ---------------- 可编程审查接口（供其他模块联动） ----------------
     把「内容安全初筛」抽成纯数据接口，供生成类模块（如 3D 动态照片、一键短剧）
     在导出 / 入画布等关键节点自动调用，结果可同步写入创作存证账本，形成
     「生成 → 合规初筛 → 存证」一体化的可验证闭环。
     返回结构化结果，不渲染 UI；UI 版 assess() 仍供人工自查。 */
  window.ZYExtCompliance = {
    analyze: function (desc, meta) {
      desc = String(desc || "").trim();
      meta = meta || {};
      var results = [];
      var highCount = 0;
      RISK_DIMENSIONS.forEach(function (dim) {
        var hits = [];
        dim.rules.forEach(function (r) {
          if (r.test.test(desc)) {
            hits.push({ level: r.level, msg: r.msg });
            if (r.level === "高") highCount++;
          }
        });
        if (hits.length) results.push({ dim: dim.id, name: dim.name, icon: dim.icon, legal: dim.legal, hits: hits });
      });
      var pii = [];
      PII_RULES.forEach(function (rule) {
        rule.re.lastIndex = 0;
        if (rule.re.test(desc)) pii.push({ name: rule.name, level: rule.level });
      });
      var toxic = toxicScan(desc);
      var riskLevel = highCount > 0 ? "高" : (results.length ? "中" : (pii.length || toxic.length ? "中" : "低"));
      return {
        checkedAt: Date.now(),
        type: meta.type || "image",
        scene: meta.scene || "",
        summary: desc.slice(0, 120),
        highCount: highCount,
        riskLevel: riskLevel,
        results: results,
        pii: pii,
        toxic: toxic
      };
    }
  };

  /* ---------------- 注册 ---------------- */
  ZYExt.register({
    id: "compliance",
    name: "内容合规自查",
    icon: "⚖",
    order: 50,
    mount: mount
  });
})();
