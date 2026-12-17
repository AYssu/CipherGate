import React, { useState, useEffect, useRef } from 'react';
import {
  Tabs,
  Alert,
  Checkbox,
  Typography,
  Spin,
  Popover,
  Space,
  Button,
  Table,
  Tag,
  Modal,
  Form,
  Input,
  InputNumber,
  DatePicker,
  Select,
  message,
  Row,
  Col,
  Dropdown,

  Pagination,
  Grid,
  type MenuProps,
} from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  ReloadOutlined,
  MoreOutlined,
  ClockCircleOutlined,
  LockOutlined,
  StopOutlined,
  DisconnectOutlined,
  MobileOutlined,
  CrownOutlined,

} from '@ant-design/icons';
import {
  getAppUserList,
  createAppUser,
  updateAppUser,
  deleteAppUser,
  resetPassword,
  banUser,
  kickAppUserWs,
  getUserBindings,
  unbindDevice,
  extendMemberDuration,
  batchExtendMemberDuration,
  batchSubtractMemberDuration,
  batchKickAppUserWs,
  batchBanAppUsers,
  batchDeleteAppUsers,
  extendNotExpiredInApp,
  subtractNotExpiredInApp,
  setMemberExpiresAt,
  type AppUser,
  type AppUserBinding,
  type AppUserDTO,
  type AppUserQueryDTO,
  type MemberExtendUnit,
} from '../services/appUserService';
import { getAllApplicationOptions, type Application } from '../services/applicationService';
import M5BottomSheet from './M5BottomSheet';
import { getErrorMessage } from '../services/apiResponse';

import { ListEmpty, ListFilters, ListHeading, ListSearch, SelectionBar } from './ManagementList';
import { MemberLabel, OnlineLabel, UserSummary } from './UserSummary';
import { applicationScope } from '../utils/applicationScope';
import './AppUserManagementContent.css';

type AppUserFormValues = Omit<AppUserDTO, 'memberExpiresAt'> & { memberExpiresAt?: string | Dayjs };
type DurationFormValues = { unit?: MemberExtendUnit; amount?: number; days?: number; appId?: number; notifyEmail?: boolean };
type UserFilterFormValues = AppUserQueryDTO & { expiresFilter?: 'not_expired' | 'expired' | 'permanent' };

const { Text } = Typography;
const { Option } = Select;

const AppUserManagementContent: React.FC = () => {
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;
  const [users, setUsers] = useState<AppUser[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [loading, setLoading] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [passwordModalVisible, setPasswordModalVisible] = useState(false);
  const [bindingsModalVisible, setBindingsModalVisible] = useState(false);
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);
  const [resetUser, setResetUser] = useState<AppUser | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [selectedUsername, setSelectedUsername] = useState<string>('');
  const [userBindings, setUserBindings] = useState<AppUserBinding[]>([]);
  const [bindingsLoading, setBindingsLoading] = useState(false);
  const [extendModalVisible, setExtendModalVisible] = useState(false);
  const [extendUser, setExtendUser] = useState<AppUser | null>(null);
  const [batchExtendVisible, setBatchExtendVisible] = useState(false);
  const [batchSubtractVisible, setBatchSubtractVisible] = useState(false);
  const [notExpiredAddVisible, setNotExpiredAddVisible] = useState(false);
  const [notExpiredSubtractVisible, setNotExpiredSubtractVisible] = useState(false);
  const [detailId, setDetailId] = useState<number>();
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  const [memberExpModalVisible, setMemberExpModalVisible] = useState(false);
  const [memberExpUser, setMemberExpUser] = useState<AppUser | null>(null);
  const [form] = Form.useForm<AppUserFormValues>();
  const [passwordForm] = Form.useForm<{newPassword: string; notifyEmail?: boolean}>();
  const [extendForm] = Form.useForm<DurationFormValues>();
  const [batchExtendForm] = Form.useForm<DurationFormValues>();
  const [batchSubtractForm] = Form.useForm<DurationFormValues>();
  const [notExpiredForm] = Form.useForm<DurationFormValues>();
  const [memberExpForm] = Form.useForm<{expires?: Dayjs; notifyEmail?: boolean}>();
  const [listFilterForm] = Form.useForm<UserFilterFormValues>();
  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 10,
    total: 0,
  });
  const [filters, setFilters] = useState<AppUserQueryDTO>(applicationScope);
  const [usernameInput, setUsernameInput] = useState('');
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false);
  const [mutationPending, setMutationPending] = useState(false);
  const mutationLock = useRef(false);
  const userCache = useRef(new Map<number, AppUser>());
  const [batchTargets, setBatchTargets] = useState<AppUser[]>([]);
  const batchTargetRef = useRef<AppUser[]>([]);
  const selectedAppId = Form.useWatch('appId', notExpiredForm) as number | undefined;
  const [bindingsError, setBindingsError] = useState('');
  const bindingsRequest = useRef({ generation: 0, userId: null as number | null });

  const guardedMutation = async (action: () => Promise<unknown>) => {
    if (mutationLock.current) return;
    mutationLock.current = true;
    setMutationPending(true);
    try { await action(); }
    catch (error) {
      if (!(error && typeof error === 'object' && 'errorFields' in error)) message.error(getErrorMessage(error, '操作失败，已保留输入，请重试'));
    } finally { mutationLock.current = false; setMutationPending(false); }
  };
  const captureSelectedUsers = () => {
    const selected = selectedRowKeys.map(key => userCache.current.get(Number(key)));
    if (selected.some(user => !user?.username || !user.appId)) {
      message.error('部分已选用户信息无法确认，请重新选择'); return null;
    }
    const snapshot = selected.filter((user): user is AppUser => !!user).map(user => ({ ...user }));
    batchTargetRef.current = snapshot;
    setBatchTargets(snapshot);
    return snapshot;
  };
  const renderIdentity = (user: AppUser | null | undefined) => user ? <section aria-label="操作用户" style={{ marginBottom: 16, padding: 12, border: '1px solid var(--ant-color-border, #d9d9d9)', borderRadius: 8, overflowWrap: 'anywhere' }}>
    <Text strong>{user.username}</Text>{user.nickname && <Text> · {user.nickname}</Text>}
    <div>{user.email || '未设置邮箱'}</div>
    <Text type="secondary">{user.appName || applications.find(app => app.id === user.appId)?.appName || `应用 #${user.appId}`} · 用户 #{user.id}</Text>
  </section> : null;
  const renderBatchIdentity = (targets = batchTargets) => <section aria-label="批量操作用户" style={{ marginBottom: 16 }}>
    <Text strong>已选择 {targets.length} 位用户</Text>
    <div style={{ maxHeight: 160, overflow: 'auto', marginTop: 8 }}>
      {targets.map(user => <div key={user.id} style={{ padding: '4px 0', overflowWrap: 'anywhere' }}>
        <Text strong>{user.username}</Text>{user.nickname && ` · ${user.nickname}`} · {user.email || '未设置邮箱'}
        <div><Text type="secondary">{user.appName || applications.find(app => app.id === user.appId)?.appName || `应用 #${user.appId}`} · #{user.id}</Text></div>
      </div>)}
    </div>
  </section>;
  const appWideIdentity = <section aria-label="操作应用" style={{ marginBottom: 12 }}>
    <Text strong>{applications.find(app => app.id === selectedAppId)?.appName || '请先选择应用'}</Text>
    <div><Text type="secondary">将处理该应用全部未到期的非永久会员；不受列表勾选或搜索条件限制。</Text></div>
  </section>;


  const batchActionOptions = [
    { label: '批量加时', value: 'batch-add' },
    { label: '批量扣时', value: 'batch-subtract' },
    { label: '批量下线', value: 'batch-kick' },
    { label: '批量封禁', value: 'batch-ban' },
    { label: '批量解禁', value: 'batch-unban' },
    { label: '未到期批量加时（按应用）', value: 'app-not-expired-add' },
    { label: '未到期批量扣时（按应用）', value: 'app-not-expired-subtract' },
    { label: '批量删除', value: 'batch-delete' },
  ];

  const activeAdvancedFilterCount = [
    filters.appId,
    filters.username,
    filters.email,
    filters.phone,
    filters.nickname,
    filters.banned,
    filters.memberStatus,
    filters.online,
  ].filter((v) => v !== undefined && v !== null && v !== '').length;

  // 获取应用列表
  const fetchApplications = async () => {
    try {
      const result = await getAllApplicationOptions();
      if (result.code === 200 && result.data) {
        setApplications(result.data.records || []);
      }
    } catch (error) {
      message.error(getErrorMessage(error, '请求失败，请重试'));
    }
  };

  // 获取用户列表
  const listRequest = useRef(0);
  const fetchUsers = async (page = 1, size = 10, filterParams: AppUserQueryDTO = {}) => {
    const request = ++listRequest.current;
    setLoading(true);
    try {
      const result = await getAppUserList({
        current: page,
        size,
        ...filterParams,
      });

      if (request !== listRequest.current) return;
      if (result.code === 200 && result.data) {
        (result.data.records || []).forEach(user => userCache.current.set(user.id, { ...user }));
        setUsers(result.data.records || []);
        setPagination({
          current: result.data.current || page,
          pageSize: result.data.size || size,
          total: result.data.total || 0,
        });
      }
    } catch (error) {
      if (request !== listRequest.current) return;
      message.error(getErrorMessage(error, '获取用户列表失败'));
    } finally {
      if (request === listRequest.current) setLoading(false);
    }
  };

  useEffect(() => {
    fetchApplications();
    fetchUsers(1, 10, applicationScope());
  }, []);

  useEffect(() => {
    setUsernameInput(filters.keyword ?? '');
  }, [filters.keyword]);

  const syncListFilterFormFromFilters = () => {
    listFilterForm.setFieldsValue({
      appId: filters.appId,
      username: filters.username,
      email: filters.email,
      phone: filters.phone,
      nickname: filters.nickname,
      banned: filters.banned,
      memberStatus: filters.memberStatus,
      expiresFilter: filters.memberStatus === 'ACTIVE' ? 'not_expired' : filters.memberStatus === 'EXPIRED' ? 'expired' : filters.memberStatus === 'PERMANENT' ? 'permanent' : undefined,
      online: filters.online,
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
    const usernameTrim = (v.username ?? '').trim();
    if (usernameTrim) {
      next.username = usernameTrim;
    } else {
      delete next.username;
    }
    // 若用户使用高级筛选的「用户名」，默认认为其就是全局关键词
    if (usernameTrim) {
      next.keyword = usernameTrim;
    } else if (!String((usernameInput ?? '')).trim()) {
      // 主搜索框为空且高级筛选用户名也为空时，清空 keyword，避免残留
      delete next.keyword;
    }
    const emailTrim = (v.email ?? '').trim();
    if (emailTrim) {
      next.email = emailTrim;
    } else {
      delete next.email;
    }
    const phoneTrim = (v.phone ?? '').trim();
    if (phoneTrim) {
      next.phone = phoneTrim;
    } else {
      delete next.phone;
    }

    const nicknameTrim = (v.nickname ?? '').trim();
    if (nicknameTrim) {
      next.nickname = nicknameTrim;
    } else {
      delete next.nickname;
    }

    if (v.banned === true || v.banned === false) {
      next.banned = v.banned;
    } else {
      delete next.banned;
    }

    if (v.expiresFilter) {
      next.memberStatus = v.expiresFilter === 'not_expired' ? 'ACTIVE' : v.expiresFilter === 'permanent' ? 'PERMANENT' : 'EXPIRED';
    } else {
      delete next.memberStatus;
    }

    if (v.online === true || v.online === false) {
      next.online = v.online;
    } else {
      delete next.online;
    }

    setFilters(next);
    setSelectedRowKeys([]);
    fetchUsers(1, pagination.pageSize, next);
    setFilterPopoverOpen(false);
  };

  const handleAdvancedFilterReset = () => {
    listFilterForm.resetFields();
    const next = { ...filters };
    delete next.appId;
    delete next.username;
    delete next.keyword;
    delete next.email;
    delete next.phone;
    delete next.nickname;
    delete next.banned;
    delete next.memberStatus;
    delete next.online;
    setFilters(next);
    setSelectedRowKeys([]);
    fetchUsers(1, pagination.pageSize, next);
  };

  const applyUsernameSearch = (raw?: string) => {
    const trimmed = (raw ?? usernameInput).trim();
    const next = { ...filters };
    if (trimmed) {
      next.keyword = trimmed;
    } else {
      delete next.keyword;
    }
    setFilters(next);
    setSelectedRowKeys([]);
    fetchUsers(1, pagination.pageSize, next);
  };

  // 定时刷新列表，使「在线 / 在线时长」接近实时（依赖管理端轮询）
  useEffect(() => {
    const timer = window.setInterval(() => {
      fetchUsers(pagination.current, pagination.pageSize, filters);
    }, 10000);
    return () => window.clearInterval(timer);
  }, [pagination, filters]);

  // 打开创建/编辑弹窗
  const handleOpenModal = (user?: AppUser) => {
    if (mutationLock.current) return;
    setEditingUser(user ? { ...user } : null);
    setModalVisible(true);

    if (user) {
      form.setFieldsValue({
        appId: user.appId,
        username: user.username,
        email: user.email,
        phone: user.phone,
        nickname: user.nickname,
        signature: user.signature,
      });
    } else {
      form.resetFields();
      if (filters.appId) form.setFieldValue('appId', filters.appId);
    }
  };

  // 提交表单
  const handleSubmit = () => guardedMutation(async () => {
    try {
      const fields = await form.validateFields();
      const values: AppUserDTO = {
        ...fields,
        memberExpiresAt: dayjs.isDayjs(fields.memberExpiresAt)
          ? fields.memberExpiresAt.format('YYYY-MM-DDTHH:mm:ss') : fields.memberExpiresAt,
      };

      if (editingUser) {
        // 更新
        const result = await updateAppUser(editingUser.id, values);
        if (result.code === 200) {
          message.success('更新成功');
          setModalVisible(false);
          fetchUsers(pagination.current, pagination.pageSize, filters);
        } else {
          message.error(result.message || '更新失败');
        }
      } else {
        const createValues: AppUserDTO = { ...values };
        // 创建
        const result = await createAppUser(createValues);
        if (result.code === 200) {
          message.success('创建成功');
          setModalVisible(false);
          fetchUsers(1, pagination.pageSize, filters);
        } else {
          message.error(result.message || '创建失败');
        }
      }
    } catch (error) {
      if (!(error && typeof error === 'object' && 'errorFields' in error)) message.error(getErrorMessage(error, '保存失败，已保留输入'));
    }
  });

  // 删除用户
  const handleDelete = (id: number, username: string) => {
    Modal.confirm({
      maskClosable: false, keyboard: false, closable: false,
      onCancel: (close: () => void) => { if (!mutationLock.current) close(); },
      title: '确认删除',
      content: <>{renderIdentity(userCache.current.get(id))}<Text>确定删除用户「{username}」吗？此操作不可恢复。</Text></>,
      okText: '确定',
      cancelText: '取消',
      okType: 'danger',
      onOk: () => guardedMutation(async () => {
        try {
          const result = await deleteAppUser(id);
          if (result.code === 200) {
            message.success('删除成功');
            fetchUsers(pagination.current, pagination.pageSize, filters);
          } else {
            message.error(result.message || '删除失败');
          }
        } catch (error) {
          message.error(getErrorMessage(error, '删除失败'));
        }
      }),
    });
  };

  // 打开重置密码弹窗
  const handleOpenPasswordModal = (user: AppUser) => {
    if (mutationLock.current) return;
    setResetUser({ ...user });
    setPasswordModalVisible(true);
    passwordForm.resetFields();
  };

  // 重置密码
  const handleResetPassword = () => guardedMutation(async () => {
    try {
      const values = await passwordForm.validateFields();
      if (!resetUser?.username || !resetUser.appId) throw new Error('未能确认操作用户，请关闭后重新选择');

      const result = await resetPassword(resetUser.id, values.newPassword, values.notifyEmail === true);
      if (result.code === 200) {
        message.success('密码重置成功');
        setPasswordModalVisible(false);
        setResetUser(null);
      } else {
        message.error(result.message || '重置失败');
      }
    } catch (error) {
      if (!(error && typeof error === 'object' && 'errorFields' in error)) message.error(getErrorMessage(error, '重置失败，已保留输入'));
    }
  });

  // 封禁/解封用户（不传 bindingId 时对该用户全部绑定生效；传 bindingId 时仅该条绑定）
  const handleBanUser = (
    id: number,
    username: string,
    currentBanned: boolean,
    bindingId?: number,
    deviceId?: string,
  ) => {
    Modal.confirm({
      maskClosable: false, keyboard: false, closable: false,
      onCancel: (close: () => void) => { if (!mutationLock.current) close(); },
      title: currentBanned ? '确认解封' : '确认封禁',
      content: currentBanned
        ? bindingId && deviceId
          ? `确定要解封用户 "${username}" 的设备 "${deviceId}" 吗？`
          : `确定要解封用户 "${username}" 吗？其下所有已封禁的设备绑定将恢复为正常。`
        : `确定要封禁用户 "${username}" 吗？`,
      okText: '确定',
      cancelText: '取消',
      okType: currentBanned ? 'primary' : 'danger',
      onOk: () => guardedMutation(async () => {
        try {
          const result = await banUser(
            id,
            !currentBanned,
            currentBanned ? undefined : '管理员封禁',
            bindingId,
          );
          if (result.code === 200) {
            message.success(currentBanned ? '解封成功' : '封禁成功');
            fetchUsers(pagination.current, pagination.pageSize, filters);
            if (bindingsModalVisible && selectedUserId === id) {
              fetchUserBindings(id);
            }
          } else {
            message.error(result.message || '操作失败');
          }
        } catch (error) {
          message.error(getErrorMessage(error, '操作失败'));
        }
      }),
    });
  };

  // 获取用户绑定设备列表
  const fetchUserBindings = async (userId: number) => {
    const generation = bindingsRequest.current.generation + 1;
    bindingsRequest.current = { generation, userId };
    const current = () => bindingsRequest.current.generation === generation && bindingsRequest.current.userId === userId;
    setBindingsLoading(true); setBindingsError(''); setUserBindings([]);
    try {
      const result = await getUserBindings(userId, 1, 100);
      if (!current()) return;
      if (result.code === 200 && result.data) setUserBindings(result.data.records || []);
      else setBindingsError(result.message || '设备列表加载失败');
    } catch (error) {
      if (current()) setBindingsError(getErrorMessage(error, '设备列表加载失败'));
    } finally { if (current()) setBindingsLoading(false); }
  };

  const handleExtendMemberOk = () => guardedMutation(async () => {
    try {
      const v = await extendForm.validateFields();
      if (!extendUser?.username || !extendUser.appId) throw new Error('未能确认操作用户，请关闭后重新选择');
      const unit = v.unit ?? 'DAY';
      const amount = unit === 'PERMANENT' ? undefined : Number(v.amount);
      const result = await extendMemberDuration(extendUser.id, { unit, amount, notifyEmail: v.notifyEmail === true });
      if (result.code === 200) {
        message.success('会员已延长');
        setExtendModalVisible(false);
        setExtendUser(null);
        fetchUsers(pagination.current, pagination.pageSize, filters);
      } else {
        message.error(result.message || '操作失败');
      }
    } catch (e) {
      if (!(e && typeof e === 'object' && 'errorFields' in e)) message.error(getErrorMessage(e, '操作失败，已保留输入'));
    }
  });

  const openBatchExtendModal = () => {
    if (mutationLock.current || !captureSelectedUsers()) return;
    if (selectedRowKeys.length === 0) {
      message.warning('请先勾选需要加时的用户');
      return;
    }
    batchExtendForm.setFieldsValue({ unit: 'DAY', amount: 30, notifyEmail: false });
    setBatchExtendVisible(true);
  };

  const openBatchSubtractModal = () => {
    if (mutationLock.current || !captureSelectedUsers()) return;
    if (selectedRowKeys.length === 0) {
      message.warning('请先勾选需要扣时的用户');
      return;
    }
    batchSubtractForm.setFieldsValue({ unit: 'DAY', amount: 1, notifyEmail: false });
    setBatchSubtractVisible(true);
  };

  const openNotExpiredInAppAddModal = () => {
    notExpiredForm.resetFields();
    notExpiredForm.setFieldsValue({ unit: 'DAY', amount: 30, notifyEmail: false });
    setNotExpiredAddVisible(true);
  };

  const openNotExpiredInAppSubtractModal = () => {
    notExpiredForm.resetFields();
    notExpiredForm.setFieldsValue({ unit: 'DAY', amount: 1, notifyEmail: false });
    setNotExpiredSubtractVisible(true);
  };

  const handleBatchExtendOk = () => guardedMutation(async () => {
    if (selectedRowKeys.length === 0) {
      message.warning('请先勾选需要加时的用户');
      return;
    }
    try {
      const v = await batchExtendForm.validateFields();
      const unit = v.unit ?? 'DAY';
      const amount = unit === 'PERMANENT' ? undefined : Number(v.amount);
      const result = await batchExtendMemberDuration({
        ids: batchTargetRef.current.map(user => user.id),
        unit,
        amount,
        notifyEmail: v.notifyEmail === true,
      });
      if (result.code === 200 && result.data) {
        const r = result.data;
        setBatchExtendVisible(false);
        setSelectedRowKeys([]);
        fetchUsers(pagination.current, pagination.pageSize, filters);
        message.success(`批量加时完成：成功 ${r.successCount} 条，失败 ${r.failCount} 条`);
        if (r.failures?.length) {
          Modal.warning({
            title: '以下用户未加时',
            width: 600,
            content: (
              <ul style={{ maxHeight: 280, overflow: 'auto', margin: '8px 0 0', paddingLeft: 20 }}>
                {r.failures.map((f: { username?: string; id: number; reason: string }, i: number) => (
                  <li key={i} style={{ marginBottom: 4 }}>
                    <Tag>{f.username || `#${f.id}`}</Tag>：{f.reason}
                  </li>
                ))}
              </ul>
            ),
          });
        }
      } else {
        message.error(result.message || '批量加时失败');
      }
    } catch (e: unknown) {
      if (e && typeof e === 'object' && 'errorFields' in e) {
        return;
      }
      if (!(e && typeof e === 'object' && 'errorFields' in e)) message.error(getErrorMessage(e, '操作失败，已保留输入'));
      message.error(getErrorMessage(e, '批量加时失败'));
    }
  });

  const handleBatchSubtractOk = () => guardedMutation(async () => {
    if (selectedRowKeys.length === 0) {
      message.warning('请先勾选需要扣时的用户');
      return;
    }
    try {
      const v = await batchSubtractForm.validateFields();
      const unit = v.unit ?? 'DAY';
      if (unit === 'PERMANENT') {
        message.error('扣时不支持永久');
        return;
      }
      const amount = Number(v.amount);
      const result = await batchSubtractMemberDuration({
        ids: batchTargetRef.current.map(user => user.id),
        unit,
        amount,
        notifyEmail: v.notifyEmail === true,
      });
      if (result.code === 200 && result.data) {
        const r = result.data;
        setBatchSubtractVisible(false);
        setSelectedRowKeys([]);
        fetchUsers(pagination.current, pagination.pageSize, filters);
        message.success(`批量扣时完成：成功 ${r.successCount} 条，失败 ${r.failCount} 条`);
        if (r.failures?.length) {
          Modal.warning({
            title: '以下用户未扣时',
            width: 600,
            content: (
              <ul style={{ maxHeight: 280, overflow: 'auto', margin: '8px 0 0', paddingLeft: 20 }}>
                {r.failures.map((f: { username?: string; id: number; reason: string }, i: number) => (
                  <li key={i} style={{ marginBottom: 4 }}>
                    <Tag>{f.username || `#${f.id}`}</Tag>：{f.reason}
                  </li>
                ))}
              </ul>
            ),
          });
        }
      } else {
        message.error(result.message || '批量扣时失败');
      }
    } catch (e: unknown) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      if (!(e && typeof e === 'object' && 'errorFields' in e)) message.error(getErrorMessage(e, '操作失败，已保留输入'));
      message.error(getErrorMessage(e, '批量扣时失败'));
    }
  });

  const handleBatchKickWs = async () => {
    if (selectedRowKeys.length === 0) {
      message.warning('请先勾选需要下线的用户');
      return;
    }
    Modal.confirm({
      maskClosable: false, keyboard: false, closable: false,
      onCancel: (close: () => void) => { if (!mutationLock.current) close(); },
      title: '确认批量下线',
      content: <>{renderBatchIdentity(batchTargetRef.current)}<Text>确定下线以上用户吗？</Text></>,
      okText: '下线',
      cancelText: '取消',
      okType: 'danger',
      onOk: () => guardedMutation(async () => {
        const result = await batchKickAppUserWs({ ids: selectedRowKeys.map((k) => Number(k)) });
        if (result.code === 200 && result.data) {
          const r = result.data;
          setSelectedRowKeys([]);
          fetchUsers(pagination.current, pagination.pageSize, filters);
          message.success(`批量下线完成：成功 ${r.successCount} 条，失败 ${r.failCount} 条`);
        } else {
          message.error(result.message || '批量下线失败');
        }
      }),
    });
  };

  const handleBatchBan = async (ban: boolean) => {
    if (selectedRowKeys.length === 0) {
      message.warning('请先勾选用户');
      return;
    }
    Modal.confirm({
      maskClosable: false, keyboard: false, closable: false,
      onCancel: (close: () => void) => { if (!mutationLock.current) close(); },
      title: ban ? '确认批量封禁' : '确认批量解禁',
      content: <>{renderBatchIdentity(batchTargetRef.current)}<Text>确定{ban ? '封禁' : '解禁'}以上用户吗？</Text></>,
      okText: ban ? '封禁' : '解禁',
      cancelText: '取消',
      okType: 'danger',
      onOk: () => guardedMutation(async () => {
        const result = await batchBanAppUsers({
          ids: batchTargetRef.current.map(user => user.id),
          ban,
        });
        if (result.code === 200 && result.data) {
          const r = result.data;
          setSelectedRowKeys([]);
          fetchUsers(pagination.current, pagination.pageSize, filters);
          message.success(`批量${ban ? '封禁' : '解禁'}完成：成功 ${r.successCount} 条，失败 ${r.failCount} 条`);
        } else {
          message.error(result.message || '操作失败');
        }
      }),
    });
  };

  const handleBatchDelete = async () => {
    if (selectedRowKeys.length === 0) {
      message.warning('请先勾选需要删除的用户');
      return;
    }
    Modal.confirm({
      maskClosable: false, keyboard: false, closable: false,
      onCancel: (close: () => void) => { if (!mutationLock.current) close(); },
      title: '确认批量删除',
      content: <>{renderBatchIdentity(batchTargetRef.current)}<Text>确定删除以上用户吗？此操作不可恢复。</Text></>,
      okText: '删除',
      cancelText: '取消',
      okType: 'danger',
      onOk: () => guardedMutation(async () => {
        const result = await batchDeleteAppUsers({ ids: selectedRowKeys.map((k) => Number(k)) });
        if (result.code === 200 && result.data) {
          const r = result.data;
          setSelectedRowKeys([]);
          fetchUsers(pagination.current, pagination.pageSize, filters);
          message.success(`批量删除完成：成功 ${r.successCount} 条，失败 ${r.failCount} 条`);
        } else {
          message.error(result.message || '批量删除失败');
        }
      }),
    });
  };

  const handleNotExpiredInApp = (mode: 'ADD' | 'SUBTRACT') => guardedMutation(async () => {
    try {
      const v = await notExpiredForm.validateFields();
      const appId = Number(v.appId);
      const unit = v.unit ?? 'DAY';
      if (unit === 'PERMANENT') {
        message.error('该操作不支持永久');
        return;
      }
      const amount = Number(v.amount);
      const api = mode === 'ADD' ? extendNotExpiredInApp : subtractNotExpiredInApp;
      const result = await api({ appId, unit, amount, notifyEmail: v.notifyEmail === true });
      if (result.code === 200 && result.data) {
        const r = result.data;
        setNotExpiredAddVisible(false);
        setNotExpiredSubtractVisible(false);
        fetchUsers(pagination.current, pagination.pageSize, filters);
        message.success(`处理完成：成功 ${r.successCount} 条，失败 ${r.failCount} 条`);
        if (r.failures?.length) {
          Modal.warning({
            title: '以下用户未处理',
            width: 600,
            content: (
              <ul style={{ maxHeight: 280, overflow: 'auto', margin: '8px 0 0', paddingLeft: 20 }}>
                {r.failures.map((f: { username?: string; id: number; reason: string }, i: number) => (
                  <li key={i} style={{ marginBottom: 4 }}>
                    <Tag>{f.username || `#${f.id}`}</Tag>：{f.reason}
                  </li>
                ))}
              </ul>
            ),
          });
        }
      } else {
        message.error(result.message || '操作失败');
      }
    } catch (e: unknown) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      if (!(e && typeof e === 'object' && 'errorFields' in e)) message.error(getErrorMessage(e, '操作失败，已保留输入'));
      message.error(getErrorMessage(e, '操作失败'));
    }
  });

  const handleBatchActionConfirm = (selectedBatchAction: string) => {
    if (mutationLock.current) return;
    if (!selectedBatchAction.startsWith('app-not-expired') && !captureSelectedUsers()) return;
    switch (selectedBatchAction) {
      case 'batch-add':
        openBatchExtendModal();
        break;
      case 'batch-subtract':
        openBatchSubtractModal();
        break;
      case 'batch-kick':
        void handleBatchKickWs();
        break;
      case 'batch-ban':
        void handleBatchBan(true);
        break;
      case 'batch-unban':
        void handleBatchBan(false);
        break;
      case 'app-not-expired-add':
        openNotExpiredInAppAddModal();
        break;
      case 'app-not-expired-subtract':
        openNotExpiredInAppSubtractModal();
        break;
      case 'batch-delete':
        void handleBatchDelete();
        break;
      default:
        message.warning('请先选择批量操作');
    }
  };

  const handleMemberExpiresOk = () => guardedMutation(async () => {
    try {
      const { expires, notifyEmail } = await memberExpForm.validateFields();
      if (!memberExpUser?.username || !memberExpUser.appId) { message.error('未能确认操作用户，请关闭后重新选择'); return; }
      if (!expires) {
        message.warning('请选择到期时间，或使用下方「清空会员」');
        return;
      }
      const iso = dayjs(expires).format('YYYY-MM-DDTHH:mm:ss');
      const result = await setMemberExpiresAt(memberExpUser.id, iso, notifyEmail === true);
      if (result.code === 200) {
        message.success('已保存');
        setMemberExpModalVisible(false);
        setMemberExpUser(null);
        fetchUsers(pagination.current, pagination.pageSize, filters);
      } else {
        message.error(result.message || '操作失败');
      }
    } catch (e) {
      if (!(e && typeof e === 'object' && 'errorFields' in e)) message.error(getErrorMessage(e, '操作失败，已保留输入'));
    }
  });

  const handleClearMemberExpires = async () => {
    if (!memberExpUser?.username || !memberExpUser.appId) { message.error('未能确认操作用户，请关闭后重新选择'); return; }
    Modal.confirm({
      maskClosable: false, keyboard: false, closable: false,
      onCancel: (close: () => void) => { if (!mutationLock.current) close(); },
      title: '清空会员',
      content: <>{renderIdentity(memberExpUser)}<Text>确定取消此用户的会员到期时间？</Text></>,
      onOk: () => guardedMutation(async () => {
        const result = await setMemberExpiresAt(memberExpUser.id, null, memberExpForm.getFieldValue('notifyEmail') === true);
        if (result.code === 200) {
          message.success('已清空');
          setMemberExpModalVisible(false);
          setMemberExpUser(null);
          memberExpForm.resetFields();
          fetchUsers(pagination.current, pagination.pageSize, filters);
        } else {
          message.error(result.message || '操作失败');
        }
      }),
    });
  };

  // 打开设备列表弹窗
  const handleOpenBindingsModal = (userId: number, username: string) => {
    setSelectedUserId(userId);
    setSelectedUsername(username);
    setBindingsModalVisible(true);
    fetchUserBindings(userId);
  };

  // 解绑设备
  const handleUnbindDevice = (userId: number, bindingId: number, deviceId: string) => {
    Modal.confirm({
      maskClosable: false, keyboard: false, closable: false,
      onCancel: (close: () => void) => { if (!mutationLock.current) close(); },
      title: '确认解绑',
      content: <>{renderIdentity(userCache.current.get(userId))}<Text>确定解绑设备「{deviceId}」吗？</Text></>,
      okText: '确定',
      cancelText: '取消',
      okType: 'danger',
      onOk: () => guardedMutation(async () => {
        try {
          const result = await unbindDevice(userId, bindingId, '管理员解绑');
          if (result.code === 200) {
            message.success('解绑成功');
            fetchUserBindings(userId); // 刷新设备列表
            fetchUsers(pagination.current, pagination.pageSize, filters); // 刷新用户列表
          } else {
            message.error(result.message || '解绑失败');
          }
        } catch (error) {
      message.error(getErrorMessage(error, '请求失败，请重试'));
          message.error('解绑失败');
        }
      }),
    });
  };

  const handleKickWs = (userId: number, username: string) => {
    Modal.confirm({
      maskClosable: false, keyboard: false, closable: false,
      onCancel: (close: () => void) => { if (!mutationLock.current) close(); },
      title: '确认下线',
      content: <>{renderIdentity(userCache.current.get(userId))}<Text>确定强制下线用户「{username}」吗？</Text></>,
      okText: '下线',
      cancelText: '取消',
      okType: 'danger',
      onOk: () => guardedMutation(async () => {
        try {
          const result = await kickAppUserWs(userId);
          if (result.code === 200) {
            message.success('已下线');
            fetchUsers(pagination.current, pagination.pageSize, filters);
          } else {
            message.error(result.message || '下线失败');
          }
        } catch (error) {
          message.error(getErrorMessage(error, '下线失败'));
        }
      }),
    });
  };

  // 操作菜单
  const getActionMenu = (record: AppUser): MenuProps => ({
    items: [
      {
        key: 'view-devices',
        icon: <MobileOutlined />,
        label: '查看设备',
        onClick: () => handleOpenBindingsModal(record.id, record.username),
      },
      {
        key: 'extend-member',
        icon: <CrownOutlined />,
        label: '延长会员',
        onClick: () => {
          if (mutationLock.current) return;
          setExtendUser({ ...record });
          extendForm.setFieldsValue({ unit: 'DAY', amount: 30, notifyEmail: false });
          setExtendModalVisible(true);
        },
      },
      {
        key: 'set-member-expires',
        icon: <CrownOutlined />,
        label: '设置会员到期',
        onClick: () => {
          if (mutationLock.current) return;
          setMemberExpUser({ ...record });
          memberExpForm.setFieldsValue({
            expires: record.memberExpiresAt ? dayjs(record.memberExpiresAt) : undefined,
            notifyEmail: false,
          });
          setMemberExpModalVisible(true);
        },
      },
      {
        key: 'edit',
        icon: <EditOutlined />,
        label: '编辑',
        onClick: () => handleOpenModal(record),
      },
      {
        key: 'reset-password',
        icon: <LockOutlined />,
        label: '重置密码',
        onClick: () => handleOpenPasswordModal(record),
      },
      {
        key: 'ban',
        icon: <StopOutlined />,
        label: record.isBanned ? '解封' : '封禁',
        danger: !record.isBanned,
        onClick: () => handleBanUser(record.id, record.username, !!record.isBanned),
      },
      {
        key: 'kick-ws',
        icon: <DisconnectOutlined />,
        label: '下线',
        onClick: () => handleKickWs(record.id, record.username),
      },
      {
        type: 'divider',
      },
      {
        key: 'delete',
        icon: <DeleteOutlined />,
        label: '删除',
        danger: true,
        onClick: () => handleDelete(record.id, record.username),
      },
    ],
  });

  const applyScope = (patch: AppUserQueryDTO) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    setSelectedRowKeys([]);
    void fetchUsers(1, pagination.pageSize, next);
  };
  const userActions = (record: AppUser) => (
    <Dropdown menu={getActionMenu(record)} trigger={['click']}>
      <Button aria-label={`${record.username} 的更多操作`} type="text" icon={<MoreOutlined />} disabled={mutationPending} />
    </Dropdown>
  );
  const columns = [
    { title: '账号 / 邮箱', key: 'username', render: (_: unknown, user: AppUser) => (
      <div className="user-account">
        <Text strong ellipsis={{ tooltip: user.username }} copyable={{ text: user.username }}>{user.username}</Text>
        {user.isBanned && <Tag color="error">封禁</Tag>}
        <small title={user.email}>{user.email || user.nickname || '—'}</small>
      </div>
    ) },
    { title: '所属应用', dataIndex: 'appName', ellipsis: true, width: '17%' },
    { title: '会员状态', key: 'membership', width: '17%', render: (_: unknown, user: AppUser) => <MemberLabel user={user} /> },
    { title: '在线状态', key: 'presence', width: 108, render: (_: unknown, user: AppUser) => <OnlineLabel user={user} /> },
    { title: '最近登录', dataIndex: 'lastLoginAt', width: 132, render: (value?: string) => value ? <span title={value.replace('T', ' ')}>{dayjs(value).format('MM-DD HH:mm')}</span> : '暂无记录' },
    { title: '操作', key: 'action', width: 110, fixed: 'right' as const, render: (_: unknown, user: AppUser) => <>
      <Button type="link" onClick={() => setDetailId(user.id)} disabled={mutationPending}>详情</Button>{userActions(user)}
    </> },
  ];
  const empty = <ListEmpty label="用户" filtered={!!activeAdvancedFilterCount || !!filters.keyword}
    onCreate={() => handleOpenModal()} onReset={handleAdvancedFilterReset} />;
  const mobileUserCard = (user: AppUser) => {
    const selected = selectedRowKeys.includes(user.id);
    return <div className={`user-row${selected ? ' selected' : ''}`} key={user.id}>
      <Checkbox aria-label={`选择用户 ${user.username}`} checked={selected}
        onChange={e => setSelectedRowKeys(keys => e.target.checked ? [...keys, user.id] : keys.filter(key => key !== user.id))} disabled={mutationPending} />
      <button className="user-row-body" type="button" onClick={() => setDetailId(user.id)}>
        <span><strong>{user.username}</strong>{user.isBanned ? <Tag color="error">封禁</Tag> : <OnlineLabel user={user} />}</span>
        <span><span className="user-app">{user.appName || `应用 ${user.appId}`}</span><MemberLabel user={user} /></span>
      </button>
      {userActions(user)}
    </div>;
  };

  return (
    <section className="list-workspace user-list">
      <ListHeading title="终端用户" total={pagination.total}>
        <Button type="text" aria-label="刷新" icon={<ReloadOutlined />} onClick={() => fetchUsers(pagination.current, pagination.pageSize, filters)} disabled={mutationPending} title="刷新" />
        <Dropdown trigger={['click']} menu={{ items: batchActionOptions.filter(o => o.value.startsWith('app-')).map(o => ({ key: o.value, label: o.label })),
          onClick: ({ key }) => handleBatchActionConfirm(key) }}>
          <Button aria-label="按应用调整会员时长" icon={<ClockCircleOutlined />} disabled={mutationPending}>{isMobile ? null : '按应用调时'}</Button>
        </Dropdown>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => handleOpenModal()} disabled={mutationPending}>{isMobile ? '创建' : '创建用户'}</Button>
      </ListHeading>
      <Tabs activeKey={filters.memberStatus || 'ALL'} onChange={key => applyScope({ memberStatus: key === 'ALL' ? undefined : key as AppUserQueryDTO['memberStatus'] })}
        items={[{ key: 'ALL', label: '全部' }, { key: 'ACTIVE', label: '未到期' }, { key: 'EXPIRED', label: '已到期' }, { key: 'PERMANENT', label: '永久' }]} />
      <ListSearch placeholder="搜索用户名" value={usernameInput} onChange={setUsernameInput} onSearch={applyUsernameSearch}
        count={activeAdvancedFilterCount} onFilter={() => { syncListFilterFormFromFilters(); setFilterPopoverOpen(true); }}>
        {!isMobile && <Select aria-label="按应用查看" placeholder="全部应用" allowClear value={filters.appId}
          options={applications.map(a => ({ label: a.appName, value: a.id }))} onChange={appId => applyScope({ appId })} disabled={mutationPending} />}
      </ListSearch>
      <ListFilters open={filterPopoverOpen} onClose={() => { if (mutationLock.current) return; (() => setFilterPopoverOpen(false))(); }} onReset={handleAdvancedFilterReset} onQuery={handleAdvancedFilterQuery}>
        <Form form={listFilterForm} layout="vertical" style={{ marginBottom: 0 }} disabled={mutationPending}>
        <Row gutter={16}>
          <Col span={12}>
            <Form.Item label="应用" name="appId">
              <Select allowClear placeholder="选择应用" options={applications.map((app) => ({ label: app.appName, value: app.id }))} disabled={mutationPending} />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label="用户名" name="username">
              <Input allowClear placeholder="模糊查询" />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label="昵称" name="nickname">
              <Input allowClear placeholder="模糊查询" />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label="邮箱" name="email">
              <Input allowClear placeholder="模糊查询" />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label="手机号" name="phone">
              <Input allowClear placeholder="模糊查询" />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label="封禁状态" name="banned">
              <Select allowClear placeholder="选择状态" options={[{ label: '已封禁', value: true }, { label: '正常', value: false }]} disabled={mutationPending} />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label="会员状态" name="expiresFilter">
              <Select allowClear placeholder="到期状态" options={[{ label: '未到期', value: 'not_expired' }, { label: '已到期', value: 'expired' }, { label: '永久', value: 'permanent' }]} disabled={mutationPending} />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label="在线状态" name="online">
              <Select allowClear placeholder="在线状态" options={[{ label: '在线', value: true }, { label: '离线', value: false }]} disabled={mutationPending} />
            </Form.Item>
          </Col>
        </Row>
        </Form>
      </ListFilters>
      <SelectionBar ids={users.map(user => user.id)} selected={selectedRowKeys} onChange={keys => { if (!mutationLock.current) setSelectedRowKeys(keys); }}
        options={batchActionOptions.filter(o => !o.value.startsWith('app-'))} onAction={handleBatchActionConfirm}>
        {isMobile && <Select aria-label="每页条数" value={pagination.pageSize} options={[10, 20, 50, 100].map(value => ({ value, label: `${value} 条/页` }))} onChange={size => { void fetchUsers(1, size, filters); }} disabled={mutationPending} />}
      </SelectionBar>
      {isMobile ? <Spin spinning={loading}>{users.length ? users.map(mobileUserCard) : !loading && empty}</Spin> : (
        <Table columns={columns} rowKey="id" dataSource={users} loading={loading} locale={{ emptyText: empty }}
          rowSelection={{ selectedRowKeys, onChange: keys => { if (!mutationLock.current) setSelectedRowKeys(keys); }, preserveSelectedRowKeys: true, hideSelectAll: true, columnWidth: 38 }}
          pagination={false} scroll={{ x: 800 }} size="middle" />
      )}
      <div className="list-pager">
        <Pagination {...pagination} size={isMobile ? 'small' : 'default'} showSizeChanger={!isMobile}
          pageSizeOptions={['10', '20', '50', '100']} simple={isMobile} showTotal={total => `共 ${total} 条`}
          onChange={(page, size) => fetchUsers(size !== pagination.pageSize ? 1 : page, size, filters)} />
      </div>
      <UserSummary user={users.find(user => user.id === detailId)} close={() => setDetailId(undefined)} devices={handleOpenBindingsModal} />

      {/* 创建/编辑弹窗 */}
      {isMobile ? (
        <M5BottomSheet
          open={modalVisible}
          onClose={() => { if (mutationLock.current) return; (() => setModalVisible(false))(); }}
          title={editingUser ? '编辑用户' : '创建用户'}
          footer={<>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={() => { if (mutationLock.current) return; (() => setModalVisible(false))(); }} disabled={mutationPending}>取消</Button>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} type="primary" onClick={handleSubmit} loading={mutationPending} disabled={mutationPending}>确定</Button>
          </>}
        >
          <Form
            form={form}
            layout="vertical"
            style={{ marginTop: 20 }} disabled={mutationPending}
          >
            {editingUser && renderIdentity(editingUser)}
            <Row gutter={16}>
              <Col span={12}>
                <Form.Item
                  label="所属应用"
                  name="appId"
                  rules={[{ required: true, message: '请选择应用' }]}
                >
                  <Select placeholder="选择应用" disabled={mutationPending || (!!editingUser)}>
                    {applications.map(app => (
                      <Option key={app.id} value={app.id}>{app.appName}</Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  label="用户名"
                  name="username"
                  rules={[
                    { required: true, message: '请输入用户名' },
                    { min: 2, max: 50, message: '用户名长度为2-50位' },
                    { pattern: /^[A-Za-z0-9_-]+$/, message: '用户名只能包含字母、数字、下划线或中划线' },
                  ]} normalize={(value: string) => value?.trim()}
                >
                  <Input placeholder="输入用户名" />
                </Form.Item>
              </Col>
            </Row>

            {!editingUser && (
              <Form.Item
                label="密码"
                name="password"
                rules={[
                  { required: true, message: '请输入密码' },
                  { min: 6, max: 72, message: '密码长度为6-72位' }
                ]}
              >
                <Input.Password placeholder="输入密码" />
              </Form.Item>
            )}

            <Row gutter={16}>
              <Col span={12}>
                <Form.Item
                  label="邮箱"
                  name="email"
                  rules={[
                    { type: 'email', message: '请输入有效的邮箱地址' }
                  ]}
                >
                  <Input placeholder="输入邮箱" />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  label="手机号"
                  name="phone"
                  rules={[
                    { pattern: /^1[3-9]\d{9}$/, message: '请输入有效的手机号' }
                  ]}
                >
                  <Input placeholder="输入手机号" />
                </Form.Item>
              </Col>
            </Row>

            <Form.Item
              label="昵称"
              name="nickname"
            >
              <Input placeholder="输入昵称" />
            </Form.Item>

            <Form.Item
              label="个性签名"
              name="signature"
            >
              <Input.TextArea rows={3} placeholder="输入个性签名" />
            </Form.Item>

            {!editingUser && (
              <Form.Item label="会员到期（可选）" name="memberExpiresAt">
                <DatePicker
                  showTime
                  style={{ width: '100%' }}
                  format="YYYY-MM-DD HH:mm:ss"
                  placeholder="不选表示暂不开通会员"
                />
              </Form.Item>
            )}
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title={editingUser ? '编辑用户' : '创建用户'}
          open={modalVisible}
          onOk={handleSubmit}
          onCancel={() => { if (mutationLock.current) return; (() => setModalVisible(false))(); }}
          width={600}
          okText="确定"
          cancelText="取消" keyboard={!mutationPending} maskClosable={!mutationPending} closable={!mutationPending} cancelButtonProps={{ disabled: mutationPending }} confirmLoading={mutationPending}
        >
          <Form
            form={form}
            layout="vertical"
            style={{ marginTop: 20 }} disabled={mutationPending}
          >
            {editingUser && renderIdentity(editingUser)}
            <Row gutter={16}>
              <Col span={12}>
                <Form.Item
                  label="所属应用"
                  name="appId"
                  rules={[{ required: true, message: '请选择应用' }]}
                >
                  <Select placeholder="选择应用" disabled={mutationPending || (!!editingUser)}>
                    {applications.map(app => (
                      <Option key={app.id} value={app.id}>{app.appName}</Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  label="用户名"
                  name="username"
                  rules={[
                    { required: true, message: '请输入用户名' },
                    { min: 2, max: 50, message: '用户名长度为2-50位' },
                    { pattern: /^[A-Za-z0-9_-]+$/, message: '用户名只能包含字母、数字、下划线或中划线' },
                  ]} normalize={(value: string) => value?.trim()}
                >
                  <Input placeholder="输入用户名" />
                </Form.Item>
              </Col>
            </Row>

            {!editingUser && (
              <Form.Item
                label="密码"
                name="password"
                rules={[
                  { required: true, message: '请输入密码' },
                  { min: 6, max: 72, message: '密码长度为6-72位' }
                ]}
              >
                <Input.Password placeholder="输入密码" />
              </Form.Item>
            )}

            <Row gutter={16}>
              <Col span={12}>
                <Form.Item
                  label="邮箱"
                  name="email"
                  rules={[
                    { type: 'email', message: '请输入有效的邮箱地址' }
                  ]}
                >
                  <Input placeholder="输入邮箱" />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  label="手机号"
                  name="phone"
                  rules={[
                    { pattern: /^1[3-9]\d{9}$/, message: '请输入有效的手机号' }
                  ]}
                >
                  <Input placeholder="输入手机号" />
                </Form.Item>
              </Col>
            </Row>

            <Form.Item
              label="昵称"
              name="nickname"
            >
              <Input placeholder="输入昵称" />
            </Form.Item>

            <Form.Item
              label="个性签名"
              name="signature"
            >
              <Input.TextArea rows={3} placeholder="输入个性签名" />
            </Form.Item>

            {!editingUser && (
              <Form.Item label="会员到期（可选）" name="memberExpiresAt">
                <DatePicker
                  showTime
                  style={{ width: '100%' }}
                  format="YYYY-MM-DD HH:mm:ss"
                  placeholder="不选表示暂不开通会员"
                />
              </Form.Item>
            )}
          </Form>
        </Modal>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={extendModalVisible}
          onClose={() => { if (mutationLock.current) return; (() => {
            setExtendModalVisible(false);
            setExtendUser(null);
          })(); }}
          title="延长会员"
          footer={<>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={() => { if (mutationLock.current) return; (() => {
              setExtendModalVisible(false);
              setExtendUser(null);
            })(); }} disabled={mutationPending}>取消</Button>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} type="primary" onClick={handleExtendMemberOk} loading={mutationPending} disabled={mutationPending}>确定</Button>
          </>}
        >
          <Form form={extendForm} layout="vertical" style={{ marginTop: 16 }} disabled={mutationPending}>
            {renderIdentity(extendUser)}
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item
                  label="单位"
                  name="unit"
                  rules={[{ required: true, message: '请选择单位' }]}
                  initialValue="DAY"
                >
                  <Select
                    options={[
                      { label: '分钟', value: 'MINUTE' },
                      { label: '小时', value: 'HOUR' },
                      { label: '天', value: 'DAY' },
                      { label: '周', value: 'WEEK' },
                      { label: '月', value: 'MONTH' },
                      { label: '年', value: 'YEAR' },
                      { label: '永久', value: 'PERMANENT' },
                    ]} disabled={mutationPending}
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  label="数值"
                  name="amount"
                  rules={[
                    ({ getFieldValue }) => ({
                      validator: async (_, value) => {
                        const u = getFieldValue('unit');
                        if (u === 'PERMANENT') return;
                        const n = Number(value);
                        if (!Number.isFinite(n) || n < 1) throw new Error('请输入大于等于 1 的数值');
                      },
                    }),
                  ]}
                  initialValue={30}
                >
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 30" precision={0} />
                </Form.Item>
              </Col>
            </Row>
            <Text type="secondary" style={{ fontSize: 12 }}>
              在「当前时间」与「原到期时间」中较晚的时间点上累加；未开通则从当前时间起算。
            </Text>
            <Form.Item name="notifyEmail" valuePropName="checked" initialValue={false}>
              <Checkbox disabled={mutationPending}>邮件通知用户</Checkbox>
            </Form.Item>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="延长会员"
          open={extendModalVisible}
          onOk={handleExtendMemberOk}
          onCancel={() => { if (mutationLock.current) return; (() => {
            setExtendModalVisible(false);
            setExtendUser(null);
          })(); }}
          okText="确定"
          cancelText="取消"
          width={520} keyboard={!mutationPending} maskClosable={!mutationPending} closable={!mutationPending} cancelButtonProps={{ disabled: mutationPending }} confirmLoading={mutationPending}
        >
          <Form form={extendForm} layout="vertical" style={{ marginTop: 16 }} disabled={mutationPending}>
            {renderIdentity(extendUser)}
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item
                  label="单位"
                  name="unit"
                  rules={[{ required: true, message: '请选择单位' }]}
                  initialValue="DAY"
                >
                  <Select
                    options={[
                      { label: '分钟', value: 'MINUTE' },
                      { label: '小时', value: 'HOUR' },
                      { label: '天', value: 'DAY' },
                      { label: '周', value: 'WEEK' },
                      { label: '月', value: 'MONTH' },
                      { label: '年', value: 'YEAR' },
                      { label: '永久', value: 'PERMANENT' },
                    ]} disabled={mutationPending}
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  label="数值"
                  name="amount"
                  rules={[
                    ({ getFieldValue }) => ({
                      validator: async (_, value) => {
                        const u = getFieldValue('unit');
                        if (u === 'PERMANENT') return;
                        const n = Number(value);
                        if (!Number.isFinite(n) || n < 1) throw new Error('请输入大于等于 1 的数值');
                      },
                    }),
                  ]}
                  initialValue={30}
                >
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 30" precision={0} />
                </Form.Item>
              </Col>
            </Row>
            <Text type="secondary" style={{ fontSize: 12 }}>
              在「当前时间」与「原到期时间」中较晚的时间点上累加；未开通则从当前时间起算。
            </Text>
            <Form.Item name="notifyEmail" valuePropName="checked" initialValue={false}>
              <Checkbox disabled={mutationPending}>邮件通知用户</Checkbox>
            </Form.Item>
          </Form>
        </Modal>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={batchExtendVisible}
          onClose={() => { if (mutationLock.current) return; (() => setBatchExtendVisible(false))(); }}
          title="批量加时"
          footer={<>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={() => { if (mutationLock.current) return; (() => setBatchExtendVisible(false))(); }} disabled={mutationPending}>取消</Button>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} type="primary" onClick={handleBatchExtendOk} loading={mutationPending} disabled={mutationPending}>确定加时</Button>
          </>}
        >
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 位用户延长会员到期时间（按单位累加）。
          </Text>
          <Form form={batchExtendForm} layout="vertical" disabled={mutationPending}>
            {renderBatchIdentity()}
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item
                  label="单位"
                  name="unit"
                  rules={[{ required: true, message: '请选择单位' }]}
                  initialValue="DAY"
                >
                  <Select
                    options={[
                      { label: '分钟', value: 'MINUTE' },
                      { label: '小时', value: 'HOUR' },
                      { label: '天', value: 'DAY' },
                      { label: '周', value: 'WEEK' },
                      { label: '月', value: 'MONTH' },
                      { label: '年', value: 'YEAR' },
                      { label: '永久', value: 'PERMANENT' },
                    ]} disabled={mutationPending}
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  label="数值"
                  name="amount"
                  rules={[
                    ({ getFieldValue }) => ({
                      validator: async (_, value) => {
                        const u = getFieldValue('unit');
                        if (u === 'PERMANENT') return;
                        const n = Number(value);
                        if (!Number.isFinite(n) || n < 1) throw new Error('请输入大于等于 1 的数值');
                      },
                    }),
                  ]}
                  initialValue={30}
                >
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 30" precision={0} />
                </Form.Item>
              </Col>
            </Row>
            <Text type="secondary" style={{ fontSize: 12 }}>
              在「当前时间」与「原到期时间」中较晚的时间点上累加；未开通则从当前时间起算。
            </Text>
            <Form.Item name="notifyEmail" valuePropName="checked" initialValue={false}>
              <Checkbox disabled={mutationPending}>邮件通知用户</Checkbox>
            </Form.Item>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="批量加时"
          open={batchExtendVisible}
          onOk={handleBatchExtendOk}
          onCancel={() => { if (mutationLock.current) return; (() => setBatchExtendVisible(false))(); }}
          okText="确定加时"
          cancelText="取消"
          width={520} keyboard={!mutationPending} maskClosable={!mutationPending} closable={!mutationPending} cancelButtonProps={{ disabled: mutationPending }} confirmLoading={mutationPending}
        >
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 位用户延长会员到期时间（按单位累加）。
          </Text>
          <Form form={batchExtendForm} layout="vertical" disabled={mutationPending}>
            {renderBatchIdentity()}
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item
                  label="单位"
                  name="unit"
                  rules={[{ required: true, message: '请选择单位' }]}
                  initialValue="DAY"
                >
                  <Select
                    options={[
                      { label: '分钟', value: 'MINUTE' },
                      { label: '小时', value: 'HOUR' },
                      { label: '天', value: 'DAY' },
                      { label: '周', value: 'WEEK' },
                      { label: '月', value: 'MONTH' },
                      { label: '年', value: 'YEAR' },
                      { label: '永久', value: 'PERMANENT' },
                    ]} disabled={mutationPending}
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  label="数值"
                  name="amount"
                  rules={[
                    ({ getFieldValue }) => ({
                      validator: async (_, value) => {
                        const u = getFieldValue('unit');
                        if (u === 'PERMANENT') return;
                        const n = Number(value);
                        if (!Number.isFinite(n) || n < 1) throw new Error('请输入大于等于 1 的数值');
                      },
                    }),
                  ]}
                  initialValue={30}
                >
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 30" precision={0} />
                </Form.Item>
              </Col>
            </Row>
            <Text type="secondary" style={{ fontSize: 12 }}>
              在「当前时间」与「原到期时间」中较晚的时间点上累加；未开通则从当前时间起算。
            </Text>
            <Form.Item name="notifyEmail" valuePropName="checked" initialValue={false}>
              <Checkbox disabled={mutationPending}>邮件通知用户</Checkbox>
            </Form.Item>
          </Form>
        </Modal>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={batchSubtractVisible}
          onClose={() => { if (mutationLock.current) return; (() => setBatchSubtractVisible(false))(); }}
          title="批量扣时"
          footer={<>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={() => { if (mutationLock.current) return; (() => setBatchSubtractVisible(false))(); }} disabled={mutationPending}>取消</Button>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} type="primary" onClick={handleBatchSubtractOk} loading={mutationPending} disabled={mutationPending}>确定扣时</Button>
          </>}
        >
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 位用户扣减会员到期时间（按单位扣减）。
          </Text>
          <Form form={batchSubtractForm} layout="vertical" disabled={mutationPending}>
            {renderBatchIdentity()}
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item
                  label="单位"
                  name="unit"
                  rules={[{ required: true, message: '请选择单位' }]}
                  initialValue="DAY"
                >
                  <Select
                    options={[
                      { label: '分钟', value: 'MINUTE' },
                      { label: '小时', value: 'HOUR' },
                      { label: '天', value: 'DAY' },
                      { label: '周', value: 'WEEK' },
                      { label: '月', value: 'MONTH' },
                      { label: '年', value: 'YEAR' },
                    ]} disabled={mutationPending}
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  label="数值"
                  name="amount"
                  rules={[{ required: true, message: '请输入数值' }]}
                  initialValue={1}
                >
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 1" precision={0} />
                </Form.Item>
              </Col>
            </Row>
            <Text type="secondary" style={{ fontSize: 12 }}>
              直接从当前到期时间上扣减；未开通会员会计入失败明细。
            </Text>
            <Form.Item name="notifyEmail" valuePropName="checked" initialValue={false}>
              <Checkbox disabled={mutationPending}>邮件通知用户</Checkbox>
            </Form.Item>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="批量扣时"
          open={batchSubtractVisible}
          onOk={handleBatchSubtractOk}
          onCancel={() => { if (mutationLock.current) return; (() => setBatchSubtractVisible(false))(); }}
          okText="确定扣时"
          cancelText="取消"
          width={520} keyboard={!mutationPending} maskClosable={!mutationPending} closable={!mutationPending} cancelButtonProps={{ disabled: mutationPending }} confirmLoading={mutationPending}
        >
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 位用户扣减会员到期时间（按单位扣减）。
          </Text>
          <Form form={batchSubtractForm} layout="vertical" disabled={mutationPending}>
            {renderBatchIdentity()}
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item
                  label="单位"
                  name="unit"
                  rules={[{ required: true, message: '请选择单位' }]}
                  initialValue="DAY"
                >
                  <Select
                    options={[
                      { label: '分钟', value: 'MINUTE' },
                      { label: '小时', value: 'HOUR' },
                      { label: '天', value: 'DAY' },
                      { label: '周', value: 'WEEK' },
                      { label: '月', value: 'MONTH' },
                      { label: '年', value: 'YEAR' },
                    ]} disabled={mutationPending}
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  label="数值"
                  name="amount"
                  rules={[{ required: true, message: '请输入数值' }]}
                  initialValue={1}
                >
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 1" precision={0} />
                </Form.Item>
              </Col>
            </Row>
            <Text type="secondary" style={{ fontSize: 12 }}>
              直接从当前到期时间上扣减；未开通会员会计入失败明细。
            </Text>
            <Form.Item name="notifyEmail" valuePropName="checked" initialValue={false}>
              <Checkbox disabled={mutationPending}>邮件通知用户</Checkbox>
            </Form.Item>
          </Form>
        </Modal>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={notExpiredAddVisible}
          onClose={() => { if (mutationLock.current) return; (() => setNotExpiredAddVisible(false))(); }}
          title="未到期批量加时（按应用）"
          footer={<>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={() => { if (mutationLock.current) return; (() => setNotExpiredAddVisible(false))(); }} disabled={mutationPending}>取消</Button>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} type="primary" onClick={() => handleNotExpiredInApp('ADD')} loading={mutationPending} disabled={mutationPending}>确定</Button>
          </>}
        >
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            将为所选应用下未到期的非永久会员批量加时。
          </Text>
          <Form form={notExpiredForm} layout="vertical" disabled={mutationPending}>
            {appWideIdentity}
            <Form.Item
              label="应用"
              name="appId"
              rules={[{ required: true, message: '请选择应用' }]}
            >
              <Select
                showSearch
                optionFilterProp="label"
                placeholder="选择应用"
                options={applications.map((app) => ({ label: app.appName, value: app.id }))} disabled={mutationPending}
              />
            </Form.Item>
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item
                  label="单位"
                  name="unit"
                  rules={[{ required: true, message: '请选择单位' }]}
                  initialValue="DAY"
                >
                  <Select
                    options={[
                      { label: '分钟', value: 'MINUTE' },
                      { label: '小时', value: 'HOUR' },
                      { label: '天', value: 'DAY' },
                      { label: '周', value: 'WEEK' },
                      { label: '月', value: 'MONTH' },
                      { label: '年', value: 'YEAR' },
                    ]} disabled={mutationPending}
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  label="数值"
                  name="amount"
                  rules={[{ required: true, message: '请输入数值' }]}
                  initialValue={30}
                >
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 30" precision={0} />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item name="notifyEmail" valuePropName="checked" initialValue={false}>
              <Checkbox disabled={mutationPending}>邮件通知用户</Checkbox>
            </Form.Item>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="未到期批量加时（按应用）"
          open={notExpiredAddVisible}
          onOk={() => handleNotExpiredInApp('ADD')}
          onCancel={() => { if (mutationLock.current) return; (() => setNotExpiredAddVisible(false))(); }}
          okText="确定"
          cancelText="取消"
          width={560} keyboard={!mutationPending} maskClosable={!mutationPending} closable={!mutationPending} cancelButtonProps={{ disabled: mutationPending }} confirmLoading={mutationPending}
        >
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            将为所选应用下未到期的非永久会员批量加时。
          </Text>
          <Form form={notExpiredForm} layout="vertical" disabled={mutationPending}>
            {appWideIdentity}
            <Form.Item
              label="应用"
              name="appId"
              rules={[{ required: true, message: '请选择应用' }]}
            >
              <Select
                showSearch
                optionFilterProp="label"
                placeholder="选择应用"
                options={applications.map((app) => ({ label: app.appName, value: app.id }))} disabled={mutationPending}
              />
            </Form.Item>
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item
                  label="单位"
                  name="unit"
                  rules={[{ required: true, message: '请选择单位' }]}
                  initialValue="DAY"
                >
                  <Select
                    options={[
                      { label: '分钟', value: 'MINUTE' },
                      { label: '小时', value: 'HOUR' },
                      { label: '天', value: 'DAY' },
                      { label: '周', value: 'WEEK' },
                      { label: '月', value: 'MONTH' },
                      { label: '年', value: 'YEAR' },
                    ]} disabled={mutationPending}
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  label="数值"
                  name="amount"
                  rules={[{ required: true, message: '请输入数值' }]}
                  initialValue={30}
                >
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 30" precision={0} />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item name="notifyEmail" valuePropName="checked" initialValue={false}>
              <Checkbox disabled={mutationPending}>邮件通知用户</Checkbox>
            </Form.Item>
          </Form>
        </Modal>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={notExpiredSubtractVisible}
          onClose={() => { if (mutationLock.current) return; (() => setNotExpiredSubtractVisible(false))(); }}
          title="未到期批量扣时（按应用）"
          footer={<>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={() => { if (mutationLock.current) return; (() => setNotExpiredSubtractVisible(false))(); }} disabled={mutationPending}>取消</Button>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} type="primary" onClick={() => handleNotExpiredInApp('SUBTRACT')} loading={mutationPending} disabled={mutationPending}>确定</Button>
          </>}
        >
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            将为所选应用下未到期的非永久会员批量扣时。
          </Text>
          <Form form={notExpiredForm} layout="vertical" disabled={mutationPending}>
            {appWideIdentity}
            <Form.Item
              label="应用"
              name="appId"
              rules={[{ required: true, message: '请选择应用' }]}
            >
              <Select
                showSearch
                optionFilterProp="label"
                placeholder="选择应用"
                options={applications.map((app) => ({ label: app.appName, value: app.id }))} disabled={mutationPending}
              />
            </Form.Item>
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item
                  label="单位"
                  name="unit"
                  rules={[{ required: true, message: '请选择单位' }]}
                  initialValue="DAY"
                >
                  <Select
                    options={[
                      { label: '分钟', value: 'MINUTE' },
                      { label: '小时', value: 'HOUR' },
                      { label: '天', value: 'DAY' },
                      { label: '周', value: 'WEEK' },
                      { label: '月', value: 'MONTH' },
                      { label: '年', value: 'YEAR' },
                    ]} disabled={mutationPending}
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  label="数值"
                  name="amount"
                  rules={[{ required: true, message: '请输入数值' }]}
                  initialValue={1}
                >
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 1" precision={0} />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item name="notifyEmail" valuePropName="checked" initialValue={false}>
              <Checkbox disabled={mutationPending}>邮件通知用户</Checkbox>
            </Form.Item>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="未到期批量扣时（按应用）"
          open={notExpiredSubtractVisible}
          onOk={() => handleNotExpiredInApp('SUBTRACT')}
          onCancel={() => { if (mutationLock.current) return; (() => setNotExpiredSubtractVisible(false))(); }}
          okText="确定"
          cancelText="取消"
          width={560} keyboard={!mutationPending} maskClosable={!mutationPending} closable={!mutationPending} cancelButtonProps={{ disabled: mutationPending }} confirmLoading={mutationPending}
        >
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            将为所选应用下未到期的非永久会员批量扣时。
          </Text>
          <Form form={notExpiredForm} layout="vertical" disabled={mutationPending}>
            {appWideIdentity}
            <Form.Item
              label="应用"
              name="appId"
              rules={[{ required: true, message: '请选择应用' }]}
            >
              <Select
                showSearch
                optionFilterProp="label"
                placeholder="选择应用"
                options={applications.map((app) => ({ label: app.appName, value: app.id }))} disabled={mutationPending}
              />
            </Form.Item>
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item
                  label="单位"
                  name="unit"
                  rules={[{ required: true, message: '请选择单位' }]}
                  initialValue="DAY"
                >
                  <Select
                    options={[
                      { label: '分钟', value: 'MINUTE' },
                      { label: '小时', value: 'HOUR' },
                      { label: '天', value: 'DAY' },
                      { label: '周', value: 'WEEK' },
                      { label: '月', value: 'MONTH' },
                      { label: '年', value: 'YEAR' },
                    ]} disabled={mutationPending}
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  label="数值"
                  name="amount"
                  rules={[{ required: true, message: '请输入数值' }]}
                  initialValue={1}
                >
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 1" precision={0} />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item name="notifyEmail" valuePropName="checked" initialValue={false}>
              <Checkbox disabled={mutationPending}>邮件通知用户</Checkbox>
            </Form.Item>
          </Form>
        </Modal>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={memberExpModalVisible}
          onClose={() => { if (mutationLock.current) return; (() => {
            setMemberExpModalVisible(false);
            setMemberExpUser(null);
          })(); }}
          title="设置会员到期"
          footer={<>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} danger onClick={handleClearMemberExpires} disabled={mutationPending}>清空会员</Button>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={() => { if (mutationLock.current) return; (() => { setMemberExpModalVisible(false); setMemberExpUser(null); })(); }} disabled={mutationPending}>取消</Button>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} type="primary" onClick={handleMemberExpiresOk} loading={mutationPending} disabled={mutationPending}>保存</Button>
          </>}
        >
          <Form form={memberExpForm} layout="vertical" style={{ marginTop: 16 }} disabled={mutationPending}>
            {renderIdentity(memberExpUser)}
            <Form.Item label="到期时间" name="expires">
              <DatePicker
                showTime
                style={{ width: '100%' }}
                format="YYYY-MM-DD HH:mm:ss"
                placeholder="选择日期时间"
              />
            </Form.Item>
            <Form.Item name="notifyEmail" valuePropName="checked" initialValue={false}>
              <Checkbox disabled={mutationPending}>邮件通知用户</Checkbox>
            </Form.Item>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="设置会员到期"
          open={memberExpModalVisible}
          onOk={handleMemberExpiresOk}
          onCancel={() => { if (mutationLock.current) return; (() => {
            setMemberExpModalVisible(false);
            setMemberExpUser(null);
          })(); }}
          footer={[
            <Button key="clear" danger onClick={handleClearMemberExpires} disabled={mutationPending}>
              清空会员
            </Button>,
            <Button key="cancel" onClick={() => { if (mutationLock.current) return; (() => { setMemberExpModalVisible(false); setMemberExpUser(null); })(); }} disabled={mutationPending}>
              取消
            </Button>,
            <Button key="ok" type="primary" onClick={handleMemberExpiresOk} loading={mutationPending} disabled={mutationPending}>
              保存
            </Button>,
          ]}
          width={520} keyboard={!mutationPending} maskClosable={!mutationPending} closable={!mutationPending} cancelButtonProps={{ disabled: mutationPending }} confirmLoading={mutationPending}
        >
          <Form form={memberExpForm} layout="vertical" style={{ marginTop: 16 }} disabled={mutationPending}>
            {renderIdentity(memberExpUser)}
            <Form.Item label="到期时间" name="expires">
              <DatePicker
                showTime
                style={{ width: '100%' }}
                format="YYYY-MM-DD HH:mm:ss"
                placeholder="选择日期时间"
              />
            </Form.Item>
            <Form.Item name="notifyEmail" valuePropName="checked" initialValue={false}>
              <Checkbox disabled={mutationPending}>邮件通知用户</Checkbox>
            </Form.Item>
          </Form>
        </Modal>
      )}

      {/* 重置密码弹窗 */}
      {isMobile ? (
        <M5BottomSheet
          open={passwordModalVisible}
          onClose={() => { if (mutationLock.current) return; (() => {
            setPasswordModalVisible(false);
            setResetUser(null);
          })(); }}
          title="重置密码"
          footer={<>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={() => { if (mutationLock.current) return; (() => {
              setPasswordModalVisible(false);
              setResetUser(null);
            })(); }} disabled={mutationPending}>取消</Button>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} type="primary" onClick={handleResetPassword} loading={mutationPending} disabled={mutationPending}>确定</Button>
          </>}
        >
          <Form
            form={passwordForm}
            layout="vertical"
            style={{ marginTop: 20 }} disabled={mutationPending}
          >
            {renderIdentity(resetUser)}
            <Form.Item
              label="新密码"
              name="newPassword"
              rules={[
                { required: true, message: '请输入新密码' },
                { min: 6, max: 72, message: '密码长度为6-72位' }
              ]}
            >
              <Input.Password placeholder="输入新密码" />
            </Form.Item>

            <Form.Item
              label="确认密码"
              name="confirmPassword"
              dependencies={['newPassword']}
              rules={[
                { required: true, message: '请确认密码' },
                ({ getFieldValue }) => ({
                  validator(_, value) {
                    if (!value || getFieldValue('newPassword') === value) {
                      return Promise.resolve();
                    }
                    return Promise.reject(new Error('两次输入的密码不一致'));
                  },
                }),
              ]}
            >
              <Input.Password placeholder="再次输入新密码" />
            </Form.Item>
            <Form.Item name="notifyEmail" valuePropName="checked" initialValue={false}>
              <Checkbox disabled={mutationPending}>邮件通知用户</Checkbox>
            </Form.Item>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="重置密码"
          open={passwordModalVisible}
          onOk={handleResetPassword}
          onCancel={() => { if (mutationLock.current) return; (() => {
            setPasswordModalVisible(false);
            setResetUser(null);
          })(); }}
          okText="确定"
          cancelText="取消"
          width={520} keyboard={!mutationPending} maskClosable={!mutationPending} closable={!mutationPending} cancelButtonProps={{ disabled: mutationPending }} confirmLoading={mutationPending}
        >
          <Form
            form={passwordForm}
            layout="vertical"
            style={{ marginTop: 20 }} disabled={mutationPending}
          >
            {renderIdentity(resetUser)}
            <Form.Item
              label="新密码"
              name="newPassword"
              rules={[
                { required: true, message: '请输入新密码' },
                { min: 6, max: 72, message: '密码长度为6-72位' }
              ]}
            >
              <Input.Password placeholder="输入新密码" />
            </Form.Item>

            <Form.Item
              label="确认密码"
              name="confirmPassword"
              dependencies={['newPassword']}
              rules={[
                { required: true, message: '请确认密码' },
                ({ getFieldValue }) => ({
                  validator(_, value) {
                    if (!value || getFieldValue('newPassword') === value) {
                      return Promise.resolve();
                    }
                    return Promise.reject(new Error('两次输入的密码不一致'));
                  },
                }),
              ]}
            >
              <Input.Password placeholder="再次输入新密码" />
            </Form.Item>
            <Form.Item name="notifyEmail" valuePropName="checked" initialValue={false}>
              <Checkbox disabled={mutationPending}>邮件通知用户</Checkbox>
            </Form.Item>
          </Form>
        </Modal>
      )}

      {/* 用户绑定设备列表弹窗 */}
      <Modal
        title="用户绑定设备列表"
        open={bindingsModalVisible}
        onCancel={() => { if (mutationLock.current) return; (() => {
          setBindingsModalVisible(false);
          setSelectedUserId(null);
          setSelectedUsername('');
          setUserBindings([]);
        })(); }}
        footer={[
          <Button key="close" onClick={() => { if (mutationLock.current) return; (() => {
            setBindingsModalVisible(false);
            setSelectedUserId(null);
            setSelectedUsername('');
            setUserBindings([]);
          })(); }} disabled={mutationPending}>
            关闭
          </Button>
        ]}
        width={1000} keyboard={!mutationPending} maskClosable={!mutationPending} closable={!mutationPending} cancelButtonProps={{ disabled: mutationPending }} confirmLoading={mutationPending}
      >
        {renderIdentity(selectedUserId ? userCache.current.get(selectedUserId) : undefined)}
        {bindingsError && <Alert type="error" showIcon message={bindingsError}
          action={<Button onClick={() => selectedUserId && void fetchUserBindings(selectedUserId)} disabled={bindingsLoading}>重试</Button>} />}
        <Table
          columns={[
            {
              title: '设备ID',
              dataIndex: 'deviceId',
              key: 'deviceId',
              width: 260,
              ellipsis: true,
              render: (text: string) =>
                text ? (
                  <Popover
                    trigger="click"
                    placement="topLeft"
                    content={
                      <div style={{ maxWidth: 520 }}>
                        <Text
                          copyable={{ text, tooltips: ['复制设备 ID', '已复制'] }}
                          style={{ fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace', fontSize: 12 }}
                        >
                          {text}
                        </Text>
                      </div>
                    }
                  >
                    <Text
                      copyable={{ text, tooltips: ['复制设备 ID', '已复制'] }}
                      ellipsis={{ tooltip: '点击查看完整设备 ID' }}
                      style={{
                        display: 'block',
                        maxWidth: '100%',
                        fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
                        fontSize: 12,
                        cursor: 'pointer',
                      }}
                    >
                      {text}
                    </Text>
                  </Popover>
                ) : (
                  '-'
                ),
            },
            {
              title: '设备名称',
              dataIndex: 'deviceName',
              key: 'deviceName',
              width: 120,
              render: (text: string) => text || '-',
            },
            {
              title: '系统',
              dataIndex: 'deviceOs',
              key: 'deviceOs',
              width: 80,
              render: (text: string) => (
                <Tag color="blue">{text || '-'}</Tag>
              ),
            },
            {
              title: '绑定类型',
              dataIndex: 'bindType',
              key: 'bindType',
              width: 100,
              render: (text: string) => {
                const colorMap: { [key: string]: string } = {
                  'LICENSE': 'green',
                  'TRIAL': 'orange',
                  'VIP': 'purple',
                  'ACCOUNT': 'cyan',
                };
                return <Tag color={colorMap[text] || 'default'}>{text}</Tag>;
              },
            },
            {
              title: '使用次数',
              dataIndex: 'useCount',
              key: 'useCount',
              width: 80,
              align: 'center' as const,
              render: (count: number) => <Text>{count || 0}</Text>,
            },
            {
              title: '解绑次数',
              dataIndex: 'unbindCount',
              key: 'unbindCount',
              width: 80,
              align: 'center' as const,
              render: (count: number) => <Text>{count || 0}</Text>,
            },
            {
              title: '状态',
              dataIndex: 'status',
              key: 'status',
              width: 80,
              render: (status: number, record: AppUserBinding) => {
                if (record.isBanned) {
                  return <Tag color="red">已封禁</Tag>;
                }
                const statusMap: { [key: number]: { text: string; color: string } } = {
                  1: { text: '正常', color: 'green' },
                  2: { text: '已过期', color: 'orange' },
                  3: { text: '已封禁', color: 'red' },
                  4: { text: '已解绑', color: 'default' }
                };
                const statusInfo = statusMap[status] || { text: '未知', color: 'default' };
                return <Tag color={statusInfo.color}>{statusInfo.text}</Tag>;
              },
            },
            {
              title: '最后活跃',
              dataIndex: 'lastActiveAt',
              key: 'lastActiveAt',
              width: 140,
              render: (text: string) => (
                text ? (
                  <Text style={{ fontSize: 12 }}>
                    {new Date(text).toLocaleString('zh-CN', {
                      month: '2-digit',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                  </Text>
                ) : '-'
              ),
            },
            {
              title: '绑定时间',
              dataIndex: 'firstBindAt',
              key: 'firstBindAt',
              width: 140,
              render: (text: string) => (
                text ? (
                  <Text style={{ fontSize: 12 }}>
                    {new Date(text).toLocaleString('zh-CN', {
                      month: '2-digit',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                  </Text>
                ) : '-'
              ),
            },
            {
              title: '操作',
              key: 'action',
              width: 140,
              fixed: 'right' as const,
              render: (_: unknown, record: AppUserBinding) => (
                <Space size="small" wrap>
                  {record.isBanned && record.status !== 4 && selectedUserId != null && (
                    <Button
                      type="link"
                      size="small"
                      onClick={() =>
                        handleBanUser(
                          selectedUserId,
                          selectedUsername || '该用户',
                          true,
                          record.id,
                          record.deviceId,
                        )
                      } disabled={mutationPending}
                    >
                      解封
                    </Button>
                  )}
                  {record.status !== 4 && !record.isBanned && (
                    <Button
                      type="link"
                      size="small"
                      danger
                      onClick={() => selectedUserId && handleUnbindDevice(selectedUserId, record.id, record.deviceId)} disabled={mutationPending}
                    >
                      解绑
                    </Button>
                  )}
                </Space>
              ),
            },
          ]}
          dataSource={userBindings}
          rowKey="id"
          loading={bindingsLoading}
          pagination={false}
          scroll={{ x: 900 }}
          size="small"
        />
      </Modal>
    </section>
  );
};

export default AppUserManagementContent;
