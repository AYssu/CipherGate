import type { MembershipLevel } from '../services/contracts';
import { membershipQuota, membershipTraffic } from '../utils/membershipPurchase';
import './MembershipBenefits.css';

/** Base entitlements come from the selected level, never inferred from the product title. */
export default function MembershipBenefits({ level }: { level: MembershipLevel }) {
  return <dl className="membership-benefits" aria-label={`${level.levelName}自带权益`}>
    {[
      ['应用额度', membershipQuota(level.appQuota, '个')],
      ['卡密额度', membershipQuota(level.licenseQuota, '张')],
      ['终端用户额度', membershipQuota(level.userRegisterQuota, '位')],
      ['下载流量', membershipTraffic(level.trafficQuota)],
    ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}
