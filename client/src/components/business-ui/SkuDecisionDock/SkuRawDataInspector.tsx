import * as React from "react";
import { useMemo, useState } from "react";
import { Calculator, Check, ChevronDown, ChevronRight, Copy, Search, X } from "lucide-react";
import {
  DAILY_INVENTORY_COLUMNS,
  isLegacyHiddenInventoryField,
} from "@shared/daily-inventory-fields";
import type { DecisionRowV2 } from "@shared/daily-inventory-v2";
import type { Config, CountryScope, Item } from "@/pages/DailyInventory/types";
import { createSkuDecisionModel } from "@/pages/DailyInventory/sku-decision-semantics";
import { HighlightText } from "@/components/business-ui/entity-combobox/highlight-text";
import {
  parseRawDataSearchTokens,
  searchRawDataRows,
} from "./raw-data-search";

interface SkuRawDataInspectorProps {
  item: Item;
  rows?: Item[];
  countryScope?: CountryScope;
  configs?: Config[];
  decisionRow?: DecisionRowV2;
}

interface RawFieldRow {
  key: string;
  label: string;
  group: string;
  type: string;
  rawValue: unknown;
  displayValue: string;
}

export const SkuRawDataInspector: React.FC<SkuRawDataInspectorProps> = ({
  item,
  rows = [],
  countryScope = "summary",
  configs = [],
  decisionRow,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedGroup, setSelectedGroup] = useState<string>("all");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copiedFormulaKey, setCopiedFormulaKey] = useState<string | null>(null);
  const [allCopied, setAllCopied] = useState(false);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const cells = item.cells || {};

  const modelsByScope = useMemo(() => {
    const scopes: CountryScope[] = ["summary", "thai", "philippines", "indonesia", "malaysia", "vietnam"];
    const map = new Map<CountryScope, ReturnType<typeof createSkuDecisionModel>>();
    for (const s of scopes) {
      map.set(
        s,
        createSkuDecisionModel({
          item,
          rows,
          countryScope: s,
          configs,
          decisionRow,
        }),
      );
    }
    return map;
  }, [item, rows, configs, decisionRow]);

  const model = modelsByScope.get(countryScope) || modelsByScope.get("summary")!;

  const resolveScopeForRow = (row: RawFieldRow): CountryScope => {
    if (row.group === "泰国" || row.key.startsWith("th") || row.key.startsWith("thai")) return "thai";
    if (row.group === "菲律宾" || row.key.startsWith("ph")) return "philippines";
    if (row.group === "印度尼西亚" || row.group === "印尼" || row.key.startsWith("id") || row.key.startsWith("idn")) return "indonesia";
    if (row.group === "马来西亚" || row.key.startsWith("my") || row.key.startsWith("malaysia")) return "malaysia";
    if (row.group === "越南" || row.key.startsWith("vn") || row.key.startsWith("vietnam")) return "vietnam";
    if (row.group === "汇总数据") return "summary";
    return countryScope;
  };

  const allRows = useMemo<RawFieldRow[]>(() => {
    const fieldDefMap = new Map<string, { label: string; group: string; type: string }>();
    DAILY_INVENTORY_COLUMNS.forEach((f) => {
      fieldDefMap.set(f.key, { label: f.label, group: f.group || "基础属性", type: f.type || "Text" });
    });
    const knownKeys = new Set(DAILY_INVENTORY_COLUMNS.map((f) => f.key));
    const cellKeys = Object.keys(cells);
    const combinedKeys = Array.from(
      new Set([...DAILY_INVENTORY_COLUMNS.map((f) => f.key), ...cellKeys]),
    ).filter((key) => !isLegacyHiddenInventoryField(key));

    return combinedKeys.map((key) => {
      const def = fieldDefMap.get(key);
      let group = def?.group || "其他未归类";
      let label = def?.label || key;
      const type = def?.type || "Text";
      const rawValue = cells[key];

      if (!knownKeys.has(key)) {
        if (key.startsWith("th") || key.startsWith("thai")) group = "泰国";
        else if (key.startsWith("ph")) group = "菲律宾";
        else if (key.startsWith("id")) group = "印尼";
        else if (key.startsWith("my") || key.startsWith("malaysia")) group = "马来西亚";
        else if (key.startsWith("vn") || key.startsWith("vietnam")) group = "越南";
        else if (key.includes("Target") || key.includes("target")) group = "月度目标";
        else if (key.includes("Ratio") || key.includes("ratio")) group = "库销配比";
        else if (key.includes("Cost") || key.includes("cost") || key.includes("factory")) group = "供应链与成本";
      }

      let displayValue = "—";
      if (rawValue !== undefined && rawValue !== null && rawValue !== "") {
        if (typeof rawValue === "number") {
          const lowerKey = key.toLowerCase();
          const lowerLabel = label.toLowerCase();
          const isTrend = lowerKey.includes("trend") || lowerLabel.includes("趋势");
          const isShare = lowerKey.includes("share") || lowerLabel.includes("占比") || lowerLabel.includes("比例");
          const isRatio = lowerKey.includes("ratio") || lowerKey.includes("sr") || lowerLabel.includes("库销比");
          const isDaily = lowerKey.includes("daily") || lowerLabel.includes("日均");
          const isPrice = lowerKey.includes("cost") || lowerKey.includes("price") || lowerLabel.includes("成本") || lowerLabel.includes("价");

          if (isTrend) {
            // 变化趋势：展示百分比格式，保留 1 位小数；正数增加 + 前缀，与公式代入演练完全契合
            const pct = (rawValue * 100).toFixed(1);
            const sign = rawValue > 0 ? "+" : "";
            displayValue = `${sign}${pct}%`;
          } else if (isShare) {
            // 占比/份额：展示百分比格式
            displayValue = `${(rawValue * 100).toFixed(2)}%`;
          } else if (isRatio) {
            // 库销比：高保真保留小数，绝不显示为粗暴整数（如 2.00），若底层有更多位有效小数保留最多 4 位
            const fixed2 = rawValue.toFixed(2);
            const fixed4 = Number(rawValue.toFixed(4)).toString();
            displayValue = fixed4.split(".")[1]?.length > 2 ? fixed4 : fixed2;
          } else if (isDaily || isPrice) {
            // 日均销量与单价成本：保留 2 位小数
            displayValue = Number.isInteger(rawValue) ? `${rawValue.toLocaleString("zh-CN")}.00` : rawValue.toFixed(2);
          } else if (Number.isInteger(rawValue)) {
            // 普通整数量（如库存件数、下单件数等）
            displayValue = rawValue.toLocaleString("zh-CN");
          } else {
            // 其他浮点数：尽量保留真实有效小数位（最多 4 位），不随意截断丢失精度
            const strVal = String(rawValue);
            if (strVal.includes(".") && strVal.split(".")[1].length <= 4) {
              displayValue = strVal;
            } else {
              displayValue = rawValue.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
            }
          }
        } else {
          displayValue = String(rawValue);
        }
      }

      return { key, label, group, type, rawValue, displayValue };
    });
  }, [cells]);

  const groups = useMemo(() => {
    const gSet = new Set<string>();
    allRows.forEach((r) => gSet.add(r.group));
    return ["all", ...Array.from(gSet)];
  }, [allRows]);

  const activeGroup = groups.includes(selectedGroup) ? selectedGroup : "all";

  // 空格分词后的关键词，用于高亮与命中计数展示
  const searchTokens = useMemo(() => parseRawDataSearchTokens(searchQuery), [searchQuery]);

  const filteredRows = useMemo(
    () => searchRawDataRows(allRows, searchQuery, activeGroup),
    [allRows, activeGroup, searchQuery],
  );

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    // 中文输入法组合期间的 Enter / Esc 用于选词，不触发搜索行为，也不让 Dock 全局快捷键介入
    if (event.nativeEvent.isComposing) {
      event.stopPropagation();
      return;
    }
    if (event.key === "Escape") {
      if (searchQuery) {
        event.preventDefault();
        // 阻止冒泡到 Dock 的全局 Esc（否则刚清空搜索输入框就被 blur，再按 Esc 会直接关闭 Dock）
        event.stopPropagation();
        setSearchQuery("");
      }
      return;
    }
    if (event.key === "Enter" && filteredRows.length > 0) {
      event.preventDefault();
      setExpandedKey(filteredRows[0].key);
    }
  };

  const handleCopySingle = (row: RawFieldRow) => {
    const text = `${row.label} (${row.key}): ${row.displayValue}`;
    navigator.clipboard.writeText(text);
    setCopiedKey(row.key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleCopyAllJson = () => {
    const activeCells = Object.fromEntries(
      Object.entries(cells).filter(([key]) => !isLegacyHiddenInventoryField(key)),
    );
    const jsonStr = JSON.stringify(activeCells, null, 2);
    navigator.clipboard.writeText(jsonStr);
    setAllCopied(true);
    setTimeout(() => setAllCopied(false), 1800);
  };

  const handleToggleRow = (key: string) => {
    setExpandedKey((current) => (current === key ? null : key));
  };

  const handleCopyFormulaDetail = (row: RawFieldRow, formulaInfo: ReturnType<typeof model.formulaFor>) => {
    const text = [
      `【字段】${row.label} (${row.key})`,
      `【口径定义】${formulaInfo.desc}`,
      formulaInfo.formula ? `【计算公式】${formulaInfo.formula}` : "",
      formulaInfo.steps ? `【当前数据演算】${formulaInfo.steps}` : "",
      `【数据源】${formulaInfo.source || "底表数据源/BI"}`,
      formulaInfo.ruleVersion ? `【规则版本】${formulaInfo.ruleVersion}` : "",
    ].filter(Boolean).join("\n");
    navigator.clipboard.writeText(text);
    setCopiedFormulaKey(row.key);
    setTimeout(() => setCopiedFormulaKey(null), 1500);
  };

  return (
    <div className="sku-raw-data-inspector">
      <div className="raw-inspector-toolbar">
        <div className="raw-search-box">
          <Search size={12} className="search-icon text-muted" />
          <input
            type="text"
            aria-label="搜索底表字段"
            placeholder="搜索字段名/Key/真实值，空格分词，如：补货 泰国"
            title="空格分隔多个关键词，需同时命中；数字可省略千分位（如 2283 或 2,283）；回车展开首个匹配，Esc 清空"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            className="raw-search-input"
          />
          {searchQuery && (
            <button
              type="button"
              className="raw-search-clear"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={() => setSearchQuery("")}
              aria-label="清空搜索"
              title="清空搜索"
            >
              <X size={11} />
            </button>
          )}
        </div>
        <button
          type="button"
          className="raw-copy-all-btn"
          onClick={handleCopyAllJson}
          title="将本 SKU 全部底层键值复制为 JSON"
        >
          {allCopied ? <Check size={11} className="text-success" /> : <Copy size={11} />}
          <span>{allCopied ? "已复制" : "复制整行 JSON"}</span>
        </button>
      </div>

      <div className="raw-group-tabs">
        {groups.map((g) => (
          <button
            key={g}
            type="button"
            className={`raw-group-btn ${activeGroup === g ? "is-active" : ""}`}
            onClick={() => setSelectedGroup(g)}
          >
            {g === "all" ? "全部" : g}
          </button>
        ))}
      </div>

      <div className="raw-count-hint flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-foreground">共 {allRows.length} 个字段</span>
          {searchTokens.length > 0 && (
            <span className="text-primary font-bold">
              {" "}· {activeGroup !== "all" ? `「${activeGroup}」内` : ""}匹配 {filteredRows.length} 项
              {searchTokens.length > 1 ? `（${searchTokens.length} 个关键词同时命中）` : ""}
            </span>
          )}
        </div>
        <span className="raw-hint-badge">点击任意行可展开计算过程与公式定义</span>
      </div>

      <div className="raw-table-wrapper">
        <table className="raw-kv-table">
          <thead>
            <tr>
              <th style={{ width: 230 }}>字段名称 (Label)</th>
              <th>底表真实值 (Raw Value)</th>
              <th style={{ width: 52, textAlign: "center" }}>操作</th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.length > 0 ? (
              filteredRows.map((row) => {
                const isExpanded = expandedKey === row.key;
                const rowScope = resolveScopeForRow(row);
                const targetModel = modelsByScope.get(rowScope) || model;
                const formulaInfo = isExpanded
                  ? targetModel.formulaFor({
                      key: row.key,
                      label: row.label,
                      type: row.type === "Currency" || row.type === "Number" ? "number" : "text",
                    })
                  : null;
                // 展示值经过格式化（如千分位/百分比），悬停可核对底层原始值，也解释“为何该行命中”
                const rawValueText =
                  row.rawValue === undefined || row.rawValue === null ? "" : String(row.rawValue);
                const rawValueTitle =
                  rawValueText && rawValueText !== row.displayValue ? `原始值：${rawValueText}` : undefined;

                return (
                  <React.Fragment key={row.key}>
                    <tr
                      className={`raw-row is-clickable ${isExpanded ? "is-expanded" : ""}`}
                      onClick={() => handleToggleRow(row.key)}
                      title="点击展开/收起计算公式与演练过程"
                    >
                      <td className="raw-label-cell" title={`Key: ${row.key} · 组: ${row.group}`}>
                        <span className="raw-chevron text-muted">
                          {isExpanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                        </span>
                        <span className="raw-label-text">
                          <HighlightText
                            text={row.label}
                            highlight={searchTokens}
                            highlightClassName="raw-search-hit"
                          />
                        </span>
                        <span className="raw-group-tag">
                          <HighlightText
                            text={row.group}
                            highlight={searchTokens}
                            highlightClassName="raw-search-hit"
                          />
                        </span>
                      </td>
                      <td className="raw-val-cell font-mono" title={rawValueTitle}>
                        <HighlightText
                          text={row.displayValue}
                          highlight={searchTokens}
                          className={row.displayValue === "—" ? "text-muted" : undefined}
                          highlightClassName="raw-search-hit"
                        />
                      </td>
                      <td className="raw-act-cell" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="raw-row-formula-btn"
                          aria-label={`查看 ${row.label} 计算公式与推演过程`}
                          onClick={() => handleToggleRow(row.key)}
                          title="查看计算公式与推演过程"
                        >
                          <Calculator size={11} />
                        </button>
                        <button
                          type="button"
                          className="raw-row-copy-btn"
                          aria-label={`复制 ${row.label}`}
                          onClick={() => handleCopySingle(row)}
                          title={`复制 ${row.label}: ${row.displayValue}`}
                        >
                          {copiedKey === row.key ? <Check size={11} className="text-success" /> : <Copy size={11} />}
                        </button>
                      </td>
                    </tr>

                    {isExpanded && formulaInfo && (
                      <tr className="raw-detail-row">
                        <td colSpan={3} className="raw-detail-container">
                          <div className="raw-calc-detail-card">
                            <div className="calc-card-header">
                              <div className="calc-card-title">
                                <strong>{row.label}</strong>
                                <span className="font-mono text-muted text-xs">
                                  (
                                  <HighlightText
                                    text={row.key}
                                    highlight={searchTokens}
                                    highlightClassName="raw-search-hit"
                                  />
                                  )
                                </span>
                                <span className="raw-group-tag">{row.group}</span>
                              </div>
                              <button
                                type="button"
                                className="calc-copy-btn"
                                onClick={() => handleCopyFormulaDetail(row, formulaInfo)}
                                title="复制字段定义与演算公式"
                              >
                                {copiedFormulaKey === row.key ? (
                                  <Check size={11} className="text-success" />
                                ) : (
                                  <Copy size={11} />
                                )}
                                <span>{copiedFormulaKey === row.key ? "已复制" : "复制计算过程"}</span>
                              </button>
                            </div>

                            <div className="calc-card-body">
                              <div className="calc-detail-line">
                                <span className="calc-detail-label">【业务口径与定义】</span>
                                <span className="calc-detail-desc">{formulaInfo.desc}</span>
                              </div>

                              {formulaInfo.formula && (
                                <div className="calc-detail-line">
                                  <span className="calc-detail-label">【计算公式】</span>
                                  <code className="calc-formula-box font-mono">{formulaInfo.formula}</code>
                                </div>
                              )}

                              {formulaInfo.steps && (
                                <div className="calc-detail-line">
                                  <span className="calc-detail-label">【当前数据代入演算】</span>
                                  <div className="calc-steps-box font-mono">{formulaInfo.steps}</div>
                                </div>
                              )}

                              <div className="calc-meta-bar">
                                <span>数据源: {formulaInfo.source || "底表数据源/BI快照"}</span>
                                {formulaInfo.ruleVersion && <span>规则版本: {formulaInfo.ruleVersion}</span>}
                                {formulaInfo.missingReason && (
                                  <span className="text-alarm">注意: {formulaInfo.missingReason}</span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            ) : (
              <tr>
                <td colSpan={3} className="raw-empty-cell text-muted">
                  {selectedGroup !== "all"
                    ? `当前分组「${selectedGroup}」下未找到匹配 “${searchQuery}” 的底表字段，可切换到「全部」再试`
                    : `未找到匹配 “${searchQuery}” 的底表字段`}
                  {searchTokens.length > 1 ? "，多个关键词需同时命中" : ""}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};