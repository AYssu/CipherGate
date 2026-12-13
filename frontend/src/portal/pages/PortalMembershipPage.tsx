import { Card, Typography, Descriptions, Tag } from 'antd';
import MemberOverview from './MemberOverview';

export default function PortalMembershipPage() {
  return (
    <div className="portal-membership">
      <header className="portal-page__header"><Typography.Title level={4} className="portal-page__title">会员信息</Typography.Title></header>
      <MemberOverview>{info => (
        <Card className="portal-panel" title="会员详情">
          <Descriptions column={{ xs: 1, sm: 2 }} size="middle">
            <Descriptions.Item label="应用 ID">{info.appId}</Descriptions.Item>
            <Descriptions.Item label="累计登录">{info.loginCount ?? '—'}</Descriptions.Item>
            <Descriptions.Item label="最近登录">{info.lastLoginAt?.replace('T', ' ').slice(0, 19) || '暂无记录'}</Descriptions.Item>
            {info.trialApplied && <Descriptions.Item label="试用状态">
              {info.trialActive ? <Tag color="processing">试用中</Tag> : <Tag>试用已过期</Tag>}
            </Descriptions.Item>}
            {info.trialExpiresAt && <Descriptions.Item label="试用到期">{info.trialExpiresAt.replace('T', ' ').slice(0, 19)}</Descriptions.Item>}
          </Descriptions>
        </Card>
      )}</MemberOverview>
    </div>
  );
}
