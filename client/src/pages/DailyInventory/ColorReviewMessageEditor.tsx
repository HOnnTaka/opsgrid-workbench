import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useLocale } from '@/i18n';
import React from 'react';
import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import { LoaderCircle, RefreshCw } from 'lucide-react';
import { Image } from '@/components/ui/image';
import { scheduleCenterSelectedInContainer } from '@/lib/horizontal-scroll';
import type {
  ColorReviewTemplateContext,
  ColorReviewImagePreview,
} from '@shared/color-review-notification';

export function ColorReviewRuleEditor({
  days,
  threshold,
  thresholdFewColors = '10',
  thresholdManyColors = '5',
  disabled,
  error,
  onChange,
}: {
  days: string;
  threshold?: string;
  thresholdFewColors?: string;
  thresholdManyColors?: string;
  disabled: boolean;
  error: string | null;
  onChange: (days: string, threshold: string, few?: string, many?: string) => void;
}) {
  const { t, td } = useLocale();
  return (
    <section className="recipient-field" aria-label={t('复核日期与阈值', 'Review Schedule & Thresholds')}>
      <FieldGroup className="gap-4">
        <Field data-disabled={disabled} data-invalid={Boolean(error)}>
          <FieldLabel htmlFor="color-review-days">{t('每月复核日期', 'Monthly Review Days')}</FieldLabel>
          <Input id="color-review-days" value={days} disabled={disabled} maxLength={100}
            aria-invalid={Boolean(error)} aria-describedby="color-review-rule-help"
            placeholder={t('例如：5,20 或 1,15,25', 'e.g., 5,20 or 1,15,25')}
            onChange={(event) => onChange(event.target.value, threshold ?? thresholdFewColors, thresholdFewColors, thresholdManyColors)} />
          <FieldDescription>
            {t(
              '填写 1–31 日，多个日期用逗号分隔；到期当天北京时间早上 9 点发送一次，短月不存在的日期跳过。',
              'Enter day numbers 1–31 separated by commas; dispatches once at 09:00 CST (UTC+8) on matching days, skipping dates absent in shorter months.',
            )}
          </FieldDescription>
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field data-disabled={disabled} data-invalid={Boolean(error)}>
            <FieldLabel htmlFor="color-review-threshold-few">{t('30d 比例偏差阈值（≤3色款，%）', '30d Ratio Deviation Threshold (≤3 colors, %)')}</FieldLabel>
            <Input id="color-review-threshold-few" type="number" min={1} max={100} step={1}
              value={thresholdFewColors} disabled={disabled} aria-invalid={Boolean(error)}
              aria-describedby="color-review-rule-help" placeholder="10"
              onChange={(event) => onChange(days, event.target.value, event.target.value, thresholdManyColors)} />
            <FieldDescription>{t('单款 3 色及以内（≤3色）偏离阈值，默认 10%。', 'Deviation threshold for styles with ≤3 colors (default: 10%).')}</FieldDescription>
          </Field>
          <Field data-disabled={disabled} data-invalid={Boolean(error)}>
            <FieldLabel htmlFor="color-review-threshold-many">{t('30d 比例偏差阈值（>3色款，%）', '30d Ratio Deviation Threshold (>3 colors, %)')}</FieldLabel>
            <Input id="color-review-threshold-many" type="number" min={1} max={100} step={1}
              value={thresholdManyColors} disabled={disabled} aria-invalid={Boolean(error)}
              aria-describedby="color-review-rule-help" placeholder="5"
              onChange={(event) => onChange(days, thresholdFewColors, thresholdFewColors, event.target.value)} />
            <FieldDescription>{t('单款 3 色以上（>3色）偏离阈值，默认 5%。', 'Deviation threshold for styles with >3 colors (default: 5%).')}</FieldDescription>
          </Field>
        </div>
        <FieldDescription id="color-review-rule-help" className="text-xs text-muted-foreground">
          {t(
            '判定口径为 30d 比例偏差 = 当前确认比例 − 30d 销量参考比例。分阶阈值与比例维护页保持同步联动，达到或超过所设百分比触发预警。',
            'Formula: 30d Ratio Deviation = Current Confirmed Ratio − 30d Sales Reference Ratio. Tiered thresholds sync with the Allocation page and trigger alerts when met or exceeded.',
          )}
        </FieldDescription>
      </FieldGroup>
      {error && <p role="alert" className="text-destructive">{td(error)}</p>}
    </section>
  );
}

export function ColorReviewImagePreviewCard({
  onZoom,
  onContext,
  disabled,
  ready = true,
  threshold,
  thresholdFewColors,
  thresholdManyColors,
}: {
  onZoom?: (imageUrl: string) => void;
  disabled?: boolean;
  ready?: boolean;
  threshold?: number;
  thresholdFewColors?: number;
  thresholdManyColors?: number;
  onContext?: (context: ColorReviewTemplateContext | null) => void;
}) {
  const { t, tf, tc, td } = useLocale();
  const [preview, setPreview] = React.useState<ColorReviewImagePreview | null>(null);
  const [activeCountryCode, setActiveCountryCode] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const requestId = React.useRef(0);
  const abortRef = React.useRef<AbortController | null>(null);
  const onContextRef = React.useRef(onContext);
  onContextRef.current = onContext;
  const countryTabListRef = React.useRef<HTMLDivElement>(null);

  const isCanceledError = (err: unknown): boolean => {
    if (!err || typeof err !== 'object') return false;
    const candidate = err as { code?: string; name?: string };
    return (
      candidate.code === 'ERR_CANCELED' ||
      candidate.name === 'CanceledError' ||
      candidate.name === 'AbortError'
    );
  };

  const fetchPreview = React.useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    onContextRef.current?.(null);
    try {
      const response = await axiosForBackend<ColorReviewImagePreview>({
        url: '/api/inventory-push/color-review-notification/preview-image',
        method: 'GET',
        params: { threshold, thresholdFewColors, thresholdManyColors },
        timeout: 180000,
        signal: controller.signal,
      });
      if (id === requestId.current && !controller.signal.aborted) {
        setPreview(response.data);
        const firstCountry = response.data.countries?.[0];
        setActiveCountryCode(firstCountry?.countryCode || null);
        onContextRef.current?.(firstCountry?.context || response.data.context);
      }
    } catch (err) {
      if (controller.signal.aborted || isCanceledError(err)) return;
      if (id === requestId.current) setError(err instanceof Error ? err.message : '__LOAD_PREVIEW_FAILED__');
    } finally {
      if (id === requestId.current) {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        setLoading(false);
      }
    }
  }, [threshold, thresholdFewColors, thresholdManyColors]);

  React.useEffect(() => {
    if (!ready) {
      setLoading(false);
      return;
    }
    setPreview(null);
    const timer = window.setTimeout(() => { void fetchPreview(); }, 400);
    return () => {
      window.clearTimeout(timer);
      requestId.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [ready, fetchPreview]);

  const activeCountry = preview?.countries?.find((country) => country.countryCode === activeCountryCode)
    || preview?.countries?.[0];
  const visibleImages = activeCountry?.images || preview?.images || [];

  React.useEffect(() => {
    if (!preview) return;
    return scheduleCenterSelectedInContainer(
      countryTabListRef.current,
      '[aria-selected="true"]',
      'smooth',
    );
  }, [preview, activeCountry?.countryCode]);

  const selectCountry = (country: ColorReviewImagePreview['countries'][number]) => {
    setActiveCountryCode(country.countryCode);
    onContext?.(country.context);
  };

  const resolvedError = error
    ? (error === '__LOAD_PREVIEW_FAILED__' ? t('加载图片预览失败', 'Failed to load image preview') : td(error))
    : null;
  const activeCountryLabel = activeCountry?.country ? tc(activeCountry.country) : '';

  return (
    <section className="color-review-image-preview-card" aria-label={t('异常款色图片预览', 'Flagged Colorway Image Preview')}>
      <div className="color-review-image-preview-header">
        <div>
          <strong className="text-sm text-foreground">{t('异常款色 · 真实鞋图', 'Flagged Colorways · Product Photos')}</strong>
          <p className="m-0 mt-0.5 text-[11px] text-muted-foreground">
            {t('按国家横向切换；同款异常色聚合展示，图片自动接续。', 'Switch sites horizontally; flagged colors per style are grouped and auto-stitched.')}
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={disabled || loading} onClick={() => void fetchPreview()}>
          {loading ? <LoaderCircle size={12} className="animate-spin" /> : <RefreshCw size={12} />}
          {t('刷新预览', 'Refresh Preview')}
        </Button>
      </div>
      {loading && <p className="text-xs text-muted-foreground">{t('正在读取真实款色图并生成全部明细…', 'Loading product photos and generating preview sheets…')}</p>}
      {resolvedError && <p role="alert" className="text-xs text-destructive">{resolvedError}</p>}
      {preview && !resolvedError && <>
        <div
          ref={countryTabListRef}
          className="flex items-center gap-2 overflow-x-auto pb-1"
          role="tablist"
          aria-label={t('按国家查看异常款色', 'View flagged colorways by site')}
        >
          {preview.countries.map((country) => {
            const active = country.countryCode === activeCountry?.countryCode;
            return (
              <button key={country.countryCode} type="button" role="tab" aria-selected={active}
                className={`shrink-0 rounded-md border px-3 py-1.5 text-left transition-colors ${
                  active ? 'border-primary/40 bg-primary text-primary-foreground' : 'border-border bg-background text-foreground hover:bg-muted'
                }`}
                onClick={() => selectCountry(country)}>
                <span className="block text-xs font-semibold">{tc(country.country)} · {country.countryCode}</span>
                <span className={`block text-[10px] ${active ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>
                  {tf('{spuCount} 款 / {itemCount} 个异常色 · {imageCount} 张', '{spuCount} styles / {itemCount} flagged · {imageCount} img', {
                    spuCount: country.spuCount,
                    itemCount: country.itemCount,
                    imageCount: country.images.length,
                  })}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-muted-foreground">
          {tf('周期 {cycle} · 当前仅显示 {country} · 共 {count} 张，过长自动接续', 'Cycle {cycle} · Site: {country} · {count} image(s), auto-stitched', {
            cycle: preview.cycle,
            country: activeCountryLabel || t('全部国家', 'All Sites'),
            count: visibleImages.length,
          })}
        </p>
        <div className="color-review-image-viewport">
          {visibleImages.map((url, index) => (
            <button key={`${activeCountry?.countryCode || 'all'}-${index}`} type="button" className="block w-full" onClick={() => onZoom?.(url)}
              aria-label={tf('放大{country}第 {index} 张异常款色图', 'Zoom {country} flagged colorway preview #{index}', {
                country: activeCountryLabel ? `${activeCountryLabel} ` : '',
                index: index + 1,
              })}>
              <Image
                src={url}
                alt={tf('{country}异常款色明细第 {index} 张', '{country} flagged colorway sheet #{index}', {
                  country: activeCountryLabel ? `${activeCountryLabel} ` : '',
                  index: index + 1,
                })}
                width={1000}
                sizes="100vw"
              />
            </button>
          ))}
          {!visibleImages.length && <p className="p-6 text-xs text-muted-foreground">{t('当前周期没有可展示的异常款色。', 'No flagged colorways to display for this cycle.')}</p>}
        </div>
      </>}
    </section>
  );
}

export default ColorReviewImagePreviewCard;
