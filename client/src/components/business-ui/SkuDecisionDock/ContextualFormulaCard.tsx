import * as React from 'react';
import { Check, Copy, X } from 'lucide-react';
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
    return `规则 ${calcMatch[1]}`;
  }
  const pkgMatch = /^replenishment-(v\d+(?:\.\d+)*)$/i.exec(trimmed);
  if (pkgMatch) {
    return `规则 ${pkgMatch[1]}`;
  }
  if (tail.length <= 24) {
    return tail;
  }
  const shortVer = /(v\d+(?:\.\d+)*)$/i.exec(tail);
  if (shortVer) {
    return `规则 ${shortVer[1]}`;
  }
  return `${tail.slice(0, 21)}...`;
}

/** 将算式卡片内容格式化为可复制的纯文本口径摘要。 */
export function formatFormulaClipboardText(formula: FormulaPopoverState): string {
  const unit = formula.breakdownUnit || '件';
  let text = `【${formula.fullLabel} (${formula.fieldKey})】\n`;
  if (formula.desc) text += `口径定义: ${formula.desc}\n`;
  if (formula.cardKind === 'math' || !formula.cardKind) {
    if (formula.formula) text += `计算公式: ${formula.formula}\n`;
    if (formula.steps) text += `代入演算: ${formula.steps}\n`;
    if (formula.resultBadge) text += `算得结论: ${formula.resultBadge}\n`;
  } else if (formula.cardKind === 'breakdown' && formula.breakdownItems) {
    text += `分国明细: ${formula.breakdownItems
      .map((i) => `${i.countryName} ${i.value.toLocaleString('zh-CN')}${i.unit || unit}`)
      .join(' + ')}\n`;
    if (formula.breakdownTotal !== undefined) {
      text += `合计总量: ${formula.breakdownTotal.toLocaleString('zh-CN')} ${unit}\n`;
    }
  } else if (formula.cardKind === 'fact') {
    text += `当前数值: ${formula.factValue || '—'}\n`;
  }
  if (formula.source) text += `数据来源: ${formula.source}`;
  if (formula.ruleVersion) text += `\n规则版本: ${formula.ruleVersion}`;
  return text.trim();
}

/** 就地展开的指标计算公式、分国构成与数据来源卡片。 */
export const ContextualFormulaCard: React.FC<ContextualFormulaCardProps> = ({
  formula,
  onClose,
  onCopy,
  copied,
}) => {
  const cardKind = formula.cardKind || 'math';
  const ruleBadgeLabel = formula.ruleVersion ? formatRuleVersionBadge(formula.ruleVersion) : '';
  const breakdownBadge = formula.breakdownBadge || '5国聚合拆解';
  const breakdownUnit = formula.breakdownUnit || '件';

  return (
    <div className={`contextual-formula-card is-kind-${cardKind}`} role="region" aria-label="指标推导与构成明细">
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
            <span className="formula-source-badge">底表事实值</span>
          )}
          {formula.ruleVersion && ruleBadgeLabel && (
            <span
              className="formula-rule-badge font-mono"
              title={`规则版本: ${formula.ruleVersion}`}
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
            title="复制此指标口径与演算算式"
          >
            {copied ? <Check size={11} className="text-success" /> : <Copy size={11} />}
            <span>{copied ? '已复制' : '复制算式'}</span>
          </button>
          <button
            type="button"
            className="formula-close-btn"
            onClick={onClose}
            title="收起算式面板"
            aria-label="收起算式面板"
          >
            <X size={12} />
          </button>
        </div>
      </div>

      <div className="formula-card-body">
        {/* 1. 业务定义与口径 */}
        {formula.desc && (
          <div className="formula-calc-line">
            <span className="formula-calc-label">【业务口径与定义】</span>
            <span className="formula-calc-desc">{formula.desc}</span>
          </div>
        )}

        {/* 2. 区分卡片类型 */}
        {cardKind === 'breakdown' && formula.breakdownItems && (
          <div className="formula-calc-line">
            <span className="formula-calc-label">{formula.breakdownLabel || '【5国全链构成拆解】'}</span>
            <div className="formula-breakdown-box">
              <div className="breakdown-grid">
                {formula.breakdownItems.map((item) => (
                  <div key={item.countryCode} className="breakdown-item-chip">
                    <span className="breakdown-item-country">{item.countryName}</span>
                    <span className="breakdown-item-val font-mono">
                      {item.value.toLocaleString('zh-CN')} {item.unit || breakdownUnit}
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
                  <span className="total-label">全链加总合计:</span>
                  <strong className="total-val font-mono">
                    {formula.breakdownTotal.toLocaleString('zh-CN')} {breakdownUnit}
                  </strong>
                </div>
              )}
            </div>
          </div>
        )}

        {cardKind === 'fact' && (
          <div className="formula-calc-line">
            <span className="formula-calc-label">【当前生效数值】</span>
            <div className="formula-fact-box">
              <div className="fact-main-row">
                <span className="fact-label">底表采录值:</span>
                <strong className="fact-val-display font-mono">{formula.factValue || '0'}</strong>
              </div>
              {formula.source && (
                <div className="fact-source-row">
                  <span className="fact-source-label">数据源:</span>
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
                <span className="formula-calc-label">【计算公式】</span>
                <code className="formula-code-box font-mono">{formula.formula}</code>
              </div>
            )}

            {formula.steps && (
              <div className="formula-calc-line">
                <span className="formula-calc-label">【当前数据代入演算】</span>
                <div className="formula-steps-box font-mono">
                  <span className="steps-expr">{formula.steps}</span>
                  {formula.resultBadge && (
                    <div className="steps-result-tag">
                      <span className="result-arrow">➔ 算得:</span>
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
            <span className="formula-calc-label">【计算限制】</span>
            <span className="formula-calc-desc">{formula.missingReason}</span>
          </div>
        )}
      </div>

      <div className="formula-card-footer">
        <span className="formula-hint-text">
          {formula.source ? `数据源: ${formula.source}` : '数据源: PMC库销决策引擎'}
          {formula.ruleVersion ? ` · 版本: ${formula.ruleVersion}` : ''}
          {' · 点击指标或右上角可收起'}
        </span>
      </div>
    </div>
  );
};
