import { axiosForBackend } from '../utils/getAxiosForBackend';
import { getActiveLocale } from '@/i18n';

export type AccountType = 'apaas' | 'lark';

export interface I18nText {
  zh_cn: string;
  en_us?: string;
  ja_jp?: string;
}

export interface DepartmentBasicShape {
  departmentID: string;
  larkDepartmentID?: string;
  openDepartmentID?: string;
  name: I18nText;
}

export interface UserInfo {
  userID?: string;
  larkUserID?: string;
  name: I18nText;
  userType?: '_employee' | '_externalUser' | '_anonymousUser';
  department?: {
    departmentID: string;
    larkDepartmentID: string;
    name: I18nText;
  };
}

export type SearchAvatar = {
  avatar?: {
    image?: {
      large?: string;
    };
  };
};

export interface SearchUsersParams {
  query?: string;
  pageSize?: number;
  searchExternalContact?: boolean;
}

export interface SearchUsersResponse {
  data: {
    userList: Array<UserInfo & { avatar?: string; tenantName?: string }>;
  };
}

export interface BatchGetUsersResponse {
  data: {
    userInfoMap: Record<string, UserInfo & SearchAvatar>;
  };
}

export interface ConvertExternalContactResponse {
  data: {
    userInfo: {
      userID: string;
    };
  };
}

export interface ChatInfo {
  chatID: string;
  openChatID?: string;
  name: I18nText;
  avatar: string;
  isExternal?: boolean;
  userCount?: number;
}

export interface SearchChatsParams {
  query?: string;
  pageSize?: number;
}

export interface SearchChatsResponse {
  data: {
    result: {
      chatResult: {
        items: ChatInfo[];
      };
    };
  };
}

export interface BatchGetChatsResponse {
  data: {
    chatInfoMap: Record<string, ChatInfo>;
  };
}

export type UserProfileData =
  | {
      useLarkCard: false;
      userProfileInfo: {
        name?: string;
        avatar?: string;
        email?: string;
        userStatus: 0 | 1 | 2 | 3 | 4 | 5 | 6;
        userType: '_employee' | '_externalUser';
      };
    }
  | {
      useLarkCard: true;
      larkCardParam: {
        needRedirect?: boolean;
        redirectURL?: string;
        larkAppID: string;
        jsAPITicket: string;
        larkOpenID: string;
        targetLarkOpenID: string;
      };
    };

const DEMO_USERS: Array<UserInfo & { avatar: string; tenantName: string; email: string }> = [
  {
    userID: 'usr_demo_admin',
    larkUserID: 'ou_demo_admin',
    name: { zh_cn: 'Alex Chen (Demo Admin)', en_us: 'Alex Chen' },
    userType: '_employee',
    department: {
      departmentID: 'dept_supply',
      larkDepartmentID: 'od_supply',
      name: { zh_cn: '全球供应链运营部', en_us: 'Global Supply Ops' },
    },
    avatar: '',
    tenantName: 'AetherStep OpsGrid',
    email: 'alex.chen@opsgrid.example',
  },
  {
    userID: 'usr_maya_lin',
    larkUserID: 'ou_maya_lin',
    name: { zh_cn: 'Maya Lin (东南亚运营)', en_us: 'Maya Lin' },
    userType: '_employee',
    department: {
      departmentID: 'dept_sea_ops',
      larkDepartmentID: 'od_sea_ops',
      name: { zh_cn: '东南亚电商计划组', en_us: 'SEA Planning' },
    },
    avatar: '',
    tenantName: 'AetherStep OpsGrid',
    email: 'maya.lin@opsgrid.example',
  },
  {
    userID: 'usr_sam_wong',
    larkUserID: 'ou_sam_wong',
    name: { zh_cn: 'Sam Wong (注塑工厂计划)', en_us: 'Sam Wong' },
    userType: '_employee',
    department: {
      departmentID: 'dept_molding',
      larkDepartmentID: 'od_molding',
      name: { zh_cn: '成型生产排程组', en_us: 'Molding Production' },
    },
    avatar: '',
    tenantName: 'AetherStep OpsGrid',
    email: 'sam.wong@opsgrid.example',
  },
  {
    userID: 'usr_elena_park',
    larkUserID: 'ou_elena_park',
    name: { zh_cn: 'Elena Park (商品主数据)', en_us: 'Elena Park' },
    userType: '_employee',
    department: {
      departmentID: 'dept_mdm',
      larkDepartmentID: 'od_mdm',
      name: { zh_cn: '商品主数据与定位中心', en_us: 'Merchandising MDM' },
    },
    avatar: '',
    tenantName: 'AetherStep OpsGrid',
    email: 'elena.park@opsgrid.example',
  },
];

const DEMO_CHATS: ChatInfo[] = [
  {
    chatID: 'chat_sea_daily',
    openChatID: 'oc_demo_sea_daily_alerts',
    name: { zh_cn: 'AetherStep 四国库销预警群', en_us: 'AetherStep SEA Daily Alerts' },
    avatar: '#2563EB',
    isExternal: false,
    userCount: 18,
  },
  {
    chatID: 'chat_replenish_sync',
    openChatID: 'oc_demo_replenishment_sync',
    name: { zh_cn: 'OpsGrid 补货决策联动群', en_us: 'OpsGrid Replenishment Sync' },
    avatar: '#0EA5E9',
    isExternal: false,
    userCount: 12,
  },
  {
    chatID: 'chat_molding_schedule',
    openChatID: 'oc_demo_molding_schedule',
    name: { zh_cn: '注塑车间排产协调群', en_us: 'Molding Schedule Room' },
    avatar: '#10B981',
    isExternal: false,
    userCount: 9,
  },
  {
    chatID: 'chat_exec_summary',
    openChatID: 'oc_demo_executive_digest',
    name: { zh_cn: '经营指标日报推送群', en_us: 'Executive KPI Digest' },
    avatar: '#6366F1',
    isExternal: false,
    userCount: 6,
  },
];

const PROFILE_COVER_SVG = encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="112" viewBox="0 0 320 112"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#334155"/></linearGradient></defs><rect width="320" height="112" fill="url(#g)"/><circle cx="268" cy="24" r="56" fill="#3b82f6" fill-opacity="0.18"/></svg>',
);

export function getAssetsUrl(_path: string): string {
  return `data:image/svg+xml;charset=utf-8,${PROFILE_COVER_SVG}`;
}

export class UserService {
  constructor(_options?: { getAppId?: () => string }) {}

  async searchUsers(params: SearchUsersParams): Promise<SearchUsersResponse> {
    const query = String(params.query || '').trim().toLowerCase();
    const limit = params.pageSize ?? 50;

    try {
      const { data } = await axiosForBackend.get<{ users?: typeof DEMO_USERS }>(
        '/api/daily-inventory/roles',
      );
      if (Array.isArray(data?.users) && data.users.length > 0) {
        const mapped = data.users.filter((u) => {
          if (!query) return true;
          return (
            String(u.name?.zh_cn || '').toLowerCase().includes(query) ||
            String(u.userID || '').toLowerCase().includes(query)
          );
        });
        return { data: { userList: mapped.slice(0, limit) } };
      }
    } catch {
      // Fallback to built-in demo directory
    }

    const filtered = DEMO_USERS.filter((u) => {
      if (!query) return true;
      return (
        String(u.name.zh_cn || '').toLowerCase().includes(query) ||
        String(u.name.en_us || '').toLowerCase().includes(query) ||
        String(u.userID || '').toLowerCase().includes(query)
      );
    });
    return { data: { userList: filtered.slice(0, limit) } };
  }

  async listUsersByIds(userIds: string[]): Promise<BatchGetUsersResponse> {
    const userInfoMap: Record<string, UserInfo & SearchAvatar> = {};
    for (const id of userIds) {
      const found = DEMO_USERS.find((u) => u.userID === id || u.larkUserID === id);
      if (found) {
        userInfoMap[id] = {
          ...found,
          avatar: { image: { large: found.avatar } },
        };
      } else {
        userInfoMap[id] = {
          userID: id,
          name: { zh_cn: id, en_us: id },
          userType: '_employee',
        };
      }
    }
    return { data: { userInfoMap } };
  }

  async convertExternalContact(externalUserID: string): Promise<ConvertExternalContactResponse> {
    return {
      data: {
        userInfo: {
          userID: externalUserID,
        },
      },
    };
  }
}

export class ChatService {
  constructor(_options?: { getAppId?: () => string }) {}

  async searchChats(params: SearchChatsParams): Promise<SearchChatsResponse> {
    const query = String(params.query || '').trim().toLowerCase();
    const limit = params.pageSize ?? 50;
    const items = DEMO_CHATS.filter((chat) => {
      if (!query) return true;
      return (
        String(chat.name.zh_cn || '').toLowerCase().includes(query) ||
        String(chat.name.en_us || '').toLowerCase().includes(query) ||
        String(chat.openChatID || '').toLowerCase().includes(query)
      );
    }).slice(0, limit);
    return {
      data: {
        result: {
          chatResult: {
            items,
          },
        },
      },
    };
  }

  async listChatsByIds(chatIds: string[]): Promise<BatchGetChatsResponse> {
    const chatInfoMap: Record<string, ChatInfo> = {};
    for (const id of chatIds) {
      const found = DEMO_CHATS.find((c) => c.openChatID === id || c.chatID === id);
      if (found) {
        chatInfoMap[id] = found;
      } else {
        chatInfoMap[id] = {
          chatID: id,
          openChatID: id,
          name: {
            zh_cn: `运营群组 (${id.slice(0, 10)})`,
            en_us: `Ops Group (${id.slice(0, 10)})`,
          },
          avatar: '#3B82F6',
        };
      }
    }
    return { data: { chatInfoMap } };
  }
}

export class UserProfileService {
  constructor(_options?: { getAppId?: () => string }) {}

  async getUserProfile(
    userId: string,
    _accountType: AccountType = 'apaas',
    _signal?: AbortSignal,
  ): Promise<UserProfileData> {
    const found = DEMO_USERS.find((u) => u.userID === userId || u.larkUserID === userId);
    const isEn = getActiveLocale() === 'en';
    const localizedName = found
      ? isEn
        ? found.name.en_us || found.name.zh_cn
        : found.name.zh_cn || found.name.en_us
      : userId;
    return {
      useLarkCard: false,
      userProfileInfo: {
        name: localizedName,
        email: found?.email || `${userId}@opsgrid.example`,
        userStatus: 2,
        userType: '_employee',
      },
    };
  }
}
