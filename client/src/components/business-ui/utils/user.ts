// client/src/utils/user.ts

import type { I18nText, User, UserInput } from '../types/user';
import { getActiveLocale } from '@/i18n';

function resolveUserLocale(explicit?: 'zh_cn' | 'en_us' | 'ja_jp'): 'zh_cn' | 'en_us' | 'ja_jp' {
  if (explicit) return explicit;
  return getActiveLocale() === 'en' ? 'en_us' : 'zh_cn';
}

/**
 * 获取国际化文本的显示值
 * @param text 国际化文本或普通字符串
 * @param locale 语言，默认跟随当前应用语言
 */
export function getI18nText(
  text: I18nText | string | undefined,
  locale?: 'zh_cn' | 'en_us' | 'ja_jp',
): string {
  if (!text) return '';
  if (typeof text === 'string') return text;
  const resolved = resolveUserLocale(locale);
  return text[resolved] || text.zh_cn || text.en_us || text.ja_jp || '';
}

/**
 * 将任意格式的用户数据转换为标准 User 类型（下划线命名）
 */
export function normalizeUser(input: UserInput): User {
  const data = input as Record<string, unknown>;

  // 提取 user_id（兼容驼峰和下划线）
  const user_id = (typeof data.user_id === 'string' ? data.user_id : typeof data.userId === 'string' ? data.userId : '') || '';

  // 提取其他字段
  const larkUserId = typeof data.larkUserId === 'string' ? data.larkUserId : undefined;
  const name = data.name as User['name'];
  const avatar = typeof data.avatar === 'string' ? data.avatar : undefined;
  const email = typeof data.email === 'string' ? data.email : undefined;

  // 提取 user_type（兼容驼峰和下划线）
  const user_type = (data.user_type || data.userType) as User['user_type'];

  const department = data.department as User['department'];

  return {
    user_id,
    larkUserId,
    name,
    avatar,
    email,
    user_type,
    department,
  };
}

/**
 * 验证 user_id 是否有效
 */
export function isValidUserId(user_id: string | undefined): boolean {
  if (!user_id) return false;
  const trimmed = user_id.trim();
  if (!trimmed) return false;
  if (trimmed === '""') return false; // 过滤 AI 可能生成的 ""
  return true;
}

/**
 * 获取用户显示名称
 * 自动处理 I18nText 类型
 */
export function getUserDisplayName(
  user: User | undefined,
  locale?: 'zh_cn' | 'en_us' | 'ja_jp',
): string {
  if (!user) return '';
  const resolved = resolveUserLocale(locale);
  return getI18nText(user.name, resolved) || (resolved === 'en_us' ? 'Invalid User' : '无效人员');
}
