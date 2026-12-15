export type SourceKey = 'table1' | 'table2' | 'table4' | 'table5a' | 'table5b';
export type SourceCell = string | number | null;
export const SOURCE_FIELDS: Readonly<Record<SourceKey, readonly (readonly [string, string, ('url' | 'day' | 'number')?])[]>>;
export const SOURCE_KEYS: readonly SourceKey[];
export const SOURCE_SYNC_LOCK: number;
export const PG_DIRECT_LOCK: number;
export const WRITING_STAMP_ISO: string;
export function toBitableDateMs(value: unknown): number | null;
export function sourceRecordContent(key: SourceKey, fields: Record<string, unknown>, side: 'base' | 'mirror'): SourceCell[];
export function sourceBatchFingerprint(
  results: readonly { key: string; signature: string; batch: string | undefined; receiptId?: string }[],
  allowMixedBatches?: boolean,
): string | null;
export function sourceContentHash(records: Iterable<readonly [string, readonly SourceCell[]]>): string;
export function matchesSourceContentHash(
  key: SourceKey, records: readonly (readonly [string, readonly SourceCell[]])[], expectedHash: string,
): boolean;
