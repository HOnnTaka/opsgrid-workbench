import { memo, useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  ExternalLink,
  FileArchive,
  FolderArchive,
  LoaderCircle,
  Lock,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLocale } from '@/i18n';
import type {
  WorkflowArtifactDto,
  WorkflowArtifactStage,
  WorkflowBitableTableKey,
  WorkflowExcelImageMode,
} from '@shared/replenishment-workflow';
import { OperationalPanel } from '@/components/business-ui/OperationalPage';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { WorkflowBitableLinkChip } from './WorkflowSharedCells';
import {
  WorkflowSyncProgressBanner,
  useWorkflowSyncProgress,
} from './WorkflowSyncProgressBanner';
import {
  archiveBatch,
  downloadArtifact,
  extractWorkflowErrorMessage,
  formatBytes,
  formatDateTimeShort,
  getArtifactStageLabel,
  retryBatchArchiveExcels,
  type ReplenishmentBatchViewDto,
} from './workflow-api';
import { UniversalLink } from '@/platform-kit/components/UniversalLink';

export interface Stage6ArchivePanelProps {
  batch: ReplenishmentBatchViewDto;
  artifacts: WorkflowArtifactDto[];
  imageMode?: WorkflowExcelImageMode;
  isReadOnly: boolean;
  onNotifyReadOnly: () => void;
  onArchived: () => Promise<void>;
}

const CORE_DELIVERABLE_DEFS: ReadonlyArray<{
  key: 'decision' | 'molding' | 'sku_summary' | 'leader_review';
  code: string;
  zhTitle: string;
  enTitle: string;
  zhSubtitle: string;
  enSubtitle: string;
  zhChecklistLabel: string;
  enChecklistLabel: string;
  preferredStages: readonly WorkflowArtifactStage[];
}> = [
  {
    key: 'decision',
    code: '01',
    zhTitle: '补货清单 · 决策表',
    enTitle: 'Replenishment · Decision Sheet',
    zhSubtitle: '41 列决策与第 41 列 AO',
    enSubtitle: '41-col decision & col 41 AO',
    zhChecklistLabel: '01_补货清单_决策表（含第 41 列 AO）',
    enChecklistLabel: '01_Decision_Sheet (incl. Col 41 AO)',
    preferredStages: ['decision_ao', 'decision_v1'],
  },
  {
    key: 'molding',
    code: '02',
    zhTitle: '注塑配码清单',
    enTitle: 'Injection Molding Workbook',
    zhSubtitle: '7 页签排产与调剂明细',
    enSubtitle: '7-sheet solve & adjustment details',
    zhChecklistLabel: '02_注塑配码清单（7 页签）',
    enChecklistLabel: '02_Molding_Workbook (7 Sheets)',
    preferredStages: ['molding_v1'],
  },
  {
    key: 'sku_summary',
    code: '03',
    zhTitle: '补货清单 · SKU 汇总',
    enTitle: 'Replenishment · SKU Summary',
    zhSubtitle: '25 列四国合并复核表',
    enSubtitle: '25-col 4-site merged review',
    zhChecklistLabel: '03_补货清单_SKU汇总（25 列）',
    enChecklistLabel: '03_SKU_Summary (25 Cols)',
    preferredStages: ['sku_summary'],
  },
  {
    key: 'leader_review',
    code: '04',
    zhTitle: '领导审核确认汇总',
    enTitle: 'Executive Review Summary',
    zhSubtitle: '6 页签预算对比审批版',
    enSubtitle: '6-sheet budget & sign-off pack',
    zhChecklistLabel: '04_领导审核版（6 页签）',
    enChecklistLabel: '04_Executive_Review (6 Sheets)',
    preferredStages: ['leader_review'],
  },
];

const UPLOAD_ARTIFACT_STAGES: ReadonlySet<WorkflowArtifactStage> = new Set([
  'decision_upload_r1',
  'decision_upload_r2',
  'molding_adjustments_upload',
  'new_products_upload',
]);

type ArtifactListFilter = 'all' | 'exports' | 'uploads' | 'latest_only';

function pickPreferredLatestArtifact(
  sortedArtifacts: readonly WorkflowArtifactDto[],
  preferredStages: readonly WorkflowArtifactStage[],
): WorkflowArtifactDto | null {
  for (const stage of preferredStages) {
    const matches = sortedArtifacts.filter((a) => a.stage === stage);
    if (matches.length > 0) {
      return matches.find((a) => a.isLatest) ?? matches[0];
    }
  }
  return null;
}

export const Stage6ArchivePanel = memo(function Stage6ArchivePanel({
  batch,
  artifacts,
  imageMode,
  isReadOnly,
  onNotifyReadOnly,
  onArchived,
}: Stage6ArchivePanelProps) {
  const { locale, isEn, t, tf } = useLocale();
  const [archiving, setArchiving] = useState(false);
  const [retryingArchive, setRetryingArchive] = useState(false);
  const [confirmArmed, setConfirmArmed] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [listFilter, setListFilter] = useState<ArtifactListFilter>('all');

  const isArchived = batch.status === 'archived';
  const bitableMeta = batch.bitableMeta ?? null;
  const archiveExcelStatus = bitableMeta?.archiveExcelStatus;
  const archiveExcelProgress = bitableMeta?.archiveExcelProgress;
  const isBitablePruned = Boolean(
    batch.bitablePrunedAt || bitableMeta?.status === 'pruned_to_excel',
  );

  const stage6Progress = useWorkflowSyncProgress({
    batchId: batch.id,
    active: archiving || retryingArchive,
    backgroundArchiveRunning: archiveExcelStatus === 'running',
    allowedKinds: ['archive_excel', 'publish_leader_review'],
    onBackgroundArchiveFinished: async (finalState) => {
      if (finalState === 'done') {
        toast.success(
          t(
            '4 份定稿产物已在后台并行生成并归档完成',
            'All 4 finalized deliverables generated & archived in background',
          ),
        );
      } else {
        toast.error(
          t('后台生成定稿产物失败，请点击重试', 'Background deliverable generation failed; please retry'),
        );
      }
      await onArchived();
    },
  });
  const bitableTableList = useMemo(() => {
    if (!bitableMeta?.tables) return [];
    const order: WorkflowBitableTableKey[] = [
      'decision',
      'molding',
      'sku_summary',
      'leader_detail',
      'leader_budget',
    ];
    return order
      .map((k) => bitableMeta.tables[k])
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [bitableMeta]);

  const sortedArtifacts = useMemo(() => {
    return [...artifacts].sort((a, b) =>
      String(b.createdAt).localeCompare(String(a.createdAt)),
    );
  }, [artifacts]);

  const deliverableCards = useMemo(() => {
    return CORE_DELIVERABLE_DEFS.map((item) => ({
      ...item,
      title: isEn ? item.enTitle : item.zhTitle,
      subtitle: isEn ? item.enSubtitle : item.zhSubtitle,
      checklistLabel: isEn ? item.enChecklistLabel : item.zhChecklistLabel,
      artifact: pickPreferredLatestArtifact(
        sortedArtifacts,
        item.preferredStages,
      ),
    }));
  }, [sortedArtifacts, isEn]);

  const coreLatestArtifactIds = useMemo(() => {
    const ids = new Set<string>();
    for (const card of deliverableCards) {
      if (card.artifact?.id) {
        ids.add(card.artifact.id);
      }
    }
    return ids;
  }, [deliverableCards]);

  const filterCounts = useMemo(() => {
    let exportsCount = 0;
    let uploadsCount = 0;
    let latestCount = 0;
    for (const item of sortedArtifacts) {
      if (UPLOAD_ARTIFACT_STAGES.has(item.stage)) {
        uploadsCount += 1;
      } else {
        exportsCount += 1;
      }
      if (item.isLatest) {
        latestCount += 1;
      }
    }
    return {
      all: sortedArtifacts.length,
      exports: exportsCount,
      uploads: uploadsCount,
      latest_only: latestCount,
    };
  }, [sortedArtifacts]);

  const filteredArtifacts = useMemo(() => {
    return sortedArtifacts.filter((item) => {
      if (listFilter === 'exports') {
        return !UPLOAD_ARTIFACT_STAGES.has(item.stage);
      }
      if (listFilter === 'uploads') {
        return UPLOAD_ARTIFACT_STAGES.has(item.stage);
      }
      if (listFilter === 'latest_only') {
        return item.isLatest;
      }
      return true;
    });
  }, [sortedArtifacts, listFilter]);

  const handleArchive = async () => {
    if (isReadOnly) {
      onNotifyReadOnly();
      return;
    }
    if (!confirmArmed) {
      setConfirmArmed(true);
      return;
    }
    setArchiving(true);
    try {
      await archiveBatch(batch.id);
      setConfirmArmed(false);
      toast.success(
        t(
          '4 份定稿产物已封存至对象存储，本批次已锁定只读',
          '4 finalized deliverables archived to object storage; batch locked read-only',
        ),
      );
      await onArchived();
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(error, t('定稿归档失败', 'Failed to archive batch')),
      );
    } finally {
      setArchiving(false);
    }
  };

  const handleRetryArchiveExcels = async () => {
    if (isReadOnly) {
      onNotifyReadOnly();
      return;
    }
    setRetryingArchive(true);
    try {
      const res = await retryBatchArchiveExcels(batch.id, imageMode);
      toast.info(
        res.started
          ? t('已重新启动后台并行生成 4 份定稿 Excel', 'Restarted background generation of 4 finalized Excel files')
          : t('后台正在生成定稿 Excel，请稍候…', 'Finalized Excel files are generating in background...'),
      );
      await onArchived();
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(
          error,
          t('重试生成定稿 Excel 失败', 'Failed to retry finalized Excel export'),
        ),
      );
    } finally {
      setRetryingArchive(false);
    }
  };

  const handleDownloadArtifact = async (artifact: WorkflowArtifactDto) => {
    setDownloadingId(artifact.id);
    try {
      const name = await downloadArtifact(artifact.id, artifact.fileName);
      toast.success(tf('已下载：{name}', 'Downloaded: {name}', { name }));
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(error, t('下载产物文件失败', 'Failed to download deliverable')),
      );
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="rw-stage-stack">
      {isArchived ? (
        <Alert className="rw-success-banner">
          <div className="rw-alert-row">
            <Lock size={16} className="rw-text-success" aria-hidden="true" />
            <div>
              <AlertTitle className="rw-alert-title">
                {isBitablePruned
                  ? t(
                      '本批次已超过一季度（90天），在线多维表已自动释放以节省空间',
                      'Batch is >90 days old; cloud sheets were released to save quota',
                    )
                  : t(
                      '本批次已定稿留底并锁定在线多维表只读',
                      'Batch finalized and cloud sheets locked read-only',
                    )}
              </AlertTitle>
              <AlertDescription>
                {isBitablePruned
                  ? tf(
                      '封存时间：{archivedAt} · 释放时间：{prunedAt} · 下方 4 份定稿 Excel 已永久保存在对象存储，可随时下载追溯。',
                      'Archived: {archivedAt} · Released: {prunedAt} · The 4 finalized Excel files below remain permanently stored and downloadable.',
                      {
                        archivedAt: formatDateTimeShort(batch.archivedAt),
                        prunedAt: formatDateTimeShort(batch.bitablePrunedAt ?? bitableMeta?.prunedAt),
                      },
                    )
                  : archiveExcelStatus === 'running'
                    ? tf(
                        '封存时间：{archivedAt} · 在线多维表已锁定只读，4 份定稿 Excel 正在后台并行生成中（完成后自动刷新下方下载卡片）。',
                        'Archived: {archivedAt} · Cloud sheets locked read-only; 4 finalized Excel files are generating in background.',
                        { archivedAt: formatDateTimeShort(batch.archivedAt) },
                      )
                    : archiveExcelStatus === 'error'
                      ? tf(
                          '封存时间：{archivedAt} · 在线多维表已锁定只读，但定稿 Excel 生成失败，请通过下方重试补全产物。',
                          'Archived: {archivedAt} · Cloud sheets locked read-only, but Excel export failed. Retry below to complete deliverables.',
                          { archivedAt: formatDateTimeShort(batch.archivedAt) },
                        )
                      : tf(
                          '封存时间：{archivedAt} · 归档层级：{tier}',
                          'Archived: {archivedAt} · Tier: {tier}',
                          {
                            archivedAt: formatDateTimeShort(batch.archivedAt),
                            tier:
                              batch.archiveBucket === 'over_2_months'
                                ? t('超一季度冷归档', 'Cold Archive (>90d)')
                                : archiveExcelStatus === 'done' || deliverableCards.every((item) => Boolean(item.artifact))
                                  ? t(
                                      '近一季度活跃归档（在线多维表只读保护 + 4 份定稿 Excel 永久保留）',
                                      'Active Archive (<90d · Cloud sheets read-only + 4 permanent Excels)',
                                    )
                                  : t(
                                      '近一季度活跃归档（在线多维表只读保护，定稿 Excel 待补齐生成）',
                                      'Active Archive (<90d · Cloud sheets read-only, finalized Excels pending)',
                                    ),
                          },
                        )}
              </AlertDescription>
            </div>
          </div>
        </Alert>
      ) : (
        <OperationalPanel className="rw-panel rw-archive-hero">
          <div className="rw-archive-hero-body">
            <div className="rw-archive-hero-copy">
              <div className="rw-archive-title-row">
                <FileArchive size={18} aria-hidden="true" />
                <h3>{t('阶段⑥ 一键定稿封存 4 份产物并锁多维表只读', 'Stage 6: Finalize & Archive 4 Deliverables + Lock Cloud Sheets')}</h3>
              </div>
              <p>
                {t(
                  '若在阶段⑤勾选了自动留底则会自动完成本步骤；此处也可手动触发定稿封存：将 4 份最终 Excel 持久化至对象存储（永久保留，超一季度多维表自动释放后仍可下载），并锁定在线多维表中该批次的全部表为只读。',
                  'Completed automatically if auto-archive was checked in Stage 5; or trigger manually here to store the 4 final Excel files permanently (retained even after 90-day sheet cleanup) and lock all cloud sheets read-only.',
                )}
              </p>

              <div className="rw-deliverable-checklist">
                {deliverableCards.map((item) => (
                  <div
                    key={item.key}
                    className={`rw-deliverable-item${
                      item.artifact ? ' is-ready' : ''
                    }`}
                  >
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <span>{item.checklistLabel}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rw-archive-actions">
              {confirmArmed && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rw-secondary-btn"
                  disabled={archiving}
                  onClick={() => setConfirmArmed(false)}
                >
                  {t('取消确认', 'Cancel')}
                </Button>
              )}
              <Button
                type="button"
                className="rw-primary-btn"
                disabled={isReadOnly || archiving}
                onClick={handleArchive}
              >
                {archiving ? (
                  <LoaderCircle size={14} className="animate-spin" />
                ) : (
                  <Archive size={14} />
                )}
                <span>
                  {confirmArmed
                    ? t('再次点击确认定稿（锁定多维表只读）', 'Click Again to Confirm Lock & Archive')
                    : t('定稿封存并锁旧表只读', 'Finalize & Lock Cloud Sheets')}
                </span>
              </Button>
            </div>
          </div>
        </OperationalPanel>
      )}

      {(stage6Progress.visible ||
        archiveExcelStatus === 'running' ||
        archiveExcelStatus === 'error') && (
        <WorkflowSyncProgressBanner
          standalone
          active={archiving || retryingArchive}
          progress={stage6Progress.progress}
          elapsedSeconds={stage6Progress.elapsedSeconds}
          fallbackTitle={t('正在并行生成 4 份定稿 Excel 并完成归档…', 'Generating 4 finalized Excel files in parallel...')}
          archiveStatus={archiveExcelStatus}
          archiveProgress={archiveExcelProgress}
          onRetryArchive={handleRetryArchiveExcels}
          retryingArchive={retryingArchive}
          retryDisabled={isReadOnly || archiving}
        />
      )}

      {/* 在线多维表归档目录 */}
      {bitableMeta && !isBitablePruned && bitableTableList.length > 0 && (
        <OperationalPanel className="rw-panel">
          <div className="rw-panel-subheader">
            <div>
              <h3>
                <FolderArchive size={15} className="inline mr-1" aria-hidden="true" />
                {tf('在线多维表归档目录（{folder}）', 'Cloud Sheet Archive Folder ({folder})', {
                  folder: bitableMeta.folderName || batch.orderDate,
                })}
              </h3>
              <p>
                {t(
                  '近一季度归档期内可在在线多维表直接查阅（已启用高级权限防误改）；超 90 天后在确认 4 份 Excel 齐备的前提下自动释放多维表额度。',
                  'Directly viewable in cloud sheets within 90 days (protected read-only); after 90 days, sheet quota is released once all 4 Excel files are verified.',
                )}
              </p>
            </div>
            {bitableMeta.baseUrl && (
              <UniversalLink
                to={bitableMeta.baseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rw-secondary-btn"
              >
                <ExternalLink size={13} />
                <span>{t('打开「补货下单归档库」总台账', 'Open Replenishment Archive Ledger')}</span>
              </UniversalLink>
            )}
          </div>
          <div className="rw-bitable-archive-grid">
            {bitableTableList.map((tbl) => (
              <WorkflowBitableLinkChip key={tbl.key} table={tbl} />
            ))}
          </div>
        </OperationalPanel>
      )}

      {/* 置顶：当前 4 份核心交付成品 */}
      <OperationalPanel className="rw-panel">
        <div className="rw-panel-subheader">
          <div>
            <h3>{t('当前 4 份核心交付成品', '4 Core Deliverables')}</h3>
            <p>
              {t(
                '直接下载各环节最新成品用于核对或审批；完成定稿封存后自动切换为无时分后缀的最终版',
                'Download latest outputs for verification or approval; final lock removes timestamp suffixes automatically.',
              )}
            </p>
          </div>
        </div>

        <div className="rw-final-deliverables-grid">
          {deliverableCards.map((card) => {
            const art = card.artifact;
            const isFinal = Boolean(
              art &&
                (art.fileName.includes('_最终决策_') ||
                  (isArchived && coreLatestArtifactIds.has(art.id))),
            );
            return (
              <div
                key={card.key}
                className={`rw-final-card${art ? ' is-ready' : ''}`}
              >
                <div className="rw-final-card-head">
                  <div className="rw-final-card-title-group">
                    <span className="rw-final-card-code font-mono">
                      {card.code}
                    </span>
                    <div>
                      <strong>{card.title}</strong>
                      <span className="rw-final-card-sub">{card.subtitle}</span>
                    </div>
                  </div>
                  {art ? (
                    <span
                      className={isFinal ? 'rw-tag-final' : 'rw-tag-latest'}
                    >
                      {isFinal ? t('定稿', 'Final') : t('最新', 'Latest')}
                    </span>
                  ) : archiveExcelStatus === 'running' ? (
                    <span className="rw-final-card-empty-tag">{t('后台生成中…', 'Generating...')}</span>
                  ) : (
                    <span className="rw-final-card-empty-tag">{t('待生成', 'Pending')}</span>
                  )}
                </div>

                <div
                  className="rw-final-card-name font-mono"
                  title={art?.fileName ?? t('尚未导出或生成', 'Not exported or generated yet')}
                >
                  {art ? art.fileName : t('尚未导出或生成', 'Not exported or generated yet')}
                </div>

                <div className="rw-final-card-foot">
                  <span className="rw-final-card-meta font-mono">
                    {art
                      ? `${formatBytes(art.sizeBytes)} · ${formatDateTimeShort(art.createdAt)}`
                      : t('请先在前置阶段生成', 'Generate in prior stages first')}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="rw-inline-action-btn"
                    disabled={!art || downloadingId === art.id}
                    onClick={() => art && handleDownloadArtifact(art)}
                  >
                    {art && downloadingId === art.id ? (
                      <LoaderCircle size={12} className="animate-spin" />
                    ) : (
                      <Download size={12} />
                    )}
                    <span>{t('下载', 'Download')}</span>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </OperationalPanel>

      {/* 下方：过程快照与上传原件明细 */}
      <OperationalPanel className="rw-panel">
        <div className="rw-panel-subheader">
          <div>
            <h3>
              {tf(
                '全部过程快照与上传原件（{filtered} / {total} 份）',
                'All Process Snapshots & Uploads ({filtered} / {total})',
                { filtered: filteredArtifacts.length, total: sortedArtifacts.length },
              )}
            </h3>
            <p>
              {t(
                '按编号与东八区时分追溯每轮系统导出及业务回传原件，支持从对象存储流式下载',
                'Trace every system export and uploaded workbook with UTC+8 timestamps via object storage.',
              )}
            </p>
          </div>
          <div className="rw-filter-pills" role="group" aria-label={t('产物类型筛选', 'Artifact type filter')}>
            {(
              [
                ['all', tf('全部 ({count})', 'All ({count})', { count: filterCounts.all })],
                ['exports', tf('系统导出 ({count})', 'Exports ({count})', { count: filterCounts.exports })],
                ['uploads', tf('上传原件 ({count})', 'Uploads ({count})', { count: filterCounts.uploads })],
                ['latest_only', tf('仅各阶段最新 ({count})', 'Latest per Stage ({count})', { count: filterCounts.latest_only })],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`rw-filter-pill${
                  listFilter === key ? ' is-active' : ''
                }`}
                onClick={() => setListFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="rw-subtable-scroll">
          <table className="rw-table rw-table--compact">
            <thead>
              <tr>
                <th>{t('所属阶段', 'Stage')}</th>
                <th>{t('文件名', 'File Name')}</th>
                <th className="text-right">{t('大小', 'Size')}</th>
                <th>{t('SHA-256 指纹', 'SHA-256')}</th>
                <th>{t('生成人', 'Created By')}</th>
                <th>{t('生成时间', 'Created At')}</th>
                <th className="text-center">{t('操作', 'Action')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredArtifacts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="rw-table-empty">
                    {sortedArtifacts.length === 0
                      ? t('暂无已落盘产物，请先在前置阶段生成或上传文件', 'No artifacts stored yet. Generate or upload files in earlier stages.')
                      : t('当前筛选条件下暂无产物记录', 'No artifacts match the current filter')}
                  </td>
                </tr>
              ) : (
                filteredArtifacts.map((artifact) => {
                  const isFinalRow =
                    artifact.fileName.includes('_最终决策_') ||
                    (isArchived && coreLatestArtifactIds.has(artifact.id));
                  return (
                    <tr key={artifact.id}>
                      <td>
                        <span className="rw-artifact-stage-pill">
                          {getArtifactStageLabel(artifact.stage, locale)}
                        </span>
                        {isFinalRow ? (
                          <span className="rw-tag-final">{t('定稿', 'Final')}</span>
                        ) : (
                          artifact.isLatest && (
                            <span className="rw-tag-latest">{t('最新', 'Latest')}</span>
                          )
                        )}
                      </td>
                      <td className="font-mono">{artifact.fileName}</td>
                      <td className="text-right font-mono">
                        {formatBytes(artifact.sizeBytes)}
                      </td>
                      <td className="font-mono rw-muted-text">
                        {artifact.sha256 ? artifact.sha256.slice(0, 12) : '—'}
                      </td>
                      <td>{artifact.createdByName || artifact.createdBy || t('系统', 'System')}</td>
                      <td className="font-mono">
                        {formatDateTimeShort(artifact.createdAt)}
                      </td>
                      <td className="text-center">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="rw-inline-action-btn"
                          disabled={downloadingId === artifact.id}
                          onClick={() => handleDownloadArtifact(artifact)}
                        >
                          {downloadingId === artifact.id ? (
                            <LoaderCircle size={12} className="animate-spin" />
                          ) : (
                            <Download size={12} />
                          )}
                          <span>{t('下载', 'Download')}</span>
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </OperationalPanel>
    </div>
  );
});

export default Stage6ArchivePanel;
