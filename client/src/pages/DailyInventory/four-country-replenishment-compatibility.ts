import type { DailyInventorySnapshot, SnapshotManifest } from '@shared/api.interface';
import { FOUR_COUNTRY_REPLENISHMENT_SNAPSHOT_CONTRACT_VERSION } from '@shared/replenishment-v9';

const LEGACY_REPLENISHMENT_CONTRACT_VERSION = 'q8-board-v1';
const LEGACY_REPLENISHMENT_PROJECTIONS = ['q8-board-projection-v1', 'q8-board-projection-v2'] as const;
export const SUPPORTED_FOUR_COUNTRY_CONTRACT_VERSIONS = [
  FOUR_COUNTRY_REPLENISHMENT_SNAPSHOT_CONTRACT_VERSION,
  'four-country-replenishment-v2',
  LEGACY_REPLENISHMENT_CONTRACT_VERSION,
] as const;

export type FourCountryReplenishmentPayload = NonNullable<
  DailyInventorySnapshot['fourCountryReplenishment']
>;

export type ReplenishmentManifest = Pick<
  SnapshotManifest,
  'version' | 'snapshotDate' | 'fourCountryReplenishmentCalculationVersion'
>;
type ArchivedReplenishment = Omit<FourCountryReplenishmentPayload, 'contractVersion' | 'board'> & {
  contractVersion: typeof LEGACY_REPLENISHMENT_CONTRACT_VERSION;
  board?: Omit<NonNullable<FourCountryReplenishmentPayload['board']>, 'projectionVersion'> & {
    projectionVersion: (typeof LEGACY_REPLENISHMENT_PROJECTIONS)[number];
  };
};
export type StoredReplenishment = FourCountryReplenishmentPayload | ArchivedReplenishment;

/** 改名前的 IndexedDB 整包使用相同的快照缓存键，补货正文仍在 q8。 */
export function getEmbeddedReplenishment(snapshot: {
  fourCountryReplenishment?: StoredReplenishment;
  q8?: ArchivedReplenishment;
}) {
  return snapshot.fourCountryReplenishment ?? snapshot.q8;
}

/**
 * 校验 `fourCountryReplenishment` 投影契约、版本号与快照业务日期是否与当前激活快照严格匹配。
 */
export function isCompatibleFourCountryReplenishment(
  candidate: unknown,
  manifest: ReplenishmentManifest,
): candidate is StoredReplenishment {
  if (!candidate || typeof candidate !== 'object') return false;
  const normalized = candidate as StoredReplenishment;
  const calculation = manifest.fourCountryReplenishmentCalculationVersion;
  if (calculation && normalized.status === 'failed') return false;
  if (normalized.contractVersion === LEGACY_REPLENISHMENT_CONTRACT_VERSION) {
    if (normalized.board != null && !LEGACY_REPLENISHMENT_PROJECTIONS.includes(normalized.board.projectionVersion)) {
      return false;
    }
    if (calculation && (
      typeof normalized.ruleVersion !== 'string' || !normalized.ruleVersion.endsWith(`:${calculation}`)
    )) return false;
  }
  const validContract = (SUPPORTED_FOUR_COUNTRY_CONTRACT_VERSIONS as readonly string[]).includes(
    normalized.contractVersion,
  );
  return (
    validContract &&
    normalized.version === manifest.version &&
    normalized.baseDate === manifest.snapshotDate &&
    Array.isArray(normalized.rows) &&
    Array.isArray(normalized.orderDates)
  );
}

/** 核对清单后仅转换 V9 展示契约名。沿用原始规则和轨迹，归档与缓存保留原文。 */
export function decodeReplenishment(
  stored: unknown,
  manifest: ReplenishmentManifest,
): FourCountryReplenishmentPayload | undefined {
  if (!isCompatibleFourCountryReplenishment(stored, manifest)) return undefined;
  if (stored.contractVersion !== LEGACY_REPLENISHMENT_CONTRACT_VERSION) return stored;
  return {
    ...stored,
    contractVersion: 'four-country-replenishment-v2',
    board: stored.board && {
      ...stored.board,
      projectionVersion: 'four-country-replenishment-projection-v3',
    },
  };
}
