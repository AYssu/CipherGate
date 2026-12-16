import { sessionFetch } from './csrf';
import { normalizeResponse, toApiError, ApiError, safeRequestId } from '../services/apiResponse';

/** Small typed adapter for existing session-fetch pages. Never turn failures into empty data. */
export async function sessionApi<T>(url: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try { response = await sessionFetch(url, { ...init, credentials: 'include' }); }
  catch { throw new ApiError('连接中断，操作结果尚未确认，请查询状态后重试', 0); }
  let data: unknown;
  try { data = await response.json(); }
  catch { throw new ApiError('服务器返回异常，请稍后重试', response.status, safeRequestId(response.headers.get('x-request-id'))); }
  if (!response.ok) {
    if (response.status === 403 && data && typeof data === 'object' && 'reason' in data && data.reason === 'EMAIL_BINDING_REQUIRED')
      window.location.replace('/bind-email');
    throw toApiError({ response: { status: response.status, data, headers: { 'x-request-id': response.headers.get('x-request-id') } } });
  }
  return normalizeResponse(data, safeRequestId(response.headers.get('x-request-id'))).data as T;
}
