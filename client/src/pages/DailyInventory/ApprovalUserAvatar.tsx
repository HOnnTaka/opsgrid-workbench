import { useContext } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { Bot } from 'lucide-react';
import { useLocale, type AppLocale } from '@/i18n';
import { useUserProfile } from '@/components/business-ui/api/user-profiles/queries';
import { useUsersByIds } from '@/components/business-ui/api/users/queries';
import { isBatchLookupableUserId, isLookupableUserId } from '@/lib/user-id';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';

/**
 * 解析用户头像与姓名：
 * 安全整数范围的数字 ID 走批量用户接口（返回 avatar.image.large），其余 ID
 * （19 位超长 userID 会被批量接口的 Number() 截断、ou_ 形态的外部联系人）
 * 回落到用户名片接口。
 */
function useResolvedUser(userId: string, enabled: boolean) {
  const { locale } = useLocale();
  const batchable = isBatchLookupableUserId(userId);
  const { data: batch } = useUsersByIds(batchable && enabled ? [userId] : []);
  const { data: profile } = useUserProfile({
    userId,
    enabled: enabled && !batchable,
  });

  const batchUser = batch?.data?.userInfoMap?.[userId];
  const profileAny = profile as Record<string, any> | undefined;

  const avatarUrl: string | undefined =
    (typeof batchUser?.avatar?.image?.large === 'string'
      ? batchUser.avatar.image.large
      : undefined) ||
    (typeof batchUser?.avatar === 'string' ? batchUser.avatar : undefined) ||
    profileAny?.userProfileInfo?.avatar ||
    profileAny?.avatar ||
    (typeof profileAny?.avatar?.image?.large === 'string'
      ? profileAny.avatar.image.large
      : undefined);

  const name: string | undefined =
    (locale === 'en'
      ? batchUser?.name?.en_us || batchUser?.name?.zh_cn
      : batchUser?.name?.zh_cn || batchUser?.name?.en_us) ||
    profileAny?.userProfileInfo?.name ||
    profileAny?.name ||
    undefined;

  return { avatarUrl: avatarUrl || undefined, name };
}

function resolveDisplayInitial(displayName: string, locale: AppLocale) {
  return displayName.replace(/[^一-龥a-zA-Z0-9]/g, '').charAt(0).toUpperCase() || (locale === 'en' ? 'U' : '用');
}

function StaticApprovalUserAvatar({
  displayName,
  size,
  className,
  system = false,
}: {
  displayName: string;
  size: number;
  className?: string;
  system?: boolean;
}) {
  const { locale } = useLocale();
  if (system) {
    const iconSize = Math.max(10, Math.floor(size * 0.56));
    return (
      <span
        role="img"
        aria-label={displayName}
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-full border border-border/60 bg-muted text-muted-foreground',
          className,
        )}
        style={{ width: size, height: size }}
      >
        <Bot style={{ width: iconSize, height: iconSize }} aria-hidden="true" />
      </span>
    );
  }

  return (
    <span
      role="img"
      aria-label={displayName}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full border border-border/40 bg-primary/10 font-semibold text-primary',
        className,
      )}
      style={{
        width: size,
        height: size,
        fontSize: Math.max(10, Math.floor(size * 0.55)),
      }}
    >
      {resolveDisplayInitial(displayName, locale)}
    </span>
  );
}

function ResolvedApprovalUserAvatar({
  cleanId,
  userName,
  size,
  className,
}: {
  cleanId: string;
  userName?: string | null;
  size: number;
  className?: string;
}) {
  const { locale, t } = useLocale();
  const { avatarUrl, name } = useResolvedUser(cleanId, true);
  const displayName = userName || name || cleanId || t('用户', 'User');
  const initial = resolveDisplayInitial(displayName, locale);

  return (
    <Avatar
      className={cn('shrink-0 rounded-full border border-border/40', className)}
      style={{ width: size, height: size }}
    >
      {avatarUrl && <AvatarImage src={avatarUrl} alt={displayName} loading="lazy" />}
      <AvatarFallback
        className="bg-primary/10 text-primary font-semibold flex items-center justify-center text-[10px]"
        style={{ fontSize: Math.max(10, Math.floor(size * 0.55)) }}
      >
        {initial}
      </AvatarFallback>
    </Avatar>
  );
}

function ResolvedApprovalUserName({
  cleanId,
  fallback,
  className,
}: {
  cleanId: string;
  fallback: string;
  className?: string;
}) {
  const { name } = useResolvedUser(cleanId, true);
  return <span className={className}>{name || fallback}</span>;
}

export function ApprovalUserAvatar({
  userId,
  userName,
  size = 20,
  className,
  system = false,
}: {
  userId?: string | null;
  userName?: string | null;
  size?: number;
  className?: string;
  system?: boolean;
}) {
  const { t } = useLocale();
  const hasQueryClient = Boolean(useContext(QueryClientContext));
  const cleanId = userId ? userId.replace(/[()]/g, '').trim() : '';
  const lookupable =
    cleanId.length > 0 &&
    cleanId !== 'undefined' &&
    cleanId !== 'null' &&
    isLookupableUserId(cleanId);

  if (hasQueryClient && lookupable) {
    return (
      <ResolvedApprovalUserAvatar
        cleanId={cleanId}
        userName={userName}
        size={size}
        className={className}
      />
    );
  }

  const displayName = userName || cleanId || (system ? t('系统', 'System') : t('用户', 'User'));
  return (
    <StaticApprovalUserAvatar
      displayName={displayName}
      size={size}
      className={className}
      system={system && !lookupable}
    />
  );
}

/**
 * 展示操作人/申请人姓名；当记录中仅有 userId 且缺少姓名时，
 * 在有 QueryClient 上下文的浏览器环境中自动补全用户姓名。
 */
export function ApprovalUserName({
  userId,
  userName,
  fallback,
  className,
}: {
  userId?: string | null;
  userName?: string | null;
  fallback?: string;
  className?: string;
}) {
  const { t } = useLocale();
  const hasQueryClient = Boolean(useContext(QueryClientContext));
  const cleanId = userId ? userId.replace(/[()]/g, '').trim() : '';
  const lookupable =
    !userName &&
    cleanId.length > 0 &&
    cleanId !== 'undefined' &&
    cleanId !== 'null' &&
    isLookupableUserId(cleanId);

  if (hasQueryClient && lookupable) {
    return (
      <ResolvedApprovalUserName
        cleanId={cleanId}
        fallback={fallback || cleanId}
        className={className}
      />
    );
  }

  return <span className={className}>{userName || fallback || cleanId || t('用户', 'User')}</span>;
}
