import { csrfHeaders } from './csrf';
import { normalizeResponse, shouldExpireSession, responseRequestId, toApiError, getErrorMessage } from '../services/apiResponse';
import axios from 'axios';
import { needsOperationReceipt, prepareOperationReceipt, finishOperationReceipt } from './operationReceipt';
import type { InternalAxiosRequestConfig } from 'axios';
type ReceiptConfig = InternalAxiosRequestConfig & { operationReceipt?: { storageKey: string; key: string } };
import { message } from 'antd';

// 防止 401 弹窗重复弹出
let isRedirectingToLogin = false;
let isRedirectingToEmailBinding = false;

// 创建 axios 实例
const request = axios.create({
  baseURL: '/api',
  timeout: 10000,
  withCredentials: true,
});

// 请求拦截器
request.interceptors.request.use(
  async (config) => {
    for (const [name, value] of Object.entries(await csrfHeaders(config.method, request.getUri(config)))) config.headers.set(name, value);
    if (needsOperationReceipt(config.method, config.url) && !config.headers.has('Idempotency-Key')) {
      const identity = await request.get<unknown, { data: { id: string | number } }>('/user/info');
      if (!identity.data?.id) throw new Error('无法确认当前账号，请刷新后重试');
      const receipt = await prepareOperationReceipt(config.url!, config.data, config.params, identity.data.id);
      (config as ReceiptConfig).operationReceipt = receipt;
      config.headers.set('Idempotency-Key', receipt.key);
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// 响应拦截器
request.interceptors.response.use(
  (response) => {
    // An application response confirms the annotated transaction committed or rolled back.
    if (typeof response.data?.success === 'boolean') finishOperationReceipt((response.config as ReceiptConfig).operationReceipt);
    if (response.config.responseType === 'blob') {
      return response;
    }
    try { return normalizeResponse(response.data, responseRequestId(response.headers)) as unknown as typeof response; }
    catch (error) { message.error(getErrorMessage(error, '请求失败')); return Promise.reject(error); }
  },
  (error) => {
    if (error.response?.status === 403 && error.response?.data?.reason === 'EMAIL_BINDING_REQUIRED') {
      if (window.location.pathname !== '/bind-email' && !isRedirectingToEmailBinding) {
        isRedirectingToEmailBinding = true;
        window.location.replace('/bind-email');
      }
      return Promise.reject(error);
    }
    if ([400, 422].includes(error.response?.status)) finishOperationReceipt((error.config as ReceiptConfig | undefined)?.operationReceipt);
    const failure = toApiError(error);
    if (error.response?.status === 401 && shouldExpireSession(error.config?.url, 'admin')) {
      if (!isRedirectingToLogin) {
        isRedirectingToLogin = true;
        message.warning(getErrorMessage(failure), 2, () => { window.location.href = '/'; });
      }
    } else {
      message.error(getErrorMessage(failure));
    }

    // Preserve structured HTTP error payloads used by import and validation workflows.
    return Promise.reject(error);
  }
);

export default request;