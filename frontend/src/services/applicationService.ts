import type { ApiResponse } from './apiResponse';
import type { JsonObject, PageResult } from './contracts';
export type { JsonValue, JsonObject } from './contracts';
export interface EncryptionPlugin { pluginId: string; pluginName: string; keys: string[]; template: JsonObject }
import request from '../utils/request';

export interface Application {
  id: number;
  ownerId: number;
  ownerName?: string;
  appName: string;
  appKey: string;
  appSecret?: string;
  description?: string;
  /** 终端用户注册允许的邮箱后缀，留空不限 */
  registrationEmailDomains?: string;
  notice?: string;
  updateNotice?: string;
  updateUrl?: string;
  updateFileStorageKey?: string;
  category?: string;
  tags?: string;
  iconUrl?: string;
  businessModel: number;
  status: number;
  encryptionPlugin?: string;
  encryptionConfig?: JsonObject;
  features?: JsonObject;
  trafficLimit?: number;
  trafficUsed?: number;
  currentVersion?: string;
  minVersion?: string;
  /** NONE | PERCENT | HOURS */
  unbindTimeDeductMode?: string;
  unbindTimeDeductValue?: number;
  /** 解绑冷却小时，0=不限 */
  unbindCooldownHours?: number;
  /** 终端用户门户支付功能是否开启 */
  portalPaymentEnabled?: boolean;
  /** 支付成功后跳转地址 */
  portalReturnUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationQuery {
  appName?: string;
  category?: string;
  businessModel?: number;
  status?: number;
  ownerId?: number;
  current?: number;
  size?: number;
}

export interface ApplicationDTO {
  id?: number;
  appName: string;
  description?: string;
  registrationEmailDomains?: string;
  notice?: string;
  updateNotice?: string;
  updateUrl?: string;
  updateFileStorageKey?: string;
  category?: string;
  tags?: string;
  iconUrl?: string;
  businessModel: number;
  status?: number;
  encryptionPlugin?: string;
  encryptionConfig?: JsonObject;
  features?: JsonObject;
  trafficLimit?: number;
  currentVersion?: string;
  minVersion?: string;
  /** NONE | PERCENT | HOURS */
  unbindTimeDeductMode?: string;
  unbindTimeDeductValue?: number;
  /** 解绑冷却小时，0=不限 */
  unbindCooldownHours?: number;
}

/**
 * 获取应用列表
 */
export const getApplicationList = (params: ApplicationQuery) => {
  return request.get<unknown, ApiResponse<PageResult<Application>>>('/applications', { params });
};

/** Selectors require a complete result; a failed or repeated page must never look like a complete list. */
export function createApplicationOptionsLoader(
  fetchPage: (params: ApplicationQuery) => Promise<ApiResponse<PageResult<Application>>>,
) {
  return async (params: ApplicationQuery = {}): Promise<ApiResponse<PageResult<Application>>> => {
    const records = new Map<number, Application>();
    let firstResponse: ApiResponse<PageResult<Application>> | undefined;
    let expectedTotal: number | undefined;
    let totalWasPresent: boolean | undefined;
    for (let current = 1; current <= 10_000; current++) {
      const response = await fetchPage({ ...params, current, size: 100 });
      const page = response?.data;
      if (!response?.success || ![0, 200].includes(response.code) || !page || !Array.isArray(page.records)) {
        throw new Error('应用列表读取不完整，请重试');
      }
      if (page.current !== undefined && page.current !== current) throw new Error('应用列表页码不一致，请刷新后重试');
      const size = page.size ?? 100;
      if (!Number.isSafeInteger(size) || size <= 0 || size > 100 || page.records.length > size) {
        throw new Error('应用列表分页信息无效，请重试');
      }
      const hasTotal = page.total !== undefined;
      if (hasTotal && (!Number.isSafeInteger(page.total) || page.total < 0)) throw new Error('应用总数无效，请重试');
      if (totalWasPresent !== undefined && totalWasPresent !== hasTotal) throw new Error('应用列表分页信息变化，请重新加载');
      if (expectedTotal !== undefined && page.total !== expectedTotal) throw new Error('应用列表已变化，请重新加载');
      totalWasPresent = hasTotal;
      if (hasTotal) expectedTotal = page.total;
      firstResponse ??= response;
      const previousCount = records.size;
      for (const app of page.records) {
        if (!app || !Number.isSafeInteger(app.id) || app.id <= 0 || typeof app.appName !== 'string' || !app.appName.trim()) {
          throw new Error('应用信息不完整，请重试');
        }
        records.set(app.id, app);
      }
      if (expectedTotal !== undefined && records.size > expectedTotal) throw new Error('应用总数与列表不一致，请重试');
      const complete = expectedTotal !== undefined ? records.size === expectedTotal : page.records.length < size;
      if (complete) {
        const all = [...records.values()];
        return { ...firstResponse, data: { ...firstResponse.data, records: all, total: all.length, current: 1, size: all.length } };
      }
      if (records.size === previousCount) throw new Error('应用列表未能继续加载，请刷新后重试');
    }
    throw new Error('应用列表超过加载上限，请缩小筛选范围');
  };
}

export const getAllApplicationOptions = createApplicationOptionsLoader(getApplicationList);

/**
 * 获取应用详情
 */
export const getApplicationById = (id: number) => {
  return request.get<unknown, ApiResponse<Application>>(`/applications/${id}`);
};

/**
 * 创建应用
 */
export const createApplication = (data: ApplicationDTO) => {
  return request.post<unknown, ApiResponse<Application>>('/applications', data);
};

/**
 * 更新应用
 */
export const updateApplication = (id: number, data: ApplicationDTO) => {
  return request.put<unknown, ApiResponse<Application>>(`/applications/${id}`, data);
};

/** 仅更新应用部分字段 */
export const patchApplication = (id: number, data: Partial<ApplicationDTO>) => {
  return request.put<unknown, ApiResponse<Application>>(`/applications/${id}`, data);
};

/**
 * 删除应用
 */
export const deleteApplication = (id: number) => {
  return request.delete<unknown, ApiResponse<string>>(`/applications/${id}`);
};

/**
 * 生成应用密钥
 */
export const generateAppKeys = () => {
  return request.post<unknown, ApiResponse<{ appKey: string; appSecret: string }>>('/applications/generate-keys');
};

/**
 * 重置应用密钥
 */
export const resetAppKeys = (id: number) => {
  return request.post<unknown, ApiResponse<{ appKey: string; appSecret: string }>>(`/applications/${id}/reset-keys`);
};

/**
 * 生成加密密钥对
 */
export const generateEncryptionKeys = (pluginId: string) => {
  return request.post<unknown, ApiResponse<JsonObject>>('/applications/generate-encryption-keys', null, {
    params: { pluginId }
  });
};

/**
 * 更新应用状态
 */
export const updateApplicationStatus = (id: number, status: number) => {
  return request.put<unknown, ApiResponse<string>>(`/applications/${id}/status`, null, {
    params: { status }
  });
};

/**
 * 获取应用统计信息
 */
export const getApplicationStats = (id: number) => {
  return request.get<unknown, ApiResponse<Record<string, number>>>(`/applications/${id}/stats`);
};

export const getEncryptionConfig = (id: number) => {
  return request.get<unknown, ApiResponse<JsonObject>>(`/applications/${id}/encryption-config`);
};

export const updateEncryptionConfig = (id: number, encryptionConfig: JsonObject) => {
  return request.put<unknown, ApiResponse<string>>(`/applications/${id}/encryption-config`, encryptionConfig);
};

export const getEncryptionTemplate = (pluginId?: string) => {
  return request.get<unknown, ApiResponse<JsonObject>>('/applications/encryption-template', { params: { pluginId } });
};

export const listEncryptionPlugins = () => {
  return request.get<unknown, ApiResponse<EncryptionPlugin[]>>('/applications/encryption-plugins');
};

/** 上传应用更新包到 MinIO（multipart，字段名 file） */
export const uploadApplicationUpdatePackage = (id: number, formData: FormData, onProgress?: (percent: number) => void) => {
  // 更新包最大 512MB，上传不能沿用普通接口的 10 秒超时。
  return request.post<unknown, ApiResponse<Application>>(`/applications/${id}/update-package`, formData, {
    timeout: 30 * 60 * 1000,
    onUploadProgress: (event) => {
      if (event.total) onProgress?.(Math.min(100, Math.round(event.loaded * 100 / event.total)));
    },
  });
};

export const deleteApplicationUpdatePackage = (id: number) =>
  request.delete<unknown, ApiResponse<void>>(`/applications/${id}/update-package`);
