import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_LOCALE,
  LOCALE_STORAGE_KEY,
  getActiveLocale,
  getStoredLocale,
  normalizeAppLocale,
  setStoredLocale,
  tStatic,
  td,
  tfStatic,
  translateCountryScope,
  translateRoleLabel,
} from '../../client/src/i18n';

const CJK_RE = /[\u4e00-\u9fff]/;

describe('client i18n store and domain translator', () => {
  it('defaults to zh-CN and normalizes locale strings', () => {
    expect(DEFAULT_LOCALE).toBe('zh-CN');
    expect(normalizeAppLocale(undefined)).toBe('zh-CN');
    expect(normalizeAppLocale('zh')).toBe('zh-CN');
    expect(normalizeAppLocale('zh-CN')).toBe('zh-CN');
    expect(normalizeAppLocale('en')).toBe('en');
    expect(normalizeAppLocale('en-US')).toBe('en');
    expect(normalizeAppLocale('en_us')).toBe('en');
  });

  it('persists locale in localStorage when window is available', () => {
    const store = new Map<string, string>();
    const dispatchEvent = vi.fn();
    const originalWindow = globalThis.window;
    const originalDocument = globalThis.document;

    Object.assign(globalThis, {
      window: {
        localStorage: {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, val: string) => {
            store.set(key, val);
          },
        },
        dispatchEvent,
      },
      CustomEvent: class CustomEventPolyfill<T> {
        type: string;
        detail: T | undefined;
        constructor(type: string, init?: { detail?: T }) {
          this.type = type;
          this.detail = init?.detail;
        }
      },
      document: {
        documentElement: { lang: 'zh', dataset: {} as Record<string, string> },
        title: '',
      },
    });

    try {
      setStoredLocale('en');
      expect(store.get(LOCALE_STORAGE_KEY)).toBe('en');
      expect(getStoredLocale()).toBe('en');
      expect(getActiveLocale()).toBe('en');
      expect(tStatic('库存看板', 'Inventory HUD')).toBe('Inventory HUD');
      expect(globalThis.document.documentElement.lang).toBe('en');

      setStoredLocale('zh-CN');
      expect(store.get(LOCALE_STORAGE_KEY)).toBe('zh-CN');
      expect(getActiveLocale()).toBe('zh-CN');
      expect(tStatic('库存看板', 'Inventory HUD')).toBe('库存看板');
      expect(globalThis.document.documentElement.lang).toBe('zh-CN');
    } finally {
      Object.assign(globalThis, {
        window: originalWindow,
        document: originalDocument,
      });
    }
  });

  it('translates all server/demo-engine domain enums into English with zero leftover CJK', () => {
    const samples = [
      '泰国',
      '菲律宾',
      '印度尼西亚',
      '马来西亚',
      '越南',
      '汇总',
      '注塑',
      '冷粘',
      '经典黑',
      '米白',
      '深灰蓝',
      '橄榄绿',
      '砂岩棕',
      '赤焰红',
      '女鞋',
      '男鞋',
      '童鞋',
      '新品',
      '保留',
      '淘汰',
      '停用',
      '启用',
      '清货中',
      '待上架',
      '在售',
      'P0必下',
      '建议下单',
      '暂不下单',
      '✔下单',
      '×不下单',
      '⚪按50%下单',
      '⭐自填',
      '紧急发货',
      '发货预警',
      '紧急补货',
      '补货预警',
      'SKU断货',
      '30天内断货',
      '断货(30天外·仅提示)',
      '该色全淘汰',
      '特殊情况',
      '无销量不可判',
      '该色断货',
      '该色断码',
      '未预计断码',
      '海运快船',
      '陆运干线',
      '排期装箱中',
      '海外仓签收完成',
      '干线清关中',
      '成品-新款加工单',
      '成品-常规加工单',
      '已完结',
      '生产中',
      '库存充足',
      '库存预警且需要补单',
      '排产中',
      '系统管理员',
      '业务运营',
      '主数据维护',
      '只读访客',
      '配置变更审批',
      '补货采购预算审批',
      '每日库销群机器人',
      '方案 A · 仅保 P0 必下',
      '01-补货决策表',
      '02-注塑配码与手工调剂',
      '已完成多维表二轮调整直连回拉',
      '8.17 泰国女鞋标准曲线 (35-40码)',
      '泰国女鞋标准码段 (35-40码)',
      '泰国常规补货发运',
      'AST110 泰国 月度规划',
      '补货工作流-RW-20261216-01',
      '2026-12-16 周期补货决策批次',
      '38码',
      '断货 (2/6码)',
      'AST110-01-38 低于安全阈值，建议下单 120 双',
      '已同步 241 条脱敏示教配码规则（https://example.invalid/sheets/molding-rules）',
      '12.50 双/天',
      '泰国加权日均销量',
      '已配平',
      '未配平',
      '收集中',
      '待审批',
      '已生效',
      '款色码分析汇总表',
      '原图 (高清内嵌)',
      '预警且需补单',
      '警戒水位',
      '源表记录已作废，跳过',
      '该款在泰国已有款式定位「T1」，保持不变',
      '流转状态为「待审核」，未达「已流转品牌」，暂不触发',
      'AST110-01（TH）「确认」列值「未知值」无效，请选用标准下拉选项',
      'AST110-01（ID）最终下单量 15 不是 20 的倍数',
      'PO-123（无需求单号）',
      '合格阶段 50 / 在制阶段 30',
      '泰国当前真实日均 12.5 双/天',
      '计算逻辑：本地库存 ÷ 近30天销量',
      '偏离阈值必须为 1 至 100 的整数百分比。',
    ];

    for (const raw of samples) {
      const en = td(raw, 'en');
      expect(en, `Translation failed for "${raw}"`).not.toMatch(CJK_RE);
      expect(td(raw, 'zh-CN')).toBe(raw);
    }

    expect(translateCountryScope('TH', 'en', true)).toBe('TH');
    expect(translateCountryScope('泰国', 'en', false)).toBe('Thailand');
    expect(translateRoleLabel('系统管理员', 'en')).toBe('System Admin');
  });

  it('interpolates template variables cleanly', () => {
    expect(
      tfStatic('共 {count} 条（{country}）', '{count} items ({country})', {
        count: 18,
        country: 'Thailand',
      }, 'en'),
    ).toBe('18 items (Thailand)');
  });
});
