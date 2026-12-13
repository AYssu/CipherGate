/** 从应用列表进入时只接受正整数 ID。 */
export function applicationScope() {
  const value = new URLSearchParams(window.location.search).get('appId');
  return value && /^\d+$/.test(value) && Number.isSafeInteger(+value) && +value > 0 ? { appId: +value } : {};
}
