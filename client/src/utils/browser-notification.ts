import { logger } from '@/platform-kit/logger';

export type NotificationPermissionStatus =
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported';

/**
 * 获取当前浏览器通知权限状态
 */
export function getNotificationPermissionStatus(): NotificationPermissionStatus {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission as NotificationPermissionStatus;
}

/**
 * 请求浏览器通知权限
 */
export async function requestNotificationPermission(): Promise<NotificationPermissionStatus> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const permission = await Notification.requestPermission();
    return permission as NotificationPermissionStatus;
  } catch (error) {
    logger.error('请求桌面通知权限失败', error);
    return getNotificationPermissionStatus();
  }
}

export interface SendNotificationOptions {
  title: string;
  body: string;
  icon?: string;
  tag?: string;
  onClick?: () => void;
}

/**
 * 发送浏览器桌面通知
 */
export function sendBrowserNotification(options: SendNotificationOptions): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }

  if (Notification.permission !== 'granted') {
    return false;
  }

  try {
    const notificationOptions: NotificationOptions & { renotify?: boolean } = {
      body: options.body,
      icon: options.icon || '/favicon.svg',
      tag: options.tag,
      renotify: !!options.tag,
    };
    const notification = new Notification(options.title, notificationOptions);

    if (options.onClick) {
      notification.onclick = () => {
        try {
          window.focus();
        } catch {
          // ignore window focus error
        }
        options.onClick?.();
        notification.close();
      };
    }

    return true;
  } catch (error) {
    logger.warn('发送桌面通知触发失败', error);
    return false;
  }
}
