import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { getActiveLocale, tdStatic, tfStatic, tStatic, useLocale } from '@/i18n';
import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import {
  AlertCircle,
  Bot,
  Check,
  Copy,
  KeyRound,
  LoaderCircle,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { errorMessage as adminErrorMessage } from './inventory-admin-error';

export type WebhookBot = {
  id: string;
  rawId?: string;
  name: string;
  url?: string;
  urlMasked?: string;
  secret?: string;
  hasSecret?: boolean;
  enabled?: boolean;
  isDefault?: boolean;
  description?: string;
};

type EditingBotState = {
  id?: string;
  rawId?: string;
  name: string;
  url: string;
  urlMasked?: string;
  secret: string;
  hasSecret?: boolean;
  enabled: boolean;
  isDefault: boolean;
  description: string;
};

const STORAGE_BOTS_KEY = 'inventory_custom_webhook_bots';
const DEMO_WEBHOOK_PREFIX = 'https://hooks.example.invalid/bot/v2/hook/';

function errorMessage(err: unknown, fallback: string): string {
  return adminErrorMessage(err, fallback, 'request');
}

async function request<T>(
  method: 'get' | 'post' | 'put' | 'patch' | 'delete',
  url: string,
  data?: unknown,
): Promise<T> {
  const response = await axiosForBackend.request<T>({ method, url, data });
  return response.data;
}

export default function RobotManager({
  canManage = false,
}: {
  canManage?: boolean;
}) {
  const { t, tf, td } = useLocale();
  const [configuredBots, setConfiguredBots] = useState<WebhookBot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [testingBotId, setTestingBotId] = useState<string | null>(null);
  const [togglingBotId, setTogglingBotId] = useState<string | null>(null);
  const [deletingBotId, setDeletingBotId] = useState<string | null>(null);
  const [settingDefaultId, setSettingDefaultId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deletingTargetBot, setDeletingTargetBot] = useState<WebhookBot | null>(null);

  const [botModalOpen, setBotModalOpen] = useState(false);
  const [editingBot, setEditingBot] = useState<EditingBotState | null>(null);
  const [savingBot, setSavingBot] = useState(false);
  const [testingDraft, setTestingDraft] = useState(false);

  // 读取旧本地存储中的自定义机器人（仅用于显式迁移至服务端，成功后清除）
  const readLegacyLocalBots = useCallback((): WebhookBot[] => {
    try {
      const raw = localStorage.getItem(STORAGE_BOTS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }, []);

  const [legacyLocalBots, setLegacyLocalBots] = useState<WebhookBot[]>(() =>
    readLegacyLocalBots(),
  );
  const [migratingLocalBots, setMigratingLocalBots] = useState(false);

  const reloadBots = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const serverBots = await request<WebhookBot[]>(
        'get',
        '/api/inventory-push/webhook-bots',
      );
      const list = (serverBots || []).map((b) => ({
        ...b,
        id: b.id.startsWith('bot:') ? b.id : `bot:${b.id}`,
        rawId: b.rawId || b.id.replace(/^bot:/, ''),
        hasSecret: Boolean(b.hasSecret),
        enabled: b.enabled !== false,
        isDefault: Boolean(b.isDefault),
      }));
      setConfiguredBots(list);
    } catch (err) {
      const msg = errorMessage(err, tStatic('读取服务端群机器人失败', 'Failed to load server webhook bots'));
      setError(msg);
      setConfiguredBots([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reloadBots();
  }, [reloadBots]);

  const handleMigrateLocalBots = async () => {
    if (!legacyLocalBots.length) return;
    setMigratingLocalBots(true);
    let successCount = 0;
    const failedBots: WebhookBot[] = [];
    const errorDetails: string[] = [];

    for (const bot of legacyLocalBots) {
      const botUrl = bot.url?.trim();
      if (!botUrl) {
        failedBots.push(bot);
        errorDetails.push(tf('[{name}]: 缺失 Webhook 地址', '[{name}]: Missing Webhook URL', { name: td(bot.name) }));
        continue;
      }
      const cleanId = (bot.rawId || bot.id).replace(/^bot:/, '').trim();
      const migratePayload = {
        id: cleanId,
        name: bot.name.trim(),
        webhookUrl: botUrl,
        secret: bot.secret?.trim() || undefined,
        enabled: bot.enabled !== false,
        description:
          bot.description !== undefined
            ? bot.description.trim()
            : '从旧版本地浏览器存储迁移',
      };

      try {
        const result = await request<WebhookBot>(
          'post',
          '/api/inventory-push/webhook-bots',
          migratePayload,
        );
        const returnedRawId = (
          result?.rawId ||
          result?.id ||
          ''
        )
          .replace(/^bot:/, '')
          .trim();
        if (!returnedRawId || returnedRawId !== cleanId) {
          throw new Error(
            tf('服务端返回标识不匹配（期望: {expected}，实际: {actual}）', 'Server ID mismatch (expected: {expected}, actual: {actual})', {
              expected: cleanId,
              actual: returnedRawId,
            }),
          );
        }
        successCount += 1;
      } catch (err) {
        failedBots.push(bot);
        errorDetails.push(`[${td(bot.name)}]: ${errorMessage(err, t('服务端写入失败', 'Failed to write to server'))}`);
      }
    }

    const sep = getActiveLocale() === 'en' ? '; ' : '；';
    if (successCount > 0) {
      if (failedBots.length === 0) {
        localStorage.removeItem(STORAGE_BOTS_KEY);
        setLegacyLocalBots([]);
        toast.success(
          tf(
            '成功将全部 {count} 个旧版本地机器人迁移至服务端持久化保存！',
            'Migrated all {count} legacy local bot(s) to persistent server storage!',
            { count: successCount },
          ),
        );
      } else {
        localStorage.setItem(STORAGE_BOTS_KEY, JSON.stringify(failedBots));
        setLegacyLocalBots(failedBots);
        toast.warning(
          tf(
            '已迁移 {success} 个机器人，剩余 {failed} 个迁移失败：{details}',
            'Migrated {success} bot(s), {failed} failed: {details}',
            { success: successCount, failed: failedBots.length, details: errorDetails.join(sep) },
          ),
        );
      }
      await reloadBots();
    } else {
      toast.error(
        tf('迁移失败：{details}', 'Migration failed: {details}', {
          details: errorDetails.join(sep) || t('未知错误', 'Unknown error'),
        }),
      );
    }
    setMigratingLocalBots(false);
  };

  const openAddBot = () => {
    setEditingBot({
      name: '',
      url: '',
      secret: '',
      enabled: true,
      isDefault: configuredBots.length === 0,
      description: '',
    });
    setBotModalOpen(true);
  };

  const openEditBot = (bot: WebhookBot) => {
    setEditingBot({
      id: bot.id,
      rawId: bot.rawId || bot.id.replace(/^bot:/, ''),
      name: bot.name,
      url: '',
      urlMasked: bot.urlMasked,
      secret: '',
      hasSecret: bot.hasSecret,
      enabled: bot.enabled !== false,
      isDefault: Boolean(bot.isDefault),
      description: bot.description || '',
    });
    setBotModalOpen(true);
  };

  const closeBotModal = () => {
    if (savingBot) return;
    setEditingBot(null);
    setBotModalOpen(false);
  };

  const testBotDraft = async () => {
    if (!editingBot?.url && !editingBot?.id) {
      toast.error(t('请输入 Webhook 地址后再进行连通测试', 'Please enter a Webhook URL before testing connectivity.'));
      return;
    }
    setTestingDraft(true);
    try {
      if (editingBot.url) {
        await request('post', '/api/inventory-push/test-webhook', {
          url: editingBot.url.trim(),
          secret: editingBot.secret ? editingBot.secret.trim() : undefined,
          name: editingBot.name || t('测试群机器人', 'Test Webhook Bot'),
        });
      } else if (editingBot.id) {
        await request('post', '/api/inventory-push/test-webhook', {
          botId: editingBot.id,
        });
      }
      toast.success(t('群机器人连通测试成功，已向目标群发送测试卡片！', 'Webhook test succeeded — test card sent to target group!'));
    } catch (err) {
      toast.error(errorMessage(err, t('群机器人连通测试失败', 'Webhook connectivity test failed')));
    } finally {
      setTestingDraft(false);
    }
  };

  const saveBot = async () => {
    if (!editingBot) return;
    const name = editingBot.name.trim();
    if (!name) {
      toast.error(t('请输入群机器人名称', 'Please enter a webhook bot name'));
      return;
    }
    const isEdit = Boolean(editingBot.id);
    const url = editingBot.url.trim();

    if (!isEdit && !url) {
      toast.error(t('请输入有效群机器人 Webhook 地址', 'Please enter a valid Webhook URL'));
      return;
    }
    if (url && !url.startsWith(DEMO_WEBHOOK_PREFIX)) {
      toast.error(
        t(
          'Webhook 地址必须为合法 HTTPS 地址 (格式: https://hooks.example.invalid/bot/v2/hook/...)',
          'Webhook URL must be a valid HTTPS URL (format: https://hooks.example.invalid/bot/v2/hook/...)',
        ),
      );
      return;
    }

    setSavingBot(true);
    try {
      if (isEdit) {
        const cleanId = (editingBot.rawId || editingBot.id!).replace(/^bot:/, '');
        const updatePayload: {
          name: string;
          webhookUrl?: string;
          secret?: string;
          enabled?: boolean;
          isDefault?: boolean;
          description?: string;
        } = {
          name,
          enabled: editingBot.enabled,
          isDefault: Boolean(editingBot.isDefault),
          description:
            editingBot.description !== undefined
              ? editingBot.description.trim()
              : undefined,
        };
        if (url) {
          updatePayload.webhookUrl = url;
        }
        if (editingBot.secret.trim()) {
          updatePayload.secret = editingBot.secret.trim();
        }

        await request(
          'patch',
          `/api/inventory-push/webhook-bots/${cleanId}`,
          updatePayload,
        );
        toast.success(tf('群机器人 [{name}] 更新成功', 'Bot [{name}] updated', { name }));
      } else {
        const createPayload = {
          name,
          webhookUrl: url,
          secret: editingBot.secret.trim() ? editingBot.secret.trim() : undefined,
          enabled: editingBot.enabled,
          isDefault: Boolean(editingBot.isDefault),
          description:
            editingBot.description !== undefined
              ? editingBot.description.trim()
              : undefined,
        };
        await request<WebhookBot>(
          'post',
          '/api/inventory-push/webhook-bots',
          createPayload,
        );
        toast.success(tf('群机器人 [{name}] 添加成功', 'Bot [{name}] added', { name }));
      }
      closeBotModal();
      await reloadBots();
    } catch (err) {
      toast.error(errorMessage(err, isEdit ? t('更新群机器人失败', 'Failed to update bot') : t('添加群机器人失败', 'Failed to add bot')));
    } finally {
      setSavingBot(false);
    }
  };

  const confirmDeleteBot = async (bot: WebhookBot) => {
    const cleanId = (bot.rawId || bot.id).replace(/^bot:/, '');
    setDeletingBotId(bot.id);
    try {
      await request('delete', `/api/inventory-push/webhook-bots/${cleanId}`);
      toast.success(tf('群机器人 [{name}] 已删除', 'Bot [{name}] deleted', { name: td(bot.name) }));
      setDeletingTargetBot(null);
      await reloadBots();
    } catch (err) {
      toast.error(errorMessage(err, t('删除群机器人失败', 'Failed to delete bot')));
    } finally {
      setDeletingBotId(null);
    }
  };

  const toggleBotEnabled = async (bot: WebhookBot) => {
    const cleanId = (bot.rawId || bot.id).replace(/^bot:/, '');
    const nextState = !bot.enabled;
    setTogglingBotId(bot.id);
    try {
      await request('patch', `/api/inventory-push/webhook-bots/${cleanId}`, {
        enabled: nextState,
      });
      setConfiguredBots((current) =>
        current.map((b) => (b.id === bot.id ? { ...b, enabled: nextState } : b)),
      );
      toast.success(
        nextState
          ? tf('已启用群机器人 [{name}]', 'Enabled bot [{name}]', { name: td(bot.name) })
          : tf('已停用群机器人 [{name}]', 'Disabled bot [{name}]', { name: td(bot.name) }),
      );
    } catch (err) {
      toast.error(errorMessage(err, t('切换机器人启停状态失败', 'Failed to toggle bot status')));
    } finally {
      setTogglingBotId(null);
    }
  };

  const handleSetDefaultBot = async (bot: WebhookBot) => {
    const cleanId = (bot.rawId || bot.id).replace(/^bot:/, '');
    setSettingDefaultId(bot.id);
    try {
      await request('patch', `/api/inventory-push/webhook-bots/${cleanId}/default`);
      toast.success(tf('已将 [{name}] 设为系统默认推送群机器人', 'Set [{name}] as default push bot', { name: td(bot.name) }));
      await reloadBots();
    } catch (err) {
      toast.error(errorMessage(err, t('设置默认群机器人失败', 'Failed to set default bot')));
    } finally {
      setSettingDefaultId(null);
    }
  };

  const testBotConnection = async (bot: WebhookBot) => {
    setTestingBotId(bot.id);
    try {
      await request('post', '/api/inventory-push/test-webhook', {
        botId: bot.id,
      });
      toast.success(tf('群机器人 [{name}] 连通测试成功，已发送测试卡片！', 'Bot [{name}] connectivity test passed — card sent!', { name: td(bot.name) }));
    } catch (err) {
      toast.error(errorMessage(err, t('群机器人连通测试失败', 'Webhook connectivity test failed')));
    } finally {
      setTestingBotId(null);
    }
  };

  const copyUrlMasked = (bot: WebhookBot) => {
    const textToCopy = bot.urlMasked || bot.id;
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(textToCopy);
      setCopiedId(bot.id);
      toast.success(t('已复制机器人地址标识', 'Bot URL mask copied'));
      window.setTimeout(() => {
        setCopiedId(null);
      }, 1500);
    }
  };

  return (
    <div className="admin-workspace robots-workspace">
      <div className="admin-toolbar">
        <div>
          <strong>{t('群机器人管理', 'Webhook Bot Manager')}</strong>
          <span>
            {t('统一配置 Webhook 群自定义机器人与签名密钥，修改实时生效且跨会话持久化', 'Manage custom group Webhook bots and signing secrets centrally; changes persist live across sessions.')}
          </span>
        </div>
        <div className="toolbar-actions">
          <button
            type="button"
            className="hud-btn hud-btn-ghost"
            onClick={() => void reloadBots()}
            disabled={loading}
            title={t('刷新群机器人列表', 'Refresh bot list')}
          >
            <RefreshCw size={12} className={loading ? 'admin-spinner' : ''} />
            {t('刷新', 'Refresh')}
          </button>
          {canManage && (
            <button
              type="button"
              className="hud-btn hud-btn-primary"
              onClick={openAddBot}
              title={t('添加新的自定义群机器人 Webhook', 'Add a new custom group Webhook bot')}
            >
              <Plus size={13} />
              {t('添加群机器人', 'Add Bot')}
            </button>
          )}
        </div>
      </div>

      {/* 旧版本地存储数据迁移横幅 */}
      {legacyLocalBots.length > 0 && (
        <div className="legacy-bots-migration-banner" role="status">
          <div className="legacy-bots-migration-text">
            <AlertCircle size={14} />
            <span>
              {tf(
                '检测到当前浏览器存有 {count} 个旧版离线机器人（未落库）。请一键迁移至服务端持久化保存，迁移成功后将自动清理本地临时存储。',
                'Detected {count} legacy local bot(s) stored in this browser. Migrate them to server persistence — local cache will be cleared automatically afterwards.',
                { count: legacyLocalBots.length },
              )}
            </span>
          </div>
          <button
            type="button"
            className="hud-btn hud-btn-primary webhook-btn-sm"
            disabled={migratingLocalBots}
            onClick={handleMigrateLocalBots}
            title={t('将本地存储的机器人配置迁移至服务端持久化', 'Migrate local bot configs to server storage')}
          >
            {migratingLocalBots ? (
              <LoaderCircle size={11} className="admin-spinner" />
            ) : (
              <ShieldCheck size={11} />
            )}
            {migratingLocalBots ? t('正在迁移…', 'Migrating…') : t('一键迁移至服务端', 'Migrate to Server')}
          </button>
        </div>
      )}

      {/* 错误提示 */}
      {error && (
        <div className="admin-feedback error" role="alert">
          <AlertCircle size={15} />
          <div>
            <strong>{t('群机器人列表读取失败', 'Failed to Load Bots')}</strong>
            <span>{td(error)}</span>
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

      {/* 机器人卡片网格 */}
      {loading && !configuredBots.length ? (
        <div className="robots-loading-state" aria-live="polite">
          <LoaderCircle size={22} className="admin-spinner" />
          <span>{t('正在加载群机器人配置…', 'Loading webhook bots…')}</span>
        </div>
      ) : configuredBots.length === 0 ? (
        <div className="robots-empty-card">
          <div className="robots-empty-icon">
            <Bot size={36} />
          </div>
          <strong>{t('暂未配置任何群机器人', 'No Webhook Bots Configured')}</strong>
          <p>
            {t(
              '添加群自定义机器人 Webhook 后，可在「摘要推送」中直接勾选为推送目标，向指定群发送每日决策大图与预警提醒。',
              'Add custom group Webhook bots here to select them as targets in "Digest Push" for daily decision digests and alert notifications.',
            )}
          </p>
          {canManage && (
            <button
              type="button"
              className="hud-btn hud-btn-primary"
              onClick={openAddBot}
            >
              <Plus size={13} />
              {t('立即添加群机器人', 'Add First Bot')}
            </button>
          )}
        </div>
      ) : (
        <div className="robots-grid">
          {configuredBots.map((bot) => {
            const isTesting = testingBotId === bot.id;
            const isDeleting = deletingBotId === bot.id;
            const isToggling = togglingBotId === bot.id;
            const isSettingDefault = settingDefaultId === bot.id;
            const isBotDisabled = bot.enabled === false;
            const displayBotName = td(bot.name);

            return (
              <div
                key={bot.id}
                className={`robot-card ${isBotDisabled ? 'is-disabled' : ''}`}
              >
                <div className="robot-card-header">
                  <div className="robot-card-title-group">
                    <div className="robot-card-icon-wrapper">
                      <Bot
                        size={18}
                        style={{
                          color: isBotDisabled
                            ? 'var(--lt-color-carbon-muted)'
                            : 'var(--lt-color-rhine-blue)',
                        }}
                      />
                    </div>
                    <div>
                      <div className="robot-card-name-row">
                        <h3 className="robot-card-name" title={displayBotName}>
                          {displayBotName}
                        </h3>
                        {bot.isDefault && (
                          <span
                            className="webhook-bot-badge is-default"
                            title={t('系统默认推送群机器人', 'System default push bot')}
                          >
                            <Star size={10} />
                            {t('系统默认', 'Default')}
                          </span>
                        )}
                        <span className="webhook-bot-badge is-custom">
                          <span className="webhook-bot-dot" />
                          {t('服务端持久化', 'Server Synced')}
                        </span>
                        {isBotDisabled ? (
                          <span className="webhook-bot-badge is-disabled" title={t('已停用', 'Disabled')}>
                            {t('已停用', 'Disabled')}
                          </span>
                        ) : (
                          <span className="webhook-bot-badge is-enabled" title={t('正常启用', 'Enabled')}>
                            {t('已启用', 'Enabled')}
                          </span>
                        )}
                        {bot.hasSecret && (
                          <span
                            className="webhook-bot-badge is-secret"
                            title={t('已配置签名密钥校验', 'Signing secret verification enabled')}
                          >
                            <KeyRound size={10} />
                            {t('密钥保护', 'Signed')}
                          </span>
                        )}
                      </div>
                      <p className="robot-card-desc">
                        {bot.description ? td(bot.description) : t('无补充备注', 'No description')}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="robot-card-body">
                  <div className="robot-card-url-box">
                    <span className="robot-card-url-label">{t('Webhook 地址', 'Webhook URL')}</span>
                    <div className="robot-card-url-row">
                      <code className="robot-card-url-code" title={bot.urlMasked || bot.id}>
                        {bot.urlMasked || bot.id}
                      </code>
                      <button
                        type="button"
                        className="robot-card-copy-btn"
                        onClick={() => copyUrlMasked(bot)}
                        title={t('复制脱敏地址标识', 'Copy masked URL / ID')}
                      >
                        {copiedId === bot.id ? <Check size={12} /> : <Copy size={12} />}
                      </button>
                    </div>
                  </div>
                </div>

                {canManage && (
                  <div className="robot-card-footer">
                    <div className="robot-card-actions-left">
                      <button
                        type="button"
                        className="hud-btn hud-btn-ghost webhook-btn-sm"
                        disabled={isTesting}
                        onClick={() => void testBotConnection(bot)}
                        title={t('向该群机器人发送一条连通测试卡片', 'Send a connectivity test card to this bot')}
                      >
                        {isTesting ? (
                          <LoaderCircle size={11} className="admin-spinner" />
                        ) : (
                          <Play size={11} />
                        )}
                        {t('测试连通', 'Test')}
                      </button>
                      {!bot.isDefault && (
                        <button
                          type="button"
                          className="hud-btn hud-btn-ghost webhook-btn-sm"
                          disabled={isSettingDefault || isBotDisabled}
                          onClick={() => void handleSetDefaultBot(bot)}
                          title={t('设为系统默认群机器人', 'Set as system default bot')}
                        >
                          {isSettingDefault ? (
                            <LoaderCircle size={11} className="admin-spinner" />
                          ) : (
                            <Star size={11} />
                          )}
                          {t('设为默认', 'Set Default')}
                        </button>
                      )}
                    </div>
                    <div className="robot-card-actions-right">
                      <button
                        type="button"
                        className={`hud-btn hud-btn-ghost webhook-btn-sm ${isBotDisabled ? 'robot-btn-enable' : ''}`}
                        disabled={isToggling}
                        onClick={() => void toggleBotEnabled(bot)}
                        title={isBotDisabled ? t('点击启用', 'Click to enable') : t('点击停用', 'Click to disable')}
                      >
                        {isToggling ? (
                          <LoaderCircle size={11} className="admin-spinner" />
                        ) : null}
                        {isBotDisabled ? t('启用', 'Enable') : t('停用', 'Disable')}
                      </button>
                      <button
                        type="button"
                        className="hud-btn hud-btn-ghost webhook-btn-sm"
                        onClick={() => openEditBot(bot)}
                        title={t('编辑机器人信息或更新 Webhook/密钥', 'Edit bot info or update Webhook URL / secret')}
                      >
                        {t('编辑', 'Edit')}
                      </button>
                      {!bot.isDefault && (
                        <button
                          type="button"
                          className="hud-btn hud-btn-ghost webhook-btn-sm robot-btn-danger"
                          disabled={isDeleting}
                          onClick={() => setDeletingTargetBot(bot)}
                          title={t('删除该群机器人', 'Delete this bot')}
                        >
                          {isDeleting ? (
                            <LoaderCircle size={11} className="admin-spinner" />
                          ) : (
                            <Trash2 size={11} />
                          )}
                          {t('删除', 'Delete')}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 居中 Modal 弹窗（添加/编辑群机器人） */}
      {botModalOpen &&
        editingBot &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="robot-modal-backdrop glass-modal-backdrop" onClick={closeBotModal}>
            <div
              className="robot-modal glass-modal-panel"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="robot-modal-title"
            >
              <div className="robot-modal-header glass-modal-header">
              <div className="robot-modal-title-group">
                <Bot size={16} style={{ color: 'var(--lt-color-rhine-blue)' }} />
                <strong id="robot-modal-title">
                  {editingBot.id ? t('编辑群机器人', 'Edit Webhook Bot') : t('添加群机器人 Webhook', 'Add Group Webhook Bot')}
                </strong>
              </div>
              <button
                type="button"
                className="robot-modal-close"
                onClick={closeBotModal}
                disabled={savingBot}
                title={t('关闭', 'Close')}
              >
                <X size={15} />
              </button>
            </div>

            <div className="robot-modal-body">
              <label className="robot-modal-field">
                <span>
                  {t('机器人名称', 'Bot Name')} <strong className="text-danger">*</strong>
                </span>
                <input
                  placeholder={t('例如：每日库销决策群', 'e.g., Daily Inventory Digest Group')}
                  value={editingBot.name}
                  onChange={(e) =>
                    setEditingBot((curr) =>
                      curr ? { ...curr, name: e.target.value } : null,
                    )
                  }
                />
              </label>

              <label className="robot-modal-field">
                <span>
                  {t('Webhook 地址', 'Webhook URL')}{' '}
                  {editingBot.id ? (
                    <span className="field-optional">{t('（留空保留原地址）', '(leave blank to keep existing)')}</span>
                  ) : (
                    <strong className="text-danger">*</strong>
                  )}
                </span>
                <input
                  placeholder={
                    editingBot.id
                      ? editingBot.urlMasked
                        ? tf('当前: {masked} (留空保留原地址)', 'Current: {masked} (leave blank to keep)', {
                            masked: editingBot.urlMasked,
                          })
                        : t('留空保留服务端现有原地址', 'Leave blank to keep server URL')
                      : 'https://hooks.example.invalid/bot/v2/hook/...'
                  }
                  value={editingBot.url}
                  onChange={(e) =>
                    setEditingBot((curr) =>
                      curr ? { ...curr, url: e.target.value } : null,
                    )
                  }
                />
                <span className="webhook-form-hint">
                  {editingBot.id
                    ? t(
                        '安全保护：留空自动保留服务端已配置的 Webhook 原地址；若输入新地址必须以 https://hooks.example.invalid/bot/v2/hook/ 开头。',
                        'Security: leaving this blank retains the stored server URL. Any new URL must start with https://hooks.example.invalid/bot/v2/hook/.',
                      )
                    : t(
                        '请粘贴群机器人的完整 Webhook 地址，以 https://hooks.example.invalid/bot/v2/hook/ 开头。',
                        'Paste the full group bot Webhook URL starting with https://hooks.example.invalid/bot/v2/hook/.',
                      )}
                </span>
              </label>

              <label className="robot-modal-field">
                <span>
                  {t('签名密钥 (Secret)', 'Signing Secret')}{' '}
                  <span className="field-optional">{t('（可选，群机器人开启签名校验时填写）', '(optional; required if signature check is enabled)')}</span>
                </span>
                <input
                  type="password"
                  placeholder={
                    editingBot.hasSecret
                      ? t('已配置签名密钥 (留空保留原密钥)', 'Secret configured (leave blank to keep)')
                      : t('若群机器人未开启签名校验请留空', 'Leave blank if signature verification is off')
                  }
                  value={editingBot.secret}
                  onChange={(e) =>
                    setEditingBot((curr) =>
                      curr ? { ...curr, secret: e.target.value } : null,
                    )
                  }
                />
                <span className="webhook-form-hint">
                  {editingBot.id
                    ? editingBot.hasSecret
                      ? t('当前已配置签名密钥，留空将保留原密钥；输入新密钥将覆盖更新。', 'A signing secret is set. Leave blank to keep it, or enter a new one to overwrite.')
                      : t('当前未配置签名密钥，可在此输入更新。', 'No signing secret configured yet. Enter one to enable verification.')
                    : t('若群设置中开启了「签名校验」，请在此填写安全密钥；若未开启请保持留空。', 'Enter the signing key if "Signature Verification" is enabled in the group bot settings.')}
                </span>
              </label>

              <label className="robot-modal-field">
                <span>
                  {t('备注说明', 'Description')} <span className="field-optional">{t('（可选）', '(optional)')}</span>
                </span>
                <input
                  placeholder={t('例如：运营一部每日大促核心推送群', 'e.g., Core Merchandising Ops Group')}
                  value={editingBot.description}
                  onChange={(e) =>
                    setEditingBot((curr) =>
                      curr ? { ...curr, description: e.target.value } : null,
                    )
                  }
                />
              </label>

              <div className="robot-modal-checkboxes">
                <label className="webhook-form-checkbox-row">
                  <input
                    type="checkbox"
                    checked={editingBot.enabled}
                    onChange={(e) =>
                      setEditingBot((curr) =>
                        curr ? { ...curr, enabled: e.target.checked } : null,
                      )
                    }
                  />
                  <span>{t('启用此群机器人（停用后将不再向该机器人发送任何推送）', 'Enable this bot (disabling stops all dispatches to this bot)')}</span>
                </label>

                <label className="webhook-form-checkbox-row">
                  <input
                    type="checkbox"
                    checked={editingBot.isDefault}
                    onChange={(e) =>
                      setEditingBot((curr) =>
                        curr ? { ...curr, isDefault: e.target.checked } : null,
                      )
                    }
                  />
                  <span>{t('设为系统默认群机器人（未单独指定群时的兜底推送目标）', 'Set as default system bot (fallback target when no group is specified)')}</span>
                </label>
              </div>
            </div>

            <div className="robot-modal-footer">
              <button
                type="button"
                className="hud-btn hud-btn-ghost webhook-btn-sm"
                disabled={
                  testingDraft ||
                  savingBot ||
                  (!editingBot.url && !editingBot.id)
                }
                onClick={testBotDraft}
                title={t('向当前填写的 Webhook 发送测试卡片', 'Send a test card to the configured Webhook')}
              >
                {testingDraft ? (
                  <LoaderCircle size={11} className="admin-spinner" />
                ) : (
                  <Play size={11} />
                )}
                {t('测试连通', 'Test')}
              </button>
              <div className="robot-modal-footer-right">
                <button
                  type="button"
                  className="hud-btn hud-btn-ghost webhook-btn-sm"
                  onClick={closeBotModal}
                  disabled={savingBot}
                >
                  {t('取消', 'Cancel')}
                </button>
                <button
                  type="button"
                  className="hud-btn hud-btn-primary webhook-btn-sm"
                  disabled={savingBot}
                  onClick={saveBot}
                >
                  {savingBot ? t('保存中…', 'Saving…') : t('保存', 'Save')}
                </button>
              </div>
            </div>
          </div>
        </div>,
          document.body,
        )}

      {/* 确认删除对话框 */}
      {deletingTargetBot &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="robot-modal-backdrop glass-modal-backdrop"
            onClick={() => !deletingBotId && setDeletingTargetBot(null)}
          >
            <div
              className="robot-modal glass-modal-panel"
              style={{ width: 440 }}
              onClick={(e) => e.stopPropagation()}
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="robot-delete-dialog-title"
            >
              <div className="robot-modal-header glass-modal-header">
              <div className="robot-modal-title-group">
                <AlertCircle size={16} style={{ color: 'var(--destructive)' }} />
                <strong id="robot-delete-dialog-title">{t('删除群机器人确认', 'Confirm Bot Deletion')}</strong>
              </div>
              <button
                type="button"
                className="robot-modal-close"
                onClick={() => setDeletingTargetBot(null)}
                disabled={Boolean(deletingBotId)}
                title={t('关闭', 'Close')}
              >
                <X size={15} />
              </button>
            </div>
            <div className="robot-modal-body" style={{ fontSize: 13, lineHeight: 1.6 }}>
              {t('确定要删除群机器人 ', 'Are you sure you want to delete bot ')}
              <strong>[{td(deletingTargetBot.name)}]</strong>
              {t(' 吗？', '?')}
              <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--muted-foreground)' }}>
                {t(
                  '删除后，相关摘要推送任务将无法继续投递至该群聊，且操作无法撤销。',
                  'Any digest push tasks targeting this bot will stop delivering to its group. This action cannot be undone.',
                )}
              </p>
            </div>
            <div className="robot-modal-footer">
              <div />
              <div className="robot-modal-actions-right">
                <button
                  type="button"
                  className="hud-btn hud-btn-ghost webhook-btn-sm"
                  onClick={() => setDeletingTargetBot(null)}
                  disabled={Boolean(deletingBotId)}
                >
                  {t('取消', 'Cancel')}
                </button>
                <button
                  type="button"
                  className="hud-btn hud-btn-primary webhook-btn-sm robot-btn-danger"
                  style={{ background: 'var(--destructive)', color: 'var(--destructive-foreground, white)', borderColor: 'transparent' }}
                  onClick={() => void confirmDeleteBot(deletingTargetBot)}
                  disabled={Boolean(deletingBotId)}
                >
                  {deletingBotId ? (
                    <LoaderCircle size={11} className="admin-spinner" />
                  ) : (
                    <Trash2 size={11} />
                  )}
                  {deletingBotId ? t('正在删除…', 'Deleting…') : t('确认删除', 'Delete')}
                </button>
              </div>
            </div>
          </div>
        </div>,
          document.body,
        )}
    </div>
  );
}
