import {
  memo,
  useEffect,
  useRef,
  useState,
  type AnimationEvent,
  type HTMLAttributes,
  type ReactNode,
} from 'react';

import { cn } from '../../lib/utils';
import './operational-page.css';

export function OperationalPage({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={cn('operational-page', className)} {...props} />;
}

export function OperationalPageHeader({
  eyebrow,
  title,
  description,
  aside,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <header className="operational-page__header">
      <div className="operational-page__heading">
        {eyebrow && <span className="operational-page__eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {aside && <div className="operational-page__aside">{aside}</div>}
    </header>
  );
}

export function OperationalPanel({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <article className={cn('operational-panel', className)} {...props} />;
}

export function OperationalPanelHeader({
  code,
  title,
  metric,
}: {
  code?: ReactNode;
  title: ReactNode;
  metric?: ReactNode;
}) {
  return (
    <div className="operational-panel__header">
      <div>
        {code && <span className="operational-panel__code">{code}</span>}
        <h2>{title}</h2>
      </div>
      {metric && <div className="operational-panel__metric">{metric}</div>}
    </div>
  );
}

export function OperationalEmptyState({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('operational-empty-state', className)}>{children}</div>;
}

export const PagePanel = memo(
  function PagePanel({
    active,
    direction = 'down',
    className,
    children,
  }: {
    active: boolean;
    direction?: 'down' | 'up';
    className?: string;
    children: ReactNode;
  }) {
    // 渲染期实时追踪 active 跃迁，彻底消除 useEffect 延后带来的首帧闪烁
    const [prevActive, setPrevActive] = useState(active);
    const [isEntering, setIsEntering] = useState(() => active);
    const [isExiting, setIsExiting] = useState(false);
    const [exitDirection, setExitDirection] = useState<'down' | 'up'>(direction);
    const exitDirectionRef = useRef<'down' | 'up'>(direction);
    const hasEverEnteredRef = useRef(active);

    // home-page-shell 与 spu-hierarchy-new-page-shell 具有卡片级波浪错落动画 (耗时约 650ms)，
    // 必须保留完整动画播放窗口，普通页面为 260ms
    const isStaggerPage = className?.includes('home-page-shell') || className?.includes('spu-hierarchy-new-page-shell') || className?.includes('spu-operations-page-shell');
    const enterDuration = isStaggerPage ? 650 : 260;
    const exitDuration = 220;

    // 核心优化：在渲染期间同步捕获 active 变化，首帧即生效目标动画类名，杜绝一闪一闪
    if (active !== prevActive) {
      setPrevActive(active);
      if (active) {
        setIsEntering(true);
        setIsExiting(false);
        hasEverEnteredRef.current = true;
      } else {
        setIsEntering(false);
        setIsExiting(true);
        setExitDirection(direction);
        exitDirectionRef.current = direction;
      }
    }

    // 仅负责动画到期后自动收敛状态与定时器清理，不依赖方向变化重触发
    useEffect(() => {
      let enterTimer: number | undefined;
      let exitTimer: number | undefined;

      if (isEntering) {
        enterTimer = window.setTimeout(() => {
          setIsEntering(false);
        }, enterDuration);
      }

      if (isExiting) {
        exitTimer = window.setTimeout(() => {
          setIsExiting(false);
        }, exitDuration);
      }

      return () => {
        if (enterTimer) window.clearTimeout(enterTimer);
        if (exitTimer) window.clearTimeout(exitTimer);
      };
    }, [isEntering, isExiting, enterDuration, exitDuration]);

    const handleAnimationEnd = (event: AnimationEvent<HTMLDivElement>) => {
      if (event.target === event.currentTarget) {
        if (isEntering) {
          if (!isStaggerPage) {
            setIsEntering(false);
          }
        } else if (isExiting) {
          setIsExiting(false);
        }
      }
    };

    const currentDirection = isExiting ? exitDirection : direction;

    return (
      <div
        className={cn(
          'operational-page-panel',
          active && 'is-active',
          isEntering && 'is-entering',
          isExiting && 'is-exiting',
          hasEverEnteredRef.current && 'has-settled',
          currentDirection === 'down' ? 'nav-dir-down' : 'nav-dir-up',
          className,
        )}
        aria-hidden={!active}
        style={isExiting ? { pointerEvents: 'none' } : undefined}
        onAnimationEnd={handleAnimationEnd}
      >
        {children}
      </div>
    );
  },
  (prevProps, nextProps) => {
    // 性能关键：若该页面处于后台失活态（之前失活，现在依然失活），不管 children 怎么变，彻底冻结跳过渲染！
    // 只有切入当前页（false -> true）或切出当前页（true -> false）才触发更新，消灭 80% 的切页 CPU 开销
    if (!prevProps.active && !nextProps.active) {
      return true;
    }
    if (prevProps.active !== nextProps.active) {
      return false;
    }
    if (prevProps.direction !== nextProps.direction) {
      return false;
    }
    return (
      prevProps.children === nextProps.children &&
      prevProps.className === nextProps.className
    );
  },
);
