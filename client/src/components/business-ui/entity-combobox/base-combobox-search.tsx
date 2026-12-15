'use client';

import { useEntityComboboxContext } from '@client/src/components/business-ui/entity-combobox/context';
import { searchInputVariants } from '@client/src/components/business-ui/entity-combobox/size-variants';
import { cn } from '@/lib/utils';
import { CommandInput } from '@client/src/components/ui/command';
import { useLocale } from '@/i18n';

export type BaseComboboxSearchProps = {
  placeholder?: string;
  className?: string;
  ref?: React.Ref<HTMLInputElement>;
};

export const BaseComboboxSearch = ({
  placeholder,
  className,
  ref,
}: BaseComboboxSearchProps) => {
  const { searchValue, setSearchValue, size } = useEntityComboboxContext();
  const { t } = useLocale();
  const resolvedPlaceholder = placeholder ?? t('搜索...', 'Search...');

  return (
    <CommandInput
      ref={ref}
      autoFocus
      value={searchValue}
      onValueChange={setSearchValue}
      placeholder={resolvedPlaceholder}
      className={cn(searchInputVariants({ size }), className)}
    />
  );
};
