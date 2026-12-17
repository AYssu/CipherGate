import React, { useEffect, useMemo, useState } from 'react';
import {
  Button,
  Alert,
  Checkbox,
  Spin,
  Col,
  Drawer,
  Empty,
  Dropdown,
  Form,
  Input,
  InputNumber,
  message,
  Modal,
  Row,
  Segmented,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
  Divider,
  Badge,
  Pagination,
  Grid,
  type MenuProps,
  type TableColumnsType,
} from 'antd';
import M5BottomSheet from './M5BottomSheet';
import { ListEmpty, ListFilters, ListHeading, ListSearch, SelectionBar } from './ManagementList';
import { getErrorMessage } from '../services/apiResponse';
import {
  DownOutlined,
  RightOutlined,
  CopyOutlined,
  DeleteOutlined,
  HistoryOutlined,
  ImportOutlined,
  EyeOutlined,
  MoreOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import CodeMirror from '@uiw/react-codemirror';
import { json } from '@codemirror/lang-json';
import { getAllApplicationOptions, type Application } from '../services/applicationService';
import {
  batchDeleteVariables,
  copyVariable,
  createVariable,
  deleteVariable,
  exportAppVariables,
  getVariableHistory,
  getVariableList,
  importAppVariables,
  updateVariable,
  type AppVariable,
  type AppVariableDTO,
  type AppVariableHistory,
  type AppVariableQuery,
  type VariableType,
} from '../services/appVariableService';

const { Text } = Typography;
const { TextArea } = Input;

const VARIABLE_TYPE_OPTIONS: Array<{ value: VariableType; label: string }> = [
  { value: 'STRING', label: '字符串' },
  { value: 'NUMBER', label: '数字' },
  { value: 'BOOLEAN', label: '布尔' },
  { value: 'JSON', label: 'JSON' },
  { value: 'ARRAY', label: '数组' },
];

type VariableTemplateItem = {
  token: string;
  label: string;
  description: string;
};

const VARIABLE_TEMPLATE_GROUPS: Array<{ title: string; items: VariableTemplateItem[] }> = [
  {
    title: '时间',
    items: [
      { token: '${time}', label: '当前秒时间戳', description: '返回当前 Unix 时间戳（秒）' },
      { token: '${time_ms}', label: '当前毫秒时间戳', description: '返回当前 Unix 时间戳（毫秒）' },
      { token: '${now}', label: '当前 ISO 时间', description: '返回 UTC ISO 时间，如 2026-04-22T10:15:30Z' },
      { token: '${date(yyyy-MM-dd)}', label: '日期格式化', description: '按指定格式输出当前日期' },
      { token: '${datetime(yyyy-MM-dd HH:mm:ss)}', label: '日期时间格式化', description: '按指定格式输出当前日期时间' },
      { token: '${unix(+3600)}', label: '偏移秒时间戳', description: '在当前秒时间戳基础上加减偏移秒数' },
    ],
  },
  {
    title: '会话/用户',
    items: [
      { token: '${app.id}', label: '应用 ID', description: '当前应用 ID' },
      { token: '${app.key}', label: '应用 Key', description: '当前应用 appKey' },
      { token: '${user.id}', label: '用户 ID', description: '当前终端用户 ID' },
      { token: '${user.username}', label: '用户名', description: '当前终端用户名' },
      { token: '${user.member_expires_at}', label: '会员到期时间', description: '当前用户会员到期时间（ISO）' },
      { token: '${ws.conn_id}', label: '连接 ID', description: '当前 WebSocket 连接 ID' },
      { token: '${ws.connected_at}', label: '连接时间戳', description: 'WebSocket 建连时间戳（毫秒）' },
      { token: '${ws.online_seconds}', label: '在线秒数', description: '当前连接在线时长（秒）' },
      { token: '${client.ip}', label: '客户端 IP', description: '请求来源 IP' },
      { token: '${device.id}', label: '设备 ID', description: '设备唯一标识' },
      { token: '${device.name}', label: '设备名称', description: '设备展示名称' },
      { token: '${device.os}', label: '设备系统', description: '设备操作系统信息' },
    ],
  },
  {
    title: '登录统计',
    items: [
      { token: '${user.login_count}', label: '登录次数', description: '当前用户累计登录次数' },
      { token: '${user.last_login_at}', label: '上次登录时间', description: '当前用户上次登录时间（ISO）' },
      { token: '${user.last_login_ip}', label: '上次登录 IP', description: '当前用户上次登录 IP' },
      { token: '${user.login_count+1}', label: '登录次数 +1', description: '在登录次数基础上加 1（展示视角）' },
    ],
  },
  {
    title: '随机/编码',
    items: [
      { token: '${rand.int(1000,9999)}', label: '随机整数', description: '生成指定范围内随机整数' },
      { token: '${rand.str(16)}', label: '随机字符串', description: '生成指定长度随机字母数字串' },
      { token: '${uuid}', label: 'UUID', description: '生成随机 UUID' },
      { token: '${nonce(16)}', label: '随机 nonce', description: '生成指定长度随机 nonce' },
      { token: '${sha256(text)}', label: 'SHA-256', description: '对参数文本做 SHA-256 哈希（十六进制）' },
      { token: '${base64(text)}', label: 'Base64', description: '对参数文本做 Base64 编码' },
      { token: '${urlencode(text)}', label: 'URL 编码', description: '对参数文本做 URL 编码' },
    ],
  },
  {
    title: '字符串/条件',
    items: [
      { token: '${upper(x)}', label: '转大写', description: '将参数转为大写' },
      { token: '${lower(x)}', label: '转小写', description: '将参数转为小写' },
      { token: '${trim(x)}', label: '去空格', description: '去除参数首尾空白' },
      { token: '${substr(x,0,8)}', label: '截取子串', description: '按起止下标截取字符串' },
      { token: '${replace(x,a,b)}', label: '替换文本', description: '将文本中的 a 替换为 b' },
      { token: '${user.member_expires_at|2099-12-31 23:59:59}', label: '默认值', description: '左值为空时使用默认值' },
      { token: '${if(user.login_count>10,VIP,NORMAL)}', label: '条件判断', description: '满足条件返回第一个值，否则返回第二个值' },
    ],
  },
];

const AppVariableManagementContent: React.FC = () => {
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const listSequence = React.useRef(0);
  const [variables, setVariables] = useState<AppVariable[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);

  const [listFilterForm] = Form.useForm<Pick<AppVariableQuery, 'appId' | 'variableType'>>();
  const [editForm] = Form.useForm<AppVariableDTO>();
  const [listFilters, setListFilters] = useState<Pick<AppVariableQuery, 'appId' | 'variableType'>>({});

  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 10,
    total: 0,
  });

  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editingVariable, setEditingVariable] = useState<AppVariable | null>(null);

  const [historyVisible, setHistoryVisible] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyRecords, setHistoryRecords] = useState<AppVariableHistory[]>([]);
  const [historyPagination, setHistoryPagination] = useState({ current: 1, pageSize: 10, total: 0 });
  const [historyVariable, setHistoryVariable] = useState<AppVariable | null>(null);

  const [importVisible, setImportVisible] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importAppId, setImportAppId] = useState<number>();
  const [importText, setImportText] = useState('');
  const [previewVisible, setPreviewVisible] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const previewSequence = React.useRef(0);
  const historySequence = React.useRef(0);
  const [previewText, setPreviewText] = useState('');
  const [previewAppId, setPreviewAppId] = useState<number | null>(null);
  const [variableNameInput, setVariableNameInput] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [templateGroupTitle, setTemplateGroupTitle] = useState<string>(VARIABLE_TEMPLATE_GROUPS[0].title);
  const [templatePanelOpen, setTemplatePanelOpen] = useState(false);
  const currentVariableValue = Form.useWatch('variableValue', editForm) as string | undefined;

  const activeAdvancedFilterCount = [listFilters.appId, listFilters.variableType].filter(
    (v) => v !== undefined && v !== null
  ).length;

  const fetchApplications = async () => {
    try {
      const res = await getAllApplicationOptions();
      if (res.code === 200) {
        setApplications(res.data?.records || []);
      }
    } catch (e) {
      console.error(e);
    }
  };

  type FetchVariablesOpts = {
    listFiltersOverride?: Pick<AppVariableQuery, 'appId' | 'variableType'>;
    variableNameOverride?: string;
  };

  const fetchVariables = async (
    page = pagination.current,
    size = pagination.pageSize,
    opts?: FetchVariablesOpts
  ) => {
    const sequence = ++listSequence.current;
    setLoading(true);
    setLoadError('');
    try {
      const lf = opts?.listFiltersOverride ?? listFilters;
      const nameTrim =
        opts?.variableNameOverride !== undefined
          ? opts.variableNameOverride.trim()
          : variableNameInput.trim();
      const params: AppVariableQuery = {
        appId: lf.appId,
        variableType: lf.variableType,
        ...(nameTrim ? { variableName: nameTrim } : {}),
        current: page,
        size,
      };

      const res = await getVariableList(params);
      if (sequence !== listSequence.current) return;
      if (res.code === 200 && res.data) {
        setVariables(res.data.records || []);
        setPagination({
          current: res.data.current || page,
          pageSize: res.data.size || size,
          total: res.data.total || 0,
        });
      } else {
        setLoadError(res.message || '变量列表加载失败');
      }
    } catch (e) {
      if (sequence === listSequence.current) setLoadError(getErrorMessage(e, '变量列表加载失败'));
    } finally {
      if (sequence === listSequence.current) setLoading(false);
    }
  };

  useEffect(() => {
    fetchApplications();
    fetchVariables(1, pagination.pageSize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const syncListFilterFormFromListFilters = () => {
    listFilterForm.setFieldsValue({
      appId: listFilters.appId,
      variableType: listFilters.variableType,
    });
  };

  const applyFilters = (next: typeof listFilters, name = variableNameInput) => {
    setListFilters(next);
    setVariableNameInput(name);
    setSelectedRowKeys([]);
    fetchVariables(1, pagination.pageSize, { listFiltersOverride: next, variableNameOverride: name });
    setFiltersOpen(false);
  };

  const openFilters = () => {
    syncListFilterFormFromListFilters();
    setFiltersOpen(true);
  };

  const appOptions = useMemo(
    () =>
      applications.map((a) => ({
        label: `${a.appName} (ID: ${a.id})`,
        value: a.id,
      })),
    [applications]
  );

  const getTypeTag = (type: VariableType) => <Tag>{VARIABLE_TYPE_OPTIONS.find(option => option.value === type)?.label ?? type}</Tag>;

  const formatTime = (text?: string) => {
    if (!text) return '-';
    return new Date(text).toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const insertTemplateToVariableValue = (template: string) => {
    const current = (editForm.getFieldValue('variableValue') ?? '') as string;
    const next = current ? `${current}${current.endsWith(' ') ? '' : ' '}${template}` : template;
    editForm.setFieldsValue({ variableValue: next });
  };

  const activeTemplateGroup = useMemo(
    () => VARIABLE_TEMPLATE_GROUPS.find((group) => group.title === templateGroupTitle) ?? VARIABLE_TEMPLATE_GROUPS[0],
    [templateGroupTitle]
  );

  const variableValuePreviewParts = useMemo(() => {
    const text = currentVariableValue ?? '';
    const regex = /\$\{[^{}]+\}/g;
    const parts: Array<{ type: 'text' | 'token'; value: string }> = [];
    let last = 0;
    for (const match of text.matchAll(regex)) {
      const idx = match.index ?? 0;
      if (idx > last) {
        parts.push({ type: 'text', value: text.slice(last, idx) });
      }
      parts.push({ type: 'token', value: match[0] });
      last = idx + match[0].length;
    }
    if (last < text.length) {
      parts.push({ type: 'text', value: text.slice(last) });
    }
    return parts;
  }, [currentVariableValue]);

  const handleOpenEdit = (record?: AppVariable) => {
    setEditingVariable(record || null);
    if (record) {
      editForm.setFieldsValue({
        id: record.id,
        appId: record.appId,
        variableName: record.variableName,
        displayName: record.displayName,
        description: record.description,
        variableType: record.variableType,
        variableValue: record.variableValue,
        required: record.required,
        sortOrder: record.sortOrder,
        validationRules: record.validationRules,
        options: record.options,
        enabled: record.enabled,
        version: record.version,
        tags: record.tags,
        changeReason: '',
      });
      editForm.setFieldValue('metadata', record.metadata);
    } else {
      editForm.resetFields();
      editForm.setFieldsValue({
        appId: listFilters.appId,
        variableType: listFilters.variableType ?? 'STRING',
        enabled: true,
        required: false,
        sortOrder: 0,
      });
    }
    setEditModalVisible(true);
  };

  const handleSubmitEdit = async () => {
    try {
      const values = await editForm.validateFields();
      const dto: AppVariableDTO = { ...values };

      if (editingVariable) {
        const res = await updateVariable(editingVariable.id, dto);
        if (res.code === 200) {
          message.success('变量更新成功');
          setEditModalVisible(false);
          fetchVariables(pagination.current, pagination.pageSize);
        } else {
          message.error(res.message || '变量更新失败');
        }
      } else {
        const res = await createVariable(dto);
        if (res.code === 200) {
          message.success('变量创建成功');
          setEditModalVisible(false);
          fetchVariables(1, pagination.pageSize);
        } else {
          message.error(res.message || '变量创建失败');
        }
      }
    } catch (e) {
      // validateFields 会抛错，这里不需要 message.error
      console.error(e);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      const res = await deleteVariable(id);
      if (res.code === 200) {
        message.success('删除成功');
        setSelectedRowKeys(previous => previous.filter(key => key !== id));
        fetchVariables(variables.length === 1 ? Math.max(1, pagination.current - 1) : pagination.current);
      } else {
        message.error(res.message || '删除失败');
      }
    } catch (e) {
      console.error(e);
      message.error(getErrorMessage(e, '删除失败'));
    }
  };

  const handleBatchDelete = async () => {
    const ids = selectedRowKeys.map((k) => Number(k)).filter((n) => !Number.isNaN(n));
    if (ids.length === 0) return;
    Modal.confirm({
      title: '批量删除',
      content: `确定要删除选中的 ${ids.length} 个变量吗？`,
      okText: '确定',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        try {
          const res = await batchDeleteVariables(ids);
          if (res.code === 200) {
            message.success('批量删除成功');
            setSelectedRowKeys([]);
            fetchVariables(1);
          } else {
            message.error(res.message || '批量删除失败');
          }
        } catch (e) {
          console.error(e);
          message.error(getErrorMessage(e, '批量删除失败'));
        }
      },
    });
  };

  const handleCopyVariable = async (record: AppVariable) => {
    let newName = `${record.variableName}_copy`;
    Modal.confirm({
      title: '复制变量',
      content: (
        <div>
          <div style={{ marginBottom: 8 }}>
            <Text type="secondary">源变量：</Text> <Text strong>{record.variableName}</Text>
          </div>
          <Input defaultValue={newName} onChange={(e) => (newName = e.target.value)} placeholder="请输入新变量名" />
        </div>
      ),
      okText: '确定',
      cancelText: '取消',
      onOk: async () => {
        if (!newName || !newName.trim()) {
          message.error('新变量名不能为空');
          return Promise.reject();
        }
        const res = await copyVariable(record.id, newName.trim());
        if (res.code === 200) {
          message.success('复制成功');
          fetchVariables(pagination.current, pagination.pageSize);
          return;
        }
        message.error(res.message || '复制失败');
        return Promise.reject();
      },
    });
  };

  const openHistory = async (record: AppVariable) => {
    setHistoryRecords([]);
    setHistoryVariable(record);
    setHistoryVisible(true);
    await fetchHistory(record, 1, historyPagination.pageSize);
  };

  const fetchHistory = async (record: AppVariable, current = 1, size = 10) => {
    const sequence = ++historySequence.current;
    setHistoryLoading(true);
    try {
      const res = await getVariableHistory(record.id, current, size);
      if (sequence !== historySequence.current) return;
      if (res.code === 200 && res.data) {
        setHistoryRecords(res.data.records || []);
        setHistoryPagination({
          current: res.data.current || current,
          pageSize: res.data.size || size,
          total: res.data.total || 0,
        });
      }
    } catch (e) {
      console.error(e);
      message.error(getErrorMessage(e, '获取历史记录失败'));
    } finally {
      if (sequence === historySequence.current) setHistoryLoading(false);
    }
  };

  const handlePreviewVariables = async (appId = listFilters.appId) => {
    setPreviewVisible(true);
    setPreviewAppId(appId ?? null);
    if (!appId) {
      ++previewSequence.current;
      setPreviewText('');
      setPreviewLoading(false);
      return;
    }
    const sequence = ++previewSequence.current;
    setPreviewText('');
    setPreviewLoading(true);
    try {
      const res = await exportAppVariables(appId, { format: 'json' });
      if (sequence !== previewSequence.current) return;
      if (res.code === 200) {
        const raw = res.data || '{}';
        try {
          const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
          setPreviewText(JSON.stringify(parsed ?? {}, null, 2));
        } catch {
          setPreviewText(String(raw));
        }
      } else {
        message.error(res.message || '预览加载失败');
        setPreviewText('');
      }
    } catch (e) {
      if (sequence !== previewSequence.current) return;
      message.error(getErrorMessage(e, '预览加载失败'));
      setPreviewText('');
    } finally {
      if (sequence === previewSequence.current) setPreviewLoading(false);
    }
  };

  const handleImport = async () => {
    if (importing) return;
    const appId = importAppId;
    if (!appId) {
      message.warning('请选择应用');
      return;
    }
    if (!importText.trim()) {
      message.warning('请输入要导入的配置内容');
      return;
    }
    setImporting(true);
    try {
      const res = await importAppVariables(appId, importText, { format: 'json' });
      if (res.code === 200) {
        message.success('导入成功');
        setImportVisible(false);
        setImportText('');
        applyFilters({ appId }, '');
      } else {
        message.error(res.message || '导入失败');
      }
    } catch (e) {
      console.error(e);
      message.error(getErrorMessage(e, '导入失败'));
    } finally {
      setImporting(false);
    }
  };

  const renderActions = (record: AppVariable) => {
    const items: MenuProps['items'] = [
      {
        key: 'copy',
        icon: <CopyOutlined />,
        label: '复制',
        onClick: () => handleCopyVariable(record),
      },
      {
        key: 'history',
        icon: <HistoryOutlined />,
        label: '历史记录',
        onClick: () => openHistory(record),
      },
      { type: 'divider' },
      {
        key: 'delete',
        icon: <DeleteOutlined />,
        label: '删除',
        danger: true,
        onClick: () => {
          Modal.confirm({
            title: '删除变量',
            content: `确定要删除变量 "${record.variableName}" 吗？`,
            okText: '确定',
            okType: 'danger',
            cancelText: '取消',
            onOk: () => handleDelete(record.id),
          });
        },
      },
    ];

    return (
      <Space size={0}>
        <Button type="link" aria-label={`编辑 ${record.variableName}`} onClick={() => handleOpenEdit(record)}>编辑</Button>
        <Dropdown menu={{ items }} trigger={['click']} placement="bottomRight">
          <Button type="text" aria-label={`${record.variableName} 更多操作`} icon={<MoreOutlined />} />
        </Dropdown>
      </Space>
    );
  };

  const renderName = (record: AppVariable) => (
    <div style={{ overflowWrap: 'anywhere' }}>
      <Text strong copyable={{ text: record.variableName, tooltips: ['复制变量名', '已复制'] }}>{record.variableName}</Text>
      {record.displayName && <div><Text type="secondary">{record.displayName}</Text></div>}
    </div>
  );
  const renderStatus = (record: AppVariable) => (
    <Badge status={record.enabled ? 'success' : 'default'} text={record.enabled ? '启用' : '停用'} />
  );
  const appLabel = (id: number) => appOptions.find(option => option.value === id)?.label ?? `应用 #${id}`;
  const columns: TableColumnsType<AppVariable> = [
    { title: '变量名 / 显示名', key: 'name', render: (_, record) => renderName(record) },
    { title: '应用', key: 'appName', width: '21%', render: (_, record) => record.appName ? `${record.appName} #${record.appId}` : appLabel(record.appId) },
    { title: '类型', dataIndex: 'variableType', width: 96, render: getTypeTag },
    { title: '状态', key: 'status', width: 86, render: (_, record) => renderStatus(record) },
    { title: '更新时间', dataIndex: 'updatedAt', width: 166, render: formatTime },
    { title: '操作', key: 'action', fixed: 'right', width: 125, render: (_, record) => renderActions(record) },
  ];

  const historyColumns: TableColumnsType<AppVariableHistory> = [
    {
      title: '操作',
      dataIndex: 'operationType',
      key: 'operationType',
      width: 90,
      render: (t: AppVariableHistory['operationType']) => {
        const map: Record<string, { color: string; text: string }> = {
          CREATE: { color: 'green', text: '新建' },
          UPDATE: { color: 'blue', text: '更新' },
          DELETE: { color: 'red', text: '删除' },
        };
        const item = map[t] || { color: 'default', text: t };
        return <Tag color={item.color}>{item.text}</Tag>;
      },
    },
    {
      title: '原因',
      dataIndex: 'changeReason',
      key: 'changeReason',
      ellipsis: true as const,
      render: (t: string) => <Text>{t || '-'}</Text>,
    },
    {
      title: '时间',
      dataIndex: 'operatedAt',
      key: 'operatedAt',
      width: 160,
      render: (t: string) => <Text style={{ fontSize: 12 }}>{formatTime(t)}</Text>,
    },
  ];

  const variableForm = (
    <Form
      form={editForm}
      layout="vertical"
      colon={false}
      initialValues={{
        enabled: true,
        required: false,
        sortOrder: 0,
        variableType: 'STRING',
      }}
    >
      <Divider orientation="left" style={{ marginTop: 0 }}>基本信息</Divider>
      <Row gutter={16}>
        <Col span={24}>
          <Form.Item
            label="应用"
            name="appId"
            rules={[{ required: true, message: '请选择应用' }]}
          >
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="选择应用"
              options={appOptions}
              disabled={!!editingVariable}
            />
          </Form.Item>
        </Col>
      </Row>

      <Row gutter={16}>
        <Col span={12}>
          <Form.Item
            label="变量名"
            name="variableName"
            rules={[
              { required: true, message: '请输入变量名' },
            ]}
          >
            <Input placeholder="如：API_URL" disabled={!!editingVariable} />
          </Form.Item>
        </Col>
        <Col span={12}>
          <Form.Item label="显示名" name="displayName" rules={[{ required: true, message: '请输入显示名' }]}>
            <Input placeholder="用于界面展示" />
          </Form.Item>
        </Col>
      </Row>

      <Divider orientation="left">配置</Divider>
      <Row gutter={16}>
        <Col xs={24} sm={8}>
          <Form.Item label="类型" name="variableType" rules={[{ required: true, message: '请选择类型' }]}>
            <Select options={VARIABLE_TYPE_OPTIONS} />
          </Form.Item>
        </Col>
        <Col xs={12} sm={8}>
          <Form.Item label="排序" name="sortOrder">
            <InputNumber min={0} placeholder="0" style={{ width: '100%' }} />
          </Form.Item>
        </Col>
        <Col xs={12} sm={8}>
          <Form.Item label="启用" name="enabled">
            <Select
              options={[
                { value: true, label: '启用' },
                { value: false, label: '停用' },
              ]}
            />
          </Form.Item>
        </Col>
      </Row>

      <Form.Item label="变量值" name="variableValue">
        <TextArea
          placeholder="请输入变量值"
          autoSize={{ minRows: 3, maxRows: 10 }}
          style={{ fontFamily: 'Consolas, Monaco, monospace', backgroundColor: '#fafafa' }}
        />
      </Form.Item>
      <div
        style={{
          marginTop: -6,
          marginBottom: 12,
          border: '1px solid #e5e7eb',
          borderRadius: 8,
          background: '#fafbfc',
          padding: 12,
        }}
      >
        <Row justify="space-between" align="middle" style={{ marginBottom: 10 }}>
          <Button
            type="text"
            size="small"
            icon={templatePanelOpen ? <DownOutlined /> : <RightOutlined />}
            onClick={() => setTemplatePanelOpen((v) => !v)}
            style={{ paddingInline: 0, fontWeight: 600 }}
          >
            快捷插入
          </Button>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {templatePanelOpen ? '点击项可追加到变量值' : '点击左侧展开'}
          </Text>
        </Row>
        {templatePanelOpen ? (
          <>
            {isMobile ? (
              <Select aria-label="模板类型" value={templateGroupTitle} style={{ width: '100%' }}
                options={VARIABLE_TEMPLATE_GROUPS.map(group => ({ label: group.title, value: group.title }))}
                onChange={setTemplateGroupTitle} />
            ) : (
              <Segmented block value={templateGroupTitle}
                options={VARIABLE_TEMPLATE_GROUPS.map(group => ({ label: group.title, value: group.title }))}
                onChange={setTemplateGroupTitle} />
            )}
            <div
              style={{
                marginTop: 10,
                maxHeight: 130,
                overflowY: 'auto',
                paddingRight: 4,
              }}
            >
              <Space size={[8, 8]} wrap>
                {activeTemplateGroup.items.map((item) => (
                  <Tooltip key={item.token} title={`${item.description} | ${item.token}`}>
                    <Tag
                      color="blue"
                      style={{
                        cursor: 'pointer',
                        userSelect: 'none',
                        borderRadius: 4,
                        paddingInline: 8,
                      }}
                      onClick={() => insertTemplateToVariableValue(item.token)}
                    >
                      {item.label}
                    </Tag>
                  </Tooltip>
                ))}
              </Space>
            </div>
          </>
        ) : null}
      </div>
      <div
        style={{
          marginTop: -6,
          marginBottom: 12,
          border: '1px dashed #d0d7de',
          borderRadius: 8,
          padding: 10,
          background: '#fff',
        }}
      >
        <Row justify="space-between" align="middle" style={{ marginBottom: 6 }}>
          <Text strong style={{ fontSize: 13 }}>
            变量值预览
          </Text>
          <Text type="secondary" style={{ fontSize: 12 }}>
            变量按原始模板保存
          </Text>
        </Row>
        <div style={{ minHeight: 26, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
          {variableValuePreviewParts.length === 0 ? (
            <Text type="secondary">暂无内容</Text>
          ) : (
            variableValuePreviewParts.map((part, idx) =>
              part.type === 'token' ? (
                <Tag key={`${part.value}-${idx}`} color="geekblue" style={{ marginInlineEnd: 4 }}>
                  {part.value}
                </Tag>
              ) : (
                <span key={`${part.value}-${idx}`}>{part.value}</span>
              )
            )
          )}
        </div>
      </div>

      <Divider orientation="left">附加信息</Divider>
      <Form.Item label="描述" name="description">
        <TextArea placeholder="可选" autoSize={{ minRows: 2, maxRows: 6 }} />
      </Form.Item>

      <Row gutter={16}>
        <Col span={12}>
          <Form.Item label="标签" name="tags">
            <Input placeholder="如：core,release（可选）" />
          </Form.Item>
        </Col>
        <Col span={12}>
          <Form.Item label="版本号" name="version">
            <Input placeholder="如：v1.0.0（可选）" />
          </Form.Item>
        </Col>
      </Row>

      <Form.Item label="变更原因" name="changeReason" tooltip="用于历史记录备注（建议填写）">
        <Input placeholder="如：上线配置/修复问题/调参等" />
      </Form.Item>
    </Form>
  );

  const openImport = () => {
    if (!importText.trim()) setImportAppId(listFilters.appId);
    setImportVisible(true);
  };
  const copyPreview = async () => {
    if (!previewText || previewLoading) return;
    try {
      await navigator.clipboard.writeText(previewText);
      message.success('已复制到剪贴板');
    } catch {
      message.error('复制失败，请手动复制');
    }
  };

  return (
    <section className="list-workspace">
      <ListHeading title="应用变量" total={loadError ? undefined : pagination.total}>
        {isMobile ? (
          <Dropdown trigger={['click']} menu={{ items: [
            { key: 'preview', icon: <EyeOutlined />, label: '变量预览', onClick: () => void handlePreviewVariables() },
            { key: 'import', icon: <ImportOutlined />, label: '导入', onClick: openImport },
          ] }}>
            <Button aria-label="更多操作" icon={<MoreOutlined />} />
          </Dropdown>
        ) : (
          <>
            <Button icon={<EyeOutlined />} onClick={() => void handlePreviewVariables()} type="text" aria-label="变量预览" title="变量预览" />
            <Button icon={<ImportOutlined />} onClick={openImport}>导入</Button>
          </>
        )}
        <Button icon={<ReloadOutlined />} aria-label="刷新" title="刷新" disabled={loading} onClick={() => fetchVariables()} type="text" />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => handleOpenEdit()}>新建变量</Button>
      </ListHeading>
      <ListSearch placeholder="搜索变量名" value={variableNameInput} onChange={setVariableNameInput}
        onSearch={value => applyFilters(listFilters, value)} count={activeAdvancedFilterCount} onFilter={openFilters}>
        {!isMobile && <Select aria-label="筛选应用" value={listFilters.appId} options={appOptions} placeholder="全部应用" allowClear
          showSearch optionFilterProp="label" onChange={appId => applyFilters({ ...listFilters, appId })} />}
      </ListSearch>
      <ListFilters open={filtersOpen} onClose={() => setFiltersOpen(false)} onQuery={() => listFilterForm.submit()} onReset={() => applyFilters({})}>
        <Form form={listFilterForm} layout="vertical" onFinish={values => applyFilters(values)}>
          <Form.Item label="应用" name="appId">
            <Select showSearch optionFilterProp="label" allowClear placeholder="全部应用" options={appOptions} />
          </Form.Item>
          <Form.Item label="类型" name="variableType">
            <Select allowClear placeholder="全部类型" options={VARIABLE_TYPE_OPTIONS} />
          </Form.Item>
        </Form>
      </ListFilters>
      {!loadError && variables.length > 0 && (
        <SelectionBar ids={variables.map(record => record.id)} selected={selectedRowKeys} onChange={setSelectedRowKeys}
          options={[{ value: 'delete', label: '批量删除' }]} onAction={() => void handleBatchDelete()} />
      )}
      {loadError ? (
        <Alert type="error" showIcon message={loadError} action={<Button onClick={() => fetchVariables()}>重试</Button>} />
      ) : !loading && !variables.length ? (
        <ListEmpty filtered={Boolean(variableNameInput.trim() || activeAdvancedFilterCount)} label="变量"
          onReset={() => applyFilters({}, '')} onCreate={() => handleOpenEdit()} />
      ) : isMobile ? (
        <Spin spinning={loading}>
          <div className="mgmt-mobile-list" style={{ minHeight: loading ? 100 : undefined }}>
            {variables.map(record => (
              <article className="mgmt-mobile-card" key={record.id} style={{ overflowWrap: 'anywhere' }}>
                <div className="mgmt-mobile-card-header">
                  <Checkbox aria-label={`选择 ${record.variableName}`} checked={selectedRowKeys.includes(record.id)}
                    style={{ flexShrink: 0, marginRight: 12 }} onChange={event => setSelectedRowKeys(event.target.checked
                      ? [...selectedRowKeys, record.id] : selectedRowKeys.filter(id => id !== record.id))} />
                  <div style={{ minWidth: 0, flex: 1 }}>{renderName(record)}</div>
                  {renderActions(record)}
                </div>
                <div><Text type="secondary">{record.appName ? `${record.appName} #${record.appId}` : appLabel(record.appId)}</Text></div>
                <Space wrap style={{ marginTop: 8 }}>
                  {getTypeTag(record.variableType)}{renderStatus(record)}<Text type="secondary">{formatTime(record.updatedAt)}</Text>
                </Space>
              </article>
            ))}
          </div>
        </Spin>
      ) : (
        <Table<AppVariable> columns={columns} dataSource={variables} rowKey="id" loading={loading} size="middle"
          rowSelection={{ selectedRowKeys, hideSelectAll: true, preserveSelectedRowKeys: true, onChange: setSelectedRowKeys }}
          pagination={false} tableLayout="fixed" scroll={{ x: 850 }} locale={{ emptyText: null }} />
      )}
      {!loadError && pagination.total > 0 && (
        <div className="list-pager">
          <Pagination {...pagination} showSizeChanger={!isMobile} simple={isMobile} disabled={loading}
            size={isMobile ? 'small' : 'default'} onChange={(page, size) => fetchVariables(page, size)} />
        </div>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={editModalVisible}
          onClose={() => setEditModalVisible(false)}
          title={editingVariable ? '编辑变量' : '新建变量'}
          footer={
            <>
              <Button style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={() => setEditModalVisible(false)}>取消</Button>
              <Button type="primary" style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={handleSubmitEdit}>确定</Button>
            </>
          }
        >
          {variableForm}
        </M5BottomSheet>
      ) : (
        <Modal
          title={editingVariable ? '编辑变量' : '新建变量'}
          open={editModalVisible}
          onOk={handleSubmitEdit}
          onCancel={() => setEditModalVisible(false)}
          okText="确定"
          cancelText="取消"
          width={780}
          styles={{ body: { maxHeight: '70vh', overflowY: 'auto', paddingRight: 8 } }}
        >
          {variableForm}
        </Modal>
      )}

      <Drawer
        title={
          <Space>
            <HistoryOutlined />
            <span>历史记录</span>
            {historyVariable ? (
              <Tag color="blue" style={{ marginLeft: 8, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                {historyVariable.variableName}
              </Tag>
            ) : null}
          </Space>
        }
        open={historyVisible}
        onClose={() => setHistoryVisible(false)}
        width={isMobile ? '100%' : 720}
      >
        {isMobile ? (
          <Spin spinning={historyLoading}>
            {!historyLoading && historyRecords.length === 0 && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无历史记录" />}
            {historyRecords.map(record => (
              <article key={record.id} className="mgmt-mobile-card" style={{ overflowWrap: 'anywhere' }}>
                <Space wrap>
                  <Text strong>{{ CREATE: '新建', UPDATE: '更新', DELETE: '删除' }[record.operationType] ?? record.operationType}</Text>
                  <Text type="secondary">{formatTime(record.operatedAt)}</Text>
                </Space>
                {record.changeReason && <div>{record.changeReason}</div>}
              </article>
            ))}
            {historyPagination.total > historyPagination.pageSize && <Pagination simple {...historyPagination}
              onChange={(page, size) => historyVariable && void fetchHistory(historyVariable, page, size)} />}
          </Spin>
        ) : <Table
          columns={historyColumns}
          dataSource={historyRecords}
          rowKey="id"
          loading={historyLoading}
          pagination={{
            ...historyPagination,
            showSizeChanger: true,
            showTotal: (total) => `共 ${total} 条`,
            onChange: (page, pageSize) => {
              if (!historyVariable) return;
              fetchHistory(historyVariable, page, pageSize);
            },
          }}
        />}
      </Drawer>

      <Modal title="导入变量配置（JSON）" open={importVisible} onOk={handleImport}
        onCancel={() => { if (!importing) setImportVisible(false); }} confirmLoading={importing} cancelButtonProps={{ disabled: importing }}
        okText="导入" cancelText="取消" width={800}
        okButtonProps={{ disabled: !importAppId || !importText.trim() }}>
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <Select disabled={importing} aria-label="导入应用" style={{ width: '100%' }} showSearch optionFilterProp="label" placeholder="选择导入应用"
            value={importAppId} options={appOptions} onChange={setImportAppId} />
          <Text type="secondary">同名变量将被更新，其余变量会新增。</Text>
          <div style={{ border: '1px solid var(--line)', borderRadius: 8, overflow: 'hidden' }}>
            <CodeMirror editable={!importing} value={importText} height="min(44dvh, 320px)" extensions={[json()]} theme="light"
              basicSetup={{ lineNumbers: true, highlightActiveLine: true, foldGutter: true }} onChange={setImportText} />
          </div>
        </Space>
      </Modal>
      <Modal title="变量预览" open={previewVisible} onOk={copyPreview} okText="复制" cancelText="关闭" width={860}
        okButtonProps={{ disabled: !previewText || previewLoading }} onCancel={() => setPreviewVisible(false)}>
        <Select aria-label="预览应用" style={{ width: '100%', marginBottom: 12 }} showSearch optionFilterProp="label"
          placeholder="选择预览应用" value={previewAppId ?? undefined} options={appOptions} onChange={id => void handlePreviewVariables(id)} />
        {previewAppId && <Spin spinning={previewLoading}>
          <div style={{ border: '1px solid var(--line)', borderRadius: 8, overflow: 'hidden' }}>
            <CodeMirror value={previewText} height="min(50dvh, 360px)" extensions={[json()]} theme="light" editable={false}
              basicSetup={{ lineNumbers: true, highlightActiveLine: true, foldGutter: true }} />
          </div>
        </Spin>}
      </Modal>
    </section>
  );
};

export default AppVariableManagementContent;
