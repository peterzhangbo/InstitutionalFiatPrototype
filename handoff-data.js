/* ════════════════════════════════════════════════════════════════════
   CoinW 法币通道编排层 — 需求 ↔ UI 对照数据层（单一可编辑事实源）
   ────────────────────────────────────────────────────────────────────
   架构约定（后续上传需求变更时按此同步）：
   1) REQUIREMENTS：以 04-PRD §5 的 P0 验收条目为准（Given/When/Then + 验收）。
      全局规则 G-x 取自 10-Handoff §1。需求文案改动只改这里。
   2) SCREENS：每屏 = blocks[]（数据驱动渲染 hi-fi）。block.req + block.anchor
      把某个 UI 元素锚定到一条需求 → 点击 UI 锚点即在右侧展开该需求。
   3) VERSIONS：每个版本 = 一次需求快照。新增版本时 push 一个 version 对象，
      列出 changedReqs（改了哪些需求）+ touchedScreens（影响哪些屏）；
      并把对应 screen / block 标 changedIn:"vN"，UI 会自动高亮“本版变更”。
   ════════════════════════════════════════════════════════════════════ */
(function () {
  const CCY = ["USD", "EUR", "AED", "SGD", "HKD"];
  const ROUTE = { USD: "Legend", EUR: "Legend", SGD: "Legend", HKD: "Legend", AED: "Zand" };
  const ETA = {
    USD: "经 Legend：本地清算 / SWIFT，约 T+1～T+3（视通道）",
    EUR: "经 Legend：SEPA Instant，约 1–5 分钟",
    SGD: "经 Legend：PayNow / FAST，近即时",
    HKD: "经 Legend：CHATS，当日",
    AED: "经 Zand：本地清算 / Zand-Ripple 桥",
  };

  /* ───── 需求登记表（P0 来自 04-PRD §5；G 来自 10-Handoff §1 全局规则） ───── */
  const REQUIREMENTS = [
    {
      id: "P0-1", level: "P0", title: "多币种入金路由（USD/EUR/AED/SGD/HKD）",
      given: "用户在前端选定币种", when: "发起入金",
      then: "系统按币种路由（USD/EUR/SGD/HKD → Legend，AED → Zand），并给出对应专属收款账户与机构级报价。",
      accept: ["5 币种均可入金", "路由对用户透明（只见“一个平台”）"],
      source: "04-PRD §5 · P0-1",
    },
    {
      id: "P0-2", level: "P0", title: "同名（first-party）强制校验",
      given: "用户绑定的银行账户", when: "入金 / 出金",
      then: "系统校验账户户名 = KYC 实名，不符则拦截并提示；不接受第三方 / 支付处理商账户。",
      accept: ["入金非同名 → 拦截 / 退回", "出金仅限同名账户"],
      source: "04-PRD §5 · P0-2",
    },
    {
      id: "P0-3", level: "P0", title: "法币入金 + 兑换（两步，含快捷档）",
      given: "同名法币到账且 KYC 通过", when: "入金",
      then: "先记为平台法币余额；用户再手动兑换成 USDT/USDC（实时报价）→ 可交易余额。",
      accept: ["默认两步", "提供“入金到账后自动兑成 X 稳定币”的快捷开关（一步到可交易余额）"],
      source: "04-PRD §5 · P0-3",
    },
    {
      id: "P0-4", level: "P0", title: "出金（双终点）",
      given: "用户发起出金", when: "通过 KYC/AML 审查",
      then: "二选一：① 兑成法币入同名银行账户；② 提币到链上钱包（Travel Rule + 收款人信息，复用现有设计）。",
      accept: ["银行终点仅入同名账户", "链上终点含 Travel Rule"],
      source: "04-PRD §5 · P0-4",
    },
    {
      id: "P0-5", level: "P0", title: "KYC Hub（收一次、透传、各家复核、零二次认证）",
      given: "用户已在 CoinW 完成 KYC", when: "接入 Legend / Zand",
      then: "CoinW 透传 KYC 数据、各通道自行复核，用户无需重新上传。",
      accept: ["用户零二次认证（端到端验证）", "各通道各自跑 AML，责任不互相兜底", "KYC/KYB 走 CoinW 自有场景采集"],
      source: "04-PRD §5 · P0-5",
    },
    {
      id: "P0-6", level: "P0", title: "跨境（同名第一方）",
      given: "同名跨境出入金", when: "路由",
      then: "USD/EUR 经 Legend = 本地清算 / SWIFT（无稳定币桥，EUR 区 SEPA Instant 1–5 分钟）；AED 经 Zand-Ripple 稳定币桥 → 收款端到同名账户。",
      accept: ["到账预期按币种区分，不统一承诺秒到"],
      source: "04-PRD §5 · P0-6",
    },
    {
      id: "P0-7", level: "P0", title: "前端：币种自切换 + 可买币种 + 实时行情",
      given: "用户在出入金界面", when: "切换法币币种",
      then: "展示该币种可买的加密资产与实时报价（聚合 Legend / Zand 报价）。",
      accept: ["切换币种即时更新可买资产与报价"],
      source: "04-PRD §5 · P0-7",
    },
    {
      id: "P0-8", level: "P0", title: "统一对账 / 账本 / 审计追踪",
      given: "资金流经 Legend + Zand", when: "对账",
      then: "系统产出一份统一对账单与全链路审计记录。",
      accept: ["跨通道归集为一份对账单", "每笔交易可追溯对账参考号"],
      source: "04-PRD §5 · P0-8",
    },
    {
      id: "P0-9", level: "P0", title: "大额 OTC 路由",
      given: "大额（达 OTC 阈值）", when: "成交",
      then: "走 Legend OTC 台 / Zand 流动性以机构级汇率报价。单笔 swap 上限 $1M，超大额自动分批并发下单（市价，分批价差极小）。",
      accept: ["超阈值内嵌引导转 OTC", "OTC > $1M 自动分批 N 笔"],
      source: "04-PRD §5 · P0-9",
    },
    {
      id: "P0-10", level: "P0", title: "FX 平盘 + 价差透明",
      given: "跨币种（EUR↔USD 等有 FX 敞口）", when: "报价",
      then: "CoinW 不持方向性敞口（成交即对冲 / 透传），前端明示价差；AED↔USD 锚定近零 FX。",
      accept: ["费用 / 价差在确认页明示", "CoinW 不持方向性敞口"],
      source: "04-PRD §5 · P0-10",
    },
    /* 全局规则（跨屏内容 / 行为层） */
    {
      id: "G-1", level: "全局", title: "通道隐藏 · 用户只见“一个平台”",
      given: "5 币种 USD/EUR/AED/SGD/HKD", when: "任意出入金界面",
      then: "通道（Legend / Zand）对用户隐藏，用户只选币种，不感知路由。",
      accept: ["界面不出现 Legend / Zand 字样（仅披露条注明持牌方）"],
      source: "10-Handoff §1 · 全局规则",
    },
    {
      id: "G-3", level: "全局", title: "区域受限空态（US / 受限国）",
      given: "US / 受限国用户", when: "进入开通 / 入金",
      then: "显示不可用空状态，不进入主流程。",
      accept: ["Legend Bank 不支持美国用户开户"],
      source: "10-Handoff §1 · 04-PRD 非目标",
    },
    {
      id: "G-4", level: "全局", title: "法务披露条（占位，待法务定稿）",
      given: "开通 / 收款 / 出金等关键页", when: "渲染页脚",
      then: "展示披露：“法币账户与结算由持牌合作方 Legend / Zand 提供；仅支持本人 / 本机构同名账户。”",
      accept: ["品牌叫法（CoinW Pay / 经持牌合作方）待法务口径"],
      source: "10-Handoff §1 · §3 占位",
    },
    {
      id: "G-6", level: "全局", title: "报价时效",
      given: "兑换 / OTC 报价", when: "用户停留确认页",
      then: "兑换报价 30s、OTC 锁价 20s（占位）→ 过期需重新询价。",
      accept: ["倒计时归零回到下单页"],
      source: "10-Handoff §1 · 报价时效",
    },
    {
      id: "G-7", level: "全局", title: "到账预期文案（按币种）",
      given: "B2 收款 / E2 银行进度", when: "展示到账时效",
      then: "按币种区分：EUR 秒级｜USD 视通道（T+1–T+3）｜SGD 近即时｜HKD 当日｜AED 本地或 Zand-Ripple 桥。不统一写“秒到”。",
      accept: ["每币种到账文案不同"],
      source: "10-Handoff §1 · 到账预期",
    },
  ];

  /* ───── 流程分组 ───── */
  const FLOWS = [
    { id: "A", name: "开通法币通道" },
    { id: "B", name: "入金（法币 → 余额）" },
    { id: "C", name: "兑换（法币 ⇄ 稳定币）" },
    { id: "D", name: "OTC / 大额" },
    { id: "E", name: "出金（双终点）" },
    { id: "F", name: "通用（贯穿）" },
  ];

  /* 状态全集（08 §3）用于每屏状态覆盖标注 */
  const disc = { type: "disc", text: "法币账户与结算由持牌合作方 Legend / Zand 提供，CoinW 仅提供技术编排与界面。仅支持本人 / 本机构同名账户。", req: "G-4", anchor: null };

  /* ───── 屏幕规格（数据驱动 hi-fi 渲染） ───── */
  const SCREENS = [
    /* ============ A. 开通 ============ */
    {
      id: "A0", flow: "A", title: "资格 / 区域校验", purpose: "判断可否开通",
      reqs: ["G-3", "G-1"], states: ["可用", "不支持(US/受限国)"],
      blocks: [
        { type: "kv", title: "区域检测", req: "G-3", anchor: 1, rows: [["检测地区", "新加坡 SG"], ["资格判定", "✅ 可开通"], ["可用币种", "USD · EUR · AED · SGD · HKD"]] },
        { type: "stateView", label: "资格状态", req: "G-3", anchor: 2, views: [
          { name: "可用", kind: "ok", note: "区域可用，可进入身份认证。", flow: [{ t: "区域检测", ts: "" }, { t: "资格通过", ts: "" }] },
          { name: "不支持(US/受限国)", kind: "bad", blocked: { icon: "🚫", title: "该地区暂不支持", text: "Legend Bank 不向美国 / 受限国用户开通法币通道（见 04-PRD 非目标）。" } },
        ] },
        { type: "btns", items: [{ t: "继续开通", kind: "brand" }] },
      ],
    },
    {
      id: "A1", flow: "A", title: "个人 KYC", purpose: "复用 CoinW 现有 KYC",
      reqs: ["P0-5"], states: ["未开始", "进行中", "已提交", "审核中", "通过", "拒绝"],
      blocks: [
        { type: "field", label: "法定姓名", value: "Zhang San", req: "P0-5", anchor: 1 },
        { type: "field", label: "国籍", value: "Singapore" },
        { type: "note", kind: "info", text: "身份资料经 CoinW 自有场景采集 → API 透传给持牌方复核，用户零二次认证。", req: "P0-5", anchor: 2 },
        { type: "stateView", label: "KYC 状态", req: "P0-5", anchor: 3, views: [
          { name: "审核中", kind: "info", note: "自动检查（即时）→ 人工复核 1–3 工作日。", flow: [{ t: "进行中", ts: "06-18 10:02" }, { t: "已提交", ts: "06-18 10:05" }, { t: "审核中", ts: "06-18 10:05" }] },
          { name: "通过", kind: "ok", flow: [{ t: "已提交", ts: "06-18 10:05" }, { t: "审核中", ts: "06-18 10:06" }, { t: "通过", ts: "06-18 11:20" }] },
          { name: "拒绝", kind: "bad", note: "资料不符，需重新提交。", flow: [{ t: "审核中", ts: "06-18 10:06" }, { t: "拒绝", ts: "06-18 12:00", bad: true }] },
        ] },
      ],
    },
    {
      id: "A2", flow: "A", title: "企业 KYB", purpose: "企业主体认证（复用 + 企业步骤）",
      reqs: ["P0-5"], states: ["进行中", "审核中", "EDD 升级中", "需补充材料(RFI)", "通过", "拒绝"],
      blocks: [
        { type: "field", label: "企业法定名称", value: "Acme Capital Ltd.", req: "P0-5", anchor: 1 },
        { type: "field", label: "注册国", value: "Singapore" },
        { type: "field", label: "UBO / 受益人结构", value: "已上传（占位）" },
        { type: "field", label: "营业执照 · 授权人", value: "已上传（占位）" },
        { type: "note", kind: "warn", text: "大额机构可能触发 EDD（5–7 工作日）或 RFI 补充材料。", req: "P0-5", anchor: 2 },
        { type: "stateView", label: "KYB 状态", req: "P0-5", anchor: 3, views: [
          { name: "审核中", kind: "info", flow: [{ t: "已提交", ts: "06-18 09:30" }, { t: "审核中", ts: "06-18 09:31" }] },
          { name: "EDD 升级中", kind: "warn", note: "大额机构升级强化尽调。", flow: [{ t: "审核中", ts: "06-18 09:31" }, { t: "EDD 升级中", ts: "06-18 14:00" }] },
          { name: "需补充材料(RFI)", kind: "warn", note: "需补充授权人证明文件。", flow: [{ t: "EDD 升级中", ts: "06-18 14:00" }, { t: "需补充材料(RFI)", ts: "06-19 09:00" }] },
          { name: "通过", kind: "ok", flow: [{ t: "需补充材料(RFI)", ts: "06-19 09:00" }, { t: "通过", ts: "06-20 16:40" }] },
        ] },
      ],
    },
    {
      id: "A3", flow: "A", title: "绑定同名银行账户", purpose: "录入本人 / 本机构账户",
      reqs: ["P0-2"], states: ["待验证", "同名核验中", "已绑定", "校验失败(非同名)"],
      blocks: [
        { type: "field", label: "账户户名", value: "Acme Capital Ltd.", req: "P0-2", anchor: 1 },
        { type: "field", label: "账号 / IBAN", value: "SG•• •••• •••• 8842" },
        { type: "note", kind: "warn", text: "出入金仅限本人 / 本机构同名账户；户名 ≠ KYC 实名将被拒（合规硬约束）。无“添加任意收款人”入口。", req: "P0-2", anchor: 2 },
        { type: "stateView", label: "绑定状态", req: "P0-2", anchor: 3, views: [
          { name: "同名核验中", kind: "info", note: "CoP / VoP 户名核验中。", flow: [{ t: "待验证", ts: "06-20 17:00" }, { t: "同名核验中", ts: "06-20 17:01" }] },
          { name: "已绑定", kind: "ok", flow: [{ t: "同名核验中", ts: "06-20 17:01" }, { t: "已绑定", ts: "06-20 17:03" }] },
          { name: "校验失败(非同名)", kind: "bad", note: "户名与 KYC 实名不一致（非同名），已拦截。", flow: [{ t: "同名核验中", ts: "06-20 17:01" }, { t: "校验失败(非同名)", ts: "06-20 17:02", bad: true }] },
        ] },
      ],
    },
    {
      id: "A4", flow: "A", title: "通道开通成功", purpose: "引导去入金",
      reqs: ["P0-1", "G-1"],
      blocks: [
        { type: "hero", icon: "✅", title: "法币通道已开通", text: "已可使用以下币种的入金、兑换与出金。" },
        { type: "chips", label: "可用币种", req: "P0-1", anchor: 1, items: CCY.map((c) => ({ t: c, kind: "info" })) },
        { type: "btns", items: [{ t: "去入金", kind: "brand" }, { t: "返回总览", kind: "ghost" }] },
        disc,
      ],
    },
    /* ============ B. 入金 ============ */
    {
      id: "B1", flow: "B", title: "选择币种 / 金额", purpose: "发起入金",
      reqs: ["P0-1", "P0-3", "P0-7"], states: ["金额校验错误", "快捷开/关两态"],
      blocks: [
        { type: "select", label: "币种", value: "USD", options: CCY, req: "P0-1", anchor: 1 },
        { type: "field", label: "金额", value: "", placeholder: "如 500,000", req: "P0-7", anchor: 2 },
        { type: "note", kind: "info", text: "到账预期：" + ETA.USD + "（通道对用户隐藏）。", req: "P0-6", anchor: 3 },
        { type: "toggle", label: "快捷档：到账后自动兑换成稳定币", on: true, req: "P0-3", anchor: 4 },
        { type: "select", label: "自动兑换为", value: "USDT", options: ["USDT", "USDC"], req: "P0-3", anchor: 4 },
        { type: "btns", items: [{ t: "下一步", kind: "brand" }] },
        disc,
      ],
    },
    {
      id: "B2", flow: "B", title: "收款信息（专属虚拟账户）", purpose: "展示专属 VA",
      reqs: ["P0-1", "P0-2", "G-7"], states: ["按币种到账预期不同"],
      blocks: [
        { type: "kv", title: "专属收款账户", req: "P0-1", anchor: 1, rows: [["币种", "USD"], ["收款户名", "Legend FBO – Acme Capital"], ["账号 / 参考号", "VA-USD-8842 · REF 1001"], ["金额", "500,000.00 USD"], ["到账预期", ETA.USD]] },
        { type: "note", kind: "warn", text: "请从你的同名账户（户名一致）汇入；非同名将被退回。", req: "P0-2", anchor: 2 },
        { type: "btns", items: [{ t: "复制账号", kind: "ghost" }, { t: "我已汇出", kind: "brand" }] },
        disc,
      ],
    },
    {
      id: "B3", flow: "B", title: "入金进度 / 结果", purpose: "等待 → 到账",
      reqs: ["P0-3", "P0-8"], states: ["待入账", "已收到·处理中", "已上账", "风控审核中", "需补充材料", "失败", "退回"],
      blocks: [
        { type: "stateView", label: "入金状态", req: "P0-3", anchor: 1, views: [
          { name: "已上账", kind: "ok", note: "资金进入法币余额（快捷档则自动兑换为稳定币）。", flow: [{ t: "待入账", ts: "06-21 09:00" }, { t: "已收到·处理中", ts: "06-21 10:12" }, { t: "已上账", ts: "06-21 10:40" }] },
          { name: "风控审核中", kind: "warn", flow: [{ t: "已收到·处理中", ts: "06-21 10:12" }, { t: "风控审核中", ts: "06-21 10:20" }] },
          { name: "需补充材料", kind: "warn", note: "需补充资金来源证明（SoF）。", flow: [{ t: "风控审核中", ts: "06-21 10:20" }, { t: "需补充材料", ts: "06-21 11:00" }] },
          { name: "退回", kind: "bad", note: "非同名汇入，原路退回。", flow: [{ t: "已收到·处理中", ts: "06-21 10:12" }, { t: "退回", ts: "06-21 10:30", bad: true }] },
        ] },
        { type: "kv", title: "对账", req: "P0-8", anchor: 2, rows: [["单号", "TX0001"], ["对账参考号", "REF-TX0001"]] },
      ],
    },
    /* ============ C. 兑换 ============ */
    {
      id: "C1", flow: "C", title: "兑换下单", purpose: "选方向 + 币种 + 金额",
      reqs: ["P0-3", "P0-7", "P0-9"], states: ["超阈值 → 内嵌转 OTC"],
      blocks: [
        { type: "segment", label: "方向", req: "P0-3", anchor: 1, options: [{ t: "法币 → 稳定币", sel: true }, { t: "稳定币 → 法币" }] },
        { type: "select", label: "法币", value: "USD", options: CCY, req: "P0-7", anchor: 2 },
        { type: "select", label: "稳定币", value: "USDT", options: ["USDT", "USDC"] },
        { type: "field", label: "金额（法币）", value: "1,200,000", placeholder: "如 20,000" },
        { type: "note", kind: "warn", text: "金额 > $1,000,000，建议走 OTC 询价获得更优大额报价。", req: "P0-9", anchor: 3, action: "转 OTC 询价" },
        { type: "btns", items: [{ t: "获取报价", kind: "brand" }] },
        disc,
      ],
    },
    {
      id: "C2", flow: "C", title: "确认（锁定报价）", purpose: "30s 报价确认",
      reqs: ["P0-10", "G-6"], states: ["倒计时归零 → 过期回 C1"],
      blocks: [
        { type: "kv", title: "兑换明细", req: "P0-10", anchor: 1, rows: [["方向", "USD → USDT"], ["汇率（实时）", "0.9998"], ["数量", "20,000.00"], ["手续费（价差透明）", "16.00 USD"], ["预计到账", "19,983.99 USDT"]] },
        { type: "countdown", label: "报价有效", value: "30", unit: "s", req: "G-6", anchor: 2 },
        { type: "btns", items: [{ t: "返回", kind: "ghost" }, { t: "确认兑换", kind: "brand" }] },
      ],
    },
    {
      id: "C3", flow: "C", title: "兑换结果", purpose: "到可交易余额",
      reqs: ["P0-3"], states: ["处理中", "成功", "失败(价格波动)", "报价过期"],
      blocks: [
        { type: "stateView", label: "兑换状态", req: "P0-3", anchor: 1, views: [
          { name: "成功", kind: "ok", note: "已记入可交易余额。", flow: [{ t: "处理中", ts: "06-21 12:00" }, { t: "成功", ts: "06-21 12:00" }] },
          { name: "失败(价格波动)", kind: "bad", note: "价格波动超容差，未成交。", flow: [{ t: "处理中", ts: "06-21 12:00" }, { t: "失败(价格波动)", ts: "06-21 12:00", bad: true }] },
          { name: "报价过期", kind: "mut", note: "30s 报价过期，请重新询价。", flow: [{ t: "待确认", ts: "06-21 11:59" }, { t: "报价过期", ts: "06-21 12:00" }] },
        ] },
      ],
    },
    /* ============ D. OTC ============ */
    {
      id: "D1", flow: "D", title: "OTC 询价", purpose: "大额 RFQ（独立入口 + C 引导）",
      reqs: ["P0-9"], states: ["入口二来源"],
      blocks: [
        { type: "select", label: "币对", value: "USD/USDT", options: ["USD/USDT", "EUR/USDC", "AED/USDT", "USDT/USD"], req: "P0-9", anchor: 1 },
        { type: "field", label: "金额", value: "5,000,000", placeholder: "如 5,000,000" },
        { type: "note", kind: "info", text: "单笔 swap 上限 $1M，超额自动分批并发（市价，分批价差极小）。", req: "P0-9", anchor: 2 },
        { type: "btns", items: [{ t: "询价（RFQ）", kind: "brand" }] },
      ],
    },
    {
      id: "D2", flow: "D", title: "报价（锁价确认）", purpose: "锁价 20s + 分批提示",
      reqs: ["P0-9", "G-6"], states: ["过期回 D1"],
      blocks: [
        { type: "kv", title: "RFQ 报价", req: "P0-9", anchor: 1, rows: [["币对", "USD/USDT"], ["金额", "5,000,000.00"], ["锁价", "1.0000"], ["执行方式", "自动分批 5 笔（每笔 ≤ $1M）"]] },
        { type: "countdown", label: "锁价剩余", value: "20", unit: "s", req: "G-6", anchor: 2 },
        { type: "btns", items: [{ t: "返回", kind: "ghost" }, { t: "确认成交", kind: "brand" }] },
      ],
    },
    {
      id: "D3", flow: "D", title: "执行 / 结果", purpose: "分批进度",
      reqs: ["P0-9", "P0-8"], states: ["询价中", "分批执行中", "全部成交", "部分成交", "超时"],
      blocks: [
        { type: "stateView", label: "OTC 执行状态", req: "P0-9", anchor: 1, views: [
          { name: "分批执行中", kind: "info", note: "已成交 3 / 5 笔。", flow: [{ t: "询价中", ts: "06-21 13:00" }, { t: "分批执行中 3/5", ts: "06-21 13:01" }] },
          { name: "全部成交", kind: "ok", flow: [{ t: "分批执行中 5/5", ts: "06-21 13:02" }, { t: "全部成交", ts: "06-21 13:02" }] },
          { name: "部分成交", kind: "warn", note: "4 / 5 成交，余量退回询价。", flow: [{ t: "分批执行中", ts: "06-21 13:01" }, { t: "部分成交 4/5", ts: "06-21 13:03" }] },
          { name: "超时", kind: "bad", flow: [{ t: "分批执行中", ts: "06-21 13:01" }, { t: "超时", ts: "06-21 13:05", bad: true }] },
        ] },
        { type: "kv", title: "对账", req: "P0-8", anchor: 2, rows: [["单号", "TX0009"], ["对账参考号", "REF-TX0009"]] },
      ],
    },
    /* ============ E. 出金 ============ */
    {
      id: "E0", flow: "E", title: "选择出金终点", purpose: "银行 / 链上 二选一",
      reqs: ["P0-4"],
      blocks: [
        { type: "segment", label: "出金终点", req: "P0-4", anchor: 1, options: [{ t: "到同名银行账户（法币）", d: "兑成法币 → 本人 / 本机构同名账户", sel: true }, { t: "提币到链上钱包（crypto）", d: "含 Travel Rule（复用现有设计）" }] },
        { type: "btns", items: [{ t: "下一步", kind: "brand" }] },
      ],
    },
    {
      id: "E1", flow: "E", title: "银行出金", purpose: "币种 + 金额 + 仅同名账户",
      reqs: ["P0-2", "P0-4"], states: ["大额触发 SoF/EDD"],
      blocks: [
        { type: "select", label: "币种", value: "USD", options: CCY, req: "P0-7", anchor: 1 },
        { type: "field", label: "金额", value: "1,500,000", placeholder: "如 80,000" },
        { type: "select", label: "收款账户（仅可选同名）", value: "Acme Capital Ltd. · VA-USD-8842（同名）", options: ["Acme Capital Ltd. · VA-USD-8842（同名）"], req: "P0-2", anchor: 2 },
        { type: "note", kind: "warn", text: "大额触发 EDD：需上传资金来源证明（SoF）。", req: "P0-4", anchor: 3 },
        { type: "btns", items: [{ t: "上一步", kind: "ghost" }, { t: "提交出金", kind: "brand" }] },
        disc,
      ],
    },
    {
      id: "E2", flow: "E", title: "银行出金进度", purpose: "银行处理（受 Office Hour）",
      reqs: ["P0-4", "P0-8", "G-7"], states: ["已提交", "同名核验中", "处理中·银行", "已发出", "已到账", "风控", "需补材料", "失败", "退回"],
      blocks: [
        { type: "stateView", label: "银行出金状态", req: "P0-4", anchor: 1, views: [
          { name: "已到账", kind: "ok", note: "到账预期：" + ETA.USD, flow: [{ t: "已提交", ts: "06-21 14:00" }, { t: "同名核验中", ts: "06-21 14:01" }, { t: "处理中·银行", ts: "06-21 15:00" }, { t: "已发出", ts: "06-22 09:30" }, { t: "已到账", ts: "06-22 11:00" }] },
          { name: "风控审核中", kind: "warn", flow: [{ t: "同名核验中", ts: "06-21 14:01" }, { t: "风控审核中", ts: "06-21 14:10" }] },
          { name: "需补材料(SoF/EDD)", kind: "warn", flow: [{ t: "风控审核中", ts: "06-21 14:10" }, { t: "需补材料(SoF/EDD)", ts: "06-21 15:00" }] },
          { name: "退回(召回)", kind: "bad", flow: [{ t: "已发出", ts: "06-22 09:30" }, { t: "退回(召回)", ts: "06-22 10:00", bad: true }] },
        ] },
        { type: "kv", title: "对账", req: "P0-8", anchor: 2, rows: [["单号", "TX0011"], ["对账参考号", "REF-TX0011"]] },
      ],
    },
    {
      id: "E3", flow: "E", title: "链上提币", purpose: "稳定币 + 网络 + 地址",
      reqs: ["P0-4"], states: ["地址校验错误"],
      blocks: [
        { type: "select", label: "稳定币", value: "USDT", options: ["USDT", "USDC"], req: "P0-4", anchor: 1 },
        { type: "select", label: "网络", value: "TRON", options: ["TRON", "Ethereum", "Solana", "Polygon"] },
        { type: "field", label: "金额", value: "50,000", placeholder: "如 50,000" },
        { type: "field", label: "提币地址", value: "TQ5n…8xKp", placeholder: "T… / 0x…" },
        { type: "kv", title: "费用", rows: [["手续费预估", "1.0 USDT"], ["网络", "TRON"]] },
        { type: "note", kind: "info", text: "下一步进入 Travel Rule 收款人信息（复用 CoinW 现有设计）。", req: "P0-4", anchor: 2 },
        { type: "btns", items: [{ t: "上一步", kind: "ghost" }, { t: "下一步 · Travel Rule", kind: "brand" }] },
        disc,
      ],
    },
    {
      id: "E4", flow: "E", title: "Travel Rule 收款人信息", purpose: "复用现有设计",
      reqs: ["P0-4"],
      blocks: [
        { type: "note", kind: "info", text: "本屏复用 CoinW 现有 Travel Rule 设计，此处仅占位示意字段。", req: "P0-4", anchor: 1 },
        { type: "field", label: "收款人 / 钱包归属", value: "本人自有钱包" },
        { type: "field", label: "收款人姓名", value: "Acme Capital Ltd." },
        { type: "field", label: "钱包服务商（VASP）", value: "Self-hosted" },
        { type: "btns", items: [{ t: "上一步", kind: "ghost" }, { t: "提交", kind: "brand" }] },
      ],
    },
    {
      id: "E5", flow: "E", title: "链上提币进度", purpose: "链上广播",
      reqs: ["P0-4", "P0-8"], states: ["已提交", "Travel Rule 审核", "链上广播中(确认数)", "完成", "失败"],
      blocks: [
        { type: "stateView", label: "链上提币状态", req: "P0-4", anchor: 1, views: [
          { name: "完成", kind: "ok", flow: [{ t: "已提交", ts: "06-21 16:00" }, { t: "Travel Rule 审核", ts: "06-21 16:01" }, { t: "链上广播中 (12/12)", ts: "06-21 16:05" }, { t: "完成", ts: "06-21 16:08" }] },
          { name: "Travel Rule 审核", kind: "warn", flow: [{ t: "已提交", ts: "06-21 16:00" }, { t: "Travel Rule 审核", ts: "06-21 16:01" }] },
          { name: "失败", kind: "bad", flow: [{ t: "链上广播中", ts: "06-21 16:05" }, { t: "失败", ts: "06-21 16:06", bad: true }] },
        ] },
        { type: "kv", title: "对账", req: "P0-8", anchor: 2, rows: [["单号", "TX0013"], ["对账参考号", "REF-TX0013"]] },
      ],
    },
    /* ============ F. 通用 ============ */
    {
      id: "F1", flow: "F", title: "资产总览", purpose: "余额 + 快捷操作",
      reqs: ["P0-7", "G-1"], states: ["未开通通道提示"],
      blocks: [
        { type: "balgrid", label: "法币余额", req: "P0-7", anchor: 1, items: [{ c: "USD", a: "1,250,000" }, { c: "EUR", a: "320,000" }, { c: "AED", a: "0" }, { c: "SGD", a: "85,000" }, { c: "HKD", a: "0" }] },
        { type: "balgrid", label: "稳定币（可交易）", items: [{ c: "USDT", a: "2,480,000" }, { c: "USDC", a: "0" }] },
        { type: "btns", label: "快捷操作", items: [{ t: "入金", kind: "brand" }, { t: "兑换", kind: "ghost" }, { t: "OTC / 大额", kind: "ghost" }, { t: "出金", kind: "ghost" }] },
        disc,
      ],
    },
    {
      id: "F2", flow: "F", title: "交易记录", purpose: "全类型列表",
      reqs: ["P0-8"], states: ["空状态"],
      blocks: [
        { type: "chips", label: "类型筛选", items: [{ t: "全部", kind: "info" }, { t: "入金", kind: "mut" }, { t: "兑换", kind: "mut" }, { t: "OTC", kind: "mut" }, { t: "出金", kind: "mut" }] },
        { type: "table", req: "P0-8", anchor: 1, cols: ["单号", "类型", "金额", "状态", "时间"], rows: [
          ["TX0013", "提币·链上", "50,000 USDT", "完成", "06-21 16:08"],
          ["TX0011", "出金·银行", "1,500,000 USD", "已到账", "06-22 11:00"],
          ["TX0009", "OTC USD/USDT", "5,000,000", "全部成交", "06-21 13:02"],
          ["TX0001", "入金 USD", "500,000 USD", "已上账", "06-21 10:40"],
        ] },
      ],
    },
    {
      id: "F3", flow: "F", title: "交易详情", purpose: "单笔全生命周期",
      reqs: ["P0-8"],
      blocks: [
        { type: "kv", title: "TX0011 · 出金·银行", req: "P0-8", anchor: 1, rows: [["类型", "出金·银行 USD"], ["金额", "1,500,000.00 USD"], ["当前状态", "已到账"], ["对账参考号", "REF-TX0011"]] },
        { type: "stateView", label: "状态时间线", views: [
          { name: "全生命周期", kind: "ok", flow: [{ t: "已提交", ts: "06-21 14:00" }, { t: "同名核验中", ts: "06-21 14:01" }, { t: "处理中·银行", ts: "06-21 15:00" }, { t: "已发出", ts: "06-22 09:30" }, { t: "已到账", ts: "06-22 11:00" }] },
        ] },
      ],
    },
    {
      id: "F4", flow: "F", title: "通知", purpose: "状态变更",
      reqs: ["P0-8"], states: ["到账", "失败", "需补材料", "风控"],
      blocks: [
        { type: "notiList", req: "P0-8", anchor: 1, items: [
          { kind: "ok", t: "出金已到账", d: "TX0011 · 1,500,000 USD 已到账同名账户", ts: "06-22 11:00" },
          { kind: "warn", t: "需补充材料", d: "TX0002 入金触发风控，请上传资金来源证明", ts: "06-21 11:00" },
          { kind: "bad", t: "兑换失败", d: "TX0007 价格波动超容差，未成交", ts: "06-21 12:00" },
          { kind: "info", t: "OTC 全部成交", d: "TX0009 · 5,000,000 USD/USDT 分批 5 笔完成", ts: "06-21 13:02" },
        ] },
      ],
    },
  ];

  /* ───── 版本历史 ─────
     v1 = MVP 基线（首版全量交付）。后续需求变更：push 新 version，
     填 changedReqs / touchedScreens，并在受影响 screen/block 上标 changedIn。 */
  const VERSIONS = [
    {
      id: "v1", date: "2026-06", label: "MVP 基线",
      note: "首版全量交付：A–F 共 25 屏，对齐 04-PRD P0-1～P0-10 + 全局规则。所有需求与 UI 锚点建立初始对照。",
      changedReqs: [], touchedScreens: [],
    },
  ];

  window.HANDOFF = { CCY, ROUTE, ETA, REQUIREMENTS, FLOWS, SCREENS, VERSIONS };
})();
