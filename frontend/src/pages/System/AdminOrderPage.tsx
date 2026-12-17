import type { PageResult, PaymentOrder } from '../../services/contracts';
import React from 'react';
import { Alert, Card, Table, Tag, Button, Descriptions, message, Typography, Grid, Dropdown, Space, Select } from 'antd';
import { MoreOutlined, ReloadOutlined } from '@ant-design/icons';
import ResponsiveModal from '../../components/ResponsiveModal';
import { sessionApi } from '../../utils/sessionApi';
import { formatMoney } from '../../utils/money';
import { getErrorMessage } from '../../services/apiResponse';

const { Title, Text } = Typography;
const statusMap: Record<number, { color: string; text: string }> = {
  0: { color: 'processing', text: '待支付' }, 1: { color: 'success', text: '已支付' },
  2: { color: 'default', text: '已取消' }, 3: { color: 'warning', text: '已退款' }, 4: { color: 'error', text: '失败' },
};
const customer = (order: PaymentOrder) => order.userLogin || order.userName || order.userEmail || '用户身份不可用';
const canGrant = (order: PaymentOrder) => order.status === 0 && order.identityAvailable === true;

export default function AdminOrderPage() {
  const isMobile = !Grid.useBreakpoint().md;
  const [orders, setOrders] = React.useState<PaymentOrder[]>([]);
  const [page, setPage] = React.useState(1);
  const [size, setSize] = React.useState(20);
  const [total, setTotal] = React.useState(0);
  const [revision, refresh] = React.useReducer(value => value + 1, 0);
  const [loading, setLoading] = React.useState(true);
  const [listError, setListError] = React.useState('');
  const [detailOrder, setDetailOrder] = React.useState<PaymentOrder | null>(null);
  const [grantOrder, setGrantOrder] = React.useState<PaymentOrder | null>(null);
  const [grantError, setGrantError] = React.useState('');
  const [needsRefresh, setNeedsRefresh] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);
  const grantTarget = React.useRef<number | null>(null);

  React.useEffect(() => {
    let current = true;
    setLoading(true);
    sessionApi<PageResult<PaymentOrder>>(`/api/admin/payment/orders?page=${page}&size=${size}`).then(data => {
      if (!current) return;
      if (!data || !Array.isArray(data.records) || !Number.isFinite(data.total)) throw new Error('订单列表响应不完整，请重试');
      if (!data.records.length && data.total > 0 && page > Math.ceil(data.total / size)) {
        setPage(Math.max(1, Math.ceil(data.total / size))); return;
      }
      setOrders(data.records); setTotal(data.total); setListError('');
      if (grantTarget.current != null) {
        const updated = data.records.find(order => order.id === grantTarget.current);
        if (updated) { setGrantOrder(updated); setNeedsRefresh(false); }
        else { setNeedsRefresh(true); setGrantError('本页已无此订单，请关闭确认窗口后重新查询订单状态'); }
      }
    }).catch(error => { if (current) setListError(getErrorMessage(error, '订单加载失败')); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [page, size, revision]);

  const openGrant = (order: PaymentOrder) => {
    if (busyRef.current || loading || listError || !canGrant(order)) return;
    grantTarget.current = order.id;
    setGrantOrder(order); setGrantError(''); setNeedsRefresh(false);
  };
  const closeGrant = () => {
    if (busyRef.current) return;
    grantTarget.current = null;
    setGrantOrder(null); setGrantError(''); setNeedsRefresh(false);
  };
  const handleGrant = async () => {
    if (busyRef.current || !grantOrder || !canGrant(grantOrder) || loading || listError || needsRefresh) return;
    busyRef.current = true; setBusy(true); setGrantError('');
    const order = grantOrder;
    try {
      await sessionApi(`/api/admin/payment/grant?orderId=${order.id}`, { method: 'POST' });
      message.success('订单已发放');
      setOrders(current => current.map(item => item.id === order.id ? { ...item, status: 1 } : item));
      grantTarget.current = null; setGrantOrder(null); refresh();
    } catch (error) {
      setGrantError(getErrorMessage(error));
      setNeedsRefresh(true);
    } finally { busyRef.current = false; setBusy(false); }
  };
  const identity = (order: PaymentOrder) => <Space direction="vertical" size={2} style={{ overflowWrap: 'anywhere', maxWidth: '100%' }}>
    <Text strong>{customer(order)}</Text>
    {order.userName && order.userName !== order.userLogin && <Text>{order.userName}</Text>}
    <Text type="secondary">{order.userEmail || '未设置邮箱'}</Text>
    <Text type="secondary">用户 ID：{order.userId}</Text>
    {order.identityAvailable !== true && <Tag color="error">用户身份不可用</Tag>}
  </Space>;
  const descriptions = (order: PaymentOrder) => <Descriptions bordered size="small" column={isMobile ? 1 : 2}>
    <Descriptions.Item label="订单号" span={isMobile ? 1 : 2}>{order.orderNo}</Descriptions.Item>
    <Descriptions.Item label="购买人" span={isMobile ? 1 : 2}>{identity(order)}</Descriptions.Item>
    <Descriptions.Item label="商品">{order.productName || '—'}</Descriptions.Item>
    <Descriptions.Item label="数量">{order.quantity ?? 1}</Descriptions.Item>
    <Descriptions.Item label="订单金额">{formatMoney(order.totalAmount)}</Descriptions.Item>
    <Descriptions.Item label="实付金额">{order.status === 0 ? '尚未支付' : formatMoney(order.payAmount)}</Descriptions.Item>
    <Descriptions.Item label="状态"><Tag color={statusMap[order.status]?.color}>{statusMap[order.status]?.text || '未知状态'}</Tag></Descriptions.Item>
    <Descriptions.Item label="支付渠道">{order.paymentChannel || '—'}</Descriptions.Item>
    <Descriptions.Item label="创建时间">{order.createdAt || '—'}</Descriptions.Item>
    <Descriptions.Item label="支付时间">{order.paidAt || '—'}</Descriptions.Item>
  </Descriptions>;
  const columns = [
    { title: '订单与购买人', key: 'identity', width: isMobile ? undefined : 270, render: (_: unknown, order: PaymentOrder) => <Space direction="vertical" size={6} style={{ overflowWrap: 'anywhere', maxWidth: '100%' }}>
      <Text copyable={!isMobile}>{order.orderNo}</Text>{identity(order)}
      {isMobile && <div>{order.productName || '—'} × {order.quantity ?? 1}<div>{formatMoney(order.totalAmount)} · <Tag color={statusMap[order.status]?.color}>{statusMap[order.status]?.text || '未知状态'}</Tag></div>
        <Text type="secondary">{order.createdAt || '—'}</Text></div>}
    </Space> },
    ...(!isMobile ? [
      { title: '商品', key: 'product', render: (_: unknown, order: PaymentOrder) => `${order.productName || '—'} × ${order.quantity ?? 1}` },
      { title: '订单金额', dataIndex: 'totalAmount', key: 'amount', render: (value: number) => formatMoney(value) },
      { title: '状态', dataIndex: 'status', key: 'status', render: (value: number) => <Tag color={statusMap[value]?.color}>{statusMap[value]?.text || '未知状态'}</Tag> },
      { title: '创建时间', dataIndex: 'createdAt', key: 'time' },
    ] : []),
    { title: '操作', key: 'action', width: isMobile ? 58 : 180, render: (_: unknown, order: PaymentOrder) => {
      const disabled = !canGrant(order) || busy || loading || !!listError;
      if (isMobile) return <Dropdown trigger={['click']} menu={{ items: [
        { key: 'detail', label: '订单详情', onClick: () => setDetailOrder(order) },
        ...(order.status === 0 ? [{ key: 'grant', label: '手动发放', disabled, onClick: () => openGrant(order) }] : []),
      ] }}><Button type="text" size="small" aria-label={`订单 ${order.orderNo} 的更多操作`} icon={<MoreOutlined />} /></Dropdown>;
      return <Space size="small"><Button type="link" onClick={() => setDetailOrder(order)}>详情</Button>
        {order.status === 0 && <Button type="link" disabled={disabled} onClick={() => openGrant(order)}>手动发放</Button>}</Space>;
    } },
  ];

  return <div className="workspace-collection"><Card>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
      <Title level={1} className="collection-title">订单管理</Title>
      <Button icon={<ReloadOutlined />} size="small" onClick={refresh} loading={loading} disabled={busy} type="text" aria-label="刷新" title="刷新" />
    </div>
    <Space style={{ marginBottom: 16 }}><Text>每页显示</Text><Select aria-label="每页订单数" value={size}
      options={[10, 20, 50, 100].map(value => ({ value, label: `${value} 条` }))}
      onChange={value => { setSize(value); setPage(1); }} disabled={busy} /></Space>
    {listError && <Alert type="error" showIcon message="订单列表加载失败" description={listError} action={<Button onClick={refresh} loading={loading}>重新加载订单</Button>} style={{ marginBottom: 16 }} />}
    <Table columns={columns} dataSource={orders} rowKey="id" loading={loading} size={isMobile ? 'small' : 'middle'}
      scroll={isMobile ? undefined : { x: 1100 }} locale={{ emptyText: listError ? '订单暂不可用，请重试' : '暂无订单' }}
      pagination={{ current: page, pageSize: size, total, simple: isMobile, showSizeChanger: false, onChange: setPage, showTotal: count => `共 ${count} 条` }} />
  </Card>
    <ResponsiveModal title="确认手动发放" open={!!grantOrder} onCancel={closeGrant} onOk={handleGrant} okText="确认发放" cancelText="取消"
      confirmLoading={busy} okButtonProps={{ disabled: loading || !!listError || needsRefresh || !grantOrder || !canGrant(grantOrder) }}
      cancelButtonProps={{ disabled: busy }} closable={!busy} maskClosable={!busy} keyboard={!busy}>
      {grantOrder && <>{descriptions(grantOrder)}
        <Alert type="warning" showIcon message="确认已核实收款后再发放" description={grantOrder.productType === 'RECHARGE'
          ? `确认后将为该购买人增加 ${formatMoney(grantOrder.totalAmount)} 余额，并将订单标记为已支付。`
          : '确认后将向该购买人发放此订单的商品权益，并将订单标记为已支付。'} style={{ marginTop: 16 }} />
        {!canGrant(grantOrder) && <Alert type="warning" message="订单状态或购买人身份已变化，当前不可发放" style={{ marginTop: 16 }} />}
        {grantError && <Alert type="error" message="发放结果需核对" description={grantError} style={{ marginTop: 16 }} />}
        {needsRefresh && <Button onClick={refresh} loading={loading} style={{ marginTop: 12 }}>查询订单状态</Button>}
      </>}
    </ResponsiveModal>
    <ResponsiveModal title="订单详情" open={!!detailOrder} footer={null} onCancel={() => setDetailOrder(null)}>
      {detailOrder && descriptions(detailOrder)}
    </ResponsiveModal>
  </div>;
}
