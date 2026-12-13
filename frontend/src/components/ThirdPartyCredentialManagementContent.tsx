import React, { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import type { UserInfo } from '../services/userService';
import {
  Badge,
  Checkbox,
  Button,
  Collapse,
  Spin,
  Col,
  Form,
  Input,
  InputNumber,
  Dropdown,
  Alert,
  Divider,
  Popover,
  Row,
  message,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  Pagination,
  type MenuProps,
  Grid,
} from 'antd';
import { PlusOutlined, ReloadOutlined, KeyOutlined, CopyOutlined, EyeOutlined, EyeInvisibleOutlined, MoreOutlined, DeleteOutlined, EditOutlined } from '@ant-design/icons';
import { ListEmpty, ListFilters, ListHeading, ListSearch } from './ManagementList';
import {
  createThirdPartyCredential,
  deleteThirdPartyCredential,
  getThirdPartyCredentialList,
  rotateThirdPartyCredentialSecret,
  updateThirdPartyCredential,
  type ThirdPartyCredential,
  type ThirdPartyCredentialDTO,
} from '../services/thirdPartyCredentialService';
import { getApplicationList, type Application } from '../services/applicationService';
import M5BottomSheet from './M5BottomSheet';

const { Text } = Typography;
const statusOptions = [{ label: '启用', value: 1 }, { label: '禁用', value: 0 }];

const ThirdPartyCredentialManagementContent: React.FC = () => {
  const { userInfo } = useOutletContext<{ userInfo?: UserInfo | null }>() ?? {};
  const isAdmin = !!userInfo?.roles?.some((role) => role.roleCode === 'SUPER_ADMIN' || role.roleCode === 'ADMIN');
  const hasRestrictedActions = (credential: ThirdPartyCredential) => !!(credential.allowTrial || credential.allowQuery);
  const canManageCredential = (credential: ThirdPartyCredential) => isAdmin || !hasRestrictedActions(credential);
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const listSequence = React.useRef(0);
  const [saving, setSaving] = useState(false);
  const [list, setList] = useState<ThirdPartyCredential[]>([]);
  const [apps, setApps] = useState<Application[]>([]);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingCredential, setEditingCredential] = useState<ThirdPartyCredential | null>(null);
  const [secretVisible, setSecretVisible] = useState(false);
  const [latestSecret, setLatestSecret] = useState<{ apiKey: string; apiSecret: string } | null>(null);
  const [showSecret, setShowSecret] = useState<Record<number, boolean>>({});
  const [rotatedSecretMap, setRotatedSecretMap] = useState<Record<number, string>>({});
  const [form] = Form.useForm<ThirdPartyCredentialDTO>();
  const [pagination, setPagination] = useState({ current: 1, pageSize: 10, total: 0 });
  const [filters, setFilters] = useState<{ appId?: number; status?: number; name?: string }>({});
  const [nameInput, setNameInput] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [listFilterForm] = Form.useForm();

  const fetchApps = async () => {
    try {
      const res = await getApplicationList({ current: 1, size: 1000 });
      if (res.code === 200) {
        setApps(res.data?.records || []);
      }
    } catch {
      // ignore
    }
  };

  const fetchData = async (page = pagination.current, size = pagination.pageSize, query = filters) => {
    const sequence = ++listSequence.current;
    setLoading(true);
    setLoadError('');
    try {
      const res = await getThirdPartyCredentialList({
        current: page,
        size,
        ...query,
      });
      if (sequence !== listSequence.current) return;
      if (res.code === 200 && res.data) {
        setList(res.data.records || []);
        setPagination({
          current: res.data.current || page,
          pageSize: res.data.size || size,
          total: res.data.total || 0,
        });
      } else {
        setLoadError(res.message || '凭证列表加载失败');
      }
    } catch {
      if (sequence === listSequence.current) setLoadError('凭证列表加载失败');
    } finally {
      if (sequence === listSequence.current) setLoading(false);
    }
  };

  useEffect(() => {
    fetchApps();
    fetchData(1, pagination.pageSize, {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setNameInput(filters.name ?? '');
  }, [filters.name]);

  const activeAdvancedFilterCount = [
    filters.appId,
    filters.status,
  ].filter((v) => v !== undefined && v !== null).length;

  const syncListFilterFormFromFilters = () => {
    listFilterForm.setFieldsValue({
      appId: filters.appId,
      status: filters.status,
    });
  };

  const handleAdvancedFilterQuery = async () => {
    const v = await listFilterForm.validateFields();
    const next = { ...filters };
    if (v.appId != null) {
      next.appId = v.appId;
    } else {
      delete next.appId;
    }
    if (v.status != null) {
      next.status = v.status;
    } else {
      delete next.status;
    }
    setFilters(next);
    fetchData(1, pagination.pageSize, next);
    setFiltersOpen(false);
  };

  const handleAdvancedFilterReset = () => {
    listFilterForm.resetFields();
    const next = { ...filters };
    delete next.appId;
    delete next.status;
    setFilters(next);
    fetchData(1, pagination.pageSize, next);
    setFiltersOpen(false);
  };

  const applyNameSearch = (raw?: string) => {
    const trimmed = (raw ?? nameInput).trim();
    const next = { ...filters };
    if (trimmed) {
      next.name = trimmed;
    } else {
      delete next.name;
    }
    setFilters(next);
    fetchData(1, pagination.pageSize, next);
  };

  const onCreate = async () => {
    if (saving) return;
    try {
      const v = await form.validateFields();
      const payload: ThirdPartyCredentialDTO = {
        appIds: v.appIds,
        name: v.name,
        allowedIps: v.allowedIps,
        dailyLimit: v.dailyLimit,
        totalCallLimit: v.totalCallLimit,
        totalDaysLimit: v.totalDaysLimit,
        status: v.status,
        remark: v.remark,
        ...(isAdmin ? { allowTrial: !!v.allowTrial, allowQuery: !!v.allowQuery } : {}),
      };
      setSaving(true);
      const res = editingCredential
        ? await updateThirdPartyCredential(editingCredential.id, payload)
        : await createThirdPartyCredential(payload);
      if (res.code === 200) {
        message.success(editingCredential ? '更新成功' : '创建成功');
        const created = res.data;
        const createdSecret = created?.apiSecret;
        if (!editingCredential && createdSecret) {
          setLatestSecret({ apiKey: created.apiKey, apiSecret: createdSecret });
          setSecretVisible(true);
          setRotatedSecretMap((prev) => ({ ...prev, [created.id]: createdSecret }));
        }
        setModalVisible(false);
        setEditingCredential(null);
        form.resetFields();
        fetchData();
      } else {
        message.error(res.message || (editingCredential ? '更新失败' : '创建失败'));
      }
    } catch (error) {
      if (!(error && typeof error === 'object' && 'errorFields' in error)) {
        message.error('保存失败，请重试');
      }
    } finally {
      setSaving(false);
    }
  };

  const onEdit = (row: ThirdPartyCredential) => {
    if (!canManageCredential(row)) return;
    setEditingCredential(row);
    form.setFieldsValue({
      appIds: row.appIds?.length ? row.appIds : [row.appId],
      name: row.name,
      allowedIps: row.allowedIps,
      allowTrial: !!row.allowTrial,
      allowQuery: !!row.allowQuery,
      dailyLimit: row.dailyLimit,
      totalCallLimit: row.totalCallLimit,
      totalDaysLimit: row.totalDaysLimit,
      status: row.status,
      remark: row.remark,
    });
    setModalVisible(true);
  };

  const onDelete = async (id: number) => {
    const res = await deleteThirdPartyCredential(id);
    if (res.code === 200) {
      message.success('删除成功');
      fetchData(list.length === 1 ? Math.max(1, pagination.current - 1) : pagination.current);
    } else {
      message.error(res.message || '删除失败');
    }
  };

  const confirmDelete = (id: number) => {
    Modal.confirm({
      title: '确认删除该凭证？',
      content: '删除后无法恢复，请谨慎操作。',
      okText: '确认删除',
      okType: 'danger',
      cancelText: '取消',
      onOk: () => onDelete(id),
    });
  };

  const onRotate = async (id: number) => {
    const res = await rotateThirdPartyCredentialSecret(id);
    if (res.code === 200) {
      message.success('Secret已重置');
      const row = res.data as ThirdPartyCredential;
      if (row?.apiSecret) {
        setRotatedSecretMap((prev) => ({ ...prev, [id]: row.apiSecret as string }));
        setShowSecret((prev) => ({ ...prev, [id]: false }));
      }
      setLatestSecret({
        apiKey: row.apiKey,
        apiSecret: row.apiSecret || '',
      });
      setSecretVisible(true);
      fetchData();
    } else {
      message.error(res.message || '重置失败');
    }
  };

  const copyText = async (text?: string) => {
    if (!text) {
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      message.success('复制成功');
    } catch {
      message.error('复制失败，请手动复制');
    }
  };

  const getCredentialMenuItems = (r: ThirdPartyCredential): MenuProps['items'] => [
    { key: 'edit', disabled: !canManageCredential(r), icon: <EditOutlined />, label: '编辑', onClick: () => onEdit(r) },
    { key: 'rotate', disabled: !canManageCredential(r), icon: <KeyOutlined />, label: '重置密钥', onClick: () => {
      Modal.confirm({
        title: '重置密钥', content: `重置后，「${r.name}」的原密钥将失效，请同步更新调用方配置。`,
        okText: '确认重置', okType: 'danger', cancelText: '取消', onOk: () => onRotate(r.id),
      });
    } },
    { type: 'divider' },
    { key: 'delete', disabled: !canManageCredential(r), icon: <DeleteOutlined />, danger: true, label: '删除', onClick: () => confirmDelete(r.id) },
  ];

  const boundAppIds = (row: ThirdPartyCredential) => row.appIds?.length ? row.appIds : [row.appId];
  // 保留已绑定但不在当前应用列表中的项目，避免打开编辑表单后无意移除授权。
  const applicationOptions = [
    ...apps.map((app) => ({ label: `${app.appName} (#${app.id})`, value: app.id })),
    ...[...new Set(editingCredential ? boundAppIds(editingCredential) : [])]
      .filter((id) => !apps.some((app) => app.id === id))
      .map((id) => ({ label: `应用 #${id}（不可用）`, value: id })),
  ];
  const renderBoundApps = (row: ThirdPartyCredential) => {
    const ids = boundAppIds(row);
    const appName = (id: number) => `${apps.find(app => app.id === id)?.appName || '应用'} #${id}`;
    return (
      <div style={{ overflowWrap: 'anywhere' }}>
        {ids.slice(0, 2).map(id => <div key={id}>{appName(id)}</div>)}
        {ids.length > 2 && (
          <Popover trigger="click" title={`授权应用（${ids.length}）`} content={
            <div style={{ maxHeight: '50dvh', overflowY: 'auto', maxWidth: '70vw', overflowWrap: 'anywhere' }}>
              {ids.map(id => <div key={id}>{appName(id)}</div>)}
            </div>
          }>
            <Button size="small" type="link">查看全部 {ids.length} 个应用</Button>
          </Popover>
        )}
      </div>
    );
  };

  const renderActions = (credential: ThirdPartyCredential) => (
    <Space size={[4, 4]} wrap>
      <Tag style={{ marginInlineEnd: 0 }}>充值</Tag>
      {credential.allowTrial && <Tag color="blue" style={{ marginInlineEnd: 0 }}>申请试用</Tag>}
      {credential.allowQuery && <Tag color="blue" style={{ marginInlineEnd: 0 }}>查询授权</Tag>}
      {!isAdmin && hasRestrictedActions(credential) && <Text type="secondary">仅管理员可修改</Text>}
    </Space>
  );

  const interfacePermissions = (
    <>
      <Divider orientation="left">开放接口权限</Divider>
      <Space wrap size={[24, 8]}>
        <Form.Item name="allowTrial" valuePropName="checked" style={{ marginBottom: 8 }}>
          <Checkbox disabled={!isAdmin}>申请试用</Checkbox>
        </Form.Item>
        <Form.Item name="allowQuery" valuePropName="checked" style={{ marginBottom: 8 }}>
          <Checkbox disabled={!isAdmin}>查询授权</Checkbox>
        </Form.Item>
      </Space>
      <Text type="secondary" style={{ display: 'block' }}>{isAdmin ? '开启以上任一接口后，请填写 IP 白名单。' : '仅系统管理员可授权和管理以上接口。'}</Text>
      <Collapse ghost size="small" items={[{ key: 'rules', label: '查看调用规则', children: (
        <Text type="secondary">所有调用均需签名，按 projectKey 指定应用。充值默认开放。申请试用、查询授权需通过 IP 白名单，使用邮箱即可操作，无需用户密码或图形验证码。申请试用仍受应用试用规则限制。</Text>
      ) }]} />
    </>
  );

  const openCreate = () => {
    setEditingCredential(null);
    form.resetFields();
    form.setFieldsValue({ status: 1, allowTrial: false, allowQuery: false });
    setModalVisible(true);
  };

  const clearFilters = () => {
    setNameInput('');
    setFilters({});
    fetchData(1, pagination.pageSize, {});
  };

  const renderName = (row: ThirdPartyCredential) => {
    const secret = rotatedSecretMap[row.id];
    const visible = !!showSecret[row.id] && !!secret;
    return (
      <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
        <Text strong>{row.name || '—'}</Text> <Text type="secondary">#{row.id}</Text>
        {row.apiKey && <div>
          <Text type="secondary" copyable={{ text: row.apiKey, tooltips: ['复制 API Key', '已复制'] }}>
            Key: {row.apiKey.length > 12 ? `${row.apiKey.slice(0, 12)}…` : row.apiKey}
          </Text>
        </div>}
        {secret && <Space size={2} wrap>
          <Text type="secondary">Secret: {visible ? `${secret.slice(0, 12)}…` : '••••••••'}</Text>
          <Button type="text" size="small" aria-label={visible ? '隐藏密钥' : '显示密钥前缀'}
            icon={visible ? <EyeInvisibleOutlined /> : <EyeOutlined />} onClick={() => setShowSecret(prev => ({ ...prev, [row.id]: !prev[row.id] }))} />
          {visible && <Button type="text" size="small" aria-label="复制密钥" icon={<CopyOutlined />} onClick={() => copyText(secret)} />}
        </Space>}
      </div>
    );
  };

  const renderUsage = (row: ThirdPartyCredential) => (
    <div>
      <div>已用 {row.usedCallCount ?? 0} 次 / {row.usedDaysCount ?? 0} 天</div>
      <Popover trigger="click" title="额度上限" content={
        <div>
          <div>每日调用：{row.dailyLimit ?? '—'}</div>
          <div>总调用：{row.totalCallLimit ?? '—'}</div>
          <div>总消耗天数：{row.totalDaysLimit ?? '—'}</div>
        </div>
      }>
        <Button size="small" type="link" style={{ paddingInline: 0 }}>查看额度</Button>
      </Popover>
    </div>
  );

  const renderStatus = (row: ThirdPartyCredential) => (
    <Badge status={row.status === 1 ? 'success' : 'default'} text={row.status === 1 ? '启用' : '禁用'} />
  );

  const renderMenu = (row: ThirdPartyCredential) => (
    <Dropdown menu={{ items: getCredentialMenuItems(row) }} trigger={['click']} placement="bottomRight">
      <Button aria-label="更多操作" type="text" icon={<MoreOutlined />} />
    </Dropdown>
  );

  const credentialForm = (
    <Form
      form={form}
      layout="vertical"
      initialValues={{ status: 1, allowTrial: false, allowQuery: false }}
    >
      <Form.Item name="appIds" label="授权应用" rules={[{ required: true, type: 'array', min: 1, max: 100, message: '请选择1至100个应用' }]}
        extra="可授权多个应用，共享调用额度。">
        <Select
          mode="multiple"
          showSearch
          optionFilterProp="label"
          maxTagCount="responsive"
          options={applicationOptions}
          placeholder="可搜索并选择多个应用"
        />
      </Form.Item>
      <Form.Item name="name" label="凭证名称" rules={[{ required: true, message: '请输入凭证名称' }]}>
        <Input maxLength={120} />
      </Form.Item>
      {interfacePermissions}
      <Form.Item name="allowedIps" label="IP 白名单" dependencies={['allowTrial', 'allowQuery']}
        extra="填写服务器的公网出口 IPv4 或 IPv6，多个地址用英文逗号分隔。"
        rules={[({ getFieldValue }) => ({
          validator(_, value: string | undefined) {
            if ((getFieldValue('allowTrial') || getFieldValue('allowQuery')) && !value?.trim()) {
              return Promise.reject(new Error('开启申请试用或查询授权时，必须填写 IP 白名单'));
            }
            if (value && /[/*]/.test(value)) {
              return Promise.reject(new Error('请填写精确 IP，不支持网段或通配符'));
            }
            return Promise.resolve();
          },
        })]}>
        <Input.TextArea autoSize={{ minRows: 2, maxRows: 4 }} placeholder="例如：203.0.113.10,2001:db8::10" />
      </Form.Item>
      <Row gutter={12}>
        <Col xs={12} sm={8}><Form.Item name="dailyLimit" label="每日调用上限">
          <InputNumber min={1} style={{ width: '100%' }} />
        </Form.Item></Col>
        <Col xs={12} sm={8}><Form.Item name="totalCallLimit" label="总调用上限">
          <InputNumber min={1} style={{ width: '100%' }} />
        </Form.Item></Col>
        <Col xs={24} sm={8}><Form.Item name="totalDaysLimit" label="总消费天数上限">
          <InputNumber min={1} style={{ width: '100%' }} />
        </Form.Item></Col>
      </Row>
      <Form.Item name="status" label="状态">
        <Select options={statusOptions} />
      </Form.Item>
      <Form.Item name="remark" label="备注">
        <Input.TextArea rows={3} maxLength={500} />
      </Form.Item>
      <Text type="secondary">{editingCredential ? '调整授权应用不会改变原密钥。' : '创建后请及时保存 API Key 和 Secret。'}</Text>
    </Form>
  );

  return (
    <section className="list-workspace">
      <ListHeading title="三方凭证" total={loadError ? undefined : pagination.total}>
        <Button aria-label="刷新" title="刷新" icon={<ReloadOutlined />} disabled={loading} onClick={() => fetchData()} />
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>新增凭证</Button>
      </ListHeading>
      <ListSearch placeholder="搜索凭证名称" value={nameInput} onChange={setNameInput} onSearch={applyNameSearch}
        count={activeAdvancedFilterCount} onFilter={() => { syncListFilterFormFromFilters(); setFiltersOpen(true); }} />
      <ListFilters open={filtersOpen} onClose={() => setFiltersOpen(false)}
        onQuery={() => void handleAdvancedFilterQuery()} onReset={handleAdvancedFilterReset}>
        <Form form={listFilterForm} layout="vertical">
          <Form.Item label="应用" name="appId">
            <Select allowClear showSearch optionFilterProp="label" placeholder="全部应用" options={applicationOptions} />
          </Form.Item>
          <Form.Item label="状态" name="status">
            <Select allowClear placeholder="全部状态" options={statusOptions} />
          </Form.Item>
        </Form>
      </ListFilters>
      {loadError ? (
        <Alert type="error" showIcon message={loadError} action={<Button onClick={() => fetchData()}>重试</Button>} />
      ) : !loading && list.length === 0 ? (
        <ListEmpty label="凭证" filtered={Boolean(filters.name || activeAdvancedFilterCount)} onCreate={openCreate} onReset={clearFilters} />
      ) : isMobile ? (
        <Spin spinning={loading}>
          <div className="mgmt-mobile-list" style={{ minHeight: loading ? 100 : undefined }}>
            {list.map(row => (
              <article key={row.id} className="mgmt-mobile-card">
                <div className="mgmt-mobile-card-header">
                  {renderName(row)}
                  <Space size={4} style={{ flexShrink: 0 }}>{renderStatus(row)}{renderMenu(row)}</Space>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', gap: '8px 12px' }}>
                  <Text type="secondary">授权应用</Text>{renderBoundApps(row)}
                  <Text type="secondary">开放接口</Text>{renderActions(row)}
                  <Text type="secondary">用量</Text>{renderUsage(row)}
                </div>
              </article>
            ))}
          </div>
        </Spin>
      ) : (
        <Table<ThirdPartyCredential>
          rowKey="id" dataSource={list} loading={loading} size="middle" tableLayout="fixed"
          locale={{ emptyText: null }} pagination={false} scroll={{ x: 790 }}
          columns={[
            { title: '凭证名称', key: 'name', width: '24%', render: (_, row) => renderName(row) },
            { title: '授权应用', key: 'apps', render: (_, row) => renderBoundApps(row) },
            { title: '开放接口', key: 'actions', width: '22%', render: (_, row) => renderActions(row) },
            { title: '用量', key: 'usage', width: '19%', render: (_, row) => renderUsage(row) },
            { title: '状态', key: 'status', width: 90, render: (_, row) => renderStatus(row) },
            { title: '操作', key: 'controls', width: 72, fixed: 'right', align: 'center', render: (_, row) => renderMenu(row) },
          ]}
        />
      )}
      {!loadError && pagination.total > 0 && (
        <div className="list-pager">
          <Pagination {...pagination} onChange={(page, size) => fetchData(page, size, filters)}
            size={isMobile ? 'small' : 'default'} simple={isMobile} showSizeChanger={!isMobile} disabled={loading} />
        </div>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={modalVisible}
          onClose={() => { if (!saving) { setModalVisible(false); setEditingCredential(null); } }}
          title={editingCredential ? '编辑三方凭证' : '新增三方凭证'}
          footer={
            <>
              <Button disabled={saving} onClick={() => { setModalVisible(false); setEditingCredential(null); }} style={{ flex: 1, height: 44, borderRadius: 10 }}>取消</Button>
              <Button type="primary" loading={saving} onClick={onCreate} style={{ flex: 1, height: 44, borderRadius: 10 }}>确定</Button>
            </>
          }
        >
          {credentialForm}
        </M5BottomSheet>
      ) : (
        <Modal
          title={editingCredential ? '编辑三方凭证' : '新增三方凭证'}
          open={modalVisible}
          cancelButtonProps={{ disabled: saving }}
          onCancel={() => {
            if (saving) return;
            setModalVisible(false);
            setEditingCredential(null);
          }}
          onOk={onCreate}
          confirmLoading={saving}
          width={720}
        >
          {credentialForm}
        </Modal>
      )}
      <Modal
        title="三方凭证密钥（请立即保存）"
        open={secretVisible}
        onCancel={() => setSecretVisible(false)}
        footer={[
          <Button key="ok" type="primary" onClick={() => setSecretVisible(false)}>
            我已保存
          </Button>,
        ]}
        width={640}
      >
        <Alert
          type="warning"
          showIcon
          message="请立即复制并妥善保存"
          description="刷新页面后无法再次查看明文 Secret。若未保存，需要重置密钥并更新调用方配置。"
        />
        <Divider style={{ margin: '16px 0' }} />
        <Space direction="vertical" style={{ width: '100%' }} size={14}>
          <div>
            <Text type="secondary">API Key</Text>
            <div style={{ marginTop: 6, display: 'flex', gap: 8, alignItems: 'center' }}>
              <Input
                readOnly
                value={latestSecret?.apiKey || ''}
                style={{ fontFamily: 'Consolas, Monaco, monospace' }}
              />
              <Button icon={<CopyOutlined />} onClick={() => copyText(latestSecret?.apiKey)}>
                复制
              </Button>
            </div>
          </div>
          <div>
            <Text type="secondary">API Secret</Text>
            <div style={{ marginTop: 6, display: 'flex', gap: 8, alignItems: 'center' }}>
              <Input
                readOnly
                value={latestSecret?.apiSecret || ''}
                style={{ fontFamily: 'Consolas, Monaco, monospace' }}
              />
              <Button icon={<CopyOutlined />} onClick={() => copyText(latestSecret?.apiSecret)}>
                复制
              </Button>
            </div>
          </div>
        </Space>
      </Modal>
    </section>
  );
};

export default ThirdPartyCredentialManagementContent;
