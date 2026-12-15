import { tdStatic, tfStatic, tStatic } from '@/i18n';
import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import { MAINTENANCE_SYNCHRONOUS_DOMAINS, MAINTENANCE_TERMINAL_STAGES, type MaintenanceDomain, type MaintenanceReceipt, type MaintenanceRequest } from '@shared/maintenance-batch';

export const MAINTENANCE_PROGRESS_EVENT = 'inventory-maintenance-progress';
export const MAINTENANCE_SAVED_EVENT = 'inventory-maintenance-saved';
const storageKey = 'inventory-maintenance-batches-v1';
type PendingBatch = {
  requestId: string;
  domain: MaintenanceDomain;
  signature: string;
  completed?: boolean;
  registered?: boolean;
  readbackPending?: boolean;
  input?: MaintenanceInput;
};
const inflight = new Map<string, Promise<MaintenanceReceipt>>();
export type MaintenanceInput = MaintenanceRequest extends infer Request ? Request extends MaintenanceRequest ? Omit<Request, 'requestId'> : never : never;

function readPending(): PendingBatch[] {
  try { return JSON.parse(localStorage.getItem(storageKey) || '[]') as PendingBatch[]; } catch { return []; }
}

function remember(batch: PendingBatch): void {
  const batches = readPending().filter((item) => item.requestId !== batch.requestId);
  try { localStorage.setItem(storageKey, JSON.stringify([...batches, batch].slice(-50))); } catch { return; }
}

export function pendingMaintenance(domain: MaintenanceDomain): string[] {
  // 当前页面由保存调用跟踪执行，刷新后根据持久化的原请求 ID 恢复进度。
  return readPending().filter((item) => item.domain === domain && !item.completed && item.registered !== false
    && !inflight.has(item.requestId)).map((item) => item.requestId);
}

export function isMaintenanceBatchInFlight(requestId: string): boolean {
  return inflight.has(requestId);
}

export function markPendingUnregistered(requestId: string): void {
  const batch = readPending().find((item) => item.requestId === requestId);
  if (batch) remember({ ...batch, registered: false });
}

export function markPendingCompleted(requestId: string): void {
  const batch = readPending().find((item) => item.requestId === requestId);
  if (batch) remember({ ...batch, completed: true });
}

export function completeMaintenanceReadback(requestId: string): void {
  const batch = readPending().find((item) => item.requestId === requestId);
  if (batch) remember({ ...batch, completed: true, readbackPending: false });
}

export function announce(payload: unknown): MaintenanceReceipt {
  if (!isMaintenanceReceipt(payload)) {
    // 全局异常信封被误当回执：抛错让页面显示失败原因，而不是把对象塞进渲染树。
    const message = envelopeMessage(payload);
    throw new Error((message ? tdStatic(message) : '') || tStatic('维护批次回执格式无效，请刷新页面后重试。', 'Invalid maintenance batch receipt format. Please refresh the page and retry.'));
  }
  const receipt = normalizeReceipt(payload);
  const batch = readPending().find((item) => item.requestId === receipt.requestId);
  if (batch && batch.registered !== true) remember({ ...batch, registered: true });
  // 放弃批次属于终态，必须停止轮询，否则刷新后仍会反复弹同一失败提示。
  if (receipt.stage === 'discarded') {
    completeMaintenanceReadback(receipt.requestId);
  } else if (isVerifiedMaintenanceReceipt(receipt)) {
    markPendingCompleted(receipt.requestId);
  }
  if (typeof window === 'undefined') return receipt;
  window.dispatchEvent(new CustomEvent(MAINTENANCE_PROGRESS_EVENT, { detail: receipt }));
  if (isVerifiedMaintenanceReceipt(receipt)) window.dispatchEvent(new CustomEvent(MAINTENANCE_SAVED_EVENT, { detail: receipt }));
  return receipt;
}

/** 接口异常时可能返回全局异常信封，缺 requestId/stage 的载荷不能当作回执广播。 */
export function isMaintenanceReceipt(value: unknown): value is MaintenanceReceipt {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as { requestId?: unknown; stage?: unknown; domain?: unknown };
  return typeof candidate.requestId === 'string' && typeof candidate.stage === 'string' && typeof candidate.domain === 'string';
}

export function isVerifiedMaintenanceReceipt(receipt: MaintenanceReceipt): boolean {
  if (receipt.stage !== 'synced' || receipt.databaseCommitted !== true || receipt.blocksSnapshot) return false;
  // 历史计算配置按同步终态恢复，然后在保存入口按记录 ID 核验数据库回读。
  if (receipt.domain === 'calculation-config') return true;
  return Number.isInteger(receipt.total) && receipt.total >= 0 &&
    receipt.written === receipt.total && receipt.verified === receipt.total;
}

/** 服务端异常可能把结构体塞进 error；出口统一转成可展示文本，任何订阅者都不会拿到对象。 */
export function receiptErrorText(value: unknown): string {
  if (typeof value === 'string') return tdStatic(value);
  if (value && typeof value === 'object') {
    const message = (value as { message?: unknown }).message;
    if (typeof message === 'string' && message) return tdStatic(message);
  }
  return value ? tStatic('批次失败，原因未知', 'Batch failed for an unknown reason') : '';
}

function normalizeReceipt(receipt: MaintenanceReceipt): MaintenanceReceipt {
  return { ...receipt, error: receiptErrorText(receipt.error) || null };
}

/** 从全局异常信封 {error:{code,message,details,timestamp}} 中取出可展示的失败原因。 */
function envelopeMessage(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null;
  const nested = (value as { error?: unknown }).error;
  if (nested && typeof nested === 'object') {
    const message = (nested as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  const message = (value as { message?: unknown }).message;
  return typeof message === 'string' && message ? message : null;
}

export async function queryMaintenanceBatch(requestId: string): Promise<MaintenanceReceipt> {
  const response = await axiosForBackend.get<MaintenanceReceipt>(`/api/daily-inventory/maintenance-batches/${encodeURIComponent(requestId)}`);
  if (!isMaintenanceReceipt(response.data)) throw new Error(tStatic('维护批次回执格式无效，请刷新页面后重试。', 'Invalid maintenance batch receipt format. Please refresh the page and retry.'));
  return normalizeReceipt(response.data);
}

const POLL_BACKOFF_MS = [150, 300, 550, 1000] as const;

export async function waitMaintenanceBatch(
  requestId: string,
  timeoutMs = 180000,
  complete: (receipt: MaintenanceReceipt) => MaintenanceReceipt = announce,
): Promise<MaintenanceReceipt> {
  const deadline = Date.now() + timeoutMs;
  let attempt = 0;
  while (Date.now() < deadline) {
    const receipt = await queryMaintenanceBatch(requestId);
    if (isVerifiedMaintenanceReceipt(receipt)) return complete(receipt);
    announce(receipt);
    if (MAINTENANCE_TERMINAL_STAGES.includes(receipt.stage)) {
      throw new Error(
        tfStatic('{reason}（草稿已保留，可直接重试）', '{reason} (draft preserved; you can retry directly)', {
          reason: (receipt.error ? tdStatic(receipt.error) : '') || tStatic('维护保存未完成', 'Maintenance save did not complete'),
        }),
      );
    }
    const waitMs = POLL_BACKOFF_MS[Math.min(attempt, POLL_BACKOFF_MS.length - 1)];
    attempt += 1;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  throw new Error(tStatic('保存仍在后台处理中，可稍后刷新查看进度，请勿重复提交。', 'Save is still processing in the background. Please refresh later to check progress and do not resubmit.'));
}

export async function retryMaintenanceBatch(requestId: string, reconcile = false): Promise<MaintenanceReceipt> {
  await axiosForBackend.post(`/api/daily-inventory/maintenance-batches/${encodeURIComponent(requestId)}/${reconcile ? 'reconcile' : 'retry'}`);
  return waitMaintenanceBatch(requestId);
}

/** 放弃一条未写入数据库的终态批次，停止轮询与快照阻塞；不做乐观更新，失败向上抛出。 */
export async function discardMaintenanceBatch(requestId: string): Promise<MaintenanceReceipt> {
  const response = await axiosForBackend.post<MaintenanceReceipt>(`/api/daily-inventory/maintenance-batches/${encodeURIComponent(requestId)}/discard`);
  return announce(response.data);
}

export function saveMaintenanceBatch(input: MaintenanceInput, onRequestId?: (id: string) => void): Promise<MaintenanceReceipt> {
  if (MAINTENANCE_SYNCHRONOUS_DOMAINS.includes(input.domain)) return saveSynchronousBatch(input, onRequestId);
  const signature = JSON.stringify(input);
  const previous = readPending().find((item) => !item.completed && item.signature === signature && item.domain === input.domain);
  const requestId = previous?.requestId || crypto.randomUUID();
  const running = inflight.get(requestId);
  if (running) return running;
  remember({ requestId, domain: input.domain, signature, registered: previous?.registered ?? false });
  const task = (async () => {
    let receipt: MaintenanceReceipt;
    if (!previous || previous.registered === false) {
      const response = await axiosForBackend.post<MaintenanceReceipt>('/api/daily-inventory/maintenance-batches', { ...input, requestId });
      receipt = announce(response.data);
    } else {
      try { receipt = announce(await queryMaintenanceBatch(requestId)); }
      catch (error) {
        if ((error as { response?: { status?: number } }).response?.status !== 404) throw error;
        markPendingUnregistered(requestId);
        const response = await axiosForBackend.post<MaintenanceReceipt>('/api/daily-inventory/maintenance-batches', { ...input, requestId });
        receipt = announce(response.data);
      }
    }
    if (isVerifiedMaintenanceReceipt(receipt)) return receipt;
    if (previous && receipt.stage !== 'synced' && MAINTENANCE_TERMINAL_STAGES.includes(receipt.stage)) return retryMaintenanceBatch(requestId);
    if (MAINTENANCE_TERMINAL_STAGES.includes(receipt.stage)) {
      throw new Error(
        tfStatic('{reason}（草稿已保留，可直接重试）', '{reason} (draft preserved; you can retry directly)', {
          reason: (receipt.error ? tdStatic(receipt.error) : '') || tStatic('维护保存未完成', 'Maintenance save did not complete'),
        }),
      );
    }
    return waitMaintenanceBatch(requestId);
  })().finally(() => inflight.delete(requestId));
  inflight.set(requestId, task);
  return task;
}

function synchronousSignature(input: MaintenanceInput, includeBaseline = false): string {
  if (input.domain !== 'allocation') return JSON.stringify(input);
  return JSON.stringify({ domain: input.domain, remark: input.remark || '', updates: input.updates.map((item) => ({
    country: item.country, spu: item.spu, color: item.color, confirmedRatio: item.confirmedRatio, remark: item.remark || '',
    ...(includeBaseline ? { expectedVersion: item.expectedVersion, oldConfirmedRatio: item.oldConfirmedRatio } : {}),
  })).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))) });
}

function originalSynchronousInput(batch: PendingBatch): MaintenanceInput | null {
  try {
    const input = batch.input || JSON.parse(batch.signature) as MaintenanceInput;
    return input.domain === batch.domain && MAINTENANCE_SYNCHRONOUS_DOMAINS.includes(input.domain) && Array.isArray(input.updates) ? input : null;
  } catch { return null; }
}

function acceptSynchronousReceipt(payload: unknown, requestId: string, domain: MaintenanceDomain): MaintenanceReceipt {
  if (!isMaintenanceReceipt(payload)) {
    const message = envelopeMessage(payload);
    throw new Error((message ? tdStatic(message) : '') || tStatic('维护批次回执格式无效，草稿已保留，请重试原请求。', 'Invalid maintenance batch receipt format. Draft preserved; please retry the original request.'));
  }
  const minimumTotal = domain === 'allocation' ? 1 : 0;
  if (payload.requestId !== requestId || payload.domain !== domain || !isVerifiedMaintenanceReceipt(payload) || payload.total < minimumTotal) {
    throw new Error(receiptErrorText(payload.error) || tStatic('数据库和多维表尚未全部保存完成，草稿已保留，请重试原请求。', 'Database and Bitable sync did not fully finish. Draft preserved; please retry the original request.'));
  }
  return announce(payload);
}

function watchSynchronousProgress(requestId: string, domain: MaintenanceDomain): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  const poll = async () => {
    try {
      const receipt = await queryMaintenanceBatch(requestId);
      if (stopped || receipt.requestId !== requestId || receipt.domain !== domain) return;
      if (MAINTENANCE_TERMINAL_STAGES.includes(receipt.stage)) return;
      announce(receipt);
    } catch {
      return;
    } finally {
      if (!stopped) timer = setTimeout(poll, 2500);
    }
  };
  timer = setTimeout(poll, 2500);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

function saveSynchronousBatch(input: MaintenanceInput, onRequestId?: (id: string) => void): Promise<MaintenanceReceipt> {
  const signature = synchronousSignature(input);
  const previous = readPending().find((item) => {
    if (item.domain !== input.domain || (item.completed && !item.readbackPending)) return false;
    const original = originalSynchronousInput(item);
    const includeBaseline = (item.completed || item.registered || inflight.has(item.requestId)) && original?.domain === 'allocation'
      && original.updates.some((update) => update.expectedVersion !== undefined);
    return original && synchronousSignature(original, includeBaseline) === synchronousSignature(input, includeBaseline);
  });
  const requestId = previous?.requestId || crypto.randomUUID();
  onRequestId?.(requestId);
  const running = inflight.get(requestId);
  if (running) return running;
  // 恢复时保留首次提交的版本与原值，防止响应丢失后变成另一份批次内容。
  const original = previous && originalSynchronousInput(previous) || input;
  remember({
    requestId, domain: input.domain, signature, input: original,
    registered: input.domain === 'allocation' ? false : undefined,
    readbackPending: input.domain === 'allocation',
  });
  const stopProgress = input.domain === 'allocation' ? undefined : watchSynchronousProgress(requestId, input.domain);
  const task = (async () => {
    try {
      const { data: receipt } = await axiosForBackend.post<MaintenanceReceipt>('/api/daily-inventory/maintenance-batches',
        { ...original, requestId }, { timeout: 180000 });
      if (isMaintenanceReceipt(receipt) && receipt.requestId === requestId && receipt.domain === input.domain && receipt.stage === 'outbox_pending') {
        announce(receipt);
        stopProgress?.();
        return waitMaintenanceBatch(requestId, 600000, (result) => acceptSynchronousReceipt(result, requestId, input.domain));
      }
      return acceptSynchronousReceipt(receipt, requestId, input.domain);
    } catch (error) {
      const requestError = error as { code?: string; response?: { status?: number; data?: { error?: { message?: string; details?: string }; message?: string; receipt?: MaintenanceReceipt } } };
      const response = requestError.response?.data;
      // 全局异常过滤器把结构化异常放在 details 中；失败回执用于保留管理员核对入口，无需查询进度。
      let failure = response?.receipt;
      if (!failure && response?.error?.details) {
        try { failure = (JSON.parse(response.error.details) as { receipt?: MaintenanceReceipt }).receipt; } catch { /* 非结构化错误只显示原始提示。 */ }
      }
      const failed = failure?.requestId === requestId && failure.domain === input.domain && failure.stage !== 'synced' && MAINTENANCE_TERMINAL_STAGES.includes(failure.stage);
      if (failed) announce(failure);
      // 请求响应丢失后继续等同一批次，让目标页能在定位提交完成后接着保存目标。
      if (input.domain !== 'allocation' && !failed && (['ECONNABORTED', 'ETIMEDOUT', 'ERR_NETWORK', 'ECONNRESET'].includes(requestError.code || '') ||
        [502, 503, 504].includes(requestError.response?.status || 0))) {
          stopProgress?.();
        return waitMaintenanceBatch(requestId, 600000, (receipt) => acceptSynchronousReceipt(receipt, requestId, input.domain));
      }
      const rawMessage = response?.error?.message || response?.message || (error as Error).message;
      throw new Error((rawMessage ? tdStatic(rawMessage) : '') || tStatic('保存结果暂未确认，草稿已保留，请重试原请求。', 'Save result not yet confirmed. Draft preserved; please retry the original request.'));
    }
  })().finally(() => {
    stopProgress?.();
    inflight.delete(requestId);
  });
  inflight.set(requestId, task);
  return task;
}
