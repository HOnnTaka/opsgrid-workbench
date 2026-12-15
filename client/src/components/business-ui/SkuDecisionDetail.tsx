import React from 'react';
import type { DecisionRowV2 } from '@shared/daily-inventory-v2';
import type { Config, CountryScope, Item } from '../../pages/DailyInventory/types';
import { SkuDecisionDock } from './SkuDecisionDock';

export default function SkuDecisionDetail({
  item,
  rows = [],
  countryScope = 'summary',
  configs = [],
  decisionRow,
  onClose,
  className = '',
}: {
  item?: Item | null;
  rows?: Item[];
  countryScope?: CountryScope;
  configs?: Config[];
  decisionRow?: DecisionRowV2;
  onClose?: () => void;
  className?: string;
}) {
  return (
    <SkuDecisionDock
      item={item}
      rows={rows}
      countryScope={countryScope}
      configs={configs}
      decisionRow={decisionRow}
      onClose={onClose}
      className={className}
    />
  );
}