import type { PortalAppInfo } from './types';

// The membership endpoint returns only the id; use a name only for the matching login.
export function rememberApp(app?: PortalAppInfo) {
  if (!app) {
    localStorage.removeItem('portal_app_id');
    localStorage.removeItem('portal_app_name');
    return;
  }
  localStorage.setItem('portal_app_id', String(app.appId));
  localStorage.setItem('portal_app_name', app.appName || '');
}

export function currentAppName(id: number) {
  const storedName = localStorage.getItem('portal_app_id') === String(id) && localStorage.getItem('portal_app_name');
  return storedName || `应用 #${id}`;
}
