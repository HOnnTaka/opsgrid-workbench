const { createHash } = require('node:crypto');

const SOURCE_SYNC_LOCK = 1870689304;
const PG_DIRECT_LOCK = 1870689305;
const SOURCE_KEYS = Object.freeze(['table1', 'table2', 'table4', 'table5a', 'table5b']);
const WRITING_STAMP_ISO = '2000-01-01T00:00:00.000Z';
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

// Base 字段、数据库镜像列及其跨两端的比较类型。备注由人工维护，不参与表 1 的同步回执。
const SOURCE_FIELDS = {
  table1: [
    ['SKU(主键)', 'appSkuPrimaryKey'], ['款号(SPU)', 'styleNoSpu'], ['图片', 'image', 'url'],
    ['颜色', 'color'], ['尺码', 'size'], ['品类', 'category'], ['工艺（PMC分类）', 'processPmcCategory'],
    ['成本(元)', 'costYuan', 'number'], ['首次下单日期', 'firstOrderDate', 'day'], ['启用状态', 'enableStatus'],
  ],
  table2: [
    ['SKU', 'appSku'], ['国家', 'country'], ['款号(SPU)', 'styleNoSpu'],
    ['海外本地库存', 'overseasLocalInventory', 'number'], ['昨日销量', 'salesYesterday', 'number'],
    ['近7天销量', 'salesLast7d', 'number'], ['近30天销量', 'salesLast30d', 'number'],
    ['近90天销量', 'salesLast90d', 'number'], ['近30天客单价', 'priceLast30d', 'number'],
  ],
  table4: [
    ['单号', 'appOrderNo'], ['柜号', 'containerNo'], ['SKU', 'sku'], ['款号', 'styleNo'],
    ['国家(站点)', 'countrySite'], ['发货方式', 'shipmentMethod'], ['发货时间', 'shipmentTime', 'day'],
    ['装柜时间', 'containerLoadTime', 'day'], ['出运', 'shipment', 'day'], ['到站|港时间', 'arrivalPortTime', 'day'],
    ['预计到货时间', 'estimatedArrivalTime', 'day'], ['实际到货时间', 'actualArrivalTime', 'day'],
    ['已计划发货', 'plannedShipmentQty', 'number'], ['tms在途', 'tmsInTransit', 'number'],
    ['接收数', 'receivedQty', 'number'],
    ['货代物流状态', 'forwarderTrackingStatus'], ['物流备注', 'logisticsRemark'],
  ],
  table5a: [
    ['SKU', 'appSku'], ['款号', 'styleNo'], ['生产中', 'inProduction', 'number'],
    ['扣减前PMC在途数', 'pmcInTransitBeforeDeduction', 'number'], ['占用库存', 'occupiedInventory', 'number'],
    ['合格待分配数', 'qualifiedToAllocate', 'number'], ['生产待分配数', 'productionToAllocate', 'number'],
  ],
  table5b: [
    ['采购单号', 'purchaseOrderNo'], ['需求单号', 'requirementNo'], ['SKU', 'sku'], ['款号', 'styleNo'],
    ['供应商（工厂名称）', 'supplierFactoryName'], ['下单日期', 'orderDate', 'day'],
    ['需求日期（运营|计划需求货期）', 'requirementDatePlan', 'day'],
    ['预计出货日期', 'estimatedArrivalTime', 'day'], ['实际出货日期', 'actualArrivalTime', 'day'],
    ['状态', 'appStatus'], ['逾期判断', 'overdueJudgment'], ['本周生产进度反馈', 'weeklyProductionProgressFeedback'],
    ['事件记录', 'eventRecord'], ['扣减前PMC在途数', 'preDeductionPmcInTransitCount', 'number'],
    ['采购数量', 'purchaseQty', 'number'], ['扣减前PMC合格数', 'preDeductionPmcPassedCount', 'number'],
    ['收货数量', 'receivedQty', 'number'], ['采购类型', 'purchaseType'], ['齐料情况', 'materialStatus'],
  ],
};

function flatText(value, preferLink) {
  if (value == null) return '';
  if (Array.isArray(value)) return value.map((part) => flatText(part, preferLink)).join('');
  if (typeof value === 'object') {
    const field = preferLink ? value.link ?? value.url ?? value.text ?? value.name ?? value.value
      : value.text ?? value.name ?? value.value ?? value.link;
    if (field === undefined) throw new Error('来源字段返回未知对象');
    return flatText(field, preferLink);
  }
  return String(value);
}

function toBitableDateMs(raw) {
  if (raw instanceof Date) {
    const timestamp = raw.getTime();
    return Number.isFinite(timestamp) ? timestamp : null;
  }
  let text;
  try {
    text = flatText(raw, false).trim();
  } catch {
    return null;
  }
  if (/^-?\d{1,16}$/.test(text)) {
    // v1 使用毫秒，历史文本可能存储 Unix 秒。
    const timestamp = Number(text) * (/^-?\d{9,10}$/.test(text) ? 1000 : 1);
    return Number.isFinite(new Date(timestamp).getTime()) ? timestamp : null;
  }
  const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?(Z|[+-]\d{2}(?::?\d{2})?)?)?$/.exec(text);
  if (!match) return null;

  const [, y, m, d, hh = '0', mm = '0', ss = '0', fraction = '', zone] = match;
  const local = Date.UTC(+y, +m - 1, +d, +hh, +mm, +ss, Number(fraction.padEnd(3, '0').slice(0, 3)));
  const date = new Date(local);
  if (date.getUTCFullYear() !== +y || date.getUTCMonth() !== +m - 1 || date.getUTCDate() !== +d ||
      +hh >= 24 || +mm >= 60 || +ss >= 60) return null;

  if (!zone) return local - SHANGHAI_OFFSET_MS;
  if (zone === 'Z') return local;
  const zoneHours = Number(zone.slice(1, 3));
  const zoneMinutes = zone.length === 3 ? 0 : Number(zone.slice(-2));
  if (zoneHours >= 24 || zoneMinutes >= 60) return null;
  const offset = (zoneHours * 60 + zoneMinutes) * 60_000;
  return zone[0] === '+' ? local - offset : local + offset;
}

function canonicalValue(raw, kind) {
  if (raw == null) return null;
  if (kind === 'day' && raw instanceof Date) raw = String(raw.getTime());
  const value = flatText(raw, kind === 'url').trim();
  if (!value) return null;
  if (kind === 'number') {
    const number = Number(value);
    if (!Number.isFinite(number)) throw new Error('来源数字字段格式无效');
    return number;
  }
  if (kind === 'day') {
    const timestamp = toBitableDateMs(value);
    if (timestamp === null) throw new Error('来源日期字段格式无效');
    return new Date(timestamp + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
  }
  return kind === 'url' ? (/^\[[^\]]*\]\((https?:\/\/[^)]+)\)$/.exec(value)?.[1] ?? value) : value;
}

function sourceRecordContent(key, fields, side) {
  return SOURCE_FIELDS[key].map(([base, mirror, kind]) => canonicalValue(fields[side === 'base' ? base : mirror], kind));
}

// 保持调用方的来源顺序，保证同步诊断与线上快照采用相同指纹。
function sourceBatchFingerprint(results, allowMixedBatches = false) {
  const batches = new Set(results.map(result => result.receiptId ?? result.batch).filter(Boolean));
  if (!batches.size || (!allowMixedBatches && batches.size !== 1)) return null;
  return createHash('sha256').update(JSON.stringify(results)).digest('hex');
}

function sourceContentHash(records) {
  const ordered = [...records].sort(([left], [right]) => (left < right ? -1 : Number(left > right)));
  return createHash('sha256').update(JSON.stringify(ordered)).digest('hex');
}

const table4ReceivedIndex = SOURCE_FIELDS.table4.findIndex(([field]) => field === '接收数');

function matchesSourceContentHash(key, records, expectedHash) {
  if (sourceContentHash(records) === expectedHash) return true;

  // 旧版表4回执签名覆盖其余全部字段。镜像中的新字段为空时，可以按旧版字段顺序复核。
  if (key !== 'table4' || records.some(([, cells]) => cells[table4ReceivedIndex] !== null)) {
    return false;
  }
  const legacyRecords = records.map(([id, cells]) => [
    id,
    cells.filter((_, index) => index !== table4ReceivedIndex),
  ]);
  return sourceContentHash(legacyRecords) === expectedHash;
}

module.exports = {
  SOURCE_FIELDS, SOURCE_KEYS, SOURCE_SYNC_LOCK, PG_DIRECT_LOCK, WRITING_STAMP_ISO, toBitableDateMs,
  sourceRecordContent, sourceContentHash, matchesSourceContentHash, sourceBatchFingerprint,
};
