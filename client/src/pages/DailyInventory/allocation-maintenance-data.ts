import {
  ALLOCATION_COUNTRIES,
  COUNTRY_NAME_TO_SCOPE,
  fetchColorRatios,
  fetchCountrySizeCurves,
  type MaintainedColorRatio,
} from './allocation-config-service';
import { fetchStyleLocationRows } from './style-position-service';
import { matchGlobalFilter, type GlobalFilterState } from '@/components/business-ui/GlobalFilterPopover';
import type { StyleColorLocationDto } from '@shared/api.interface';
import type { CountrySizeCurvePreset, DecisionCountryName } from '@shared/daily-inventory-v2';
import { matchesRetainedProductPosition } from '@shared/daily-inventory-fields';
import { buildStylePositionResolver } from '@shared/style-position-resolver';
import type { CountryScope, Item } from './types';

export type AllocationMaintenanceData = {
  curves: CountrySizeCurvePreset[];
  colors: MaintainedColorRatio[];
  positions: StyleColorLocationDto[];
};

export function buildAllocationProductStatusResolver(positions: readonly StyleColorLocationDto[]) {
  const resolvePosition = buildStylePositionResolver(positions.map((row) => ({
    appSku: row.sku,
    styleCode: row.newProductModel || row.spu,
    color: row.color,
    productStatus: row.productStatus,
  })));
  return (sku: string | null, spu: unknown, color: unknown) => {
    const status = resolvePosition(sku, spu, color)?.productStatus;
    return typeof status === 'string' ? status.trim() : null;
  };
}

function allocationSkuKey(item: Item): string {
  return String(item.cells.skuCode || item.cells.sku || item.id || '').trim();
}

/** 只看保留仅裁剪展示；全款比例、配平和保存仍基于完整款组。 */
export function filterAllocationMaintenanceItems(
  items: Item[] | undefined,
  resolveProductStatus: ReturnType<typeof buildAllocationProductStatusResolver>,
  filter: GlobalFilterState,
  countryScope: CountryScope,
): Item[] {
  const displayIndependentFilter = filter.onlyActiveSku ? { ...filter, onlyActiveSku: false } : filter;
  return (items ?? []).flatMap((item) => {
    const { cells } = item;
    const sku = allocationSkuKey(item);
    const spu = cells.appSpu || cells.spu || sku.split('-')[0];
    const productStatus = resolveProductStatus(sku, spu, cells.color || cells.colorName);
    const current = productStatus === cells.productStatus ? item : { ...item, cells: { ...cells, productStatus } };
    return matchGlobalFilter(current, displayIndependentFilter, countryScope) ? [current] : [];
  });
}

export function buildRetainedAllocationSkusByCountry(items: readonly Item[] | undefined) {
  const retained = new Map<DecisionCountryName, ReadonlySet<string>>();
  for (const country of ALLOCATION_COUNTRIES) {
    const skus = new Set<string>();
    for (const item of items ?? []) {
      if (!matchesRetainedProductPosition(item.cells, COUNTRY_NAME_TO_SCOPE[country])) continue;
      const key = allocationSkuKey(item);
      if (key) skus.add(key);
    }
    retained.set(country, skus);
  }
  return retained;
}

export function visibleAllocationSkus<T extends { sku: string }>(skus: T[], retained: ReadonlySet<string> | undefined): T[] {
  return retained ? skus.filter(({ sku }) => retained.has(sku)) : skus;
}

/** 曲线、确认值、定位全部就绪后再安装，避免中途派生货盘。 */
export async function loadAllocationMaintenanceData(): Promise<AllocationMaintenanceData> {
  const [curves, colors, positions] = await Promise.all([
    fetchCountrySizeCurves(undefined, true),
    fetchColorRatios(),
    fetchStyleLocationRows(),
  ]);
  return { curves, colors, positions };
}
