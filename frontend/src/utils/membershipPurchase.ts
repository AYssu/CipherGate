import type { MembershipLevel, UserMembership } from '../services/contracts';

export function isPermanentMembership(member: UserMembership, level: MembershipLevel) {
  return member.memberExpiresAt
    ? new Date(member.memberExpiresAt).getFullYear() >= 2099
    : level.level > 1 && level.durationDays === 0;
}

/** Mirrors purchaseLevel on the server; an uncertain previous purchase still uses its original receipt. */
export function membershipPurchaseRestriction(member: UserMembership | null, current: MembershipLevel | undefined,
  target: MembershipLevel | undefined, now = Date.now()): string | null {
  if (!member || !current || !target || target.status !== 1 || target.durationDays == null || target.durationDays < 0)
    return '会员权益暂不可用';
  const permanent = isPermanentMembership(member, current);
  const active = permanent || Boolean(member.memberExpiresAt && new Date(member.memberExpiresAt).getTime() > now);
  if (active && target.level < current.level) return '已享有更高等级';
  if (permanent && target.id === current.id) return '当前会员长期有效';
  if (permanent && target.durationDays > 0) return '已享有永久会员';
  return null;
}

export function membershipQuota(value: number | null | undefined, unit: string) {
  return value == null ? '—' : value === -1 ? '不限' : `${value.toLocaleString('zh-CN')} ${unit}`;
}

export function membershipTraffic(bytes: number | null | undefined) {
  if (bytes == null) return '—';
  if (bytes === -1) return '不限';
  const value = Math.max(0, bytes ?? 0);
  if (value === 0) return '0 B';
  const index = Math.min(4, Math.floor(Math.log(value) / Math.log(1024)));
  return `${(value / 1024 ** index).toLocaleString('zh-CN', { maximumFractionDigits: 2 })} ${['B', 'KB', 'MB', 'GB', 'TB'][index]}`;
}
