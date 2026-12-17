import type { UserMembershipSummary, MembershipLevel } from '../../services/contracts';
import React from 'react';
import { Alert, Card, Table, Button, Modal, Form, InputNumber, Input, message, Typography, Tag, Space, Descriptions, Tabs, Grid, Dropdown, Select } from 'antd';
import { MoreOutlined, ReloadOutlined } from '@ant-design/icons';
import M5BottomSheet from '../../components/M5BottomSheet';
import { sessionApi } from '../../utils/sessionApi';
import { formatMoney, operationKey, yuanToFen } from '../../utils/money';
import { ApiError, getErrorMessage } from '../../services/apiResponse';

const { Title, Text } = Typography;
const quotaFields = [
  ['extraAppQuota', '应用额外额度总额'], ['extraLicenseQuota', '卡密额外额度总额'],
  ['extraUserRegisterQuota', '终端用户额外额度总额'], ['extraTrafficQuota', '流量额外额度总额（字节）'],
] as const;
const formatQuota = (quota: number | null | undefined) => quota === -1 ? '不限' : quota == null ? '—' : String(quota);
const formatBytes = (bytes: number | null | undefined) => {
  if (bytes === -1) return '不限';
  if (bytes == null) return '—';
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${parseFloat((bytes / 1024 ** index).toFixed(2))} ${units[index]}`;
};
const accountName = (user: UserMembershipSummary) => user.userLogin || user.userName || '身份不可用';
const canOperate = (user: UserMembershipSummary) => user.identityAvailable === true;
type EditType = '' | 'level' | 'extraQuota' | 'balance';
type Values = { levelId?: number; amount?: string; description?: string } & Partial<Record<typeof quotaFields[number][0], number>>;
const pendingBalanceStorage = 'ciphergate-admin-balance-pending-v1';
type PendingBalance = { actorId: number; userId: number; key: string; amount: number; description: string };
const readPendingBalance = (): PendingBalance | null => {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(pendingBalanceStorage) || 'null');
    if (value === null) return null;
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid pending operation');
    const record = value as Record<string, unknown>;
    if (!Number.isSafeInteger(record.actorId) || Number(record.actorId) <= 0 || !Number.isSafeInteger(record.userId) || Number(record.userId) <= 0
      || typeof record.key !== 'string' || !/^[a-f0-9]{32}$/.test(record.key)
      || !Number.isSafeInteger(record.amount) || Number(record.amount) <= 0 || typeof record.description !== 'string'
      || !record.description.trim() || record.description.length > 200 || record.description !== record.description.trim()
      || Object.keys(record).some(key => !['actorId', 'userId', 'key', 'amount', 'description'].includes(key))) throw new Error('Invalid pending operation');
    return record as PendingBalance;
  } catch { sessionStorage.removeItem(pendingBalanceStorage); return null; }
};
const fenAsYuan = (amount: number) => `${BigInt(amount) / 100n}.${String(BigInt(amount) % 100n).padStart(2, '0')}`;

const UserMembershipPage: React.FC = () => {
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;
  const [users, setUsers] = React.useState<UserMembershipSummary[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [listError, setListError] = React.useState('');
  const [levels, setLevels] = React.useState<MembershipLevel[]>([]);
  const [levelsLoading, setLevelsLoading] = React.useState(false);
  const [levelsError, setLevelsError] = React.useState('');
  const [detailVisible, setDetailVisible] = React.useState(false);
  const [editingUser, setEditingUser] = React.useState<UserMembershipSummary | null>(null);
  const [editType, setEditType] = React.useState<EditType>('');
  const [form] = Form.useForm<Values>();
  const values = Form.useWatch([], form) as Values | undefined;
  const [inviteEnabled, setInviteEnabled] = React.useState(true);
  const [search, setSearch] = React.useState('');
  const [pageSize, setPageSize] = React.useState(20);
  const [page, setPage] = React.useState(1);
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState('');
  const [uncertain, setUncertain] = React.useState(false);
  const [statusChecked, setStatusChecked] = React.useState(false);
  const [checkingStatus, setCheckingStatus] = React.useState(false);
  const saveLock = React.useRef(false);
  const userRead = React.useRef(0);
  const levelRead = React.useRef(0);
  const operation = React.useRef({ key: operationKey(), uncertain: false });
  const actorId = React.useRef<number | null>(null);
  const [actorReady, setActorReady] = React.useState(false);
  const pendingBalance = React.useRef<PendingBalance | null>(null);

  const fetchUsers = React.useCallback(async () => {
    const generation = ++userRead.current;
    setLoading(true);
    try {
      const [data, actor] = await Promise.all([
        sessionApi<UserMembershipSummary[]>('/api/membership/users'), sessionApi<{ id?: number }>('/api/user/info'),
      ]);
      if (!Array.isArray(data)) throw new Error('用户列表数据异常，请重试');
      if (!actor || !Number.isSafeInteger(actor.id) || Number(actor.id) <= 0) throw new Error('当前管理员身份无法确认，请重新登录');
      if (generation === userRead.current) {
        actorId.current = actor.id!; setActorReady(true); setUsers(data); setListError('');
        const pending = readPendingBalance();
        if (pending && pending.actorId !== actor.id) {
          sessionStorage.removeItem(pendingBalanceStorage); pendingBalance.current = null;
          if (operation.current.uncertain) { operation.current.uncertain = false; setUncertain(false); setEditType(''); setEditingUser(null); form.resetFields(); }
        } else if (pending && (!pendingBalance.current || pendingBalance.current.key !== pending.key)) {
          const target = data.find(user => user.userId === pending.userId && canOperate(user));
          if (!target) throw new Error('待确认充值的用户身份暂不可用，请恢复用户列表后重试；请勿重复充值');
          pendingBalance.current = pending; operation.current = { key: pending.key, uncertain: true };
          setEditingUser(target); setEditType('balance'); setDetailVisible(false); setUncertain(true); setStatusChecked(false);
          setSaveError('已恢复上次未确认的充值，请先核对最新余额');
          form.resetFields(); form.setFieldsValue({ amount: fenAsYuan(pending.amount), description: pending.description });
        }
      }
    } catch (error) {
      if (generation === userRead.current) { setActorReady(false); setListError(getErrorMessage(error, '用户列表加载失败')); }
    } finally {
      if (generation === userRead.current) setLoading(false);
    }
  }, [form]);
  const fetchLevels = React.useCallback(async () => {
    const generation = ++levelRead.current;
    setLevelsLoading(true);
    try {
      const data = await sessionApi<MembershipLevel[]>('/api/membership/levels');
      if (!Array.isArray(data)) throw new Error('会员等级数据异常，请重试');
      if (generation === levelRead.current) { setLevels(data); setLevelsError(''); }
    } catch (error) {
      if (generation === levelRead.current) setLevelsError(getErrorMessage(error, '会员等级加载失败'));
    } finally {
      if (generation === levelRead.current) setLevelsLoading(false);
    }
  }, []);
  React.useEffect(() => {
    void fetchUsers();
    void fetchLevels();
    void sessionApi<{ enabled?: boolean }>('/api/config/public/invite-status')
      .then(data => setInviteEnabled(data?.enabled !== false)).catch(() => {});
    const userRequests = userRead; const levelRequests = levelRead;
    return () => { userRequests.current++; levelRequests.current++; };
  }, [fetchUsers, fetchLevels]);

  const openDetail = (record: UserMembershipSummary) => { if (saveLock.current || operation.current.uncertain) return; setEditingUser(record); setDetailVisible(true); };
  const openEdit = (record: UserMembershipSummary, type: Exclude<EditType, ''>) => {
    if (saveLock.current || operation.current.uncertain || !actorReady || !canOperate(record) || listError) return;
    setEditingUser(record);
    setEditType(type);
    setSaveError('');
    setUncertain(false);
    setStatusChecked(false);
    operation.current = { key: operationKey(), uncertain: false };
    form.resetFields();
    if (type === 'level') form.setFieldsValue({ levelId: record.levelId });
    if (type === 'extraQuota') form.setFieldsValue(Object.fromEntries(quotaFields.map(([field]) => [field, record[field] ?? 0])));
  };
  const closeEdit = () => {
    if (saveLock.current || operation.current.uncertain || checkingStatus) return;
    setEditType(''); setEditingUser(null); setSaveError(''); form.resetFields();
  };
  const handleSave = async () => {
    if (saveLock.current || !actorReady || !actorId.current || !editingUser || !canOperate(editingUser) || !editType || listError
      || (editType === 'level' && (levelsLoading || !!levelsError)) || (operation.current.uncertain && !statusChecked)) return;
    saveLock.current = true;
    setSaving(true);
    let requestStarted = false;
    try {
      const submitted = await form.validateFields();
      const base = `/api/membership/users/${editingUser.userId}`;
      let path = base;
      let body: unknown;
      if (editType === 'level') body = { levelId: submitted.levelId, remark: '管理员手动调整' };
      else if (editType === 'extraQuota') { path += '/extra-quota'; body = submitted; }
      else {
        path += '/grant-balance';
        const actor = await sessionApi<{ id?: number }>('/api/user/info');
        if (!actor || actor.id !== actorId.current) { setActorReady(false); throw new Error('管理员身份已变化，请刷新后核查原操作'); }
        const payload = { amount: yuanToFen(submitted.amount), description: submitted.description?.trim() || '管理员充值' };
        const pending = { actorId: actorId.current, userId: editingUser.userId, key: operation.current.key, ...payload };
        const previous = pendingBalance.current;
        if (previous && (previous.actorId !== pending.actorId || previous.userId !== pending.userId || previous.key !== pending.key
          || previous.amount !== pending.amount || previous.description !== pending.description)) throw new Error('待确认的充值内容不一致，请刷新后核查原操作');
        // Persist before sending; a committed credit can outlive this page and its response.
        sessionStorage.setItem(pendingBalanceStorage, JSON.stringify(pending)); pendingBalance.current = pending;
        body = payload;
      }
      requestStarted = true;
      await sessionApi(path, { method: editType === 'balance' ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json', ...(editType === 'balance' ? { 'Idempotency-Key': operation.current.key } : {}) },
        body: JSON.stringify(body) });
      message.success(editType === 'balance' ? '余额充值成功' : '更新成功');
      if (editType === 'balance') { sessionStorage.removeItem(pendingBalanceStorage); pendingBalance.current = null; }
      operation.current.uncertain = false;
      setUncertain(false); setEditType(''); setEditingUser(null); setSaveError(''); form.resetFields();
      void fetchUsers();
    } catch (error) {
      if (error && typeof error === 'object' && 'errorFields' in error) return;
      setSaveError(getErrorMessage(error));
      if (requestStarted && editType === 'balance' && (!(error instanceof ApiError) || error.code === 0 || error.code === 408 || error.code >= 500)) {
        operation.current.uncertain = true;
        setUncertain(true); setStatusChecked(false);
      } else if (requestStarted && editType === 'balance') {
        sessionStorage.removeItem(pendingBalanceStorage); pendingBalance.current = null; operation.current.uncertain = false;
        setUncertain(false); setStatusChecked(false);
      }
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };
  const checkBalance = async () => {
    if (!editingUser || checkingStatus || saveLock.current) return;
    setCheckingStatus(true);
    try {
      const [data, actor] = await Promise.all([
        sessionApi<UserMembershipSummary[]>('/api/membership/users'), sessionApi<{ id?: number }>('/api/user/info'),
      ]);
      if (!actor || actor.id !== actorId.current || pendingBalance.current?.actorId !== actor.id) throw new Error('管理员身份已变化，请重新登录后核查原操作');
      if (!Array.isArray(data)) throw new Error('用户列表数据异常，请重试');
      const latest = data.find(user => user.userId === editingUser.userId);
      if (!latest || !canOperate(latest)) throw new Error('用户身份无法确认，请联系管理员核查本次充值');
      setUsers(data); setListError(''); setEditingUser(latest); setStatusChecked(true);
    } catch (error) { setSaveError(getErrorMessage(error)); }
    finally { setCheckingStatus(false); }
  };

  const renderIdentity = (record: UserMembershipSummary) => (
    <Space direction="vertical" size={2} style={{ minWidth: 0, maxWidth: '100%', overflowWrap: 'anywhere' }}>
      <Text strong>{accountName(record)}</Text>
      {record.userName && record.userName !== record.userLogin && <Text>{record.userName}</Text>}
      <Text type="secondary">{record.userEmail || '未设置邮箱'}</Text>
      <Text type="secondary">用户 ID：{record.userId}{record.userStatus === 0 ? ' · 已禁用' : ''}</Text>
      {!canOperate(record) && <Tag color="error">用户身份不可用</Tag>}
    </Space>
  );
  const allColumns = [
    { title: '用户账号', key: 'identity', width: isMobile ? undefined : 230, render: (_: unknown, record: UserMembershipSummary) => <>
      {renderIdentity(record)}
      {isMobile && <div style={{ marginTop: 8 }}><Tag color="blue">{record.levelName}</Tag><Text>余额 {formatMoney(record.balance)}</Text>
        <div><Text type="secondary">应用 {record.appUsed ?? 0} / {formatQuota(record.appTotal)} · 用户 {record.userRegisterUsed ?? 0} / {formatQuota(record.userRegisterTotal)}</Text></div></div>}
    </> },
    { title: '会员等级', dataIndex: 'levelName', key: 'levelName', render: (value: string) => <Tag color="blue">{value}</Tag> },
    { title: '余额', dataIndex: 'balance', key: 'balance', render: (value: number) => formatMoney(value) },
    { title: '应用', key: 'app', render: (_: unknown, record: UserMembershipSummary) => `${record.appUsed ?? 0} / ${formatQuota(record.appTotal)}` },
    { title: '卡密', key: 'license', render: (_: unknown, record: UserMembershipSummary) => `${record.licenseUsed ?? 0} / ${formatQuota(record.licenseTotal)}` },
    { title: '终端用户', key: 'userReg', render: (_: unknown, record: UserMembershipSummary) => `${record.userRegisterUsed ?? 0} / ${formatQuota(record.userRegisterTotal)}` },
    { title: '流量', key: 'traffic', render: (_: unknown, record: UserMembershipSummary) => `${formatBytes(record.trafficUsed)} / ${formatBytes(record.trafficTotal)}` },
    ...(inviteEnabled ? [{ title: '邀请人数', dataIndex: 'inviteCount', key: 'inviteCount', render: (value: number) => value ?? 0 }] : []),
    { title: '签到天数', dataIndex: 'totalCheckinDays', key: 'totalCheckinDays', render: (value: number) => value ?? 0 },
    { title: '到期时间', dataIndex: 'memberExpiresAt', key: 'memberExpiresAt', render: (value: string, record: UserMembershipSummary) => value || (record.level === 5 ? '永久' : '未设置') },
    { title: '操作', key: 'action', width: isMobile ? 58 : 200, render: (_: unknown, record: UserMembershipSummary) => {
      const disabled = !canOperate(record) || !actorReady || !!listError || saving || uncertain;
      if (isMobile) return <Dropdown trigger={['click']} menu={{ items: [
        { key: 'detail', label: '详情', onClick: () => openDetail(record) },
        { key: 'level', label: '改等级', disabled, onClick: () => openEdit(record, 'level') },
        { key: 'quota', label: '改额度', disabled, onClick: () => openEdit(record, 'extraQuota') },
        { key: 'balance', label: '充值', disabled, onClick: () => openEdit(record, 'balance') },
      ] }}><Button type="text" size="small" aria-label={`${accountName(record)}（ID ${record.userId}）的更多操作`} icon={<MoreOutlined />} /></Dropdown>;
      return <Space size="small">
        <Button type="link" size="small" onClick={() => openDetail(record)}>详情</Button>
        <Button type="link" size="small" disabled={disabled} onClick={() => openEdit(record, 'level')}>改等级</Button>
        <Button type="link" size="small" disabled={disabled} onClick={() => openEdit(record, 'extraQuota')}>改额度</Button>
        <Button type="link" size="small" disabled={disabled} onClick={() => openEdit(record, 'balance')}>充值</Button>
      </Space>;
    } },
  ];
  const displayColumns = isMobile ? allColumns.filter(column => ['identity', 'action'].includes(column.key)) : allColumns;
  const normalizedSearch = search.trim().toLowerCase();
  const filteredUsers = users.filter(user => [user.userId, user.userLogin, user.userName, user.userEmail]
    .some(value => String(value ?? '').toLowerCase().includes(normalizedSearch)));
  const locked = saving || uncertain || checkingStatus;
  const renderEditContent = () => <>
    {editingUser && <Card size="small" style={{ marginBottom: 16 }}>{renderIdentity(editingUser)}
      <div style={{ marginTop: 8 }}>当前等级：{editingUser.levelName} · 当前余额：{formatMoney(editingUser.balance)}</div>
    </Card>}
    {saveError && <Alert type={uncertain ? 'warning' : 'error'} showIcon message={saveError} style={{ marginBottom: 16 }} />}
    {uncertain && <Alert type="warning" showIcon message="本次充值结果待确认" description={<>
      <div>请先查询最新余额，再使用原操作凭证重试。本次金额与用户保持锁定，避免重复充值。</div>
      <Button onClick={checkBalance} loading={checkingStatus} disabled={saving} style={{ marginTop: 8 }}>查询最新余额</Button>
      {statusChecked && <div>最新余额已读取，重试将确认原充值结果。</div>}
    </>} style={{ marginBottom: 16 }} />}
    {editType === 'level' && levelsError && <Alert type="error" message={levelsError} action={<Button onClick={fetchLevels} loading={levelsLoading}>重新加载等级</Button>} style={{ marginBottom: 16 }} />}
    <Form form={form} layout="vertical" disabled={locked} onValuesChange={() => {
      if (!operation.current.uncertain) { operation.current.key = operationKey(); setSaveError(''); }
    }}>
      {editType === 'level' && <Form.Item name="levelId" label="会员等级" rules={[{ required: true, message: '请选择会员等级' }]}>
        <Select placeholder="选择会员等级" loading={levelsLoading} disabled={locked || levelsLoading || !!levelsError}>
          {levels.map(level => <Select.Option key={level.id} value={level.id}>{level.levelName} (¥{level.price})</Select.Option>)}
        </Select>
      </Form.Item>}
      {editType === 'extraQuota' && <>
        <Text type="secondary">设置调整后的额外额度总额；填写 100 表示总额为 100。</Text>
        {quotaFields.map(([field, label]) => <Form.Item key={field} name={field} label={label}
          extra={`原额外额度 ${editingUser?.[field] ?? 0} → 新额外额度 ${values?.[field] ?? '待填写'}`}
          rules={[{ required: true, message: '请输入额外额度总额' }, { validator: async (_, value: unknown) => {
            if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('请输入非负整数');
          } }]}><InputNumber min={0} max={Number.MAX_SAFE_INTEGER} style={{ width: '100%' }} /></Form.Item>)}
      </>}
      {editType === 'balance' && <>
        <Form.Item name="amount" label="充值金额（元）" rules={[{ required: true, message: '请输入充值金额' }, {
          validator: async (_, value: unknown) => { yuanToFen(value as string); },
        }]}><InputNumber stringMode min="0.01" step="0.01" style={{ width: '100%' }} /></Form.Item>
        <Form.Item name="description" label="备注"><Input maxLength={200} /></Form.Item>
      </>}
    </Form>
  </>;
  const editTitle = editingUser ? `${editType === 'level' ? '修改会员等级' : editType === 'extraQuota' ? '修改额外额度' : '充值余额'} · ${accountName(editingUser)}（ID ${editingUser.userId}）` : '';
  const saveDisabled = !actorReady || checkingStatus || (uncertain && !statusChecked) || (editType === 'level' && (levelsLoading || !!levelsError)) || !!listError;

  return <div className="workspace-collection"><Card>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
      <Title level={1} className="collection-title">用户会员管理</Title>
      <Button icon={<ReloadOutlined />} size="small" aria-label="刷新用户列表" onClick={fetchUsers} loading={loading} disabled={saving} type="text" title="刷新用户列表" />
    </div>
    <Space wrap style={{ marginBottom: 16, width: '100%' }}>
      <Input.Search aria-label="搜索用户" placeholder="搜索账号、昵称、邮箱或用户 ID" allowClear value={search}
        onChange={event => { setSearch(event.target.value); setPage(1); }} style={{ width: isMobile ? 'min(280px, 65vw)' : 320 }} />
      <Select aria-label="每页用户数" value={pageSize} onChange={value => { setPageSize(value); setPage(1); }}
        options={[10, 20, 50, 100].map(value => ({ value, label: `${value} 条/页` }))} />
    </Space>
    {listError && <Alert type="error" showIcon message={`用户列表加载失败：${listError}`} action={<Button onClick={fetchUsers} loading={loading}>重新加载用户</Button>} style={{ marginBottom: 16 }} />}
    <Table columns={displayColumns} dataSource={filteredUsers} rowKey="userId" loading={loading} size={isMobile ? 'small' : 'middle'}
      scroll={isMobile ? undefined : { x: 1450 }}
      locale={{ emptyText: listError ? '用户列表暂不可用，请重新加载' : normalizedSearch ? '没有匹配的用户' : '暂无用户' }}
      pagination={{ current: page, pageSize, onChange: setPage, simple: isMobile, showSizeChanger: false, showTotal: total => `共 ${total} 个用户` }} />
  </Card>
    {isMobile ? <M5BottomSheet open={editType !== ''} onClose={closeEdit} title={editTitle} footer={<>
      <Button disabled={locked} onClick={closeEdit} style={{ flex: 1, height: 44 }}>取消</Button>
      <Button type="primary" aria-label={uncertain ? '重试本次充值' : '确认保存'} disabled={saveDisabled} loading={saving} onClick={handleSave} style={{ flex: 1, height: 44 }}>{uncertain ? '重试本次充值' : '确认保存'}</Button>
    </>}>{renderEditContent()}</M5BottomSheet> : <Modal title={editTitle} open={editType !== ''} onOk={handleSave} onCancel={closeEdit} width={540}
      okText={uncertain ? '重试本次充值' : '确认保存'} cancelText="取消" confirmLoading={saving} okButtonProps={{ disabled: saveDisabled, 'aria-label': uncertain ? '重试本次充值' : '确认保存' }}
      cancelButtonProps={{ disabled: locked }} closable={!locked} maskClosable={!locked} keyboard={!locked}>
      {renderEditContent()}
    </Modal>}
    <Modal title={`会员详情 · ${editingUser ? accountName(editingUser) : ''}`} open={detailVisible}
      onCancel={() => { setDetailVisible(false); setEditingUser(null); }} footer={null} width={700}>
      {editingUser && <>{renderIdentity(editingUser)}<Tabs items={[
        { key: 'basic', label: '基本信息', children: <Descriptions column={isMobile ? 1 : 2} bordered size="small">
          <Descriptions.Item label="用户ID">{editingUser.userId}</Descriptions.Item>
          <Descriptions.Item label="会员等级"><Tag color="blue">{editingUser.levelName}</Tag></Descriptions.Item>
          <Descriptions.Item label="余额">{formatMoney(editingUser.balance)}</Descriptions.Item>
          {inviteEnabled && <Descriptions.Item label="邀请码">{editingUser.inviteCode || '—'}</Descriptions.Item>}
          {inviteEnabled && <Descriptions.Item label="邀请人数">{editingUser.inviteCount ?? 0}</Descriptions.Item>}
          {inviteEnabled && <Descriptions.Item label="邀请人">{editingUser.invitedBy ?? '—'}</Descriptions.Item>}
          <Descriptions.Item label="到期时间">{editingUser.memberExpiresAt || (editingUser.level === 5 ? '永久' : '未设置')}</Descriptions.Item>
          <Descriptions.Item label="创建时间">{editingUser.createdAt}</Descriptions.Item>
        </Descriptions> },
        { key: 'quota', label: '额度使用', children: <Descriptions column={isMobile ? 1 : 2} bordered size="small">
          <Descriptions.Item label="应用额度">{editingUser.appUsed ?? 0} / {formatQuota(editingUser.appTotal)}</Descriptions.Item>
          <Descriptions.Item label="额外应用额度">{editingUser.extraAppQuota ?? 0}</Descriptions.Item>
          <Descriptions.Item label="卡密额度">{editingUser.licenseUsed ?? 0} / {formatQuota(editingUser.licenseTotal)}</Descriptions.Item>
          <Descriptions.Item label="额外卡密额度">{editingUser.extraLicenseQuota ?? 0}</Descriptions.Item>
          <Descriptions.Item label="终端用户额度">{editingUser.userRegisterUsed ?? 0} / {formatQuota(editingUser.userRegisterTotal)}</Descriptions.Item>
          <Descriptions.Item label="额外终端用户额度">{editingUser.extraUserRegisterQuota ?? 0}</Descriptions.Item>
          <Descriptions.Item label="流量额度">{formatBytes(editingUser.trafficUsed)} / {formatBytes(editingUser.trafficTotal)}</Descriptions.Item>
          <Descriptions.Item label="额外流量额度">{formatBytes(editingUser.extraTrafficQuota)}</Descriptions.Item>
        </Descriptions> },
        { key: 'checkin', label: '签到信息', children: <Descriptions column={isMobile ? 1 : 2} bordered size="small">
          <Descriptions.Item label="连续签到天数">{editingUser.consecutiveCheckinDays ?? 0}</Descriptions.Item>
          <Descriptions.Item label="累计签到天数">{editingUser.totalCheckinDays ?? 0}</Descriptions.Item>
          <Descriptions.Item label="最后签到日期">{editingUser.lastCheckinDate || '—'}</Descriptions.Item>
        </Descriptions> },
      ]} /></>}
    </Modal>
  </div>;
};

export default UserMembershipPage;
