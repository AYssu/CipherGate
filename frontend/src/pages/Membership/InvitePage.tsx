import type { InviteStats, InviteRecord } from '../../services/contracts';
import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { getErrorMessage } from '../../services/apiResponse';
import { Card, Typography, Table, Button, Input, message, Space, Statistic, Row, Col, Grid, Tag, Alert, Progress } from 'antd';
import { CopyOutlined, CheckCircleOutlined } from '@ant-design/icons';
import { inviteApi } from '../../services/inviteService';

const { Text } = Typography;

const InvitePage: React.FC = () => {
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;
  const [stats, setStats] = React.useState<InviteStats>({});
  const [records, setRecords] = React.useState<InviteRecord[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [searchParams] = useSearchParams();
  const initialCode = searchParams.get('code') || '';
  const [bindCode, setBindCode] = React.useState(() => /^[A-Za-z0-9_-]{1,64}$/.test(initialCode) ? initialCode : '');
  const [binding, setBinding] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(20);
  const [total, setTotal] = React.useState(0);
  const [recordError, setRecordError] = React.useState('');
  const [statsError, setStatsError] = React.useState('');
  const [statsLoading, setStatsLoading] = React.useState(true);
  const [statsReady, setStatsReady] = React.useState(false);
  const [bindError, setBindError] = React.useState('');
  const statsRequest = React.useRef(0);
  const recordsRequest = React.useRef(0);
  const bindPending = React.useRef(false);
  const [boundThisVisit, setBoundThisVisit] = React.useState(false);


  const fetchStats = async () => {
    const request = ++statsRequest.current;
    setStatsLoading(true); setStatsError('');
    try {
      const res = await inviteApi.getInviteStats();
      if (request !== statsRequest.current) return;
      if (!res.success || !res.data || typeof res.data.enabled !== 'boolean') throw new Error('邀请配置读取不完整');
      setStats(res.data); setStatsReady(true);
    } catch (error) { if (request === statsRequest.current) { setStatsReady(false); setStatsError(getErrorMessage(error, '邀请信息加载失败')); } }
    finally { if (request === statsRequest.current) setStatsLoading(false); }
  };

  const fetchRecords = React.useCallback(async () => {
    const request = ++recordsRequest.current;
    setLoading(true); setRecordError('');
    try {
      const res = await inviteApi.getInviteRecords(page, pageSize);
      if (request !== recordsRequest.current) return;
      if (!res.success || !res.data) throw new Error('邀请记录读取失败');
      setRecords(res.data.records); setTotal(res.data.total);
    } catch (error) { if (request === recordsRequest.current) setRecordError(getErrorMessage(error, '邀请记录加载失败，请重试')); }
    finally { if (request === recordsRequest.current) setLoading(false); }
  }, [page, pageSize]);

  React.useEffect(() => {
    const statsRef = statsRequest, recordRef = recordsRequest;
    void fetchStats();
    return () => { statsRef.current++; recordRef.current++; };
  }, []);
  React.useEffect(() => { void fetchRecords(); }, [fetchRecords]);

  const copyInviteCode = async () => {
    if (!statsReady || !stats.enabled || !stats.inviteCode) return;
    const address = new URL('/user/invite', window.location.origin);
    address.searchParams.set('code', stats.inviteCode);
    const text = `邀请码：${stats.inviteCode}\n填写入口：${address.toString()}\n请先登录 CipherGate，再在邀请页面核对并确认填写邀请码。打开链接或注册不会自动绑定。`;
    try { await navigator.clipboard.writeText(text); message.success('邀请码和填写说明已复制'); }
    catch { message.warning('复制失败，请长按或选择邀请码手动复制'); }
  };

  const handleBind = async () => {
    if (bindPending.current || !statsReady || statsLoading || !stats.enabled || stats.invitedBy || boundThisVisit) return;
    const code = bindCode.trim();
    if (!code) { message.warning('请输入邀请码'); return; }
    bindPending.current = true; setBinding(true); setBindError('');
    try {
      const res = await inviteApi.bindInviteCode(code);
      if (!res.success) throw new Error(res.message || '邀请码绑定失败');
      setBoundThisVisit(true); setBindCode('');
      message.success('邀请码已绑定，请在邀请记录中核对奖励结果');
      await fetchStats();
    } catch (error) { setBindError(getErrorMessage(error, '绑定失败，已保留邀请码，请重试')); }
    finally { bindPending.current = false; setBinding(false); }
  };

  const inviteProgress = stats.maxInviteCount ? Math.min(100, ((stats.inviteCount ?? 0) / stats.maxInviteCount) * 100) : 0;

  const columns = [
    {
      title: '被邀请人',
      dataIndex: 'inviteeId',
      key: 'inviteeId',
      render: (v: number) => <Text>用户#{v}</Text>
    },
    {
      title: '奖励',
      dataIndex: 'rewardAmount',
      key: 'rewardAmount',
      render: (v: number) => <Text type="success" strong>+¥{(v / 100).toFixed(2)}</Text>
    },
    {
      title: '状态',
      dataIndex: 'rewardGranted',
      key: 'granted',
      render: (v: boolean) => v ? <Tag color="success">已发放</Tag> : <Tag color="processing">待发放</Tag>
    },
    {
      title: '时间',
      dataIndex: 'createdAt',
      key: 'time',
      render: (v: string) => v ? new Date(v).toLocaleDateString('zh-CN') : '-'
    },
  ];

  return (
    <div className="workspace-account">
      {statsError && <h1 className="cg-page-heading">邀请有奖</h1>}
      <Space direction="vertical" size={16} style={{ width: '100%' }}>
        {statsError && <Alert type="error" showIcon message={statsError} description={stats.inviteCode ? '当前信息可能已过期，加载成功后方可继续。' : '暂时无法确认邀请功能是否可用，请重试。'} action={<Button onClick={() => void fetchStats()} disabled={statsLoading || binding}>重新加载</Button>} />}
        {!statsReady && !statsError && <Card loading={statsLoading} title="邀请信息" />}
        {stats.enabled === false && statsReady ? (
          <Card>
            <div style={{ textAlign: 'center', padding: '40px 0' }}>
              <Text type="secondary" style={{ fontSize: 16 }}>邀请有奖功能暂未开启</Text>
              <div style={{ marginTop: 8 }}>
                <Text type="secondary">请联系管理员开启邀请功能</Text>
              </div>
            </div>
          </Card>
        ) : statsReady || stats.inviteCode ? (
          <>
            <Card title="邀请有奖" extra={<Text type="secondary">有效绑定奖励 ¥{((stats.rewardAmount ?? 0) / 100).toFixed(2)}</Text>}>
          <div style={{ marginBottom: 16, padding: '12px 16px', background: '#fafafa', borderRadius: 6 }}>
            <Text type="secondary" style={{ fontSize: 13 }}>
              将邀请码分享给好友。好友需先登录，在邀请页面填写并确认绑定；仅打开链接或完成注册不会自动绑定。奖励按系统规则处理。
            </Text>
          </div>
          <Row gutter={isMobile ? 12 : 24} align="middle">
            <Col flex={isMobile ? 'none' : 'auto'}>
              <div style={{ marginBottom: 12 }}>
                <Text type="secondary">我的邀请码</Text>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                  <Input
                    value={stats.inviteCode || ''}
                    readOnly
                    style={{ flex: 1, fontWeight: 600, fontSize: 16, maxWidth: 240 }}
                  />
                  <Button icon={<CopyOutlined />} onClick={copyInviteCode} disabled={!statsReady || statsLoading || !stats.enabled || !stats.inviteCode}>复制邀请信息</Button>
                </div>
              </div>
            </Col>
            <Col>
              <Row gutter={24}>
                <Col>
                  <Statistic title="已邀请" value={stats.inviteCount || 0} suffix={`/ ${stats.maxInviteCount || 0}`} />
                </Col>
                <Col>
                  <Statistic title="累计奖励" value={(stats.totalReward || 0) / 100} prefix="¥" valueStyle={{ color: 'var(--success)' }} />
                </Col>
                <Col>
                  <Statistic title="剩余名额" value={Math.max(0, (stats.maxInviteCount ?? 0) - (stats.inviteCount ?? 0))} />
                </Col>
              </Row>
            </Col>
          </Row>
          <div style={{ marginTop: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>邀请进度</Text>
              <Text type="secondary" style={{ fontSize: 12 }}>{stats.inviteCount || 0} / {stats.maxInviteCount || 0}</Text>
            </div>
            <Progress percent={inviteProgress} size="small" />
          </div>
        </Card>

        {!stats.invitedBy && !boundThisVisit ? (
          <Card title="填写邀请码" size="small">
            <Alert type="info" showIcon message="核对邀请码后确认绑定" description="每个账号只能绑定一次，请确认邀请人提供的邀请码。绑定成功后按系统规则处理奖励。" style={{ marginBottom: 12 }} />
            {bindError && <Alert type="error" showIcon message={bindError} style={{ marginBottom: 12 }} />}
            <Space.Compact style={{ width: '100%', maxWidth: 400 }}>
              <Input
                placeholder="请输入邀请码"
                disabled={!statsReady || statsLoading || binding || !stats.enabled}
                value={bindCode}
                onChange={(e) => setBindCode(e.target.value)}
                onPressEnter={handleBind}
              />
              <Button type="primary" onClick={handleBind} loading={binding} disabled={!statsReady || statsLoading || !stats.enabled}>确认绑定</Button>
            </Space.Compact>
          </Card>
        ) : (
          <Card size="small">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <CheckCircleOutlined style={{ fontSize: 16, color: 'var(--success)' }} />
              <Text>您已绑定邀请人</Text>
            </div>
          </Card>
        )}

        <Card title="邀请记录" size="small">
          {recordError && <Alert type="error" message={recordError} action={<Button onClick={() => void fetchRecords()}>重试</Button>} />}
          <Table
            columns={columns}
            dataSource={records}
            rowKey="id"
            loading={loading}
            pagination={{ current: page, pageSize, total, showSizeChanger: true, pageSizeOptions: [10,20,50,100], onChange: (next,size) => { setPage(next); setPageSize(size); } }}
            scroll={{ x: isMobile ? 400 : undefined }}
            size={isMobile ? 'small' : 'middle'}
            locale={{ emptyText: '暂无邀请记录' }}
          />
        </Card>
          </>
        ) : null}
      </Space>
    </div>
  );
};

export default InvitePage;
