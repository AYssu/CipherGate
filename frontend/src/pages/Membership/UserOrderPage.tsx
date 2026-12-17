import type { PageResult, PaymentOrder } from '../../services/contracts';
import React from 'react';
import { Alert, Card, Table, Tag, Typography, Grid, Button, Descriptions, Space, Select } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import ResponsiveModal from '../../components/ResponsiveModal';
import { sessionApi } from '../../utils/sessionApi';
import { formatMoney } from '../../utils/money';
import { getErrorMessage } from '../../services/apiResponse';

const { Title, Text } = Typography;
const statusMap: Record<number, { color: string; text: string }> = {
  0: { color: 'processing', text: '待支付' }, 1: { color: 'success', text: '已支付' },
  2: { color: 'default', text: '已取消' }, 3: { color: 'warning', text: '已退款' }, 4: { color: 'error', text: '支付失败' },
};
const resumable = (order: PaymentOrder) => order.status === 0 && order.productType === 'RECHARGE';
const safePaymentUrl = (value: unknown) => {
  if (typeof value !== 'string') throw new Error('支付地址无效，请联系管理员');
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('支付地址无效，请联系管理员'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('支付地址无效，请联系管理员');
  return url.href;
};

export default function UserOrderPage() {
  const isMobile = !Grid.useBreakpoint().md;
  const [orders, setOrders] = React.useState<PaymentOrder[]>([]);
  const [page, setPage] = React.useState(1);
  const [size, setSize] = React.useState(20);
  const [total, setTotal] = React.useState(0);
  const [revision, refresh] = React.useReducer(value => value + 1, 0);
  const [loading, setLoading] = React.useState(true);
  const [listError, setListError] = React.useState('');
  const [actionError, setActionError] = React.useState('');
  const [actionOrder, setActionOrder] = React.useState('');
  const [unconfirmedOrder, setUnconfirmedOrder] = React.useState<string | null>(null);
  const [busyOrder, setBusyOrder] = React.useState<string | null>(null);
  const [detailOrder, setDetailOrder] = React.useState<PaymentOrder | null>(null);
  const busyRef = React.useRef(false);
  const [checking, setChecking] = React.useState(false);

  React.useEffect(() => {
    let current = true;
    setLoading(true);
    sessionApi<PageResult<PaymentOrder>>(`/api/payment/orders?page=${page}&size=${size}`).then(data => {
      if (!current) return;
      if (!data || !Array.isArray(data.records) || !Number.isFinite(data.total)) throw new Error('订单列表响应不完整，请重试');
      if (!data.records.length && data.total > 0 && page > Math.ceil(data.total / size)) {
        setPage(Math.max(1, Math.ceil(data.total / size))); return;
      }
      setOrders(data.records); setTotal(data.total); setListError('');
    }).catch(error => { if (current) setListError(getErrorMessage(error, '订单加载失败')); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [page, size, revision]);

  const checkStatus = async () => {
    if (!actionOrder || busyRef.current || checking) return;
    setChecking(true);
    try {
      const latest = await sessionApi<PaymentOrder>(`/api/payment/orders/${encodeURIComponent(actionOrder)}`);
      if (!latest || latest.orderNo !== actionOrder || !Number.isInteger(latest.status)) throw new Error('订单状态响应异常，请重试');
      setOrders(current => current.map(order => order.orderNo === latest.orderNo ? latest : order));
      setDetailOrder(current => current?.orderNo === latest.orderNo ? latest : current);
      setActionError(`订单 ${latest.orderNo} 当前状态：${statusMap[latest.status]?.text || '未知状态'}`);
      setUnconfirmedOrder(current => current === latest.orderNo ? null : current);
    } catch (error) { setActionError(getErrorMessage(error, '订单状态查询失败')); }
    finally { setChecking(false); }
  };
  const resume = async (order: PaymentOrder) => {
    if (busyRef.current || checking || !resumable(order) || loading || listError || unconfirmedOrder !== null) return;
    busyRef.current = true; setBusyOrder(order.orderNo); setActionOrder(order.orderNo); setActionError('');
    try {
      const data = await sessionApi<{ payUrl: string }>(`/api/payment/orders/${encodeURIComponent(order.orderNo)}/pay`, { method: 'POST' });
      window.location.assign(safePaymentUrl(data?.payUrl));
    } catch (error) {
      setActionError(`${getErrorMessage(error)}。订单已保留，请查询订单状态后再继续。`);
      setUnconfirmedOrder(order.orderNo);
    } finally { busyRef.current = false; setBusyOrder(null); }
  };
  const columns = [
    { title: '订单号', key: 'order', width: isMobile ? undefined : 260, render: (_: unknown, order: PaymentOrder) => <Space direction="vertical" size={4} style={{ overflowWrap: 'anywhere', maxWidth: '100%' }}>
      <Text copyable={!isMobile}>{order.orderNo}</Text>
      {isMobile && <><Text>{order.productName || '—'} × {order.quantity ?? 1}</Text>
        <div>{formatMoney(order.totalAmount)} · <Tag color={statusMap[order.status]?.color}>{statusMap[order.status]?.text || '未知状态'}</Tag></div>
        <Text type="secondary">{order.createdAt || '—'}</Text></>}
    </Space> },
    ...(!isMobile ? [
      { title: '商品', key: 'product', render: (_: unknown, order: PaymentOrder) => `${order.productName || '—'} × ${order.quantity ?? 1}` },
      { title: '订单金额', dataIndex: 'totalAmount', key: 'amount', render: (value: number) => formatMoney(value) },
      { title: '状态', dataIndex: 'status', key: 'status', render: (value: number) => <Tag color={statusMap[value]?.color}>{statusMap[value]?.text || '未知状态'}</Tag> },
      { title: '创建时间', dataIndex: 'createdAt', key: 'time' },
    ] : []),
    { title: '操作', key: 'action', width: isMobile ? 95 : 180, render: (_: unknown, order: PaymentOrder) => <Space direction={isMobile ? 'vertical' : 'horizontal'} size={4}>
      <Button type="link" size="small" onClick={() => setDetailOrder(order)} disabled={busyOrder !== null}>详情</Button>
      {resumable(order) && <Button type="link" size="small" onClick={() => resume(order)} loading={busyOrder === order.orderNo}
        disabled={busyOrder !== null || checking || loading || !!listError || unconfirmedOrder !== null}>继续支付</Button>}
    </Space> },
  ];

  return <div className="workspace-collection"><Card>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
      <Title level={1} className="collection-title">我的订单</Title>
      <Button icon={<ReloadOutlined />} size={isMobile ? 'small' : 'middle'} onClick={refresh} loading={loading} disabled={busyOrder !== null || checking} type="text" aria-label="刷新" title="刷新" />
    </div>
    <Space style={{ marginBottom: 16 }}><Text>每页显示</Text><Select aria-label="每页订单数" value={size}
      options={[10, 20, 50, 100].map(value => ({ value, label: `${value} 条` }))}
      onChange={value => { setSize(value); setPage(1); }} disabled={busyOrder !== null || checking} /></Space>
    {listError && <Alert type="error" showIcon message="订单列表加载失败" description={listError}
      action={<Button onClick={refresh} loading={loading}>重新加载订单</Button>} style={{ marginBottom: 16 }} />}
    {actionError && <Alert type="warning" showIcon message={`订单 ${actionOrder}`} description={actionError}
      action={<Button onClick={checkStatus} loading={checking} disabled={busyOrder !== null}>查询订单状态</Button>} style={{ marginBottom: 16 }} />}
    <Table columns={columns} dataSource={orders} rowKey="id" loading={loading} size={isMobile ? 'small' : 'middle'}
      scroll={isMobile ? undefined : { x: 1000 }} locale={{ emptyText: listError ? '订单暂不可用，请重试' : '暂无订单' }}
      pagination={{ current: page, pageSize: size, total, simple: isMobile, showSizeChanger: false, onChange: setPage, showTotal: count => `共 ${count} 条` }} />
  </Card>
    <ResponsiveModal title="订单详情" open={!!detailOrder} footer={null} onCancel={() => { if (!busyRef.current) setDetailOrder(null); }}
      closable={busyOrder === null} maskClosable={busyOrder === null} keyboard={busyOrder === null}>
      {detailOrder && <>
        <Descriptions bordered column={isMobile ? 1 : 2} size="small">
          <Descriptions.Item label="订单号" span={isMobile ? 1 : 2}>{detailOrder.orderNo}</Descriptions.Item>
          <Descriptions.Item label="商品">{detailOrder.productName || '—'}</Descriptions.Item>
          <Descriptions.Item label="数量">{detailOrder.quantity ?? 1}</Descriptions.Item>
          <Descriptions.Item label="订单金额">{formatMoney(detailOrder.totalAmount)}</Descriptions.Item>
          <Descriptions.Item label="实付金额">{detailOrder.status === 0 ? '尚未支付' : formatMoney(detailOrder.payAmount)}</Descriptions.Item>
          <Descriptions.Item label="状态"><Tag color={statusMap[detailOrder.status]?.color}>{statusMap[detailOrder.status]?.text || '未知状态'}</Tag></Descriptions.Item>
          <Descriptions.Item label="支付渠道">{detailOrder.paymentChannel || '—'}</Descriptions.Item>
          <Descriptions.Item label="创建时间">{detailOrder.createdAt || '—'}</Descriptions.Item>
          <Descriptions.Item label="支付时间">{detailOrder.paidAt || '—'}</Descriptions.Item>
        </Descriptions>
        {resumable(detailOrder) && <Button type="primary" onClick={() => resume(detailOrder)} loading={busyOrder === detailOrder.orderNo}
          disabled={busyOrder !== null || checking || loading || !!listError || unconfirmedOrder !== null} style={{ marginTop: 16 }}>继续支付</Button>}
      </>}
    </ResponsiveModal>
  </div>;
}
