'use client';

import { cn } from '@/lib/utils';
import { Button } from '@client/src/components/ui/button';
import { useLocale } from '@/i18n';

export type BaseComboboxErrorProps = {
  onRetry?: () => void;
  className?: string;
};

export const BaseComboboxError = ({
  onRetry,
  className,
}: BaseComboboxErrorProps) => {
  const { t } = useLocale();
  return (
    <div
      className={cn(
        'flex gap-2 px-2 pt-4 text-sm leading-normal text-muted-foreground',
        className,
      )}
    >
      <div className="max-w-full truncate text-muted-foreground">
        {t('加载失败，请检查网络后重试', 'Load failed. Check network and retry.')}
      </div>
      <Button
        variant="ghost"
        size="sm"
        onClick={onRetry}
        className="h-auto px-0 text-primary"
      >
        {t('刷新', 'Refresh')}
      </Button>
    </div>
  );
};
