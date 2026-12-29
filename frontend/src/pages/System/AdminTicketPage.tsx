import React from 'react';
import { Alert, Avatar, Button, Card, Checkbox, Empty, Grid, Input, List, Space, Spin, Table, Tabs, Tag, Typography, message } from 'antd';
import { CheckCircleOutlined, CloseCircleOutlined, MessageOutlined, ReloadOutlined, RobotOutlined, UserOutlined } from '@ant-design/icons';
import type { PageResult, Ticket, TicketMessage } from '../../services/contracts';
import { getErrorMessage } from '../../services/apiResponse';
import { sessionApi } from '../../utils/sessionApi';
import ResponsiveModal from '../../components/ResponsiveModal';

const { Title, Text } = Typography;
const { TextArea } = Input;
type IdentifiedTicket = Ticket & { userLogin?: string | null; userEmail?: string | null };
type Detail = { ticket: IdentifiedTicket; messages: TicketMessage[] };
const statusMap: Record<number, { color: string; text: string }> = {
  0: { color: 'processing', text: '待处理' }, 1: { color: 'blue', text: '处理中' },
  2: { color: 'orange', text: '等待回复' }, 3: { color: 'success', text: '已解决' }, 4: { color: 'default', text: '已关闭' },
};
const priorityMap: Record<number, { color: string; text: string }> = {
  1: { color: 'default', text: '普通' }, 2: { color: 'orange', text: '重要' }, 3: { color: 'red', text: '紧急' },
};
const categories: Record<string, string> = { TECHNICAL: '技术问题', BILLING: '账单问题', FEATURE: '功能建议', OTHER: '其他' };
const isOpen = (ticket: Ticket | null) => !!ticket && [0, 1, 2].includes(ticket.status);
const identity = (ticket: IdentifiedTicket) => ticket.userName || ticket.userLogin || ticket.userEmail || `用户信息暂缺（ID：${ticket.userId}）`;
const body = (value: unknown): RequestInit => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });

export default function AdminTicketPage() {
  const isMobile = !Grid.useBreakpoint().md;
  const [tickets, setTickets] = React.useState<IdentifiedTicket[]>([]);
  const [page, setPage] = React.useState(1);
  const [size, setSize] = React.useState(15);
  const [total, setTotal] = React.useState(0);
  const [activeTab, setActiveTab] = React.useState('all');
  const [revision, refresh] = React.useReducer(value => value + 1, 0);
  const [loading, setLoading] = React.useState(true);
  const [listError, setListError] = React.useState('');
  const [selectedTicket, setSelectedTicket] = React.useState<IdentifiedTicket | null>(null);
  const [detailVisible, setDetailVisible] = React.useState(false);
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [detailError, setDetailError] = React.useState('');
  const [actionError, setActionError] = React.useState('');
  const [messages, setMessages] = React.useState<TicketMessage[]>([]);
  const [newMessage, setNewMessage] = React.useState('');
  const drafts = React.useRef(new Map<string, string>());
  const detailTarget = React.useRef('');
  const detailSequence = React.useRef(0);
  const detailPending = React.useRef<string | null>(null);
  const detailReady = React.useRef(false);
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);
  const [resolveVisible, setResolveVisible] = React.useState(false);
  const resolveVisibleRef = React.useRef(false);
  const [resolveStatus, setResolveStatus] = React.useState(3);
  const [resolveEmail, setResolveEmail] = React.useState(false);
  const [resolveRemark, setResolveRemark] = React.useState('');

  React.useEffect(() => {
    let current = true;
    setLoading(true); setListError('');
    const query = new URLSearchParams({ page: String(page), size: String(size) });
    if (activeTab !== 'all') query.set('status', activeTab);
    sessionApi<PageResult<IdentifiedTicket>>(`/api/admin/tickets?${query}`).then(data => {
      if (!current) return;
      if (!data || !Array.isArray(data.records) || !Number.isFinite(data.total)) throw new Error('工单列表响应不完整，请重新加载');
      if (!data.records.length && data.total > 0 && page > Math.ceil(data.total / size)) {
        setPage(Math.max(1, Math.ceil(data.total / size))); return;
      }
      setTickets(data.records); setTotal(data.total);
    }).catch(error => { if (current) setListError(getErrorMessage(error, '工单加载失败')); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [page, size, activeTab, revision]);
  React.useEffect(() => () => { detailSequence.current++; detailTarget.current = ''; }, []);

  const loadDetail = async (ticket: IdentifiedTicket) => {
    if (detailPending.current === ticket.ticketNo) return false;
    const sequence = ++detailSequence.current;
    detailPending.current = ticket.ticketNo;
    detailReady.current = false;
    if (detailTarget.current !== ticket.ticketNo) {
      detailTarget.current = ticket.ticketNo;
      setNewMessage(drafts.current.get(ticket.ticketNo) || '');
    }
    setSelectedTicket(ticket); setMessages([]); setDetailLoading(true); setDetailError('');
    try {
      const data = await sessionApi<Detail>(`/api/admin/tickets/${encodeURIComponent(ticket.ticketNo)}`);
      if (sequence !== detailSequence.current || detailTarget.current !== ticket.ticketNo) return false;
      if (!data?.ticket || data.ticket.ticketNo !== ticket.ticketNo || !Array.isArray(data.messages)) throw new Error('工单详情响应不完整，请重新加载');
      setSelectedTicket(data.ticket); setMessages(data.messages); detailReady.current = true;
      return true;
    } catch (error) {
      if (sequence === detailSequence.current) setDetailError(getErrorMessage(error, '工单详情加载失败'));
      return false;
    } finally {
      if (sequence === detailSequence.current) { detailPending.current = null; setDetailLoading(false); }
    }
  };
  const viewDetail = async (ticket: IdentifiedTicket) => {
    if (busyRef.current || resolveVisibleRef.current) return false;
    setActionError(''); setDetailVisible(true);
    return loadDetail(ticket);
  };
  const closeDetail = () => {
    if (busyRef.current || resolveVisibleRef.current) return;
    detailSequence.current++; detailPending.current = null; detailTarget.current = ''; detailReady.current = false;
    setDetailVisible(false); setSelectedTicket(null); setMessages([]); setDetailError(''); setActionError('');
  };
  const changeDraft = (value: string) => { setNewMessage(value); drafts.current.set(detailTarget.current, value); };
  const mutate = async (ticket: IdentifiedTicket, operation: () => Promise<unknown>, success: string, clearDraft = false) => {
    if (busyRef.current || !detailReady.current || detailTarget.current !== ticket.ticketNo || !isOpen(ticket)) return false;
    busyRef.current = true; setBusy(true); setActionError('');
    try {
      await operation();
      if (clearDraft) { drafts.current.delete(ticket.ticketNo); setNewMessage(''); }
      message.success(success); refresh();
      await loadDetail(ticket);
      return true;
    } catch (error) {
      const text = getErrorMessage(error, '操作失败，输入已保留'); setActionError(text); message.error(text);
      // A failed/uncertain write never clears the draft or reports success.
      refresh(); await loadDetail(ticket);
      return false;
    } finally { busyRef.current = false; setBusy(false); }
  };
  const sendReply = async () => {
    const ticket = selectedTicket; const content = newMessage.trim();
    if (!ticket || !content) return;
    await mutate(ticket, () => sessionApi(`/api/admin/tickets/${encodeURIComponent(ticket.ticketNo)}/messages`, { method: 'POST', ...body({ content }) }), '回复已发送', true);
  };
  const acceptAndReply = async () => {
    const ticket = selectedTicket; if (!ticket || ticket.status !== 0) return;
    if (newMessage.trim()) { await sendReply(); return; } // Sending the first admin reply also accepts the ticket atomically.
    await mutate(ticket, () => sessionApi(`/api/admin/tickets/${encodeURIComponent(ticket.ticketNo)}/status`, { method: 'PUT', ...body({ status: 1, sendEmail: false, remark: '' }) }), '已接单');
  };
  const showResolve = (status: number) => {
    if (busyRef.current || !detailReady.current || !isOpen(selectedTicket)) return;
    setResolveStatus(status); setResolveEmail(false); setResolveRemark(''); resolveVisibleRef.current = true; setResolveVisible(true);
  };
  const openResolveFromList = async (ticket: IdentifiedTicket) => {
    if (await viewDetail(ticket)) {
      setResolveStatus(3); setResolveEmail(false); setResolveRemark(''); resolveVisibleRef.current = true; setResolveVisible(true);
    }
  };
  const closeResolve = () => { if (!busyRef.current) { resolveVisibleRef.current = false; setResolveVisible(false); } };
  const confirmResolve = async () => {
    const ticket = selectedTicket; if (!ticket) return;
    const succeeded = await mutate(ticket, () => sessionApi(`/api/admin/tickets/${encodeURIComponent(ticket.ticketNo)}/status`, {
      method: 'PUT', ...body({ status: resolveStatus, sendEmail: resolveEmail, remark: resolveRemark.trim() }),
    }), resolveStatus === 3 ? '工单已解决' : '工单已关闭');
    if (succeeded) { resolveVisibleRef.current = false; setResolveVisible(false); setResolveRemark(''); }
  };

  const context = selectedTicket && <div style={{ marginBottom: 16, overflowWrap: 'anywhere' }}>
    <Text strong style={{ display: 'block', marginBottom: 6 }}>{selectedTicket.title}</Text>
    <div>工单号：{selectedTicket.ticketNo}</div>
    <div>用户：{identity(selectedTicket)}</div>
    {selectedTicket.userEmail && <div>邮箱：{selectedTicket.userEmail}</div>}
    <Space wrap style={{ marginTop: 8 }}><Tag color={statusMap[selectedTicket.status]?.color}>{statusMap[selectedTicket.status]?.text || '状态未知'}</Tag>
      <Tag color={priorityMap[selectedTicket.priority]?.color}>{priorityMap[selectedTicket.priority]?.text || '优先级未知'}</Tag>
      <Text type="secondary">{categories[selectedTicket.category] || selectedTicket.category}</Text></Space>
  </div>;
  const editable = isOpen(selectedTicket) && !detailLoading && !detailError;
  const footer = <Space wrap style={{ justifyContent: 'flex-end', width: '100%' }}>
    <Button disabled={busy} onClick={closeDetail}>关闭</Button>
    {editable && <>
      <Button disabled={busy} danger icon={<CloseCircleOutlined />} onClick={() => showResolve(4)}>关闭工单</Button>
      <Button disabled={busy} icon={<CheckCircleOutlined />} onClick={() => showResolve(3)}>标记已解决</Button>
      <Button type="primary" loading={busy} disabled={selectedTicket?.status !== 0 && !newMessage.trim()}
        onClick={() => void (selectedTicket?.status === 0 ? acceptAndReply() : sendReply())}>{selectedTicket?.status === 0 ? '接单并回复' : '发送回复'}</Button>
    </>}
  </Space>;
  const columns = [
    { title: '工单 / 用户', key: 'identity', render: (_: unknown, ticket: IdentifiedTicket) => <Space direction="vertical" size={2}>
      <Text strong>{ticket.title}</Text><Text type="secondary">{ticket.ticketNo}</Text><Text>{identity(ticket)}</Text>
      {ticket.userEmail && ticket.userEmail !== identity(ticket) && <Text type="secondary">{ticket.userEmail}</Text>}
    </Space> },
    { title: '状态', dataIndex: 'status', key: 'status', width: isMobile ? 72 : 100, render: (status: number) => <Tag color={statusMap[status]?.color}>{statusMap[status]?.text || '未知'}</Tag> },
    ...(!isMobile ? [
      { title: '优先级', dataIndex: 'priority', key: 'priority', width: 90, render: (priority: number) => <Tag color={priorityMap[priority]?.color}>{priorityMap[priority]?.text || '未知'}</Tag> },
      { title: '最后回复', dataIndex: 'lastReplyAt', key: 'lastReply', width: 170, render: (value: string) => value ? new Date(value).toLocaleString('zh-CN') : '暂无回复' },
    ] : []),
    { title: '操作', key: 'actions', width: isMobile ? 90 : 180, render: (_: unknown, ticket: IdentifiedTicket) => <Space wrap>
      <Button type="link" size="small" disabled={busy} icon={<MessageOutlined />} onClick={() => void viewDetail(ticket)}>{ticket.status === 0 ? '接单处理' : '查看'}</Button>
      {ticket.status === 1 && <Button type="link" size="small" disabled={busy} onClick={() => void openResolveFromList(ticket)}>解决</Button>}
    </Space> },
  ];
  return <div className="workspace-collection"><Card>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
      <Title level={1} className="collection-title">工单管理</Title><Button icon={<ReloadOutlined />} loading={loading} onClick={refresh} type="text" aria-label="刷新" title="刷新" />
    </div>
    {listError && <Alert type="error" showIcon message="工单加载失败" description={`${listError}。已显示的数据可能不是最新的。`} action={<Button onClick={refresh}>重新加载</Button>} style={{ marginBottom: 12 }} />}
    <Tabs activeKey={activeTab} onChange={value => { setActiveTab(value); setPage(1); }} items={[{ key: 'all', label: '全部' }, ...Object.entries(statusMap).map(([key, value]) => ({ key, label: value.text }))]} />
    <Table columns={columns} dataSource={tickets} rowKey="id" loading={loading} size={isMobile ? 'small' : 'middle'} tableLayout={isMobile ? "fixed" : undefined}
      locale={{ emptyText: listError ? '工单尚未加载成功，请重试' : '暂无工单' }}
      pagination={{ current: page, pageSize: size, total, simple: isMobile, showSizeChanger: true, pageSizeOptions: [10, 15, 20, 50, 100],
        showTotal: count => `共 ${count} 条`, onChange: (next, nextSize) => { setPage(nextSize !== size ? 1 : next); setSize(nextSize); } }} />
  </Card>
    <ResponsiveModal title="工单详情" open={detailVisible} onCancel={closeDetail} footer={footer} width={700} closable={!busy} maskClosable={!busy} keyboard={!busy}>
      {context}
      {actionError && <Alert type="error" showIcon message={actionError} style={{ marginBottom: 12 }} />}
      {detailError && <Alert type="error" showIcon message="工单详情加载失败" description={detailError}
        action={<Button disabled={busy} onClick={() => selectedTicket && void loadDetail(selectedTicket)}>重试</Button>} />}
      {detailLoading ? <div style={{ padding: 32, textAlign: 'center' }}><Spin tip="正在加载工单" /></div> : !detailError && <>
        <List dataSource={messages} locale={{ emptyText: <Empty description="暂无消息" /> }} style={{ maxHeight: '45vh', overflow: 'auto' }} renderItem={item => <List.Item>
          <List.Item.Meta avatar={<Avatar icon={item.senderType === 'ADMIN' ? <RobotOutlined /> : <UserOutlined />} />}
            title={<Space wrap><Text strong>{item.senderName || (item.senderType === 'ADMIN' ? '管理员' : '用户')}</Text><Text type="secondary">{item.createdAt?.replace('T', ' ')}</Text></Space>}
            description={<div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{item.content}</div>} />
        </List.Item>} />
        {editable && <TextArea aria-label="回复内容" value={newMessage} disabled={busy} onChange={event => changeDraft(event.target.value)} maxLength={10000} rows={4} placeholder="输入给此用户的回复内容" style={{ marginTop: 12 }} />}
      </>}
    </ResponsiveModal>
    <ResponsiveModal title={resolveStatus === 3 ? '标记工单已解决' : '关闭工单'} open={resolveVisible} onCancel={closeResolve} onOk={() => void confirmResolve()}
      confirmLoading={busy} okButtonProps={{ disabled: !editable }} cancelButtonProps={{ disabled: busy }} closable={!busy} maskClosable={!busy} keyboard={!busy}
      okText={resolveStatus === 3 ? '确认解决' : '确认关闭'} cancelText="取消" width={480}>
      {context}{actionError && <Alert type="error" showIcon message={actionError} style={{ marginBottom: 12 }} />}
      <Text strong>处理备注</Text><TextArea aria-label="处理备注" rows={3} value={resolveRemark} disabled={busy} onChange={event => setResolveRemark(event.target.value)} maxLength={10000} placeholder="填写处理结果（可选）" style={{ marginTop: 8, marginBottom: 16 }} />
      <Checkbox disabled={busy} checked={resolveEmail} onChange={event => setResolveEmail(event.target.checked)}>同时发送邮件通知用户</Checkbox>
    </ResponsiveModal>
  </div>;
}
