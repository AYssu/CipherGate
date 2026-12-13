import type { PortalOrder } from '../services/types';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Card, Typography, Table, Tag, Alert, Button, Empty, Flex, Grid, Skeleton, Spin, type TableColumnsType } from 'antd';
import { Link, useSearchParams } from 'react-router-dom';
import { portalPaymentApi } from '../services/portalPaymentService';

const { Title, Text } = Typography;
const pageSize = 20;

const statusMap: Record<number, { color: string; text: string }> = {
  0: { color: 'processing', text: '待支付' },
  1: { color: 'success', text: '已支付' },
  2: { color: 'default', text: '已关闭' },
  3: { color: 'error', text: '已退款' },
  4: { color: 'warning', text: '已超时' },
};

const amount = (fen: number) => `¥${(fen / 100).toFixed(2)}`;
const dateTime = (date: string | null) => date?.replace('T', ' ').slice(0, 19) || '—';
function statusTag(status: number) {
  const item = statusMap[status];
  return item ? <Tag color={item.color} style={{ margin: 0, flexShrink: 0 }}>{item.text}</Tag> : '—';
}

const columns: TableColumnsType<PortalOrder> = [
  { title: '方案 / 订单号', dataIndex: 'planName', render: (_, order) => (
    <Flex vertical gap={3}>
      <Text strong>{order.planName || '—'}</Text>
      <Text type="secondary" copyable={{ text: order.orderNo }} style={{ overflowWrap: 'anywhere' }}>{order.orderNo}</Text>
    </Flex>
  ) },
  { title: '金额', dataIndex: 'amountFen', render: amount, width: 108 },
  { title: '状态', dataIndex: 'status', render: statusTag, width: 100 },
  { title: '创建时间', dataIndex: 'createdAt', render: dateTime, width: '21%' },
  { title: '支付时间', dataIndex: 'paidAt', render: dateTime, width: '21%' },
];

function OrderCard({ order }: { order: PortalOrder }) {
  return (
    <Card className="portal-panel portal-order-card" size="small">
      <Flex vertical gap={12}>
        <Flex justify="space-between" align="start" gap={8}>
          <Text strong style={{ overflowWrap: 'anywhere' }}>{order.planName || '—'}</Text>
          {statusTag(order.status)}
        </Flex>
        <Text strong style={{ fontSize: 19 }}>{amount(order.amountFen)}</Text>
        <Flex vertical gap={6}>
          <Text type="secondary">订单号 <Text copyable={{ text: order.orderNo }} style={{ overflowWrap: 'anywhere' }}>{order.orderNo}</Text></Text>
          <Text type="secondary">创建时间 {dateTime(order.createdAt)}</Text>
          {order.paidAt && <Text type="secondary">支付时间 {dateTime(order.paidAt)}</Text>}
        </Flex>
      </Flex>
    </Card>
  );
}

const PortalOrderHistoryPage: React.FC = () => {
  const screens = Grid.useBreakpoint();
  const [orders, setOrders] = useState<PortalOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [requestedPage, setRequestedPage] = useState(1);
  const [returnedFromPayment, setReturnedFromPayment] = useState(false);
  const pending = useRef(false);
  const [searchParams, setSearchParams] = useSearchParams();

  const loadOrders = useCallback(async (targetPage: number) => {
    if (pending.current) return;
    pending.current = true;
    setRequestedPage(targetPage);
    setLoading(true);
    setLoadFailed(false);
    try {
      const res = await portalPaymentApi.getOrders(targetPage, pageSize);
      setOrders(res?.data || []);
      setPage(targetPage);
      setLoaded(true);
    } catch {
      // Keep the last successful page visible and label it as stale.
      setLoadFailed(true);
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadOrders(1); }, [loadOrders]);

  useEffect(() => {
    if (searchParams.has('trade_status') || searchParams.has('out_trade_no')) {
      // A return URL is editable; only the server's order state confirms payment.
      setReturnedFromPayment(true);
      const clean = new URLSearchParams(searchParams);
      clean.delete('trade_status');
      clean.delete('out_trade_no');
      setSearchParams(clean, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  return (
    <div className="portal-orders">
      <header className="portal-page__header">
        <Title level={4} className="portal-page__title">订单记录</Title>
        <Button onClick={() => void loadOrders(page)} disabled={loading}>刷新订单</Button>
      </header>
      <Flex vertical gap={16}>
        {returnedFromPayment && <Alert type="info" showIcon
          message="已返回订单页面" description="支付结果以订单状态为准。如仍显示待支付，请稍后刷新订单。" />}
        {loadFailed && <Alert type="error" showIcon message="订单加载失败"
          description={loaded ? '刷新失败，当前订单状态可能不是最新的。' : '暂时无法获取订单记录，请重试。'}
          action={<Button onClick={() => void loadOrders(requestedPage)}>重新加载</Button>} />}
        {loading && !orders.length && <Skeleton active paragraph={{ rows: 4 }} />}
        {!loading && !loadFailed && !orders.length && (
          <Card className="portal-panel">
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={page === 1 ? '暂无订单记录' : '没有更多订单'}>
              {page === 1 ? <Link to="/portal/recharge">查看会员方案</Link> : (
                <Button onClick={() => void loadOrders(page - 1)}>返回上一页</Button>
              )}
            </Empty>
          </Card>
        )}
        {orders.length > 0 && <>
          {screens.lg ? (
            <Card className="portal-panel portal-orders-panel">
              <Table dataSource={orders} columns={columns} rowKey="id" loading={loading} pagination={false} tableLayout="fixed" />
            </Card>
          ) : (
            <Spin spinning={loading}>
              <Flex vertical gap={12}>
                {orders.map(order => <OrderCard key={order.id} order={order} />)}
              </Flex>
            </Spin>
          )}
          <Flex justify="space-between" align="center" gap={12} wrap>
            <Text type="secondary">第 {page} 页 · 本页 {orders.length} 条</Text>
            <Flex gap={8}>
              <Button disabled={loading || page <= 1} onClick={() => void loadOrders(page - 1)}>上一页</Button>
              <Button disabled={loading || orders.length < pageSize} onClick={() => void loadOrders(page + 1)}>下一页</Button>
            </Flex>
          </Flex>
        </>}
      </Flex>
    </div>
  );
};

export default PortalOrderHistoryPage;
