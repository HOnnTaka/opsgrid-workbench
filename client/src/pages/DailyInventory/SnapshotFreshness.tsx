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
  const hasDegraded = degradedSources.length > 0;
  const rows = [
    { label: '业务数据期', value: snapshotDate },
    {
      label: '多维表快照时间',
      value: formatDataSyncTime(
        freshness?.sourceSnapshotAt || freshness?.snapshotDate,
      ),
    },
    {
      label: '源数据同步时间',
      value: formatDataSyncTime(freshness?.latestSourceSyncAt),
    },
    {
      label: '看板计算时间',
      value: formatDataSyncTime(freshness?.generatedAt),
    },
  ];

  return (
    <div className="snapshot-freshness-popover-inner">
      <div className="snapshot-freshness-popover__header">
        <span className="snapshot-freshness-popover__title">
          <Clock size={13} aria-hidden="true" />
          <span>数据时间与快照详情</span>
        </span>
        <div className="snapshot-freshness-popover__header-actions">
          <span
            className={`snapshot-freshness-popover__status ${
              hasDegraded ? 'is-degraded' : 'is-synced'
            }`}
          >
            {hasDegraded ? '部分降级' : '已同步'}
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
              <span>{checkingUpdate ? '检查中…' : '检查更新'}</span>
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
            <span>部分数据源沿用历史批次</span>
          </div>
          <ul>
            {degradedSources.map((source) => (
              <li key={`${source.name}-${source.dataDate}`}>
                {source.name}：{source.dataDate}
              </li>
            ))}
          </ul>
          <p>其余数据源为最新批次；滞后来源完成同步后会自动补齐。</p>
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
              <span className="snapshot-freshness-bitable-title">库销数据多维表</span>
              <span className="snapshot-freshness-bitable-sub">前往在线多维表格查看底层数据</span>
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
            aria-label={`业务数据期 ${snapshotDate}${clock ? `，数据时间 ${clock}` : ''}${
              degradedSources.length > 0 ? '；存在数据源沿用历史批次' : ''
            }，悬浮或点击查看详情与多维表链接`}
            aria-expanded={open}
            onMouseEnter={openByHover}
            onMouseLeave={scheduleHoverClose}
            onClick={handleTriggerClick}
          >
            <Clock size={12} className="snapshot-freshness-icon" aria-hidden="true" />
            <span className="snapshot-freshness-label">数据时间</span>
            <strong className="snapshot-freshness-value">{value}</strong>
            {degradedSources.length > 0 && (
              <span className="snapshot-degraded-badge" role="status">
                <AlertTriangle size={11} aria-hidden="true" />
                降级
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
