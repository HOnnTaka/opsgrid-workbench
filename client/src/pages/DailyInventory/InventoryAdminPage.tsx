import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useNavigate } from 'react-router-dom';
import { getActiveLocale, tdStatic, tfStatic, tStatic, useLocale, type AppLocale } from '@/i18n';
import { UniversalLink } from '@/platform-kit/components/UniversalLink';
import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import { logger } from '@/platform-kit/logger';
import {
  AlertCircle,
  BellRing,
  Database,
  ExternalLink,
  Bot,
  Clock,
  History,
  Info,
  KeyRound,
  LoaderCircle,
  MessageSquareText,
  Pencil,
  Play,
  Plus,
  Power,
  RefreshCw,
  Save,
  Send,
  Settings2,
  ShieldCheck,
  ShieldAlert,
  Star,
  Trash2,
  X,
  Zap,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { scheduleCenterSelectedInContainer } from '@/lib/horizontal-scroll';
import { UserSelect } from '@/components/business-ui/user-select';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import ImagePreviewModal, { useImagePreview } from './ImagePreviewModal';
import { resolveLatestSnapshotManifest } from './snapshot-update';
import { publishSnapshotRefreshHint } from './snapshot-refresh-sync';
import { errorMessage, isSnapshotGenerationPending } from './inventory-admin-error';
import { getInventoryHttpErrorResponse } from './inventory-session-read';
import type { SnapshotManifest } from './types';
import { DEFAULT_SYNC_SCHEDULE_CONFIG, type SyncScheduleConfig, type UpdateSyncScheduleConfigInput } from '@shared/api.interface';
import { SYNC_SCHEDULE_CONFIG_ENDPOINT, publishSyncScheduleConfig } from './schedule-config-sync';
import { INVENTORY_ROLE_LABELS, type InventoryRole } from '@shared/inventory-access';
import './inventory-admin-page.css';
import ApprovalManager from './ApprovalManager';
import RobotManager, { type WebhookBot } from './RobotManager';
import RoleMemberManager from './RoleMemberManager';
import RoleManagementGuideModal from './RoleManagementGuideModal';
import {
  ColorReviewRuleEditor,
  ColorReviewImagePreviewCard,
} from './ColorReviewMessageEditor';
import {
  COLOR_REVIEW_COUNTRIES,
  COLOR_REVIEW_NOTIFICATION_ENDPOINT,
  mergeCountryDestinations,
  resolveColorReviewRule,
  validateColorReviewRule,
  type ColorReviewCountryCode,
  type ColorReviewCountryDestinations,
  type ColorReviewNotificationConfig,
  type ColorReviewTemplateContext,
} from '@shared/color-review-notification';
import { Image } from '@client/src/components/ui/image';
import { INVENTORY_ROUTES } from '../../routes/inventory-routes';
import { triggerHistoryBaseBackfill } from './history-base-sales-service';
import { useDailyInventoryData } from './DailyInventoryProvider';
import CalculationConfigPage from './CalculationConfigPage';
import {
  useColorReviewRule,
  getColorReviewRuleConfig,
  saveColorReviewRuleConfig,
  subscribeColorReviewRule,
  clearColorRatioReviewCache,
} from './allocation-config-service';
import {
  formatBotDestinationId,
  extractRobotId,
  type BusinessNotificationResult,
} from '@shared/inventory-notifications';

const PLATFORM_ROLE_MANAGEMENT_URL = 'https://example.invalid/opsgrid/roles';

const DEFAULT_WEBHOOK_BOT_ID = 'bot:default';
const DEFAULT_WEBHOOK_BOT_NAME = '每日库销群机器人';

type Access = {
  role: InventoryRole | null;
  canManage: boolean;
  authenticated?: boolean;
  userId: string | null;
  userName: string | null;
  roles?: InventoryRole[];
  tenantId?: string | number | null;
  appId?: string | null;
  roleManageUrl?: string | null;
};
type SnapshotRow = {
  version: string;
  manifestVersion?: string;
  snapshotDate: string;
  status: string;
  checksum: string;
  generatedAt: string;
  createdAt: string;
  active: boolean;
};
type PushTemplateType = 'text' | 'card' | 'image';
type PushTriggerType = 'scheduled' | 'first_daily_update';
type PushDestination = {
  type: 'user' | 'group';
  id: string;
  /** 内部数字 chatID，仅用于前端反查群组信息；发送使用 id（oc_ 开头的 openChatID）。 */
  chatId?: string;
  /** 群组显示名称，加载时直接回显，避免依赖内部数字 chatID 反查。 */
  name?: string;
  /** 历史配置只读兼容，发送时严格剔除凭据 */
  url?: string;
  /** 历史配置只读兼容，发送时严格剔除凭据 */
  secret?: string;
};
type PushConfig = {
  id: string;
  name: string;
  kind: 'daily' | 'country';
  country: string | null;
  chatId: string;
  destinations?: PushDestination[] | null;
  triggerType: PushTriggerType;
  scheduleTime: string;
  timezone: string;
  enabled: boolean;
  templateType: PushTemplateType;
  template: string;
  retryLimit: number;
};
type PushDraft = Omit<PushConfig, 'id' | 'chatId' | 'destinations'> & {
  recipientUserIds: string[];
  recipientGroupIds: string[];
  recipientGroupNames: string[];
};
type PushPreview = {
  templateType: PushTemplateType;
  content: string;
  imageData?: {
    date: string;
    snapshotDate: string;
    version: string;
    generatedAt: string;
    totalInventory: number;
    totalAvailable: number;
    allocatedInTransit: number;
    productionInTransit: number;
    sales30d: number;
    sales7d: number;
    availableStockSalesRatio: number;
    riskSkuCount: number;
    reorderSkuCount: number;
    slowMovingSkuCount: number;
    totalCost: number;
    availableInventoryValue: number;
    totalInventoryValue: number;
    totalReorderQuantity: number;
    reorderBudget: number;
    previewImage: string;
    countries: Array<{
      name: string;
      inventory: number;
      inTransit: number;
      production: number;
      sales30d: number;
      sales7d: number;
      ratio: number;
    }>;
    risks: Array<{
      sku: string;
      label: string;
      inventory: number;
      sales30d: number;
      riskLevel: string;
    }>;
    snapshotLink: string;
  };
};
type Tab =
  | 'calculation'
  | 'snapshots'
  | 'push'
  | 'robots'
  | 'approval'
  | 'members';
type ActionKey =
  | 'save'
  | 'preview'
  | 'test'
  | 'send'
  | 'delete'
  | 'new';

function formatShanghaiDateTime(
  value: string,
  locale: AppLocale = getActiveLocale(),
): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(locale === 'en' ? 'en-US' : 'zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour12: false,
  });
}

const tabs: Array<{
  id: Tab;
  label: string;
  labelEn: string;
  icon: typeof History;
}> = [
    { id: 'calculation', label: '计算配置', labelEn: 'Calculation Rules', icon: Settings2 },
    { id: 'snapshots', label: '快照管理', labelEn: 'Snapshots', icon: History },
    { id: 'push', label: '摘要推送', labelEn: 'Digest Push', icon: MessageSquareText },
    { id: 'robots', label: '机器人管理', labelEn: 'Bots', icon: Bot },
    { id: 'approval', label: '审批中心', labelEn: 'Approvals', icon: ShieldCheck },
    { id: 'members', label: '角色成员', labelEn: 'Role Members', icon: Users },
  ];
function createEmptyPush(userId: string | null): PushDraft {
  return {
    name: tStatic('每日库存图片摘要', 'Daily Inventory Image Digest'),
    kind: 'daily',
    country: null,
    recipientUserIds: userId ? [userId] : [],
    recipientGroupIds: [],
    recipientGroupNames: [],
    triggerType: 'first_daily_update',
    scheduleTime: '09:00',
    timezone: 'Asia/Shanghai',
    enabled: false,
    templateType: 'image',
    template: '',
    retryLimit: 3,
  };
}

export function normalizeRecipientIds(value: unknown): string[] {
  const values = Array.isArray(value) ? value : value == null ? [] : [value];

  return Array.from(
    new Set(
      values
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          if (!item || typeof item !== 'object') return '';

          const record = item as Record<string, unknown>;
          return String(
            record.id ||
            record.user_id ||
            record.userId ||
            record.chatID ||
            record.chatId ||
            '',
          ).trim();
        })
        .filter(Boolean),
    ),
  );
}

function readDestinations(
  chatId: string,
  destinations?: PushDestination[] | null,
  migrateImageGroups = false,
) {
  const normalized = Array.isArray(destinations)
    ? destinations
      .filter(
        (destination) =>
          destination &&
          (destination.type === 'user' || destination.type === 'group') &&
          Boolean(destination.id),
      )
      .map((d) => {
        let id = String(d.id || '').trim();
        if (d.type === 'user' && id.startsWith('user:')) id = id.slice(5).trim();
        if (d.type === 'group' && id.startsWith('group:')) id = id.slice(6).trim();
        return { ...d, id };
      })
    : [];
  const rawChatId = String(chatId || '').trim();
  const legacy: PushDestination[] =
    normalized.length > 0
      ? normalized
      : [
        rawChatId.startsWith('user:')
          ? { type: 'user' as const, id: rawChatId.slice(5).trim() }
          : {
            type: 'group' as const,
            id: rawChatId.startsWith('group:') ? rawChatId.slice(6).trim() : rawChatId,
          },
      ].filter((destination) => Boolean(destination.id));
  return {
    recipientUserIds: legacy
      .filter((destination) => destination.type === 'user')
      .map((destination) => destination.id),
    recipientGroupIds: legacy
      .filter((destination) => destination.type === 'group')
      .map((destination) => {
        if (destination.url) return destination.id;
        if (
          migrateImageGroups &&
          (destination.id.startsWith('oc_') ||
            destination.id.startsWith('http://') ||
            destination.id.startsWith('https://') ||
            destination.id.includes('/hook/'))
        ) {
          return DEFAULT_WEBHOOK_BOT_ID;
        }
        return destination.id;
      }),
    recipientGroupNames: legacy
      .filter((destination) => destination.type === 'group')
      .map((destination) => {
        if (destination.name) return destination.name;
        if (
          migrateImageGroups &&
          (destination.id.startsWith('oc_') ||
            destination.id.startsWith('http://') ||
            destination.id.startsWith('https://') ||
            destination.id.includes('/hook/'))
        ) {
          return DEFAULT_WEBHOOK_BOT_NAME;
        }
        return destination.name || destination.chatId || destination.id;
      }),
  };
}

function maskUrl(url?: string): string {
  if (!url) return '';
  const match = url.match(/\/hook\/([a-zA-Z0-9_-]+)/);
  const token = match ? match[1] : '';
  return token.length > 8
    ? `.../hook/${token.slice(0, 4)}****${token.slice(-4)}`
    : '.../hook/****';
}

function pushPayload(draft: PushDraft, availableBots: WebhookBot[] = []) {
  const { recipientUserIds, recipientGroupIds, recipientGroupNames, ...config } = draft;
  const botsMap = new Map<string, WebhookBot>(availableBots.map((b) => [b.id, b]));
  const destinations: PushDestination[] = [
    ...recipientUserIds.map((id) => {
      const cleanId = id.startsWith('user:') ? id.slice(5).trim() : id.trim();
      return { type: 'user' as const, id: cleanId };
    }),
    ...recipientGroupIds.map((id, index) => {
      const cleanId = id.startsWith('group:') ? id.slice(6).trim() : id.trim();
      const bot = botsMap.get(id) || botsMap.get(cleanId);
      return {
        type: 'group' as const,
        id: cleanId,
        ...(recipientGroupNames[index] || bot?.name ? { name: recipientGroupNames[index] || bot?.name } : {}),
      };
    }),
  ].filter((d) => Boolean(d.id));
  const first = destinations[0];
  return {
    ...config,
    ...(config.templateType === 'image' ? { kind: 'daily', country: null } : {}),
    destinations,
    destinationType: first?.type,
    destinationId: first?.id,
  };
}

async function request<T>(
  method: 'get' | 'post' | 'patch' | 'delete',
  url: string,
  data?: unknown,
): Promise<T> {
  const response = await axiosForBackend.request<T>({ method, url, data });
  return response.data;
}

function BusyLabel({
  busy,
  icon: Icon,
  children,
}: {
  busy: boolean;
  icon: typeof History;
  children: string;
}) {
  return (
    <>
      {busy ? (
        <LoaderCircle className="admin-spinner" size={14} />
      ) : (
        <Icon size={14} />
      )}
      {children}
    </>
  );
}

let cachedAccess: Access | undefined;
let accessPromise: Promise<Access> | undefined;

function fetchAccess(): Promise<Access> {
  if (cachedAccess) return Promise.resolve(cachedAccess);
  if (!accessPromise) {
    accessPromise = request<Access>('get', '/api/inventory-access/me')
      .then((next) => {
        cachedAccess = next;
        return next;
      })
      .catch(() => {
        const fallback: Access = {
          role: null,
          canManage: false,
          authenticated: false,
          userId: null,
          userName: null,
        };
        return fallback;
      })
      .finally(() => {
        accessPromise = undefined;
      });
  }
  return accessPromise;
}

let cachedSnapshotRows: SnapshotRow[] | undefined;
let cachedSnapshotManifest: SnapshotManifest | undefined;
let snapshotDataPromise:
  | Promise<[SnapshotRow[], SnapshotManifest | undefined]>
  | undefined;

function fetchSnapshotHistoryData(
  force = false,
): Promise<[SnapshotRow[], SnapshotManifest | undefined]> {
  if (force) {
    cachedSnapshotRows = undefined;
    cachedSnapshotManifest = undefined;
  }
  if (!snapshotDataPromise || force) {
    snapshotDataPromise = Promise.all([
      request<SnapshotRow[]>('get', '/api/daily-inventory/history?limit=50'),
      request<SnapshotManifest>('get', '/api/daily-inventory/manifest').catch(
        (err: unknown) => {
          if (getInventoryHttpErrorResponse(err)?.status === 404) {
            return undefined;
          }
          throw err;
        },
      ),
    ])
      .then(([rows, manifest]): [SnapshotRow[], SnapshotManifest | undefined] => {
        cachedSnapshotRows = rows;
        cachedSnapshotManifest = manifest;
        return [rows, manifest];
      })
      .finally(() => {
        snapshotDataPromise = undefined;
      });
  }
  return snapshotDataPromise;
}

let cachedColorReviewDays: number[] | undefined;

function normalizeColorReviewDays(days?: readonly number[] | null): number[] | undefined {
  if (!Array.isArray(days) || days.length === 0) return undefined;
  const valid = days.filter((day) => Number.isInteger(day) && day >= 1 && day <= 31);
  return valid.length > 0 ? [...new Set(valid)].sort((a, b) => a - b) : undefined;
}

const CalculationConfigTab = memo(function CalculationConfigTab({
  isActive,
}: {
  isActive: boolean;
}) {
  const { configs } = useDailyInventoryData();
  const [colorReviewDays, setColorReviewDays] = useState<number[] | undefined>(
    () => cachedColorReviewDays ?? normalizeColorReviewDays(getColorReviewRuleConfig().scheduleDays),
  );
  const reviewDaysGenRef = useRef(0);

  useEffect(() => {
    return subscribeColorReviewRule((next) => {
      reviewDaysGenRef.current += 1;
      const normalized = normalizeColorReviewDays(next.scheduleDays);
      if (normalized) {
        cachedColorReviewDays = normalized;
        setColorReviewDays(normalized);
      }
    });
  }, []);

  useEffect(() => {
    if (!isActive) return;
    let active = true;
    const gen = ++reviewDaysGenRef.current;
    request<ColorReviewNotificationConfig | null>('get', COLOR_REVIEW_NOTIFICATION_ENDPOINT)
      .then((saved) => {
        if (!active || !saved || gen !== reviewDaysGenRef.current) return;
        const normalized = normalizeColorReviewDays(resolveColorReviewRule(saved).scheduleDays);
        if (normalized) {
          cachedColorReviewDays = normalized;
          setColorReviewDays(normalized);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [isActive]);

  return (
    <CalculationConfigPage
      configs={configs}
      isActive={isActive}
      colorReviewDays={colorReviewDays}
    />
  );
});

export default function InventoryAdminPage() {
  const { t, tr } = useLocale();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab') as Tab | null;
  const requestId = searchParams.get('requestId') || undefined;
  const navigate = useNavigate();
  const location = useLocation();

  const validTabs: Tab[] = [
    'calculation',
    'snapshots',
    'push',
    'robots',
    'approval',
    'members',
  ];
  const initialTab: Tab = requestedTab && validTabs.includes(requestedTab)
    ? requestedTab
    : 'calculation';

  const [tab, setTab] = useState<Tab>(initialTab);
  const [mountedTabs, setMountedTabs] = useState<Set<Tab>>(
    () => new Set(['calculation', initialTab]),
  );
  const [access, setAccess] = useState<Access | undefined>(() => cachedAccess);
  const [loading, setLoading] = useState<boolean>(() => !cachedAccess);
  const [showRoleGuide, setShowRoleGuide] = useState(false);
  // 全站保活下系统管理不会重新挂载：默认页签只在本次会话首次进入时生效，之后保持当前页签。
  const adminEnteredRef = useRef(false);
  const adminTabsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return scheduleCenterSelectedInContainer(
      adminTabsRef.current,
      'button.active',
      'smooth',
    );
  }, [tab]);

  useEffect(() => {
    if (requestedTab && validTabs.includes(requestedTab)) {
      setTab(requestedTab);
      setMountedTabs((current) => new Set(current).add(requestedTab));
    }
  }, [requestedTab]);

  useEffect(() => {
    if (adminEnteredRef.current) return;
    if (location.pathname !== INVENTORY_ROUTES.admin) return;
    adminEnteredRef.current = true;
    // 仅本次会话首次打开时落到首位「计算配置」；显式深链 ?tab=xxx 优先，后续切页再回来保持当前页签。
    if (requestedTab && validTabs.includes(requestedTab)) return;
    setTab('calculation');
    setMountedTabs((current) => new Set(current).add('calculation'));
  }, [location.pathname, requestedTab]);

  useEffect(() => {
    // 系统管理对全部登录角色开放只读查看；权限核验失败或未登录时不预取后台数据
    const canView = cachedAccess?.authenticated === true;
    if (canView) {
      void fetchSnapshotHistoryData().catch((prefetchErr: unknown) => {
        logger.warn('预取快照历史失败', prefetchErr);
      });
    }

    if (cachedAccess) {
      return;
    }

    fetchAccess()
      .then((next) => {
        setAccess(next);
        if (next.authenticated) {
          void fetchSnapshotHistoryData().catch((prefetchErr: unknown) => {
            logger.warn('预取快照历史失败', prefetchErr);
          });
        }
      })
      .finally(() => setLoading(false));
  }, [requestedTab]);

  const selectTab = (next: Tab) => {
    setTab(next);
    setMountedTabs((current) => new Set(current).add(next));
    // 页签不写入 URL：从其它页面重新进入系统管理时始终回到「快照管理」；显式深链 ?tab= 仍生效。
    if (searchParams.has('tab') || searchParams.has('requestId')) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('tab');
      nextParams.delete('requestId');
      setSearchParams(nextParams, { replace: true });
    }
  };

  if (loading)
    return (
      <div className="lt-loading-placeholder" aria-live="polite">
        <div className="lt-loading-spinner" aria-hidden="true">
          <span className="spinner-inner" />
        </div>
        <strong>{t('正在打开 系统管理', 'Opening System Admin')}</strong>
        <span>{t('核验管理权限与历史快照…', 'Verifying admin permissions and snapshot history…')}</span>
      </div>
    );
  const canManage = access?.canManage === true;
  const isAuthenticated = access?.authenticated === true;
  const roleLabel = access?.role
    ? tr(INVENTORY_ROLE_LABELS[access.role])
    : t('未登录', 'Not Signed In');
  // 全部登录角色均可查看系统管理各页签；成员增删、配置保存等写操作仍由 canManage 单独把关
  const visibleTabs = tabs;

  if (!isAuthenticated) {
    return (
      <section className="inventory-admin-page inventory-admin-denied">
        <div className="admin-header-row">
          <div className="admin-denied-header-badge">
            <ShieldAlert size={15} />
            <span>{t('系统管理受限模式', 'System Admin Restricted Mode')}</span>
          </div>
          <div className="admin-header-actions">
            <button
              type="button"
              className="admin-role admin-role-clickable"
              onClick={() => setShowRoleGuide(true)}
              title={t('点击查看当前账号权限与授权指引', 'Click to view your role permissions and access guide')}
            >
              <ShieldAlert size={14} />
              <span>{roleLabel} {t('(无管理权限)', '(No Admin Permission)')}</span>
            </button>
          </div>
        </div>

        <div className="admin-denied-card" role="alert">
          <div className="admin-denied-icon-wrap">
            <ShieldAlert size={44} className="admin-denied-icon" />
          </div>
          <h2 className="admin-denied-title">{t('无法访问系统管理页', 'Cannot Access System Admin')}</h2>
          <p className="admin-denied-desc">
            {t('当前账号未登录或权限校验失败，无法打开系统管理页。', 'Your account is not signed in or failed permission verification.')}
          </p>
          <div className="admin-denied-info-box">
            <Info size={16} />
            <span>
              {t(
                '系统管理页对全部登录成员开放只读查看，涵盖计算配置、快照管理、摘要推送、机器人、审批中心与角色成员；配置修改与成员增删仅',
                'Signed-in members have read-only access to Calculation Rules, Snapshots, Digest Push, Bots, Approvals, and Role Members; editing configs and managing members require ',
              )}
              <strong>{t('管理员', 'Administrator')}</strong>
              {t('可操作。', ' permissions.')}
            </span>
          </div>
          <div className="admin-denied-actions">
            <button
              type="button"
              className="hud-btn hud-btn-primary admin-denied-btn"
              onClick={() => navigate(INVENTORY_ROUTES.operations)}
            >
              {t('返回库销看板', 'Back to Dashboard')}
            </button>
            <button
              type="button"
              className="hud-btn hud-btn-ghost admin-denied-btn"
              onClick={() => setShowRoleGuide(true)}
            >
              <ExternalLink size={14} />
              <span>{t('查看角色配置指引', 'View Role Setup Guide')}</span>
            </button>
          </div>
        </div>

        <RoleManagementGuideModal
          isOpen={showRoleGuide}
          onClose={() => setShowRoleGuide(false)}
          userName={access?.userName}
          userId={access?.userId}
          role={access?.role}
          canManage={false}
          roleManageUrl={PLATFORM_ROLE_MANAGEMENT_URL}
        />
      </section>
    );
  }

  return (
    <section className="inventory-admin-page">
      <div className="admin-header-row">
        <div
          ref={adminTabsRef}
          className="admin-tabs"
          style={{
            '--admin-tab-index': Math.max(
              0,
              visibleTabs.findIndex((item) => item.id === tab),
            ),
            '--admin-tab-count': visibleTabs.length,
          } as React.CSSProperties}
          role="tablist"
          aria-label={t('系统管理', 'System Admin')}
        >
          <span className="admin-tab-indicator" aria-hidden="true" />
          {visibleTabs.map(({ id, label, labelEn, icon: Icon }) => (
            <button
              id={`admin-tab-${id}`}
              key={id}
              className={tab === id ? 'active' : ''}
              role="tab"
              aria-controls={`admin-panel-${id}`}
              aria-selected={tab === id}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => selectTab(id)}
            >
              <Icon size={15} />
              {t(label, labelEn)}
            </button>
          ))}
        </div>
        <div className="admin-header-actions">
          <UniversalLink
            to={PLATFORM_ROLE_MANAGEMENT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="admin-platform-link"
            title={t('前往 OpsGrid 控制台管理角色与权限配置页面', 'Open OpsGrid Console to manage roles & permissions')}
          >
            <ExternalLink size={13} />
            <span>{t('前往控制台管理角色', 'Manage Roles in Console')}</span>
          </UniversalLink>
          <button
            type="button"
            className="admin-role admin-role-clickable"
            onClick={() => setShowRoleGuide(true)}
            title={t('点击查看当前账号权限与授权指引', 'Click to view your role permissions and access guide')}
          >
            <ShieldCheck size={14} />
            {roleLabel}
          </button>
        </div>
      </div>
      {mountedTabs.has('calculation') && (
        <div
          id="admin-panel-calculation"
          className={`admin-tab-panel calculation-tab-panel ${tab === 'calculation' ? 'active' : ''}`}
          role="tabpanel"
          aria-labelledby="admin-tab-calculation"
          hidden={tab !== 'calculation'}
        >
          <CalculationConfigTab isActive={tab === 'calculation'} />
        </div>
      )}
      {mountedTabs.has('snapshots') && (
        <div
          id="admin-panel-snapshots"
          className={`admin-tab-panel ${tab === 'snapshots' ? 'active' : ''}`}
          role="tabpanel"
          aria-labelledby="admin-tab-snapshots"
          hidden={tab !== 'snapshots'}
        >
          <SnapshotManager canManage={Boolean(access?.canManage)} />
        </div>
      )}
      {mountedTabs.has('push') && (
        <div
          id="admin-panel-push"
          className={`admin-tab-panel push-tab-panel ${tab === 'push' ? 'active' : ''}`}
          role="tabpanel"
          aria-labelledby="admin-tab-push"
          hidden={tab !== 'push'}
        >
          <PushManager access={access} onNavigateToRobots={() => selectTab('robots')} />
        </div>
      )}
      {mountedTabs.has('robots') && (
        <div
          id="admin-panel-robots"
          className={`admin-tab-panel ${tab === 'robots' ? 'active' : ''}`}
          role="tabpanel"
          aria-labelledby="admin-tab-robots"
          hidden={tab !== 'robots'}
        >
          <RobotManager canManage={Boolean(access?.canManage)} />
        </div>
      )}
      {mountedTabs.has('approval') && (
        <div
          id="admin-panel-approval"
          className={`admin-tab-panel ${tab === 'approval' ? 'active' : ''}`}
          role="tabpanel"
          aria-labelledby="admin-tab-approval"
          hidden={tab !== 'approval'}
        >
          <ApprovalManager access={access} initialRequestId={requestId} />
        </div>
      )}
      {mountedTabs.has('members') && (
        <div
          id="admin-panel-members"
          className={`admin-tab-panel ${tab === 'members' ? 'active' : ''}`}
          role="tabpanel"
          aria-labelledby="admin-tab-members"
          hidden={tab !== 'members'}
        >
          <RoleMemberManager readOnly={!canManage} />
        </div>
      )}
      <RoleManagementGuideModal
        isOpen={showRoleGuide}
        onClose={() => setShowRoleGuide(false)}
        userName={access?.userName}
        userId={access?.userId}
        role={access?.role}
        canManage={Boolean(access?.canManage)}
        roleManageUrl={PLATFORM_ROLE_MANAGEMENT_URL}
      />
    </section>
  );
}

function ColorReviewScheduleConfigCard({ canManage = false }: { canManage?: boolean }) {
  const { t, tf } = useLocale();
  const [reviewRule, updateReviewRule] = useColorReviewRule();

  const handleUpdate = (updates: Parameters<typeof updateReviewRule>[0]) => {
    if (!canManage) return;
    updateReviewRule(updates);
    toast.success(t('复核提醒规则设置已更新并已同步系统配置', 'Review reminder rule updated and synced'));
  };

  const scheduleDaysKey = reviewRule.scheduleDays.join(',');

  return (
    <div className="sync-schedule-card" style={{ marginBottom: 16 }}>
      <div className="sync-schedule-header">
        <div className="sync-schedule-title-area">
          <div className="sync-schedule-title">
            <BellRing size={16} className="text-primary" />
            <strong>{t('颜色比例定期复核与偏离预警通知', 'Scheduled Color Ratio Review & Deviation Alert')}</strong>
            <span className="sync-mode-badge targeted">
              {tf('{days}日 · 偏离阈值 >{threshold}%', 'Days {days} · Threshold >{threshold}%', {
                days: reviewRule.scheduleDays.join('/'),
                threshold: reviewRule.divergenceThreshold,
              })}
            </span>
          </div>
          <p className="sync-schedule-desc">
            {t(
              '在设定执行日自动比对销量批次，当款色 30 天销量较上期波动超过设定阈值时触发群通知，并在比例维护页标注异动与 30d/90d 参考建议，由运营复核确认。',
              'Automatically compares sales batches on scheduled review dates; triggers group alerts when 30d color sales fluctuate beyond threshold and flags 30d/90d guidance on the Allocation page.',
            )}
          </p>
        </div>
      </div>

      <div className="sync-schedule-body" style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--card-border, rgba(27, 43, 43, 0.12))' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 11, color: 'var(--muted-foreground)', marginBottom: 6 }}>{t('定期复核执行日：', 'Scheduled Review Days:')}</div>
            <div style={{ display: 'flex', gap: 8 }}>
              {[
                { label: t('每月 5/20 日', '5th & 20th monthly'), days: [5, 20] },
                { label: t('每月 1/15 日', '1st & 15th monthly'), days: [1, 15] },
                { label: t('每周一', 'Weekly Mon'), days: [1, 8, 15, 22] },
              ].map((opt) => {
                const isSelected = scheduleDaysKey === opt.days.join(',');
                return (
                  <button
                    key={opt.days.join(',')}
                    type="button"
                    disabled={!canManage}
                    onClick={() => handleUpdate({ scheduleDays: opt.days })}
                    className={`hud-btn ${isSelected ? 'hud-btn-primary' : 'hud-btn-ghost'}`}
                    style={{ fontSize: 11, padding: '4px 10px', height: 26 }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 11, color: 'var(--muted-foreground)', marginBottom: 6 }}>{t('销量波动偏离预警阈值：', 'Sales Deviation Alert Threshold:')}</div>
            <div style={{ display: 'flex', gap: 8 }}>
              {[15, 20, 25, 30].map((th) => {
                const isSelected = reviewRule.divergenceThreshold === th;
                return (
                  <button
                    key={th}
                    type="button"
                    disabled={!canManage}
                    onClick={() => handleUpdate({ divergenceThreshold: th })}
                    className={`hud-btn ${isSelected ? 'hud-btn-primary' : 'hud-btn-ghost'}`}
                    style={{ fontSize: 11, padding: '4px 10px', height: 26 }}
                  >
                    ≥ {th}%
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function SyncScheduleConfigCard({ canManage = false, initialConfig }: {
  canManage?: boolean;
  initialConfig?: SyncScheduleConfig;
}) {
  const { t, tf } = useLocale();
  const [loading, setLoading] = useState(!initialConfig);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<SyncScheduleConfig>(initialConfig ?? DEFAULT_SYNC_SCHEDULE_CONFIG);
  const [hoursInput, setHoursInput] = useState(
    (initialConfig ?? DEFAULT_SYNC_SCHEDULE_CONFIG).scheduleHours.join(", "),
  );
  const [cronInput, setCronInput] = useState(
    (initialConfig ?? DEFAULT_SYNC_SCHEDULE_CONFIG).cronMinutes.join(", "),
  );
  const [loadError, setLoadError] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    // 仅在首次初始化时使用 manifest 配置，后续刷新不得覆盖正在编辑的表单。
    if (initialConfig) return;
    let active = true;
    request<SyncScheduleConfig>("get", SYNC_SCHEDULE_CONFIG_ENDPOINT)
      .then((data) => {
        if (!active || !data) return;
        setConfig(data);
        setHoursInput((data.scheduleHours || DEFAULT_SYNC_SCHEDULE_CONFIG.scheduleHours).join(", "));
        setCronInput((data.cronMinutes || DEFAULT_SYNC_SCHEDULE_CONFIG.cronMinutes).join(", "));
        setLoadError(false);
      })
      .catch((err) => {
        logger.warn("Failed to load schedule config", err);
        if (active) setLoadError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async () => {
    if (!canManage || saving || loadError) return;
    setSaving(true);
    try {
      const parsedHours = Array.from(
        new Set(
          hoursInput
            .split(/[,，\s]+/)
            .map((s) => Number.parseInt(s.trim(), 10))
            .filter((n) => !Number.isNaN(n) && n >= 0 && n <= 23)
        )
      ).sort((a, b) => a - b);

      const parsedCronMinutes = Array.from(
        new Set(
          cronInput
            .split(/[,，\s]+/)
            .map((s) => Number.parseInt(s.trim(), 10))
            .filter((n) => !Number.isNaN(n) && n >= 0 && n <= 59)
        )
      ).sort((a, b) => a - b);

      if (parsedHours.length === 0) {
        toast.error(t("请至少指定一个有效同步整点小时（0~23）", "Specify at least one valid hour (0–23)"));
        setSaving(false);
        return;
      }

      const payload: UpdateSyncScheduleConfigInput = {
        mode: "targeted",
        scheduleHours: parsedHours,
        cronMinutes:
          parsedCronMinutes.length > 0
            ? parsedCronMinutes
            : DEFAULT_SYNC_SCHEDULE_CONFIG.cronMinutes,
        probeDelaySeconds: config.probeDelaySeconds,
      };

      const updated = await request<SyncScheduleConfig>("post", SYNC_SCHEDULE_CONFIG_ENDPOINT, payload);
      setConfig(updated);
      setHoursInput(updated.scheduleHours.join(", "));
      setCronInput(updated.cronMinutes.join(", "));
      publishSyncScheduleConfig(updated);
      toast.success(t("页面更新探测配置已保存。", "Page update probe schedule saved."));
    } catch (err) {
      toast.error(errorMessage(err, t("保存调度配置失败", "Failed to save schedule config")));
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setConfig(DEFAULT_SYNC_SCHEDULE_CONFIG);
    setHoursInput(DEFAULT_SYNC_SCHEDULE_CONFIG.scheduleHours.join(", "));
    setCronInput(DEFAULT_SYNC_SCHEDULE_CONFIG.cronMinutes.join(", "));
    toast.info(t("已恢复为系统默认推荐配置，点击保存后生效。", "Restored default recommendations. Click Save to apply."));
  };

  const probeDelaySeconds =
    config.probeDelaySeconds ?? DEFAULT_SYNC_SCHEDULE_CONFIG.probeDelaySeconds;
  const formattedProbeDelay = `T+${Math.floor(probeDelaySeconds / 60)}:${String(
    probeDelaySeconds % 60,
  ).padStart(2, "0")}`;

  return (
    <div className="sync-schedule-card">
      <div className="sync-schedule-header">
        <div className="sync-schedule-title-area">
          <div className="sync-schedule-title">
            <Clock size={16} className="text-primary" />
            <strong>{t("页面数据更新探测", "Page Refresh Probe Schedule")}</strong>
            <span className="sync-mode-badge targeted">
              {tf("靶向探测模式 ({delay})", "Targeted Probe ({delay})", { delay: formattedProbeDelay })}
            </span>
          </div>
          <p className="sync-schedule-desc">
            {t(
              "按计划时段检查已发布快照，发现新版后自动更新页面。快照生成周期可在控制台自动化任务中配置。",
              "Checks published snapshots on schedule and refreshes the page automatically when a new version is ready. Generation jobs are configured in console automations.",
            )}
          </p>
        </div>
        <div className="sync-schedule-actions">
          <button
            type="button"
            className="hud-btn hud-btn-ghost"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? t("收起配置", "Collapse") : t("展开可编辑配置", "Configure Schedule")}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="sync-schedule-body">
          {loadError && (
            <div className="sync-load-error" role="alert">
              <AlertCircle size={14} />
              <span>
                {t(
                  "调度配置读取失败，当前显示的是系统默认值。为避免覆盖服务端配置，保存已禁用，请刷新页面重试。",
                  "Failed to load schedule config; displaying defaults. Saving is disabled to prevent overwriting server config — refresh and retry.",
                )}
              </span>
            </div>
          )}
          <div className="sync-params-grid">
            <div className="sync-param-item full-width">
              <label className="sync-field-label">
                {t("每日探测计划整点小时（0~23，逗号分隔）：", "Scheduled Probe Hours (0–23, comma-separated):")}
              </label>
              <input
                type="text"
                className="admin-input"
                value={hoursInput}
                onChange={(e) => setHoursInput(e.target.value)}
                placeholder={t("如: 0, 1, 2, ..., 23", "e.g., 0, 1, 2, ..., 23")}
                disabled={!canManage}
              />
              <span className="sync-param-tip">
                {tf("当前配置了 {count} 个计划窗口。", "{count} scheduled window(s) configured.", {
                  count: hoursInput.split(/[,，\s]+/).filter(Boolean).length,
                })}
              </span>
            </div>

            <div className="sync-param-item">
              <label className="sync-field-label">
                {t("页面探测阶梯（整点后分钟，逗号分隔）：", "Probe Offsets (minutes past hour, comma-separated):")}
              </label>
              <input
                type="text"
                className="admin-input"
                value={cronInput}
                onChange={(e) => setCronInput(e.target.value)}
                placeholder={t("如: 5, 6, 8, 10", "e.g., 5, 6, 8, 10")}
                disabled={!canManage}
              />
              <span className="sync-param-tip">
                {t("按这些时间检查已发布快照；本配置不会更改平台自动化的生成时间。", "Polls published snapshots at these offsets; does not alter automation job times.")}
              </span>
            </div>

            <div className="sync-param-item">
              <label className="sync-field-label">
                {t("前端靶向首发探针延迟（秒）：", "Initial Targeted Probe Delay (seconds):")}
              </label>
              <input
                type="number"
                min="10"
                max="1800"
                className="admin-input"
                value={probeDelaySeconds}
                onChange={(e) => setConfig({ ...config, probeDelaySeconds: Number.parseInt(e.target.value, 10) || DEFAULT_SYNC_SCHEDULE_CONFIG.probeDelaySeconds })}
                disabled={!canManage}
              />
              <span className="sync-param-tip">
                {t("默认 330 秒；平台生成尚未完成时，按后续探测阶梯继续检查。", "Default 330s; falls back to subsequent probe offsets if generation is still running.")}
              </span>
            </div>
          </div>

          {canManage && (
            <div className="sync-schedule-footer">
              <button
                type="button"
                className="hud-btn hud-btn-primary"
                disabled={saving || loading || loadError}
                onClick={() => void handleSave()}
              >
                <Save size={14} />
                {saving ? t("正在保存…", "Saving…") : t("保存调度配置", "Save Schedule")}
              </button>
              <button
                type="button"
                className="hud-btn hud-btn-ghost"
                disabled={saving || loading || loadError}
                onClick={handleReset}
              >
                {t("恢复推荐默认", "Reset Defaults")}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SnapshotManager({ canManage = false }: { canManage?: boolean }) {
  const { locale, t, tf, td } = useLocale();
  const navigate = useNavigate();
  const [scheduleConfig, setScheduleConfig] = useState<SyncScheduleConfig>();
  const [metadataLoaded, setMetadataLoaded] = useState(false);
  const [rows, setRows] = useState<SnapshotRow[] | undefined>(
    () => cachedSnapshotRows,
  );
  const [latestManifest, setLatestManifest] = useState<
    SnapshotManifest | undefined
  >(() =>
    cachedSnapshotManifest
      ? resolveLatestSnapshotManifest(cachedSnapshotManifest)
      : undefined,
  );
  const [selected, setSelected] = useState<SnapshotRow | undefined>(
    () => cachedSnapshotRows?.[0],
  );
  const [error, setError] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [backfillingHistory, setBackfillingHistory] = useState(false);

  const handleBackfillHistory = async () => {
    if (!canManage || backfillingHistory) return;
    setBackfillingHistory(true);
    try {
      const result = await triggerHistoryBaseBackfill(50);
      toast.success(
        tf(
          '历史基础库销回填完成：新增 {added} 份，跳过 {skipped} 份，失败 {failed} 份，待回填剩余 {remaining} 份',
          'Historical base backfill complete: {added} added, {skipped} skipped, {failed} failed, {remaining} remaining',
          {
            added: result.backfilledSnapshots,
            skipped: result.skippedSnapshots,
            failed: result.failedSnapshots,
            remaining: result.remainingSnapshots,
          },
        ),
      );
    } catch (backfillErr) {
      toast.error(errorMessage(backfillErr, t('触发历史基础库销回填失败', 'Failed to trigger historical base backfill')));
    } finally {
      setBackfillingHistory(false);
    }
  };

  const handleGenerate = async () => {
    if (generating) return;
    setGenerating(true);
    publishSnapshotRefreshHint({ generationStarted: true });
    try {
      const res = await request<{
        manifest?: Pick<SnapshotManifest, 'version' | 'snapshotDate' | 'forcedMixedBatches'>;
      }>('post', '/api/daily-inventory/history/generate?force=true');
      if (res.manifest?.forcedMixedBatches === true) {
        toast.warning(t('已使用不同批次来源生成，请核对各表数据时间。', 'Generated from mixed batch sources — please verify source table timestamps.'));
      } else {
        toast.success(
          tf('快照已成功生成！日期：{date}，版本：{version}', 'Snapshot generated! Date: {date}, Version: {version}', {
            date: res.manifest?.snapshotDate || t('今日', 'Today'),
            version: res.manifest?.version?.slice(0, 18) || '',
          }),
        );
      }
      await load(true);
    } catch (genError) {
      const msg = errorMessage(genError, t('触发快照生成失败', 'Failed to trigger snapshot generation'));
      if (isSnapshotGenerationPending(msg)) {
        toast.info(msg);
        void load(true);
      } else {
        toast.error(msg);
      }
    } finally {
      setGenerating(false);
    }
  };

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    setError(undefined);
    try {
      const [next, manifest] = await fetchSnapshotHistoryData(refresh);
      setRows(next);
      if (manifest) {
        const resolvedManifest = resolveLatestSnapshotManifest(manifest);
        setScheduleConfig(manifest.scheduleConfig);
        setLatestManifest(resolvedManifest);
        publishSnapshotRefreshHint({ version: resolvedManifest.version });
      } else {
        setLatestManifest(undefined);
      }
      setSelected(
        (current) =>
          next.find((row) => row.version === current?.version) || next[0],
      );
    } catch (loadError) {
      setError(errorMessage(loadError, tStatic('快照历史读取失败', 'Failed to load snapshot history')));
    } finally {
      setMetadataLoaded(true);
      if (refresh) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const initialLoading = rows === undefined && !error;
  const normalizeSnapshotVersion = (v?: string | null) => (v ? v.split('@')[0] : '');
  const latestGeneratedVersion = normalizeSnapshotVersion(
    rows?.[0]?.manifestVersion || rows?.[0]?.version,
  );
  const currentLiveVersion = normalizeSnapshotVersion(latestManifest?.version);
  const isSameDate =
    !rows?.[0]?.snapshotDate ||
    !latestManifest?.snapshotDate ||
    rows[0].snapshotDate === latestManifest.snapshotDate;
  const liveState =
    rows?.length &&
      latestManifest &&
      (!isSameDate || currentLiveVersion !== latestGeneratedVersion)
      ? latestManifest.ready
        ? 'available'
        : 'syncing'
      : undefined;
  return (
    <div className="admin-workspace snapshot-workspace">
      {metadataLoaded ? (
        <SyncScheduleConfigCard canManage={canManage} initialConfig={scheduleConfig} />
      ) : (
        <div className="admin-feedback" role="status">{t('正在读取调度配置…', 'Loading schedule configuration…')}</div>
      )}
      <div className="admin-toolbar">
        <div>
          <strong>{t('趋势摘要', 'Trend Snapshots')}</strong>
          <span>
            {rows ? tf('{count} 个按日保留的趋势摘要', '{count} daily trend snapshot(s) retained', { count: rows.length }) : t('正在读取趋势摘要', 'Loading trend snapshots')}
          </span>
          {liveState && (
            <span className={`snapshot-live-state ${liveState}`}>
              {liveState === 'available'
                ? t('实时数据已有新版', 'New live data available')
                : t('实时数据同步中', 'Live data syncing')}
            </span>
          )}
        </div>
        <div className="toolbar-actions">
          {canManage && (
            <>
              <button
                type="button"
                className="hud-btn hud-btn-ghost"
                disabled={initialLoading || refreshing || generating || backfillingHistory}
                onClick={() => void handleBackfillHistory()}
                title={t('将尚未结构化落库的历史全量快照按批回填至基础库销表', 'Backfill unpersisted historical snapshots into the base sales-inventory table in batches')}
              >
                <BusyLabel busy={backfillingHistory} icon={Database}>
                  {backfillingHistory ? t('回填中…', 'Backfilling…') : t('回填历史基础数据', 'Backfill History Base')}
                </BusyLabel>
              </button>
              <button
                className="hud-btn hud-btn-primary"
                disabled={initialLoading || generating || refreshing}
                onClick={() => void handleGenerate()}
                title={
                  liveState === 'available'
                    ? t('实时数据已有新版，点击立即生成最新快照', 'New live data available — click to generate snapshot now')
                    : t('当前已是最新快照，点击将强制重新计算', 'Snapshot is up to date — click to force recalculation')
                }
              >
                <BusyLabel busy={generating} icon={Zap}>
                  {generating ? t('生成中…', 'Generating…') : t('立即生成快照', 'Generate Snapshot')}
                </BusyLabel>
              </button>
            </>
          )}
          <button
            className="hud-btn hud-btn-ghost"
            disabled={initialLoading || refreshing || generating}
            onClick={() => void load(true)}
          >
            <BusyLabel busy={refreshing} icon={RefreshCw}>
              {refreshing ? t('刷新中…', 'Refreshing…') : t('刷新', 'Refresh')}
            </BusyLabel>
          </button>
        </div>
      </div>
      {error ? (
        <div className="admin-feedback error" role="alert">
          <AlertCircle size={18} />
          <div>
            <strong>{t('趋势摘要加载失败', 'Failed to Load Snapshots')}</strong>
            <span>{td(error)}</span>
          </div>
          <button className="hud-btn hud-btn-ghost" onClick={() => void load()}>
            {t('重试', 'Retry')}
          </button>
        </div>
      ) : initialLoading ? (
        <div className="lt-loading-placeholder" aria-live="polite">
          <div className="lt-loading-spinner" aria-hidden="true">
            <span className="spinner-inner" />
          </div>
          <strong>{t('正在加载趋势摘要', 'Loading Trend Snapshots')}</strong>
          <span>{t('读取按日关键指标与元数据…', 'Reading daily key metrics and metadata…')}</span>
        </div>
      ) : (
        <div className="admin-split">
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>{t('数据日期', 'Data Date')}</th>
                  <th>{t('生成时间', 'Generated At')}</th>
                  <th>{t('版本', 'Version')}</th>
                  <th>{t('状态', 'Status')}</th>
                </tr>
              </thead>
              <tbody>
                {rows?.map((row, index) => {
                  const isLatestGenerated = index === 0;
                  return (
                    <tr
                      key={row.version}
                      className={
                        selected?.version === row.version ? 'selected' : ''
                      }
                      aria-selected={selected?.version === row.version}
                      tabIndex={0}
                      onClick={() => setSelected(row)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setSelected(row);
                        }
                      }}
                    >
                      <td>{row.snapshotDate}</td>
                      <td>{formatShanghaiDateTime(row.generatedAt, locale)}</td>
                      <td>
                        <code>{row.version.slice(0, 18)}</code>
                      </td>
                      <td>
                        <div className="status-badges">
                          {row.active && (
                            <span className="status-badge active">{t('当前', 'Active')}</span>
                          )}
                          {isLatestGenerated && (
                            <span className="status-badge latest">
                              {t('最新已生成', 'Latest')}
                            </span>
                          )}
                          {!row.active && !isLatestGenerated && (
                            <span className="status-badge">{t('可用', 'Ready')}</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!rows?.length && (
              <div className="admin-empty">
                <strong>{t('暂无趋势摘要', 'No Trend Snapshots')}</strong>
                <span>{t('趋势摘要会在数据就绪后按业务日期自动生成。', 'Trend snapshots are generated automatically by business date once data is ready.')}</span>
              </div>
            )}
          </div>
          <aside className="snapshot-detail">
            <h2>{t('趋势摘要详情', 'Snapshot Details')}</h2>
            {selected ? (
              <>
                <dl>
                  <dt>{t('版本', 'Version')}</dt>
                  <dd>
                    <code>{selected.version}</code>
                  </dd>
                  <dt>{t('数据日期', 'Data Date')}</dt>
                  <dd>{selected.snapshotDate}</dd>
                  <dt>{t('校验值', 'Checksum')}</dt>
                  <dd>
                    <code>{selected.checksum}</code>
                  </dd>
                  <dt>{t('写入时间', 'Written At')}</dt>
                  <dd>{formatShanghaiDateTime(selected.createdAt, locale)}</dd>
                </dl>
                <p className="snapshot-retention-note">
                  {t(
                    '不支持将全局决策工作台回切至历史全量页面；历史各日的基础库存与销量数据可通过独立只读视图进行查询、对比与导出。',
                    'Rolling back the entire decision workbench to a full historical state is not supported; use the read-only history view to inspect, compare, and export daily base stock & sales.',
                  )}
                </p>
                <div style={{ marginTop: 10 }}>
                  <button
                    type="button"
                    className="hud-btn hud-btn-primary"
                    onClick={() =>
                      navigate(
                        `${INVENTORY_ROUTES.historySnapshots}?version=${encodeURIComponent(selected.version)}`,
                      )
                    }
                  >
                    <History size={14} aria-hidden="true" />
                    {t('查看该日历史基础库销', 'View Base Sales History')}
                  </button>
                </div>
              </>
            ) : (
              <div className="admin-empty">{t('选择一个版本查看详情', 'Select a version to view details')}</div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

function PushManager({
  access,
  onNavigateToRobots,
}: {
  access: Access;
  onNavigateToRobots?: () => void;
}) {
  const { t, tf, td, tc } = useLocale();
  const canManage = access.canManage === true;
  const [configs, setConfigs] = useState<PushConfig[]>();
  const [selectedId, setSelectedId] = useState<string>();
  const [draft, setDraft] = useState<PushDraft>(() =>
    createEmptyPush(access.userId),
  );
  const [preview, setPreview] = useState<PushPreview>();
  const [previewImageUrl, setPreviewImageUrl] = useState<string>();
  const [error, setError] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);
  const [action, setAction] = useState<ActionKey>();
  const { activeImage, openImagePreview, closeImagePreview } =
    useImagePreview();

  type ActiveCountryTab = 'ALL' | ColorReviewCountryCode;
  const [activeCountryTab, setActiveCountryTab] = useState<ActiveCountryTab>('ALL');
  const countryRecipientNavRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return scheduleCenterSelectedInContainer(
      countryRecipientNavRef.current,
      'button.active',
      'smooth',
    );
  }, [activeCountryTab]);
  const [countryRecipients, setCountryRecipients] = useState<
    Record<ColorReviewCountryCode, { botIds: string[]; userIds: string[] }>
  >({
    TH: { botIds: [], userIds: [] },
    PH: { botIds: [], userIds: [] },
    ID: { botIds: [], userIds: [] },
    MY: { botIds: [], userIds: [] },
    VN: { botIds: [], userIds: [] },
  });

  const [reviewRule] = useColorReviewRule();
  const [colorReviewBotIds, setColorReviewBotIds] = useState<string[]>(
    () => reviewRule.recipientGroupIds || [],
  );
  const [colorReviewUserIds, setColorReviewUserIds] = useState<string[]>(
    () => reviewRule.recipientUserIds || [],
  );

  const currentTabUserIds = useMemo(() => {
    return activeCountryTab === 'ALL'
      ? colorReviewUserIds
      : countryRecipients[activeCountryTab]?.userIds || [];
  }, [activeCountryTab, colorReviewUserIds, countryRecipients]);

  const currentTabBotIds = useMemo(() => {
    return activeCountryTab === 'ALL'
      ? colorReviewBotIds
      : countryRecipients[activeCountryTab]?.botIds || [];
  }, [activeCountryTab, colorReviewBotIds, countryRecipients]);

  const handleSetCurrentTabUsers = (userIds: string[]) => {
    if (!canManage || colorReviewFormBusy) return;
    if (activeCountryTab === 'ALL') {
      setColorReviewUserIds(userIds);
    } else {
      setCountryRecipients((prev) => ({
        ...prev,
        [activeCountryTab]: {
          ...prev[activeCountryTab],
          userIds,
        },
      }));
    }
  };

  const handleToggleCurrentTabBot = (botId: string) => {
    if (!canManage || colorReviewFormBusy) return;
    const rawTarget = extractRobotId(botId);
    if (activeCountryTab === 'ALL') {
      setColorReviewBotIds((prev) =>
        prev.some((id) => extractRobotId(id) === rawTarget)
          ? prev.filter((id) => extractRobotId(id) !== rawTarget)
          : [...prev, botId],
      );
    } else {
      setCountryRecipients((prev) => {
        const current = prev[activeCountryTab] || { botIds: [], userIds: [] };
        const nextBotIds = current.botIds.some((id) => extractRobotId(id) === rawTarget)
          ? current.botIds.filter((id) => extractRobotId(id) !== rawTarget)
          : [...current.botIds, botId];
        return {
          ...prev,
          [activeCountryTab]: {
            ...current,
            botIds: nextBotIds,
          },
        };
      });
    }
  };

  const handleToggleCurrentTabSelf = () => {
    if (!canManage || colorReviewFormBusy || !access.userId) return;
    const uid = access.userId;
    if (activeCountryTab === 'ALL') {
      setColorReviewUserIds((prev) =>
        prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
      );
    } else {
      setCountryRecipients((prev) => {
        const current = prev[activeCountryTab] || { botIds: [], userIds: [] };
        const nextUserIds = current.userIds.includes(uid)
          ? current.userIds.filter((id) => id !== uid)
          : [...current.userIds, uid];
        return {
          ...prev,
          [activeCountryTab]: {
            ...current,
            userIds: nextUserIds,
          },
        };
      });
    }
  };

  const totalCountryRecipients = useMemo(() => {
    let users = 0;
    let bots = 0;
    for (const c of COLOR_REVIEW_COUNTRIES) {
      users += countryRecipients[c.code]?.userIds.length || 0;
      bots += countryRecipients[c.code]?.botIds.length || 0;
    }
    return { users, bots, total: users + bots };
  }, [countryRecipients]);

  const toggleColorBot = (botId: string) => {
    handleToggleCurrentTabBot(botId);
  };
  const initialReviewRule = getColorReviewRuleConfig();
  const [colorReviewDaysText, setColorReviewDaysText] = useState(initialReviewRule.scheduleDays.join(','));
  const [colorReviewThresholdText, setColorReviewThresholdText] = useState(String(initialReviewRule.thresholdFewColors ?? 10));
  const [colorReviewThresholdFewText, setColorReviewThresholdFewText] = useState(String(initialReviewRule.thresholdFewColors ?? 10));
  const [colorReviewThresholdManyText, setColorReviewThresholdManyText] = useState(String(initialReviewRule.thresholdManyColors ?? 5));
  const colorReviewRule = useMemo(() => ({
    scheduleDays: colorReviewDaysText.split(/[,，、/\s]+/).filter(Boolean).map(Number),
    divergenceThreshold: Number(colorReviewThresholdFewText || 10),
    thresholdFewColors: Number(colorReviewThresholdFewText || 10),
    thresholdManyColors: Number(colorReviewThresholdManyText || 5),
  }), [colorReviewDaysText, colorReviewThresholdFewText, colorReviewThresholdManyText]);
  const colorReviewDays = colorReviewRule.scheduleDays;
  const colorReviewThreshold = colorReviewRule.divergenceThreshold;
  const colorReviewRuleError = validateColorReviewRule(colorReviewRule);
  const [isColorReviewTesting, setIsColorReviewTesting] = useState(false);
  const [isColorReviewSending, setIsColorReviewSending] = useState(false);
  const [isColorReviewSaving, setIsColorReviewSaving] = useState(false);
  const [colorReviewConfigLoading, setColorReviewConfigLoading] = useState(true);
  const [colorReviewConfigError, setColorReviewConfigError] = useState<string>();
  const colorReviewFormBusy =
    isColorReviewTesting ||
    isColorReviewSending ||
    isColorReviewSaving ||
    colorReviewConfigLoading ||
    Boolean(colorReviewConfigError);
  const [colorReviewPreviewContext, setColorReviewPreviewContext] = useState<ColorReviewTemplateContext | null>(null);
  const [colorReviewDiag, setColorReviewDiag] = useState<{
    cycle?: string | null;
    batchId?: string | null;
    totalItems?: number;
    anomalyCount?: number;
    anomalySpuCount?: number;
    countrySummary?: string | null;
    reason?: string | null;
  }>();

  useEffect(() => {
    let active = true;
    request<ColorReviewNotificationConfig | null>('get', COLOR_REVIEW_NOTIFICATION_ENDPOINT)
      .then((saved) => {
        if (!active || !saved) return;
        const rule = resolveColorReviewRule(saved);
        setColorReviewDaysText(rule.scheduleDays.join(','));
        setColorReviewThresholdText(String(rule.divergenceThreshold));
        setColorReviewThresholdFewText(String(rule.thresholdFewColors ?? 10));
        setColorReviewThresholdManyText(String(rule.thresholdManyColors ?? 5));

        const hasCountry = Boolean(
          saved.countryDestinations && Object.keys(saved.countryDestinations).length > 0,
        );
        const globalList = saved.globalDestinations
          ? saved.globalDestinations
          : hasCountry
            ? []
            : (saved.destinations || []);
        setColorReviewBotIds(globalList.filter((target) => target.type === 'group').map((target) => target.id));
        setColorReviewUserIds(globalList.filter((target) => target.type === 'user').map((target) => target.id));

        if (saved.countryDestinations) {
          const nextRecipients: Record<ColorReviewCountryCode, { botIds: string[]; userIds: string[] }> = {
            TH: { botIds: [], userIds: [] },
            PH: { botIds: [], userIds: [] },
            ID: { botIds: [], userIds: [] },
            MY: { botIds: [], userIds: [] },
            VN: { botIds: [], userIds: [] },
          };
          for (const c of COLOR_REVIEW_COUNTRIES) {
            const list = saved.countryDestinations[c.code] || [];
            nextRecipients[c.code] = {
              botIds: list.filter((t) => t.type === 'group').map((t) => t.id),
              userIds: list.filter((t) => t.type === 'user').map((t) => t.id),
            };
          }
          setCountryRecipients(nextRecipients);
        }
      })
      .catch((err) => {
        if (active) {
          setColorReviewConfigError(
            errorMessage(err, tStatic('读取复核通知设置失败，请刷新重试。', 'Failed to load review notification settings. Please refresh and retry.')),
          );
        }
      })
      .finally(() => { if (active) setColorReviewConfigLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!colorReviewPreviewContext || colorReviewRuleError) {
      setColorReviewDiag(undefined);
      return;
    }
    const context = { ...colorReviewPreviewContext, threshold: colorReviewRule.divergenceThreshold,
      thresholdFew: colorReviewRule.thresholdFewColors, thresholdMany: colorReviewRule.thresholdManyColors,
      scheduleDays: colorReviewRule.scheduleDays.join('/') };
    setColorReviewDiag({
      cycle: String(context.cycle), batchId: String(context.batchId),
      totalItems: Number(context.totalItems), anomalyCount: Number(context.anomalyCount),
      anomalySpuCount: Number(context.anomalySpuCount), countrySummary: String(context.countrySummary),
      reason: '已生成的复核周期',
    });
  }, [colorReviewPreviewContext, colorReviewRule, colorReviewRuleError]);

  const [configuredBots, setConfiguredBots] = useState<WebhookBot[]>([]);
  const [botsLoading, setBotsLoading] = useState(true);
  const [botsError, setBotsError] = useState<string | null>(null);

  const availableBots = useMemo<WebhookBot[]>(() => {
    const configuredIds = new Set(configuredBots.map((bot) => bot.id));
    const unavailable: WebhookBot[] = draft.recipientGroupIds
      .map((id, index) => ({
        id,
        name: draft.recipientGroupNames[index] || id,
        isEnv: false,
        enabled: true,
      }))
      .filter((bot) => !configuredIds.has(bot.id));
    return [...configuredBots, ...unavailable];
  }, [configuredBots, draft.recipientGroupIds, draft.recipientGroupNames]);

  const reloadBots = useCallback(async () => {
    setBotsLoading(true);
    setBotsError(null);
    try {
      const serverBots = await request<WebhookBot[]>('get', '/api/inventory-push/webhook-bots');
      const list = (serverBots || []).map((b) => ({
        ...b,
        id: b.id.startsWith('bot:') ? b.id : `bot:${b.id}`,
        rawId: b.rawId || b.id.replace(/^bot:/, ''),
        isEnv: false,
        hasSecret: Boolean(b.hasSecret),
        enabled: b.enabled !== false,
        isDefault: Boolean(b.isDefault),
      }));
      setConfiguredBots(list);
      return list;
    } catch (err) {
      const msg = errorMessage(err, tStatic('读取服务端群机器人失败', 'Failed to load server webhook bots'));
      setBotsError(msg);
      // 失败严禁伪造默认机器人或伪装成功，如实呈现失败状态供重试
      setConfiguredBots([]);
      return null;
    } finally {
      setBotsLoading(false);
    }
  }, []);

  const toggleBot = (bot: WebhookBot) => {
    const isChecked = draft.recipientGroupIds.includes(bot.id);
    if (isChecked) {
      setDraft((current) => ({
        ...current,
        recipientGroupIds: current.recipientGroupIds.filter(
          (id) => id !== bot.id,
        ),
        recipientGroupNames: current.recipientGroupNames.filter(
          (_, index) => current.recipientGroupIds[index] !== bot.id,
        ),
      }));
      return;
    }
    if (bot.enabled === false) {
      toast.info(
        tf('提示：群机器人 [{name}] 当前处于停用状态，若需正常投递建议点击行内启用按钮。', 'Note: Bot [{name}] is currently disabled. Enable it in Bot Manager to receive pushes.', {
          name: td(bot.name),
        }),
      );
    }
    setDraft((current) => ({
      ...current,
      recipientGroupIds: [...current.recipientGroupIds, bot.id],
      recipientGroupNames: [...current.recipientGroupNames, bot.name],
    }));
  };

  const selected = useMemo(
    () => configs?.find((item) => item.id === selectedId),
    [configs, selectedId],
  );

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    setError(undefined);
    try {
      const data = await request<PushConfig[]>(
        'get',
        '/api/inventory-push/configs',
      );
      setConfigs(data);
      setSelectedId((current) => {
        if (current === 'color-review') return 'color-review';
        return current && data.some((item) => item.id === current)
          ? current
          : data[0]?.id || 'color-review';
      });
    } catch (loadError) {
      setError(errorMessage(loadError, tStatic('推送配置读取失败', 'Failed to load push configurations')));
    } finally {
      if (refresh) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let active = true;
    void reloadBots().then((bots) => {
      if (!active || bots?.length !== 1) return;
      const [bot] = bots;
      setDraft((current) => {
        if (current.recipientGroupIds.length) return current;
        return {
          ...current,
          recipientGroupIds: [bot.id],
          recipientGroupNames: [bot.name],
        };
      });
    });
    return () => {
      active = false;
    };
  }, [reloadBots]);

  useEffect(() => {
    if (!selected) return;
    const isImageSummary = selected.templateType === 'image';
    const destinations = readDestinations(
      selected.chatId,
      selected.destinations,
      isImageSummary,
    );
    setDraft({
      name: selected.name,
      kind: isImageSummary ? 'daily' : selected.kind,
      country: isImageSummary ? null : selected.country,
      ...destinations,
      triggerType: selected.triggerType || 'scheduled',
      scheduleTime: selected.scheduleTime,
      timezone: selected.timezone,
      enabled: selected.enabled,
      templateType: selected.templateType,
      template: selected.template,
      retryLimit: selected.retryLimit,
    });

    setPreview(undefined);
  }, [access.userId, selected]);

  const change = <K extends keyof PushDraft>(key: K, value: PushDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const changeTemplateType = (templateType: PushTemplateType) =>
    setDraft((current) => ({
      ...current,
      templateType,
      ...(templateType === 'image' ? { kind: 'daily', country: null } : {}),
    }));

  const runAction = async (
    key: ActionKey,
    task: () => Promise<void>,
    fallback: string,
  ) => {
    setAction(key);
    try {
      await task();
    } catch (taskError) {
      toast.error(errorMessage(taskError, fallback));
    } finally {
      setAction(undefined);
    }
  };

  const save = () =>
    runAction(
      'save',
      async () => {
        let nextId = selectedId;
        if (selectedId) {
          await request(
            'patch',
            `/api/inventory-push/configs/${selectedId}`,
            pushPayload(draft, availableBots),
          );
        } else {
          const created = await request<PushConfig>(
            'post',
            '/api/inventory-push/configs',
            pushPayload(draft, availableBots),
          );
          nextId = created.id;
          setSelectedId(created.id);
        }
        await load(true);
        if (nextId) setSelectedId(nextId);
        toast.success(t('推送配置已保存。', 'Push configuration saved.'));
      },
      t('保存失败', 'Failed to save'),
    );

  const remove = () => {
    if (!selectedId) return;
    void runAction(
      'delete',
      async () => {
        await request('delete', `/api/inventory-push/configs/${selectedId}`);
        setSelectedId(undefined);
        setDraft(createEmptyPush(access.userId));
        setPreview(undefined);
        await load(true);
        toast.success(t('推送配置已删除。', 'Push configuration deleted.'));
      },
      t('删除失败', 'Failed to delete'),
    );
  };

  const renderPreview = () =>
    runAction(
      'preview',
      async () => {
        if (draft.templateType === 'image') {
          const imageResponse = await axiosForBackend.get<Blob>(
            '/api/inventory-push/preview-image',
            { responseType: 'blob' },
          );
          const objectUrl = URL.createObjectURL(imageResponse.data);
          setPreviewImageUrl((current) => {
            if (current?.startsWith('blob:')) URL.revokeObjectURL(current);
            return objectUrl;
          });
          openImagePreview(
            objectUrl,
            t('每日库销决策摘要 · 现代终端 HUD 大图', 'Daily Inventory Decision Digest · HUD Preview'),
          );
          toast.success(t('大图预览已生成并打开。', 'Image preview generated.'));
        } else {
          const result = await request<PushPreview>(
            'post',
            '/api/inventory-push/preview',
            pushPayload(draft, availableBots),
          );
          setPreview(result);
          setPreviewImageUrl(undefined);
          toast.success(t('文本预览已更新。', 'Text preview updated.'));
        }
      },
      t('预览生成失败', 'Failed to generate preview'),
    );

  const test = () => {
    void runAction(
      'test',
      async () => {
        const res = await request<{
          deliveredTo?: string;
          successCount?: number;
          failureCount?: number;
        }>(
          'post',
          '/api/inventory-push/test',
          pushPayload(draft, availableBots),
        );
        if (res?.failureCount && res.failureCount > 0) {
          toast.warning(
            tf('测试消息部分发送成功（已送达 {target}，{failed} 个目标失败）。', 'Test partially sent (delivered to {target}; {failed} failed).', {
              target: res.deliveredTo || t('部分目标', 'some targets'),
              failed: res.failureCount,
            }),
          );
        } else {
          toast.success(
            res?.deliveredTo
              ? tf('测试消息已发送至 {target}。', 'Test message sent to {target}.', { target: res.deliveredTo })
              : t('测试消息已发送成功。', 'Test message sent successfully.'),
          );
        }
      },
      t('测试发送失败', 'Test dispatch failed'),
    );
  };

  const sendNow = () => {
    void runAction(
      'send',
      async () => {
        const result = await request<{
          successCount?: number;
          failureCount?: number;
        }>('post', '/api/inventory-push/send', pushPayload(draft, availableBots));
        if (Number(result.failureCount || 0) > 0) {
          toast.warning(
            tf('已成功发送 {success} 个目标，{failed} 个目标失败。', 'Sent to {success} target(s); {failed} failed.', {
              success: result.successCount || 0,
              failed: result.failureCount || 0,
            }),
          );
          return;
        }
        toast.success(t('已发送到当前配置的接收对象。', 'Sent to configured recipients.'));
      },
      t('发送失败', 'Dispatch failed'),
    );
  };

  const createNew = () => {
    setAction('new');
    setSelectedId(undefined);
    setDraft(createEmptyPush(access.userId));
    setPreview(undefined);
    window.setTimeout(() => setAction(undefined), 150);
    toast.info(t('已创建未保存的图片摘要配置。', 'Created new unsaved image digest configuration.'));
  };

  const buildColorReviewPayload = (): ColorReviewNotificationConfig => {
    if (colorReviewRuleError) throw new Error(td(colorReviewRuleError));

    const formattedCountryDestinations: ColorReviewCountryDestinations = {};
    for (const c of COLOR_REVIEW_COUNTRIES) {
      const entry = countryRecipients[c.code];
      formattedCountryDestinations[c.code] = [
        ...(entry?.botIds || []).map((id) => ({ type: 'group' as const, id: formatBotDestinationId(id) })),
        ...(entry?.userIds || []).map((id) => ({ type: 'user' as const, id })),
      ];
    }

    const globalDestinations = [
      ...colorReviewBotIds.map((id) => ({ type: 'group' as const, id: formatBotDestinationId(id) })),
      ...colorReviewUserIds.map((id) => ({ type: 'user' as const, id })),
    ];

    const mergedDestinations = mergeCountryDestinations(formattedCountryDestinations, globalDestinations);
    if (mergedDestinations.length === 0) {
      throw new Error(t('请至少在全局或四国标签中设置 1 个通知接收目标。', 'Configure at least 1 recipient under Global or Site tabs.'));
    }

    return {
      ...colorReviewRule,
      destinations: mergedDestinations,
      countryDestinations: formattedCountryDestinations,
      globalDestinations,
    };
  };

  const handleSaveColorReview = async () => {
    if (!canManage) return;
    try {
      setIsColorReviewSaving(true);
      const payload = buildColorReviewPayload();
      const saved = await request<ColorReviewNotificationConfig>('patch', COLOR_REVIEW_NOTIFICATION_ENDPOINT, payload);

      const savedRule = resolveColorReviewRule(saved);
      setColorReviewDaysText(savedRule.scheduleDays.join(','));
      setColorReviewThresholdText(String(savedRule.divergenceThreshold));
      setColorReviewThresholdFewText(String(savedRule.thresholdFewColors ?? 10));
      setColorReviewThresholdManyText(String(savedRule.thresholdManyColors ?? 5));
      await saveColorReviewRuleConfig({
        ...savedRule,
        thresholdFewColors: savedRule.thresholdFewColors,
        thresholdManyColors: savedRule.thresholdManyColors,
        recipientGroupIds: colorReviewBotIds,
        recipientUserIds: colorReviewUserIds,
      });
      clearColorRatioReviewCache();
      toast.success(t('复核日期、偏离阈值与四国通知人已成功保存。', 'Review schedule, thresholds, and recipients saved.'));
    } catch (err) {
      const rawMsg = (err as Error)?.message;
      toast.error(rawMsg ? td(rawMsg) : t('保存设置失败', 'Failed to save settings'));
    } finally {
      setIsColorReviewSaving(false);
    }
  };

  const reportColorReviewDispatchResult = (
    res: (BusinessNotificationResult & { countries?: string[] }) | undefined,
    mode: 'send' | 'test',
  ) => {
    const label = mode === 'send' ? t('立即发送', 'Dispatch') : t('测试消息发送', 'Test dispatch');
    if (!res) {
      toast.error(tf('{label}失败：服务端未返回有效投递结果', '{label} failed: no valid delivery receipt returned', { label }));
      return;
    }
    if (res.status === 'failed' || (res.failureCount && res.failureCount > 0 && !res.successCount)) {
      toast.error(
        tf('{label}失败：{reason}', '{label} failed: {reason}', {
          label,
          reason: res.error ? td(res.error) : t('部分通知目标投递未成功，请检查机器人 Webhook 与网络', 'Delivery failed for targets; verify bot Webhooks and network'),
        }),
      );
      return;
    }
    if (res && res.status === 'partial_failure') {
      toast.warning(
        mode === 'send'
          ? tf('部分目标发送失败：已成功 {success} 条，失败 {failed} 条（{err}）', 'Partial target failure: {success} succeeded, {failed} failed ({err})', {
              success: res.successCount ?? 0,
              failed: res.failureCount ?? 0,
              err: res.error ? td(res.error) : '',
            })
          : tf('部分国家卡片发送失败：已成功 {success} 条，失败 {failed} 条（{err}）', 'Partial site card failure: {success} succeeded, {failed} failed ({err})', {
              success: res.successCount ?? 0,
              failed: res.failureCount ?? 0,
              err: res.error ? td(res.error) : '',
            }),
      );
      return;
    }
    const delivered = (res?.deliveries || []).filter((item) => item.success);
    const botDeliveryCount = delivered.filter((item) => item.channel === 'webhook_bot').length;
    const userDeliveryCount = delivered.filter((item) => item.channel === 'plugin_user').length;
    const channelSummary = delivered.length
      ? tf('（Webhook 群组 {bots} 次 / 成员私信 {users} 次）', ' (Webhook bots: {bots} / Direct messages: {users})', {
          bots: botDeliveryCount,
          users: userDeliveryCount,
        })
      : '';
    const countryCount = res?.countries?.length || 0;
    if (mode === 'test') {
      toast.success(
        tf('测试发送成功！已仅向当前登录人推送 {count} 个国家的独立异常款色卡片{summary}。', 'Test sent! Pushed {count} site colorway card(s) to you only{summary}.', {
          count: countryCount,
          summary: channelSummary,
        }),
      );
      return;
    }
    toast.success(
      countryCount > 0
        ? tf('已向当前配置的接收对象发送 {count} 个国家的异常款色预警{summary}。', 'Sent flagged colorway alerts for {count} site(s){summary}.', {
            count: countryCount,
            summary: channelSummary,
          })
        : tf('已向全局接收对象发送本期颜色比例复核通知{summary}。', 'Sent color ratio review digest to global recipients{summary}.', {
            summary: channelSummary,
          }),
    );
  };

  const handleSendColorReview = async () => {
    if (!canManage) return;
    try {
      setIsColorReviewSending(true);
      const payload = buildColorReviewPayload();
      const response = await axiosForBackend<BusinessNotificationResult & { countries?: string[] }>({
        method: 'POST',
        url: `${COLOR_REVIEW_NOTIFICATION_ENDPOINT}/send`,
        timeout: 180000,
        data: payload,
      });
      reportColorReviewDispatchResult(response.data, 'send');
    } catch (err) {
      toast.error(errorMessage(err, t('立即发送失败，请检查接收对象配置与网络', 'Dispatch failed; verify recipients and network')));
    } finally {
      setIsColorReviewSending(false);
    }
  };

  const handleTestColorReview = async () => {
    try {
      setIsColorReviewTesting(true);
      if (colorReviewRuleError) throw new Error(td(colorReviewRuleError));
      if (!access.userId) throw new Error(t('无法识别当前登录人，不能执行个人测试发送。', 'Cannot identify current user for self-test dispatch.'));

      // 测试验收始终只发给当前登录人；保存的群机器人和各国运营不会收到测试消息。
      const response = await axiosForBackend<BusinessNotificationResult & { countries?: string[] }>({
        method: 'POST', url: `${COLOR_REVIEW_NOTIFICATION_ENDPOINT}/test`, timeout: 180000,
        data: { ...colorReviewRule },
      });
      reportColorReviewDispatchResult(response.data, 'test');
    } catch (err) {
      const rawMsg = (err as Error)?.message;
      toast.error(rawMsg ? td(rawMsg) : t('测试消息发送失败，请检查机器人 Webhook 配置与权限', 'Test dispatch failed; check Webhook config and permissions'));
    } finally {
      setIsColorReviewTesting(false);
    }
  };

  const initialLoading = configs === undefined && !error;
  const formBusy = Boolean(action);
  const activeCountryName = tc(
    COLOR_REVIEW_COUNTRIES.find((c) => c.code === activeCountryTab)?.name || activeCountryTab,
  );
  const selfScopeLabel = activeCountryTab === 'ALL' ? t('全局', 'Global') : activeCountryTab;

  return (
    <div className="admin-workspace">
      <div className="admin-toolbar">
        <div>
          <strong>{t('推送任务', 'Push Tasks')}</strong>
          <span>{t('默认发送服务端渲染的图片摘要，旧文本与卡片继续兼容', 'Sends server-rendered digest images by default; legacy text & interactive cards remain supported.')}</span>
        </div>
        <div className="toolbar-actions">
          <button
            className="hud-btn hud-btn-ghost"
            disabled={initialLoading || refreshing}
            onClick={() => void load(true)}
          >
            <BusyLabel busy={refreshing} icon={RefreshCw}>
              {refreshing ? t('刷新中…', 'Refreshing…') : t('刷新', 'Refresh')}
            </BusyLabel>
          </button>
          {canManage && (
            <button
              className="hud-btn hud-btn-ghost"
              disabled={formBusy}
              onClick={createNew}
            >
              <BusyLabel busy={action === 'new'} icon={Plus}>
                {t('新建配置', 'New Task')}
              </BusyLabel>
            </button>
          )}
        </div>
      </div>
      {error ? (
        <div className="admin-feedback error" role="alert">
          <AlertCircle size={18} />
          <div>
            <strong>{t('推送配置加载失败', 'Failed to Load Push Configs')}</strong>
            <span>{td(error)}</span>
          </div>
          <button className="hud-btn hud-btn-ghost" onClick={() => void load()}>
            {t('重试', 'Retry')}
          </button>
        </div>
      ) : initialLoading ? (
        <div className="admin-loading">
          <LoaderCircle className="admin-spinner" size={20} />
          {t('正在加载推送配置…', 'Loading push configurations…')}
        </div>
      ) : (
        <div className="push-layout">
          <nav className="push-config-list" aria-label={t('推送配置', 'Push Configurations')}>
            {configs?.map((item) => {
              const isFirstUpdate = item.triggerType === 'first_daily_update';
              const destinations = readDestinations(
                item.chatId,
                item.destinations,
                item.templateType === 'image',
              );
              return (
                <button
                  key={item.id}
                  className={item.id === selectedId ? 'active' : ''}
                  aria-current={item.id === selectedId}
                  onClick={() => setSelectedId(item.id)}
                >
                  <div className="push-config-item-title-row">
                    <span className="push-config-item-name">{td(item.name)}</span>
                    <span
                      className={`push-status-badge ${item.enabled ? 'is-enabled' : 'is-disabled'}`}
                    >
                      {item.enabled
                        ? isFirstUpdate
                          ? t('首次更新', 'First Sync')
                          : item.scheduleTime
                        : t('未启用', 'Disabled')}
                    </span>
                  </div>
                  <small className="push-config-item-meta">
                    <span className="push-type-tag">
                      {item.templateType === 'image'
                        ? t('图片', 'Image')
                        : item.templateType === 'card'
                          ? t('卡片', 'Card')
                          : t('文本', 'Text')}
                    </span>
                    <span>·</span>
                    <span>{tf('{count} 人', '{count} user(s)', { count: destinations.recipientUserIds.length })}</span>
                    <span>·</span>
                    <span>{tf('{count} 群', '{count} bot(s)', { count: destinations.recipientGroupIds.length })}</span>
                  </small>
                </button>
              );
            })}
            <button
              key="color-review"
              className={selectedId === 'color-review' ? 'active' : ''}
              aria-current={selectedId === 'color-review'}
              onClick={() => setSelectedId('color-review')}
            >
              <div className="push-config-item-title-row">
                <span className="push-config-item-name">{t('颜色比例复核预警', 'Color Ratio Review Alert')}</span>
                <span className="push-status-badge is-enabled">
                  {colorReviewRuleError
                    ? t('待配置', 'Setup Needed')
                    : tf('{days}日', 'Days {days}', { days: colorReviewDays.join('/') })}
                </span>
              </div>
              <small className="push-config-item-meta">
                <span className="push-type-tag">{t('业务预警', 'Business Alert')}</span>
                <span>·</span>
                <span>
                  {colorReviewRuleError
                    ? t('规则待完善', 'Incomplete Rules')
                    : tf('偏离>{threshold}%', 'Dev >{threshold}%', { threshold: colorReviewThreshold })}
                </span>
                <span>·</span>
                <span>
                  {totalCountryRecipients.total > 0
                    ? tf('四国({count})', 'Sites ({count})', { count: totalCountryRecipients.total })
                    : tf('{count} 人', '{count} user(s)', { count: colorReviewUserIds.length })}
                </span>
                <span>·</span>
                <span>{tf('{count} 全局群', '{count} global bot(s)', { count: colorReviewBotIds.length })}</span>
              </small>
            </button>
            {!configs?.length && (
              <div className="admin-empty">
                <strong>{t('暂无推送任务', 'No Push Tasks')}</strong>
                <span>{t('点击“新建配置”创建第一条图片摘要任务。', 'Click "New Task" to create your first image digest task.')}</span>
              </div>
            )}
          </nav>
          {selectedId === 'color-review' ? (
            <div
              className="push-editor"
              aria-busy={isColorReviewTesting || isColorReviewSending || isColorReviewSaving || colorReviewConfigLoading}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 16,
                  flexWrap: 'wrap',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <BellRing size={18} className="text-primary" />
                  <strong style={{ fontSize: 14 }}>{t('颜色比例定期复核与偏离预警通知', 'Scheduled Color Ratio Review & Deviation Alert')}</strong>
                  <span className="push-status-badge is-enabled">
                    {colorReviewRuleError
                      ? t('规则待完善', 'Incomplete Rules')
                      : tf(
                          '{days}日 · 30d偏差阈值 ≤3色 {few}% / >3色 {many}%',
                          'Days {days} · 30d Threshold ≤3 colors {few}% / >3 colors {many}%',
                          {
                            days: colorReviewDays.join('/'),
                            few: colorReviewRule.thresholdFewColors ?? 10,
                            many: colorReviewRule.thresholdManyColors ?? 5,
                          },
                        )}
                  </span>
                  <span className="sync-mode-badge targeted" style={{ fontSize: 11 }}>
                    {tf('全局: {users} 人 / {bots} 群', 'Global: {users} user(s) / {bots} bot(s)', {
                      users: colorReviewUserIds.length,
                      bots: colorReviewBotIds.length,
                    })}
                  </span>
                  {totalCountryRecipients.total > 0 && (
                    <span className="sync-mode-badge targeted" style={{ fontSize: 11, background: 'rgba(34, 197, 94, 0.15)', color: '#16a34a' }}>
                      {tf('四国分流: {count} 个目标', 'Per-Site Routing: {count} target(s)', {
                        count: totalCountryRecipients.total,
                      })}
                    </span>
                  )}
                </div>
              </div>

              <div className="color-review-editor-section">
                <div className="color-review-banner">
                  <Info size={16} className="text-primary" style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <strong>{t('业务说明：', 'How it works: ')}</strong>
                    {tf(
                      '在设定执行日自动比对款色，当款色 30d 比例偏差（当前确认比例 − 30d 销量参考比例）超过设定阈值（单款 ≤3色 {few}%，>3色 {many}%）时触发群通知，并在比例维护页标注异动与参考建议，由运营复核确认生效。',
                      'Compares color ratios on scheduled dates; when 30d deviation (Current Confirmed − 30d Sales Share) exceeds threshold (≤3 colors: {few}%, >3 colors: {many}%), sends alerts and highlights flagged colors on the Allocation page for review.',
                      {
                        few: colorReviewRule.thresholdFewColors ?? 10,
                        many: colorReviewRule.thresholdManyColors ?? 5,
                      },
                    )}
                  </div>
                </div>

                <ColorReviewRuleEditor
                  days={colorReviewDaysText}
                  threshold={colorReviewThresholdFewText}
                  thresholdFewColors={colorReviewThresholdFewText}
                  thresholdManyColors={colorReviewThresholdManyText}
                  error={colorReviewRuleError}
                  disabled={!canManage || colorReviewFormBusy}
                  onChange={(days, _th, few, many) => {
                    setColorReviewDaysText(days);
                    if (few) setColorReviewThresholdFewText(few);
                    if (many) setColorReviewThresholdManyText(many);
                  }}
                />

                <fieldset
                  className="recipient-field"
                  aria-labelledby="color-review-recipient-title"
                  disabled={!canManage || colorReviewFormBusy}
                >
                  <div className="recipient-heading">
                    <div>
                      <strong id="color-review-recipient-title">{t('接收对象（支持各国独立分流与全局抄送）', 'Recipients (Per-Site Routing + Global CC)')}</strong>
                      <span>
                        {t(
                          '可按 泰国 / 菲律宾 / 印度尼西亚 / 马来西亚 / 越南 分别设置专属通知人与群机器人；每国只收到本国异常款色，全局通知人与群机器人会叠加抄送有异常国家的复核预警。',
                          'Configure dedicated users and bots for Thailand / Philippines / Indonesia / Malaysia / Vietnam; each site receives only its own flagged colorways, while Global recipients receive CC alerts for any flagged site.',
                        )}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="recipient-self-toggle"
                      onClick={handleToggleCurrentTabSelf}
                      disabled={!access.userId}
                    >
                      {currentTabUserIds.includes(access.userId || '')
                        ? tf('已添加自己至{scope}', 'Added Me to {scope}', { scope: selfScopeLabel })
                        : tf('添加自己至{scope}', 'Add Me to {scope}', { scope: selfScopeLabel })}
                    </button>
                  </div>

                  <div className="country-recipient-container">
                    <div
                      ref={countryRecipientNavRef}
                      className="country-recipient-nav"
                      role="tablist"
                      aria-label={t('四国通知人分组选项', 'Site recipient group tabs')}
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeCountryTab === 'ALL'}
                        className={`country-recipient-tab-btn ${activeCountryTab === 'ALL' ? 'active' : ''}`}
                        onClick={() => setActiveCountryTab('ALL')}
                      >
                        <span>{t('全局通知人', 'Global')}</span>
                        <span className="country-recipient-tab-badge">
                          {colorReviewUserIds.length + colorReviewBotIds.length}
                        </span>
                      </button>
                      {COLOR_REVIEW_COUNTRIES.map((c) => {
                        const count =
                          (countryRecipients[c.code]?.userIds.length || 0) +
                          (countryRecipients[c.code]?.botIds.length || 0);
                        return (
                          <button
                            key={c.code}
                            type="button"
                            role="tab"
                            aria-selected={activeCountryTab === c.code}
                            className={`country-recipient-tab-btn ${activeCountryTab === c.code ? 'active' : ''}`}
                            onClick={() => setActiveCountryTab(c.code)}
                          >
                            <span>
                              {tc(c.name)} ({c.code})
                            </span>
                            {count > 0 && (
                              <span className="country-recipient-tab-badge">{count}</span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div className="recipient-cards">
                      <div className="recipient-card">
                        <div className="recipient-card-heading">
                          <div>
                            <strong>
                              {activeCountryTab === 'ALL'
                                ? t('全局指定人员', 'Global Users')
                                : tf('{country} 专属人员', '{country} Site Users', { country: activeCountryName })}
                            </strong>
                            <span>
                              {currentTabUserIds.length
                                ? activeCountryTab === 'ALL'
                                  ? tf('已选 {count} 人（将叠加抄送各国预警）', '{count} selected (CC on all site alerts)', {
                                      count: currentTabUserIds.length,
                                    })
                                  : tf('已选 {count} 位专属人员（将与全局对象叠加发送）', '{count} dedicated user(s) selected (combined with Global)', {
                                      count: currentTabUserIds.length,
                                    })
                                : activeCountryTab === 'ALL'
                                  ? t('可搜索姓名后多选，将同步抄送各国预警', 'Search and multi-select users to CC on all site alerts')
                                  : t('当前仅发给全局通知人；可按需追加本国专属人员', 'Currently notifying Global only; add site-specific users as needed')}
                            </span>
                          </div>
                          <span className="recipient-count">
                            {currentTabUserIds.length}/200
                          </span>
                        </div>
                        <UserSelect
                          disabled={!canManage || colorReviewFormBusy}
                          size="small"
                          className="recipient-select admin-recipient-combobox"
                          valueType="string"
                          multiple
                          value={currentTabUserIds}
                          onChange={(value) =>
                            handleSetCurrentTabUsers(normalizeRecipientIds(value))
                          }
                          maxTagCount="responsive"
                          placeholder={t('搜索姓名、邮箱或部门', 'Search name, email, or department')}
                          classNames={{
                            root: 'admin-recipient-root',
                            trigger: 'admin-recipient-trigger',
                            popover: 'admin-recipient-popover',
                            search: 'admin-recipient-search',
                            list: 'admin-recipient-list',
                            listItem: 'admin-recipient-option',
                            tag: 'admin-recipient-tag',
                            empty: 'admin-recipient-empty',
                          }}
                        />
                      </div>

                      <div className="recipient-card">
                        <div className="recipient-card-heading">
                          <div>
                            <strong>
                              {activeCountryTab === 'ALL'
                                ? t('全局群机器人 (Webhook 直推)', 'Global Webhook Bots')
                                : tf('{country} 专属群机器人', '{country} Webhook Bots', { country: activeCountryName })}
                            </strong>
                            <span>
                              {currentTabBotIds.length
                                ? activeCountryTab === 'ALL'
                                  ? tf('已选 {count} 个群机器人（将叠加抄送各国预警）', '{count} bot(s) selected (CC on all site alerts)', {
                                      count: currentTabBotIds.length,
                                    })
                                  : tf('已选 {count} 个专属群机器人（将与全局对象叠加发送）', '{count} site bot(s) selected (combined with Global)', {
                                      count: currentTabBotIds.length,
                                    })
                                : activeCountryTab === 'ALL'
                                  ? t('勾选接收预警的 Webhook 群机器人，将同步抄送各国预警', 'Select Webhook bots to CC on all site alerts')
                                  : t('当前仅发给全局群机器人；可按需叠加勾选本国专属群机器人', 'Currently notifying Global bots only; add site bots as needed')}
                            </span>
                          </div>
                          <div className="webhook-heading-actions">
                            <span className="recipient-count">
                              {currentTabBotIds.length}/{availableBots.length}
                            </span>
                            {onNavigateToRobots && (
                              <button
                                type="button"
                                className="recipient-manage-robots-link"
                                onClick={onNavigateToRobots}
                                title={t('前往机器人管理页统一管理群机器人 Webhook', 'Manage Webhook bots in Bot Manager')}
                              >
                                <span>{t('管理机器人', 'Manage Bots')}</span>
                                <ExternalLink size={11} />
                              </button>
                            )}
                          </div>
                        </div>

                        {botsError && (
                          <div className="admin-feedback error" role="alert" style={{ marginBottom: 12 }}>
                            <AlertCircle size={15} />
                            <div>
                              <strong>{t('群机器人配置读取失败', 'Failed to Load Bots')}</strong>
                              <span>{td(botsError)}</span>
                            </div>
                            <button
                              type="button"
                              className="hud-btn hud-btn-ghost webhook-btn-sm"
                              onClick={() => void reloadBots()}
                            >
                              {t('重试', 'Retry')}
                            </button>
                          </div>
                        )}

                        <div className="webhook-select-container">
                          {botsLoading && !availableBots.length ? (
                            <div className="preview-loading-card" style={{ padding: '12px 8px' }}>
                              <LoaderCircle className="admin-spinner" size={13} />
                              <span>{t('正在读取群机器人…', 'Loading webhook bots…')}</span>
                            </div>
                          ) : availableBots.length === 0 ? (
                            <div className="webhook-empty-state" role="status">
                              <Bot size={22} style={{ opacity: 0.4, marginBottom: 4 }} />
                              <span>{t('暂无可用群机器人', 'No Webhook bots available')}</span>
                              {onNavigateToRobots && (
                                <button
                                  type="button"
                                  className="hud-btn hud-btn-ghost webhook-btn-sm"
                                  style={{ marginTop: 6 }}
                                  onClick={onNavigateToRobots}
                                >
                                  {t('前往「机器人管理」添加', 'Add in "Bots"')}
                                </button>
                              )}
                            </div>
                          ) : (
                            <div className="webhook-select-list">
                              {availableBots.map((bot) => {
                                const isChecked = currentTabBotIds.some((id) => extractRobotId(id) === extractRobotId(bot.id));
                                const isBotDisabled = bot.enabled === false;
                                const displayBotName = td(bot.name);
                                return (
                                  <div
                                    key={bot.id}
                                    className={`webhook-select-item ${isChecked ? 'is-selected' : ''} ${isBotDisabled ? 'is-disabled' : ''}`}
                                    onClick={() => handleToggleCurrentTabBot(bot.id)}
                                  >
                                    <input
                                      type="checkbox"
                                      className="webhook-bot-checkbox"
                                      checked={isChecked}
                                      onChange={() => handleToggleCurrentTabBot(bot.id)}
                                      onClick={(e) => e.stopPropagation()}
                                    />
                                    <div className="webhook-select-info">
                                      <div className="webhook-select-name-row">
                                        <Bot
                                          size={13}
                                          style={{
                                            color: isBotDisabled
                                              ? 'var(--lt-color-carbon-muted)'
                                              : 'var(--lt-color-rhine-blue)',
                                          }}
                                        />
                                        <span className="webhook-select-name" title={displayBotName}>
                                          {displayBotName}
                                        </span>
                                        {bot.isDefault && (
                                          <span className="webhook-bot-badge is-default" title={t('系统默认推送群机器人', 'System default push bot')}>
                                            <Star size={9} />
                                            {t('默认', 'Default')}
                                          </span>
                                        )}
                                        {isBotDisabled && (
                                          <span className="webhook-bot-badge is-disabled" title={t('已停用', 'Disabled')}>
                                            {t('已停用', 'Disabled')}
                                          </span>
                                        )}
                                        {bot.hasSecret && (
                                          <span className="webhook-bot-secret-badge" title={t('已配置签名密钥', 'Signing secret enabled')}>
                                            <KeyRound size={9} />
                                          </span>
                                        )}
                                      </div>
                                      <span className="webhook-select-url" title={bot.urlMasked || bot.id}>
                                        {bot.urlMasked || bot.id}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="recipient-help">
                    {t(
                      '「立即发送」将按各国实际异常款色推送给该国专属对象及全局抄送对象；「测试发送到本人」仅向当前登录人私信推送，不打扰群机器人或各国运营。图片按明细数量自动延长，过长时连续显示多张图片。',
                      '"Send Now" routes each site\'s flagged colors to its dedicated recipients plus Global CCs; "Test to Me" sends only to you via DM without disturbing groups. Tall tables split automatically across stitched images.',
                    )}
                  </div>
                </fieldset>

                {colorReviewConfigError && <p role="alert" className="text-destructive">{td(colorReviewConfigError)}</p>}
                <ColorReviewImagePreviewCard
                  onContext={setColorReviewPreviewContext}
                  ready={!colorReviewConfigLoading && !colorReviewConfigError}
                  threshold={colorReviewRuleError ? undefined : colorReviewRule.divergenceThreshold}
                  thresholdFewColors={colorReviewRuleError ? undefined : colorReviewRule.thresholdFewColors}
                  thresholdManyColors={colorReviewRuleError ? undefined : colorReviewRule.thresholdManyColors}
                  disabled={!canManage || colorReviewConfigLoading || Boolean(colorReviewConfigError)}
                  onZoom={(url) => openImagePreview(url, t('各国异常款色与真实鞋图', 'Site Flagged Colorways & Product Photos'))}
                />

                {colorReviewDiag && !colorReviewRuleError && (
                  <div className="color-review-diag-card">
                    <div className="color-review-diag-header">
                      <span>{t('最新复核诊断概览', 'Latest Review Diagnostics')}</span>
                      <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
                        {tf('批次：{batchId}', 'Batch: {batchId}', { batchId: colorReviewDiag.batchId || '' })}
                      </span>
                    </div>
                    <div>
                      {t('周期 ', 'Cycle ')}
                      <strong>[{colorReviewDiag.cycle}]</strong>
                      {tf(
                        '：已分析 {total} 项颜色比例，检测到 {spus} 款（共 {items} 项款色）30d 比例偏差超过预警阈值（≤3色 {few}% / >3色 {many}%）。',
                        ': analyzed {total} color ratios and flagged {spus} style(s) ({items} colorways) exceeding 30d deviation threshold (≤3 colors: {few}% / >3 colors: {many}%).',
                        {
                          total: colorReviewDiag.totalItems ?? 0,
                          spus: colorReviewDiag.anomalySpuCount ?? 0,
                          items: colorReviewDiag.anomalyCount ?? 0,
                          few: colorReviewRule.thresholdFewColors ?? 10,
                          many: colorReviewRule.thresholdManyColors ?? 5,
                        },
                      )}
                    </div>
                    {colorReviewDiag.countrySummary && (
                      <div style={{ fontSize: 12, marginTop: 4, color: 'var(--foreground)' }}>
                        <strong>{t('各国 30d 比例偏差异常：', 'Site 30d Ratio Deviations: ')}</strong>
                        {td(colorReviewDiag.countrySummary)}
                      </div>
                    )}
                    <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
                      {tf('诊断说明：{reason}。运营可前往「比例维护」页面查看异动标记与参考建议。', 'Status: {reason}. Operators can inspect flags and 30d/90d guidance on the Allocation page.', {
                        reason: colorReviewDiag.reason === '已生成的复核周期'
                          ? t('已生成的复核周期', 'Generated review cycle')
                          : (colorReviewDiag.reason ? td(colorReviewDiag.reason) : t('就绪', 'Ready')),
                      })}
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                      <UniversalLink
                        to="/config/reorder-allocation"
                        className="hud-btn hud-btn-sm"
                        style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      >
                        <ExternalLink size={12} /> {t('前往比例维护', 'Open Allocation Page')}
                      </UniversalLink>
                      <UniversalLink
                        to="https://example.invalid/opsgrid/sources/color-ratios"
                        target="_blank"
                        rel="noreferrer"
                        className="hud-btn hud-btn-ghost hud-btn-sm"
                        style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      >
                        <ExternalLink size={12} /> {t('查看多维表格', 'View Bitable')}
                      </UniversalLink>
                    </div>
                  </div>
                )}

                <div className="editor-actions">
                  {canManage && (
                    <>
                      <button
                        type="button"
                        className="hud-btn"
                        disabled={colorReviewFormBusy || botsLoading || Boolean(colorReviewRuleError)}
                        onClick={handleSaveColorReview}
                      >
                        <BusyLabel busy={isColorReviewSaving} icon={Save}>
                          {isColorReviewSaving ? t('保存中…', 'Saving…') : t('保存设置', 'Save Settings')}
                        </BusyLabel>
                      </button>
                      <button
                        type="button"
                        className="hud-btn hud-btn-primary"
                        disabled={colorReviewFormBusy || botsLoading || Boolean(botsError) || Boolean(colorReviewRuleError)}
                        onClick={handleSendColorReview}
                        title={t('按当前配置的阈值与四国/全局接收对象立即发送预警通知', 'Send alerts now using current thresholds and recipients')}
                      >
                        <BusyLabel busy={isColorReviewSending} icon={Send}>
                          {isColorReviewSending ? t('发送中…', 'Sending…') : t('立即发送', 'Send Now')}
                        </BusyLabel>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="hud-btn hud-btn-ghost"
                    disabled={!canManage || colorReviewFormBusy || botsLoading || Boolean(botsError) || Boolean(colorReviewRuleError)}
                    onClick={handleTestColorReview}
                    title={t('只向当前登录人发送四国独立测试卡片，不触达已配置的群机器人和其他人员', 'Send test site cards to yourself only (no bots or other users)')}
                  >
                    <BusyLabel busy={isColorReviewTesting} icon={Send}>
                      {isColorReviewTesting ? t('个人测试中…', 'Testing…') : t('测试发送到本人', 'Test to Me')}
                    </BusyLabel>
                  </button>
                </div>
              </div>
            </div>
          ) : (
          <div className="push-editor" aria-busy={formBusy}>
            <div className="form-grid form-grid-primary">
              <label>
                <span>{t('任务名称', 'Task Name')}</span>
                <input
                  value={draft.name}
                  disabled={!canManage}
                  onChange={(event) => change('name', event.target.value)}
                />
              </label>
              <label>
                <span>{t('摘要范围', 'Digest Scope')}</span>
                <Select
                  value={draft.kind}
                  disabled={!canManage || draft.templateType === 'image'}
                  onValueChange={(value) => change('kind', value as PushDraft['kind'])}
                >
                  <SelectTrigger
                    size="sm"
                    className="w-full bg-background"
                    title={
                      draft.templateType === 'image'
                        ? t('图片摘要固定使用每日汇总', 'Image digests always use Daily Summary')
                        : undefined
                    }
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="frosted-popover">
                    <SelectItem value="daily">{t('每日汇总', 'Daily Summary')}</SelectItem>
                    <SelectItem value="country">{t('国家摘要', 'By Site')}</SelectItem>
                  </SelectContent>
                </Select>
              </label>
              {draft.kind === 'country' && (
                <label>
                  <span>{t('国家', 'Site / Country')}</span>
                  <input
                    value={draft.country || ''}
                    disabled={!canManage}
                    onChange={(event) =>
                      change('country', event.target.value || null)
                    }
                    placeholder={t('输入国家名称', 'Enter site name')}
                  />
                </label>
              )}
              <label>
                <span>{t('消息格式', 'Message Format')}</span>
                <Select
                  value={draft.templateType}
                  disabled={!canManage}
                  onValueChange={(value) => changeTemplateType(value as PushTemplateType)}
                >
                  <SelectTrigger size="sm" className="w-full bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="frosted-popover">
                    <SelectItem value="image">{t('图片摘要（推荐）', 'Image Digest (Recommended)')}</SelectItem>
                    <SelectItem value="text">{t('纯文本（兼容）', 'Plain Text (Legacy)')}</SelectItem>
                    <SelectItem value="card">{t('交互卡片（兼容）', 'Interactive Card (Legacy)')}</SelectItem>
                  </SelectContent>
                </Select>
              </label>
            </div>

            <section
              className="auto-push-section"
              aria-labelledby="auto-push-title"
            >
              <div className="auto-push-header">
                <div className="auto-push-title-group">
                  <Clock size={15} style={{ color: 'var(--lt-color-rhine-blue)' }} />
                  <div>
                    <strong id="auto-push-title">{t('自动推送设置', 'Auto-Push Schedule')}</strong>
                    <span>{t('配置每日定时触发或在当天首次数据就绪时自动推送', 'Configure a fixed daily time or trigger automatically on first ready snapshot')}</span>
                  </div>
                </div>
                <label className="auto-push-switch-label">
                  <input
                    type="checkbox"
                    className="auto-push-checkbox"
                    disabled={!canManage}
                    checked={draft.enabled}
                    onChange={(event) => change('enabled', event.target.checked)}
                  />
                  <span className="auto-push-switch-text">
                    {draft.enabled ? t('已启用自动推送', 'Auto-Push Enabled') : t('未启用自动推送', 'Auto-Push Disabled')}
                  </span>
                </label>
              </div>

              <div
                className={`auto-push-body ${draft.enabled ? 'is-enabled' : 'is-disabled'}`}
              >
                <div className="auto-push-trigger-modes">
                  <div
                    className={`auto-push-mode-card ${draft.triggerType === 'scheduled' ? 'is-active' : ''}`}
                    onClick={() => canManage && change('triggerType', 'scheduled')}
                  >
                    <div className="auto-push-mode-radio">
                      <input
                        type="radio"
                        name="triggerType"
                        value="scheduled"
                        disabled={!canManage}
                        checked={draft.triggerType === 'scheduled'}
                        onChange={() => canManage && change('triggerType', 'scheduled')}
                      />
                    </div>
                    <div className="auto-push-mode-content">
                      <div className="auto-push-mode-title">
                        <Clock size={14} />
                        <strong>{t('定时推送', 'Fixed Schedule')}</strong>
                        <span className="auto-push-mode-tag">{t('固定时间', 'Fixed Time')}</span>
                      </div>
                      <p className="auto-push-mode-desc">
                        {t('在每日设定的固定时刻自动向接收对象发送最新库存摘要。', 'Dispatches the latest inventory digest at the configured daily time.')}
                      </p>
                      {draft.triggerType === 'scheduled' && (
                        <div
                          className="auto-push-scheduled-fields"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <label>
                            <span>{t('发送时间', 'Send Time')}</span>
                            <input
                              type="time"
                              value={draft.scheduleTime}
                              onChange={(e) =>
                                change('scheduleTime', e.target.value)
                              }
                            />
                          </label>
                          <label>
                            <span>{t('时区', 'Timezone')}</span>
                            <input
                              value={draft.timezone}
                              onChange={(e) =>
                                change('timezone', e.target.value)
                              }
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  </div>

                  <div
                    className={`auto-push-mode-card ${draft.triggerType === 'first_daily_update' ? 'is-active' : ''}`}
                    onClick={() => canManage && change('triggerType', 'first_daily_update')}
                  >
                    <div className="auto-push-mode-radio">
                      <input
                        type="radio"
                        name="triggerType"
                        value="first_daily_update"
                        checked={draft.triggerType === 'first_daily_update'}
                        onChange={() =>
                          change('triggerType', 'first_daily_update')
                        }
                      />
                    </div>
                    <div className="auto-push-mode-content">
                      <div className="auto-push-mode-title">
                        <Zap size={14} />
                        <strong>{t('每日首次数据更新', 'First Daily Data Ready')}</strong>
                        <span className="auto-push-mode-tag auto-push-mode-tag-recommended">
                          {t('推荐', 'Recommended')}
                        </span>
                      </div>
                      <p className="auto-push-mode-desc">
                        {t('当系统在当天首次完成数据同步并生成就绪快照时，自动触发推送（每日仅推 1 次）。', 'Triggers once per day right after the first snapshot sync completes.')}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </section>
            <section
              className="recipient-field"
              aria-labelledby="recipient-title"
            >
              <div className="recipient-heading">
                <div>
                  <strong id="recipient-title">{t('接收对象', 'Recipients')}</strong>
                  <span>
                    {t('可直接搜索通讯录人员或机器人所在群组，人员和群组可混合多选', 'Search directory users or select Webhook bots; combine users and groups freely.')}
                  </span>
                </div>
                <button
                  type="button"
                  className="recipient-self-toggle"
                  onClick={() => {
                    if (!access.userId) return;
                    const hasSelf = draft.recipientUserIds.includes(
                      access.userId,
                    );
                    change(
                      'recipientUserIds',
                      hasSelf
                        ? draft.recipientUserIds.filter(
                          (id) => id !== access.userId,
                        )
                        : [...draft.recipientUserIds, access.userId],
                    );
                  }}
                  disabled={!access.userId}
                >
                  {draft.recipientUserIds.includes(access.userId || '')
                    ? t('已添加自己', 'Added Me')
                    : t('添加自己', 'Add Me')}
                </button>
              </div>
              <div className="recipient-cards">
                <div className="recipient-card">
                  <div className="recipient-card-heading">
                    <div>
                      <strong>{t('指定人员', 'Specific Users')}</strong>
                      <span>
                        {draft.recipientUserIds.length
                          ? tf('已选 {count} 人', '{count} selected', { count: draft.recipientUserIds.length })
                          : t('可搜索姓名后多选', 'Search names to multi-select')}
                      </span>
                    </div>
                    <span className="recipient-count">
                      {draft.recipientUserIds.length}/200
                    </span>
                  </div>
                  <UserSelect
                    disabled={!canManage}
                    size="small"
                    className="recipient-select admin-recipient-combobox"
                    valueType="string"
                    multiple
                    value={draft.recipientUserIds}
                    onChange={(value) =>
                      change('recipientUserIds', normalizeRecipientIds(value))
                    }
                    maxTagCount="responsive"
                    placeholder={t('搜索姓名、邮箱或部门', 'Search name, email, or department')}
                    classNames={{
                      root: 'admin-recipient-root',
                      trigger: 'admin-recipient-trigger',
                      popover: 'admin-recipient-popover',
                      search: 'admin-recipient-search',
                      list: 'admin-recipient-list',
                      listItem: 'admin-recipient-option',
                      tag: 'admin-recipient-tag',
                      empty: 'admin-recipient-empty',
                    }}
                  />
                </div>
                <div className="recipient-card">
                  <div className="recipient-card-heading">
                    <div>
                      <strong>{t('群机器人 (Webhook 直推)', 'Webhook Bots')}</strong>
                      <span>
                        {draft.recipientGroupIds.length
                          ? tf('已选 {count} 个群机器人', '{count} bot(s) selected', { count: draft.recipientGroupIds.length })
                          : t('勾选接收每日推送的 Webhook 群机器人，支持多选', 'Select Webhook bots for daily pushes (multi-select)')}
                      </span>
                    </div>
                    <div className="webhook-heading-actions">
                      <span className="recipient-count">
                        {draft.recipientGroupIds.length}/20
                      </span>
                      {onNavigateToRobots && (
                        <button
                          type="button"
                          className="recipient-manage-robots-link"
                          onClick={onNavigateToRobots}
                          title={t('前往机器人管理页统一管理群机器人 Webhook', 'Manage Webhook bots in Bot Manager')}
                        >
                          <span>{t('管理机器人', 'Manage Bots')}</span>
                          <ExternalLink size={11} />
                        </button>
                      )}
                    </div>
                  </div>

                  {botsError && (
                    <div className="admin-feedback error" role="alert" style={{ marginBottom: 12 }}>
                      <AlertCircle size={15} />
                      <div>
                        <strong>{t('群机器人配置读取失败', 'Failed to Load Bots')}</strong>
                        <span>{td(botsError)}</span>
                      </div>
                      <button
                        type="button"
                        className="hud-btn hud-btn-ghost webhook-btn-sm"
                        onClick={() => void reloadBots()}
                      >
                        {t('重试', 'Retry')}
                      </button>
                    </div>
                  )}

                  <div className="webhook-select-container">
                    {botsLoading && !availableBots.length ? (
                      <div className="preview-loading-card" style={{ padding: '12px 8px' }}>
                        <LoaderCircle className="admin-spinner" size={13} />
                        <span>{t('正在读取群机器人…', 'Loading webhook bots…')}</span>
                      </div>
                    ) : availableBots.length === 0 ? (
                      <div className="webhook-empty-state" role="status">
                        <Bot size={22} style={{ opacity: 0.4, marginBottom: 4 }} />
                        <span>{t('暂无可用群机器人', 'No Webhook bots available')}</span>
                        {onNavigateToRobots && (
                          <button
                            type="button"
                            className="hud-btn hud-btn-ghost webhook-btn-sm"
                            style={{ marginTop: 6 }}
                            onClick={onNavigateToRobots}
                          >
                            {t('前往「机器人管理」添加', 'Add in "Bots"')}
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="webhook-select-list">
                        {availableBots.map((bot) => {
                          const isChecked = draft.recipientGroupIds.includes(bot.id);
                          const isBotDisabled = bot.enabled === false;
                          const displayBotName = td(bot.name);
                          return (
                            <div
                              key={bot.id}
                              className={`webhook-select-item ${isChecked ? 'is-selected' : ''} ${isBotDisabled ? 'is-disabled' : ''}`}
                              onClick={() => canManage && toggleBot(bot)}
                            >
                              <input
                                type="checkbox"
                                className="webhook-bot-checkbox"
                                checked={isChecked}
                                onChange={() => toggleBot(bot)}
                                onClick={(e) => e.stopPropagation()}
                              />
                              <div className="webhook-select-info">
                                <div className="webhook-select-name-row">
                                  <Bot
                                    size={13}
                                    style={{
                                      color: isBotDisabled
                                        ? 'var(--lt-color-carbon-muted)'
                                        : 'var(--lt-color-rhine-blue)',
                                    }}
                                  />
                                  <span className="webhook-select-name" title={displayBotName}>
                                    {displayBotName}
                                  </span>
                                  {bot.isDefault && (
                                    <span className="webhook-bot-badge is-default" title={t('系统默认推送群机器人', 'System default push bot')}>
                                      <Star size={9} />
                                      {t('默认', 'Default')}
                                    </span>
                                  )}
                                  {isBotDisabled && (
                                    <span className="webhook-bot-badge is-disabled" title={t('已停用', 'Disabled')}>
                                      {t('已停用', 'Disabled')}
                                    </span>
                                  )}
                                  {bot.hasSecret && (
                                    <span className="webhook-bot-secret-badge" title={t('已配置签名密钥', 'Signing secret enabled')}>
                                      <KeyRound size={9} />
                                    </span>
                                  )}
                                </div>
                                <span className="webhook-select-url" title={bot.urlMasked || bot.id}>
                                  {bot.urlMasked || bot.id}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div className="recipient-help">
                {t(
                  '顶部“测试发送”只投递给当前登录用户；勾选群机器人后将在每日数据就绪或定时时刻自动推送。',
                  '"Test to Me" sends only to you; selected Webhook bots receive automated dispatches on schedule or first sync.',
                )}
              </div>
            </section>
            {draft.templateType === 'image' ? (
              <div className="image-template-note">
                <MessageSquareText size={18} />
                <div>
                  <strong>{t('固定管理决策摘要模板', 'Fixed Executive Digest Template')}</strong>
                  <span>
                    {t(
                      '服务端将日期、版本、库存、近 30 天销量、国家指标和 Top 风险 SKU 合成为高清 PNG。',
                      'Server renders date, version, inventory, 30d sales, site KPIs, and top risk SKUs into a high-resolution PNG.',
                    )}
                  </span>
                </div>
              </div>
            ) : (
              <>
                <label className="template-field">
                  <span>{t('内容模板', 'Message Template')}</span>
                  <textarea
                    value={draft.template}
                    readOnly={!canManage}
                    onChange={(event) => change('template', event.target.value)}
                    rows={7}
                  />
                </label>
                <div className="template-variables">
                  {t('可用变量：date · country · inventory · sales · risks · snapshotLink', 'Variables: date · country · inventory · sales · risks · snapshotLink')}
                </div>
              </>
            )}
            <details className="push-advanced">
              <summary>{t('高级参数 (重试与时区)', 'Advanced (Retries & Timezone)')}</summary>
              <div className="form-grid">
                <label>
                  <span>{t('时区', 'Timezone')}</span>
                  <input
                    value={draft.timezone}
                    disabled={!canManage}
                    onChange={(event) => change('timezone', event.target.value)}
                  />
                </label>
                <label>
                  <span>{t('失败重试次数', 'Max Retries')}</span>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={draft.retryLimit}
                    disabled={!canManage}
                    onChange={(event) =>
                      change('retryLimit', Number(event.target.value))
                    }
                  />
                </label>
              </div>
            </details>
            <div className="editor-actions">
              {canManage && (
                <>
                  <button
                    className="hud-btn"
                    disabled={formBusy}
                    onClick={() => void save()}
                  >
                    <BusyLabel busy={action === 'save'} icon={Save}>
                      {action === 'save' ? t('保存中…', 'Saving…') : t('保存', 'Save')}
                    </BusyLabel>
                  </button>
                  <button
                    className="hud-btn hud-btn-primary"
                    disabled={formBusy}
                    onClick={sendNow}
                  >
                    <BusyLabel busy={action === 'send'} icon={Send}>
                      {action === 'send' ? t('发送中…', 'Sending…') : t('立即发送', 'Send Now')}
                    </BusyLabel>
                  </button>
                </>
              )}
              <button
                className="hud-btn hud-btn-ghost"
                disabled={formBusy}
                onClick={() => void renderPreview()}
              >
                <BusyLabel busy={action === 'preview'} icon={RefreshCw}>
                  {action === 'preview' ? t('生成中…', 'Generating…') : t('预览', 'Preview')}
                </BusyLabel>
              </button>
              {canManage && (
                <button
                  className="hud-btn hud-btn-ghost"
                  disabled={formBusy || !access.userId}
                  onClick={test}
                >
                  <BusyLabel busy={action === 'test'} icon={Send}>
                    {action === 'test' ? t('发送中…', 'Sending…') : t('发给自己测试', 'Test to Me')}
                  </BusyLabel>
                </button>
              )}
              {canManage && selectedId && (
                <button
                  className="icon-danger"
                  title={t('删除配置', 'Delete task')}
                  aria-label={action === 'delete' ? t('删除中', 'Deleting') : t('删除配置', 'Delete task')}
                  disabled={formBusy}
                  onClick={remove}
                >
                  {action === 'delete' ? (
                    <LoaderCircle className="admin-spinner" size={15} />
                  ) : (
                    <Trash2 size={15} />
                  )}
                </button>
              )}
              {previewImageUrl && draft.templateType === 'image' && (
                <button
                  type="button"
                  className="push-thumbnail-preview"
                  title={t('点击查看高清决策大图', 'Click to view high-res digest image')}
                  onClick={() =>
                    openImagePreview(
                      previewImageUrl,
                      t('每日库销决策摘要 · 现代终端 HUD 大图', 'Daily Inventory Decision Digest · HUD Preview'),
                    )
                  }
                >
                  <Image src={previewImageUrl} alt={t('HUD 预览缩略图', 'HUD Preview Thumbnail')} />
                  <span className="push-thumbnail-badge">{t('查看大图', 'View Full Image')}</span>
                </button>
              )}
            </div>
            {action === 'preview' && (
              <div className="preview-loading-card">
                <LoaderCircle className="admin-spinner" size={16} />
                <span>{t('正在调用云端渲染引擎生成 2400px Retina 高清决策大图…', 'Rendering 2400px Retina digest image in cloud engine…')}</span>
              </div>
            )}
            {preview && action !== 'preview' && draft.templateType !== 'image' && (
              <pre className="push-preview">{preview.content}</pre>
            )}
          </div>
          )}
        </div>
      )}

      <ImagePreviewModal image={activeImage} onClose={closeImagePreview} />
    </div>
  );
}
