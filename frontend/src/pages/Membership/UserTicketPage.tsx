import React from 'react';
import { Alert, Avatar, Button, Card, Empty, Form, Grid, Input, List, Modal, Select, Space, Spin, Table, Tabs, Tag, Typography, message } from 'antd';
import { PlusOutlined, ReloadOutlined, RobotOutlined, UserOutlined } from '@ant-design/icons';
import type { PageResult, Ticket, TicketMessage } from '../../services/contracts';
import { getErrorMessage } from '../../services/apiResponse';
import { sessionApi } from '../../utils/sessionApi';
import ResponsiveModal from '../../components/ResponsiveModal';

const { Title, Text } = Typography;
const { TextArea } = Input;
type IdentifiedTicket = Ticket & { userLogin?: string | null; userEmail?: string | null };
type Detail = { ticket: IdentifiedTicket; messages: TicketMessage[] };
type CreateTicket = { title: string; category: string; priority: number; content: string };
const statusMap: Record<number, { color: string; text: string }> = {
  0: { color: 'processing', text: '待处理' }, 1: { color: 'blue', text: '处理中' },
  2: { color: 'orange', text: '等待回复' }, 3: { color: 'success', text: '已解决' }, 4: { color: 'default', text: '已关闭' },
};
const categories = [{ value: 'TECHNICAL', label: '技术问题' }, { value: 'BILLING', label: '账单问题' }, { value: 'FEATURE', label: '功能建议' }, { value: 'OTHER', label: '其他' }];
const priorities = [{ value: 1, label: '普通' }, { value: 2, label: '重要' }, { value: 3, label: '紧急' }];
const isOpen = (ticket: Ticket | null) => !!ticket && [0, 1, 2].includes(ticket.status);
const identity = (ticket: IdentifiedTicket) => ticket.userName || ticket.userLogin || ticket.userEmail || '当前登录账号';
const body = (value: unknown): RequestInit => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });

export default function UserTicketPage() {
  const isMobile = !Grid.useBreakpoint().md;
  const [tickets, setTickets] = React.useState<IdentifiedTicket[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [listError, setListError] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [size, setSize] = React.useState(15);
  const [total, setTotal] = React.useState(0);
  const [activeTab, setActiveTab] = React.useState('all');
  const [revision, refresh] = React.useReducer(value => value + 1, 0);
  const [createVisible, setCreateVisible] = React.useState(false);
  const [form] = Form.useForm<CreateTicket>();
  const [detailVisible, setDetailVisible] = React.useState(false);
  const [selectedTicket, setSelectedTicket] = React.useState<IdentifiedTicket | null>(null);
  const [messages, setMessages] = React.useState<TicketMessage[]>([]);
  const [newMessage, setNewMessage] = React.useState('');
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [detailError, setDetailError] = React.useState('');
  const [actionError, setActionError] = React.useState('');
  const [createError, setCreateError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);
  const drafts = React.useRef(new Map<string, string>());
  const detailTarget = React.useRef('');
  const detailSequence = React.useRef(0);
  const detailPending = React.useRef<string | null>(null);
  const detailReady = React.useRef(false);
  const confirmRef = React.useRef(false);

  React.useEffect(() => {
    let current = true; setLoading(true); setListError('');
    const query = new URLSearchParams({ page: String(page), size: String(size) });
    if (activeTab !== 'all') query.set('status', activeTab);
    sessionApi<PageResult<IdentifiedTicket>>(`/api/tickets?${query}`).then(data => {
      if (!current) return;
      if (!data || !Array.isArray(data.records) || !Number.isFinite(data.total)) throw new Error('工单列表响应不完整，请重新加载');
      if (!data.records.length && data.total > 0 && page > Math.ceil(data.total / size)) { setPage(Math.max(1, Math.ceil(data.total / size))); return; }
      setTickets(data.records); setTotal(data.total);
    }).catch(error => { if (current) setListError(getErrorMessage(error, '工单加载失败')); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [page, size, activeTab, revision]);
  React.useEffect(() => () => { detailSequence.current++; detailTarget.current = ''; }, []);

  const loadDetail = async (ticket: IdentifiedTicket) => {
    if (detailPending.current === ticket.ticketNo) return false;
    const sequence = ++detailSequence.current; detailPending.current = ticket.ticketNo; detailReady.current = false;
    if (detailTarget.current !== ticket.ticketNo) { detailTarget.current = ticket.ticketNo; setNewMessage(drafts.current.get(ticket.ticketNo) || ''); }
    setSelectedTicket(ticket); setMessages([]); setDetailLoading(true); setDetailError('');
    try {
      const data = await sessionApi<Detail>(`/api/tickets/${encodeURIComponent(ticket.ticketNo)}`);
      if (sequence !== detailSequence.current || detailTarget.current !== ticket.ticketNo) return false;
      if (!data?.ticket || data.ticket.ticketNo !== ticket.ticketNo || !Array.isArray(data.messages)) throw new Error('工单详情响应不完整，请重新加载');
      setSelectedTicket(data.ticket); setMessages(data.messages); detailReady.current = true; return true;
    } catch (error) { if (sequence === detailSequence.current) setDetailError(getErrorMessage(error, '工单详情加载失败')); return false; }
    finally { if (sequence === detailSequence.current) { detailPending.current = null; setDetailLoading(false); } }
  };
  const viewDetail = async (ticket: IdentifiedTicket) => {
    if (busyRef.current || confirmRef.current) return;
    setActionError(''); setDetailVisible(true); await loadDetail(ticket);
  };
  const closeDetail = () => {
    if (busyRef.current || confirmRef.current) return;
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
      message.success(success); refresh(); await loadDetail(ticket); return true;
    } catch (error) {
      const text = getErrorMessage(error, '操作失败，输入已保留'); setActionError(text); message.error(text);
      refresh(); await loadDetail(ticket); return false;
    } finally { busyRef.current = false; setBusy(false); }
  };
  const sendMessage = async () => {
    const ticket = selectedTicket; const content = newMessage.trim(); if (!ticket || !content) return;
    await mutate(ticket, () => sessionApi(`/api/tickets/${encodeURIComponent(ticket.ticketNo)}/messages`, { method: 'POST', ...body({ content }) }), '回复已发送', true);
  };
  const handleClose = () => {
    const ticket = selectedTicket;
    if (!ticket || busyRef.current || confirmRef.current || !detailReady.current || !isOpen(ticket)) return;
    confirmRef.current = true;
    Modal.confirm({ title: '确认关闭工单', content: <div style={{ overflowWrap: 'anywhere' }}><p>{ticket.title}</p><p>工单号：{ticket.ticketNo}</p><p>用户：{identity(ticket)}</p><p>关闭后将无法继续回复。</p></div>,
      okText: '确认关闭', cancelText: '取消', okType: 'danger', maskClosable: false,
      afterClose: () => { confirmRef.current = false; },
      onOk: async () => {
        const success = await mutate(ticket, () => sessionApi(`/api/tickets/${encodeURIComponent(ticket.ticketNo)}/close`, { method: 'POST' }), '工单已关闭');
        if (!success) throw new Error('关闭失败，工单仍保留');
      },
    });
  };
  const handleUrge = async (ticket: IdentifiedTicket) => {
    if (busyRef.current || ![0, 1].includes(ticket.status)) return;
    busyRef.current = true; setBusy(true);
    try { await sessionApi(`/api/tickets/${encodeURIComponent(ticket.ticketNo)}/urge`, { method: 'POST' }); message.success('催办成功'); }
    catch (error) { message.error(getErrorMessage(error, '催办失败')); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const handleCreate = async () => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setCreateError('');
    try {
      const values = await form.validateFields();
      await sessionApi('/api/tickets', { method: 'POST', ...body({ ...values, title: values.title.trim(), content: values.content.trim() }) });
      message.success('工单已创建'); setCreateVisible(false); form.resetFields(); setPage(1); setActiveTab('all'); refresh();
    } catch (error) {
      if (!(error && typeof error === 'object' && 'errorFields' in error)) { const text = getErrorMessage(error, '创建失败，内容已保留'); setCreateError(text); message.error(text); }
    } finally { busyRef.current = false; setBusy(false); }
  };
  const closeCreate = () => { if (!busyRef.current) setCreateVisible(false); };
  const editable = isOpen(selectedTicket) && !detailLoading && !detailError;
  const columns = [
    { title: '工单 / 标题', key: 'title', render: (_: unknown, ticket: Ticket) => <Space direction="vertical" size={3}><Text strong>{ticket.title}</Text><Text type="secondary">{ticket.ticketNo}</Text></Space> },
    ...(!isMobile ? [{ title: '分类', dataIndex: 'category', key: 'category', width: 100, render: (value: string) => categories.find(item => item.value === value)?.label || value }] : []),
    { title: '状态', dataIndex: 'status', key: 'status', width: 100, render: (status: number) => <Tag color={statusMap[status]?.color}>{statusMap[status]?.text || '未知'}</Tag> },
    ...(!isMobile ? [
      { title: '优先级', dataIndex: 'priority', key: 'priority', width: 90, render: (priority: number) => priorities.find(item => item.value === priority)?.label || '未知' },
      { title: '创建时间', dataIndex: 'createdAt', key: 'created', width: 170, render: (value: string) => value ? new Date(value).toLocaleString('zh-CN') : '—' },
    ] : []),
    { title: '操作', key: 'actions', width: isMobile ? 80 : 150, render: (_: unknown, ticket: IdentifiedTicket) => <Space wrap>
      <Button type="link" size="small" disabled={busy} onClick={() => void viewDetail(ticket)}>查看</Button>
      {[0, 1].includes(ticket.status) && <Button type="link" size="small" disabled={busy} onClick={() => void handleUrge(ticket)}>催办</Button>}
    </Space> },
  ];
  return <div className="workspace-collection"><Card>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 16 }}>
      <Title level={1} className="collection-title">我的工单</Title><Space><Button icon={<ReloadOutlined />} loading={loading} onClick={refresh} type="text" aria-label="刷新" title="刷新" />
        <Button type="primary" icon={<PlusOutlined />} disabled={busy} onClick={() => { setCreateError(''); setCreateVisible(true); }}>创建工单</Button></Space>
    </div>
    {listError && <Alert type="error" showIcon message="工单加载失败" description={`${listError}。已显示的数据可能不是最新的。`} action={<Button onClick={refresh}>重新加载</Button>} style={{ marginBottom: 12 }} />}
    <Tabs activeKey={activeTab} onChange={value => { setActiveTab(value); setPage(1); }} items={[{ key: 'all', label: '全部' }, ...Object.entries(statusMap).map(([key, value]) => ({ key, label: value.text }))]} />
    <Table columns={columns} dataSource={tickets} rowKey="id" loading={loading} size={isMobile ? 'small' : 'middle'} scroll={{ x: isMobile ? 340 : undefined }}
      locale={{ emptyText: listError ? '工单尚未加载成功，请重试' : '暂无工单' }}
      pagination={{ current: page, pageSize: size, total, simple: isMobile, showSizeChanger: true, pageSizeOptions: [10, 15, 20, 50, 100],
        showTotal: count => `共 ${count} 条`, onChange: (next, nextSize) => { setPage(nextSize !== size ? 1 : next); setSize(nextSize); } }} />
  </Card>
    <ResponsiveModal title="创建工单" open={createVisible} onCancel={closeCreate} onOk={() => void handleCreate()} okText="创建工单" cancelText="取消" confirmLoading={busy}
      cancelButtonProps={{ disabled: busy }} closable={!busy} maskClosable={!busy} keyboard={!busy} width={520}>
      {createError && <Alert type="error" showIcon message={createError} style={{ marginBottom: 12 }} />}
      <Form form={form} layout="vertical" initialValues={{ priority: 1 }} disabled={busy}>
        <Form.Item name="title" label="标题" rules={[{ required: true, whitespace: true, message: '请输入工单标题' }, { max: 200, message: '标题不能超过200字' }]}><Input placeholder="简要描述您的问题" maxLength={200} /></Form.Item>
        <Form.Item name="category" label="分类" rules={[{ required: true, message: '请选择分类' }]}><Select placeholder="选择问题分类" options={categories} /></Form.Item>
        <Form.Item name="priority" label="优先级" rules={[{ required: true, message: '请选择优先级' }]}><Select options={priorities} /></Form.Item>
        <Form.Item name="content" label="问题描述" rules={[{ required: true, whitespace: true, message: '请描述您的问题' }, { max: 10000, message: '内容不能超过10000字' }]}><TextArea rows={5} maxLength={10000} placeholder="请详细描述您遇到的问题" /></Form.Item>
      </Form>
    </ResponsiveModal>
    <ResponsiveModal title="工单详情" open={detailVisible} onCancel={closeDetail} width={700} closable={!busy} maskClosable={!busy} keyboard={!busy}
      footer={<Space wrap style={{ justifyContent: 'flex-end', width: '100%' }}><Button disabled={busy} onClick={closeDetail}>关闭</Button>
        {editable && <><Button disabled={busy} onClick={handleClose}>关闭工单</Button><Button type="primary" loading={busy} disabled={!newMessage.trim()} onClick={() => void sendMessage()}>发送回复</Button></>}</Space>}>
      {selectedTicket && <div style={{ marginBottom: 16, overflowWrap: 'anywhere' }}><Text strong style={{ display: 'block', marginBottom: 6 }}>{selectedTicket.title}</Text>
        <div>工单号：{selectedTicket.ticketNo}</div><div>用户：{identity(selectedTicket)}</div>
        <Space wrap style={{ marginTop: 8 }}><Tag color={statusMap[selectedTicket.status]?.color}>{statusMap[selectedTicket.status]?.text || '状态未知'}</Tag>
          <Text type="secondary">{categories.find(item => item.value === selectedTicket.category)?.label || selectedTicket.category}</Text></Space>
      </div>}
      {actionError && <Alert type="error" showIcon message={actionError} style={{ marginBottom: 12 }} />}
      {detailError && <Alert type="error" showIcon message="工单详情加载失败" description={detailError} action={<Button disabled={busy} onClick={() => selectedTicket && void loadDetail(selectedTicket)}>重试</Button>} />}
      {detailLoading ? <div style={{ padding: 32, textAlign: 'center' }}><Spin /></div> : !detailError && <>
        <List dataSource={messages} locale={{ emptyText: <Empty description="暂无消息" /> }} style={{ maxHeight: '45vh', overflow: 'auto' }} renderItem={item => <List.Item>
          <List.Item.Meta avatar={<Avatar icon={item.senderType === 'ADMIN' ? <RobotOutlined /> : <UserOutlined />} />}
            title={<Space wrap><Text strong>{item.senderName || (item.senderType === 'ADMIN' ? '管理员' : '我')}</Text><Text type="secondary">{item.createdAt?.replace('T', ' ')}</Text></Space>}
            description={<div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{item.content}</div>} />
        </List.Item>} />
        {editable && <TextArea aria-label="回复内容" value={newMessage} disabled={busy} onChange={event => changeDraft(event.target.value)} maxLength={10000} rows={4} placeholder="输入回复内容" style={{ marginTop: 12 }} />}
      </>}
    </ResponsiveModal>
  </div>;
}
