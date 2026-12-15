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
  const code = String(countryCode || '').toUpperCase();
  const modifier =
    code === 'PH' || code === 'ID' || code === 'TH' || code === 'MY'
      ? code.toLowerCase()
      : 'neutral';
  const chineseName =
    code in COUNTRY_DISPLAY_NAME
      ? COUNTRY_DISPLAY_NAME[code as WorkflowCountryCode]
      : code;

  return (
    <span
      className={`rw-country-badge rw-country-badge--${modifier}`}
      title={chineseName}
    >
      {code}
      {showChinese ? ` ${chineseName}` : ''}
    </span>
  );
});

export const WorkflowCraftBadge = memo(function WorkflowCraftBadge({
  craftType,
}: {
  craftType: WorkflowCraftType | string;
}) {
  const text = String(craftType || '待补');
  const modifier =
    text === '注塑' ? 'molding' : text === '冷粘' ? 'cold' : 'pending';
  return (
    <span className={`rw-craft-badge rw-craft-badge--${modifier}`}>
      {text}
    </span>
  );
});

export const WorkflowUrgencyBadge = memo(function WorkflowUrgencyBadge({
  urgency,
}: {
  urgency: number;
}) {
  const safeVal = Number.isFinite(urgency) ? Math.max(1, Math.round(urgency)) : 999;
  const level =
    safeVal <= 1
      ? 'critical'
      : safeVal <= 5
        ? 'high'
        : safeVal <= 15
          ? 'medium'
          : 'low';
  const label = safeVal >= 999 ? '常规' : `#${safeVal}`;

  return (
    <span
      className={`rw-urgency-badge rw-urgency-badge--${level} font-mono`}
      title={
        safeVal >= 999
          ? '常规补货款'
          : `款级紧急顺位：第 ${safeVal} 位（按断货空白天数降序、最小覆盖天数升序）`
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
  const cleanSrc = String(src || '').trim();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [cleanSrc]);

  if (!cleanSrc || failed) {
    return (
      <div
        className="rw-thumb-placeholder"
        title={title ? `${title}（暂无图片）` : '暂无图片'}
      >
        <Package size={16} aria-hidden="true" />
      </div>
    );
  }

  return (
    <button
      type="button"
      className="rw-thumb-btn"
      aria-label={`查看大图：${title}`}
      title="点击放大查看图片"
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
  return (
    <div
      className="rw-filter-pills"
      role="group"
      aria-label="导出图片方式"
      title="选择导出 Excel 时的商品图片写入方式"
    >
      <button
        type="button"
        disabled={disabled}
        className={`rw-filter-pill${value === 'embed' ? ' is-active' : ''}`}
        title="480px 高清原比例随单元格缩放与隐藏，WPS / Excel 双兼容，筛选不留残留图"
        onClick={() => onChange('embed')}
      >
        高清内嵌
      </button>
      <button
        type="button"
        disabled={disabled}
        className={`rw-filter-pill${value === 'formula' ? ' is-active' : ''}`}
        title="使用 =IMAGE() 链接公式秒级导出且文件极轻（需打开表格时客户端联网加载）"
        onClick={() => onChange('formula')}
      >
        链接图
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
  successLabel = '已复制在线多维表链接',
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
    toast.success(successLabel);
    return true;
  } catch {
    toast.error('复制失败，请手动复制链接');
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
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await copyBitableText(table.url, `已复制「${table.tableName}」链接`);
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
          <strong className="font-mono">{table.tableName}</strong>
          <span
            className={`rw-bitable-perm-pill ${
              table.locked ? 'is-locked' : 'is-editable'
            }`}
          >
            {table.locked ? (
              <>
                <Lock size={10} aria-hidden="true" /> 只读锁定
              </>
            ) : (
              '在线可编辑'
            )}
          </span>
          <span className="rw-bitable-rows-pill font-mono">
            {table.rowCount} 行
          </span>
        </div>
        {subtitle && <div className="rw-bitable-link-sub">{subtitle}</div>}
      </div>
      <div className="rw-bitable-link-actions">
        <button
          type="button"
          className="rw-inline-action-btn"
          onClick={handleCopy}
          title="复制多维表链接"
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          <span>{copied ? '已复制' : '复制'}</span>
        </button>
        <UniversalLink
          to={table.url}
          target="_blank"
          rel="noopener noreferrer"
          className="rw-inline-action-btn rw-inline-action-btn--primary"
          title="在在线多维表中打开"
        >
          <ExternalLink size={12} />
          <span>打开源表</span>
        </UniversalLink>
      </div>
    </div>
  );
});
