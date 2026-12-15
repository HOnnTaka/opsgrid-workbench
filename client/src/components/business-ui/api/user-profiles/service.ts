import {
  UserProfileService,
  getAssetsUrl,
  type AccountType,
  type UserProfileData,
} from '@/platform-kit/tools/services';
import { resolveAppId } from '@/lib/app-id';

// 平台默认只读 window.appId，本应用未注入该变量，需显式补上解析链
const userProfileService = new UserProfileService({ getAppId: resolveAppId });

/**
 * 获取用户 Profile 卡片数据
 */
export async function fetchUserProfile(
  userId: string,
  accountType: AccountType = 'apaas',
  signal?: AbortSignal,
): Promise<UserProfileData> {
  return userProfileService.getUserProfile(userId, accountType, signal);
}

// Re-export for convenience
export { getAssetsUrl };
export type { AccountType, UserProfileData };
