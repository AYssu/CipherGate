import { Button, Descriptions, Drawer, Tag, Typography } from 'antd';
import type { AppUser } from '../services/appUserService';
import { isPermanentMember } from '../utils/membership';

const { Text } = Typography;
const time = (s?: string) => s?.replace('T', ' ').slice(0, 19) || '—';
function duration(sec?: number) {
  if (sec == null || sec < 0) return '—';
  const minutes = Math.floor(sec / 60);
  if (minutes >= 60) return `${Math.floor(minutes / 60)}时${minutes % 60}分`;
  return minutes ? `${minutes}分${sec % 60}秒` : `${sec}秒`;
}

export function MemberLabel({ user }: { user: AppUser }) {
  const expiry = user.memberExpiresAt;
  if (!expiry) return <span className="user-muted">未开通</span>;
  if (isPermanentMember(expiry)) return <span className="user-permanent">永久</span>;
  return <span className={user.memberActive ? 'user-active' : 'user-expired'}>{user.memberActive ? '有效' : '已到期'}
    <small title={time(expiry)}>{expiry.slice(0, 10)}</small></span>;
}

export function OnlineLabel({ user }: { user: AppUser }) {
  const online = user.online ?? (user.wsOnline || user.httpOnline);
  return <span className={`user-presence${online ? ' online' : ''}`}>{user.wsOnline ? '在线' : user.httpOnline ? '近期在线' : online ? '在线' : '离线'}</span>;
}

export function UserSummary({ user, close, devices }: {
  user?: AppUser; close: () => void; devices: (id: number, name: string) => void;
}) {
  return <Drawer title="用户详情" open={!!user} onClose={close} width="min(100vw, 480px)" className="list-detail">
    {user && <>
      <Descriptions column={1} size="small" title="账号信息" items={[
        { label: '用户名', children: <Text copyable>{user.username}</Text> },
        { label: '所属应用', children: user.appName || `应用 ${user.appId}` },
        { label: '账号状态', children: user.isBanned ? <Tag color="error">已封禁</Tag> : '正常' },
        { label: '昵称', children: user.nickname || '—' },
        { label: '邮箱', children: user.email ? <Text copyable>{user.email}</Text> : '—' },
        { label: '手机号', children: user.phone || '—' },
        { label: '创建来源', children: user.creatorType === 'AGENT' ? user.agentDisplayName || '代理创建' : '自己创建' },
        { label: '创建时间', children: time(user.createdAt) },
        { label: '会员状态', children: <MemberLabel user={user} /> },
        { label: '到期时间', children: time(user.memberExpiresAt) },
        { label: '试用', children: !user.trialApplied ? '未申请' : `${user.trialActive ? '有效' : '已到期'} ${time(user.trialExpiresAt)}` },
      ]} />
      <Descriptions column={1} size="small" title="登录与设备" items={[
        { label: '在线状态', children: user.wsOnline ? `实时在线（${user.wsSessionCount || 1} 个连接）` : user.httpOnline ? '近 5 分钟登录过' : <OnlineLabel user={user}/> },
        { label: '本次在线', children: user.wsOnline ? duration(user.wsOnlineSeconds) : '—' },
        { label: '今日在线', children: duration(user.wsTodayOnlineSeconds) },
        { label: '登录次数', children: user.loginCount ?? 0 },
        { label: '最近登录', children: time(user.lastLoginAt) },
        { label: '登录 IP', children: user.lastLoginIp ? <Text copyable>{user.lastLoginIp}</Text> : '—' },
        { label: 'IP 区域', children: user.lastLoginIpRegion || '—' },
        { label: '最近设备', children: user.lastDeviceId ? <Text copyable>{user.lastDeviceId}</Text> : '—' },
        { label: '绑定设备', children: <Button type="link" size="small" onClick={() => { close(); devices(user.id, user.username); }}>查看设备（{user.bindingCount ?? 0}）</Button> },
      ]} />
    </>}
  </Drawer>;
}
