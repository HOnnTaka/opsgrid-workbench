import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import type {
  InventoryConfigChange,
  InventoryConfigChangeDomain,
  InventoryConfigChangeNode,
  InventoryConfigChangeSummary,
  SubmitInventoryConfigChangeInput,
  SubmitInventoryConfigChangeResult,
} from '@shared/api.interface';

/**
 * 三个维护页的权限提示与变更申请只读视图共用文案。
 */
export const CONFIG_CHANGE_DOMAIN_LABELS: Record<
  InventoryConfigChangeDomain,
  string
> = {
  target: '目标维护',
  'style-location': '定位维护',
  allocation: '比例维护',
  'size-curve': '尺码曲线维护',
};

export const CONFIG_CHANGE_STATUS_LABELS: Record<
  InventoryConfigChangeSummary['status'],
  string
> = {
  collecting: '收集中',
  pending: '待审批',
  applied: '已生效',
  rejected: '已驳回',
  withdrawn: '已撤回',
  failed: '应用失败',
};

export type ConfigChangeDiffLine = {
  label: string;
  before: string;
  after: string;
};

export type ConfigChangeNodeView = {
  key: string;
  title: string;
  lines: ConfigChangeDiffLine[];
  historical?: boolean;
};

const COUNTRY_COLUMNS: ReadonlyArray<readonly [string, string]> = [
  ['thailand', '泰国'],
  ['philippines', '菲律宾'],
  ['indonesia', '印尼'],
  ['malaysia', '马来'],
  ['vietnam', '越南'],
];

const SHANGHAI_OFFSET_MS = 8 * 3600 * 1000;

/** 将服务端或本地 ISO 时间戳统一格式化为东八区 YYYY-MM-DD HH:mm:ss */
export function formatAuditTimestamp(value: string | null | undefined): string {
  if (!value) return '-';
  const trimmed = String(value).trim();
  if (!trimmed) return '-';
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const normalized = hasTz ? trimmed : `${trimmed.replace(' ', 'T')}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) {
    return trimmed.replace('T', ' ').slice(0, 19);
  }
  return new Date(date.getTime() + SHANGHAI_OFFSET_MS)
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19);
}

export function formatShanghaiDate(date = new Date()): string {
  return new Date(date.getTime() + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
}

function text(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  return String(value);
}

export function formatConfigChangeRatio(value: unknown, precision = 2): string {
  if (value === null || value === undefined || value === '') return '自动动销兜底';
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return text(value);
  return `${(numeric * 100).toFixed(precision).replace(/(\.\d{2}\d*?)0+$/, '$1')}%`;
}

/**
 * 把不同维护页的变更条目归一为「标题 + 变更行」结构，用于提交前与审批后的明细核对。
 */
export function describeConfigChangeNode(
  domain: InventoryConfigChangeDomain,
  node: InventoryConfigChangeNode,
): ConfigChangeNodeView {
  if (domain === 'target') {
    const item = node as {
      spu?: string;
      country?: string;
      month?: string;
      targetSales?: number | null;
      oldTargetSales?: number | null;
    };
    const key = `${item.spu || ''}|${item.country || ''}|${item.month || ''}`;
    return {
      key,
      title: `${text(item.spu)} · ${text(item.country)} · ${text(item.month)}`,
      lines: [
        {
          label: '月度目标销量',
          before: text(item.oldTargetSales),
          after: text(item.targetSales),
        },
      ],
    };
  }

  if (domain === 'style-location') {
    const item = node as Record<string, unknown> & {
      spu?: string;
      color?: string | null;
      sku?: string | null;
      type?: 'spu' | 'color' | 'sku';
      oldPositions?: Record<string, unknown> | null;
    };
    const oldPositions = item.oldPositions || {};
    const fieldSuffix = item.type === 'spu' ? 'Spu' : item.type === 'color' || item.type === 'sku' ? 'Sku' : '';
    const pickPos = (source: Record<string, unknown>, field: string) => {
      if (fieldSuffix && source[`${field}${fieldSuffix}`] !== undefined) {
        return source[`${field}${fieldSuffix}`];
      }
      if (source[field] !== undefined) return source[field];
      return source[`${field}Sku`] ?? source[`${field}Spu`];
    };
    const lines: ConfigChangeDiffLine[] = COUNTRY_COLUMNS.flatMap(
      ([field, label]) => {
        const after = pickPos(item, field);
        if (after === undefined) return [];
        const before = pickPos(oldPositions, field);
        if (text(before) === text(after)) return [];
        return [{ label, before: text(before), after: text(after) }];
      },
    );
    const suffix = item.sku || item.color || '';
    return {
      key: `${item.spu || ''}|${item.color || ''}|${item.sku || ''}`,
      title: suffix ? `${text(item.spu)} / ${suffix}` : text(item.spu),
      lines: lines.length
        ? lines
        : COUNTRY_COLUMNS.map(([field, label]) => ({
            label,
            before: text(pickPos(oldPositions, field)),
            after: text(pickPos(item, field)),
          })),
    };
  }

  if (domain === 'allocation' && 'confirmedRatio' in node) {
    return {
      key: JSON.stringify([node.country, node.spu, node.color]),
      title: `${node.spu} / ${node.color} · ${node.country}`,
      lines: [{ label: '款色确认比例', before: node.oldConfirmedRatio == null ? '未确认' : formatConfigChangeRatio(node.oldConfirmedRatio, 4), after: node.confirmedRatio == null ? '未确认' : formatConfigChangeRatio(node.confirmedRatio, 4) }],
    };
  }

  const item = node as {
    skuCode?: string;
    spu?: string | null;
    country?: string;
    ratio?: number | null;
    oldRatio?: number | null;
  };
  return {
    key: `${item.skuCode || ''}|${item.country || ''}`,
    title: `${text(item.skuCode)} · ${text(item.country)}`,
    historical: domain === 'allocation' && Boolean(item.skuCode),
    lines: [
      {
        label: '人工覆盖比例',
        before: formatConfigChangeRatio(item.oldRatio),
        after: formatConfigChangeRatio(item.ratio),
      },
    ],
  };
}

/** 单次请求体安全上限：框架默认 1MB，定位维护单条约 650 字节，取 400 条与既有分片口径一致 */
export const CONFIG_CHANGE_SUBMIT_CHUNK_SIZE = 400;

/**
 * 提交配置变更：管理员直接生效，运营生成待审批单等待管理员复核。
 * 传入 chunkSize 时分片上传（收集态 → 追加分片 → 生成审批单），
 * 保证大批量定位变更不会触发请求体上限，且最终仍是一张审批单。
 */
export async function submitInventoryConfigChange(
  input: SubmitInventoryConfigChangeInput,
  options: { chunkSize?: number } = {},
): Promise<SubmitInventoryConfigChangeResult> {
  const chunkSize = options.chunkSize ?? 0;
  const updates = input.updates as InventoryConfigChangeNode[];
  if (chunkSize <= 0 || updates.length <= chunkSize) {
    const response = await axiosForBackend.post<SubmitInventoryConfigChangeResult>(
      '/api/inventory-config-changes',
      input,
    );
    return response.data;
  }

  const chunks: InventoryConfigChangeNode[][] = [];
  for (let index = 0; index < updates.length; index += chunkSize) {
    chunks.push(updates.slice(index, index + chunkSize));
  }

  const [firstChunk, ...restChunks] = chunks;
  const created = await axiosForBackend.post<SubmitInventoryConfigChangeResult>(
    '/api/inventory-config-changes',
    { ...input, updates: firstChunk, staged: true } as SubmitInventoryConfigChangeInput,
  );
  if (created.data.mode !== 'collecting') {
    throw new Error('当前角色为直接生效，未按分片提交，请减少单次变更条目数后重试。');
  }

  let change = created.data.change;
  for (const chunk of restChunks) {
    const response = await axiosForBackend.patch<InventoryConfigChange>(
      `/api/inventory-config-changes/${change.id}`,
      { updates: chunk },
    );
    change = response.data;
  }

  const submitted = await axiosForBackend.post<SubmitInventoryConfigChangeResult>(
    `/api/inventory-config-changes/${change.id}/submit`,
  );
  return submitted.data;
}

export async function fetchInventoryConfigChanges(
  domain: InventoryConfigChangeDomain,
  limit = 20,
): Promise<InventoryConfigChangeSummary[]> {
  const response = await axiosForBackend.get<InventoryConfigChangeSummary[]>(
    '/api/inventory-config-changes',
    { params: { domain, limit } },
  );
  if (!Array.isArray(response.data)) throw new Error('服务端变更记录响应格式无效');
  return response.data;
}

export async function fetchInventoryConfigChangeDetail(
  id: string,
): Promise<InventoryConfigChange> {
  const response = await axiosForBackend.get<InventoryConfigChange>(
    `/api/inventory-config-changes/${encodeURIComponent(id)}`,
  );
  return response.data;
}
