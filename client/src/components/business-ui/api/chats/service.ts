import {
  ChatService,
  type BatchGetChatsResponse,
  type ChatInfo,
  type SearchChatsParams,
  type SearchChatsResponse,
} from '@/platform-kit/tools/services';
import { resolveAppId } from '@/lib/app-id';

// 平台默认只读 window.appId，本应用未注入该变量，需显式补上解析链
const chatService = new ChatService({ getAppId: resolveAppId });

/**
 * 搜索群组
 */
export async function searchChats(
  params: SearchChatsParams,
): Promise<SearchChatsResponse> {
  return chatService.searchChats(params);
}

/**
 * 批量根据群组 ID 查询群组信息
 */
export async function listChatsByIds(
  chatIds: string[],
): Promise<BatchGetChatsResponse> {
  return chatService.listChatsByIds(chatIds);
}

export type { BatchGetChatsResponse, ChatInfo, SearchChatsParams, SearchChatsResponse };
