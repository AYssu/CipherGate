/** 与服务端 PERMANENT 筛选一致，按应用返回的本地日期判断，不转换时区。 */
export function isPermanentMember(expiry?: string | null) {
  return !!expiry && Number(expiry.slice(0, 4)) >= 2099;
}
