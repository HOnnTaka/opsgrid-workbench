import { colorAllocationKey, deriveSkuAllocations, indexColorAllocations } from '@shared/color-size-allocation';
import { tStatic, tdStatic } from '@/i18n';
import type { CountrySizeCurvePreset, DecisionRowV2 } from '@shared/daily-inventory-v2';
import type { Item } from './types';
import { ALLOCATION_COUNTRIES, buildSpuAllocationGroups, fetchColorRatios, type MaintainedColorRatio } from './allocation-config-service';
import { createMaintenanceTemplateResolver } from './allocation-maintenance';

export async function readMaintenanceAllocationOverrides(items: Item[], curves: CountrySizeCurvePreset[], decisions?: ReadonlyMap<string, DecisionRowV2> | Record<string, DecisionRowV2>): Promise<Record<string, { ratio: number; remark: string }>> {
  const colors = await fetchColorRatios();
  return buildMaintenanceAllocationOverrides(items, curves, colors, decisions);
}

export function buildMaintenanceAllocationOverrides(items: Item[], curves: CountrySizeCurvePreset[], colors: MaintainedColorRatio[], decisions?: ReadonlyMap<string, DecisionRowV2> | Record<string, DecisionRowV2>): Record<string, { ratio: number; remark: string }> {
  const match = createMaintenanceTemplateResolver(curves);
  const colorRecords = indexColorAllocations(colors);
  const overrides: Record<string, { ratio: number; remark: string }> = {};
  for (const country of ALLOCATION_COUNTRIES) {
    const groups = buildSpuAllocationGroups(items, country, {}, {}, decisions);
    for (const group of groups) {
      for (const color of new Set(group.skus.map((sku) => sku.color))) {
        const skus = group.skus.filter((sku) => sku.color === color);
        const record = colorRecords.get(colorAllocationKey(country, group.spu, color));
        const sizes = skus.filter((sku) => !sku.isObsolete).map((sku) => sku.size);
        const template = match(country, group.category, null, sizes);
        const preview = deriveSkuAllocations(skus, record?.confirmedRatio, template);
        for (const sku of preview) {
          const remark = record?.confirmedRatio == null
            ? tStatic('维护值未确认；此处仅为编辑预览', 'Maintained ratio unconfirmed; edit preview only')
            : (sku.reviewReason
              ? tdStatic(sku.reviewReason)
              : tStatic('数据库最新维护值的编辑预览，正式结果仍使用当前快照', 'Edit preview from latest DB ratio; active snapshot remains unchanged'));
          overrides[`${sku.sku}|${country}`] = { ratio: sku.skuRatio, remark };
        }
      }
    }
  }
  return overrides;
}
