import request from '../utils/request';

export interface DashboardTodayStats {
  cardFirstActivatedToday: number;
  cardLoginToday: number;
  appUserRegisteredToday: number;
  appUserWsLoginToday: number;
  /** 仅 ADMIN / SUPER_ADMIN 有该字段 */
  platformLoginToday?: number;
}

export interface DashboardOverview {
  appCount: number;
  appUserTotal: number;
  licenseTotal: number;
  licenseUnused: number;
  licenseActive: number;
  licenseExpired: number;
  licenseDisabled: number;
  licenseRedeemed: number;
  cardLogin7d: number;
  appUserWsLogin7d: number;
}

export interface DashboardOnlineStats {
  cardOnlineCount: number;
  appUserOnlineCount: number;
}

export interface DashboardTrendPoint {
  date: string;
  appUserRegistered: number;
  cardLogin: number;
  appUserWsLogin: number;
}

export interface DashboardAccessStats {
  userLoginToday: number;
  activeUserToday: number;
  activeUser7d: number;
  recentUserCount: number;
  paidCardLoginToday: number;
  freeLoginToday: number;
  activeCardToday: number;
  activeVisitorToday: number;
  activeDeviceToday: number;
  activeCard7d: number;
  activeVisitor7d: number;
  activeDevice7d: number;
  recentCardCount: number;
  recentVisitorCount: number;
  unidentifiedFreeLogin7d: number;
}

export interface DashboardAccessRecord {
  id: number;
  appId: number;
  appName?: string;
  identityType: 'CARD' | 'VISITOR' | 'USER';
  identityId?: string;
  userId?: number;
  username?: string;
  email?: string;
  deviceHash?: string;
  clientIp?: string;
  createdAt: string;
}

export interface DashboardAccessPage {
  records: DashboardAccessRecord[];
  total: number;
  current: number;
  size: number;
}

export type DashboardScope = { all?: boolean; appId?: number };

export const dashboardApi = {
  getTodayStats: (params?: DashboardScope) =>
    request.get<DashboardTodayStats>('/dashboard/stats/today', { params }),
  getOverview: (params?: DashboardScope) =>
    request.get<DashboardOverview>('/dashboard/overview', { params }),
  getOnline: (params?: DashboardScope) =>
    request.get<DashboardOnlineStats>('/dashboard/online', { params }),
  getAccessStats: (params?: DashboardScope) =>
    request.get<DashboardAccessStats>('/dashboard/access/stats', { params }),
  getRecentAccess: (page = 1, size = 10, scope?: DashboardScope) =>
    request.get<DashboardAccessPage>('/dashboard/access/recent', { params: { page, size, ...scope } }),
  getTrend7d: (params?: DashboardScope) =>
    request.get<DashboardTrendPoint[]>('/dashboard/trend/7d', { params }),
};
