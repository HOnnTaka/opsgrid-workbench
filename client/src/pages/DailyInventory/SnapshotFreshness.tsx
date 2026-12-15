import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  Clock,
  ExternalLink,
  RefreshCw,
  Table2,
} from 'lucide-react';
import { UniversalLink } from '@/platform-kit/components/UniversalLink';
import type { DataFreshness, DegradedSource } from '@shared/api.interface';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { formatDataSyncTime } from './types';
import { useLocale } from '@/i18n';

export const DAILY_INVENTORY_BITABLE_URL =
  'https://example.invalid/opsgrid/sources/daily-inventory';

const HOVER_CLOSE_DELAY_MS = 160;

type SnapshotFreshnessProps = {
  freshness?: DataFreshness | null;
  fallbackSnapshotDate?: string | null;
  checkingUpdate?: boolean;
  onCheckUpdate?: () => Promise<void> | void;
  className?: string;
};

type SnapshotFreshnessPopoverBodyProps = {
  snapshotDate: string;
  freshness?: DataFreshness | null;
  degradedSources: DegradedSource[];
  checkingUpdate?: boolean;
  onCheckUpdate?: () => Promise<void> | void;
  onNavigate?: () => void;
};

/** 只取时分（HH:mm），用于「业务数据期 + 数据时间」的单一日期展示 */
const formatClock = (value?: string | null): string => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
};

export function SnapshotFreshnessPopoverBody({
  snapshotDate,
  freshness,
  degradedSources,
  checkingUpdate,
  onCheckUpdate,
  onNavigate,
}: SnapshotFreshnessPopoverBodyProps) {
  const { t, td } = useLocale();
  const hasDegraded = degradedSources.length > 0;
  const rows = [
    { label: t('业务数据期', 'Data Date'), value: snapshotDate },
    {
      label: t('多维表快照时间', 'Source Snapshot'),
      value: formatDataSyncTime(
        freshness?.sourceSnapshotAt || freshness?.snapshotDate,
      ),
    },
    {
      label: t('源数据同步时间', 'Latest Source Sync'),
      value: formatDataSyncTime(freshness?.latestSourceSyncAt),
    },
    {
      label: t('看板计算时间', 'Calculated At'),
      value: formatDataSyncTime(freshness?.generatedAt),
    },
  ];

  return (
    <div className="snapshot-freshness-popover-inner">
      <div className="snapshot-freshness-popover__header">
        <span className="snapshot-freshness-popover__title">
          <Clock size={13} aria-hidden="true" />
          <span>{t('数据时间与快照详情', 'Data Freshness & Snapshot')}</span>
        </span>
        <div className="snapshot-freshness-popover__header-actions">
          <span
            className={`snapshot-freshness-popover__status ${
              hasDegraded ? 'is-degraded' : 'is-synced'
            }`}
          >
            {hasDegraded ? t('部分降级', 'Degraded') : t('已同步', 'Synced')}
          </span>
          {onCheckUpdate && (
            <button
              type="button"
              className="snapshot-freshness-check-btn"
              disabled={checkingUpdate}
              onClick={() => void onCheckUpdate()}
            >
              <RefreshCw
                size={11}
                className={checkingUpdate ? 'animate-spin' : undefined}
                aria-hidden="true"
              />
              <span>{checkingUpdate ? t('检查中…', 'Checking…') : t('检查更新', 'Check Update')}</span>
            </button>
          )}
        </div>
      </div>

      <dl className="snapshot-freshness-popover__rows">
        {rows.map((row) => (
          <div key={row.label} className="snapshot-freshness-popover__row">
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>

      {hasDegraded && (
        <div className="snapshot-freshness-popover__degraded" role="status">
          <div className="snapshot-freshness-popover__degraded-title">
            <AlertTriangle size={12} aria-hidden="true" />
            <span>{t('部分数据源沿用历史批次', 'Some sources using fallback batch')}</span>
          </div>
          <ul>
            {degradedSources.map((source) => (
              <li key={`${source.name}-${source.dataDate}`}>
                {td(source.name)}：{source.dataDate}
              </li>
            ))}
          </ul>
          <p>
            {t(
              '其余数据源为最新批次；滞后来源完成同步后会自动补齐。',
              'Other sources are current; delayed feeds will backfill automatically.',
            )}
          </p>
        </div>
      )}

      <div className="snapshot-freshness-popover__footer">
        <UniversalLink
          to={DAILY_INVENTORY_BITABLE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="snapshot-freshness-bitable-link"
          onClick={onNavigate}
        >
          <span className="snapshot-freshness-bitable-left">
            <Table2 size={14} className="snapshot-freshness-bitable-icon" aria-hidden="true" />
            <span className="snapshot-freshness-bitable-text">
              <span className="snapshot-freshness-bitable-title">{t('库销数据多维表', 'Source Data Sheet')}</span>
              <span className="snapshot-freshness-bitable-sub">{t('前往在线多维表格查看底层数据', 'Open source tables in online sheet')}</span>
            </span>
          </span>
          <ExternalLink size={13} className="snapshot-freshness-bitable-ext" aria-hidden="true" />
        </UniversalLink>
      </div>
    </div>
  );
}

export function SnapshotFreshness({
  freshness,
  fallbackSnapshotDate,
  checkingUpdate,
  onCheckUpdate,
  className,
}: SnapshotFreshnessProps) {
  const { t, tf } = useLocale();
  const snapshotDate = freshness?.snapshotDate || fallbackSnapshotDate || '—';
  const clock = formatClock(freshness?.sourceSnapshotAt || freshness?.generatedAt);
  const value = clock ? `${snapshotDate} ${clock}` : snapshotDate;
  const degradedSources = freshness?.degradedSources || [];

  const [hoverOpen, setHoverOpen] = useState(false);
  const [clickPinned, setClickPinned] = useState(false);
  const open = hoverOpen || clickPinned;

  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const ignoreNextOpenChangeRef = useRef(false);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const openByHover = useCallback(() => {
    clearCloseTimer();
    setHoverOpen(true);
  }, [clearCloseTimer]);

  const scheduleHoverClose = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = setTimeout(() => {
      setHoverOpen(false);
    }, HOVER_CLOSE_DELAY_MS);
  }, [clearCloseTimer]);

  const closeAll = useCallback(() => {
    clearCloseTimer();
    setHoverOpen(false);
    setClickPinned(false);
  }, [clearCloseTimer]);

  useEffect(() => {
    return () => clearCloseTimer();
  }, [clearCloseTimer]);

  const handleTriggerClick = useCallback(() => {
    ignoreNextOpenChangeRef.current = true;
    queueMicrotask(() => {
      ignoreNextOpenChangeRef.current = false;
    });
    if (clickPinned) {
      closeAll();
    } else {
      clearCloseTimer();
      setClickPinned(true);
    }
  }, [clearCloseTimer, clickPinned, closeAll]);

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (ignoreNextOpenChangeRef.current) {
        ignoreNextOpenChangeRef.current = false;
        return;
      }
      if (!nextOpen) {
        closeAll();
      }
    },
    [closeAll],
  );

  return (
    <div className={['snapshot-freshness', className].filter(Boolean).join(' ')}>
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger asChild>
          <button
            ref={triggerRef}
            type="button"
            className={[
              'snapshot-freshness-trigger',
              open ? 'is-open' : '',
              degradedSources.length > 0 ? 'is-degraded' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            aria-label={tf(
              '业务数据期 {date}{clock}{degraded}，悬浮或点击查看详情与多维表链接',
              'Data date {date}{clock}{degraded}, hover or click for details',
              {
                date: snapshotDate,
                clock: clock ? t(`，数据时间 ${clock}`, `, synced ${clock}`) : '',
                degraded: degradedSources.length > 0 ? t('；存在数据源沿用历史批次', '; fallback batch active') : '',
              },
            )}
            aria-expanded={open}
            onMouseEnter={openByHover}
            onMouseLeave={scheduleHoverClose}
            onClick={handleTriggerClick}
          >
            <Clock size={12} className="snapshot-freshness-icon" aria-hidden="true" />
            <span className="snapshot-freshness-label">{t('数据时间', 'Snapshot')}</span>
            <strong className="snapshot-freshness-value">{value}</strong>
            {degradedSources.length > 0 && (
              <span className="snapshot-degraded-badge" role="status">
                <AlertTriangle size={11} aria-hidden="true" />
                {t('降级', 'Degraded')}
              </span>
            )}
            <ChevronDown
              size={12}
              className={`snapshot-freshness-chevron ${open ? 'is-rotated' : ''}`}
              aria-hidden="true"
            />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          side="bottom"
          sideOffset={8}
          collisionPadding={12}
          className="snapshot-freshness-popover frosted-popover"
          onMouseEnter={openByHover}
          onMouseLeave={scheduleHoverClose}
          onOpenAutoFocus={(event) => {
            if (!clickPinned) {
              event.preventDefault();
            }
          }}
          onEscapeKeyDown={closeAll}
          onPointerDownOutside={(event) => {
            if (
              triggerRef.current &&
              triggerRef.current.contains(event.target as Node)
            ) {
              event.preventDefault();
              return;
            }
            closeAll();
          }}
        >
          <SnapshotFreshnessPopoverBody
            snapshotDate={snapshotDate}
            freshness={freshness}
            degradedSources={degradedSources}
            checkingUpdate={checkingUpdate}
            onCheckUpdate={onCheckUpdate}
            onNavigate={closeAll}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

export default SnapshotFreshness;
