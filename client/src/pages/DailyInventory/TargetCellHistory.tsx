import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, ExternalLink, History, RefreshCw, X } from 'lucide-react';
import { Button } from '@client/src/components/ui/button';
import type { QueryInventoryAuditLogsOutput } from '@shared/api.interface';
import type { WorkbookCell } from './TargetWorkbookGrid';
import {
  loadTargetCellHistory, TARGET_HISTORY_PAGE_SIZE, targetHistoryAction, targetHistoryValue,
} from './target-cell-history-service';
import './target-cell-history.css';
import { UniversalLink } from '@/platform-kit/components/UniversalLink';
import { parseActorIdentity } from '@client/src/lib/user-id';
import { ApprovalUserAvatar, ApprovalUserName } from './ApprovalUserAvatar';

const dates = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai' });
const sourceSheetUrl = 'https://example.invalid/opsgrid/sources/targets';
type HistoryResult = { key: string; data?: QueryInventoryAuditLogsOutput; failed?: boolean };

export function TargetCellHistory({ cell, targetId, onClose }: { cell: WorkbookCell; targetId: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  const [cursor, setCursor] = useState({ targetId, page: 0 });
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<HistoryResult>();
  const page = cursor.targetId === targetId ? cursor.page : 0;
  const key = JSON.stringify([targetId, page, attempt]);
  const data = result?.key === key ? result.data : undefined;
  const failed = result?.key === key && result.failed;
  const { row, month } = cell;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    let active = true;
    loadTargetCellHistory(targetId, page).then((data) => {
      if (active) setResult({ key, data });
    }).catch(() => {
      if (active) setResult({ key, failed: true });
    });
    return () => { active = false; };
  }, [targetId, page, key]);

  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / TARGET_HISTORY_PAGE_SIZE));
  const outsideDialog = (event: { clientX: number; clientY: number; currentTarget: HTMLDialogElement }) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
  };

  return (
    <dialog
      ref={dialog} className="target-cell-history" closedby="any"
      aria-labelledby="target-cell-history-title" aria-describedby="target-cell-history-description"
      onClose={(event) => { if (!event.currentTarget.open) onClose(); }}
      onPointerDown={(event) => {
        if (!('closedBy' in HTMLDialogElement.prototype)) pressedOutside.current = outsideDialog(event);
      }}
      onPointerUp={(event) => {
        if (!('closedBy' in HTMLDialogElement.prototype) && pressedOutside.current && outsideDialog(event)) onClose();
        pressedOutside.current = false;
      }}
    >
      <header className="target-cell-history-header">
        <div className="target-cell-history-heading">
          <History aria-hidden="true" />
          <h2 id="target-cell-history-title">单元格修改历史</h2>
        </div>
        <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="关闭" title="关闭">
          <X aria-hidden="true" />
        </Button>
      </header>
      <section className="target-cell-history-context" aria-label="目标格">
        <strong>{row.spu}</strong>
        <span>{row.country}</span>
        <span>{month} 月目标</span>
      </section>
      <p id="target-cell-history-description" className="target-cell-history-description">
        显示在看板内保存的修改，按时间从新到旧排列。
      </p>
      <div className="target-cell-history-body" role="region" aria-label="修改记录" tabIndex={0} aria-busy={!data && !failed}>
        {failed ? (
          <div className="target-cell-history-state" role="alert">
            <RefreshCw aria-hidden="true" />
            <strong>历史加载失败</strong>
            <p>请重试获取此目标格的维护记录。</p>
            <Button type="button" variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
              <RefreshCw aria-hidden="true" />重新加载
            </Button>
          </div>
        ) : !data ? (
          <div className="target-cell-history-loading" role="status">
            <span>正在加载修改历史…</span>
            {[0, 1, 2].map((n) => <div key={n} className="target-cell-history-skeleton" aria-hidden="true" />)}
          </div>
        ) : !data.items.length ? (
          <div className="target-cell-history-state">
            <History aria-hidden="true" />
            <strong>暂无看板维护记录</strong>
            <p>此目标格尚未在看板中保存修改。云表中的原有修改可在源表查看。</p>
          </div>
        ) : (
          <>
            <div className="target-cell-history-count">共 {data.total} 条记录</div>
            <ol className="target-cell-history-list">
              {data.items.map((item) => {
                const actor = parseActorIdentity(item.actorId, '未记录操作者');
                return (
                  <li key={item.id}>
                    <div className="target-cell-history-record">
                      <span className="target-cell-history-actor" title={item.actorId || '未记录操作者'}>
                        <ApprovalUserAvatar
                          userId={actor.userId}
                          userName={actor.userName}
                          size={18}
                          system={actor.isSystem}
                        />
                        <ApprovalUserName
                          userId={actor.userId}
                          userName={actor.userName}
                          fallback={actor.displayName}
                        />
                        {actor.tag && <span className="target-cell-history-actor-tag">{actor.tag}</span>}
                      </span>
                      <time dateTime={item.createdAt}>{dates.format(new Date(item.createdAt))}</time>
                    </div>
                    <span className="target-cell-history-action">{targetHistoryAction(item.details)}</span>
                    <div className="target-cell-history-values" aria-label="目标变化">
                      <div><span>修改前</span><strong>{targetHistoryValue(item.details?.oldSales)}</strong></div>
                      <ArrowRight aria-hidden="true" />
                      <div><span>修改后</span><strong>{targetHistoryValue(item.details?.newSales)}</strong></div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </div>
      <footer className="target-cell-history-footer">
        {data && data.total > TARGET_HISTORY_PAGE_SIZE && (
          <nav aria-label="历史分页">
            <Button type="button" variant="outline" size="sm" disabled={page === 0} onClick={() => setCursor({ targetId, page: page - 1 })}>
              <ChevronLeft aria-hidden="true" />上一页
            </Button>
            <span>{page + 1} / {pageCount}</span>
            <Button type="button" variant="outline" size="sm" disabled={page + 1 >= pageCount} onClick={() => setCursor({ targetId, page: page + 1 })}>
              下一页<ChevronRight aria-hidden="true" />
            </Button>
          </nav>
        )}
        <UniversalLink to={sourceSheetUrl} target="_blank" rel="noopener noreferrer">
          打开云端源表<ExternalLink aria-hidden="true" />
        </UniversalLink>
      </footer>
    </dialog>
  );
}
