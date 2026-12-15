import { memo, useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import {
  Check,
  CircleAlert,
  Copy,
  ExternalLink,
  Lock,
  Package,
  Table2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  COUNTRY_DISPLAY_NAME,
  type WorkflowBitableTableLinkDto,
  type WorkflowCountryCode,
  type WorkflowCraftType,
  type WorkflowExcelImageMode,
} from '@shared/replenishment-workflow';
import { tStatic, useLocale } from '@/i18n';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { SpuCardImage } from '../SpuCardImage';
import { UniversalLink } from '@/platform-kit/components/UniversalLink';

export const WorkflowCountryBadge = memo(function WorkflowCountryBadge({
  countryCode,
  showChinese = false,
}: {
  countryCode: WorkflowCountryCode | string;
  showChinese?: boolean;
}) {
  const { tc } = useLocale();
  const code = String(countryCode || '').toUpperCase();
  const modifier =
    code === 'PH' || code === 'ID' || code === 'TH' || code === 'MY'
      ? code.toLowerCase()
      : 'neutral';
  const chineseName =
    code in COUNTRY_DISPLAY_NAME
      ? COUNTRY_DISPLAY_NAME[code as WorkflowCountryCode]
      : code;
  const displayName = tc(chineseName);

  return (
    <span
      className={`rw-country-badge rw-country-badge--${modifier}`}
      title={displayName}
    >
      {code}
      {showChinese ? ` ${displayName}` : ''}
    </span>
  );
});

export const WorkflowCraftBadge = memo(function WorkflowCraftBadge({
  craftType,
}: {
  craftType: WorkflowCraftType | string;
}) {
  const { td } = useLocale();
  const text = String(craftType || '待补');
  const modifier =
    text === '注塑' ? 'molding' : text === '冷粘' ? 'cold' : 'pending';
  return (
    <span className={`rw-craft-badge rw-craft-badge--${modifier}`}>
      {td(text)}
    </span>
  );
});

export const WorkflowUrgencyBadge = memo(function WorkflowUrgencyBadge({
  urgency,
}: {
  urgency: number;
}) {
  const { t, tf } = useLocale();
  const safeVal = Number.isFinite(urgency) ? Math.max(1, Math.round(urgency)) : 999;
  const level =
    safeVal <= 1
      ? 'critical'
      : safeVal <= 5
        ? 'high'
        : safeVal <= 15
          ? 'medium'
          : 'low';
  const label = safeVal >= 999 ? t('常规', 'Regular') : `#${safeVal}`;

  return (
    <span
      className={`rw-urgency-badge rw-urgency-badge--${level} font-mono`}
      title={
        safeVal >= 999
          ? t('常规补货款', 'Regular replenishment style')
          : tf(
              '款级紧急顺位：第 {rank} 位（按断货空白天数降序、最小覆盖天数升序）',
              'Style urgency rank #{rank} (by stockout gap days desc, min coverage days asc)',
              { rank: safeVal },
            )
      }
    >
      {label}
    </span>
  );
});

export interface WorkflowSkuThumbProps {
  src?: string | null;
  title: string;
  onHoverEnter: (
    event: MouseEvent<HTMLElement>,
    src?: string,
    title?: string,
  ) => void;
  onHoverMove: (event: MouseEvent<HTMLElement>) => void;
  onHoverLeave: () => void;
  onPreview: (src: string, title: string) => void;
}

/** 40×40 标准化 SKU 缩略图单元格（复用 IndexedDB 缓存与放大预览） */
export const WorkflowSkuThumb = memo(function WorkflowSkuThumb({
  src,
  title,
  onHoverEnter,
  onHoverMove,
  onHoverLeave,
  onPreview,
}: WorkflowSkuThumbProps) {
  const { t, tf } = useLocale();
  const cleanSrc = String(src || '').trim();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [cleanSrc]);

  if (!cleanSrc || failed) {
    return (
      <div
        className="rw-thumb-placeholder"
        title={
          title
            ? tf('{title}（暂无图片）', '{title} (No image)', { title })
            : t('暂无图片', 'No image')
        }
      >
        <Package size={16} aria-hidden="true" />
      </div>
    );
  }

  return (
    <button
      type="button"
      className="rw-thumb-btn"
      aria-label={tf('查看大图：{title}', 'View full image: {title}', { title })}
      title={t('点击放大查看图片', 'Click to enlarge')}
      onClick={(event) => {
        event.stopPropagation();
        onPreview(cleanSrc, title);
      }}
      onMouseEnter={(event) => onHoverEnter(event, cleanSrc, title)}
      onMouseMove={onHoverMove}
      onMouseLeave={onHoverLeave}
    >
      <SpuCardImage
        src={cleanSrc}
        alt={title}
        size="thumb"
        className="rw-thumb-img"
        onAllFailed={() => setFailed(true)}
      />
    </button>
  );
});

/** 导出 Excel 的商品图片模式切换器：高清随格内嵌 (Excel/WPS 双兼容) vs =IMAGE() 链接图。 */
export const WorkflowImageModeToggle = memo(function WorkflowImageModeToggle({
  value,
  onChange,
  disabled = false,
}: {
  value: WorkflowExcelImageMode;
  onChange: (next: WorkflowExcelImageMode) => void;
  disabled?: boolean;
}) {
  const { t } = useLocale();
  return (
    <div
      className="rw-filter-pills"
      role="group"
      aria-label={t('导出图片方式', 'Excel image mode')}
      title={t('选择导出 Excel 时的商品图片写入方式', 'Choose how product images are exported to Excel')}
    >
      <button
        type="button"
        disabled={disabled}
        className={`rw-filter-pill${value === 'embed' ? ' is-active' : ''}`}
        title={t(
          '480px 高清原比例随单元格缩放与隐藏，WPS / Excel 双兼容，筛选不留残留图',
          '480px HD proportional images anchored to cells; compatible with Excel & WPS without floating residue on filter',
        )}
        onClick={() => onChange('embed')}
      >
        {t('高清内嵌', 'Embedded HD')}
      </button>
      <button
        type="button"
        disabled={disabled}
        className={`rw-filter-pill${value === 'formula' ? ' is-active' : ''}`}
        title={t(
          '使用 =IMAGE() 链接公式秒级导出且文件极轻（需打开表格时客户端联网加载）',
          'Export instantly with lightweight =IMAGE() formulas (requires internet when opening workbook)',
        )}
        onClick={() => onChange('formula')}
      >
        {t('链接图', 'Image Formula')}
      </button>
    </div>
  );
});

export interface WorkflowFieldHintProps {
  title: string;
  children: ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  ariaLabel?: string;
}

/** 行内「!」悬浮详情说明图标，用于展示填写规范、识别规则与格式说明。 */
export const WorkflowFieldHint = memo(function WorkflowFieldHint({
  title,
  children,
  side = 'top',
  align = 'center',
  ariaLabel,
}: WorkflowFieldHintProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="rw-hint-trigger"
          aria-label={ariaLabel || title}
          onClick={(event) => event.stopPropagation()}
        >
          <CircleAlert size={13} aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent
        side={side}
        align={align}
        sideOffset={6}
        showArrow={false}
        className="bg-popover text-popover-foreground border border-border shadow-lg rw-hint-tooltip"
      >
        <div className="rw-hint-title">{title}</div>
        <div className="rw-hint-body">{children}</div>
      </TooltipContent>
    </Tooltip>
  );
});

export async function copyBitableText(
  text: string,
  successLabel?: string,
): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else if (typeof document !== 'undefined') {
      const el = document.createElement('textarea');
      el.value = text;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      el.remove();
    }
    toast.success(successLabel ?? tStatic('已复制在线多维表链接', 'Copied cloud sheet URL'));
    return true;
  } catch {
    toast.error(tStatic('复制失败，请手动复制链接', 'Copy failed, please copy link manually'));
    return false;
  }
}

export const WorkflowBitableLinkChip = memo(function WorkflowBitableLinkChip({
  table,
  subtitle,
}: {
  table: WorkflowBitableTableLinkDto;
  subtitle?: string;
}) {
  const { t, tf, td, nf } = useLocale();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await copyBitableText(
      table.url,
      tf('已复制「{name}」链接', 'Copied "{name}" link', { name: td(table.tableName) }),
    );
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <div className="rw-bitable-link-card">
      <div className="rw-bitable-link-info">
        <div className="rw-bitable-link-title-row">
          <Table2 size={14} className="rw-bitable-icon" aria-hidden="true" />
          <strong className="font-mono">{td(table.tableName)}</strong>
          <span
            className={`rw-bitable-perm-pill ${
              table.locked ? 'is-locked' : 'is-editable'
            }`}
          >
            {table.locked ? (
              <>
                <Lock size={10} aria-hidden="true" /> {t('只读锁定', 'Read-only Locked')}
              </>
            ) : (
              t('在线可编辑', 'Online Editable')
            )}
          </span>
          <span className="rw-bitable-rows-pill font-mono">
            {tf('{count} 行', '{count} rows', { count: nf(table.rowCount) })}
          </span>
        </div>
        {subtitle && <div className="rw-bitable-link-sub">{td(subtitle)}</div>}
      </div>
      <div className="rw-bitable-link-actions">
        <button
          type="button"
          className="rw-inline-action-btn"
          onClick={handleCopy}
          title={t('复制多维表链接', 'Copy cloud sheet link')}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          <span>{copied ? t('已复制', 'Copied') : t('复制', 'Copy')}</span>
        </button>
        <UniversalLink
          to={table.url}
          target="_blank"
          rel="noopener noreferrer"
          className="rw-inline-action-btn rw-inline-action-btn--primary"
          title={t('在在线多维表中打开', 'Open in cloud sheet')}
        >
          <ExternalLink size={12} />
          <span>{t('打开源表', 'Open Sheet')}</span>
        </UniversalLink>
      </div>
    </div>
  );
});
