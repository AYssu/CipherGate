import { useEffect, useState } from 'react';
import { Alert, Button, Card, Col, List, Row, Space, Statistic, Table, Tag, Tooltip, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { LoginOutlined, ReloadOutlined, InfoCircleOutlined } from '@ant-design/icons';
import { dashboardApi, type DashboardAccessStats, type DashboardAccessRecord, type DashboardAccessPage } from '../services';

const { Text } = Typography;

function shortIdentity(value: string): string {
  return value.length > 24 ? `${value.slice(0, 18)}…${value.slice(-6)}` : value;
}

function LoginIdentity({ record }: { record: DashboardAccessRecord }) {
  if (record.identityType === 'USER') return <div className="access-login-identity">
    <Text strong>{record.username || '账号信息已不可用'}</Text>
    <Text type="secondary">{record.email || (record.userId ? `用户 ID：${record.userId}` : '历史记录未关联账号')}</Text>
  </div>;
  return <Text>{record.identityType === 'CARD' ? `卡密 ${record.identityId?.replace(/^card_/, '#') || '（历史记录）'}` : '免费访客'}</Text>;
}

const columns: ColumnsType<DashboardAccessRecord> = [
  {
    title: '应用', dataIndex: 'appName', width: 160,
    render: (name: string | undefined, record) => <Space direction="vertical" size={0}>
      <Text>{name || '应用'}</Text><Text type="secondary">ID: {record.appId}</Text>
    </Space>,
  },
  {
    title: '登录类型', dataIndex: 'identityType', width: 110,
    render: (type: DashboardAccessRecord['identityType']) =>
      <Tag color={type === 'CARD' ? 'blue' : type === 'USER' ? 'purple' : 'green'}>
        {type === 'CARD' ? '卡密' : type === 'USER' ? '用户账号' : '免费访客'}
      </Tag>,
  },
  {
    title: '登录账号', key: 'account', width: 265,
    render: (_, record) => <LoginIdentity record={record} />,
  },
  {
    title: '设备摘要', dataIndex: 'deviceHash', width: 155,
    render: (hash: string | undefined) => hash
      ? <Tooltip title={hash}><Text>{hash.slice(0, 12)}…</Text></Tooltip>
      : <Text type="secondary">未记录</Text>,
  },
  { title: '来源 IP', dataIndex: 'clientIp', width: 150, render: (ip?: string) => ip || '-' },
  { title: '登录时间', dataIndex: 'createdAt', width: 180, render: (time: string) => time.replace('T', ' ') },
];

/** 只登录也能记录访问；不把登录后的静默时间猜测成在线时长。 */
export default function LoginAccessPanel({ isMobile, scope }: { isMobile: boolean; scope?: { all?: boolean; appId?: number } }) {
  const [stats, setStats] = useState<DashboardAccessStats | null>(null);
  const [records, setRecords] = useState<DashboardAccessRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let disposed = false;
    let inFlight = false;
    const load = async () => {
      if (inFlight) return;
      inFlight = true;
      setLoading(true);
      try {
        const [statsResponse, recordsResponse] = await Promise.all([
          dashboardApi.getAccessStats(scope), dashboardApi.getRecentAccess(page, size, scope),
        ]);
        if (disposed) return;
        // request 拦截器返回完整的 Result，而不是原始 AxiosResponse。
        const statsResult = statsResponse as unknown as { data: DashboardAccessStats };
        const recordsResult = recordsResponse as unknown as { data: DashboardAccessPage };
        setStats(statsResult.data);
        setRecords(recordsResult.data.records);
        setTotal(recordsResult.data.total);
        setFailed(false);
      } catch {
        if (!disposed) setFailed(true);
      } finally {
        inFlight = false;
        if (!disposed) setLoading(false);
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [scope, page, size, refreshKey]);

  const tiles = [
    { title: '今日活跃卡密', value: stats?.activeCardToday, suffix: '张' },
    { title: '今日免费访客', value: stats?.activeVisitorToday, suffix: '个' },
    { title: '今日活跃设备', value: stats?.activeDeviceToday, suffix: '台' },
    { title: '今日免费登录', value: stats?.freeLoginToday, suffix: '次' },
  ];

  return <Card
    title={<Space><LoginOutlined /><span>登录与访客统计</span><Tooltip trigger={['hover', 'focus', 'click']} title="访客和设备按应用去重。近期活跃不代表实时在线，设备数也不等于人数。"><Button aria-label="查看访问统计说明" size="small" type="text" icon={<InfoCircleOutlined />} /></Tooltip></Space>}
    extra={<Button type="text" aria-label="刷新登录记录" title="刷新登录记录" icon={<ReloadOutlined />} loading={loading}
      onClick={() => setRefreshKey(value => value + 1)} />}
    style={{ marginBottom: isMobile ? 12 : 24 }}
  >
    {failed && <Alert type="error" showIcon message="访问统计加载失败，请稍后刷新；以下已加载的数据可能不是最新。" style={{ marginBottom: 12 }} />}
    <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
      {tiles.map(tile => <Col key={tile.title} xs={12} lg={6}>
        <Statistic title={tile.title} value={tile.value ?? '-'} suffix={tile.suffix} />
      </Col>)}
    </Row>
    {stats && <details className="access-details"><summary>查看详细统计</summary><Space direction="vertical" size={4}>
      <Text>HTTP 用户登录：{(stats.userLoginToday ?? 0).toLocaleString()} 次 / 今日活跃 {(stats.activeUserToday ?? 0).toLocaleString()} 个账号</Text>
      <Text>HTTP 用户活跃：近 7 日 {(stats.activeUser7d ?? 0).toLocaleString()} 个 / 最近 5 分钟 {stats.recentUserCount ?? 0} 个</Text>
      <Text>今日卡密登录：{stats.paidCardLoginToday.toLocaleString()} 次</Text>
      <Text>7 日活跃：{stats.activeCard7d.toLocaleString()} 张卡密 / {stats.activeVisitor7d.toLocaleString()} 个免费访客 / {stats.activeDevice7d.toLocaleString()} 台设备</Text>
      <Text type="secondary">最近 5 分钟登录：{stats.recentCardCount} 张卡密 / {stats.recentVisitorCount} 个免费访客</Text>
    </Space></details>}
    {!!stats?.unidentifiedFreeLogin7d && <Alert type="info" showIcon
      message={`近 7 天有 ${stats.unidentifiedFreeLogin7d} 次历史免费登录未记录设备，保留登录次数，但不能补算独立访客。`}
      style={{ marginBottom: 16 }} />}
    <Text strong style={{ display: 'block', marginBottom: 12 }}>近 7 天成功登录记录</Text>
    {isMobile ? <List dataSource={records} loading={loading} locale={{ emptyText: '近 7 天暂无成功登录记录' }}
      pagination={total > size && { current: page, pageSize: size, total, simple: true, onChange: setPage }}
      renderItem={record => <List.Item style={{ overflowWrap: 'anywhere' }}>
        <div className="access-mobile-record">
          <div className="access-mobile-heading"><strong>{record.appName || `应用 #${record.appId}`}</strong>
            <Tag>{record.identityType === 'USER' ? '用户账号' : record.identityType === 'CARD' ? '卡密' : '免费访客'}</Tag></div>
          <LoginIdentity record={record} />
          <div>{record.clientIp || '—'} · {record.createdAt.replace('T', ' ')}</div>
          <details className="access-details"><summary>身份与设备</summary>
            <div>记录标识：{record.identityId ? <Tooltip title={record.identityId}><Text copyable={{ text: record.identityId }}>{shortIdentity(record.identityId)}</Text></Tooltip> : '未记录'}</div>
            <div>设备摘要：{record.deviceHash || '未记录'}</div>
          </details>
        </div>
      </List.Item>} /> : <Table<DashboardAccessRecord>
      rowKey="id" columns={columns} dataSource={records} loading={loading}
      size={isMobile ? 'small' : 'middle'} scroll={{ x: 1020 }}
      locale={{ emptyText: '近 7 天暂无成功登录记录' }}
      pagination={{
        current: page, pageSize: size, total, showSizeChanger: !isMobile,
        pageSizeOptions: [10, 20, 50], showTotal: count => `共 ${count} 次成功登录`,
        onChange: (nextPage, nextSize) => {
          setPage(nextSize !== size ? 1 : nextPage); setSize(nextSize);
        },
      }}
    />}
  </Card>;
}
