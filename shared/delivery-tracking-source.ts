import type { Item } from './api.interface';
import type { Table5APurchaseSummaryItem } from './daily-inventory-v3-assembler';
import {
  applyDeliveryTrackingFifoDeduction,
  fromTable5BPurchaseDetailItem,
  normalizeDeliveryTrackingRow,
  type Table5BPurchaseDetailCompatItem,
} from './delivery-tracking-semantics';
import {
  hasExplicitRawQty,
  PURCHASE_POOL_DEDUCTION_RULE_VERSION,
} from './purchase-pool-deduction';

export const DELIVERY_TRACKING_PROJECTION_RULE_VERSION =
  `dt-v1:deduction-v${PURCHASE_POOL_DEDUCTION_RULE_VERSION}`;

type SkuMaster = {
  styleNo: string;
  colorName: string;
  sizeName: string;
  imageUrl: string;
  category: string;
  reorderType: string;
  firstOrderDate: string;
};

function inferPurchaseType(detail: Table5BPurchaseDetailCompatItem, master?: SkuMaster): string {
  if (detail.purchaseTypeRaw) return detail.purchaseTypeRaw;
  if (master?.category.includes('赠品')) return '部件-赠品采购单';
  if (master?.category.includes('配件')) return '部件-配件采购单';
  if (/[首新]/.test(master?.reorderType ?? '')) return '成品-新款加工单';
  if (/翻|返|老|常规|加色/.test(master?.reorderType ?? '')) return '成品-常规加工单';
  if (master?.reorderType.includes('直采')) return '直采-成品采购单';
  if (master?.firstOrderDate && detail.orderDate) {
    const days = (Date.parse(`${detail.orderDate}T00:00:00Z`) -
      Date.parse(`${master.firstOrderDate}T00:00:00Z`)) / 86400000;
    return days <= 60 ? '成品-新款加工单' : '成品-常规加工单';
  }
  const style = String(master?.styleNo || detail.styleNo || '').toUpperCase();
  return style.includes('AST-12') ? '成品-新款加工单' : '成品-常规加工单';
}

function parseSkuMasterFromSheetItem(item: Item): { skuCode: string; master: SkuMaster } | null {
  const cells = item.cells || {};
  const skuCode = String(cells.skuCode || item.id || '').trim().toUpperCase();
  if (!skuCode) return null;
  return {
    skuCode,
    master: {
      styleNo: String(cells.spuCode || cells.appSpu || cells.styleNo || '').trim(),
      colorName: String(cells.color || cells.colorName || '').trim(),
      sizeName: String(cells.size || cells.sizeName || '').trim(),
      imageUrl: String(cells.image || cells.colorImage || cells.skuImage || cells.imageUrl || cells.spuImageUrl || '').trim(),
      category: String(cells.category || '').trim(),
      reorderType: String(cells.appReorderTypePmcCategory || cells.craftPmc || '').trim(),
      firstOrderDate: String(cells.firstOrderDate || '').trim(),
    },
  };
}

function recordSheetImage(
  styleImages: Record<string, string>,
  colorImages: Record<string, string>,
  style?: string | null,
  color?: string | null,
  styleImage?: string | null,
  colorImage?: string | null,
): void {
  const cleanStyle = String(style ?? '').trim();
  if (!cleanStyle) return;
  const cleanStyleImg = String(styleImage ?? '').trim();
  if (cleanStyleImg) {
    styleImages[cleanStyle] ??= cleanStyleImg;
    styleImages[cleanStyle.toUpperCase()] ??= cleanStyleImg;
  }
  const cleanColor = String(color ?? '').trim();
  const cleanColorImg = String(colorImage ?? '').trim();
  if (cleanColor && cleanColorImg) {
    colorImages[`${cleanStyle}::${cleanColor}`] ??= cleanColorImg;
    colorImages[`${cleanStyle.toUpperCase()}::${cleanColor}`] ??= cleanColorImg;
  }
}

export function extractDeliveryTrackingSheetImages(allSheetItems?: readonly Item[] | null): {
  styleImages: Record<string, string>;
  colorImages: Record<string, string>;
} {
  const styleImages: Record<string, string> = Object.create(null);
  const colorImages: Record<string, string> = Object.create(null);
  for (const item of allSheetItems ?? []) {
    const parsed = parseSkuMasterFromSheetItem(item);
    if (!parsed) continue;
    recordSheetImage(
      styleImages,
      colorImages,
      parsed.master.styleNo,
      parsed.master.colorName,
      parsed.master.imageUrl,
      parsed.master.imageUrl,
    );
  }
  return { styleImages, colorImages };
}

export function buildDeliveryTrackingFromTable5B(input: {
  purchaseDetails: readonly Table5BPurchaseDetailCompatItem[];
  allSheetItems?: readonly Item[] | null;
  purchaseSummary?: readonly Table5APurchaseSummaryItem[] | null;
  today: string;
}) {
  const skuMasterMap = new Map<string, SkuMaster>();
  const styleImages: Record<string, string> = Object.create(null);
  const colorImages: Record<string, string> = Object.create(null);

  for (const item of input.allSheetItems ?? []) {
    const parsed = parseSkuMasterFromSheetItem(item);
    if (!parsed) continue;
    skuMasterMap.set(parsed.skuCode, parsed.master);
    recordSheetImage(
      styleImages,
      colorImages,
      parsed.master.styleNo,
      parsed.master.colorName,
      parsed.master.imageUrl,
      parsed.master.imageUrl,
    );
  }

  const rows = input.purchaseDetails.map((detail, index) => {
    const master = skuMasterMap.get(String(detail.sku || '').trim().toUpperCase());
    const passedQty = [detail.passedQtyRaw, detail.passedInspectionQtyRaw, detail.preDeductedPassed]
      .find(hasExplicitRawQty) ?? null;
    const inTransitQty = [detail.inTransitQtyRaw, detail.preDeductedInTransit, detail.inTransitQty]
      .find(hasExplicitRawQty) ?? null;
    const enriched: Table5BPurchaseDetailCompatItem = {
      ...detail,
      styleNo: detail.styleNo ?? (master?.styleNo || null),
      colorName: detail.colorName ?? (master?.colorName || null),
      sizeName: detail.sizeName ?? (master?.sizeName || null),
      spuImageUrl: detail.spuImageUrl ?? (master?.imageUrl || null),
      colorImageUrl: detail.colorImageUrl ?? (master?.imageUrl || null),
      purchaseTypeRaw: inferPurchaseType(detail, master),
      purchaseQtyRaw: hasExplicitRawQty(detail.purchaseQtyRaw) ? detail.purchaseQtyRaw : null,
      passedQtyRaw: passedQty,
      passedInspectionQtyRaw: passedQty,
      receivedQtyRaw: hasExplicitRawQty(detail.receivedQtyRaw) ? detail.receivedQtyRaw : null,
      inTransitQtyRaw: inTransitQty,
      actualEndDateRaw: detail.actualEndDateRaw ?? detail.actualShipmentDate ?? detail.actualShipmentTime ??
        (detail.status === '已完结' ? detail.estimatedShipmentDate ?? detail.orderDate ?? null : null),
    };
    recordSheetImage(styleImages, colorImages, enriched.styleNo, enriched.colorName, enriched.spuImageUrl, enriched.colorImageUrl);
    return normalizeDeliveryTrackingRow(fromTable5BPurchaseDetailItem(enriched, index), input.today, { skipFifo: true });
  });

  return { rows: applyDeliveryTrackingFifoDeduction(rows, input.purchaseSummary), styleImages, colorImages };
}

export type BuildLiveDeliveryTrackingResult = ReturnType<typeof buildDeliveryTrackingFromTable5B>;

export type DeliveryTrackingSnapshotProjection = BuildLiveDeliveryTrackingResult & {
  version: string;
  snapshotDate: string | null;
  purchaseSummary: Table5APurchaseSummaryItem[];
  ruleVersion?: string;
};
