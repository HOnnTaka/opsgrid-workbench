import * as React from 'react';
import { Check, Copy, X } from 'lucide-react';
import {
  nfStatic,
  tdStatic,
  tfStatic,
  translateCountryScope,
  tStatic,
  useLocale,
} from '@/i18n';
import type { FormulaPopoverState } from './types';

export interface ContextualFormulaCardProps {
  formula: FormulaPopoverState;
  onClose: () => void;
  onCopy: () => void;
  copied: boolean;
}

/** 将长规则版本号压缩为紧凑徽标文本，完整字符串由 title/页脚展示。 */
export function formatRuleVersionBadge(ruleVersion: string): string {
  const trimmed = ruleVersion.trim();
  if (!trimmed) return '';
  const tail = trimmed.split(':').pop()?.trim() || trimmed;
  const calcMatch = /calculation-(v\d+(?:\.\d+)*)$/i.exec(tail);
  if (calcMatch) {
    return tfStatic('规则 {ver}', 'Rule {ver}', { ver: calcMatch[1] });
  }
  const pkgMatch = /^replenishment-(v\d+(?:\.\d+)*)$/i.exec(trimmed);
  if (pkgMatch) {
    return tfStatic('规则 {ver}', 'Rule {ver}', { ver: pkgMatch[1] });
  }
  if (tail.length <= 24) {
    return tail;
  }
  const shortVer = /(v\d+(?:\.\d+)*)$/i.exec(tail);
  if (shortVer) {
    return tfStatic('规则 {ver}', 'Rule {ver}', { ver: shortVer[1] });
  }
  return `${tail.slice(0, 21)}...`;
}

/** 将算式卡片内容格式化为可复制的纯文本口径摘要。 */
export function formatFormulaClipboardText(formula: FormulaPopoverState): string {
  const unit = tdStatic(formula.breakdownUnit || '件');
  let text = tStatic(
    `【${formula.fullLabel} (${formula.fieldKey})】\n`,
    `[${formula.fullLabel} (${formula.fieldKey})]\n`,
  );
  if (formula.desc) text += `${tStatic('口径定义', 'Definition')}: ${formula.desc}\n`;
  if (formula.cardKind === 'math' || !formula.cardKind) {
    if (formula.formula) text += `${tStatic('计算公式', 'Formula')}: ${formula.formula}\n`;
    if (formula.steps) text += `${tStatic('代入演算', 'Calculation')}: ${formula.steps}\n`;
    if (formula.resultBadge) text += `${tStatic('算得结论', 'Result')}: ${formula.resultBadge}\n`;
  } else if (formula.cardKind === 'breakdown' && formula.breakdownItems) {
    text += `${tStatic('分国明细', 'Country Breakdown')}: ${formula.breakdownItems
      .map(
        (i) =>
          `${translateCountryScope(i.countryName)} ${nfStatic(i.value)}${i.unit ? tdStatic(i.unit) : unit}`,
      )
      .join(' + ')}\n`;
    if (formula.breakdownTotal !== undefined) {
      text += `${tStatic('合计总量', 'Total')}: ${nfStatic(formula.breakdownTotal)} ${unit}\n`;
    }
  } else if (formula.cardKind === 'fact') {
    text += `${tStatic('当前数值', 'Current Value')}: ${formula.factValue || '—'}\n`;
  }
  if (formula.source) text += `${tStatic('数据来源', 'Data Source')}: ${formula.source}`;
  if (formula.ruleVersion) text += `\n${tStatic('规则版本', 'Rule Version')}: ${formula.ruleVersion}`;
  return text.trim();
}

/** 就地展开的指标计算公式、分国构成与数据来源卡片。 */
export const ContextualFormulaCard: React.FC<ContextualFormulaCardProps> = ({
  formula,
  onClose,
  onCopy,
  copied,
}) => {
  const { t, tf, td, tc, nf } = useLocale();
  const cardKind = formula.cardKind || 'math';
  const ruleBadgeLabel = formula.ruleVersion ? formatRuleVersionBadge(formula.ruleVersion) : '';
  const breakdownBadge = formula.breakdownBadge
    ? td(formula.breakdownBadge)
    : t('5国聚合拆解', '5-Site Breakdown');
  const breakdownUnit = formula.breakdownUnit
    ? td(formula.breakdownUnit)
    : t('件', 'pcs');

  return (
    <div className={`contextual-formula-card is-kind-${cardKind}`} role="region" aria-label={t('指标推导与构成明细', 'Metric derivation and breakdown')}>
      <div className="formula-card-header">
        <div className="formula-card-title-group">
          <span className="formula-title-icon font-mono">
            {cardKind === 'breakdown' ? 'Σ' : cardKind === 'fact' ? 'i' : 'fx'}
          </span>
          <strong className="formula-card-title">{formula.fullLabel}</strong>
          {formula.fieldKey && (
            <span className="formula-key-badge font-mono text-muted text-xs">({formula.fieldKey})</span>
          )}
          {cardKind === 'breakdown' && (
            <span className="formula-rule-badge">{breakdownBadge}</span>
          )}
          {cardKind === 'fact' && (
            <span className="formula-source-badge">{t('底表事实值', 'Raw Fact Value')}</span>
          )}
          {formula.ruleVersion && ruleBadgeLabel && (
            <span
              className="formula-rule-badge font-mono"
              title={tf('规则版本: {ver}', 'Rule Version: {ver}', { ver: formula.ruleVersion })}
            >
              {ruleBadgeLabel}
            </span>
          )}
        </div>
        <div className="formula-card-actions">
          <button
            type="button"
            className="formula-copy-btn"
            onClick={onCopy}
            title={t('复制此指标口径与演算算式', 'Copy metric definition and formula')}
          >
            {copied ? <Check size={11} className="text-success" /> : <Copy size={11} />}
            <span>{copied ? t('已复制', 'Copied') : t('复制算式', 'Copy')}</span>
          </button>
          <button
            type="button"
            className="formula-close-btn"
            onClick={onClose}
            title={t('收起算式面板', 'Collapse formula panel')}
            aria-label={t('收起算式面板', 'Collapse formula panel')}
          >
            <X size={12} />
          </button>
        </div>
      </div>

      <div className="formula-card-body">
        {/* 1. 业务定义与口径 */}
        {formula.desc && (
          <div className="formula-calc-line">
            <span className="formula-calc-label">{t('【业务口径与定义】', '[Definition]')}</span>
            <span className="formula-calc-desc">{formula.desc}</span>
          </div>
        )}

        {/* 2. 区分卡片类型 */}
        {cardKind === 'breakdown' && formula.breakdownItems && (
          <div className="formula-calc-line">
            <span className="formula-calc-label">
              {formula.breakdownLabel
                ? td(formula.breakdownLabel)
                : t('【5国全链构成拆解】', '[5-Site Breakdown]')}
            </span>
            <div className="formula-breakdown-box">
              <div className="breakdown-grid">
                {formula.breakdownItems.map((item) => (
                  <div key={item.countryCode} className="breakdown-item-chip">
                    <span className="breakdown-item-country">{tc(item.countryName)}</span>
                    <span className="breakdown-item-val font-mono">
                      {nf(item.value)} {item.unit ? td(item.unit) : breakdownUnit}
                    </span>
                    {typeof item.percentage === 'number' && item.percentage > 0 && (
                      <span className="breakdown-item-pct font-mono">
                        {item.percentage.toFixed(1)}%
                      </span>
                    )}
                  </div>
                ))}
              </div>
              {formula.breakdownTotal !== undefined && (
                <div className="breakdown-total-strip">
                  <span className="total-label">{t('全链加总合计:', 'Full-Chain Total:')}</span>
                  <strong className="total-val font-mono">
                    {nf(formula.breakdownTotal)} {breakdownUnit}
                  </strong>
                </div>
              )}
            </div>
          </div>
        )}

        {cardKind === 'fact' && (
          <div className="formula-calc-line">
            <span className="formula-calc-label">{t('【当前生效数值】', '[Active Value]')}</span>
            <div className="formula-fact-box">
              <div className="fact-main-row">
                <span className="fact-label">{t('底表采录值:', 'Captured Value:')}</span>
                <strong className="fact-val-display font-mono">{formula.factValue || '0'}</strong>
              </div>
              {formula.source && (
                <div className="fact-source-row">
                  <span className="fact-source-label">{t('数据源:', 'Source:')}</span>
                  <span className="fact-source-text">{formula.source}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {cardKind === 'math' && (
          <>
            {formula.formula && (
              <div className="formula-calc-line">
                <span className="formula-calc-label">{t('【计算公式】', '[Formula]')}</span>
                <code className="formula-code-box font-mono">{formula.formula}</code>
              </div>
            )}

            {formula.steps && (
              <div className="formula-calc-line">
                <span className="formula-calc-label">{t('【当前数据代入演算】', '[Evaluation]')}</span>
                <div className="formula-steps-box font-mono">
                  <span className="steps-expr">{formula.steps}</span>
                  {formula.resultBadge && (
                    <div className="steps-result-tag">
                      <span className="result-arrow">{t('➔ 算得:', '➔ Result:')}</span>
                      <strong className="result-val">{formula.resultBadge}</strong>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {formula.missingReason && (
          <div className="formula-calc-line text-warning">
            <span className="formula-calc-label">{t('【计算限制】', '[Calculation Limit]')}</span>
            <span className="formula-calc-desc">{formula.missingReason}</span>
          </div>
        )}
      </div>

      <div className="formula-card-footer">
        <span className="formula-hint-text">
          {formula.source
            ? tf('数据源: {source}', 'Source: {source}', { source: formula.source })
            : t('数据源: PMC库销决策引擎', 'Source: PMC Inventory Decision Engine')}
          {formula.ruleVersion ? tf(' · 版本: {ver}', ' · Ver: {ver}', { ver: formula.ruleVersion }) : ''}
          {t(' · 点击指标或右上角可收起', ' · Click metric or top-right to collapse')}
        </span>
      </div>
    </div>
  );
};
