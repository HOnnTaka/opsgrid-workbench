/**
 * 每日库销决策引擎 - 通知与机器人共享契约
 * 统一收敛飞书自定义机器人脱敏模型、消息结构、业务事件幂等通知契约及目标路由规范。
 * 遵循红线要求：禁止把 webhook/secret 作为 destinations 下发至前端或文档。
 */

export type NotificationTargetType = "user" | "group";
export type NotificationContentType = "text" | "card" | "image";

/**
 * 推送接收对象规范（严格禁止携带 url 与 secret 原文）
 */
export interface NotificationDestination {
  type: NotificationTargetType;
  /**
   * 目标标识：
   * - user: 用户 open_id (ou_xxx)
   * - group: 飞书群 chat_id (oc_xxx)
   * - bot: 服务端已注册的自定义群机器人，格式必须为 bot:<id>（如 bot:default）
   */
  id: string;
  name?: string;
}

/**
 * 按钮定义（适用于文本卡片或交互卡片跳转）
 */
export interface NotificationButton {
  text: string;
  url?: string;
  style?: "primary" | "default" | "danger";
}

/**
 * 颜色比例复核与偏离预警通知的快捷跳转按钮
 */
export const COLOR_REVIEW_ACTION_BUTTONS: NotificationButton[] = [
  {
    text: "前往比例维护",
    url: "https://example.invalid/app/demo/config/reorder-allocation",
    style: "primary",
  },
  {
    text: "查看多维表格",
    url: "https://example.invalid/sheets/demo-allocation-table",
    style: "default",
  },
];

/**
 * 文本类通知载荷
 */
export interface TextNotificationPayload {
  type: "text";
  title?: string;
  content: string;
  buttons?: NotificationButton[];
}

/**
 * 卡片类通知载荷
 */
export interface CardNotificationPayload {
  type: "card";
  title?: string;
  content: string;
  card?: Record<string, unknown>;
  buttons?: NotificationButton[];
}

/**
 * 图片类通知载荷
 */
export interface ImageNotificationPayload {
  type: "image";
  title?: string;
  content?: string;
  buttons?: NotificationButton[];
  png?: Uint8Array | number[];
  pngPages?: Array<Uint8Array | number[]>;
  /** 服务端冻结业务数据摘要，使图片恢复后的重试保持同一事件身份。 */
  imageDataHash?: string;
  imageUrl?: string;
  imageKey?: string;
  imageKeys?: string[];
  snapshotLink?: string;
}

export type NotificationMessage =
  | TextNotificationPayload
  | CardNotificationPayload
  | ImageNotificationPayload;

/**
 * 飞书自定义机器人对外脱敏模型（安全视图，供前端配置与只读展示）
 */
export interface FeishuRobotSummary {
  /** 外部统一使用的引用 ID，格式固定为 bot:<id> */
  id: string;
  /** 原始标识符（如 default 或 uuid） */
  rawId: string;
  /** 机器人显示名称 */
  name: string;
  /** 是否来自环境变量兜底 */
  isEnv: boolean;
  /** 是否配置了签名密钥（布尔值，绝不下发密钥明文） */
  hasSecret: boolean;
  /** 启停状态 */
  enabled: boolean;
  /** 是否设为默认群机器人 */
  isDefault?: boolean;
  /** 脱敏后的 Webhook 地址展示（如 .../hook/****） */
  urlMasked?: string;
  /** 机器人用途或群备注说明 */
  description?: string;
  /** 最近更新时间 */
  updatedAt?: string;
}

/**
 * 飞书自定义机器人保存输入（仅在服务端管理保存时提交）
 */
export interface SaveFeishuRobotInput {
  id?: string;
  name: string;
  webhookUrl?: string; // 编辑时可选：若留空则保留原有 Webhook 地址
  secret?: string;     // 编辑时可选：若留空则保留原有签名密钥
  enabled?: boolean;
  description?: string;
  isDefault?: boolean;
}

/**
 * 业务事件级通知请求（供 B 模块建议生成、复核提醒等业务场景直接调用）
 */
export interface BusinessNotificationEvent {
  /**
   * 业务事件唯一幂等键（如: reorder_suggestion:2026-10-05 或 color_review:2026-10-20:ID）
   * 严禁借用每日定时推送的按天幂等键
   */
  idempotencyKey: string;
  /** 业务事件类型，例如 reorder_suggestion / color_review_reminder / anomaly_alert */
  eventType: string;
  /** 待发送消息 */
  message: NotificationMessage;
  /**
   * 指定接收目标列表；若为空，服务端自动路由至默认启用的群机器人
   */
  destinations?: NotificationDestination[];
  /** 失败重试上限，默认 3 次 */
  retryLimit?: number;
  /** 操作人标识 */
  actorId?: string | null;
}

/**
 * 单目标投递回执
 */
export interface NotificationDeliveryReceipt {
  destination: NotificationDestination;
  success: boolean;
  channel: "webhook_bot" | "plugin_user" | "plugin_group";
  state?: "dispatching" | "sent" | "failed" | "uncertain";
  attemptStartedAt?: string;
  reconciledHashLocked?: boolean;
  messageId?: string | null;
  error?: string;
}

/**
 * 业务通知触发结果
 */
export interface BusinessNotificationResult {
  idempotencyKey: string;
  status: "sent" | "skipped_duplicate" | "partial_failure" | "failed";
  successCount: number;
  failureCount: number;
  deliveries: NotificationDeliveryReceipt[];
  error?: string;
}

/**
 * 判断目标是否为自定义群机器人
 */
export function isBotDestination(destination: NotificationDestination): boolean {
  if (!destination || typeof destination !== "object") return false;
  return (
    destination.type === "group" &&
    typeof destination.id === "string" &&
    destination.id.startsWith("bot:")
  );
}

/**
 * 提取纯净的机器人 ID（去掉 bot: 前缀）
 */
export function extractRobotId(botTargetId: string): string {
  const raw = String(botTargetId || "").trim();
  return raw.replace(/^bot:/, "").trim();
}

/**
 * 格式化为标准机器人目标引用 ID
 */
export function formatBotDestinationId(id: string): string {
  const clean = extractRobotId(id);
  return clean ? `bot:${clean}` : "";
}

/**
 * 对 Webhook URL 进行脱敏保护
 */
export function maskWebhookUrl(rawUrl: string): string {
  const url = String(rawUrl || "").trim();
  if (!url) return "";
  const match = url.match(/\/hook\/([a-zA-Z0-9_-]+)/);
  if (!match) return "https://hooks.example.invalid/.../hook/****";
  const token = match[1];
  if (token.length > 8) {
    return `https://hooks.example.invalid/bot/v2/hook/${token.slice(0, 4)}****${token.slice(-4)}`;
  }
  return "https://hooks.example.invalid/bot/v2/hook/****";
}

/**
 * 递归对象键排序稳定化序列化 (Canonical JSON Serialization)
 * 确保即使属性写入顺序不同，生成的 JSON 文本与哈希值严格稳定一致。
 */
export function stableCanonicalJson(val: unknown): string {
  if (val === null || val === undefined) return "null";
  if (typeof val === "number" || typeof val === "boolean" || typeof val === "string") {
    return JSON.stringify(val);
  }
  if (Array.isArray(val)) {
    return "[" + val.map((item) => stableCanonicalJson(item)).join(",") + "]";
  }
  if (typeof val === "object") {
    // 处理二进制字节（Buffer / Uint8Array）
    if (
      (typeof Buffer !== "undefined" && Buffer.isBuffer(val)) ||
      val instanceof Uint8Array
    ) {
      const hex = Array.from(val as Uint8Array)
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      return JSON.stringify({ __bytes__: hex });
    }
    const keys = Object.keys(val as Record<string, unknown>).sort();
    const parts = keys.map((k) => {
      const v = (val as Record<string, unknown>)[k];
      return JSON.stringify(k) + ":" + stableCanonicalJson(v);
    });
    return "{" + parts.join(",") + "}";
  }
  return JSON.stringify(String(val));
}

/**
 * 归一化通知载荷摘要对象，完整涵盖 eventType、destinations 列表及各类消息字段
 */
export function extractNotificationPayloadSummary(
  message: NotificationMessage,
  eventType?: string,
  destinations?: NotificationDestination[],
): Record<string, unknown> {
  const normDest = (destinations || [])
    .map((d) => ({
      type: d.type,
      id: d.id,
    }))
    .sort((a, b) => `${a.type}:${a.id}`.localeCompare(`${b.type}:${b.id}`));

  const base: Record<string, unknown> = {
    eventType: eventType || "business_event",
    destinations: normDest,
    type: message.type,
    title: message.title || "",
  };

  if (message.type === "text") {
    base.content = message.content || "";
    base.buttons = (message.buttons || []).map((b) => ({
      text: b.text,
      url: b.url || "",
      style: b.style || "primary",
    }));
  } else if (message.type === "card") {
    base.content = message.content || "";
    base.card = message.card || null;
    base.buttons = (message.buttons || []).map((b) => ({
      text: b.text,
      url: b.url || "",
      style: b.style || "primary",
    }));
  } else if (message.type === "image") {
    if (message.imageDataHash) base.imageDataHash = message.imageDataHash;
    base.content = message.content || "";
    base.buttons = message.buttons || [];
    base.imageKeys = message.imageKeys || [];
    base.imageUrl = message.imageUrl || "";
    base.imageKey = message.imageKey || "";
    base.snapshotLink = message.snapshotLink || "";
    if (message.png) {
      base.png = Array.from(message.png);
    }
  }

  return base;
}
