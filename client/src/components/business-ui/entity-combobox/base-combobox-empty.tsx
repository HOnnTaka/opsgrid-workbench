'use client';

import { CommandEmpty } from 'cmdk';

import { useEntityComboboxContext } from '@client/src/components/business-ui/entity-combobox/context';
import { cn } from '@/lib/utils';
import { useLocale } from '@/i18n';

export const BaseComboboxEmpty = ({
  text,
  className,
}: {
  text?: string;
  className?: string;
}) => {
  const { size } = useEntityComboboxContext();
  const { t } = useLocale();
  const resolvedText = text ?? t('没有匹配结果，换个关键词试试吧', 'No matching results found');

  return (
    <CommandEmpty
      className={cn(
        'px-2 text-sm leading-normal text-muted-foreground',
        size === 'xs' ? 'pt-3' : 'pt-4',
        className,
      )}
    >
      {resolvedText}
    </CommandEmpty>
  );
};
