import { getActiveLocale } from './store';
import type { AppLocale, LocaleTemplateVars } from './types';

const COUNTRY_EXACT_EN: Record<string, string> = {
  汇总: 'All Sites',
  汇总数据: 'All Sites',
  全款汇总: 'Style Total',
  四国汇总: '4-Site Summary',
  五国汇总: '5-Site Summary',
  多国汇总: 'Multi-Site Summary',
  全局: 'Global',
  泰国: 'Thailand',
  泰國: 'Thailand',
  菲律宾: 'Philippines',
  菲律賓: 'Philippines',
  印度尼西亚: 'Indonesia',
  印度尼西亞: 'Indonesia',
  印尼: 'Indonesia',
  马来西亚: 'Malaysia',
  馬來西亞: 'Malaysia',
  马来: 'Malaysia',
  馬來: 'Malaysia',
  越南: 'Vietnam',
  泰: 'TH',
  菲: 'PH',
  越: 'VN',
  印: 'ID',
  马: 'MY',
  馬: 'MY',
  SUMMARY: 'All Sites',
  TH: 'Thailand',
  PH: 'Philippines',
  ID: 'Indonesia',
  MY: 'Malaysia',
  VN: 'Vietnam',
};

const COUNTRY_COMPACT_EN: Record<string, string> = {
  汇总: 'All',
  汇总数据: 'All',
  SUMMARY: 'All',
  泰国: 'TH',
  泰國: 'TH',
  泰: 'TH',
  TH: 'TH',
  菲律宾: 'PH',
  菲律賓: 'PH',
  菲: 'PH',
  PH: 'PH',
  印度尼西亚: 'ID',
  印度尼西亞: 'ID',
  印尼: 'ID',
  印: 'ID',
  ID: 'ID',
  马来西亚: 'MY',
  馬來西亞: 'MY',
  马来: 'MY',
  馬來: 'MY',
  马: 'MY',
  馬: 'MY',
  MY: 'MY',
  越南: 'VN',
  越: 'VN',
  VN: 'VN',
};

const ROLE_EN: Record<string, string> = {
  系统管理员: 'System Admin',
  管理员: 'Admin',
  业务运营: 'Operations',
  运营: 'Operator',
  主数据维护: 'Master Data Maintainer',
  维护: 'Maintainer',
  只读访客: 'Read-only Viewer',
  只读: 'Read-only',
  管理员复核: 'Admin Review',
  供应链负责人审批: 'Supply Chain Lead Sign-off',
};

const CATEGORY_TOKEN_EN: Record<string, string> = {
  女鞋: "Women's",
  男鞋: "Men's",
  童鞋: "Kids'",
  运动鞋: 'Athletic Shoes',
  通用: 'Universal',
  通用鞋: 'Universal',
  中性: 'Unisex',
  鞋类: 'Footwear',
  女: "Women's",
  男: "Men's",
  童: "Kids'",
  鞋: 'Footwear',
  德训: 'German Trainer',
  板鞋: 'Court Sneaker',
  玛丽珍: 'Mary Jane',
  阿甘: 'Cortez',
  老爹: 'Dad Shoe',
  飞织: 'Flyknit',
  赠品: 'Gift',
  礼品: 'Gift',
  包材: 'Packaging',
  配件: 'Accessory',
  贺卡: 'Greeting Card',
  防盗扣: 'Security Tag',
};

const DOMAIN_EXACT_EN: Record<string, string> = {
  ...COUNTRY_EXACT_EN,
  ...ROLE_EN,
  ...CATEGORY_TOKEN_EN,

  // Crafts & construction
  注塑: 'Injection Molding',
  冷粘: 'Cemented',
  冷: 'Cemented',
  待补: 'Pending Craft',
  单色单配比: 'Single-Color Ratio',
  可通用配比: 'Shared Ratio',

  // Colors
  经典黑: 'Classic Black',
  米白: 'Off-White',
  深灰蓝: 'Slate Blue',
  橄榄绿: 'Olive Green',
  砂岩棕: 'Sandstone Brown',
  赤焰红: 'Crimson Red',
  黑: 'Black',
  白: 'White',
  灰蓝: 'Slate Blue',
  蓝: 'Blue',
  绿: 'Green',
  红: 'Red',
  棕: 'Brown',
  咖: 'Coffee',
  卡其: 'Khaki',
  粉: 'Pink',
  默认色: 'Default Color',
  未标注颜色: 'Unlabeled Color',
  未知颜色: 'Unknown Color',
  未知尺码: 'Unknown Size',
  其他颜色: 'Other Colors',
  其它颜色: 'Other Colors',

  // Product / positioning / lifecycle statuses
  新品: 'New Arrival',
  保留: 'Retain',
  保留色: 'Retained Color',
  淘汰: 'Obsolete',
  已淘汰: 'Obsolete',
  滞销款: 'Slow Mover',
  定位款: 'Tiered Style',
  未定位: 'Unassigned',
  无定位: 'No Tier',
  未标注: 'Unlabeled',
  未找到: 'Not Found',
  启用: 'Enabled',
  停用: 'Disabled',
  停售: 'Discontinued',
  清货中: 'Clearance',
  待上架: 'Pending Launch',
  在售: 'On Sale',
  未在售: 'Off Sale',
  正常在售: 'Active Sale',
  冻结暂缓: 'Frozen / Hold',
  正常: 'Normal',
  异常: 'Abnormal',
  特殊情况: 'Special Case',
  特殊封存: 'Special Hold',
  封存: 'On Hold',
  待复核: 'Review Needed',
  暂停: 'Paused',
  常规: 'Regular',
  无销量: 'No Sales',
  无: 'None',
  空: 'Empty',
  是: 'Yes',
  否: 'No',
  未填: 'Unfilled',
  未确认: 'Unconfirmed',
  未维护: 'Unmaintained',
  暂无: 'N/A',
  未知: 'Unknown',
  待核: 'To Verify',
  未识别: 'Unrecognized',
  不返单: 'Do Not Reorder',
  返单: 'Reorder',
  新品首单: 'New First Order',
  新加色: 'New Color Addition',
  已流转品牌: 'Transferred to Brand',
  已下单: 'Ordered',
  已作废: 'Voided',
  普通: 'Standard',
  新款: 'New Style',
  新上市: 'New Launch',
  新开发: 'New Dev',
  赠送: 'Complimentary',
  样品: 'Sample',

  // Decisions, alerts, stock statuses
  P0必下: 'P0 Must-Order',
  优先保供P0: 'Prioritize P0 Supply',
  建议下单: 'Order Suggested',
  暂不下单: 'Skip Order',
  '✔下单': 'Order',
  '×不下单': 'Skip',
  '⚪按50%下单': '50% Order',
  '⭐自填': 'Custom Qty',
  下单: 'Order',
  不下单: 'No Order',
  持平: 'Flat',
  紧急发货: 'Urgent Dispatch',
  发货预警: 'Dispatch Alert',
  紧急补货: 'Urgent Reorder',
  补货预警: 'Reorder Alert',
  SKU断货: 'SKU Stockout',
  '30天内断货': 'Stockout <30d',
  '断货(30天外·仅提示)': 'Stockout >30d (Info)',
  断货: 'Stockout',
  断货预警: 'Stockout Risk',
  能卖过到仓日: 'Covers Arrival',
  到仓前断: 'Runs Out Pre-Arrival',
  库存充足: 'Stock Healthy',
  充足: 'Sufficient',
  低于安全库存: 'Below Safety Stock',
  库存预警: 'Low Stock Alert',
  库存预警且需要补单: 'Alert · Reorder Needed',
  排产中: 'Scheduling',
  该色全淘汰: 'Color All Obsolete',
  该色断货: 'Color Stockout',
  该色断码: 'Color Broken Sizes',
  无销量不可判: 'No Sales (N/A)',
  新品或无销量不可判: 'New / No Sales (N/A)',
  未预计断码: 'No Projected Break',
  不可判: 'Indeterminate',
  池内新品: 'In-Pool New',
  池外新品: 'Out-of-Pool New',
  未就绪: 'Not Ready',
  暂不支持: 'Unsupported',
  暂不参与: 'Excluded',
  过高: 'Too High',
  过低: 'Too Low',
  无目标: 'No Target',
  '淘汰/异常': 'Obsolete / Abnormal',
  V10四站补货推演产生建议下单量: 'V10 4-site replenishment engine recommendation',
  'V10 四国补货推演产生建议下单量': 'V10 4-site replenishment engine recommendation',
  当前供给覆盖安全周期: 'Supply covers safety horizon',
  库存足够: 'Stock Sufficient',
  库存不足且需要补单: 'Low Stock · Reorder Needed',
  低于安全阈值: 'Below Safety Threshold',
  '低于安全阈值，建议下单': 'Below safety threshold, suggested order',

  // Four-country replenishment tracks & board statuses
  四国全淘汰: 'All 4 Sites Obsolete',
  四国都不缺: 'All 4 Sites Sufficient',
  部分分完剩余: 'Partially Allocated',
  待复核或暂停: 'Review / Hold',
  新品待出货: 'New Pending Ship',
  已分完: 'Fully Allocated',
  计划轨: 'Plan Track',
  目标轨: 'Target Track',
  '目标轨×80%': 'Target ×80%',
  '目标轨×90%': 'Target ×90%',
  断货启用目标轨: 'Stockout -> Target Track',
  均值轨: 'Average Track',
  '取大×80%': 'Max ×80%',
  '7日销均平滑模型': '7D Smoothed Avg Model',
  近7日多国尺码销均等权平滑参考: 'Equal-weight 7D multi-site size sales avg',
  大促中: 'In Promo',
  大促混合: 'Promo Blend',
  '大促混合(0.7/0.3)': 'Promo Blend (0.7/0.3)',
  大促后回落: 'Post-Promo Dip',
  回落30天: 'Post-Promo 30D',
  '真断货(刚断)': 'True Stockout (Fresh)',
  '真断货(7~30天)': 'True Stockout (7-30d)',
  '真断货(>30天)': 'True Stockout (>30d)',
  '90天日均': '90D Daily Avg',
  '加权日均(0.5/0.3/0.2)': 'Weighted Avg (0.5/0.3/0.2)',
  不替代: 'Unadjusted',
  '层0·90天': 'Tier 0 · 90D',
  '层1·去污染重算': 'Tier 1 · De-censored',
  '层1+同色封顶': 'Tier 1 + Color Cap',
  '层2·同色他码': 'Tier 2 · Sibling Size',
  '层3·月度基准库': 'Tier 3 · Monthly Baseline',
  '层5·低置信90天': 'Tier 5 · Low-Conf 90D',

  // Logistics, PO, Delivery Tracking
  海运快船: 'Ocean Express',
  陆运干线: 'Land Trunk',
  待发货: 'Pending Ship',
  已出库: 'Shipped',
  未出库: 'Unshipped',
  已收货: 'Received',
  未收货: 'Unreceived',
  未收: 'Unreceived',
  已到货: 'Arrived',
  运输中: 'In Transit',
  排期装箱中: 'Stuffing Scheduled',
  海外仓签收完成: 'Overseas Warehouse Signed',
  干线清关中: 'Trunk Customs Clearance',
  已装柜: 'Container Loaded',
  全部接收: 'Fully Received',
  部分接收: 'Partially Received',
  全部收货: 'Fully Received',
  超收待核: 'Over-Received (Check)',
  '成品-新款加工单': 'FG - New Style Order',
  '成品-常规加工单': 'FG - Regular Order',
  '成品-旧款加色加工单': 'FG - New Color Order',
  '直采-成品采购单': 'Direct FG PO',
  '部件-赠品采购单': 'Component - Gift PO',
  '部件-配件采购单': 'Component - Accessory PO',
  新品采购: 'New Purchase',
  老品采购: 'Reorder Purchase',
  直采: 'Direct Buy',
  其他: 'Other',
  待分类: 'Unclassified',
  齐料: 'Materials Ready',
  缺料: 'Material Shortage',
  未判断: 'Unassessed',
  未同步: 'Unsynced',
  已完结: 'Completed',
  已完成: 'Completed',
  完成: 'Done',
  生产完成: 'Production Done',
  完工: 'Finished',
  已入库: 'Warehoused',
  已交付: 'Delivered',
  '已入库/已交付': 'Warehoused / Delivered',
  生产中: 'In Production',
  进行中: 'In Progress',
  未开始: 'Not Started',
  未开工: 'Not Started',
  待生产: 'Pending Production',
  未完结: 'Open',
  已取消: 'Cancelled',
  取消: 'Cancelled',
  无法判断: 'Indeterminate',
  承诺超: 'Promised Late',
  实际超: 'Actual Late',
  双超: 'Both Late',
  大底原料延期3天: 'Outsole material delayed 3d',
  主辅料齐备: 'Materials ready',
  同款可通用配比: 'Shared ratio allowed for style',
  单色独立起模: 'Independent mold per color',
  冷粘工艺按20双配单: 'Cemented craft rounded to 20s',
  印尼区域暂缓补货: 'ID replenishment paused',
  '已填有效实际结束，但生产状态未完结': 'Actual end filled while production stays open',
  '已标生产结束，但合格数少于采购数': 'Marked finished while passed qty < PO qty',
  '生产状态已完结，但未填实际结束': 'Production finished without actual end date',
  '生产状态已完结，但实际结束待核': 'Production finished, actual end pending check',
  '合格数已达采购数，但生产状态未完结': 'Passed qty meets PO qty while production stays open',
  采购收货数大于累计合格数: 'Received qty exceeds cumulative passed qty',
  颜色或尺码未知: 'Unknown color or size',
  款号或SKU缺失: 'Missing style or SKU',
  需求单号或采购单号缺失: 'Missing PR or PO number',
  采购类型待分类: 'PO type unclassified',
  单位待核: 'Unit pending check',
  数量缺失: 'Missing qty',
  数量无效: 'Invalid qty',
  数量为负数: 'Negative qty',
  采购数量为零: 'Zero PO qty',
  进度超量: 'Over-progress',
  状态冲突待核: 'Status conflict',
  日期缺失或异常: 'Missing or invalid date',
  '在途 > 0': 'In Transit > 0',
  在途数缺失: 'Missing in-transit qty',
  '在途数量为负数(异常)': 'Negative in-transit qty (Abnormal)',
  在途为0或无待发: 'Zero in-transit / none pending',

  // Table columns & source sheets
  '表1·SKU档案与成本': 'T1 · SKU Master & Cost',
  '表2·五站库存与销量': 'T2 · 5-Site Stock & Sales',
  '表4·海外在途明细': 'T4 · Overseas In-Transit',
  '表5A·生产在途汇总': 'T5A · Production Pool',
  '表5B·采购质检履约': 'T5B · PO & QC Fulfillment',
  月度销售目标表: 'Monthly Sales Target Sheet',
  月度销售目标在线协同表: 'Online Monthly Target Sheet',
  五站点总库存: '5-Site Total Inventory',
  '本地库存 + 已分配在途 + 生产在途': 'Local Stock + Overseas Transit + Production',
  图片: 'Image',
  尺码: 'Size',
  颜色: 'Color',
  色名: 'Color Name',
  品类: 'Category',
  成本: 'Cost',
  成本价: 'Unit Cost',
  近30天客单价: '30D ASP',
  工艺: 'Craft',
  生产工艺: 'Craft',
  首次下单日期: 'First Order Date',
  启用状态: 'Enabled',
  商品状态: 'Product Status',
  下单判断: 'Order Decision',
  '日均销量（安全库存）': 'Daily Sales (Safety)',
  昨日销量: 'Yesterday Sales',
  近90天销量: '90D Sales',
  近30天销量: '30D Sales',
  近7天销量: '7D Sales',
  款号销量占比: 'Style Sales Share',
  变化趋势: 'Trend',
  本地库存: 'Local Stock',
  海外本地库存: 'Local Stock',
  '可用库销比(按月)': 'Avail Stock-Sales Ratio (Mo)',
  站点库存断货日: 'Site Stockout Date',
  已分配在途: 'Overseas Transit',
  '站点+在途库存可能断货日': 'Local+Transit Stockout Date',
  生产在途: 'Production Pool',
  总库存: 'Total Stock',
  总库销比: 'Total Stock-Sales Ratio',
  当月款号目标: 'Current Month Target',
  目标完成情况: 'Target Attainment',
  目标判断: 'Target Status',
  近三月目标: '3M Rolling Target',
  目标库存差值: 'Stock vs Target Diff',
  安全库存: 'Safety Stock',
  库存情况: 'Inventory Status',
  安全库存返单数量: 'Safety Reorder Qty',
  总需下单库存: 'Total Order Qty',
  总下单后库销比: 'Post-Order Total Ratio',
  站点汇总下单: '4-Site Order Total',
  '下单后库销比(预估日均)': 'Post-Order Ratio (Est. Daily)',
  '下单后库销比(近30天)': 'Post-Order Ratio (30D)',
  海外总库存: 'Overseas Total Stock',
  产品定位: 'Color Positioning',
  款式定位: 'Style Tier',
  返单类型: 'Reorder Type',
  可用库存: 'Available Stock',
  可用库销比: 'Avail Stock-Sales Ratio',
  海外在途: 'Overseas Transit',
  '库存目标差（返单）': 'Target Gap (Reorder)',
  '目标（发货）': 'Target (Shipping)',
  '安全库存补充数（返单）': 'Safety Top-up (Reorder)',
  安全库存补充数: 'Safety Top-up',
  '4个月库销需返单数量': '4M Coverage Reorder Qty',
  返单后库销比: 'Post-Reorder Ratio',
  '目标库存差值（返单）': 'Target Diff (Reorder)',
  SKU编码: 'SKU Code',
  款式编码: 'Style Code',
  款号: 'Style',
  补货类型: 'Replenish Type',
  日销量速度: 'Daily Velocity',
  真实日均: 'True Daily Avg',
  目标份额: 'Target Share',
  原包主定性: 'Legacy Qualitative',
  风险计算状态: 'Risk Calc Status',
  当前缺货: 'Current Stockout',
  操作预警: 'Action Alert',
  首次缺货日: 'First Stockout Date',
  缺货天数: 'Stockout Days',
  损失销量: 'Lost Sales',
  发货覆盖天数: 'Ship Coverage Days',
  全供给覆盖天数: 'Full Supply Coverage Days',
  预测分货: 'Projected Alloc',
  建议下单总量: 'Total Suggested Order',
  首个建议下单日: 'First Suggested Order',
  输入提示: 'Input Notice',
  四国补货计算状态: '4-Site Calc Status',
  四国补货结果版本: '4-Site Result Version',
  四国补货库存基准日: '4-Site Base Date',
  四国补货规则版本: '4-Site Rule Version',
  四国补货共享余池: '4-Site Shared Pool',
  采购生产: 'Purchase Pool',
  分到生产: 'Allocated Prod',
  全链总库存: 'End-to-End Stock',
  站点总库存: 'Site Total Stock',
  '海外在途/采购生产': 'Transit / Purchase Pool',
  '海外在途/分到生产': 'Transit / Allocated Prod',
  泰国建议下单: 'TH Suggested Order',
  菲律宾建议下单: 'PH Suggested Order',
  印尼建议下单: 'ID Suggested Order',
  马来建议下单: 'MY Suggested Order',
  越南建议下单: 'VN Suggested Order',
  泰国30天销量: 'TH 30D Sales',
  菲律宾30天销量: 'PH 30D Sales',
  印尼30天销量: 'ID 30D Sales',
  马来30天销量: 'MY 30D Sales',
  越南30天销量: 'VN 30D Sales',
  四国补货: '4-Site Replenish',

  // Calculation params & review notifications
  返单规则: 'Reorder Rules',
  周转天数: 'Turnover Days',
  天: 'days',
  双: 'prs',
  件: 'pcs',
  日: 'day',
  比例: 'Ratio',
  返单取整倍数: 'Reorder Rounding Multiple',
  目标偏差容忍度: 'Target Variance Tolerance',
  颜色比例复核周期日: 'Color Ratio Review Day',
  颜色销量异动告警阈值: 'Color Sales Anomaly Threshold',
  颜色比例复核提醒: 'Color Ratio Review Alert',
  目标维护: 'Sales Targets',
  定位维护: 'Positioning',
  比例维护: 'Color & Size Ratios',
  尺码曲线维护: 'Size Curves',

  // Admin / Approvals / Bots / Schedules / Audits
  '拥有全局快照发布、参数配置、权限授权与审批终审权限':
    'Full permissions for snapshot publish, calculation config, access grants, and final approval.',
  '可发起目标/比例/定位修改审批及补货工作流批次':
    'Can submit target/ratio/positioning change approvals and manage replenishment workflows.',
  '可直接维护目标、分配比例与款色定位':
    'Can directly maintain sales targets, allocation ratios, and style-color positioning.',
  '仅限查看实时决策看板、货期追踪与历史报表':
    'View-only access to live decision dashboards, delivery tracking, and historical snapshots.',
  供应链运营中心: 'Supply Chain Operations',
  每日库销核心运营群: 'Daily Inventory Ops Group',
  东南亚商品企划组: 'SEA Merchandising Team',
  商品主数据团队: 'Product Master Data Team',
  财务审计部: 'Finance & Audit',
  工厂排程组: 'Factory Scheduling Team',
  泰国站履约群: 'Thailand Fulfillment Group',
  每日库销群机器人: 'Daily Inventory Group Bot',
  泰国运营推送机器人: 'Thailand Ops Push Bot',
  'OpsGrid 每日库存决策摘要与异常告警主群推送':
    'OpsGrid daily inventory HUD summary and exception alerts for main group',
  泰国站缺货预警与颜色比例复核提醒专属群:
    'Dedicated Thailand stockout alerts & color ratio review reminders',
  每日全站库销HUD摘要推送: 'Daily All-Site HUD Digest',
  '每日全站库销 HUD 摘要推送': 'Daily All-Site HUD Digest',
  泰国站断货日告警推送: 'Thailand Stockout Date Alert',
  配置变更审批: 'Config Change Approval',
  '目标维护、定位维护、比例维护与尺码曲线变更审批；通过后自动写入并同步':
    'Approval for target, positioning, ratio, and size-curve edits; auto-applied upon sign-off.',
  '目标维护、定位维护、比例维护的配置变更申请；审批通过后由服务端自动应用。':
    'Config change approval for targets, positioning, and ratios; server applies updates once approved.',
  变更业务域: 'Domain',
  变更条目数: 'Changed Items',
  内容哈希: 'Content Hash',
  申请人: 'Requester',
  补货采购预算审批: 'Replenishment Budget Approval',
  五轮补货工作流领导审核版超预算与首单采买会签单:
    'Executive sign-off for replenishment workflow budget overruns and new-style initial buys.',
  补货批次号: 'Batch Code',
  '采买总金额(元)': 'Total Buy Amount (CNY)',
  '泰国站 AST102 12月月度销售目标微调': 'TH AST102 Dec Monthly Sales Target Adjustment',
  '泰国旺季备货上调 12% 目标': 'Raised TH peak-season target by 12%',
  已驳回: 'Rejected',
  审批通过并自动落库: 'Approved & Committed',
  审批通过自动落库: 'Approved & Committed',
  提交配置变更审批单: 'Submitted Config Approval',
  权威基线: 'Official Baseline',
  初始权威基线导入: 'Initial Official Baseline Import',
  手工维护: 'Manual Edit',
  网页端维护: 'Web Maintainer',
  '核心爆款晋升为 T0': 'Promoted hero style to T0',
  大促前预测上调: 'Pre-promo forecast uplift',
  '30日比例偏差超阈值': '30D ratio divergence over threshold',
  云端目标表同步覆盖: 'Cloud Target Sheet Sync Override',
  'AetherStep 初始化官方31条模板基线': 'AetherStep initialized 31 baseline templates',
  更新尺码配比: 'Updated size ratios',
  新建模板: 'Create Template',
  删除模板: 'Delete Template',
  重置基准: 'Reset Baseline',
  版本回退: 'Rollback Version',
  启用模板: 'Enable Template',
  停用模板: 'Disable Template',
  修改比例: 'Edit Ratios',
  审批生效: 'Approval Effective',
  多维表同步: 'Cloud Sheet Sync',
  初始基准: 'Initial Baseline',
  看板维护: 'Workbench Edit',
  审批: 'Approval',
  人工核对平账: 'Manual Reconciliation',
  Outbox重试补偿: 'Outbox Retry Compensation',
  '该批次已放弃，不再阻塞快照发布': 'Batch discarded; snapshot publishing unblocked.',
  '该批次已放弃，未写入任何数据，不再阻塞快照': 'Batch discarded with no writes; snapshot unblocked.',
  '已保存，待下一次快照更新后用于计算': 'Saved; takes effect on the next snapshot update.',
  '数据库和多维表已保存，待下一次快照更新后用于计算':
    'Saved to database & sheet; takes effect on next snapshot.',
  '已完成 5/20 周期款色销量比对调度': 'Completed 5/20 cycle style-color sales comparison run.',
  '已向沙盒 Webhook 发送测试连通性回执（演示模式不触发外网请求）':
    'Sent sandbox webhook test receipt (no external network call in demo mode).',
  新建每日库存推送: 'New Daily Inventory Digest',
  '3月中旬备货截点': 'Mid-Mar Stocking Cutoff',
  '方案 A · 仅保 P0 必下': 'Plan A · P0 Must-Order Only',
  '严控现金流底线，只保断货风险款': 'Tight cashfloor: cover critical stockout risk only',
  '方案 B · P0 + 新加色': 'Plan B · P0 + New Colors',
  兼顾爆款新色扩展: 'Balanced cover with hero new-color expansion',
  '方案 C · P0 + 全量新品': 'Plan C · P0 + All New Styles',
  全量铺新冲刺峰值: 'Full new-style rollout for peak growth',
  春季飞织跑鞋新品首单: 'Spring Flyknit Runner Initial Order',
  '12月中旬四国常规补货与注塑配码演示批': 'Mid-Dec 4-Site Replenishment & Molding Demo Batch',
  '11月下旬已定稿归档历史补货批': 'Late-Nov Finalized & Archived Replenishment Batch',
  '01-补货决策表': '01-Replenishment Decision',
  '02-注塑配码与手工调剂': '02-Injection Molding & Adjustment',
  '03-SKU补货汇总表': '03-SKU Replenishment Summary',
  '04-领导审核总表': '04-Executive Review Summary',
  '05-预算可行方案表': '05-Budget Scenario Plan',
  '1-成组求解汇总': '1-Group Solve Summary',
  '2-SKU最终下单明细': '2-SKU Final Order Details',
  '3-未匹配规则': '3-Unmatched Rules',
  '4-规则与工艺备注': '4-Rule & Craft Notes',
  '5-拉码日志': '5-Size-Pull Log',
  '6-超产调剂记录': '6-Overproduction Rebalance',
  '7-补欠产候选': '7-Underproduction Candidates',
  已完成多维表二轮调整直连回拉: 'Pulled Round-2 sheet adjustments directly',
  已完成多维表与制品同步: 'Synced sheet & generated workbook artifacts',
  演示工作流实时同步完成: 'Demo workflow live sync completed',
  校验决策数据: 'Validating decision data',
  更新云端工作表视图: 'Updating cloud sheet views',
  '本大类基准裁剪': 'Trimmed to category baseline',
  '借其它大类（本大类基准不含该码段）': 'Borrowed from another category (sizes outside baseline)',
  '待定（该码段暂不使用）': 'Pending (size segment currently unused)',
  待定: 'Pending',
  已流转品牌首单数量: 'Transferred to Brand First Order',
  新建: 'New',
  归档: 'Archived',
  已完成调度: 'Scheduled Run Completed',
  未找到维护批次: 'Maintenance batch not found',
  角色不存在: 'Role group not found',
  审批流不存在: 'Approval workflow not found',
  审批单不存在: 'Approval request not found',
  未找到关联配置变更单: 'Linked config change request not found',
  配置变更单不存在: 'Config change request not found',
  机器人不存在: 'Webhook bot not found',
  推送配置不存在: 'Notification schedule not found',
  配码规则不存在: 'Molding rule not found',
  制品不存在: 'Artifact not found',
  补货批次不存在: 'Replenishment batch not found',
  批次不存在: 'Batch not found',
  '已归档批次受保护，需传入 confirmArchived=true 确认删除':
    'Archived batch is protected; pass confirmArchived=true to confirm deletion.',
  货期查询参数格式无效: 'Invalid delivery query parameters',
  货期明细查询参数格式无效: 'Invalid delivery detail query parameters',
  '今日五站点总库存 {{totalInventory}} 双，待补单 {{reorderSkuCount}} 款风险 SKU，点击查看完整工作台。':
    '5-Site Total Stock {{totalInventory}} prs, {{reorderSkuCount}} at-risk SKUs need reorder. Open workbench for details.',
  '泰国站当前本地可用 {{thailandAvailable}} 双，近30天销量 {{thailandSales30d}} 双，请核对紧急发货清单。':
    'Thailand local available {{thailandAvailable}} prs, 30D sales {{thailandSales30d}} prs. Please review urgent dispatch list.',
  '今日五站点总库存 {{totalInventory}} 双，近30天销量 {{sales30d}} 双，待关注风险 SKU {{riskSkuCount}} 个。':
    '5-Site Total Stock {{totalInventory}} prs, 30D sales {{sales30d}} prs, {{riskSkuCount}} risk SKUs to monitor.',

  // Board presentation & maintained allocation messages
  '特殊情况：保留库存消耗及缺货证据，暂停自动分货、发货和下单':
    'Special Case: preserve stock burn & stockout evidence; pause auto-allocation, dispatch, and ordering.',
  '先复核颜色比例与尺码曲线，暂停自动分配':
    'Review color ratio & size curve first; auto-allocation paused.',
  '跟进预计到仓与库存变化': 'Monitor expected arrivals and stock burn.',
  '比例待确认：缺少颜色确认比例，已按在售色动销占比兜底测算':
    'Ratio Pending: missing confirmed color ratio; estimated by active color sales share.',
  '在售保留色缺少确认比例且无动销权重参考':
    'Retained active colors lack confirmed ratios and sales velocity weights.',
  '零动销新色缺确认比例，已自动放行同款在售色':
    'Zero-sales new colors lack ratios; sibling active colors cleared for auto-allocation.',
  '新品待确认，暂停自动分配': 'New arrival pending confirmation; auto-allocation paused.',
  '定位淘汰，不分配': 'Positioned as Obsolete; excluded from allocation.',
  '无定位，不参与自动分配': 'No positioning; excluded from allocation.',
  '剩余可用尺码在模板中权重合计为零': 'Total size-curve weight for active sizes is zero.',
  '颜色定位为淘汰': 'Color positioned as Obsolete',
  'SKU 定位为淘汰': 'SKU positioned as Obsolete',
  '颜色确认比例为 0.00%': 'Confirmed color ratio is 0.00%',
  '颜色确认比例缺失，暂停自动分配': 'Missing confirmed color ratio; auto-allocation paused',
  '色内所有 SKU 均已淘汰': 'All SKUs in color are Obsolete',
  '尺码在曲线模板中权重为零': 'Size weight is zero in curve template',
  '配码表无该 SKU 的模具记录': 'No molding rule entry for this SKU',
  '配码表中该 SKU 在各工厂可用模位上限均为 0，无法排产':
    'Zero available mold slots across all factories; cannot schedule.',
  '同组未下单相邻码': 'Adjacent un-ordered size in group',
  '同组已有码': 'Existing size in group',
  '减模位（组内仍≥10模）': 'Reduce mold slot (group stays >= 10 molds)',
  '无缺口': 'No gap',
  '当前无输入提示': 'No input notices',
  '当前无动作预警': 'No action alerts',
  '全部': 'All',
  '全部定位': 'All Tiers',
  '全部国家': 'All Markets',
  '首次下单顺序': 'First Order Date',
  '首次下单': 'First Order',
  '30天销量': '30D Sales',
  '7天销量': '7D Sales',
  '库销比': 'Stock-Sales Ratio',
  '款号字典序': 'Style Code A-Z',
  'T0 (大爆款)': 'T0 (Hero)',
  'T1 (关键款)': 'T1 (Key)',
  'T2 (保留款)': 'T2 (Keep)',
  'T2 (普通款)': 'T2 (Standard)',
  '品类筛选': 'Category Filter',
  '搜索末尾品类...': 'Search leaf category...',
  '工艺 (冷粘/注塑)': 'Process (Cement/Molded)',
  '排序规则': 'Sort By',
  '销售站点 / 国家': 'Sales Market / Country',
  '站点:': 'Market:',
  '排序:': 'Sort:',
  '状态:': 'Status:',

  // Allocation & Position tiers / statuses / audit / sort presets
  '已配平': 'Balanced',
  '未配平': 'Unbalanced',
  '无需配平': 'No Balance Needed',
  '已停售': 'Discontinued',
  '默认颜色': 'Default Color',
  '均码': 'One Size',
  '设为默认': 'Set Default',
  '配置变更审计与修改历史': 'Config Audit & Change History',
  '款色确认比例变更历史审计': 'Color Confirmed Ratio Change Audit',
  '近30天动销': '30D Sales',
  '30d动销': '30D Sales',
  '日均销量': 'Daily Avg Sales',
  '当月目标销量': 'Current Month Target',
  '当月目标': 'Current Target',
  '4个月折算目标': '4M Prorated Target',
  '4个月目标': '4M Target',
  '款号代码字典序': 'Style Code A-Z',
  '待存草稿优先': 'Drafts First',
  '草稿优先': 'Drafts First',
  '淘汰款优先': 'Obsolete First',
  '近30天动销降序 (默认)': '30D Sales Desc (Default)',
  '30d动销降序': '30D Sales Desc',
  '近30天动销升序': '30D Sales Asc',
  '30d动销升序': '30D Sales Asc',
  '日均销量降序': 'Daily Avg Sales Desc',
  '日均销量升序': 'Daily Avg Sales Asc',
  '4个月折算目标降序': '4M Prorated Target Desc',
  '4个月目标降序': '4M Target Desc',
  '4个月折算目标升序': '4M Prorated Target Asc',
  '4个月目标升序': '4M Target Asc',
  '当月目标销量降序': 'Current Target Desc',
  '当月目标降序': 'Current Target Desc',
  '当月目标销量升序': 'Current Target Asc',
  '当月目标升序': 'Current Target Asc',
  '款号代码字典序 (A-Z)': 'Style Code (A-Z)',
  '款号代码字典序 (Z-A)': 'Style Code (Z-A)',
  '款号倒序': 'Style Code Desc',
  '未分类': 'Uncategorized',
  '常规品': 'Regular',
  '服饰': 'Apparel',
  '款级商品状态': 'Style Product Status',
  '颜色商品状态': 'Color Product Status',
  'SKU商品状态': 'SKU Product Status',
  '维护页手动修改': 'Manual Edit (Maintenance)',
  '工作台保存目标配置': 'Saved Target Config (Workbench)',
  '目标维护页修改款式定位': 'Edited Style Tier (Target Page)',
  '目标维护页保存款式定位': 'Saved Style Tier (Target Page)',
  'SPU款式定位修改': 'SPU Tier Update',
  '单SKU产品定位修改': 'SKU Status Update',
  '款色产品定位修改': 'Color Status Update',
  '系统自动同步（新品定位）': 'System Auto-Sync (New Arrival Positioning)',
  '审批通过': 'Approved',
  '新品自动定位': 'New-Arrival Auto-Tier',
  '未记录操作者': 'Unrecorded Operator',
  '系统操作人': 'System',
  '匿名用户': 'Anonymous User',
  '当前登录用户': 'Current User',
  '正在核验登录身份': 'Verifying identity',
  '月销百万级核心爆款，保不断货，安全库存建议45–60天': 'Top million-tier hero style; avoid stockouts, safety stock 45-60d',
  '业绩关键款与潜力增长款，安全库存建议30–45天': 'Key revenue driver & growth style; safety stock 30-45d',
  '腰部日常平销款，只需日常关注，安全库存15–30天': 'Steady core style; routine monitoring, safety stock 15-30d',
  '14天观察、28天确认测款期，跑通后升级T1/T0': '14d watch, 28d test window; promote to T1/T0 if proven',
  '赠品配件独立维持安全库存 (保持不低于500~800份)': 'Gift/accessory independent safety stock (keep >= 500-800 units)',
  '低动销/清仓款，不可继续发货，强制触发返单清零并在配比中置0': 'Slow-moving/clearance style; stop shipping, force reorder & ratio to 0',
  '保留参与返单补货与配平': 'Retained for replenishment and ratio balancing',
  '淘汰清仓，返单建议强制清0': 'Obsolete clearance; reorder forced to 0',
  '该站点未引入此颜色或SKU': 'Color or SKU not introduced in this market',
  '正常在售商品': 'Active product on sale',
  '已停止销售与补货': 'Sales and replenishment discontinued',
  '源表记录已作废，跳过': 'Source record voided, skipped',
  '四国下单数量均为空或 0，跳过': '4-country order quantities are empty or 0, skipped',
  '主档暂未建档无法解析中文颜色，待主档同步后自动补齐': 'Master data missing; cannot resolve color yet, pending sync',
  '新加色不改写款式定位、不自动写入返单比例，仅检查颜色保留状态': 'New color does not overwrite style tier or ratio; checks retain status only',

  // Delivery tracking & purchase pool deduction semantics
  '无法计算': 'Unable to calculate',
  '周期不完整': 'Incomplete cycle',
  '未超阈值': 'Within threshold',
  '阈值内': 'Within threshold',
  '未归属工厂': 'Unassigned Factory',
  '未知工厂': 'Unknown Factory',
  '未知款号': 'Unknown Style',
  '未知SKU': 'Unknown SKU',
  '无单号': 'No Order No.',
  '未提供': 'Not Provided',
  '未提供生产状态': 'Production status missing',
  '缺失': 'Missing',
  '日期格式无效': 'Invalid date format',
  '日期不存在': 'Date does not exist',
  '实际日期晚于业务日': 'Actual date exceeds business date',
  '下单日期晚于业务日': 'Order date exceeds business date',
  '结束早于开始': 'End date earlier than start',
  '交期早于下单日': 'Delivery date earlier than order',
  '超期': 'Overdue',
  '未超期': 'On Time',
  '不判断': 'N/A',
  '未知编码': 'Unknown Code',
  '常规返单': 'Regular Reorder',
  '旧款加色下单': 'Existing Style New Color',
  '常规直采': 'Regular Direct Buy',
  '常规加工单': 'Regular OEM Order',
  '有效': 'Valid',
  '无效原值': 'Invalid Raw Value',
  '负数待核': 'Negative (Verify)',
  '未填写': 'Unfilled',
  '未收完': 'Partially Received',
  '正常推进': 'On Track',
  '个': 'pcs',
  'PR单号': 'PR No.',
  'PO单号': 'PO No.',
  '采购源行ID': 'Purchase Source Row ID',
  '待批量FIFO重算': 'Pending batch FIFO recalc',
  '表5A占用': 'T5A Occupied',
  'SKU占用': 'SKU Occupied',
  '其他订单先扣': 'Deducted by prior orders',
  '本单扣占用': 'Order deduction',
  '溢出余量': 'Overflow remainder',
  'TMS差额': 'TMS variance',
  '净待分配=0': 'Net unallocated = 0',
  '保留待核，不默计为0': 'Kept for review (not zeroed)',
  '未匹配（保留原名）': 'Unmatched (raw name kept)',
  '无需求单号(PR)': 'Missing PR No.',
  '单位非双/缺失': 'Unit not pairs / missing',
  '下单/合格/收货/在途待核': 'Order/QC/Receipt/Transit to verify',
  '日期缺失或逻辑异常': 'Missing or inconsistent date',
  '生产状态或齐料冲突': 'Production / kitting status conflict',
  '承诺结束早于承诺开始': 'Promised end earlier than start',
  '实际结束早于实际开始': 'Actual end earlier than start',
  '承诺周期超过阈值': 'Promised lead time exceeds threshold',
  '实际周期超过阈值': 'Actual lead time exceeds threshold',
  '已完结但未填实际结束日期': 'Completed without actual end date',
  '已填实际结束日期但状态未完结': 'Actual end date set while status open',
  '已完结但仍有生产待分配': 'Completed with pending production qty',
  '齐料判断缺失': 'Kitting check missing',
  '合格阶段': 'QC-Passed Pool',
  '在制阶段': 'WIP Pool',

  // Replenishment workflow & molding
  '回填AO决策表': 'Writeback AO Decision',
  '注塑配码清单': 'Molding Size Matrix',
  'SKU汇总': 'SKU Summary',
  '精简调整表': 'Compact Adjustment Sheet',
  'Excel手工二轮上传': 'Manual Round-2 Excel Upload',
  '表格导入新品': 'Sheet Imported New Arrivals',
  '缺成本SKU': 'Missing Cost SKU',
  '目标期': 'Target Window',
  '目标过低': 'Target Too Low',
  '方案 A：仅 P0 断货保底': 'Plan A: P0 Stockout Floor Only',
  '方案 B：P0 + 新加色': 'Plan B: P0 + New Colors',
  '方案 C：P0 + 全部新品': 'Plan C: P0 + All New Styles',
  '等待服务端预算核算结果': 'Awaiting server budget simulation',
  '原冷粘需求按 20 向上取整': 'Original cemented demand rounded up to multiple of 20',
  '二轮人工微调': 'Round-2 Manual Adjustment',
  '拉取多维表数据': 'Pull Bitable Data',
  '计算二轮调整与AO列': 'Compute Round-2 & AO Column',
  '同步生成并上传Excel制品': 'Generate & Upload Excel Artifacts',
  '已同步云端工作表与制品': 'Cloud Sheets & Artifacts Synced',
  '配码范围': 'Molding Scope',
  '模具基数与成组门槛': 'Mold Base & Group Thresholds',
  '并组红线': 'Group Merge Rules',
  '拉码汇总': 'Size Pull Summary',
  '超产调剂': 'Overproduction Rebalance',
  '配码汇总规模': 'Molding Scale Summary',
  '历史拍板特例': 'Legacy Special Rules',
  '仅工艺为「注塑」的 SKU 参与配码；冷粘与待补 SKU 直接按决策量向上取整 20 下单。': 'Only Injection Molding SKUs enter size molding; Cemented & Pending Craft SKUs round up directly to 20.',
  '1 个模位 × 1 轮 = 110 双；每组 10~12 个模位且至少 4 个尺码，按偏差 1.5×Σ欠产 + 1.0×Σ超产 确定性择优（同分优先模位多）。': '1 mold x 1 round = 110 prs; 10-12 molds & >=4 sizes per group; best score by 1.5*under + 1.0*over (ties prefer more molds).',
  '严格先并组后拉码，仅配比规则明确声明「可通用配比」或跨款拉通的颜色可并组，组名全写所有参与颜色。': 'Merge groups strictly before size pull; only explicitly shared-ratio or cross-style colors merge.',
  '本次所有注塑组均已满足 ≥4 码且 ≥10 模门槛，无需额外拉码。': 'All molding groups already satisfy >=4 sizes & >=10 molds; no pull needed.',
  '本次无单码超产 >200 双需调剂记录。': 'No single-size overproduction >200 prs needed rebalancing.',
  'AST-115 强制按注塑配码；AST-116 按规则表规格(40-45码)与工艺正常判定；AST-117-06 补登 2 个模位；AST-118 灰蓝锁定 10 模多轮。': 'AST-115 forces molding; AST-116 follows 40-45 size rule; AST-117-06 adds 2 molds; AST-118 Slate Blue locks 10 molds multi-round.',

  // Config change / export / admin / approvals / color review
  '收集中': 'Collecting',
  '待审批': 'Pending Approval',
  '已生效': 'Applied',
  '已撤回': 'Withdrawn',
  '应用失败': 'Apply Failed',
  '自动动销兜底': 'Auto Sales Fallback',
  '款色码分析汇总表': 'Style-Color-Size Analysis Summary',
  '海外在途明细表': 'Overseas In-Transit Details',
  '采购生产明细表': 'Purchase & Production Details',
  '月度目标维护表': 'Monthly Target Maintenance',
  '款式定位维护表': 'Style Positioning Maintenance',
  '分货比例维护表': 'Allocation Ratio Maintenance',
  '原图 (高清内嵌)': 'Full Image (HD Embedded)',
  '链接图': 'Linked URL',
  '无图 (极速)': 'No Image (Fast)',
  '快速': 'Fast',
  '全款通用': 'Style-wide',
  '款式定位 (全款)': 'Style-wide Tier',
  '无补充备注': 'No description',
  '汇总待分配': 'Summary Unallocated',
  '生产待分配': 'Awaiting Production',
  '多国综合指标与全部在途批次': 'Multi-site composite metrics & all in-transit batches',
  '请填写每月 1 至 31 日，可用逗号分隔多个日期。': 'Enter days of month between 1 and 31, comma-separated.',
  '偏离阈值必须为 1 至 100 的整数百分比。': 'Divergence threshold must be an integer between 1 and 100.',
  '≤3色偏离阈值必须为 1 至 100 的整数百分比。': '<=3 colors divergence threshold must be an integer between 1 and 100.',
  '>3色偏离阈值必须为 1 至 100 的整数百分比。': '>3 colors divergence threshold must be an integer between 1 and 100.',
  '通知标题不能为空，且不能超过 50 字。': 'Notification title cannot be empty and must be <= 50 characters.',
  '通知正文不能为空，且不能超过 4000 字。': 'Notification body cannot be empty and must be <= 4000 characters.',
  '文案变量格式错误，请使用 {{变量名}}。': 'Invalid template variable syntax; use {{varName}}.',

  // Rankings, FCR, SPU, & Decision Alerts
  '预警': 'Alert',
  '预警且需补单': 'Alert · Reorder Needed',
  '健康': 'Healthy',
  '警戒水位': 'Watch Level',
  '积压预警': 'Overstock Alert',
  '未录颜色': 'Unrecorded Color',
  '未录尺码': 'Unrecorded Size',
  '未建档': 'Not Cataloged',
  '无归因': 'No Attribution',
  '旧快照无归因': 'Legacy Snapshot (No Attribution)',
  '配比待复核（暂停自动下单）': 'Ratio pending review (auto-order paused)',
  '印尼冻结 3 款': 'Indonesia Frozen (3 Styles)',
  '计划轨需求大于目标轨，已按 V10 规则自动回落计划轨兜底': 'Plan track exceeds target track; V10 falls back to plan track automatically',
  '印尼站点冻结 3 款（62426 / 62451 / 62472）仅展示不建议补货': 'ID site freezes 3 styles (62426 / 62451 / 62472): display only, no reorder',
  '四国补货快照未就绪，请刷新快照': '4-Country replenishment snapshot not ready; please refresh',
  '越南站点暂不参与四国补货测算': 'Vietnam is currently excluded from 4-country replenishment calculation',
  '数据异常': 'Data Issue',
  '库存风险': 'Stock Risk',
  '补货建议': 'Reorder Suggestion',
  '需下单 (建议下单>0)': 'Order Needed (> 0)',
  '当前缺货·SKU断货': 'Out of Stock · SKU Out',
  '待复核·特殊': 'Review · Hold',
  '正常 (库存充足)': 'Healthy (Sufficient)',
  '未分配款': 'Unassigned Style',
  '近7天无销量': 'No Sales in 7D',
  '表5B出货日=预计出货日期(缺省下单日+40)': 'T5B Ship Date = Est. Ship Date (default Order Date + 40d)',
  '待审核': 'Pending Review',
  '打样中': 'Sampling',
  '未知值': 'Unknown Value',
  '丢单最多': 'Most Lost Sales',
  '断货最早': 'Earliest Stockout',
  '生产量最大': 'Max Production',
  '本地有货': 'In Local Stock',
  '本地无货': 'Out of Local Stock',
  '有在售': 'On Sale',
  '含有整款淘汰': 'Has Obsolete Style',
  '当前已缺货': 'Currently Out of Stock',
  '不断货': 'No Stockout',

  // INVENTORY_FORMULA_NOTES (shared/daily-inventory-fields.ts)
  '计算逻辑：原表 SKU 对应的单位采购': 'Formula: Unit purchase cost from source SKU row',
  '计算逻辑：鞋类生产工艺分类（冷粘 / 注塑）': 'Formula: Footwear manufacturing craft (Cemented / Injection Molding)',
  '计算逻辑：用于计算安全库存的日均销量基础（如近7日/30日销量加权）': 'Formula: Weighted daily sales basis used for safety stock',
  '计算逻辑：昨日各站点实际出库销量之和': 'Formula: Sum of yesterday outbound sales across all markets',
  '计算逻辑：近 90 天各站点销量之和': 'Formula: Sum of 90D sales across all markets',
  '计算逻辑：近 30 天五个站点销量之和': 'Formula: Sum of 30D sales across 5 markets',
  '计算逻辑：近 7 天五个站点销量之和': 'Formula: Sum of 7D sales across 5 markets',
  '计算逻辑：当前 SKU 销量占该款号（SPU）下所有 SKU 总销量的比例': 'Formula: Current SKU sales share of total SPU sales',
  '计算逻辑：销量环比或趋势判断（如上升/平稳/下降）': 'Formula: Short-term sales trend vs. 30D baseline',
  '计算逻辑：五个站点（泰、菲、印尼、马、越）的可用库存合计': 'Formula: Total available stock across TH, PH, ID, MY, and VN',
  '计算逻辑：本地库存 ÷ 近30天销量': 'Formula: Available Stock / 30D Sales',
  '计算逻辑：可用库存消耗完毕的预估日期（按当前日均销售速度推算）': 'Formula: Projected date when available stock runs out at current 7D velocity',
  '计算逻辑：已分配海外在途库存总量（总的海外在途 = tms在途 + 待发货）': 'Formula: Allocated overseas in-transit inventory (TMS transit + planned shipments)',
  '计算逻辑：（可用库存 + 在途库存）消耗完毕的预估日期': 'Formula: Projected date when (Available + In-Transit) stock runs out',
  '计算逻辑：处于生产或在制状态的在途库存': 'Formula: Inventory currently in production / WIP pipeline',
  '计算逻辑：总库存 = 本地库存 + 已分配在途 + 生产在途': 'Formula: Total Stock = Available Stock + Overseas Transit + Production Pool',
  '计算逻辑：总库销比 = 总库存 ÷ 近30天销量': 'Formula: Total Stock-Sales Ratio = Total Stock / 30D Sales',
  '计算逻辑：当前月份设定的该款号销售目标数量': 'Formula: Configured sales target for the current month',
  '计算逻辑：已完成销量相对于月度目标的比例及状态': 'Formula: Actual cumulative sales progress vs. monthly target',
  '计算逻辑：根据当前进度判断月度目标是否能达成': 'Formula: Evaluates monthly target pacing against elapsed month progress',
  '计算逻辑：为恢复至安全库存所需补充的数量': 'Formula: Quantity needed to replenish up to target safety stock',
  '计算逻辑：汇总返单量 = IF(生产在途 + Σ四站缺口 ≥ 0, 0, CEILING(|生产在途 + Σ四站缺口|, 20))': 'Formula: Summary Reorder = IF(Production + Sum(4-Site Gaps) >= 0, 0, CEILING(|Sum|, 20))',
  '计算逻辑：（当前总库存 + 建议下单量）÷ 近30天销量': 'Formula: (Current Total Stock + Suggested Order) / 30D Sales',
  '计算逻辑：（总库存 + 建议下单量）÷ 预估日均销量': 'Formula: (Total Stock + Suggested Order) / Est. Daily Sales',
  '计算逻辑：（总库存 + 建议下单量）÷ 近30天销量': 'Formula: (Total Stock + Suggested Order) / 30D Sales',
};

function translateTokenList(raw: string, map: Record<string, string>): string {
  return raw
    .split(/([/|·、,;；，\s]+)/)
    .map((part) => map[part.trim()] ?? part)
    .join('');
}

function applyDomainPatterns(text: string, allowSegmentSplit = true): string {
  let out = text;

  const sizeRangeCurve = out.match(
    /^8\.17\s*(泰国|菲律宾|印度尼西亚|印尼|马来西亚|马来|越南)(女鞋|男鞋|童鞋|通用)鞋?(标准|偏小码)曲线\s*\(([^)]+)\)$/,
  );
  if (sizeRangeCurve) {
    const country = COUNTRY_EXACT_EN[sizeRangeCurve[1]] ?? sizeRangeCurve[1];
    const category = CATEGORY_TOKEN_EN[sizeRangeCurve[2]] ?? sizeRangeCurve[2];
    const kind = sizeRangeCurve[3] === '偏小码' ? 'Small-Size Curve' : 'Standard Curve';
    const seg = sizeRangeCurve[4].replace(/码/g, '');
    return `8.17 ${country} ${category} ${kind} (${seg})`;
  }

  const countryCatSegment = out.match(
    /^(泰国|菲律宾|印度尼西亚|印尼|马来西亚|马来|越南)(女鞋|男鞋|童鞋|通用)标准码段\s*\(([^)]+)\)$/,
  );
  if (countryCatSegment) {
    const country = COUNTRY_EXACT_EN[countryCatSegment[1]] ?? countryCatSegment[1];
    const category = CATEGORY_TOKEN_EN[countryCatSegment[2]] ?? countryCatSegment[2];
    const seg = countryCatSegment[3].replace(/码/g, '');
    return `${country} ${category} Standard Range (${seg})`;
  }

  const customCurve = out.match(
    /^(泰国|菲律宾|印度尼西亚|印尼|马来西亚|马来|越南|TH|PH|ID|MY|VN)(女鞋|男鞋|童鞋|通用)自定义曲线$/,
  );
  if (customCurve) {
    const country = COUNTRY_EXACT_EN[customCurve[1]] ?? customCurve[1];
    const category = CATEGORY_TOKEN_EN[customCurve[2]] ?? customCurve[2];
    return `${country} ${category} Custom Curve`;
  }

  const spuPlan = out.match(/^([^\s]+)\s+(泰国|菲律宾|印度尼西亚|印尼|马来西亚|越南)\s+月度规划$/);
  if (spuPlan) {
    const country = COUNTRY_EXACT_EN[spuPlan[2]] ?? spuPlan[2];
    return `${spuPlan[1]} ${country} Monthly Plan`;
  }

  const configRule = out.match(/^(.+?)\s*·\s*(.+?)默认口径$/);
  if (configRule) {
    const country = COUNTRY_EXACT_EN[configRule[1]] ?? configRule[1];
    const metric = DOMAIN_EXACT_EN[configRule[2]] ?? configRule[2];
    return `${country} · ${metric} Default`;
  }

  const shipment = out.match(/^(泰国|菲律宾|印度尼西亚|印尼|马来西亚|马来|越南)常规补货发运$/);
  if (shipment) {
    return `${COUNTRY_EXACT_EN[shipment[1]] ?? shipment[1]} Regular Replenishment`;
  }

  const weightedLabel = out.match(/^(.+?)加权日均销量$/);
  if (weightedLabel) {
    const cName = COUNTRY_EXACT_EN[weightedLabel[1]] ?? weightedLabel[1];
    return `${cName} Weighted Daily Avg`;
  }

  const pairsPerDay = out.match(/^([0-9.,]+)\s*双\/天$/);
  if (pairsPerDay) return `${pairsPerDay[1]} prs/day`;

  const lowThreshold = out.match(/^([A-Z0-9-]+)\s*低于安全阈值，建议下单\s*(\d+)\s*双$/);
  if (lowThreshold) {
    return `${lowThreshold[1]} below safety threshold, order ${lowThreshold[2]} prs`;
  }

  const stockoutCounts = out.match(/^(断货|断货预警|是)\s*\((\d+\/\d+)码\)$/);
  if (stockoutCounts) {
    const label = stockoutCounts[1] === '断货预警' ? 'Stockout Risk' : stockoutCounts[1] === '是' ? 'Yes' : 'Stockout';
    return `${label} (${stockoutCounts[2]} sizes)`;
  }

  const warningCount = out.match(/^([^\s()]+)\((\d+)码\)$/);
  if (warningCount) {
    const label = DOMAIN_EXACT_EN[warningCount[1]] ?? warningCount[1];
    return `${label} (${warningCount[2]} sizes)`;
  }

  const sharedGroup = out.match(/^可通用并组\((.+?)\)$/);
  if (sharedGroup) {
    return `Shared Group (${translateTokenList(sharedGroup[1], DOMAIN_EXACT_EN)})`;
  }

  const shoeSize = out.match(/^(\d{2,3}(?:\.\d+)?W?)码$/);
  if (shoeSize) {
    return `Size ${shoeSize[1]}`;
  }

  const sizeSummaryCount = out.match(/^(\d+)\s*码汇总$/);
  if (sizeSummaryCount) {
    return `${sizeSummaryCount[1]} Sizes Summary`;
  }

  const wideFieldHeader = out.match(/^四国补货(泰国|菲律宾|印度尼西亚|印尼|马来西亚|马来|越南)(.+)$/);
  if (wideFieldHeader) {
    const cName = COUNTRY_EXACT_EN[wideFieldHeader[1]] ?? wideFieldHeader[1];
    const suffix = wideFieldHeader[2].trim();
    return `${cName} 4-Site ${DOMAIN_EXACT_EN[suffix] ?? applyDomainPatterns(suffix, false)}`;
  }

  const colorIdSuffix = out.match(/^(COLOR-[A-Za-z0-9-]+-[A-Za-z0-9-]+)_([\u4e00-\u9fff].+)$/);
  if (colorIdSuffix) {
    const colorPart = colorIdSuffix[2].trim();
    return `${colorIdSuffix[1]}_${DOMAIN_EXACT_EN[colorPart] ?? applyDomainPatterns(colorPart, false)}`;
  }

  const workflowFolder = out.match(/^补货工作流-(.+)$/);
  if (workflowFolder) {
    return `Replenishment-${workflowFolder[1]}`;
  }

  const batchTitle = out.match(/^(\d{4}-\d{2}-\d{2})\s*周期补货决策批次$/);
  if (batchTitle) {
    return `${batchTitle[1]} Periodic Replenishment Batch`;
  }

  const syncedMolding = out.match(/^已同步\s*(\d+)\s*条脱敏示教配码规则/);
  if (syncedMolding) {
    return `Synced ${syncedMolding[1]} demo molding rules`;
  }

  const appliedAdj = out.match(/^已应用\s*(\d+)\s*条二轮手工调剂并同步工作流明细$/);
  if (appliedAdj) {
    return `Applied ${appliedAdj[1]} Round-2 manual adjustments & synced details`;
  }

  const blockingMsg = out.match(
    /^存在\s*(\d+)\s*个未解决的 Outbox 维护批次（blocksSnapshot=true），已安全阻断快照发布并保留上一可用版本\s*(.+)。$/,
  );
  if (blockingMsg) {
    return `${blockingMsg[1]} unresolved blocking Outbox batch(es); snapshot publish safely halted on ${blockingMsg[2]}.`;
  }

  const reviewBanner = out.match(/^(.+?)：(\d+)\s*款比例偏差异常（共\s*(\d+)\s*项款色）$/);
  if (reviewBanner) {
    const country = COUNTRY_EXACT_EN[reviewBanner[1]] ?? reviewBanner[1];
    return `${country}: ${reviewBanner[2]} style(s) with ratio divergence (${reviewBanner[3]} style-colors)`;
  }

  const growthTrend = out.match(
    /^五国月度增长率\s+([^·]+?)\s*·\s*(累计指数|当月相对指数)（(.+)）$/,
  );
  if (growthTrend) {
    const kind = growthTrend[2] === '累计指数' ? 'Cumulative Index' : 'Monthly Relative Index';
    return `5-Site Monthly Growth ${growthTrend[1]} · ${kind}`;
  }

  const adminConfigChange = out.match(/^(.+?)\s*配置变更（(\d+)\s*项）$/);
  if (adminConfigChange) {
    const dom = DOMAIN_EXACT_EN[adminConfigChange[1]] ?? adminConfigChange[1];
    return `${dom} Change (${adminConfigChange[2]} items)`;
  }

  const bucketMonth = out.match(/^(\d{1,2})月(初|中|底)$/);
  if (bucketMonth) {
    const part = bucketMonth[2] === '初' ? 'Early' : bucketMonth[2] === '中' ? 'Mid' : 'Late';
    return `${part} M${bucketMonth[1]}`;
  }

  const stockToBucket = out.match(/^若备货到(.+)$/);
  if (stockToBucket) {
    return `Stock To ${applyDomainPatterns(stockToBucket[1])}`;
  }

  const ifBucketAmt = out.match(/^若(.+?)金额$/);
  if (ifBucketAmt) {
    return `Amount (${applyDomainPatterns(ifBucketAmt[1])})`;
  }

  const ratioBucket = out.match(/^(.+?)÷原单量$/);
  if (ratioBucket) {
    return `${applyDomainPatterns(ratioBucket[1])} / Orig`;
  }

  const dryRunPlan = out.match(/^干跑预览完成：发现\s*(\d+)\s*条可拉取目标变更$/);
  if (dryRunPlan) {
    return `Dry-run preview complete: ${dryRunPlan[1]} target update(s) ready to pull`;
  }

  const syncSuccess = out.match(/^云端目标同步成功：已应用\s*(\d+)\s*条月度目标$/);
  if (syncSuccess) {
    return `Cloud target sync succeeded: applied ${syncSuccess[1]} monthly target(s)`;
  }

  const reviewNoticeSummary = out.match(/^(泰国|菲律宾|印度尼西亚|马来西亚|越南)\s+(\d+)款$/);
  if (reviewNoticeSummary) {
    return `${COUNTRY_EXACT_EN[reviewNoticeSummary[1]]} ${reviewNoticeSummary[2]}`;
  }

  const archivedBatch = out.match(/^(RW-\d+-\d+)\s+领导审核版采购审批\s*\(([^)]+)\)$/);
  if (archivedBatch) {
    const metrics = archivedBatch[2].replace(/双/g, 'prs');
    return `${archivedBatch[1]} Executive Procurement Review (${metrics})`;
  }

  const monthHeader = out.match(/^(\d{4})\.(\d{1,2})月$/);
  if (monthHeader) {
    return `${monthHeader[1]}-${monthHeader[2].padStart(2, '0')}`;
  }

  const targetMonthHeader = out.match(/^(\d{1,2})月款号目标$/);
  if (targetMonthHeader) {
    return `M${targetMonthHeader[1]} Style Target`;
  }

  const ratioPendingPct = out.match(/^比例待确认（保留色确认合计\s*([\d.]+)%，暂按确认比例等比归一测算）$/);
  if (ratioPendingPct) {
    return `Ratio Pending (retained sum ${ratioPendingPct[1]}%; normalized proportionally)`;
  }

  const retainedNeed100 = out.match(/^保留色确认合计\s*([\d.]+)%，需为 100%$/);
  if (retainedNeed100) {
    return `Retained confirmed ratios total ${retainedNeed100[1]}%, must equal 100%`;
  }

  const reviewGroupPaused = out.match(/^同款同国颜色或曲线待复核，暂停自动分配（(.+)）$/);
  if (reviewGroupPaused) {
    return `Style/country color or size curve pending review; paused (${translateTokenList(reviewGroupPaused[1], DOMAIN_EXACT_EN)})`;
  }

  const cappedDays = out.match(/^(≥?)([\d.,]+)天$/);
  if (cappedDays) {
    return `${cappedDays[1] ? '>=' : ''}${cappedDays[2]}d`;
  }

  const boardRiskUrgent = out.match(/^立即发货：本地＋在途覆盖([^，]+)，低于紧急线([\d.]+)天/);
  if (boardRiskUrgent) {
    return `Ship Now: local+transit covers ${applyDomainPatterns(boardRiskUrgent[1])} (< ${boardRiskUrgent[2]}d urgent line); check QC-passed stock & ETA.`;
  }

  const boardRiskWarn = out.match(/^安排发货：本地＋在途覆盖([^，]+)，低于发货线([\d.]+)天/);
  if (boardRiskWarn) {
    return `Schedule Dispatch: local+transit covers ${applyDomainPatterns(boardRiskWarn[1])} (< ${boardRiskWarn[2]}d dispatch line); arrange QC-passed stock.`;
  }

  const boardRiskOrderUrgent = out.match(/^加急下单：全链路覆盖([^，]+)，低于([\d.]+)天/);
  if (boardRiskOrderUrgent) {
    return `Urgent Order: full-chain covers ${applyDomainPatterns(boardRiskOrderUrgent[1])} (< ${boardRiskOrderUrgent[2]}d); verify production pool & lead time.`;
  }

  const boardRiskOrderWarn = out.match(/^纳入下单：全链路覆盖([^，]+)，低于全周期([\d.]+)天/);
  if (boardRiskOrderWarn) {
    return `Include in Order: full-chain covers ${applyDomainPatterns(boardRiskOrderWarn[1])} (< ${boardRiskOrderWarn[2]}d full cycle); cover remaining gap.`;
  }

  const boardFirstStockout = out.match(/^跟进缺码：(.+?)首次断货/);
  if (boardFirstStockout) {
    return `Size Stockout Watch: first out ${boardFirstStockout[1]}; verify size mix & incoming shipments.`;
  }

  const boardFarStockout = out.match(/^(\S+)预计断货，超过30天，仅提示跟踪$/);
  if (boardFarStockout) {
    return `Projected out ${boardFarStockout[1]} (>30d, info only).`;
  }

  const underprodPlan = out.match(/^(.+?)（补欠产）$/);
  if (underprodPlan) {
    return `${underprodPlan[1]} (Make-up)`;
  }

  // New-product auto-positioning dynamic skip reasons
  const autoFlowSkip = out.match(/^流转状态为「([^」]*)」，未达「([^」]*)」，暂不触发$/);
  if (autoFlowSkip) {
    const s1 = DOMAIN_EXACT_EN[autoFlowSkip[1]] ?? applyDomainPatterns(autoFlowSkip[1], false);
    const s2 = DOMAIN_EXACT_EN[autoFlowSkip[2]] ?? applyDomainPatterns(autoFlowSkip[2], false);
    return `Flow status "${s1}" has not reached "${s2}", skipped`;
  }
  const autoStylePos = out.match(/^该款在(.+?)已有款式定位「([^」]*)」，保持不变$/);
  if (autoStylePos) {
    return `Style already has tier "${DOMAIN_EXACT_EN[autoStylePos[2]] ?? applyDomainPatterns(autoStylePos[2], false)}" in ${COUNTRY_EXACT_EN[autoStylePos[1]] ?? autoStylePos[1]}; unchanged`;
  }
  const autoColorPos = out.match(/^该款色在(.+?)已有产品定位「([^」]*)」，保持不变$/);
  if (autoColorPos) {
    return `Style-color already has status "${DOMAIN_EXACT_EN[autoColorPos[2]] ?? applyDomainPatterns(autoColorPos[2], false)}" in ${COUNTRY_EXACT_EN[autoColorPos[1]] ?? autoColorPos[1]}; unchanged`;
  }
  const autoRatioExist = out.match(/^该款在(.+?)已存在人工确认比例，绝不覆盖$/);
  if (autoRatioExist) {
    return `Manual confirmed ratio exists in ${COUNTRY_EXACT_EN[autoRatioExist[1]] ?? autoRatioExist[1]}; preserved`;
  }
  const autoNewColorPos = out.match(/^新加色在(.+?)已有产品定位「([^」]*)」，保持不变$/);
  if (autoNewColorPos) {
    return `New color already has status "${DOMAIN_EXACT_EN[autoNewColorPos[2]] ?? applyDomainPatterns(autoNewColorPos[2], false)}" in ${COUNTRY_EXACT_EN[autoNewColorPos[1]] ?? autoNewColorPos[1]}; unchanged`;
  }

  // Color review template unknown variables
  const unknownVars = out.match(/^不支持的文案变量：(.+)$/);
  if (unknownVars) {
    return `Unsupported template variable(s): ${unknownVars[1].replace(/、/g, ', ')}`;
  }

  // Workflow validateDecisionRows messages
  const wfInvalidAction = out.match(/^(\S+)（([^）]+)）「确认」列值「([^」]*)」无效，请选用标准下拉选项$/);
  if (wfInvalidAction) {
    return `${wfInvalidAction[1]} (${COUNTRY_EXACT_EN[wfInvalidAction[2]] ?? wfInvalidAction[2]}) invalid Confirm action "${DOMAIN_EXACT_EN[wfInvalidAction[3]] ?? applyDomainPatterns(wfInvalidAction[3], false)}"; pick a standard option`;
  }
  const wfMissingConfirm = out.match(/^(\S+)（([^）]+)）建议下单\s*(\d+)\s*双但尚未填写「确认」列$/);
  if (wfMissingConfirm) {
    return `${wfMissingConfirm[1]} (${COUNTRY_EXACT_EN[wfMissingConfirm[2]] ?? wfMissingConfirm[2]}) has suggested order ${wfMissingConfirm[3]} prs without a Confirm selection`;
  }
  const wfInvalidCustom = out.match(/^(\S+)（([^）]+)）选择「⭐自填」但自填数量无效或 ≤ 0$/);
  if (wfInvalidCustom) {
    return `${wfInvalidCustom[1]} (${COUNTRY_EXACT_EN[wfInvalidCustom[2]] ?? wfInvalidCustom[2]}) picked Custom Qty with invalid or <= 0 qty`;
  }
  const wfUnexpectedCustom = out.match(/^(\S+)（([^）]+)）确认为「([^」]*)」却填写了自填数量\s*(\d+)$/);
  if (wfUnexpectedCustom) {
    return `${wfUnexpectedCustom[1]} (${COUNTRY_EXACT_EN[wfUnexpectedCustom[2]] ?? wfUnexpectedCustom[2]}) confirmed as "${DOMAIN_EXACT_EN[wfUnexpectedCustom[3]] ?? applyDomainPatterns(wfUnexpectedCustom[3], false)}" but has custom qty ${wfUnexpectedCustom[4]}`;
  }
  const wfUnappliedRemark = out.match(/^(\S+)（([^）]+)）备注包含\s*(\d+)\s*条补码指令尚未应用$/);
  if (wfUnappliedRemark) {
    return `${wfUnappliedRemark[1]} (${COUNTRY_EXACT_EN[wfUnappliedRemark[2]] ?? wfUnappliedRemark[2]}) has ${wfUnappliedRemark[3]} unapplied size directive(s) in Remark`;
  }
  const wfNotMultiple20 = out.match(/^(\S+)（([^）]+)）最终下单量\s*(\d+)\s*不是 20 的倍数$/);
  if (wfNotMultiple20) {
    return `${wfNotMultiple20[1]} (${COUNTRY_EXACT_EN[wfNotMultiple20[2]] ?? wfNotMultiple20[2]}) final qty ${wfNotMultiple20[3]} is not a multiple of 20`;
  }
  const wfCrossCountryConflict = out.match(/^(\S+)\s*跨国家存在不同确认决策（(.+)）$/);
  if (wfCrossCountryConflict) {
    return `${wfCrossCountryConflict[1]} has conflicting Confirm choices across sites (${applyDomainPatterns(wfCrossCountryConflict[2])})`;
  }

  // Delivery tracking & purchase pool deduction dynamic patterns
  const dtMissingPr = out.match(/^(.+?)（无需求单号）$/);
  if (dtMissingPr) return `${dtMissingPr[1]} (No PR)`;
  const dtUnassigned = out.match(/^未归属明细（(.+?)，无需求单号\/采购单号）$/);
  if (dtUnassigned) return `Unassigned Detail (${dtUnassigned[1]}, no PR/PO)`;
  const dtCycleOver = out.match(/^超阈值\s*([\d.]+)天$/);
  if (dtCycleOver) return `Over +${dtCycleOver[1]}d`;
  const ppPriorPhases = out.match(/^(?:合格阶段\s*([^/]+))?(?:\s*\/\s*)?(?:在制阶段\s*(.+))?$/);
  if (ppPriorPhases && (out.includes('合格阶段') || out.includes('在制阶段'))) {
    const parts: string[] = [];
    if (ppPriorPhases[1]) parts.push(`QC-Passed ${ppPriorPhases[1].trim()}`);
    if (ppPriorPhases[2]) parts.push(`WIP ${ppPriorPhases[2].trim()}`);
    return parts.join(' / ');
  }

  // Four-country wide fields dynamic steps & formulas
  const wideFormulaSteps = out.match(/^(泰国|菲律宾|印度尼西亚|印尼|马来西亚|马来)当前真实日均\s*(.+?)\s*双\/天$/);
  if (wideFormulaSteps) {
    return `${COUNTRY_EXACT_EN[wideFormulaSteps[1]]} real daily sales avg ${wideFormulaSteps[2]} prs/day`;
  }
  const wideTargetShareOk = out.match(/^(泰国|菲律宾|印度尼西亚|印尼|马来西亚|马来)目标份额\s*(.+)$/);
  if (wideTargetShareOk) {
    if (wideTargetShareOk[2].startsWith('待确认')) {
      return `${COUNTRY_EXACT_EN[wideTargetShareOk[1]]} target share pending; auto-allocation paused`;
    }
    return `${COUNTRY_EXACT_EN[wideTargetShareOk[1]]} target share ${wideTargetShareOk[2]}`;
  }
  const widePkgStatus = out.match(/^(泰国|菲律宾|印度尼西亚|印尼|马来西亚|马来)当前定性【([^】]+)】$/);
  if (widePkgStatus) {
    return `${COUNTRY_EXACT_EN[widePkgStatus[1]]} current status [${DOMAIN_EXACT_EN[widePkgStatus[2]] ?? widePkgStatus[2]}]`;
  }
  const wideFirstOut = out.match(/^(泰国|菲律宾|印度尼西亚|印尼|马来西亚|马来)首次缺货日\s*(.+)$/);
  if (wideFirstOut) return `${COUNTRY_EXACT_EN[wideFirstOut[1]]} first stockout ${wideFirstOut[2]}`;
  const wideNoOut = out.match(/^(泰国|菲律宾|印度尼西亚|印尼|马来西亚|马来)推演窗口内不会断货$/);
  if (wideNoOut) return `${COUNTRY_EXACT_EN[wideNoOut[1]]} no stockout within horizon`;
  const wideLostSales = out.match(/^(泰国|菲律宾|印度尼西亚|印尼|马来西亚|马来)当前损失销量\s*(.+?)\s*双$/);
  if (wideLostSales) return `${COUNTRY_EXACT_EN[wideLostSales[1]]} lost sales ${wideLostSales[2]} prs`;
  const wideStockoutDays = out.match(/^(泰国|菲律宾|印度尼西亚|印尼|马来西亚|马来)当前缺货\s*(.+?)\s*天$/);
  if (wideStockoutDays) return `${COUNTRY_EXACT_EN[wideStockoutDays[1]]} stockout ${wideStockoutDays[2]}d`;
  const wideNotReady = out.match(/^(泰国|菲律宾|印度尼西亚|印尼|马来西亚|马来)四国补货快照未就绪或缺少计算状态（(.+?)），该字段暂无结果$/);
  if (wideNotReady) {
    return `${COUNTRY_EXACT_EN[wideNotReady[1]]} 4-country snapshot not ready (${DOMAIN_EXACT_EN[wideNotReady[2]] ?? wideNotReady[2]}); no result`;
  }

  // Fallback compound sentence/clause split on Chinese semicolons / enumeration commas
  if (allowSegmentSplit && /[\u4e00-\u9fff]/.test(out) && /[；、]/.test(out)) {
    const parts = out.split(/([；、])/);
    if (parts.length > 1) {
      out = parts
        .map((seg) => {
          if (seg === '；') return '; ';
          if (seg === '、') return ', ';
          const s = seg.trim();
          if (!s) return seg;
          return DOMAIN_EXACT_EN[s] ?? applyDomainPatterns(s, false);
        })
        .join('');
    }
  }

  // Fallback token replacements for semi-structured phrases containing known terms
  if (/[\u4e00-\u9fff]/.test(out)) {
    out = out
      .replace(/\(30日销量\/30\)\*0\.6 \+ \(7日销量\/7\)\*0\.4/g, '(30D Sales/30)*0.6 + (7D Sales/7)*0.4')
      .replace(/（已按月度30D自动延续至\s*([^）]+)）/g, ' (auto-extended by 30D to $1)')
      .replace(/(\d+)\s*个?颜色?\s*[·•]\s*(\d+)\s*个?\s*SKU/g, '$1 colors · $2 SKUs')
      .replace(/(\d+)\s*色\s*[·•]\s*(\d+)\s*码/g, '$1 colors · $2 sizes')
      .replace(/四站综合建议下单|四国建议下单/g, '4-Site Suggested Order')
      .replace(/生产在途/g, 'Production Pool')
      .replace(/海外在途/g, 'Overseas Transit')
      .replace(/可用库存/g, 'Available Stock')
      .replace(/本地库存/g, 'Local Stock')
      .replace(/分到生产/g, 'Allocated Prod')
      .replace(/采购生产/g, 'Purchase Pool')
      .replace(/共享余池/g, 'Shared Pool')
      .replace(/建议下单总量|建议下单量|建议下单/g, 'Suggested Order')
      .replace(/紧急发货/g, 'Urgent Dispatch')
      .replace(/发货预警/g, 'Dispatch Alert')
      .replace(/紧急补货/g, 'Urgent Reorder')
      .replace(/补货预警/g, 'Reorder Alert')
      .replace(/SKU断货/g, 'SKU Stockout')
      .replace(/加权日均销量/g, 'Weighted Daily Sales')
      .replace(/真实日均/g, 'Real Daily Avg')
      .replace(/近90天日均|90天日均/g, '90D Daily Avg')
      .replace(/近30天销量|30天销量|30日销量/g, '30D Sales')
      .replace(/近7天日均销量/g, '7D Daily Avg Sales')
      .replace(/近7天销量|7天销量|7日销量/g, '7D Sales')
      .replace(/总库销比/g, 'Total Stock-Sales Ratio')
      .replace(/可用库销比/g, 'Avail Stock-Sales Ratio')
      .replace(/总库存/g, 'Total Stock')
      .replace(/安全库存/g, 'Safety Stock')
      .replace(/目标判断/g, 'Target Pacing')
      .replace(/月度目标/g, 'Monthly Target')
      .replace(/发货覆盖天数|发货覆盖/g, 'Dispatch Coverage')
      .replace(/全供给覆盖天数|全供给覆盖/g, 'Full Coverage')
      .replace(/全周期/g, 'Full Cycle')
      .replace(/预测分货/g, 'Predicted Alloc')
      .replace(/首次缺货日|首次断货/g, 'First Stockout')
      .replace(/损失销量/g, 'Lost Sales')
      .replace(/缺货天数/g, 'Stockout Days')
      .replace(/目标份额/g, 'Target Share')
      .replace(/计算逻辑：/g, 'Formula: ')
      .replace(/泰国/g, 'Thailand')
      .replace(/菲律宾/g, 'Philippines')
      .replace(/印度尼西亚|印尼/g, 'Indonesia')
      .replace(/马来西亚|马来/g, 'Malaysia')
      .replace(/越南/g, 'Vietnam');

    const mapped = translateTokenList(out, DOMAIN_EXACT_EN);
    if (mapped !== out) out = mapped;
  }

  return out;
}

/**
 * Translate dynamic backend/shared domain text into active locale.
 */
export function translateDomainText(
  text: string | null | undefined,
  locale: AppLocale = getActiveLocale(),
): string {
  if (!text) return '';
  if (locale === 'zh-CN') return text;
  const trimmed = text.trim();
  const exact = DOMAIN_EXACT_EN[trimmed];
  if (exact) return exact;
  return applyDomainPatterns(trimmed);
}

/**
 * Shorthand domain translator bound to current locale unless overridden.
 */
export function td(text: string | null | undefined, locale?: AppLocale): string {
  return translateDomainText(text, locale);
}

/**
 * Translate a country scope code or country display label.
 */
export function translateCountryScope(
  value: string | null | undefined,
  locale: AppLocale = getActiveLocale(),
  compact = false,
): string {
  if (!value) return '';
  if (locale === 'zh-CN') return value;
  const key = value.trim();
  if (compact) {
    return COUNTRY_COMPACT_EN[key] ?? COUNTRY_EXACT_EN[key] ?? td(key, locale);
  }
  return COUNTRY_EXACT_EN[key] ?? COUNTRY_COMPACT_EN[key] ?? td(key, locale);
}

/**
 * Translate access role titles to active locale.
 */
export function translateRoleLabel(
  value: string | null | undefined,
  locale: AppLocale = getActiveLocale(),
): string {
  if (!value) return '';
  if (locale === 'zh-CN') return value;
  return ROLE_EN[value.trim()] ?? td(value, locale);
}

/**
 * Replace `{key}` placeholders in a template string cleanly.
 */
export function formatTemplate(template: string, vars?: LocaleTemplateVars): string {
  if (!vars) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) => {
    const val = vars[key];
    return val === undefined || val === null ? match : String(val);
  });
}
