import React, { useState, useEffect, useRef } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  Card,
  Typography,
  Space,
  Button,
  Table,
  Tag,
  Modal,
  Form,
  Input,
  Select,
  message,
  Row,
  Col,
  InputNumber,
  Divider,
  Badge,
  Avatar,
  Drawer,
  Empty,
  Segmented,
  Spin,
  Dropdown,
  Upload,
  Switch,
  Grid,
  Pagination,
  Alert,
  Progress,
  type MenuProps,
} from 'antd';
import {
  ArrowLeftOutlined,
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  ReloadOutlined,
  KeyOutlined,
  EyeOutlined,
  EyeInvisibleOutlined,
  MoreOutlined,
  PoweroffOutlined,
  CheckCircleOutlined,
  AppstoreOutlined,
  UnorderedListOutlined,
  InfoCircleOutlined,
  UserAddOutlined,
  SafetyOutlined,
  UploadOutlined,
  DownloadOutlined,
  FileZipOutlined,
  SlidersOutlined,
  TeamOutlined,
  SyncOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import M5BottomSheet from './M5BottomSheet';
import CodeMirror from '@uiw/react-codemirror';
import { json } from '@codemirror/lang-json';
import {
  getApplicationList,
  createApplication,
  updateApplication,
  deleteApplication,
  resetAppKeys,
  updateApplicationStatus,
  getEncryptionConfig,
  listEncryptionPlugins,
  patchApplication,
  uploadApplicationUpdatePackage,
  type Application,
  type ApplicationDTO,
  type ApplicationQuery,
  type EncryptionPlugin,
  type JsonObject,
  type JsonValue,
} from '../services/applicationService';
import {
  listAppAgents, deleteAppAgent,
  createAppAgent,
  updateAppAgent,
  lookupAppAgentBindUser,
  type AppAgentDTO,
  type AgentBindUserDTO,
  getAgentLedger, type AgentLedgerEntry,
  listAgentCardActivity,
  type AgentCardActivity,
} from '../services/appAgentService';
import { applicationEpayConfigApi } from '../services/applicationEpayConfigService';
import { pricingPlanApi, type PricingPlan, type PricingPlanInput } from '../services/pricingPlanService';
import { getErrorMessage } from '../services/apiResponse';
import type { Menu, UserInfo } from '../services/userService';
import type { ApplicationEpayConfig } from '../services/pricingPlanService';

import './ApplicationManagementContent.css';

const { Text } = Typography;
const APP_STATUSES = [
  { value: 1, label: '正常', status: 'success' },
  { value: 2, label: '维护', status: 'warning' },
  { value: 3, label: '停用', status: 'default' },
] as const;
const BUSINESS_MODELS: Record<number, string> = { 1: '付费', 2: '免费', 3: '试用+付费' };

function hasMenu(menus: Menu[] = [], code: string, path: string): boolean {
  return menus.some(menu => menu.menuCode.toLowerCase() === code || menu.path === path ||
    (menu.children && hasMenu(menu.children, code, path)));
}

function AppStatus({ value }: { value: number }) {
  const status = APP_STATUSES.find(item => item.value === value);
  return <Badge status={status?.status ?? 'default'} text={status?.label ?? '未知'} />;
}

function AppIcon({ app }: { app: Application }) {
  return (
    <Avatar shape="square" size={40} className="app-directory-icon" aria-hidden="true"
      src={app.iconUrl !== '/default-app-icon.png' ? app.iconUrl : undefined}>
      {Array.from(app.appName.trim())[0]?.toUpperCase() || <AppstoreOutlined />}
    </Avatar>
  );
}
const { TextArea } = Input;
function isJsonValue(value: unknown): value is JsonValue {
  return value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    || (Array.isArray(value) ? value.every(isJsonValue) : isJsonObject(value));
}
function isJsonObject(value: unknown): value is JsonObject {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every(isJsonValue);
}
function parseEncryptionConfig(raw: string): JsonObject {
  const value: unknown = JSON.parse(raw.trim() || '{}');
  if (!isJsonObject(value)) throw new Error('加密配置须为 JSON 对象，例如 {}');
  return value;
}
type PaymentFormValues = Pick<ApplicationEpayConfig, 'epayUrl' | 'epayPid' | 'epayKey'>;
type AgentQuotaRow = { keyType?: string; total?: number; price?: number };
type AgentFormValues = Omit<AppAgentDTO, 'quotas'> & { quotaRows?: AgentQuotaRow[] };
const AGENT_QUOTA_TYPES = [{ value: 'DAY', label: '天卡' }, { value: 'WEEK', label: '周卡' }, { value: 'MONTH', label: '月卡' }, { value: 'QUARTER', label: '季卡' }, { value: 'HALF_YEAR', label: '半年卡' }, { value: 'YEAR', label: '年卡' }, { value: 'PERMANENT', label: '永久卡' }, { value: 'CUSTOM', label: '自定义时长卡' }];

const ApplicationManagementContent: React.FC = () => {
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;
  const { userInfo } = useOutletContext<{ userInfo?: UserInfo | null }>();
  const isSuperAdmin = userInfo?.roles?.some((r) => r.roleCode === 'SUPER_ADMIN');
  const isAdmin = userInfo?.roles?.some(r => ['SUPER_ADMIN', 'ADMIN'].includes(r.roleCode));
  const canManage = (app: Application) => isAdmin || (userInfo != null && userInfo.id === app.ownerId);
  const canViewUsers = isAdmin || hasMenu(userInfo?.menus, 'app_user_management', '/applications/users');
  const canViewLicenses = isAdmin || hasMenu(userInfo?.menus, 'license_management', '/applications/licenses');
  const [applications, setApplications] = useState<Application[]>([]);
  const [view, setView] = useState<'cards' | 'list'>('cards');
  const [detailApp, setDetailApp] = useState<Application | null>(null);
  const [versionFirst, setVersionFirst] = useState(false);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState<ApplicationQuery>({ current: 1, size: 10 });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [modalVisible, setModalVisible] = useState(false);
  const [editingApp, setEditingApp] = useState<Application | null>(null);
  const [form] = Form.useForm<ApplicationDTO>();
  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 10,
    total: 0,
  });
  const [showSecret, setShowSecret] = useState(false);
  const [encryptionModalVisible, setEncryptionModalVisible] = useState(false);
  const [encryptionApp, setEncryptionApp] = useState<Application | null>(null);
  const [encryptionConfigJson, setEncryptionConfigJson] = useState('{}');
  const [encryptionLoading, setEncryptionLoading] = useState(false);
  const [encryptionSaving, setEncryptionSaving] = useState(false);
  const [encryptionTemplateKeys, setEncryptionTemplateKeys] = useState<string[]>([]);
  const [templateMismatch, setTemplateMismatch] = useState(false);
  const [encryptionPlugins, setEncryptionPlugins] = useState<EncryptionPlugin[]>([]);
  const [selectedPluginId, setSelectedPluginId] = useState<string>('');
  const updatePackagePending = useRef(false);
  const [updatePackageError, setUpdatePackageError] = useState('');
  const [updatePackageUploading, setUpdatePackageUploading] = useState(false);
  const [updatePackageProgress, setUpdatePackageProgress] = useState(0);
  const [updatePackageName, setUpdatePackageName] = useState('');
  const [agentModalVisible, setAgentModalVisible] = useState(false);
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentSaving, setAgentSaving] = useState(false);
  const [agentApp, setAgentApp] = useState<Application | null>(null);
  const [agentList, setAgentList] = useState<AppAgentDTO[]>([]);
  const [editingAgent, setEditingAgent] = useState<AppAgentDTO | null>(null);
  const [agentForm] = Form.useForm<AgentFormValues>();
  const [bindUser, setBindUser] = useState<AgentBindUserDTO | null>(null);
  const [bindGithubId, setBindGithubId] = useState('');
  const [bindLookupLoading, setBindLookupLoading] = useState(false);
  const [paymentModalVisible, setPaymentModalVisible] = useState(false);
  const [paymentApp, setPaymentApp] = useState<Application | null>(null);
  const [paymentConfig, setPaymentConfig] = useState<PaymentFormValues | null>(null);
  const [paymentSaving, setPaymentSaving] = useState(false);
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentReady, setPaymentReady] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [paymentSaveError, setPaymentSaveError] = useState('');
  const paymentRequest = useRef({ generation: 0, appId: null as number | null, ready: false });
  const paymentPending = useRef(false);
  const encryptionRequest = useRef({ generation: 0, appId: null as number | null, ready: false });
  const encryptionPending = useRef(false);
  const [encryptionError, setEncryptionError] = useState('');
  const [encryptionSaveError, setEncryptionSaveError] = useState('');
  const agentPending = useRef(false);
  const agentRequest = useRef({ generation: 0, appId: null as number | null });
  const lookupRequest = useRef(0);
  const [agentError, setAgentError] = useState('');

  const [pricingModalVisible, setPricingModalVisible] = useState(false);
  const [pricingApp, setPricingApp] = useState<Application | null>(null);
  const [pricingList, setPricingList] = useState<PricingPlan[]>([]);
  const [pricingLoading, setPricingLoading] = useState(false);
  const [pricingSaving, setPricingSaving] = useState(false);
  const [pricingError, setPricingError] = useState('');
  const pricingRequest = useRef(0);
  const [editingPricing, setEditingPricing] = useState<PricingPlan | null>(null);
  const [showPricingForm, setShowPricingForm] = useState(false);

  useEffect(() => {
    const payment = paymentRequest, encryption = encryptionRequest, agents = agentRequest, lookup = lookupRequest;
    return () => { payment.current.generation++; encryption.current.generation++; agents.current.generation++; lookup.current++; };
  }, []);

  const getEncryptionJsonError = (raw: string): string | null => {
    const trimmed = (raw || '').trim();
    if (!trimmed) {
      return null;
    }
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return '加密配置须为 JSON 对象，例如 {}';
      }
      return null;
    } catch {
      return 'JSON 格式不正确，请检查括号与引号';
    }
  };
  const encryptionJsonError = getEncryptionJsonError(encryptionConfigJson);

  // 操作后刷新时保留当前筛选条件。
  const fetchApplications = (page = pagination.current, size = pagination.pageSize) => {
    setLoading(true);
    setQuery(prev => ({ ...prev, current: page, size }));
  };

  const applyFilters = (name: string, status?: number) => {
    setLoading(true);
    setQuery({ current: 1, size: pagination.pageSize, appName: name.trim() || undefined, status });
  };

  useEffect(() => {
    let active = true;
    getApplicationList(query).then(result => {
      if (!active) return;
      if (result.code !== 200 || !result.data) throw new Error(result.message || '应用列表加载失败');
      setLoadError('');
      setApplications(result.data.records || []);
      setPagination({
        current: result.data.current || query.current || 1,
        pageSize: result.data.size || query.size || 10,
        total: result.data.total || 0,
      });
    }).catch(error => {
      if (active) setLoadError(getErrorMessage(error, '应用列表加载失败'));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [query]);

  const loadPricingPlans = async (appId: number) => {
    const request = ++pricingRequest.current;
    setPricingLoading(true);
    setPricingError('');
    try {
      const res = await pricingPlanApi.list(appId);
      if (request === pricingRequest.current) setPricingList(res?.data || []);
    } catch (error) {
      if (request === pricingRequest.current) setPricingError(getErrorMessage(error, '价格方案加载失败'));
    } finally {
      if (request === pricingRequest.current) setPricingLoading(false);
    }
  };

  // 打开创建/编辑弹窗
  const closeEditModal = () => {
    if (updatePackagePending.current) {
      message.info('更新包正在上传或保存，请等待完成后关闭');
      return;
    }
    setModalVisible(false);
  };

  const handleOpenModal = (app?: Application, versions = false) => {
    if (updatePackagePending.current) return;
    setDetailApp(null);
    setShowSecret(false);
    setVersionFirst(versions);
    setUpdatePackageError('');
    setEditingApp(app || null);
    if (app) {
      form.setFieldsValue({
        appName: app.appName,
        description: app.description,
        registrationEmailDomains: app.registrationEmailDomains ?? '',
        notice: app.notice,
        updateNotice: app.updateNotice,
        category: app.category,
        tags: app.tags,
        businessModel: app.businessModel,
        status: app.status,
        trafficLimit: app.trafficLimit,
        currentVersion: app.currentVersion,
        minVersion: app.minVersion,
        unbindTimeDeductMode: app.unbindTimeDeductMode ?? 'NONE',
        unbindTimeDeductValue:
          app.unbindTimeDeductValue != null ? Number(app.unbindTimeDeductValue) : undefined,
        unbindCooldownHours:
          app.unbindCooldownHours != null ? Number(app.unbindCooldownHours) : 0,
      });
    } else {
      form.resetFields();
    }
    setModalVisible(true);
  };

  const handleUploadUpdatePackage = async (file: File) => {
    if (!editingApp || updatePackagePending.current) return;
    if (file.size > 512 * 1024 * 1024) {
      message.warning('更新包不能超过 512MB，请压缩后重试');
      return;
    }
    updatePackagePending.current = true;
    setUpdatePackageError('');
    setUpdatePackageProgress(0);
    setUpdatePackageName(file.name);
    setUpdatePackageUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await uploadApplicationUpdatePackage(editingApp.id, fd, setUpdatePackageProgress);
      if (res.code === 200 && res.data) {
        message.success('更新包上传成功');
        setEditingApp({ ...editingApp, ...res.data });
        fetchApplications();
      } else {
        setUpdatePackageError(res.message || '上传结果未确认，请重新打开应用核对当前更新包');
      }
    } catch (error) {
      setUpdatePackageError(getErrorMessage(error, '更新包上传失败'));
    } finally {
      updatePackagePending.current = false;
      setUpdatePackageUploading(false);
    }
  };

  const packageFilename = editingApp?.updateFileStorageKey?.split('/').pop()?.replace(/^[0-9a-f-]{36}_/i, '');
  const updatePackageField = (
    <Form.Item label="更新包">
      <div style={{ border: '1px solid var(--ant-color-border, #d9d9d9)', borderRadius: 8, padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <FileZipOutlined style={{ fontSize: 24, marginTop: 4 }} />
          <div style={{ display: 'grid', gap: 4, minWidth: 0, flex: 1 }}>
            <Text strong style={{ overflowWrap: 'anywhere' }}>
              {updatePackageUploading ? updatePackageName : packageFilename || '尚未上传更新包'}
            </Text>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {!editingApp ? '先保存应用，再上传更新包。' : updatePackageUploading
                ? updatePackageProgress >= 100 ? '文件已发送，正在保存，请稍候…' : '正在上传，请保持页面打开。'
                : '单个文件最大 512MB；替换后将使用新的更新包。上传成功即生效。'}
            </Text>
          </div>
        </div>
        {updatePackageError && <Alert style={{ marginTop: 12 }} type="error" showIcon message="更新包上传未完成"
          description={`${updatePackageError}。如发送后连接中断，请重新打开应用核对当前文件，再决定是否重试。`} />}
        {updatePackageUploading && <Progress percent={updatePackageProgress} status="active" style={{ marginTop: 12 }} />}
        <Space wrap style={{ marginTop: 12 }}>
          <Upload maxCount={1} showUploadList={false} disabled={!editingApp || updatePackageUploading}
            beforeUpload={(file) => { void handleUploadUpdatePackage(file as File); return false; }}>
            <Button icon={<UploadOutlined />} loading={updatePackageUploading} disabled={!editingApp || updatePackageUploading}>
              {updatePackageUploading ? '上传中' : packageFilename ? '替换更新包' : '上传更新包'}
            </Button>
          </Upload>
          {packageFilename && <Button icon={<DownloadOutlined />} disabled={updatePackageUploading}
            href={updatePackageUploading ? undefined : `/api/applications/${editingApp!.id}/update-package/download`}
            download={packageFilename}>下载更新包</Button>}
        </Space>
      </div>
    </Form.Item>
  );

  // 提交表单
  const handleSubmit = async () => {
    if (updatePackagePending.current) return;
    try {
      const values = await form.validateFields();
      if (values.unbindTimeDeductMode === 'NONE') {
        values.unbindTimeDeductValue = undefined;
      }
      const dto: ApplicationDTO = {
        ...values,
      };

      if (editingApp) {
        const result = await updateApplication(editingApp.id, dto);
        if (result.code === 200) {
          message.success('应用更新成功');
          setModalVisible(false);
          fetchApplications();
        } else {
          message.error(result.message || '应用更新失败');
        }
      } else {
        const result = await createApplication(dto);
        if (result.code === 200) {
          message.success('应用创建成功');
          setModalVisible(false);
          setSearch('');
          applyFilters('');
        } else {
          message.error(result.message || '应用创建失败');
        }
      }
    } catch (error) {
      console.error('提交失败:', error);
    }
  };

  // 删除应用
  const handleDelete = async (id: number) => {
    try {
      const result = await deleteApplication(id);
      if (result.code === 200) {
        message.success('应用删除成功');
        fetchApplications(applications.length === 1 ? Math.max(1, pagination.current - 1) : pagination.current);
      } else {
        message.error(result.message || '应用删除失败');
      }
    } catch (error) {
      console.error('删除失败:', error);
      message.error('应用删除失败');
    }
  };

  // 重置密钥
  const handleResetKeys = async (id: number) => {
    try {
      const result = await resetAppKeys(id);
      if (result.code === 200) {
        message.success('密钥重置成功');
        fetchApplications();
      } else {
        message.error(result.message || '密钥重置失败');
      }
    } catch (error) {
      console.error('重置密钥失败:', error);
      message.error('密钥重置失败');
    }
  };

  // 更新状态
  const handleUpdateStatus = async (id: number, status: number) => {
    try {
      const result = await updateApplicationStatus(id, status);
      if (result.code === 200) {
        message.success('状态更新成功');
        fetchApplications();
      } else {
        message.error(result.message || '状态更新失败');
      }
    } catch (error) {
      console.error('更新状态失败:', error);
      message.error('状态更新失败');
    }
  };

  const openEncryptionConfigModal = async (record: Application) => {
    if (encryptionPending.current) return;
    const generation = encryptionRequest.current.generation + 1;
    encryptionRequest.current = { generation, appId: record.id, ready: false };
    const current = () => encryptionRequest.current.generation === generation && encryptionRequest.current.appId === record.id;
    setEncryptionError(''); setEncryptionSaveError(''); setEncryptionPlugins([]); setSelectedPluginId('');
    setEncryptionApp({ ...record });
    setEncryptionModalVisible(true);
    setEncryptionLoading(true);
    setEncryptionConfigJson('{}');
    setTemplateMismatch(false);
    setEncryptionTemplateKeys([]);
    try {
      const [configRes, pluginsRes] = await Promise.all([
        getEncryptionConfig(record.id),
        listEncryptionPlugins(),
      ]);

      if (!current()) return;
      if (configRes.code !== 200 || !isJsonObject(configRes.data) || pluginsRes.code !== 200 || !Array.isArray(pluginsRes.data)) throw new Error('加密配置读取不完整，请重新加载');
      encryptionRequest.current.ready = true;
      // 加载应用加密配置
      let configObj: JsonObject = {};
      if (configRes.code === 200 && isJsonObject(configRes.data)) {
        configObj = configRes.data;
        setEncryptionConfigJson(JSON.stringify(configRes.data, null, 2));
      } else {
        setEncryptionConfigJson('{}');
      }

      // 加载插件列表
      const plugins: EncryptionPlugin[] =
        pluginsRes.code === 200 && Array.isArray(pluginsRes.data) ? pluginsRes.data : [];
      setEncryptionPlugins(plugins);

      // 当前应用的加密插件
      const currentPluginId = record.encryptionPlugin || 'aes-default';
      setSelectedPluginId(currentPluginId);

      // 找到当前插件的模板并检测
      const currentPlugin = plugins.find(p => p.pluginId === currentPluginId) || plugins[0];
      if (currentPlugin) {
        setEncryptionTemplateKeys(currentPlugin.keys);
        if (currentPlugin.keys.length > 0 && Object.keys(configObj).length > 0) {
          const configKeys = Object.keys(configObj).sort();
          const sortedTplKeys = [...currentPlugin.keys].sort();
          const mismatch = configKeys.length !== sortedTplKeys.length ||
            configKeys.some((k, i) => k !== sortedTplKeys[i]);
          setTemplateMismatch(mismatch);
        }
      }
    } catch (e) {
      if (current()) setEncryptionError(getErrorMessage(e, '加载加密配置失败'));
    } finally {
      if (current()) setEncryptionLoading(false);
    }
  };

  const handleSaveEncryptionConfig = async () => {
    if (!encryptionApp || encryptionPending.current || !encryptionRequest.current.ready || encryptionRequest.current.appId !== encryptionApp.id) return;
    const generation = encryptionRequest.current.generation;
    let parsed: JsonObject;
    try {
      const raw = (encryptionConfigJson || '').trim();
      parsed = parseEncryptionConfig(raw);
    } catch {
      message.error('JSON 格式不正确，请检查括号与引号');
      return;
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      message.error('加密配置须为 JSON 对象，例如 {}');
      return;
    }

    // 保存前二次检测模板匹配
    if (templateMismatch) {
      Modal.confirm({
        title: '模板不匹配',
        content: '当前加密配置与系统模板不一致，保存后可能导致三方接口加解密失败。确定继续保存？',
        okText: '继续保存',
        cancelText: '取消',
        okButtonProps: { danger: true },
        onOk: () => doSaveEncryptionConfig(parsed, encryptionApp, selectedPluginId, generation),
      });
      return;
    }

    await doSaveEncryptionConfig(parsed, encryptionApp, selectedPluginId, generation);
  };

  const doSaveEncryptionConfig = async (parsed: JsonObject, target: Application, pluginId: string, generation: number) => {
    if (encryptionPending.current || generation !== encryptionRequest.current.generation || !encryptionRequest.current.ready || encryptionRequest.current.appId !== target.id) return;
    const request = { ...encryptionRequest.current };
    encryptionPending.current = true; setEncryptionSaving(true); setEncryptionSaveError('');
    try {
      const configRes = await patchApplication(target.id, { encryptionConfig: parsed, encryptionPlugin: pluginId });
      if (request.generation !== encryptionRequest.current.generation || request.appId !== encryptionRequest.current.appId) return;
      if (configRes.code !== 200) throw new Error(configRes.message || '保存失败');
      message.success('加密配置已保存');
      setEncryptionModalVisible(false); setEncryptionApp(null); encryptionRequest.current.ready = false;
      fetchApplications();
    } catch (error) {
      if (request.generation === encryptionRequest.current.generation) setEncryptionSaveError(getErrorMessage(error, '保存失败，已保留输入，可重试'));
    } finally { encryptionPending.current = false; setEncryptionSaving(false); }
  };

  const closeEncryption = () => {
    if (encryptionPending.current) return;
    encryptionRequest.current = { generation: encryptionRequest.current.generation + 1, appId: null, ready: false };
    setEncryptionModalVisible(false); setEncryptionApp(null); setTemplateMismatch(false);
  };
  const encryptionFeedback = <>
    {encryptionError && <Alert type="error" showIcon message={encryptionError} action={<Button onClick={() => encryptionApp && void openEncryptionConfigModal(encryptionApp)}>重新加载</Button>} />}
    {encryptionSaveError && <Alert type="error" showIcon message={encryptionSaveError} />}
  </>;

  // 切换加密插件
  const handlePluginChange = (pluginId: string) => {
    if (encryptionPending.current || !encryptionRequest.current.ready) return;
    setSelectedPluginId(pluginId);
    const plugin = encryptionPlugins.find(p => p.pluginId === pluginId);
    if (plugin) {
      setEncryptionTemplateKeys(plugin.keys);
      // 用当前编辑器内容重新检测
      checkTemplateMismatch(plugin.keys);
    }
  };

  // 检测当前编辑器内容是否匹配模板
  const checkTemplateMismatch = (tplKeys: string[]) => {
    if (!tplKeys || tplKeys.length === 0) {
      setTemplateMismatch(false);
      return;
    }
    try {
      const raw = (encryptionConfigJson || '').trim();
      const configObj = parseEncryptionConfig(raw);
      if (configObj && typeof configObj === 'object' && !Array.isArray(configObj)) {
        const configKeys = Object.keys(configObj).sort();
        const sortedTplKeys = [...tplKeys].sort();
        const mismatch = configKeys.length !== sortedTplKeys.length ||
          configKeys.some((k, i) => k !== sortedTplKeys[i]);
        setTemplateMismatch(mismatch);
      }
    } catch {
      // JSON 解析失败，不影响模板检测
    }
  };

  // 模板检测按钮
  const handleTemplateCheck = () => {
    const plugin = encryptionPlugins.find(p => p.pluginId === selectedPluginId);
    if (!plugin) {
      message.warning('未找到当前加密插件');
      return;
    }
    setEncryptionTemplateKeys(plugin.keys);
    checkTemplateMismatch(plugin.keys);

    let configObj: JsonObject = {};
    try {
      const raw = (encryptionConfigJson || '').trim();
      configObj = parseEncryptionConfig(raw);
    } catch {
      configObj = {};
    }
    const configKeys = Object.keys(configObj).sort();
    const sortedTplKeys = [...plugin.keys].sort();
    const mismatch = configKeys.length !== sortedTplKeys.length ||
      configKeys.some((k, i) => k !== sortedTplKeys[i]);
    if (!mismatch) {
      message.success('加密配置与当前插件模板匹配');
    }
  };

  // 应用新模板
  const handleApplyTemplate = () => {
    if (encryptionPending.current || !encryptionRequest.current.ready) return;
    const plugin = encryptionPlugins.find(p => p.pluginId === selectedPluginId);
    if (!plugin || plugin.keys.length === 0) {
      message.warning('当前插件模板为空');
      return;
    }
    const newConfig: Record<string, string> = {};
    for (const key of plugin.keys) {
      newConfig[key] = '';
    }
    setEncryptionConfigJson(JSON.stringify(newConfig, null, 2));
    setTemplateMismatch(false);
    message.success('已应用新模板，请填写配置值');
  };

  const AGENT_PERMISSION_OPTIONS = [
    { label: '卡密查看', value: 'LICENSE_LIST' },
    { label: '卡密创建', value: 'LICENSE_CREATE' },
    { label: '卡密修改', value: 'LICENSE_UPDATE' },
    { label: '卡密删除', value: 'LICENSE_DELETE' },
    { label: '查看应用全部卡密', value: 'LICENSE_VIEW_ALL' },
    { label: '终端用户查看', value: 'APP_USER_LIST' },
    { label: '终端用户创建', value: 'APP_USER_CREATE' },
    { label: '终端用户修改', value: 'APP_USER_UPDATE' },
    { label: '终端用户删除', value: 'APP_USER_DELETE' },
    { label: '查看应用全部终端用户', value: 'APP_USER_VIEW_ALL' },
  ];

  const loadAppAgents = async (appId: number) => {
    const generation = ++agentRequest.current.generation;
    agentRequest.current.appId = appId;
    setAgentLoading(true); setAgentError('');
    try {
      const res = await listAppAgents(appId);
      if (generation !== agentRequest.current.generation || appId !== agentRequest.current.appId) return;
      if (res.code !== 200 || !Array.isArray(res.data)) throw new Error('加载代理配置失败');
      setAgentList(res.data);
    } catch (error) {
      if (generation === agentRequest.current.generation) setAgentError(getErrorMessage(error, '加载代理配置失败'));
    } finally { if (generation === agentRequest.current.generation) setAgentLoading(false); }
  };

  const openAgentModal = async (app: Application) => {
    if (agentPending.current) return;
    lookupRequest.current++;
    setBindLookupLoading(false);
    setAgentEditing(false);
    setAgentApp({ ...app }); setAgentList([]); setEditingAgent(null);
    agentForm.resetFields(); setBindGithubId(''); setBindUser(null); setAgentModalVisible(true);
    await loadAppAgents(app.id);
  };

  const parseQuotaRows = (rows: AgentQuotaRow[] = []): Record<string, number> => {
    const quotas: Record<string, number> = {};
    for (const [index, row] of rows.entries()) {
      if (!row.keyType || !AGENT_QUOTA_TYPES.some(type => type.value === row.keyType)) throw new Error(`第 ${index + 1} 项请选择卡密类型`);
      if (!Number.isSafeInteger(row.total) || row.total! < 0) throw new Error(`第 ${index + 1} 项总额度必须为非负整数`);
      if (Object.hasOwn(quotas, row.keyType)) throw new Error('同一种卡密只能设置一条额度');
      quotas[row.keyType] = row.total!;
    }
    return quotas;
  };
  const showAgentActivity = (agent: AppAgentDTO) => {
    if (!agent.id || !agentApp) return;
    const appId = agentApp.id;
    const agentId = agent.id;
    const showPage = async (page: number) => {
      const result = await listAgentCardActivity(appId, agentId, page);
      if (result.code !== 200) throw new Error(result.message);
      modal.update({ content: <Table<AgentCardActivity>
        size="small" rowKey="id" dataSource={result.data.records}
        pagination={{ current: page, pageSize: 10, total: result.data.total, showSizeChanger: false,
          onChange: next => void showPage(next).catch(error => message.error(getErrorMessage(error, '加载开卡记录失败'))) }}
        scroll={{ x: 440 }}
        columns={[
          { title: '卡密 ID', dataIndex: 'id' },
          { title: '卡种', dataIndex: 'keyType', render: value => AGENT_QUOTA_TYPES.find(type => type.value === value)?.label ?? value },
          { title: '来源', dataIndex: 'source', render: (source: string) => ({ MANUAL: '单张', BATCH: '批量', IMPORT: '导入' }[source] ?? source) },
          { title: '开卡时间', dataIndex: 'createdAt', render: (time: string) => time.replace('T', ' ') },
          { title: '状态', dataIndex: 'deleted', render: value => value ? '已删除' : '保留' },
        ]}
      /> });
    };
    const modal = Modal.info({ title: `${agent.agentCode}的开卡记录`, width: 720, content: '正在加载…' });
    void showPage(1).catch(error => modal.update({ content: getErrorMessage(error, '加载开卡记录失败') }));
  };

  const [agentEditing, setAgentEditing] = useState(false);
  const startAgentEditor = () => {
    if (agentPending.current) return;
    lookupRequest.current++;
    setBindLookupLoading(false);
    setEditingAgent(null);
    setBindGithubId('');
    setBindUser(null);
    agentForm.resetFields();
    agentForm.setFieldsValue({ enabled: true, scopeMode: 'OWN_ONLY', targetBalance: 0 });
    setAgentEditing(true);
  };

  const [ledgerAgent, setLedgerAgent] = useState<AppAgentDTO>();
  const [ledgerFilter, setLedgerFilter] = useState<{ page: number; action?: string; type?: string }>({ page: 1 });
  const [ledger, setLedger] = useState<{ records: AgentLedgerEntry[]; total: number }>();
  useEffect(() => {
    if (!agentApp || !ledgerAgent?.id) return;
    let active = true;
    setLedger(undefined);
    void getAgentLedger(agentApp.id, ledgerAgent.id, ledgerFilter).then(result => {
      if (!active) return;
      if (result.code !== 200) throw new Error(result.message);
      setLedger(result.data);
    }).catch(error => {
      if (active) {
        message.error(getErrorMessage(error, '流水加载失败'));
        setLedgerAgent(undefined);
      }
    });
    return () => { active = false; };
  }, [agentApp, ledgerAgent, ledgerFilter]);

  const removeAgent = (agent: AppAgentDTO) => {
    if (!agentApp || !agent.id) return;
    const appId = agentApp.id;
    const agentId = agent.id;
    Modal.confirm({
      title: `删除代理「${agent.agentCode}」？`,
      content: '删除后立即撤销该代理的权限。',
      okText: '删除代理', okType: 'danger', cancelText: '取消',
      onOk: async () => {
        if (agentPending.current) return;
        agentPending.current = true;
        setAgentSaving(true);
        try {
          const result = await deleteAppAgent(appId, agentId);
          if (result.code !== 200) throw new Error(result.message);
          message.success('代理已删除');
          await loadAppAgents(appId);
        } catch (error) {
          message.error(getErrorMessage(error, '删除代理失败'));
        } finally {
          agentPending.current = false;
          setAgentSaving(false);
        }
      },
    });
  };
  const agentQuotaRows = agentList.flatMap(agent => {
    const quotas = Object.entries(agent.quotas ?? {});
    return (quotas.length ? quotas : [['', undefined]] as const).map(([type, total], index) => ({
      agent, key: [agent.id, type].join(':'), first: index === 0,
      type: AGENT_QUOTA_TYPES.find(option => option.value === type)?.label ?? (type || '未配置'),
      total, used: agent.quotaUsed?.[type], price: agent.prices?.[type],
    }));
  });
  const openAgentLedger = (agent: AppAgentDTO) => {
    setLedgerFilter({ page: 1 });
    setLedgerAgent(agent);
  };
  const agentActions = (agent: AppAgentDTO) => <Space wrap size={4}>
    <Button type="link" onClick={() => onEditAgent(agent)}>编辑配置</Button>
    <Button type="link" onClick={() => openAgentLedger(agent)}>流水</Button>
    <Button type="link" onClick={() => showAgentActivity(agent)}>开卡记录</Button>
    <Button danger type="link" disabled={agentSaving} onClick={() => removeAgent(agent)}>删除代理</Button>
  </Space>;
  const agentQuotaTable = (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, justifyContent: 'space-between', marginBottom: 12 }}>
        <Text type="secondary">代理开卡同时占用应用所有者的会员卡密额度。</Text>
        <Button type="primary" icon={<PlusOutlined />} onClick={startAgentEditor} disabled={agentSaving || agentLoading || !!agentError}>新建代理</Button>
      </div>
      {agentError && <Alert type="error" showIcon message={agentError}
        action={<Button onClick={() => agentApp && void loadAppAgents(agentApp.id)}>重试</Button>} />}
      {isMobile ? <Spin spinning={agentLoading}>
        {agentList.length === 0 && !agentLoading && !agentError && <Empty description="暂无代理" />}
        {agentList.map(agent => <article key={agent.id} className="cg-agent-mobile-row">
          <div className="cg-agent-mobile-heading">
            <div><strong>{agent.agentCode}</strong><small>{agent.enabled ? '启用' : '禁用'}</small></div>
            <div><small>制卡余额</small><strong>¥{(agent.cardBalance ?? 0).toFixed(2)}</strong></div>
          </div>
          {agentActions(agent)}
          <details>
            <summary>卡种额度</summary>
            {agentQuotaRows.filter(row => row.agent === agent).map(({ key, type, total, used, price }) =>
              <div key={key} className="cg-agent-mobile-quota">
                <strong>{type}</strong>
                {total != null && <span>剩余 {total - (used ?? 0)} / {total} 张</span>}
                {price != null && <span>¥{price.toFixed(2)} / 张</span>}
              </div>)}
          </details>
        </article>)}
      </Spin> : <Table rowKey="key" size="middle" loading={agentLoading} dataSource={agentQuotaRows} pagination={false} scroll={{ x: 940 }}
        columns={[
          { title: '代理', key: 'agent', render: (_, { agent, first }) => first && (
            <div><Text strong>{agent.agentCode}</Text> <Text type="secondary">#{agent.userId}</Text>
              <br /><Text type={agent.enabled ? 'secondary' : 'danger'}>{agent.enabled ? '启用' : '禁用'}</Text>
            </div>
          ) },
          { title: '制卡余额', key: 'cash', align: 'right', render: (_, { agent, first }) =>
            first && <Button type="link" onClick={() => onEditAgent(agent)} style={{ color: '#08756a', padding: 0 }}>
              ¥{(agent.cardBalance ?? 0).toFixed(2)}
            </Button> },
          { title: '卡种', dataIndex: 'type' },
          { title: '单价', dataIndex: 'price', align: 'right', render: value => value == null ? '—' : '¥' + value.toFixed(2) },
          { title: '剩余', align: 'right', key: 'balance', render: (_, { total, used }) =>
            <Text strong>{total != null && used != null ? (total - used).toLocaleString() : '—'}</Text> },
          { title: '已用', align: 'right', dataIndex: 'used', render: value => value?.toLocaleString() ?? '—' },
          { title: '总额', align: 'right', dataIndex: 'total', render: value => value?.toLocaleString() ?? '—' },
          { title: '操作', key: 'actions', render: (_, { agent, first }) => first && agentActions(agent) },
        ]}
      />}
    </>
  );

  const quotaFields = <>
    <Form.Item name="targetBalance" label="制卡余额（元）" rules={[{ required: true, message: "请输入余额" }]}>
      <InputNumber min={0} precision={2} placeholder="0.00" style={{ width: '100%' }} />
    </Form.Item>
    <Form.List name="quotaRows">
    {(fields, { add, remove }) => <>
      <Text type="secondary">设置各类卡密的总额度。已使用数量会保留，总额度不能低于已使用数量；移除一项只关闭其剩余额度，不会恢复已消耗额度。</Text>
      {fields.map(field => <Row key={field.key} gutter={8} align="top" style={{ marginTop: 8 }}>
        <Col flex="auto"><Form.Item name={[field.name, 'keyType']} label="卡密类型" rules={[{ required: true, message: '请选择类型' }]}>
          <Select options={AGENT_QUOTA_TYPES} placeholder="选择卡密类型" />
        </Form.Item></Col>
        <Col flex="140px"><Form.Item name={[field.name, 'total']} label="总额度" rules={[{ required: true, message: '请输入总额度' }]}>
          <InputNumber min={0} max={Number.MAX_SAFE_INTEGER} precision={0} style={{ width: '100%' }} />
        </Form.Item></Col>
        <Col flex="130px"><Form.Item name={[field.name, 'price']} label="单价（元）">
          <InputNumber min={0} precision={2} placeholder="0.00" style={{ width: '100%' }} />
        </Form.Item></Col>
        <Col><Button aria-label={`移除第 ${field.name + 1} 项额度`} disabled={agentSaving} danger style={{ marginTop: 30 }} onClick={() => remove(field.name)}>移除</Button></Col>
      </Row>)}
      <Button disabled={agentSaving} style={{ marginTop: 8, marginBottom: 16 }} onClick={() => add({ total: 0 })} icon={<PlusOutlined />}>添加卡密额度</Button>
    </>}
  </Form.List></>;

  const onEditAgent = (agent: AppAgentDTO) => {
    if (agentPending.current || agentLoading || agentError) return;
    lookupRequest.current++; setBindLookupLoading(false);
    setAgentEditing(true);
    setEditingAgent(agent);
    setBindUser(agent.userId ? { id: agent.userId, githubId: '', name: `#${agent.userId}` } : null);
    setBindGithubId('');
    agentForm.setFieldsValue({
      agentCode: agent.agentCode,
      userId: agent.userId,
      scopeMode: agent.scopeMode || 'OWN_ONLY',
      enabled: agent.enabled ?? true,
      permissions: agent.permissions || [],
      targetBalance: agent.cardBalance ?? 0,
      quotaRows: Object.entries(agent.quotas || {}).map(([keyType, total]) => ({ keyType, total, price: agent.prices?.[keyType] })) ,
      remark: agent.remark,
    });
  };

  const handleLookupBindUser = async () => {
    const app = agentApp;
    if (!app || agentPending.current) return;
    const githubId = bindGithubId.trim();
    if (!githubId) { message.warning('请先输入已验证邮箱或 GitHub ID'); return; }
    const request = ++lookupRequest.current;
    const current = () => request === lookupRequest.current && agentRequest.current.appId === app.id;
    setBindLookupLoading(true); setBindUser(null); agentForm.setFieldValue('userId', undefined);
    try {
      const res = await lookupAppAgentBindUser(app.id, githubId);
      if (!current()) return;
      if (res.code !== 200 || !res.data) throw new Error(res.message || '用户不存在');
      setBindUser(res.data); agentForm.setFieldValue('userId', res.data.id);
      message.success('已找到用户，可进行绑定');
    } catch (error) { if (current()) message.error(getErrorMessage(error, '查询失败，请重试')); }
    finally { if (current()) setBindLookupLoading(false); }
  };

  const submitAgentForm = async () => {
    if (!agentApp || agentPending.current || agentLoading || agentError) return;
    agentPending.current = true;
    setAgentSaving(true);
    try {
    const values = await agentForm.validateFields();
    const dto: AppAgentDTO = {
      agentCode: values.agentCode,
      userId: values.userId,
      scopeMode: values.scopeMode,
      enabled: values.enabled,
      permissions: values.permissions || [],
      remark: values.remark,
    };
    let quotas: Record<string,number>;
    try { quotas = parseQuotaRows(values.quotaRows); }
    catch (failure) { message.error(failure instanceof Error ? failure.message : '额度配置无效'); return; }
    dto.quotas = quotas;
    if (values.targetBalance !== (editingAgent?.cardBalance ?? 0)) {
      dto.targetBalance = values.targetBalance;
      dto.expectedBalance = editingAgent?.cardBalance ?? 0;
    }
    dto.prices = Object.fromEntries((values.quotaRows ?? []).map(row => [row.keyType, row.price ?? 0]));
      if (editingAgent?.id) {
        const res = await updateAppAgent(agentApp.id, editingAgent.id, dto);
        if (res.code !== 200) {
          message.error(res.message || '更新代理失败');
          return;
        }
      } else {
        const res = await createAppAgent(agentApp.id, dto);
        if (res.code !== 200 || !res.data?.id) {
          message.error(res.message || '创建代理失败');
          return;
        }
      }
      message.success(editingAgent ? '代理已更新' : '代理已创建');
      setAgentEditing(false);
      setEditingAgent(null);
      agentForm.resetFields();
      await loadAppAgents(agentApp.id);
    } catch (error) {
      if (!(error && typeof error === 'object' && 'errorFields' in error)) message.error(getErrorMessage(error, '代理保存失败，已保留输入'));
    } finally {
      agentPending.current = false; setAgentSaving(false);
    }
  };

  const closePayment = () => {
    if (paymentPending.current) return;
    paymentRequest.current = { generation: paymentRequest.current.generation + 1, appId: null, ready: false };
    setPaymentModalVisible(false); setPaymentApp(null); setPaymentConfig(null); setPaymentReady(false);
  };
  const openPayment = async (app: Application) => {
    if (paymentPending.current) return;
    const generation = paymentRequest.current.generation + 1;
    paymentRequest.current = { generation, appId: app.id, ready: false };
    const current = () => generation === paymentRequest.current.generation && paymentRequest.current.appId === app.id;
    setPaymentApp({ ...app }); setPaymentModalVisible(true); setPaymentLoading(true);
    setPaymentReady(false); setPaymentConfig(null); setPaymentError(''); setPaymentSaveError('');
    try {
      const res = await applicationEpayConfigApi.getConfig(app.id);
      if (!current()) return;
      if (res.code !== 200 || res.data === undefined) throw new Error('支付配置读取结果不完整');
      setPaymentConfig(res.data || { epayUrl: '', epayPid: '', epayKey: '' });
      paymentRequest.current.ready = true; setPaymentReady(true);
    } catch (error) { if (current()) setPaymentError(getErrorMessage(error, '支付配置加载失败')); }
    finally { if (current()) setPaymentLoading(false); }
  };
  const savePayment = async () => {
    const target = paymentApp;
    const request = { ...paymentRequest.current };
    if (paymentPending.current || !target || !request.ready || target.id !== request.appId || !paymentConfig) return;
    if (![paymentConfig.epayUrl, paymentConfig.epayPid, paymentConfig.epayKey].every(value => value?.trim())) {
      message.error('请填写支付域名、商户 ID 和密钥'); return;
    }
    paymentPending.current = true; setPaymentSaving(true); setPaymentSaveError('');
    try {
      await applicationEpayConfigApi.saveConfig(target.id, { ...paymentConfig });
      if (request.generation === paymentRequest.current.generation && target.id === paymentRequest.current.appId) {
        message.success('支付配置已保存'); setPaymentModalVisible(false); setPaymentConfig(null); setPaymentReady(false);
        paymentRequest.current.ready = false;
      }
    } catch (error) { if (request.generation === paymentRequest.current.generation) setPaymentSaveError(getErrorMessage(error, '保存失败，已保留输入，可重试')); }
    finally { paymentPending.current = false; setPaymentSaving(false); }
  };
  const togglePayment = async (enabled: boolean) => {
    const target = paymentApp;
    if (paymentPending.current || !target || !paymentRequest.current.ready || paymentRequest.current.appId !== target.id) return;
    const generation = paymentRequest.current.generation;
    paymentPending.current = true; setPaymentSaving(true);
    try {
      await applicationEpayConfigApi.togglePayment(target.id, enabled);
      if (generation === paymentRequest.current.generation) setPaymentApp({ ...target, portalPaymentEnabled: enabled });
      message.success(enabled ? '已开启购买功能' : '已关闭购买功能'); fetchApplications();
    } catch (error) { setPaymentSaveError(getErrorMessage(error, '操作失败，请重试')); }
    finally { paymentPending.current = false; setPaymentSaving(false); }
  };
  const paymentFeedback = <>
    {paymentLoading && <Spin tip="正在读取支付配置"><div style={{ minHeight: 48 }} /></Spin>}
    {paymentError && <Alert type="error" showIcon message={paymentError} action={<Button onClick={() => paymentApp && void openPayment(paymentApp)}>重新加载</Button>} />}
    {paymentSaveError && <Alert type="error" showIcon message={paymentSaveError} />}
  </>;

  const getAppMenuItems = (record: Application): MenuProps['items'] => [
    {
      key: 'details',
      icon: <InfoCircleOutlined />,
      label: '应用详情',
      onClick: () => setDetailApp(record),
    },
    {
      key: 'edit',
      icon: <EditOutlined />,
      label: '编辑',
      onClick: () => handleOpenModal(record),
    },
    {
      key: 'encryptionConfig',
      icon: <SlidersOutlined />,
      label: '加密配置',
      onClick: () => void openEncryptionConfigModal(record),
    },
    {
      key: 'agentConfig',
      icon: <TeamOutlined />,
      label: '代理与额度',
      onClick: () => void openAgentModal(record),
    },
    {
      key: 'appRegister',
      icon: <UserAddOutlined />,
      label: '应用注册页',
      onClick: () => {
        const base = import.meta.env.BASE_URL || '/';
        const path = `${base.endsWith('/') ? base : `${base}/`}register?id=${record.id}`;
        window.open(`${window.location.origin}${path}`, '_blank', 'noopener,noreferrer');
      },
    },
    {
      key: 'licenseSelf',
      icon: <KeyOutlined />,
      label: '卡密自助页',
      onClick: () => {
        const base = import.meta.env.BASE_URL || '/';
        const path = `${base.endsWith('/') ? base : `${base}/`}license?id=${record.id}`;
        window.open(`${window.location.origin}${path}`, '_blank', 'noopener,noreferrer');
      },
    },
    {
      key: 'appUserSelf',
      icon: <UserAddOutlined />,
      label: '用户自助页',
      onClick: () => {
        const base = import.meta.env.BASE_URL || '/';
        const path = `${base.endsWith('/') ? base : `${base}/`}app-user?id=${record.id}`;
        window.open(`${window.location.origin}${path}`, '_blank', 'noopener,noreferrer');
      },
    },
    {
      key: 'paymentConfig',
      icon: <SafetyOutlined />,
      label: '支付配置',
      onClick: () => { void openPayment(record); },
    },
    {
      key: 'pricingPlan',
      icon: <SafetyOutlined />,
      label: '价格方案',
      onClick: () => {
        setPricingList([]);
        setPricingApp(record);
        setPricingModalVisible(true);
        loadPricingPlans(record.id);
      },
    },
    { type: 'divider' },
    {
      key: 'resetKeys',
      icon: <KeyOutlined />,
      label: '重置密钥',
      onClick: () => {
        Modal.confirm({
          title: '重置密钥',
          content: '确定要重置密钥吗？重置后旧密钥将立即失效。',
          okText: '确定',
          cancelText: '取消',
          onOk: () => handleResetKeys(record.id),
        });
      },
    },
    {
      key: 'status',
      icon: record.status === 1 ? <PoweroffOutlined /> : <CheckCircleOutlined />,
      label: record.status === 1 ? '停用' : '启用',
      onClick: () => {
        const newStatus = record.status === 1 ? 3 : 1;
        const action = record.status === 1 ? '停用' : '启用';
        Modal.confirm({
          title: `${action}应用`,
          content: `确定要${action}应用"${record.appName}"吗？`,
          okText: '确定',
          cancelText: '取消',
          onOk: () => handleUpdateStatus(record.id, newStatus),
        });
      },
    },
    { type: 'divider' },
    {
      key: 'delete',
      icon: <DeleteOutlined />,
      label: '删除',
      danger: true,
      onClick: () => {
        Modal.confirm({
          title: '删除应用',
          content: `确定要删除应用"${record.appName}"吗？删除后无法恢复。`,
          okText: '确定',
          okType: 'danger',
          cancelText: '取消',
          onOk: () => handleDelete(record.id),
        });
      },
    },
  ];

  // 格式化字节
  const formatBytes = (bytes: number) => {
    if (bytes <= 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
    return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
  };

  const renderTraffic = (app: Application) => {
    const { trafficUsed: used, trafficLimit: limit } = app;
    if (used == null && limit == null) return '—';
    return (
      <span className="app-entry-traffic">
        {used == null ? '—' : formatBytes(used)} / {limit == null ? '—' : limit > 0 ? formatBytes(limit) : '不限'}
        {limit != null && limit > 0 && used != null && (
          <progress aria-label="流量使用" value={Math.min(used, limit)} max={limit} />
        )}
      </span>
    );
  };

  const renderShortcuts = (app: Application) => (
    <div className="app-entry-shortcuts">
      {canViewUsers && <Link to={`/applications/users?appId=${app.id}`}><TeamOutlined />用户管理</Link>}
      {canViewLicenses && <Link to={`/applications/licenses?appId=${app.id}`}><KeyOutlined />卡密管理</Link>}
      {canManage(app) && (
        <button type="button" onClick={() => handleOpenModal(app, true)}><FileZipOutlined />版本管理</button>
      )}
    </div>
  );

  const renderEntry = (app: Application) => {
    const menu = getAppMenuItems(app) ?? [];
    const items = menu.filter(item => {
      if (item?.key === 'paymentConfig' || item?.key === 'pricingPlan') {
        return isSuperAdmin || (userInfo != null && userInfo.id === app.ownerId);
      }
      return canManage(app) || ['details', 'appRegister', 'licenseSelf', 'appUserSelf'].includes(String(item?.key));
    });
    return (
      <article className="app-entry" key={app.id}>
        <button className="app-entry-heading" type="button" onClick={() => setDetailApp(app)} title={`查看 ${app.appName} 的应用详情`}>
          <AppIcon app={app} />
          <span className="app-entry-name">
            <strong>{app.appName}</strong>
            <span>ID {app.id}{app.category && ` / ${app.category}`}</span>
          </span>
        </button>
        <div className="app-entry-actions">
          <AppStatus value={app.status} />
          {!isMobile && canManage(app) && (
            <Button type="text" icon={<EditOutlined />} aria-label={`编辑 ${app.appName}`} title="编辑应用" onClick={() => handleOpenModal(app)} />
          )}
          <Dropdown menu={{ items }} trigger={['click']} placement="bottomRight"
            overlayStyle={{ maxHeight: '70dvh', overflowY: 'auto' }}>
            <Button type="text" aria-label={`${app.appName} 更多操作`} icon={<MoreOutlined />} />
          </Dropdown>
        </div>
        <dl className="app-entry-facts">
          <div><dt>当前版本</dt><dd title={app.currentVersion}>{app.currentVersion || '—'}</dd></div>
          <div><dt>业务模式</dt><dd>{BUSINESS_MODELS[app.businessModel] || '未知'}</dd></div>
          <div><dt>流量使用</dt><dd>{renderTraffic(app)}</dd></div>
        </dl>
        {renderShortcuts(app)}
      </article>
    );
  };

  const versionSection = (
    <>
      {!versionFirst && <Divider>版本信息</Divider>}

      <Row gutter={isMobile ? [8, 0] : 16}>
        <Col xs={24} sm={12}>
          <Form.Item label="当前版本" name="currentVersion">
            <Input placeholder="如：1.0.0" />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12}>
          <Form.Item label="最低支持版本" name="minVersion">
            <Input placeholder="如：1.0.0" />
          </Form.Item>
        </Col>
      </Row>

      <Form.Item label="应用公告" name="notice">
        <TextArea
          placeholder="请输入应用公告"
          autoSize={{ minRows: 4, maxRows: 15 }}
        />
      </Form.Item>

      <section className="cg-release-settings" aria-labelledby="cg-release-settings-title">
        <h3 id="cg-release-settings-title">更新发布</h3>
        <Form.Item label="更新公告" name="updateNotice">
          <TextArea
            placeholder="请输入更新公告，描述最新版本的更新内容"
            autoSize={{ minRows: 4, maxRows: 15 }}
          />
        </Form.Item>

        {updatePackageField}
      </section>
    </>
  );
  const editTitle = versionFirst ? (isMobile ? '版本管理' : `版本管理：${editingApp?.appName}`) : editingApp ? '编辑应用' : '创建应用';
  const editForm = (
    <Form
      form={form}
      layout="vertical"
      initialValues={{
        businessModel: 1,
        status: 1,
        trafficLimit: 0,
        unbindTimeDeductMode: 'NONE',
        unbindCooldownHours: 0,
      }}
    >
      {versionFirst && <>{versionSection}<Divider>基础信息</Divider></>}
      <Form.Item
        label="应用名称"
        name="appName"
        rules={[
          { required: true, message: '请输入应用名称' },
          { max: 100, message: '应用名称不能超过100个字符' },
        ]}
      >
        <Input placeholder="请输入应用名称" />
      </Form.Item>

      <Form.Item
        label="应用描述"
        name="description"
        rules={[{ max: 500, message: '描述不能超过500个字符' }]}
      >
        <TextArea
          placeholder="请输入应用描述"
          autoSize={{ minRows: 3, maxRows: 10 }}
        />
      </Form.Item>

      <Form.Item
        label="终端用户注册邮箱后缀"
        name="registrationEmailDomains"
        extra="每行一个完整域名，例如 qq.com；留空表示不限。仅影响这个应用的邮箱注册。"
        rules={[{ max: 4000, message: '邮箱后缀配置不能超过4000个字符' }]}
      >
        <TextArea placeholder={'qq.com\nexample.com'} autoSize={{ minRows: 2, maxRows: 6 }} maxLength={4000} showCount />
      </Form.Item>

      <Row gutter={isMobile ? [8, 0] : 16}>
        <Col xs={24} sm={12}>
          <Form.Item
            label="应用分类"
            name="category"
            rules={[{ max: 50, message: '分类不能超过50个字符' }]}
          >
            <Input placeholder="如：游戏、工具等" />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12}>
          <Form.Item
            label="标签"
            name="tags"
            rules={[{ max: 255, message: '标签不能超过255个字符' }]}
          >
            <Input placeholder="多个标签用逗号分隔" />
          </Form.Item>
        </Col>
      </Row>

      <Row gutter={isMobile ? [8, 0] : 16}>
        <Col xs={24} sm={12}>
          <Form.Item
            label="业务模式"
            name="businessModel"
            rules={[{ required: true, message: '请选择业务模式' }]}
          >
            <Select>
              <Select.Option value={1}>付费</Select.Option>
              <Select.Option value={2}>免费</Select.Option>
              <Select.Option value={3}>试用+付费</Select.Option>
            </Select>
          </Form.Item>
        </Col>
        <Col xs={24} sm={12}>
          <Form.Item label="状态" name="status">
            <Select>
              <Select.Option value={1}>正常</Select.Option>
              <Select.Option value={2}>维护</Select.Option>
              <Select.Option value={3}>停用</Select.Option>
            </Select>
          </Form.Item>
        </Col>
      </Row>

      <Form.Item
        label="流量限制 (字节)"
        name="trafficLimit"
        tooltip="0 表示不限制"
      >
        <InputNumber
          style={{ width: '100%' }}
          min={0}
          placeholder="0 表示不限制"
        />
      </Form.Item>

      <Divider>卡密换绑扣时</Divider>
      <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
        仅对通过三方接口更换已绑定设备的卡密生效。首次绑定、永久卡和后台解绑均不扣时。
      </Text>
      <Row gutter={isMobile ? [8, 0] : 16}>
        <Col xs={24} sm={12}>
          <Form.Item label="扣时模式" name="unbindTimeDeductMode">
            <Select
              options={[
                { value: 'NONE', label: '不扣' },
                { value: 'PERCENT', label: '按剩余时长百分比' },
                { value: 'HOURS', label: '固定扣除小时' },
              ]}
            />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12}>
          <Form.Item noStyle shouldUpdate={(prev, cur) => prev.unbindTimeDeductMode !== cur.unbindTimeDeductMode}>
            {() => {
              const mode = form.getFieldValue('unbindTimeDeductMode') as string | undefined;
              if (!mode || mode === 'NONE') {
                return null;
              }
              return (
                <Form.Item
                  label={mode === 'PERCENT' ? '扣除比例 (%)' : '扣除小时数'}
                  name="unbindTimeDeductValue"
                  rules={[
                    { required: true, message: '请填写数值' },
                    {
                      type: 'number',
                      min: mode === 'PERCENT' ? 0 : 0,
                      max: mode === 'PERCENT' ? 100 : undefined,
                      message:
                        mode === 'PERCENT' ? '百分比需在 0～100 之间' : '须为非负数',
                    },
                  ]}
                  extra={
                    mode === 'PERCENT'
                      ? '例如 10 表示每次三方换绑扣掉「当前剩余有效期」的 10%'
                      : '支持小数，例如 2.5 表示每次三方换绑扣 2.5 小时'
                  }
                >
                  <InputNumber
                    style={{ width: '100%' }}
                    min={0}
                    max={mode === 'PERCENT' ? 100 : undefined}
                    step={mode === 'PERCENT' ? 1 : 0.5}
                  />
                </Form.Item>
              );
            }}
          </Form.Item>
        </Col>
      </Row>
      <Row gutter={isMobile ? [8, 0] : 16}>
        <Col xs={24} sm={12}>
          <Form.Item
            label="解绑冷却时间(小时)"
            name="unbindCooldownHours"
            tooltip="0 表示不限制；仅影响三方卡密换绑接口"
            rules={[{ type: 'number', min: 0, message: '不能小于 0' }]}
          >
            <InputNumber style={{ width: '100%' }} min={0} step={1} placeholder="0 表示不限制" />
          </Form.Item>
        </Col>
      </Row>

      {!versionFirst && versionSection}
    </Form>
  );

  const resetPricingForm = () => {
    setEditingPricing(null);
    setShowPricingForm(false);
  };
  const closePricing = () => {
    if (pricingSaving) return;
    setPricingModalVisible(false);
    resetPricingForm();
  };
  const openPricingForm = (plan?: PricingPlan) => {
    setEditingPricing(plan ?? null);
    setShowPricingForm(true);
  };
  const renderPricingActions = (record: PricingPlan) => (
    <Space>
      <Button onClick={() => openPricingForm(record)}>编辑</Button>
      <Button type="text" danger onClick={() => {
        Modal.confirm({
          title: '确认删除', content: `确定删除方案「${record.planName}」？`,
          okType: 'danger', okText: '删除', cancelText: '取消',
          onOk: async () => {
            await pricingPlanApi.delete(pricingApp!.id, record.id);
            message.success('删除成功');
            loadPricingPlans(pricingApp!.id);
          },
        });
      }}>删除</Button>
    </Space>
  );
  const pricingTitle = `${showPricingForm ? (editingPricing ? '编辑方案' : '新增方案') : '价格方案'} - ${pricingApp?.appName || ''}`;
  const pricingContent = showPricingForm ? (
    <Form initialValues={editingPricing ?? { sortOrder: 0, enabled: true }} layout="vertical" disabled={pricingSaving} onFinish={async (values: PricingPlanInput) => {
      if (pricingSaving || !pricingApp) return;
      setPricingSaving(true);
      try {
        if (editingPricing) {
          await pricingPlanApi.update(pricingApp.id, editingPricing.id, values);
          message.success('更新成功');
        } else {
          await pricingPlanApi.create(pricingApp.id, values);
          message.success('创建成功');
        }
        resetPricingForm();
        loadPricingPlans(pricingApp.id);
      } catch {
        // 错误由请求拦截器提示，保留当前输入。
      } finally {
        setPricingSaving(false);
      }
    }}>
      <Row gutter={16}>
        <Col xs={24} sm={8}>
          <Form.Item name="planName" label="方案名称" rules={[{ required: true, message: '请输入方案名称' }]}>
            <Input placeholder="如：月度会员" />
          </Form.Item>
        </Col>
        <Col xs={12} sm={8}>
          <Form.Item name="planType" label="类型" rules={[{ required: true, message: '请选择类型' }]}>
            <Select placeholder="选择类型" options={[{ value: 'MEMBER', label: '会员' }, { value: 'TRIAL', label: '试用' }]} />
          </Form.Item>
        </Col>
        <Col xs={12} sm={8}>
          <Form.Item name="durationDays" label="时长(天)" rules={[{ required: true, message: '请输入天数' }]}>
            <InputNumber min={1} style={{ width: '100%' }} placeholder="30" />
          </Form.Item>
        </Col>
      </Row>
      <Row gutter={16}>
        <Col xs={24} sm={8}>
          <Form.Item name="priceFen" label="现价(元)" rules={[{ required: true, message: '请输入现价' }]}
            getValueProps={(v: number | undefined) => ({ value: v == null ? null : v / 100 })}
            normalize={(v: number | null) => v == null ? null : Math.round(v * 100)}>
            <InputNumber min={0.01} precision={2} style={{ width: '100%' }} placeholder="如：25.00" />
          </Form.Item>
        </Col>
        <Col xs={12} sm={8}>
          <Form.Item name="sortOrder" label="排序">
            <InputNumber min={0} style={{ width: '100%' }} />
          </Form.Item>
        </Col>
        <Col xs={12} sm={8}>
          <Form.Item name="enabled" label="状态">
            <Select options={[{ value: true, label: '启用' }, { value: false, label: '禁用' }]} />
          </Form.Item>
        </Col>
      </Row>
      <Row gutter={16}>
        <Col xs={24} sm={12}>
          <Form.Item name="originalPriceFen" label="原价(元)" extra="选填；高于现价时展示原价和优惠标签"
            getValueProps={(v: number | undefined) => ({ value: v == null ? null : v / 100 })}
            normalize={(v: number | null) => v == null ? null : Math.round(v * 100)}>
            <InputNumber min={0.01} precision={2} style={{ width: '100%' }} placeholder="如：40.00" />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12}>
          <Form.Item name="stockRemaining" label="剩余可售(份)" extra="留空为不限量；0 为售罄。下单占用，未支付关闭后返还。">
            <InputNumber min={0} max={2147483646} precision={0} style={{ width: '100%' }} placeholder="不限量" />
          </Form.Item>
        </Col>
      </Row>
      <Form.Item name="revision" hidden><InputNumber /></Form.Item>
      <Form.Item>
        <Space>
          <Button type="primary" loading={pricingSaving} htmlType="submit">{editingPricing ? '保存' : '创建'}</Button>
          <Button onClick={resetPricingForm}>取消</Button>
        </Space>
      </Form.Item>
    </Form>
  ) : (
    <div className="app-pricing-list">
      <Button type="primary" icon={<PlusOutlined />} onClick={() => openPricingForm()}>新增方案</Button>
      {pricingError ? (
        <Alert type="error" message={pricingError} action={<Button onClick={() => loadPricingPlans(pricingApp!.id)}>重试</Button>} />
      ) : isMobile ? (
        <Spin spinning={pricingLoading}>
          {!pricingLoading && !pricingList.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无价格方案" />}
          {pricingList.map(plan => (
            <article className="app-pricing-item" key={plan.id}>
              <div>
                <strong>{plan.planName}</strong>
                <Badge status={plan.enabled ? 'success' : 'default'} text={plan.enabled ? '启用' : '禁用'} />
              </div>
              <Space wrap>
                <span>{plan.planType === 'MEMBER' ? '会员' : plan.planType === 'TRIAL' ? '试用' : plan.planType}</span>
                {plan.durationDays != null && <span>{plan.durationDays} 天</span>}
                <span>{plan.stockRemaining == null ? '不限量' : plan.stockRemaining === 0 ? '已售罄' : `剩余 ${plan.stockRemaining} 份`}</span>
                <span>排序 {plan.sortOrder}</span>
              </Space>
              <div>
                <span>
                  <strong>¥{(plan.priceFen / 100).toFixed(2)}</strong>
                  {plan.originalPriceFen != null && <del>¥{(plan.originalPriceFen / 100).toFixed(2)}</del>}
                </span>
                {renderPricingActions(plan)}
              </div>
            </article>
          ))}
        </Spin>
      ) : (
        <Table
          dataSource={pricingList}
          scroll={{ x: 960 }}
          rowKey="id"
          loading={pricingLoading}
          pagination={false}
          size="small"
          columns={[
            { title: '方案名称', dataIndex: 'planName', key: 'planName' },
            { title: '类型', dataIndex: 'planType', key: 'planType', render: (v: string) => v === 'MEMBER' ? '会员' : v === 'TRIAL' ? '试用' : v },
            { title: '时长(天)', dataIndex: 'durationDays', key: 'durationDays' },
            { title: '现价(元)', dataIndex: 'priceFen', key: 'priceFen', render: (v: number) => v != null ? `¥${(v / 100).toFixed(2)}` : '-' },
            { title: '原价(元)', dataIndex: 'originalPriceFen', key: 'originalPriceFen', render: (v: number | null) => v != null ? `¥${(v / 100).toFixed(2)}` : '-' },
            { title: '剩余可售', dataIndex: 'stockRemaining', key: 'stockRemaining', render: (v: number | null) => v == null ? '不限量' : v === 0 ? <Tag>已售罄</Tag> : `${v} 份` },
            { title: '排序', dataIndex: 'sortOrder', key: 'sortOrder' },
            { title: '状态', dataIndex: 'enabled', key: 'enabled', render: (v: boolean) => <Tag color={v ? 'success' : 'default'}>{v ? '启用' : '禁用'}</Tag> },
            {
              title: '操作', key: 'action',
              render: (_: unknown, record: PricingPlan) => renderPricingActions(record),
            },
          ]}
        />
      )}
    </div>
  );

  return (
    <>
      <section className="app-directory" aria-label="应用管理">
        <div className="app-directory-heading">
          <h1>应用管理</h1>
          <Button onClick={() => fetchApplications()} disabled={loading} aria-label="刷新" title="刷新" icon={<ReloadOutlined />} type="text" />
          <Button type="primary" icon={<PlusOutlined />} onClick={() => handleOpenModal()}>创建应用</Button>
        </div>
        <div className="app-directory-controls">
          <Input.Search allowClear placeholder="搜索应用名称" aria-label="搜索应用名称" value={search}
            onChange={event => setSearch(event.target.value)} onSearch={value => applyFilters(value, query.status)} />
          <Select aria-label="应用状态" value={query.status ?? 0}
            options={[{ value: 0, label: '全部状态' }, ...APP_STATUSES]}
            onChange={value => applyFilters(search, value || undefined)} />
          <Segmented<'cards' | 'list'> value={view} onChange={setView} aria-label="切换视图"
            options={[
              { value: 'cards', label: '卡片', icon: <AppstoreOutlined /> },
              { value: 'list', label: '列表', icon: <UnorderedListOutlined /> },
            ]} />
        </div>
        <Spin spinning={loading}>
          {loadError ? (
            <Alert type="error" showIcon message={loadError} action={<Button onClick={() => fetchApplications()}>重试</Button>} />
          ) : applications.length > 0 ? (
            <div className={`app-directory-${view}`}>{applications.map(renderEntry)}</div>
          ) : loading ? <div className="app-directory-loading" /> : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={query.appName || query.status ? '没有匹配的应用' : '还没有应用'}>
              {query.appName || query.status ? (
                <Button onClick={() => { setSearch(''); applyFilters(''); }}>清除筛选</Button>
              ) : <Button onClick={() => handleOpenModal()}>创建第一个应用</Button>}
            </Empty>
          )}
        </Spin>
        {!loadError && pagination.total > 0 && (
          <div className="app-directory-pagination">
            <span>共 {pagination.total} 个应用</span>
            <Pagination {...pagination} size={isMobile ? 'small' : 'default'} simple={isMobile} showSizeChanger={!isMobile}
              disabled={loading} onChange={(page, size) => fetchApplications(page, size)} />
          </div>
        )}
      </section>

      <Drawer open={!!detailApp} title="应用详情" width={isMobile ? '100%' : 460}
        onClose={() => { setDetailApp(null); setShowSecret(false); }}
        extra={detailApp && canManage(detailApp) && (
          <Button type="primary" icon={<EditOutlined />} onClick={() => handleOpenModal(detailApp)}>编辑应用</Button>
        )}>
        {detailApp && (
          <div className="app-directory-detail">
            <div className="app-directory-heading">
              <AppIcon app={detailApp} />
              <h2>{detailApp.appName}</h2>
              <AppStatus value={detailApp.status} />
            </div>
            {detailApp.description && <p>{detailApp.description}</p>}
            {renderShortcuts(detailApp)}
            <dl>
              <dt>应用 ID</dt><dd>{detailApp.id}</dd>
              <dt>分类</dt><dd>{detailApp.category || '未分类'}</dd>
              <dt>业务模式</dt><dd>{BUSINESS_MODELS[detailApp.businessModel] || '未知'}</dd>
              <dt>流量使用</dt><dd>{renderTraffic(detailApp)}</dd>
              <dt>创建者</dt><dd>{detailApp.ownerName || '—'}</dd>
              <dt>创建时间</dt><dd>{detailApp.createdAt ? new Date(detailApp.createdAt).toLocaleString('zh-CN') : '—'}</dd>
              <dt>当前版本</dt><dd>{detailApp.currentVersion || '—'}</dd>
              <dt>最低支持版本</dt><dd>{detailApp.minVersion || '—'}</dd>
            </dl>
            {canManage(detailApp) && (detailApp.appKey || detailApp.appSecret) && (
              <>
                <h3>应用密钥</h3>
                <dl>
                  <dt>AppKey</dt><dd>{detailApp.appKey ? <Text copyable>{detailApp.appKey}</Text> : '—'}</dd>
                  {detailApp.appSecret && (
                    <>
                      <dt>AppSecret</dt>
                      <dd>
                        {showSecret ? <Text copyable={{ text: detailApp.appSecret }}>{detailApp.appSecret.slice(0, 12)}…</Text> : '••••••••'}
                        <Button type="text" aria-label={showSecret ? '隐藏 AppSecret' : '显示 AppSecret 前缀'}
                          icon={showSecret ? <EyeInvisibleOutlined /> : <EyeOutlined />} onClick={() => setShowSecret(value => !value)} />
                      </dd>
                    </>
                  )}
                </dl>
              </>
            )}
          </div>
        )}
      </Drawer>

      {/* 创建/编辑弹窗 */}
      {isMobile ? (
        <M5BottomSheet
          open={modalVisible}
          onClose={closeEditModal}
          title={editTitle}
          footer={
            <>
              <Button style={{ flex: 1, height: 44, borderRadius: 10 }} disabled={updatePackageUploading} onClick={closeEditModal}>取消</Button>
              <Button type="primary" style={{ flex: 1, height: 44, borderRadius: 10 }} disabled={updatePackageUploading} onClick={handleSubmit}>确定</Button>
            </>
          }
        >
          {editForm}
        </M5BottomSheet>
      ) : (
        <Modal
          title={editTitle}
          destroyOnHidden
          open={modalVisible}
          onOk={handleSubmit}
          onCancel={closeEditModal}
          closable={!updatePackageUploading}
          keyboard={!updatePackageUploading}
          maskClosable={!updatePackageUploading}
          okButtonProps={{ disabled: updatePackageUploading }}
          cancelButtonProps={{ disabled: updatePackageUploading }}
          width={700}
          okText="确定"
          cancelText="取消"
          className="app-edit-modal"
        >
          {editForm}
        </Modal>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={encryptionModalVisible}
          onClose={closeEncryption}
          title="加密配置"
          footer={
            <>
              <Button style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={closeEncryption} disabled={encryptionSaving}>取消</Button>
              <Button type="primary" style={{ flex: 1, height: 44, borderRadius: 10 }} disabled={!encryptionRequest.current.ready || !!encryptionError || encryptionSaving || (!!encryptionJsonError || encryptionLoading || encryptionSaving)} loading={encryptionSaving} onClick={() => void handleSaveEncryptionConfig()}>确定</Button>
            </>
          }
        >
          {encryptionFeedback}
          {/* 加密方式选择 */}
          {encryptionPlugins.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <Text style={{ marginRight: 8 }}>加密方式：</Text>
              <Select
                value={selectedPluginId}
                onChange={handlePluginChange}
                style={{ width: 280, maxWidth: '100%' }}
                options={encryptionPlugins.map(p => ({
                  label: p.pluginName || p.pluginId,
                  value: p.pluginId,
                }))} disabled={encryptionLoading || encryptionSaving || !!encryptionError}
              />
            </div>
          )}
          <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
            请按插件模板填写 JSON 配置：
            <Tag style={{ marginInline: '0 6px', fontFamily: 'Consolas, Monaco, monospace' }}>
              {encryptionPlugins.find(p => p.pluginId === selectedPluginId)?.pluginName || selectedPluginId || 'aes-default'}
            </Tag>
          </Text>
          <div
            style={{
              border: `1px solid ${encryptionJsonError || templateMismatch ? '#ff4d4f' : '#d9d9d9'}`,
              borderRadius: 8,
              overflow: 'hidden',
            }}
          >
            <CodeMirror
              value={encryptionConfigJson}
              height="340px"
              extensions={[json()]}
              editable={!encryptionLoading && !encryptionSaving && !encryptionError && encryptionRequest.current.ready}
              basicSetup={{
                lineNumbers: true,
                highlightActiveLine: true,
                foldGutter: true,
              }}
              onChange={(value: string) => {
                setEncryptionConfigJson(value);
                checkTemplateMismatch(encryptionTemplateKeys);
              }}
            />
          </div>
          {encryptionJsonError ? (
            <Text type="danger" style={{ display: 'block', marginTop: 8 }}>
              {encryptionJsonError}
            </Text>
          ) : templateMismatch ? (
            <Alert
              type="error"
              showIcon
              icon={<WarningOutlined />}
              style={{ marginTop: 8 }}
              message="加密配置与当前插件模板不匹配"
              description={
                <Space>
                  <span>配置的 key 与插件模板不一致，点击右侧使用新模板。</span>
                  <Button size="small" type="primary" onClick={handleApplyTemplate}>
                    使用新模板
                  </Button>
                </Space>
              }
            />
          ) : (
            <Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
              JSON 校验通过{encryptionTemplateKeys && encryptionTemplateKeys.length > 0 ? '，模板匹配' : ''}
            </Text>
          )}
        </M5BottomSheet>
      ) : (
        <Modal
          title={
            encryptionApp ? (
              <div className="dialog-heading">
                <Space>
                  <SlidersOutlined />
                  <span>加密配置</span>
                  <Text type="secondary" style={{ fontSize: 14, fontWeight: 'normal' }}>
                    {encryptionApp.appName} (ID: {encryptionApp.id})
                  </Text>
                </Space>
                <Button
                  size="small"
                  icon={<SyncOutlined />}
                  onClick={handleTemplateCheck}
                >
                  模板检测
                </Button>
              </div>
            ) : (
              '加密配置'
            )
          }
          open={encryptionModalVisible}
          onCancel={closeEncryption}
          width={720}
          okText="保存"
          cancelText="取消"
          confirmLoading={encryptionSaving}
          okButtonProps={{ disabled: !!encryptionJsonError || encryptionLoading || !!encryptionError || !encryptionRequest.current.ready }}
          onOk={() => void handleSaveEncryptionConfig()}
          destroyOnHidden closable={!encryptionSaving} maskClosable={!encryptionSaving} keyboard={!encryptionSaving} cancelButtonProps={{ disabled: encryptionSaving }}
        >
          {encryptionFeedback}
          {/* 加密方式选择 */}
          {encryptionPlugins.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <Text style={{ marginRight: 8 }}>加密方式：</Text>
              <Select
                value={selectedPluginId}
                onChange={handlePluginChange}
                style={{ width: 280, maxWidth: '100%' }}
                options={encryptionPlugins.map(p => ({
                  label: p.pluginName || p.pluginId,
                  value: p.pluginId,
                }))} disabled={encryptionLoading || encryptionSaving || !!encryptionError}
              />
            </div>
          )}
          <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
            请按插件模板填写 JSON 配置：
            <Tag style={{ marginInline: '0 6px', fontFamily: 'Consolas, Monaco, monospace' }}>
              {encryptionPlugins.find(p => p.pluginId === selectedPluginId)?.pluginName || selectedPluginId || 'aes-default'}
            </Tag>
          </Text>
          <div
            style={{
              border: `1px solid ${encryptionJsonError || templateMismatch ? '#ff4d4f' : '#d9d9d9'}`,
              borderRadius: 8,
              overflow: 'hidden',
            }}
          >
            <CodeMirror
              value={encryptionConfigJson}
              height="340px"
              extensions={[json()]}
              editable={!encryptionLoading && !encryptionSaving && !encryptionError && encryptionRequest.current.ready}
              basicSetup={{
                lineNumbers: true,
                highlightActiveLine: true,
                foldGutter: true,
              }}
              onChange={(value: string) => {
                setEncryptionConfigJson(value);
                checkTemplateMismatch(encryptionTemplateKeys);
              }}
            />
          </div>
          {encryptionJsonError ? (
            <Text type="danger" style={{ display: 'block', marginTop: 8 }}>
              {encryptionJsonError}
            </Text>
          ) : templateMismatch ? (
            <Alert
              type="error"
              showIcon
              icon={<WarningOutlined />}
              style={{ marginTop: 8 }}
              message="加密配置与当前插件模板不匹配"
              description={
                <Space>
                  <span>配置的 key 与插件模板不一致，点击右侧使用新模板。</span>
                  <Button size="small" type="primary" onClick={handleApplyTemplate}>
                    使用新模板
                  </Button>
                </Space>
              }
            />
          ) : (
            <Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
              JSON 校验通过{encryptionTemplateKeys && encryptionTemplateKeys.length > 0 ? '，模板匹配' : ''}
            </Text>
          )}
        </Modal>
      )}

      <Modal title={ledgerAgent?.agentCode + ' · 制卡流水'} open={!!ledgerAgent} className="cg-ledger" width={920}
        footer={null} keyboard onCancel={() => setLedgerAgent(undefined)}
        afterOpenChange={open => { if (open) document.querySelector<HTMLButtonElement>(".cg-ledger .ant-modal-close")?.focus(); }}>
        <Space wrap style={{ marginBottom: 16 }}>
          <Select placeholder="全部类型" allowClear style={{ width: 140 }}
            options={[{value: 'CREDIT', label: '分配金额'}, {value: 'DEBIT', label: '调减余额'}, {value: 'ISSUE', label: '制卡扣款'}]}
            value={ledgerFilter.action} onChange={action => setLedgerFilter({ ...ledgerFilter, action, page: 1 })} />
          <Select placeholder="全部卡种" allowClear style={{ width: 160 }} options={AGENT_QUOTA_TYPES}
            value={ledgerFilter.type} onChange={type => setLedgerFilter({ ...ledgerFilter, type, page: 1 })} />
        </Space>
        {isMobile ? <Spin spinning={!ledger}>
          {ledger?.records.length === 0 && <Empty description="暂无流水" />}
          {ledger?.records.map(entry => <article key={entry.id} className="cg-agent-mobile-row">
            <div className="cg-agent-mobile-heading">
              <div>
                <strong>{entry.action === 'ISSUE' ? '制卡扣款' : entry.action === 'CREDIT' ? '分配金额' : '调减余额'}</strong>
                <small>{entry.createdAt.replace('T', ' ')}</small>
              </div>
              <div><strong>{entry.amount > 0 ? '+' : ''}{entry.amount.toFixed(2)} 元</strong>
                <small>余额 ¥{entry.balance.toFixed(2)}</small></div>
            </div>
            <details>
              <summary>流水详情</summary>
              <p>操作人 #{entry.actorId}</p>
              {entry.keyType && <p>{AGENT_QUOTA_TYPES.find(type => type.value === entry.keyType)?.label ?? entry.keyType} · {entry.quantity} 张 · ¥{entry.unitPrice?.toFixed(2)} / 张</p>}
            </details>
          </article>)}
          <Pagination size="small" current={ledgerFilter.page} total={ledger?.total} pageSize={10}
            showSizeChanger={false} onChange={page => setLedgerFilter({ ...ledgerFilter, page })} />
        </Spin> : <Table<AgentLedgerEntry> rowKey="id" size="small" scroll={{ x: 780 }} loading={!ledger} dataSource={ledger?.records}
          pagination={{ current: ledgerFilter.page, total: ledger?.total, pageSize: 10, showSizeChanger: false,
            onChange: page => setLedgerFilter({ ...ledgerFilter, page }) }}
          columns={[
            {title: '时间', dataIndex: 'createdAt', render: value => value.replace('T', ' ')},
            {title: '操作人', dataIndex: 'actorId', render: value => '#' + value},
            {title: '类型', dataIndex: 'action', render: value => value === 'CREDIT' ? '分配金额' : value === 'DEBIT' ? '调减余额' : '制卡扣款'},
            {title: '卡种', dataIndex: 'keyType', render: value => AGENT_QUOTA_TYPES.find(type => type.value === value)?.label ?? '—'},
            {title: '张数', dataIndex: 'quantity', render: value => value ?? '—'},
            {title: '单价', dataIndex: 'unitPrice', render: value => value?.toFixed(2) ?? '—'},
            {title: '变动（元）', dataIndex: 'amount', render: value => <Text type={value > 0 ? 'success' : undefined}>{value > 0 ? '+' : ''}{value.toFixed(2)}</Text>},
            {title: '余额（元）', dataIndex: 'balance', render: value => value.toFixed(2)},
          ]} />}
      </Modal>
      {isMobile ? (
        <M5BottomSheet
          open={agentModalVisible}
          onClose={() => { if (agentPending.current || ledgerAgent) return; agentRequest.current.generation++; lookupRequest.current++; (() => {
            setAgentModalVisible(false);
            setAgentApp(null);
            setEditingAgent(null);
            setBindGithubId('');
            setBindUser(null);
            agentForm.resetFields();
          })(); }}
          title={agentApp ? `代理配置 - ${agentApp.appName} (ID: ${agentApp.id})` : '代理配置'}
          footer={null}
        >
          {!agentEditing && agentQuotaTable}
          {agentEditing && (
              <Card size="small" title={<Space>
                <Button type="text" aria-label="返回额度" icon={<ArrowLeftOutlined />}
                  onClick={() => setAgentEditing(false)} disabled={agentSaving} />
                {editingAgent ? '编辑代理' : '新建代理'}
              </Space>}>
                {agentError && <Alert type="error" showIcon message={agentError} action={<Button onClick={() => agentApp && void loadAppAgents(agentApp.id)}>重试</Button>} />}
                <Form
                  form={agentForm}
                  layout="vertical"
                  initialValues={{ scopeMode: 'OWN_ONLY', enabled: true, permissions: [] }} disabled={agentSaving || agentLoading || !!agentError}
                >
                  <Form.Item name="agentCode" label="代理名称" rules={[{ required: true, message: '请输入代理名称' }]}>
                    <Input placeholder="例如 华东渠道A" />
                  </Form.Item>
                  <Form.Item label="绑定后台用户" required>
                    <Space.Compact style={{ width: '100%' }}>
                      <Input
                        value={bindGithubId}
                        onChange={(e) => { lookupRequest.current++; setBindLookupLoading(false); setBindGithubId(e.target.value); setBindUser(null); agentForm.setFieldValue('userId', undefined); }}
                        placeholder="输入对方已验证邮箱或 GitHub ID"
                      />
                      <Button loading={bindLookupLoading} onClick={() => void handleLookupBindUser()}>
                        查询
                      </Button>
                    </Space.Compact>
                    <Form.Item name="userId" hidden rules={[{ required: true, message: '请先查询并选择用户' }]}>
                      <Input />
                    </Form.Item>
                    <div style={{ marginTop: 8 }}>
                      {bindUser ? (
                        <Text type="success">
                          已匹配用户：{bindUser.name || bindUser.login || '-'}（ID: {bindUser.id}）
                        </Text>
                      ) : (
                        <Text type="secondary">未选择用户</Text>
                      )}
                    </div>
                  </Form.Item>
                  <Form.Item name="scopeMode" label="数据范围">
                    <Select
                      options={[
                        { label: '仅代理自己创建数据', value: 'OWN_ONLY' },
                        { label: '应用内全部数据', value: 'ALL_IN_APP' },
                      ]}
                    />
                  </Form.Item>
                  <Form.Item name="enabled" label="启用状态" valuePropName="checked">
                    <Switch />
                  </Form.Item>
                  <Form.Item name="permissions" label="代理权限">
                    <Select mode="multiple" options={AGENT_PERMISSION_OPTIONS} />
                  </Form.Item>
                  {quotaFields}
                  <Form.Item name="remark" label="备注">
                    <TextArea autoSize={{ minRows: 2, maxRows: 4 }} />
                  </Form.Item>
                  <Space>
                    <Button type="primary" loading={agentSaving} onClick={() => void submitAgentForm()} disabled={agentSaving || agentLoading || !!agentError}>
                      保存
                    </Button>
                    <Button
                      disabled={agentSaving}
                      onClick={() => {
                        if (agentPending.current) return;
                        lookupRequest.current++; setBindLookupLoading(false);
                        setEditingAgent(null);
                        setBindGithubId('');
                        setBindUser(null);
                        agentForm.resetFields();
                      }}
                    >
                      重置
                    </Button>
                  </Space>
                </Form>
              </Card>
          )}
        </M5BottomSheet>
      ) : (
        <Modal
          title={agentApp ? `代理配置 - ${agentApp.appName} (ID: ${agentApp.id})` : '代理配置'}
          open={agentModalVisible}
          onCancel={() => { if (agentPending.current || ledgerAgent) return; agentRequest.current.generation++; lookupRequest.current++; (() => {
            setAgentModalVisible(false);
            setAgentApp(null);
            setEditingAgent(null);
            setBindGithubId('');
            setBindUser(null);
            agentForm.resetFields();
          })(); }}
          width={1080}
          footer={null}
          destroyOnHidden closable={!agentSaving} maskClosable={!agentSaving} keyboard={!agentSaving && !ledgerAgent}
        >
          {!agentEditing && agentQuotaTable}
          {agentEditing && (
              <Card size="small" title={<Space>
                <Button type="text" aria-label="返回额度" icon={<ArrowLeftOutlined />}
                  onClick={() => setAgentEditing(false)} disabled={agentSaving} />
                {editingAgent ? '编辑代理' : '新建代理'}
              </Space>}>
                {agentError && <Alert type="error" showIcon message={agentError} action={<Button onClick={() => agentApp && void loadAppAgents(agentApp.id)}>重试</Button>} />}
                <Form
                  form={agentForm}
                  layout="vertical"
                  initialValues={{ scopeMode: 'OWN_ONLY', enabled: true, permissions: [] }} disabled={agentSaving || agentLoading || !!agentError}
                >
                  <Form.Item name="agentCode" label="代理名称" rules={[{ required: true, message: '请输入代理名称' }]}>
                    <Input placeholder="例如 华东渠道A" />
                  </Form.Item>
                  <Form.Item label="绑定后台用户" required>
                    <Space.Compact style={{ width: '100%' }}>
                      <Input
                        value={bindGithubId}
                        onChange={(e) => { lookupRequest.current++; setBindLookupLoading(false); setBindGithubId(e.target.value); setBindUser(null); agentForm.setFieldValue('userId', undefined); }}
                        placeholder="输入对方已验证邮箱或 GitHub ID"
                      />
                      <Button loading={bindLookupLoading} onClick={() => void handleLookupBindUser()}>
                        查询
                      </Button>
                    </Space.Compact>
                    <Form.Item name="userId" hidden rules={[{ required: true, message: '请先查询并选择用户' }]}>
                      <Input />
                    </Form.Item>
                    <div style={{ marginTop: 8 }}>
                      {bindUser ? (
                        <Text type="success">
                          已匹配用户：{bindUser.name || bindUser.login || '-'}（ID: {bindUser.id}）
                        </Text>
                      ) : (
                        <Text type="secondary">未选择用户</Text>
                      )}
                    </div>
                  </Form.Item>
                  <Form.Item name="scopeMode" label="数据范围">
                    <Select
                      options={[
                        { label: '仅代理自己创建数据', value: 'OWN_ONLY' },
                        { label: '应用内全部数据', value: 'ALL_IN_APP' },
                      ]}
                    />
                  </Form.Item>
                  <Form.Item name="enabled" label="启用状态" valuePropName="checked">
                    <Switch />
                  </Form.Item>
                  <Form.Item name="permissions" label="代理权限">
                    <Select mode="multiple" options={AGENT_PERMISSION_OPTIONS} />
                  </Form.Item>
                  {quotaFields}
                  <Form.Item name="remark" label="备注">
                    <TextArea autoSize={{ minRows: 2, maxRows: 4 }} />
                  </Form.Item>
                  <Space>
                    <Button type="primary" loading={agentSaving} onClick={() => void submitAgentForm()} disabled={agentSaving || agentLoading || !!agentError}>
                      保存
                    </Button>
                    <Button
                      disabled={agentSaving}
                      onClick={() => {
                        if (agentPending.current) return;
                        lookupRequest.current++; setBindLookupLoading(false);
                        setEditingAgent(null);
                        setBindGithubId('');
                        setBindUser(null);
                        agentForm.resetFields();
                      }}
                    >
                      重置
                    </Button>
                  </Space>
                </Form>
              </Card>
          )}
        </Modal>
      )}

      {/* 价格方案弹窗 */}
      {isMobile ? (
        <M5BottomSheet open={pricingModalVisible} title={pricingTitle} closeText="关闭" onClose={closePricing}>
          {pricingContent}
        </M5BottomSheet>
      ) : (
        <Modal open={pricingModalVisible} title={pricingTitle} onCancel={closePricing} footer={null} width={showPricingForm ? 700 : 1060}>
          {pricingContent}
        </Modal>
      )}

      {/* 支付配置弹窗 */}
      {isMobile ? (
        <M5BottomSheet
          open={paymentModalVisible}
          onClose={closePayment}
          title={`支付配置 - ${paymentApp?.appName || ''}`}
          footer={
            <>
              <Button style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={closePayment} disabled={paymentSaving}>取消</Button>
              <Button type="primary" style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={savePayment} disabled={!paymentReady || paymentLoading || paymentSaving || !!paymentError}>确定</Button>
            </>
          }
        >
          {paymentFeedback}
          {paymentConfig && (
            <div>
              <div style={{ marginBottom: 16, padding: 12, background: '#fff7e6', borderRadius: 8, border: '1px solid #ffd591' }}>
                <Text type="warning">
                  配置易支付参数后，超级管理员可以在应用管理中开启终端用户购买功能。
                  回调地址使用系统统一回调，无需手动填写。
                </Text>
              </div>
              <Form layout="vertical" disabled={!paymentReady || paymentLoading || paymentSaving}>
                <Form.Item label="易支付域名" required>
                  <Input
                    value={paymentConfig.epayUrl}
                    onChange={(e) => setPaymentConfig({ ...paymentConfig, epayUrl: e.target.value })}
                    placeholder="https://pay.example.com"
                  />
                </Form.Item>
                <Row gutter={16}>
                  <Col span={12}>
                    <Form.Item label="商户ID" required>
                      <Input
                        value={paymentConfig.epayPid}
                        onChange={(e) => setPaymentConfig({ ...paymentConfig, epayPid: e.target.value })}
                        placeholder="商户ID"
                      />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item label="密钥" required>
                      <Input.Password
                        value={paymentConfig.epayKey}
                        onChange={(e) => setPaymentConfig({ ...paymentConfig, epayKey: e.target.value })}
                        placeholder="商户密钥"
                      />
                    </Form.Item>
                  </Col>
                </Row>
                <Form.Item>
                  <Space>
                    <Button
                      type="primary"
                      loading={paymentSaving}
                      onClick={savePayment} disabled={!paymentReady || paymentLoading || paymentSaving || !!paymentError}
                    >
                      保存配置
                    </Button>
                    {paymentApp && (
                      isSuperAdmin ? (
                        <Switch
                          checkedChildren="开启购买"
                          unCheckedChildren="关闭购买"
                          checked={paymentApp.portalPaymentEnabled}
                          onChange={togglePayment} disabled={!paymentReady || paymentLoading || paymentSaving || !!paymentError} loading={paymentSaving}
                        />
                      ) : (
                        <Tag color={paymentApp.portalPaymentEnabled ? 'success' : 'default'}>
                          {paymentApp.portalPaymentEnabled ? '购买已开启' : '购买未开启'}
                        </Tag>
                      )
                    )}
                  </Space>
                </Form.Item>
              </Form>
            </div>
          )}
        </M5BottomSheet>
      ) : (
        <Modal
          title={`支付配置 - ${paymentApp?.appName || ''}`}
          open={paymentModalVisible}
          onCancel={closePayment}
          footer={null}
          width={600} closable={!paymentSaving} maskClosable={!paymentSaving} keyboard={!paymentSaving}
        >
          {paymentFeedback}
          {paymentConfig && (
            <div>
              <div style={{ marginBottom: 16, padding: 12, background: '#fff7e6', borderRadius: 8, border: '1px solid #ffd591' }}>
                <Text type="warning">
                  配置易支付参数后，超级管理员可以在应用管理中开启终端用户购买功能。
                  回调地址使用系统统一回调，无需手动填写。
                </Text>
              </div>
              <Form layout="vertical" disabled={!paymentReady || paymentLoading || paymentSaving}>
                <Form.Item label="易支付域名" required>
                  <Input
                    value={paymentConfig.epayUrl}
                    onChange={(e) => setPaymentConfig({ ...paymentConfig, epayUrl: e.target.value })}
                    placeholder="https://pay.example.com"
                  />
                </Form.Item>
                <Row gutter={16}>
                  <Col span={12}>
                    <Form.Item label="商户ID" required>
                      <Input
                        value={paymentConfig.epayPid}
                        onChange={(e) => setPaymentConfig({ ...paymentConfig, epayPid: e.target.value })}
                        placeholder="商户ID"
                      />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item label="密钥" required>
                      <Input.Password
                        value={paymentConfig.epayKey}
                        onChange={(e) => setPaymentConfig({ ...paymentConfig, epayKey: e.target.value })}
                        placeholder="商户密钥"
                      />
                    </Form.Item>
                  </Col>
                </Row>
                <Form.Item>
                  <Space>
                    <Button
                      type="primary"
                      loading={paymentSaving}
                      onClick={savePayment} disabled={!paymentReady || paymentLoading || paymentSaving || !!paymentError}
                    >
                      保存配置
                    </Button>
                    {paymentApp && (
                      isSuperAdmin ? (
                        <Switch
                          checkedChildren="开启购买"
                          unCheckedChildren="关闭购买"
                          checked={paymentApp.portalPaymentEnabled}
                          onChange={togglePayment} disabled={!paymentReady || paymentLoading || paymentSaving || !!paymentError} loading={paymentSaving}
                        />
                      ) : (
                        <Tag color={paymentApp.portalPaymentEnabled ? 'success' : 'default'}>
                          {paymentApp.portalPaymentEnabled ? '购买已开启' : '购买未开启'}
                        </Tag>
                      )
                    )}
                  </Space>
                </Form.Item>
              </Form>
            </div>
          )}
        </Modal>
      )}
    </>
  );
};

export default ApplicationManagementContent;
