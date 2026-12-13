import { useEffect, useState } from 'react';
import { Alert, Button, Skeleton } from 'antd';
import { Link, useNavigate } from 'react-router-dom';
import { currentAppName } from '../services/currentApp';
import { portalMembershipApi } from '../services/portalMembershipService';
import type { PortalMembershipInfo } from '../services/types';
import { isPermanentMember } from '../../utils/membership';

const statusText = { ACTIVE: '会员有效', EXPIRED: '已到期', TRIAL: '试用期', NONE: '未开通' };

export default function MemberOverview({ children }: { children?: (info: PortalMembershipInfo) => React.ReactNode }) {
  const [info, setInfo] = useState<PortalMembershipInfo>();
  const [now] = useState(() => Date.now());
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const navigate = useNavigate();
  useEffect(() => {
    let active = true;
    portalMembershipApi.getInfo().then(({ data }) => {
      if (!active) return;
      if (data && Object.hasOwn(statusText, data.memberStatus)) setInfo(data);
      else setFailed(true);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [attempt]);

  if (failed) return <Alert type="error" showIcon className="member-error" message="会员信息加载失败"
    action={<Button onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>重新加载</Button>} />;
  if (!info) return <Skeleton active paragraph={{ rows: 2 }} />;
  const expiry = info.memberStatus === 'TRIAL' ? info.trialExpiresAt : info.memberExpiresAt;
  const permanent = info.memberStatus === 'ACTIVE' && isPermanentMember(expiry);
  const days = expiry ? Math.ceil((Date.parse(expiry) - now) / 86400000) : 0;
  const valid = info.memberStatus === 'TRIAL' || info.memberStatus === 'ACTIVE';
  return <>
    <section className="member-overview" aria-label="当前会员状态">
      <div className="member-summary">
        <div className="member-heading"><h2>{currentAppName(info.appId)}</h2><span>{statusText[info.memberStatus]}</span></div>
        <strong>{permanent ? '永久会员' : valid && days > 0 ? `剩余 ${days} 天` : expiry ? expiry.slice(0, 10) : '尚未开通会员'}</strong>
        {expiry && <p>{info.memberStatus === 'TRIAL' ? '试用到期时间' : '会员到期时间'} {expiry.replace('T', ' ').slice(0, 19)}</p>}
      </div>
      <div className="member-links">
        <Button onClick={() => navigate('/portal/recharge')}>充值续费</Button>
        {children ? <Link to="/portal/orders">查看订单记录</Link> : <Link to="/portal/membership">查看会员信息</Link>}
      </div>
    </section>
    {children?.(info)}
  </>;
}
