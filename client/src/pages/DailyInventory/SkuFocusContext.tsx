import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate, type NavigateOptions } from 'react-router-dom';
import type { Item } from './types';
import { INVENTORY_ROUTES } from '../../routes/inventory-routes';

export type OpenReplenishmentOptions = {
  /** 显式跨页打开时，即使当前就是同一 SKU 也重新定位。 */
  locate?: boolean;
};

export type FocusSkuSource =
  | 'external'
  | 'workbenchB'
  | 'spuHierarchy'
  | 'spuHierarchyNew'
  | 'spuOperations'
  | 'targetMonthlyConfig'
  | 'reorderAllocationConfig'
  | 'styleColorPositionConfig';

export type FocusSkuOptions = {
  /** 标记页内选择，避免本页把普通选择当成跨页定位。 */
  source?: Exclude<FocusSkuSource, 'external'>;
};

export type SkuFocusContextValue = {
  focusedSku?: Item;
  focusToken: number;
  focusSource: FocusSkuSource;
  focusSku: (item: Item, options?: FocusSkuOptions) => void;
  /** 清空搜索时释放共享焦点，并移除当前页的深链接定位参数。 */
  clearFocus: () => void;
  openReplenishment: (item: Item, options?: OpenReplenishmentOptions) => void;
  openSpuHierarchy: (item: Item) => void;
  /** 前往库销看板（/）并展开该款色码层级（openSpuHierarchy 的标准业务语义别名） */
  openSpuOperations: (item: Item) => void;
  openTargetMonthly: (item: Item) => void;
  openReorderAllocation: (item: Item) => void;
  openStyleColorPosition: (item: Item) => void;
  openDeliveryTracking: (item: Item) => void;
};

const SkuFocusContext = createContext<SkuFocusContextValue | null>(null);
export const SkuFocusProvider = SkuFocusContext.Provider;

function getItemSkuCode(item?: Item): string {
  if (!item) return '';
  const cellValue =
    item.cells.skuCode || item.cells.sku || item.cells.code;
  if (cellValue) return String(cellValue).trim();
  const id = String(item.id || '').trim();
  const spuCode = String(item.cells.appSpu || item.cells.spuCode || item.cells.spu || '').trim();
  if (id && !id.startsWith('spu-') && !id.startsWith('temp-') && id !== spuCode) {
    return id;
  }
  return '';
}

function getItemSpuCode(item?: Item): string {
  if (!item) return '';
  const cellValue =
    item.cells.appSpu || item.cells.spuCode || item.cells.spu;
  return String(cellValue || '').trim();
}

function getItemColor(item?: Item): string {
  if (!item) return '';
  const cellValue = item.cells.color;
  return cellValue ? String(cellValue).trim() : '';
}

/** 跨页 SKU 焦点总线：支持 URL Query 参数跳转并兼容内存态回调。 */
export function useSkuDecisionJourney({
  navigateToReplenishment,
  isReplenishmentMounted,
  navigateToSpuHierarchy,
  navigateToTargetMonthly,
  navigateToReorderAllocation,
  navigateToStyleColorPosition,
}: {
  navigateToReplenishment?: () => void;
  isReplenishmentMounted?: () => boolean;
  navigateToSpuHierarchy?: () => void;
  navigateToTargetMonthly?: () => void;
  navigateToReorderAllocation?: () => void;
  navigateToStyleColorPosition?: () => void;
} = {}) {
  const routerNavigate = useNavigate();
  const location = useLocation();
  // Declarative Router 的 navigate 也可能随路径变化；用最新路由句柄执行稳定的焦点动作。
  const routerRef = useRef({ navigate: routerNavigate, location });
  routerRef.current = { navigate: routerNavigate, location };
  const navigate = useCallback((to: string, options?: NavigateOptions): void => {
    if (options) routerRef.current.navigate(to, options);
    else routerRef.current.navigate(to);
  }, []);
  const [focusedSku, setFocusedSku] = useState<Item>();
  const [decisionJumpToken, setDecisionJumpToken] = useState(0);
  const [focusToken, setFocusToken] = useState(0);
  const [focusSource, setFocusSource] = useState<FocusSkuSource>('external');

  const focusSku = useCallback((item: Item, options?: FocusSkuOptions) => {
    setFocusedSku(item);
    setFocusSource(options?.source || 'external');
    setFocusToken((token) => token + 1);
  }, []);

  const clearFocus = useCallback(() => {
    setFocusedSku(undefined);
    setFocusSource('external');
    setFocusToken((token: number) => token + 1);
    const currentLocation = routerRef.current.location;
    const params: URLSearchParams = new URLSearchParams(currentLocation.search);
    for (const key of ['sku', 'spu', 'style', 'color', 'search']) params.delete(key);
    const query: string = params.toString() ? `?${params.toString()}` : '';
    if (query !== currentLocation.search) {
      navigate(`${currentLocation.pathname}${query}${currentLocation.hash}`, { replace: true });
    }
  }, [navigate]);

  const openReplenishment = useCallback(
    (item: Item, options?: OpenReplenishmentOptions) => {
      const targetChanged = focusedSku?.id !== item.id;
      focusSku(item);
      if (options?.locate || !(isReplenishmentMounted ? isReplenishmentMounted() : true) || targetChanged) {
        setDecisionJumpToken((token) => token + 1);
      }
      const sku = getItemSkuCode(item);
      const spu = getItemSpuCode(item);
      const params = new URLSearchParams();
      if (sku) params.set('sku', sku);
      if (spu) {
        params.set('spu', spu);
        params.set('style', spu);
      }
      const query = params.toString() ? `?${params.toString()}` : '';
      navigate(`${INVENTORY_ROUTES.fourCountryReplenishment}${query}`);
      navigateToReplenishment?.();
    },
    [focusSku, focusedSku?.id, isReplenishmentMounted, navigate, navigateToReplenishment],
  );

  const openSpuHierarchy = useCallback(
    (item: Item) => {
      focusSku(item);
      const sku = getItemSkuCode(item);
      const spu = getItemSpuCode(item);
      const color = getItemColor(item);
      const params = new URLSearchParams();
      if (sku) params.set('sku', sku);
      if (spu) params.set('spu', spu);
      if (color) params.set('color', color);
      const queryString = params.toString() ? `?${params.toString()}` : '';
      navigate(`${INVENTORY_ROUTES.operations}${queryString}`);
      navigateToSpuHierarchy?.();
    },
    [focusSku, navigate, navigateToSpuHierarchy],
  );

  const openTargetMonthly = useCallback(
    (item: Item) => {
      focusSku(item);
      const sku = getItemSkuCode(item);
      const spu = getItemSpuCode(item);
      const color = getItemColor(item);
      const params = new URLSearchParams();
      if (sku) params.set('sku', sku);
      if (spu) params.set('spu', spu);
      if (color) params.set('color', color);
      const query = params.toString() ? `?${params.toString()}` : '';
      navigate(`${INVENTORY_ROUTES.targetMonthlyConfig}${query}`);
      navigateToTargetMonthly?.();
    },
    [focusSku, navigate, navigateToTargetMonthly],
  );

  const openReorderAllocation = useCallback(
    (item: Item) => {
      focusSku(item);
      const sku = getItemSkuCode(item);
      const spu = getItemSpuCode(item);
      const color = getItemColor(item);
      const params = new URLSearchParams();
      if (sku) params.set('sku', sku);
      if (spu) params.set('spu', spu);
      if (color) params.set('color', color);
      const query = params.toString() ? `?${params.toString()}` : '';
      navigate(`${INVENTORY_ROUTES.reorderAllocationConfig}${query}`);
      navigateToReorderAllocation?.();
    },
    [focusSku, navigate, navigateToReorderAllocation],
  );

  const openStyleColorPosition = useCallback(
    (item: Item) => {
      focusSku(item);
      const sku = getItemSkuCode(item);
      const spu = getItemSpuCode(item);
      const color = getItemColor(item);
      const params = new URLSearchParams();
      if (sku) params.set('sku', sku);
      if (spu) params.set('spu', spu);
      if (color) params.set('color', color);
      const queryString = params.toString() ? `?${params.toString()}` : '';
      navigate(`${INVENTORY_ROUTES.styleColorPositionConfig}${queryString}`);
      navigateToStyleColorPosition?.();
    },
    [focusSku, navigate, navigateToStyleColorPosition],
  );

  const openDeliveryTracking = useCallback(
    (item: Item) => {
      const spu: string = getItemSpuCode(item);
      const sku: string = getItemSkuCode(item);
      const search: string = spu || sku;
      if (!search) return;
      focusSku(item);
      const params: URLSearchParams = new URLSearchParams({ search });
      if (spu) params.set('style', spu);
      if (sku) params.set('sku', sku);
      navigate(`${INVENTORY_ROUTES.deliveryTracking}?${params.toString()}`);
    },
    [focusSku, navigate],
  );

  const selectFromWorkbench = useCallback(
    (item: Item) => {
      focusSku(item, { source: 'workbenchB' });
    },
    [focusSku],
  );

  const reconcileSelection = useCallback(
    (items: Item[]) => {
      setFocusedSku((previous: Item | undefined) =>
        previous ? items.find((item: Item) => item.id === previous.id) || previous : undefined,
      );
    },
    [],
  );

  const contextValue = useMemo<SkuFocusContextValue>(
    () => ({
      focusedSku,
      focusToken,
      focusSource,
      focusSku,
      clearFocus,
      openReplenishment,
      openSpuHierarchy,
      openSpuOperations: openSpuHierarchy,
      openTargetMonthly,
      openReorderAllocation,
      openStyleColorPosition,
      openDeliveryTracking,
    }),
    [
      focusedSku,
      focusToken,
      focusSource,
      focusSku,
      clearFocus,
      openReplenishment,
      openSpuHierarchy,
      openTargetMonthly,
      openReorderAllocation,
      openStyleColorPosition,
      openDeliveryTracking,
    ],
  );

  return {
    contextValue,
    focusedSku,
    focusToken,
    focusSource,
    decisionJumpToken,
    focusSku,
    clearFocus,
    selectFromWorkbench,
    reconcileSelection,
    openSpuOperations: openSpuHierarchy,
  };
}

/** 页面级 SKU 焦点：任意看板都可选中同一 SKU，并进入补货决策页。 */
export function useOptionalSkuFocus(): SkuFocusContextValue | null {
  return useContext(SkuFocusContext);
}

export function useSkuFocus(): SkuFocusContextValue {
  const context = useContext(SkuFocusContext);
  if (!context) throw new Error('useSkuFocus 必须在 SkuFocusProvider 内使用。');
  return context;
}

interface KeepAliveFocusNavigation {
  key: string;
  target: string;
  onTarget: (target: string) => void;
}

export type KeepAliveFocusConsumerOptions = {
  isActive: boolean;
  focusToken: number;
  focusedSku?: Item;
  handledFocusTokenRef: { current: number };
  onFocus: (sku: Item) => void;
  navigation?: KeepAliveFocusNavigation & {
    handledRequestRef: { current: string | undefined };
  };
};

/**
 * 后台不执行也不消费请求；激活后，新 URL 请求优先于旧内存焦点。
 * URL 已消费时，后续的新 focusToken 独立生效，不能被残留参数覆盖。
 * 清空或数据尚未就绪时不定位；同款的新导航 key 仍视为新请求。
 */
export function handleKeepAliveFocus({
  isActive,
  focusToken,
  focusedSku,
  handledFocusTokenRef,
  onFocus,
  navigation,
}: KeepAliveFocusConsumerOptions): void {
  if (!isActive) return;
  if (navigation) {
    const requestKey: string = JSON.stringify([navigation.key, navigation.target]);
    const isNewNavigation: boolean = navigation.handledRequestRef.current !== requestKey;
    navigation.handledRequestRef.current = requestKey;
    if (isNewNavigation && navigation.target.trim()) {
      handledFocusTokenRef.current = focusToken;
      navigation.onTarget(navigation.target.trim());
      return;
    }
  }
  if (!focusToken || handledFocusTokenRef.current === focusToken || !focusedSku) return;
  handledFocusTokenRef.current = focusToken;
  onFocus(focusedSku);
}

export function useKeepAliveFocusConsumer({
  isActive,
  onFocus,
  navigation,
}: {
  isActive: boolean;
  onFocus: (sku: Item) => void;
  navigation?: KeepAliveFocusNavigation;
}): void {
  const context = useOptionalSkuFocus();
  const focusedSku = context?.focusedSku;
  const focusToken = context?.focusToken ?? 0;
  const handledFocusTokenRef = useRef(0);
  const handledRequestRef = useRef<string | undefined>(undefined);
  const onFocusRef = useRef(onFocus);
  const navigationRef = useRef(navigation);
  onFocusRef.current = onFocus;
  navigationRef.current = navigation;
  const navigationKey: string | undefined = navigation?.key;
  const navigationTarget: string | undefined = navigation?.target;

  useEffect(() => {
    if (!context) return;
    handleKeepAliveFocus({
      isActive,
      focusToken,
      focusedSku,
      handledFocusTokenRef,
      onFocus: (sku: Item) => onFocusRef.current(sku),
      navigation: navigationRef.current ? { ...navigationRef.current, handledRequestRef } : undefined,
    });
  }, [isActive, focusToken, focusedSku, context, navigationKey, navigationTarget]);
}
