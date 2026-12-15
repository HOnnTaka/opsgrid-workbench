import type { StyleColorLocationUpdateItem } from '@shared/api.interface';
import type { StylePositionDiffItem } from './style-position-service';

/** 差异清单只提交实际修改的国家和字段，避免夹带其它国家的显示值。 */
export function buildStylePositionUpdates(diffs: StylePositionDiffItem[], batchRemark: string): StyleColorLocationUpdateItem[] {
  return diffs.map((diff) => {
    const isSpu = diff.type === 'spu';
    const isSku = diff.type === 'sku';
    const update: StyleColorLocationUpdateItem = {
      id: isSku ? diff.id : undefined,
      sku: isSku ? diff.sku ?? null : undefined,
      spu: diff.spu,
      color: isSpu ? null : diff.color,
      type: diff.type,
      oldPositions: {},
      remark: batchRemark || (isSpu ? 'SPU款式定位修改' : isSku ? '单SKU产品定位修改' : '款色产品定位修改'),
    };
    if (diff.productStatus?.changed) {
      update.productStatus = diff.productStatus.current;
      update.oldProductStatus = diff.productStatus.old;
    }
    for (const country of ['thailand', 'philippines', 'indonesia', 'malaysia', 'vietnam'] as const) {
      const entry = diff[country];
      if (!entry?.changed) continue;
      const field = `${country}${isSpu ? 'Spu' : 'Sku'}` as const;
      update[field] = entry.current;
      update.oldPositions![field] = entry.old;
    }
    return update;
  });
}
