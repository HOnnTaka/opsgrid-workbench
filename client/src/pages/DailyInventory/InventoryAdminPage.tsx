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

function formatShanghaiDateTime(value: string): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour12: false,
  });
}

const tabs: Array<{
  id: Tab;
  label: string;
  icon: typeof History;
}> = [
    { id: 'calculation', label: '计算配置', icon: Settings2 },
    { id: 'snapshots', label: '快照管理', icon: History },
    { id: 'push', label: '摘要推送', icon: MessageSquareText },
    { id: 'robots', label: '机器人管理', icon: Bot },
    { id: 'approval', label: '审批中心', icon: ShieldCheck },
    { id: 'members', label: '角色成员', icon: Users },
  ];
function createEmptyPush(userId: string | null): PushDraft {
  return {
    name: '每日库存图片摘要',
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
        <strong>正在打开 系统管理</strong>
        <span>核验管理权限与历史快照…</span>
      </div>
    );
  const canManage = access?.canManage === true;
  const isAuthenticated = access?.authenticated === true;
  const roleLabel = access?.role ? INVENTORY_ROLE_LABELS[access.role] : '未登录';
  // 全部登录角色均可查看系统管理各页签；成员增删、配置保存等写操作仍由 canManage 单独把关
  const visibleTabs = tabs;

  if (!isAuthenticated) {
    return (
      <section className="inventory-admin-page inventory-admin-denied">
        <div className="admin-header-row">
          <div className="admin-denied-header-badge">
            <ShieldAlert size={15} />
            <span>系统管理受限模式</span>
          </div>
          <div className="admin-header-actions">
            <button
              type="button"
              className="admin-role admin-role-clickable"
              onClick={() => setShowRoleGuide(true)}
              title="点击查看当前账号权限与授权指引"
            >
              <ShieldAlert size={14} />
              <span>{roleLabel} (无管理权限)</span>
            </button>
          </div>
        </div>

        <div className="admin-denied-card" role="alert">
          <div className="admin-denied-icon-wrap">
            <ShieldAlert size={44} className="admin-denied-icon" />
          </div>
          <h2 className="admin-denied-title">无法访问系统管理页</h2>
          <p className="admin-denied-desc">
            当前账号未登录或权限校验失败，无法打开系统管理页。
          </p>
          <div className="admin-denied-info-box">
            <Info size={16} />
            <span>
              系统管理页对全部登录成员开放只读查看，涵盖计算配置、快照管理、摘要推送、机器人、审批中心与角色成员；配置修改与成员增删仅<strong>管理员</strong>可操作。
            </span>
          </div>
          <div className="admin-denied-actions">
            <button
              type="button"
              className="hud-btn hud-btn-primary admin-denied-btn"
              onClick={() => navigate(INVENTORY_ROUTES.operations)}
            >
              返回库销看板
            </button>
            <button
              type="button"
              className="hud-btn hud-btn-ghost admin-denied-btn"
              onClick={() => setShowRoleGuide(true)}
            >
              <ExternalLink size={14} />
              <span>查看角色配置指引</span>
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
          aria-label="系统管理"
        >
          <span className="admin-tab-indicator" aria-hidden="true" />
          {visibleTabs.map(({ id, label, icon: Icon }) => (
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
              {label}
            </button>
          ))}
        </div>
        <div className="admin-header-actions">
          <UniversalLink
            to={PLATFORM_ROLE_MANAGEMENT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="admin-platform-link"
            title="前往 OpsGrid 控制台管理角色与权限配置页面"
          >
            <ExternalLink size={13} />
            <span>前往控制台管理角色</span>
          </UniversalLink>
          <button
            type="button"
            className="admin-role admin-role-clickable"
            onClick={() => setShowRoleGuide(true)}
            title="点击查看当前账号权限与授权指引"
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
  const [reviewRule, updateReviewRule] = useColorReviewRule();

  const handleUpdate = (updates: Parameters<typeof updateReviewRule>[0]) => {
    if (!canManage) return;
    updateReviewRule(updates);
    toast.success('复核提醒规则设置已更新并已同步系统配置');
  };

  const scheduleDaysKey = reviewRule.scheduleDays.join(',');

  return (
    <div className="sync-schedule-card" style={{ marginBottom: 16 }}>
      <div className="sync-schedule-header">
        <div className="sync-schedule-title-area">
          <div className="sync-schedule-title">
            <BellRing size={16} className="text-primary" />
            <strong>颜色比例定期复核与偏离预警通知</strong>
            <span className="sync-mode-badge targeted">
              {reviewRule.scheduleDays.join('/')}日 · 偏离阈值 &gt;{reviewRule.divergenceThreshold}%
            </span>
          </div>
          <p className="sync-schedule-desc">
            在设定执行日自动比对销量批次，当款色 30 天销量较上期波动超过设定阈值时触发群通知，并在比例维护页标注异动与 30d/90d 参考建议，由运营复核确认。
          </p>
        </div>
      </div>

      <div className="sync-schedule-body" style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--card-border, rgba(27, 43, 43, 0.12))' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 11, color: 'var(--muted-foreground)', marginBottom: 6 }}>定期复核执行日：</div>
            <div style={{ display: 'flex', gap: 8 }}>
              {[
                { label: '每月 5/20 日', days: [5, 20] },
                { label: '每月 1/15 日', days: [1, 15] },
                { label: '每周一', days: [1, 8, 15, 22] },
              ].map((opt) => {
                const isSelected = scheduleDaysKey === opt.days.join(',');
                return (
                  <button
                    key={opt.label}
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
            <div style={{ fontSize: 11, color: 'var(--muted-foreground)', marginBottom: 6 }}>销量波动偏离预警阈值：</div>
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
        toast.error("请至少指定一个有效同步整点小时（0~23）");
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
      toast.success("页面更新探测配置已保存。");
    } catch (err) {
      toast.error(errorMessage(err, "保存调度配置失败"));
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setConfig(DEFAULT_SYNC_SCHEDULE_CONFIG);
    setHoursInput(DEFAULT_SYNC_SCHEDULE_CONFIG.scheduleHours.join(", "));
    setCronInput(DEFAULT_SYNC_SCHEDULE_CONFIG.cronMinutes.join(", "));
    toast.info("已恢复为系统默认推荐配置，点击保存后生效。");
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
            <strong>页面数据更新探测</strong>
            <span className="sync-mode-badge targeted">
              {`靶向探测模式 (${formattedProbeDelay})`}
            </span>
          </div>
          <p className="sync-schedule-desc">
            按计划时段检查已发布快照，发现新版后自动更新页面。快照生成周期可在控制台自动化任务中配置。
          </p>
        </div>
        <div className="sync-schedule-actions">
          <button
            type="button"
            className="hud-btn hud-btn-ghost"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "收起配置" : "展开可编辑配置"}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="sync-schedule-body">
          {loadError && (
            <div className="sync-load-error" role="alert">
              <AlertCircle size={14} />
              <span>
                调度配置读取失败，当前显示的是系统默认值。为避免覆盖服务端配置，保存已禁用，请刷新页面重试。
              </span>
            </div>
          )}
          <div className="sync-params-grid">
            <div className="sync-param-item full-width">
              <label className="sync-field-label">
                每日探测计划整点小时（0~23，逗号分隔）：
              </label>
              <input
                type="text"
                className="admin-input"
                value={hoursInput}
                onChange={(e) => setHoursInput(e.target.value)}
                placeholder="如: 0, 1, 2, ..., 23"
                disabled={!canManage}
              />
              <span className="sync-param-tip">
                当前配置了 {hoursInput.split(/[,，\s]+/).filter(Boolean).length} 个计划窗口。
              </span>
            </div>

            <div className="sync-param-item">
              <label className="sync-field-label">
                页面探测阶梯（整点后分钟，逗号分隔）：
              </label>
              <input
                type="text"
                className="admin-input"
                value={cronInput}
                onChange={(e) => setCronInput(e.target.value)}
                placeholder="如: 5, 6, 8, 10"
                disabled={!canManage}
              />
              <span className="sync-param-tip">
                按这些时间检查已发布快照；本配置不会更改平台自动化的生成时间。
              </span>
            </div>

            <div className="sync-param-item">
              <label className="sync-field-label">
                前端靶向首发探针延迟（秒）：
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
                默认 330 秒；平台生成尚未完成时，按后续探测阶梯继续检查。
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
                {saving ? "正在保存…" : "保存调度配置"}
              </button>
              <button
                type="button"
                className="hud-btn hud-btn-ghost"
                disabled={saving || loading || loadError}
                onClick={handleReset}
              >
                恢复推荐默认
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SnapshotManager({ canManage = false }: { canManage?: boolean }) {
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
        `历史基础库销回填完成：新增 ${result.backfilledSnapshots} 份，跳过 ${result.skippedSnapshots} 份，失败 ${result.failedSnapshots} 份，待回填剩余 ${result.remainingSnapshots} 份`,
      );
    } catch (backfillErr) {
      toast.error(errorMessage(backfillErr, '触发历史基础库销回填失败'));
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
        toast.warning('已使用不同批次来源生成，请核对各表数据时间。');
      } else {
        toast.success(
          `快照已成功生成！日期：${res.manifest?.snapshotDate || '今日'}，版本：${res.manifest?.version?.slice(0, 18) || ''}`,
        );
      }
      await load(true);
    } catch (genError) {
      const msg = errorMessage(genError, '触发快照生成失败');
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
      setError(errorMessage(loadError, '快照历史读取失败'));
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
        <div className="admin-feedback" role="status">正在读取调度配置…</div>
      )}
      <div className="admin-toolbar">
        <div>
          <strong>趋势摘要</strong>
          <span>
            {rows ? `${rows.length} 个按日保留的趋势摘要` : '正在读取趋势摘要'}
          </span>
          {liveState && (
            <span className={`snapshot-live-state ${liveState}`}>
              {liveState === 'available'
                ? '实时数据已有新版'
                : '实时数据同步中'}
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
                title="将尚未结构化落库的历史全量快照按批回填至基础库销表"
              >
                <BusyLabel busy={backfillingHistory} icon={Database}>
                  {backfillingHistory ? '回填中…' : '回填历史基础数据'}
                </BusyLabel>
              </button>
              <button
                className="hud-btn hud-btn-primary"
                disabled={initialLoading || generating || refreshing}
                onClick={() => void handleGenerate()}
                title={
                  liveState === 'available'
                    ? '实时数据已有新版，点击立即生成最新快照'
                    : '当前已是最新快照，点击将强制重新计算'
                }
              >
                <BusyLabel busy={generating} icon={Zap}>
                  {generating ? '生成中…' : '立即生成快照'}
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
              {refreshing ? '刷新中…' : '刷新'}
            </BusyLabel>
          </button>
        </div>
      </div>
      {error ? (
        <div className="admin-feedback error" role="alert">
          <AlertCircle size={18} />
          <div>
            <strong>趋势摘要加载失败</strong>
            <span>{error}</span>
          </div>
          <button className="hud-btn hud-btn-ghost" onClick={() => void load()}>
            重试
          </button>
        </div>
      ) : initialLoading ? (
        <div className="lt-loading-placeholder" aria-live="polite">
          <div className="lt-loading-spinner" aria-hidden="true">
            <span className="spinner-inner" />
          </div>
          <strong>正在加载趋势摘要</strong>
          <span>读取按日关键指标与元数据…</span>
        </div>
      ) : (
        <div className="admin-split">
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>数据日期</th>
                  <th>生成时间</th>
                  <th>版本</th>
                  <th>状态</th>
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
                      <td>{formatShanghaiDateTime(row.generatedAt)}</td>
                      <td>
                        <code>{row.version.slice(0, 18)}</code>
                      </td>
                      <td>
                        <div className="status-badges">
                          {row.active && (
                            <span className="status-badge active">当前</span>
                          )}
                          {isLatestGenerated && (
                            <span className="status-badge latest">
                              最新已生成
                            </span>
                          )}
                          {!row.active && !isLatestGenerated && (
                            <span className="status-badge">可用</span>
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
                <strong>暂无趋势摘要</strong>
                <span>趋势摘要会在数据就绪后按业务日期自动生成。</span>
              </div>
            )}
          </div>
          <aside className="snapshot-detail">
            <h2>趋势摘要详情</h2>
            {selected ? (
              <>
                <dl>
                  <dt>版本</dt>
                  <dd>
                    <code>{selected.version}</code>
                  </dd>
                  <dt>数据日期</dt>
                  <dd>{selected.snapshotDate}</dd>
                  <dt>校验值</dt>
                  <dd>
                    <code>{selected.checksum}</code>
                  </dd>
                  <dt>写入时间</dt>
                  <dd>{formatShanghaiDateTime(selected.createdAt)}</dd>
                </dl>
                <p className="snapshot-retention-note">
                  不支持将全局决策工作台回切至历史全量页面；历史各日的基础库存与销量数据可通过独立只读视图进行查询、对比与导出。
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
                    查看该日历史基础库销
                  </button>
                </div>
              </>
            ) : (
              <div className="admin-empty">选择一个版本查看详情</div>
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
      .catch((err) => { if (active) setColorReviewConfigError(errorMessage(err, '读取复核通知设置失败，请刷新重试。')); })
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
      const msg = errorMessage(err, '读取服务端群机器人失败');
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
      toast.info(`提示：群机器人 [${bot.name}] 当前处于停用状态，若需正常投递建议点击行内启用按钮。`);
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
      setError(errorMessage(loadError, '推送配置读取失败'));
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
        toast.success('推送配置已保存。');
      },
      '保存失败',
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
        toast.success('推送配置已删除。');
      },
      '删除失败',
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
            '每日库销决策摘要 · 现代终端 HUD 大图',
          );
          toast.success('大图预览已生成并打开。');
        } else {
          const result = await request<PushPreview>(
            'post',
            '/api/inventory-push/preview',
            pushPayload(draft, availableBots),
          );
          setPreview(result);
          setPreviewImageUrl(undefined);
          toast.success('文本预览已更新。');
        }
      },
      '预览生成失败',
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
            `测试消息部分发送成功（已送达 ${res.deliveredTo || '部分目标'}，${res.failureCount} 个目标失败）。`,
          );
        } else {
          toast.success(
            res?.deliveredTo
              ? `测试消息已发送至 ${res.deliveredTo}。`
              : '测试消息已发送成功。',
          );
        }
      },
      '测试发送失败',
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
            `已成功发送 ${result.successCount || 0} 个目标，${result.failureCount} 个目标失败。`,
          );
          return;
        }
        toast.success('已发送到当前配置的接收对象。');
      },
      '发送失败',
    );
  };

  const createNew = () => {
    setAction('new');
    setSelectedId(undefined);
    setDraft(createEmptyPush(access.userId));
    setPreview(undefined);
    window.setTimeout(() => setAction(undefined), 150);
    toast.info('已创建未保存的图片摘要配置。');
  };

  const buildColorReviewPayload = (): ColorReviewNotificationConfig => {
    if (colorReviewRuleError) throw new Error(colorReviewRuleError);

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
      throw new Error('请至少在全局或四国标签中设置 1 个通知接收目标。');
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
      toast.success('复核日期、偏离阈值与四国通知人已成功保存。');
    } catch (err) {
      toast.error((err as Error)?.message || '保存设置失败');
    } finally {
      setIsColorReviewSaving(false);
    }
  };

  const reportColorReviewDispatchResult = (
    res: (BusinessNotificationResult & { countries?: string[] }) | undefined,
    mode: 'send' | 'test',
  ) => {
    const label = mode === 'send' ? '立即发送' : '测试消息发送';
    if (!res) {
      toast.error(`${label}失败：服务端未返回有效投递结果`);
      return;
    }
    if (res.status === 'failed' || (res.failureCount && res.failureCount > 0 && !res.successCount)) {
      toast.error(`${label}失败：${res.error || '部分通知目标投递未成功，请检查机器人 Webhook 与网络'}`);
      return;
    }
    if (res && res.status === 'partial_failure') {
      toast.warning(`部分${mode === 'send' ? '目标' : '国家卡片'}发送失败：已成功 ${res.successCount} 条，失败 ${res.failureCount} 条（${res.error || ''}）`);
      return;
    }
    const delivered = (res?.deliveries || []).filter((item) => item.success);
    const botDeliveryCount = delivered.filter((item) => item.channel === 'webhook_bot').length;
    const userDeliveryCount = delivered.filter((item) => item.channel === 'plugin_user').length;
    const channelSummary = delivered.length
      ? `（Webhook 群组 ${botDeliveryCount} 次 / 成员私信 ${userDeliveryCount} 次）`
      : '';
    const countryCount = res?.countries?.length || 0;
    if (mode === 'test') {
      toast.success(`测试发送成功！已仅向当前登录人推送 ${countryCount} 个国家的独立异常款色卡片${channelSummary}。`);
      return;
    }
    toast.success(
      countryCount > 0
        ? `已向当前配置的接收对象发送 ${countryCount} 个国家的异常款色预警${channelSummary}。`
        : `已向全局接收对象发送本期颜色比例复核通知${channelSummary}。`,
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
      toast.error(errorMessage(err, '立即发送失败，请检查接收对象配置与网络'));
    } finally {
      setIsColorReviewSending(false);
    }
  };

  const handleTestColorReview = async () => {
    try {
      setIsColorReviewTesting(true);
      if (colorReviewRuleError) throw new Error(colorReviewRuleError);
      if (!access.userId) throw new Error('无法识别当前登录人，不能执行个人测试发送。');

      // 测试验收始终只发给当前登录人；保存的群机器人和各国运营不会收到测试消息。
      const response = await axiosForBackend<BusinessNotificationResult & { countries?: string[] }>({
        method: 'POST', url: `${COLOR_REVIEW_NOTIFICATION_ENDPOINT}/test`, timeout: 180000,
        data: { ...colorReviewRule },
      });
      reportColorReviewDispatchResult(response.data, 'test');
    } catch (err) {
      toast.error((err as Error)?.message || '测试消息发送失败，请检查机器人 Webhook 配置与权限');
    } finally {
      setIsColorReviewTesting(false);
    }
  };

  const initialLoading = configs === undefined && !error;
  const formBusy = Boolean(action);
  return (
    <div className="admin-workspace">
      <div className="admin-toolbar">
        <div>
          <strong>推送任务</strong>
          <span>默认发送服务端渲染的图片摘要，旧文本与卡片继续兼容</span>
        </div>
        <div className="toolbar-actions">
          <button
            className="hud-btn hud-btn-ghost"
            disabled={initialLoading || refreshing}
            onClick={() => void load(true)}
          >
            <BusyLabel busy={refreshing} icon={RefreshCw}>
              {refreshing ? '刷新中…' : '刷新'}
            </BusyLabel>
          </button>
          {canManage && (
            <button
              className="hud-btn hud-btn-ghost"
              disabled={formBusy}
              onClick={createNew}
            >
              <BusyLabel busy={action === 'new'} icon={Plus}>
                新建配置
              </BusyLabel>
            </button>
          )}
        </div>
      </div>
      {error ? (
        <div className="admin-feedback error" role="alert">
          <AlertCircle size={18} />
          <div>
            <strong>推送配置加载失败</strong>
            <span>{error}</span>
          </div>
          <button className="hud-btn hud-btn-ghost" onClick={() => void load()}>
            重试
          </button>
        </div>
      ) : initialLoading ? (
        <div className="admin-loading">
          <LoaderCircle className="admin-spinner" size={20} />
          正在加载推送配置…
        </div>
      ) : (
        <div className="push-layout">
          <nav className="push-config-list" aria-label="推送配置">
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
                    <span className="push-config-item-name">{item.name}</span>
                    <span
                      className={`push-status-badge ${item.enabled ? 'is-enabled' : 'is-disabled'}`}
                    >
                      {item.enabled
                        ? isFirstUpdate
                          ? '首次更新'
                          : item.scheduleTime
                        : '未启用'}
                    </span>
                  </div>
                  <small className="push-config-item-meta">
                    <span className="push-type-tag">
                      {item.templateType === 'image'
                        ? '图片'
                        : item.templateType === 'card'
                          ? '卡片'
                          : '文本'}
                    </span>
                    <span>·</span>
                    <span>{destinations.recipientUserIds.length} 人</span>
                    <span>·</span>
                    <span>{destinations.recipientGroupIds.length} 群</span>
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
                <span className="push-config-item-name">颜色比例复核预警</span>
                <span className="push-status-badge is-enabled">
                  {colorReviewRuleError ? '待配置' : `${colorReviewDays.join('/')}日`}
                </span>
              </div>
              <small className="push-config-item-meta">
                <span className="push-type-tag">业务预警</span>
                <span>·</span>
                <span>{colorReviewRuleError ? '规则待完善' : `偏离>${colorReviewThreshold}%`}</span>
                <span>·</span>
                <span>{totalCountryRecipients.total > 0 ? `四国(${totalCountryRecipients.total})` : `${colorReviewUserIds.length} 人`}</span>
                <span>·</span>
                <span>{colorReviewBotIds.length} 全局群</span>
              </small>
            </button>
            {!configs?.length && (
              <div className="admin-empty">
                <strong>暂无推送任务</strong>
                <span>点击“新建配置”创建第一条图片摘要任务。</span>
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
                  <strong style={{ fontSize: 14 }}>颜色比例定期复核与偏离预警通知</strong>
                  <span className="push-status-badge is-enabled">
                    {colorReviewRuleError ? '规则待完善' : `${colorReviewDays.join('/')}日 · 30d偏差阈值 ≤3色 ${colorReviewRule.thresholdFewColors ?? 10}% / >3色 ${colorReviewRule.thresholdManyColors ?? 5}%`}
                  </span>
                  <span className="sync-mode-badge targeted" style={{ fontSize: 11 }}>
                    全局: {colorReviewUserIds.length} 人 / {colorReviewBotIds.length} 群
                  </span>
                  {totalCountryRecipients.total > 0 && (
                    <span className="sync-mode-badge targeted" style={{ fontSize: 11, background: 'rgba(34, 197, 94, 0.15)', color: '#16a34a' }}>
                      四国分流: {totalCountryRecipients.total} 个目标
                    </span>
                  )}
                </div>
              </div>

              <div className="color-review-editor-section">
                <div className="color-review-banner">
                  <Info size={16} className="text-primary" style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <strong>业务说明：</strong>在设定执行日自动比对款色，当款色 30d 比例偏差（当前确认比例 − 30d 销量参考比例）超过设定阈值（单款 ≤3色 {colorReviewRule.thresholdFewColors ?? 10}%，&gt;3色 {colorReviewRule.thresholdManyColors ?? 5}%）时触发群通知，并在比例维护页标注异动与参考建议，由运营复核确认生效。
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
                      <strong id="color-review-recipient-title">接收对象（支持各国独立分流与全局抄送）</strong>
                      <span>
                        可按 泰国 / 菲律宾 / 印度尼西亚 / 马来西亚 / 越南 分别设置专属通知人与群机器人；每国只收到本国异常款色，全局通知人与群机器人会叠加抄送有异常国家的复核预警。
                      </span>
                    </div>
                    <button
                      type="button"
                      className="recipient-self-toggle"
                      onClick={handleToggleCurrentTabSelf}
                      disabled={!access.userId}
                    >
                      {currentTabUserIds.includes(access.userId || '')
                        ? `已添加自己至${activeCountryTab === 'ALL' ? '全局' : activeCountryTab}`
                        : `添加自己至${activeCountryTab === 'ALL' ? '全局' : activeCountryTab}`}
                    </button>
                  </div>

                  <div className="country-recipient-container">
                    <div
                      ref={countryRecipientNavRef}
                      className="country-recipient-nav"
                      role="tablist"
                      aria-label="四国通知人分组选项"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeCountryTab === 'ALL'}
                        className={`country-recipient-tab-btn ${activeCountryTab === 'ALL' ? 'active' : ''}`}
                        onClick={() => setActiveCountryTab('ALL')}
                      >
                        <span>全局通知人</span>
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
                              {c.name} ({c.code})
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
                                ? '全局指定人员'
                                : `${COLOR_REVIEW_COUNTRIES.find((c) => c.code === activeCountryTab)?.name || activeCountryTab} 专属人员`}
                            </strong>
                            <span>
                              {currentTabUserIds.length
                                ? activeCountryTab === 'ALL'
                                  ? `已选 ${currentTabUserIds.length} 人（将叠加抄送各国预警）`
                                  : `已选 ${currentTabUserIds.length} 位专属人员（将与全局对象叠加发送）`
                                : activeCountryTab === 'ALL'
                                  ? '可搜索姓名后多选，将同步抄送各国预警'
                                  : '当前仅发给全局通知人；可按需追加本国专属人员'}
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
                          placeholder="搜索姓名、邮箱或部门"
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
                                ? '全局群机器人 (Webhook 直推)'
                                : `${COLOR_REVIEW_COUNTRIES.find((c) => c.code === activeCountryTab)?.name || activeCountryTab} 专属群机器人`}
                            </strong>
                            <span>
                              {currentTabBotIds.length
                                ? activeCountryTab === 'ALL'
                                  ? `已选 ${currentTabBotIds.length} 个群机器人（将叠加抄送各国预警）`
                                  : `已选 ${currentTabBotIds.length} 个专属群机器人（将与全局对象叠加发送）`
                                : activeCountryTab === 'ALL'
                                  ? '勾选接收预警的 Webhook 群机器人，将同步抄送各国预警'
                                  : '当前仅发给全局群机器人；可按需叠加勾选本国专属群机器人'}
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
                                title="前往机器人管理页统一管理群机器人 Webhook"
                              >
                                <span>管理机器人</span>
                                <ExternalLink size={11} />
                              </button>
                            )}
                          </div>
                        </div>

                        {botsError && (
                          <div className="admin-feedback error" role="alert" style={{ marginBottom: 12 }}>
                            <AlertCircle size={15} />
                            <div>
                              <strong>群机器人配置读取失败</strong>
                              <span>{botsError}</span>
                            </div>
                            <button
                              type="button"
                              className="hud-btn hud-btn-ghost webhook-btn-sm"
                              onClick={() => void reloadBots()}
                            >
                              重试
                            </button>
                          </div>
                        )}

                        <div className="webhook-select-container">
                          {botsLoading && !availableBots.length ? (
                            <div className="preview-loading-card" style={{ padding: '12px 8px' }}>
                              <LoaderCircle className="admin-spinner" size={13} />
                              <span>正在读取群机器人…</span>
                            </div>
                          ) : availableBots.length === 0 ? (
                            <div className="webhook-empty-state" role="status">
                              <Bot size={22} style={{ opacity: 0.4, marginBottom: 4 }} />
                              <span>暂无可用群机器人</span>
                              {onNavigateToRobots && (
                                <button
                                  type="button"
                                  className="hud-btn hud-btn-ghost webhook-btn-sm"
                                  style={{ marginTop: 6 }}
                                  onClick={onNavigateToRobots}
                                >
                                  前往「机器人管理」添加
                                </button>
                              )}
                            </div>
                          ) : (
                            <div className="webhook-select-list">
                              {availableBots.map((bot) => {
                                const isChecked = currentTabBotIds.some((id) => extractRobotId(id) === extractRobotId(bot.id));
                                const isBotDisabled = bot.enabled === false;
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
                                        <span className="webhook-select-name" title={bot.name}>
                                          {bot.name}
                                        </span>
                                        {bot.isDefault && (
                                          <span className="webhook-bot-badge is-default" title="系统默认推送群机器人">
                                            <Star size={9} />
                                            默认
                                          </span>
                                        )}
                                        {isBotDisabled && (
                                          <span className="webhook-bot-badge is-disabled" title="已停用">
                                            已停用
                                          </span>
                                        )}
                                        {bot.hasSecret && (
                                          <span className="webhook-bot-secret-badge" title="已配置签名密钥">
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
                    「立即发送」将按各国实际异常款色推送给该国专属对象及全局抄送对象；「测试发送到本人」仅向当前登录人私信推送，不打扰群机器人或各国运营。图片按明细数量自动延长，过长时连续显示多张图片。
                  </div>
                </fieldset>

                {colorReviewConfigError && <p role="alert" className="text-destructive">{colorReviewConfigError}</p>}
                <ColorReviewImagePreviewCard
                  onContext={setColorReviewPreviewContext}
                  ready={!colorReviewConfigLoading && !colorReviewConfigError}
                  threshold={colorReviewRuleError ? undefined : colorReviewRule.divergenceThreshold}
                  thresholdFewColors={colorReviewRuleError ? undefined : colorReviewRule.thresholdFewColors}
                  thresholdManyColors={colorReviewRuleError ? undefined : colorReviewRule.thresholdManyColors}
                  disabled={!canManage || colorReviewConfigLoading || Boolean(colorReviewConfigError)}
                  onZoom={(url) => openImagePreview(url, '各国异常款色与真实鞋图')}
                />

                {colorReviewDiag && !colorReviewRuleError && (
                  <div className="color-review-diag-card">
                    <div className="color-review-diag-header">
                      <span>最新复核诊断概览</span>
                      <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>批次：{colorReviewDiag.batchId}</span>
                    </div>
                    <div>
                      周期 <strong>[{colorReviewDiag.cycle}]</strong>：已分析 <strong>{colorReviewDiag.totalItems ?? 0}</strong> 项颜色比例，检测到 <strong>{colorReviewDiag.anomalySpuCount ?? 0}</strong> 款（共 {colorReviewDiag.anomalyCount ?? 0} 项款色）30d 比例偏差超过预警阈值（≤3色 {colorReviewRule.thresholdFewColors ?? 10}% / &gt;3色 {colorReviewRule.thresholdManyColors ?? 5}%）。
                    </div>
                    {colorReviewDiag.countrySummary && (
                      <div style={{ fontSize: 12, marginTop: 4, color: 'var(--foreground)' }}>
                        <strong>各国 30d 比例偏差异常：</strong>{colorReviewDiag.countrySummary}
                      </div>
                    )}
                    <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
                      诊断说明：{colorReviewDiag.reason || '就绪'}。运营可前往「比例维护」页面查看异动标记与参考建议。
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                      <UniversalLink
                        to="/config/reorder-allocation"
                        className="hud-btn hud-btn-sm"
                        style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      >
                        <ExternalLink size={12} /> 前往比例维护
                      </UniversalLink>
                      <UniversalLink
                        to="https://example.invalid/opsgrid/sources/color-ratios"
                        target="_blank"
                        rel="noreferrer"
                        className="hud-btn hud-btn-ghost hud-btn-sm"
                        style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      >
                        <ExternalLink size={12} /> 查看多维表格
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
                          {isColorReviewSaving ? '保存中…' : '保存设置'}
                        </BusyLabel>
                      </button>
                      <button
                        type="button"
                        className="hud-btn hud-btn-primary"
                        disabled={colorReviewFormBusy || botsLoading || Boolean(botsError) || Boolean(colorReviewRuleError)}
                        onClick={handleSendColorReview}
                        title="按当前配置的阈值与四国/全局接收对象立即发送预警通知"
                      >
                        <BusyLabel busy={isColorReviewSending} icon={Send}>
                          {isColorReviewSending ? '发送中…' : '立即发送'}
                        </BusyLabel>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="hud-btn hud-btn-ghost"
                    disabled={!canManage || colorReviewFormBusy || botsLoading || Boolean(botsError) || Boolean(colorReviewRuleError)}
                    onClick={handleTestColorReview}
                    title="只向当前登录人发送四国独立测试卡片，不触达已配置的群机器人和其他人员"
                  >
                    <BusyLabel busy={isColorReviewTesting} icon={Send}>
                      {isColorReviewTesting ? '个人测试中…' : '测试发送到本人'}
                    </BusyLabel>
                  </button>
                </div>
              </div>
            </div>
          ) : (
          <div className="push-editor" aria-busy={formBusy}>
            <div className="form-grid form-grid-primary">
              <label>
                <span>任务名称</span>
                <input
                  value={draft.name}
                  disabled={!canManage}
                  onChange={(event) => change('name', event.target.value)}
                />
              </label>
              <label>
                <span>摘要范围</span>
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
                        ? '图片摘要固定使用每日汇总'
                        : undefined
                    }
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="frosted-popover">
                    <SelectItem value="daily">每日汇总</SelectItem>
                    <SelectItem value="country">国家摘要</SelectItem>
                  </SelectContent>
                </Select>
              </label>
              {draft.kind === 'country' && (
                <label>
                  <span>国家</span>
                  <input
                    value={draft.country || ''}
                    disabled={!canManage}
                    onChange={(event) =>
                      change('country', event.target.value || null)
                    }
                    placeholder="输入国家名称"
                  />
                </label>
              )}
              <label>
                <span>消息格式</span>
                <Select
                  value={draft.templateType}
                  disabled={!canManage}
                  onValueChange={(value) => changeTemplateType(value as PushTemplateType)}
                >
                  <SelectTrigger size="sm" className="w-full bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="frosted-popover">
                    <SelectItem value="image">图片摘要（推荐）</SelectItem>
                    <SelectItem value="text">纯文本（兼容）</SelectItem>
                    <SelectItem value="card">交互卡片（兼容）</SelectItem>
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
                    <strong id="auto-push-title">自动推送设置</strong>
                    <span>配置每日定时触发或在当天首次数据就绪时自动推送</span>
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
                    {draft.enabled ? '已启用自动推送' : '未启用自动推送'}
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
                        <strong>定时推送</strong>
                        <span className="auto-push-mode-tag">固定时间</span>
                      </div>
                      <p className="auto-push-mode-desc">
                        在每日设定的固定时刻自动向接收对象发送最新库存摘要。
                      </p>
                      {draft.triggerType === 'scheduled' && (
                        <div
                          className="auto-push-scheduled-fields"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <label>
                            <span>发送时间</span>
                            <input
                              type="time"
                              value={draft.scheduleTime}
                              onChange={(e) =>
                                change('scheduleTime', e.target.value)
                              }
                            />
                          </label>
                          <label>
                            <span>时区</span>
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
                        <strong>每日首次数据更新</strong>
                        <span className="auto-push-mode-tag auto-push-mode-tag-recommended">
                          推荐
                        </span>
                      </div>
                      <p className="auto-push-mode-desc">
                        当系统在当天首次完成数据同步并生成就绪快照时，自动触发推送（每日仅推 1 次）。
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
                  <strong id="recipient-title">接收对象</strong>
                  <span>
                    可直接搜索通讯录人员或机器人所在群组，人员和群组可混合多选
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
                    ? '已添加自己'
                    : '添加自己'}
                </button>
              </div>
              <div className="recipient-cards">
                <div className="recipient-card">
                  <div className="recipient-card-heading">
                    <div>
                      <strong>指定人员</strong>
                      <span>
                        {draft.recipientUserIds.length
                          ? `已选 ${draft.recipientUserIds.length} 人`
                          : '可搜索姓名后多选'}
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
                    placeholder="搜索姓名、邮箱或部门"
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
                      <strong>群机器人 (Webhook 直推)</strong>
                      <span>
                        {draft.recipientGroupIds.length
                          ? `已选 ${draft.recipientGroupIds.length} 个群机器人`
                          : '勾选接收每日推送的 Webhook 群机器人，支持多选'}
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
                          title="前往机器人管理页统一管理群机器人 Webhook"
                        >
                          <span>管理机器人</span>
                          <ExternalLink size={11} />
                        </button>
                      )}
                    </div>
                  </div>

                  {botsError && (
                    <div className="admin-feedback error" role="alert" style={{ marginBottom: 12 }}>
                      <AlertCircle size={15} />
                      <div>
                        <strong>群机器人配置读取失败</strong>
                        <span>{botsError}</span>
                      </div>
                      <button
                        type="button"
                        className="hud-btn hud-btn-ghost webhook-btn-sm"
                        onClick={() => void reloadBots()}
                      >
                        重试
                      </button>
                    </div>
                  )}


                  <div className="webhook-select-container">
                    {botsLoading && !availableBots.length ? (
                      <div className="preview-loading-card" style={{ padding: '12px 8px' }}>
                        <LoaderCircle className="admin-spinner" size={13} />
                        <span>正在读取群机器人…</span>
                      </div>
                    ) : availableBots.length === 0 ? (
                      <div className="webhook-empty-state" role="status">
                        <Bot size={22} style={{ opacity: 0.4, marginBottom: 4 }} />
                        <span>暂无可用群机器人</span>
                        {onNavigateToRobots && (
                          <button
                            type="button"
                            className="hud-btn hud-btn-ghost webhook-btn-sm"
                            style={{ marginTop: 6 }}
                            onClick={onNavigateToRobots}
                          >
                            前往「机器人管理」添加
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="webhook-select-list">
                        {availableBots.map((bot) => {
                          const isChecked = draft.recipientGroupIds.includes(bot.id);
                          const isBotDisabled = bot.enabled === false;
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
                                  <span className="webhook-select-name" title={bot.name}>
                                    {bot.name}
                                  </span>
                                  {bot.isDefault && (
                                    <span className="webhook-bot-badge is-default" title="系统默认推送群机器人">
                                      <Star size={9} />
                                      默认
                                    </span>
                                  )}
                                  {isBotDisabled && (
                                    <span className="webhook-bot-badge is-disabled" title="已停用">
                                      已停用
                                    </span>
                                  )}
                                  {bot.hasSecret && (
                                    <span className="webhook-bot-secret-badge" title="已配置签名密钥">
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
                顶部“测试发送”只投递给当前登录用户；勾选群机器人后将在每日数据就绪或定时时刻自动推送。
              </div>
            </section>
            {draft.templateType === 'image' ? (
              <div className="image-template-note">
                <MessageSquareText size={18} />
                <div>
                  <strong>固定管理决策摘要模板</strong>
                  <span>
                    服务端将日期、版本、库存、近 30 天销量、国家指标和 Top 风险
                    SKU 合成为高清 PNG。
                  </span>
                </div>
              </div>
            ) : (
              <>
                <label className="template-field">
                  <span>内容模板</span>
                  <textarea
                    value={draft.template}
                    readOnly={!canManage}
                    onChange={(event) => change('template', event.target.value)}
                    rows={7}
                  />
                </label>
                <div className="template-variables">
                  可用变量：date · country · inventory · sales · risks ·
                  snapshotLink
                </div>
              </>
            )}
            <details className="push-advanced">
              <summary>高级参数 (重试与时区)</summary>
              <div className="form-grid">
                <label>
                  <span>时区</span>
                  <input
                    value={draft.timezone}
                    disabled={!canManage}
                    onChange={(event) => change('timezone', event.target.value)}
                  />
                </label>
                <label>
                  <span>失败重试次数</span>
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
                      {action === 'save' ? '保存中…' : '保存'}
                    </BusyLabel>
                  </button>
                  <button
                    className="hud-btn hud-btn-primary"
                    disabled={formBusy}
                    onClick={sendNow}
                  >
                    <BusyLabel busy={action === 'send'} icon={Send}>
                      {action === 'send' ? '发送中…' : '立即发送'}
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
                  {action === 'preview' ? '生成中…' : '预览'}
                </BusyLabel>
              </button>
              {canManage && (
                <button
                  className="hud-btn hud-btn-ghost"
                  disabled={formBusy || !access.userId}
                  onClick={test}
                >
                  <BusyLabel busy={action === 'test'} icon={Send}>
                    {action === 'test' ? '发送中…' : '发给自己测试'}
                  </BusyLabel>
                </button>
              )}
              {canManage && selectedId && (
                <button
                  className="icon-danger"
                  title="删除配置"
                  aria-label={action === 'delete' ? '删除中' : '删除配置'}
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
                  title="点击查看高清决策大图"
                  onClick={() =>
                    openImagePreview(
                      previewImageUrl,
                      '每日库销决策摘要 · 现代终端 HUD 大图',
                    )
                  }
                >
                  <Image src={previewImageUrl} alt="HUD 预览缩略图" />
                  <span className="push-thumbnail-badge">查看大图</span>
                </button>
              )}
            </div>
            {action === 'preview' && (
              <div className="preview-loading-card">
                <LoaderCircle className="admin-spinner" size={16} />
                <span>正在调用云端渲染引擎生成 2400px Retina 高清决策大图…</span>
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
