import { useEffect, useState } from 'react';
import {
  Alert, Badge, Button, Descriptions, Drawer, Empty, Form, Grid, Input, Pagination, Select,
  Space, Spin, Table, Tag, Typography,
} from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { getThirdPartyRechargeLogList, type ThirdPartyRechargeLog, type ThirdPartyRechargeLogQuery } from '../services/callLogService';
import { getAllApplicationOptions, type Application } from '../services/applicationService';
import { getErrorMessage, type ApiResponse, type PageResult } from '../services/apiResponse';
import { getRechargeSignatureStatus } from '../utils/rechargeSignatureStatus';
import { ListFilters, ListHeading, ListSearch } from './ManagementList';

const { Text } = Typography;
type Log = ThirdPartyRechargeLog;
type Filters = Pick<ThirdPartyRechargeLogQuery, 'appId' | 'status' | 'outTradeNo'>;
const operationLabels: Record<string, string> = { RECHARGE: '充值加时', TRIAL_APPLY: '申请试用', AUTH_QUERY: '查询授权' };

function operationLabel(log: Log) {
  const operation = log.operation || 'RECHARGE';
  const days = operation === 'RECHARGE' && log.days != null ? ` +${log.days} 天` : '';
  return `${operationLabels[operation] ?? operation}${days}`;
}

function formatDateTime(value?: string) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
}

function ResultBadge({ log }: { log: Log }) {
  return <Badge status={log.status === 1 ? 'success' : 'error'} text={log.status === 1 ? '成功' : '失败'} />;
}

function SignatureTag({ log }: { log: Log }) {
  const signature = getRechargeSignatureStatus(log);
  return <Tag color={signature.color} title={signature.explanation}>签名{signature.text}</Tag>;
}

export default function CallLogManagementContent() {
  const isMobile = !Grid.useBreakpoint().md;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [list, setList] = useState<Log[]>([]);
  const [apps, setApps] = useState<Application[]>([]);
  const [appsError, setAppsError] = useState(false);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState<ThirdPartyRechargeLogQuery>({ current: 1, size: 10 });
  const [emailInput, setEmailInput] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterForm] = Form.useForm<Filters>();
  const [detail, setDetail] = useState<Log>();
  const filterCount = [query.appId, query.status, query.outTradeNo].filter(value => value != null).length;
  const filtered = !!(filterCount || query.userEmail);

  const fetchApps = async () => {
    try {
      const response = await getAllApplicationOptions();
      if (response.code !== 200 || !response.data) throw new Error();
      setApps(response.data.records);
      setAppsError(false);
    } catch {
      setAppsError(true);
    }
  };

  useEffect(() => { void fetchApps(); }, []);
  useEffect(() => {
    let active = true;
    getThirdPartyRechargeLogList(query).then(response => {
      if (!active) return;
      const result = response as unknown as ApiResponse<PageResult<Log>>;
      if (result.code !== 200 || !result.data) throw new Error(result.message || '调用日志加载失败');
      setList(result.data.records ?? []);
      setTotal(result.data.total ?? 0);
    }).catch(error => {
      if (active) setLoadError(getErrorMessage(error, '调用日志加载失败'));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [query]);

  const requestPage = (next: ThirdPartyRechargeLogQuery) => {
    setLoading(true);
    setLoadError('');
    setQuery({ ...next });
  };
  const applyFilters = ({ appId, status, outTradeNo }: Filters) => {
    requestPage({ ...query, current: 1, appId, status, outTradeNo: outTradeNo?.trim() || undefined });
    setFilterOpen(false);
  };
  const appLabel = (id?: number) => id != null ? `${apps.find(app => app.id === id)?.appName ?? '应用'} #${id}` : '—';
  const detailButton = (log: Log) => (
    <Button type="link" onClick={() => setDetail(log)} aria-label={`查看调用详情 #${log.id}`}>详情</Button>
  );

  return (
    <section className="list-workspace">
      <ListHeading title="三方调用日志" total={loadError ? undefined : total}>
        <Button icon={<ReloadOutlined />} disabled={loading} onClick={() => requestPage(query)} type="text" aria-label="刷新" title="刷新" />
      </ListHeading>
      <ListSearch placeholder="搜索用户邮箱" value={emailInput} onChange={setEmailInput} count={filterCount}
        onSearch={value => requestPage({ ...query, current: 1, userEmail: value.trim() || undefined })}
        onFilter={() => {
          filterForm.setFieldsValue({ appId: query.appId, status: query.status, outTradeNo: query.outTradeNo });
          setFilterOpen(true);
        }} />
      <ListFilters open={filterOpen} onClose={() => setFilterOpen(false)} onReset={() => applyFilters({})} onQuery={() => filterForm.submit()}>
        {appsError && <Alert type="error" message="应用列表加载失败" action={<Button onClick={fetchApps}>重试</Button>} />}
        <Form form={filterForm} layout="vertical" onFinish={applyFilters}>
          <Form.Item label="应用" name="appId">
            <Select allowClear showSearch optionFilterProp="label" placeholder="全部应用"
              options={apps.map(app => ({ label: `${app.appName} #${app.id}`, value: app.id }))} />
          </Form.Item>
          <Form.Item label="状态" name="status">
            <Select allowClear placeholder="全部状态" options={[{ label: '成功', value: 1 }, { label: '失败', value: 2 }]} />
          </Form.Item>
          <Form.Item label="订单号" name="outTradeNo"><Input allowClear placeholder="输入订单号" /></Form.Item>
        </Form>
      </ListFilters>
      {loadError ? (
        <Alert type="error" showIcon message={loadError} action={<Button onClick={() => requestPage(query)}>重试</Button>} />
      ) : !loading && !list.length ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={filtered ? '没有符合条件的调用日志' : '暂无调用日志'}>
          {filtered && <Button onClick={() => { setEmailInput(''); requestPage({ current: 1, size: query.size }); }}>清除筛选</Button>}
        </Empty>
      ) : isMobile ? (
        <Spin spinning={loading}>
          <div className="mgmt-mobile-list" style={{ minHeight: loading ? 100 : undefined }}>
            {list.map(log => (
              <article key={log.id} className="mgmt-mobile-card" style={{ overflowWrap: 'anywhere' }}>
                <div className="mgmt-mobile-card-header">
                  <Space wrap><Text strong>{operationLabel(log)}</Text><ResultBadge log={log} /><SignatureTag log={log} /></Space>
                  {detailButton(log)}
                </div>
                <div>{log.userEmail || '—'}</div>
                <div><Text type="secondary">{appLabel(log.appId)}</Text></div>
                <div><Text type="secondary">IP：{log.requestIp || '—'}</Text></div>
                {log.outTradeNo && <div>订单：{log.outTradeNo}</div>}
                {log.errorMessage && <div><Text type="danger">{log.errorMessage}</Text></div>}
                <div style={{ marginTop: 6 }}><Text type="secondary">#{log.id} · {formatDateTime(log.createdAt)}</Text></div>
              </article>
            ))}
          </div>
        </Spin>
      ) : (
        <Table<Log> rowKey="id" dataSource={list} loading={loading} pagination={false} locale={{ emptyText: null }}
          size="middle" tableLayout="fixed" scroll={{ x: 830 }} columns={[
            { title: '调用接口', key: 'operation', width: '20%', render: (_, log) => (
              <><Text strong>{operationLabel(log)}</Text><div><Text type="secondary">{appLabel(log.appId)}</Text></div></>
            ) },
            { title: '用户邮箱 / IP', key: 'user', render: (_, log) => (
              <>{log.userEmail || '—'}<div><Text type="secondary">{log.requestIp || '—'}</Text></div></>
            ) },
            { title: '调用结果', key: 'status', width: '23%', render: (_, log) => (
              <div><Space wrap><ResultBadge log={log} /><SignatureTag log={log} /></Space>
                {log.errorMessage && <Text type="danger" style={{ display: 'block' }} ellipsis={{ tooltip: log.errorMessage }}>{log.errorMessage}</Text>}
              </div>
            ) },
            { title: '调用时间', key: 'createdAt', width: 185, render: (_, log) => (
              <>{formatDateTime(log.createdAt)}<div><Text type="secondary">#{log.id}</Text></div></>
            ) },
            { title: '操作', key: 'controls', fixed: 'right', width: 74, render: (_, log) => detailButton(log) },
          ]} />
      )}
      {!loadError && total > 0 && <div className="list-pager">
        <Pagination current={query.current} pageSize={query.size} total={total} disabled={loading} showSizeChanger={!isMobile}
          size={isMobile ? 'small' : 'default'} simple={isMobile} onChange={(current, size) => requestPage({ ...query, current, size })} />
      </div>}
      <Drawer open={!!detail} title={`调用详情 #${detail?.id ?? ''}`} width="min(100vw, 480px)" onClose={() => setDetail(undefined)}>
        {detail && <Descriptions column={1} className="list-detail">
          <Descriptions.Item label="应用">{appLabel(detail.appId)}</Descriptions.Item>
          <Descriptions.Item label="凭证 ID">{detail.credentialId ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="调用接口">{operationLabel(detail)}</Descriptions.Item>
          <Descriptions.Item label="调用备注"><Text style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{detail.remark || '—'}</Text></Descriptions.Item>
          <Descriptions.Item label="调用时间">{formatDateTime(detail.createdAt)}</Descriptions.Item>
          <Descriptions.Item label="用户邮箱">{detail.userEmail || '—'}</Descriptions.Item>
          <Descriptions.Item label="请求 IP">{detail.requestIp || '—'}</Descriptions.Item>
          <Descriptions.Item label="订单号">{detail.outTradeNo ? <Text copyable>{detail.outTradeNo}</Text> : '—'}</Descriptions.Item>
          <Descriptions.Item label="调用结果"><ResultBadge log={detail} /></Descriptions.Item>
          <Descriptions.Item label="签名校验">{getRechargeSignatureStatus(detail).explanation}</Descriptions.Item>
          {detail.errorMessage && <Descriptions.Item label="错误信息"><Text type="danger">{detail.errorMessage}</Text></Descriptions.Item>}
          <Descriptions.Item label="调用前到期">{formatDateTime(detail.beforeExpiresAt)}</Descriptions.Item>
          <Descriptions.Item label="调用后到期">{formatDateTime(detail.afterExpiresAt)}</Descriptions.Item>
        </Descriptions>}
      </Drawer>
    </section>
  );
}
