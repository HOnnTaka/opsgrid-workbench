function messageText(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (Array.isArray(value)) {
    return value
      .filter((item: unknown): item is string => typeof item === 'string')
      .map((item: string) => item.trim())
      .filter(Boolean)
      .join('；') || undefined;
  }
  return undefined;
}

export function errorMessage(
  error: unknown,
  fallback: string,
  context: 'snapshot' | 'request' = 'snapshot',
): string {
  if (error && typeof error === 'object') {
    const axiosError = error as {
      response?: { status?: number; data?: unknown };
      message?: string;
    };
    const response = axiosError.response;
    if (response) {
      const status: number | undefined = response.status;
      let data: unknown = response.data;
      if (typeof data === 'string') {
        const text: string = data.trim();
        try {
          data = JSON.parse(text);
        } catch {
          if (text && !/<\s*(?:!doctype|html|head|body)\b/iu.test(text)) return text;
          data = undefined;
        }
      }
      if (data && typeof data === 'object') {
        const record: Record<string, unknown> = data as Record<string, unknown>;
        const nestedError: Record<string, unknown> | undefined =
          record.error && typeof record.error === 'object'
            ? record.error as Record<string, unknown>
            : undefined;
        const message: string | undefined = messageText(nestedError?.message)
          || messageText(record.message) || messageText(record.msg);
        if (message) return message;
        const legacyError: string | undefined = messageText(record.error);
        if (legacyError && ![
          'Conflict', 'Bad Request', 'Internal Server Error', 'Unauthorized', 'Forbidden',
        ].includes(legacyError)) return legacyError;
      } else {
        const message: string | undefined = messageText(data);
        if (message) return message;
      }
      if (status === 409 && context === 'snapshot') {
        return '请求发生冲突，请刷新后重试；若仍失败，请查看生成日志。';
      }
      if (status === 403) return '权限不足：只有管理员可执行此操作。';
      if (status === 504 && context === 'snapshot') {
        return '请求超时，暂未确认快照生成结果，请刷新查看最新快照或生成日志。';
      }
    }
    if (axiosError.message && !axiosError.message.startsWith('Request failed with status code')) {
      return axiosError.message;
    }
  }
  return fallback;
}

export function isSnapshotGenerationPending(message: string): boolean {
  return /^快照正在(?:生成|后台计算)/u.test(message);
}
