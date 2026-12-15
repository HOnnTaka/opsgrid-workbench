import { tStatic } from '@/i18n';

/**
 * 平台批量用户接口内部会做 userIDList.map(Number)，超过安全整数范围的 ID
 * （如 19 位平台 userID）会被截断成另一个数，查不到任何用户。
 */
export function isBatchLookupableUserId(id: string): boolean {
  return /^\d+$/.test(id) && Number.isSafeInteger(Number(id));
}

/**
 * 判断字符串是否为可向平台查询名片与头像的用户 ID：
 * - 纯数字用户 ID（含 16 位及超安全整数的 17-19 位平台 userID）
 * - 外部/开放标识（ou_ / on_ 前缀）
 */
export function isLookupableUserId(id: string | null | undefined): boolean {
  if (!id) return false;
  const trimmed = id.trim();
  return /^\d+$/.test(trimmed) || /^(?:ou|on)_[a-zA-Z0-9_-]+$/i.test(trimmed);
}

const SYSTEM_ACTOR_LABELS = new Set([
  'system',
  'system-backfill',
  'system-scheduler',
  'inventory_admin',
  'inventory_operator',
  '匿名用户',
  '未记录操作者',
  '当前登录用户',
  '正在核验登录身份',
]);

function isSystemActorLabel(text: string): boolean {
  const normalized = text.trim();
  if (!normalized) return true;
  if (normalized.startsWith('系统')) return true;
  return SYSTEM_ACTOR_LABELS.has(normalized.toLowerCase()) || SYSTEM_ACTOR_LABELS.has(normalized);
}

export interface ParsedActorIdentity {
  /** 供界面展示的名称（若原串仅含 userId 且无中文名，则先回退为 userId） */
  displayName: string;
  /** 提取出的可查头像的用户 ID；纯系统或仅含中文名时为 null */
  userId: string | null;
  /** 已知的显示姓名（仅含 userId 时为 null，便于头像组件继续补全姓名） */
  userName: string | null;
  /** 非 ID 的状态/来源标签，例如「审批通过」「新品自动定位」 */
  tag: string | null;
  /** 是否属于系统自动任务或占位身份 */
  isSystem: boolean;
}

/**
 * 从审计/维护记录的 operator / actorId 文本中拆分姓名、用户 ID 与状态标签。
 * 兼容：
 * - "Maya Lin (1871379433822472)"
 * - "Maya Lin (1871379433822472)（新品自动定位）"
 * - "Alex Chen（审批通过）"
 * - "1858815104674891" / "ou_admin"
 * - "系统自动同步（新品定位）" / "系统操作人" / "inventory_admin"
 */
export function parseActorIdentity(
  raw: string | null | undefined,
  fallbackName?: string,
): ParsedActorIdentity {
  const resolvedFallback = fallbackName ?? tStatic('系统操作人', 'System');
  const clean = (raw || '').trim();
  if (!clean) {
    return {
      displayName: resolvedFallback,
      userId: null,
      userName: null,
      tag: null,
      isSystem: true,
    };
  }

  let userId: string | null = null;
  const tags: string[] = [];

  const baseText = clean
    .replace(/[（\(]([^（）\(\)]*)[）\)]/g, (_full, inner: string) => {
      const part = inner.trim();
      if (!part) return ' ';
      if (isLookupableUserId(part) && !userId) {
        userId = part;
      } else {
        tags.push(part);
      }
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();

  const tag = tags.length > 0 ? tags.join(' · ') : null;

  if (!baseText && userId) {
    return {
      displayName: userId,
      userId,
      userName: null,
      tag,
      isSystem: false,
    };
  }

  if (!baseText) {
    return {
      displayName: resolvedFallback,
      userId: null,
      userName: null,
      tag,
      isSystem: true,
    };
  }

  if (isLookupableUserId(baseText)) {
    return {
      displayName: baseText,
      userId: userId || baseText,
      userName: null,
      tag,
      isSystem: false,
    };
  }

  const isSystem = !userId && isSystemActorLabel(baseText);
  return {
    displayName: baseText,
    userId,
    userName: baseText,
    tag,
    isSystem,
  };
}
