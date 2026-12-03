import React, { useState, useEffect } from 'react';
import {
  Card,
  Checkbox,
  Typography,
  Tooltip,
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
  Badge,
  Popover,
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
  LockOutlined,
  StopOutlined,
  DisconnectOutlined,
  MobileOutlined,
  CrownOutlined,
  FilterOutlined,
  ClockCircleOutlined,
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
import { getApplicationList, type Application } from '../services/applicationService';
import M5BottomSheet from './M5BottomSheet';
import { getErrorMessage } from '../services/apiResponse';

type AppUserFormValues = Omit<AppUserDTO, 'memberExpiresAt'> & { memberExpiresAt?: string | Dayjs };
type DurationFormValues = { unit?: MemberExtendUnit; amount?: number; days?: number; appId?: number };
type UserFilterFormValues = AppUserQueryDTO & { expiresFilter?: 'not_expired' | 'expired' | 'permanent' };

const { Title, Text } = Typography;
const { Option } = Select;

function formatOnlineSeconds(sec?: number | null): string {
  if (sec == null || sec < 0) return '-';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}时${m}分`;
  if (m > 0) return `${m}分${s}秒`;
  return `${s}秒`;
}

function getUserAvatar(record: AppUser): string {
  if (record.avatarUrl) {
    return record.avatarUrl;
  }
  if (record.email && record.email.endsWith('@qq.com')) {
    const qqNumber = record.email.split('@')[0];
    return `http://q.qlogo.cn/headimg_dl?dst_uin=${qqNumber}&spec=640&img_type=jpg`;
  }
  return '';
}

function getUserInitial(record: AppUser): string {
  const name = record.nickname || record.username;
  return name ? name.charAt(0).toUpperCase() : '?';
}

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
  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [selectedUsername, setSelectedUsername] = useState<string>('');
  const [userBindings, setUserBindings] = useState<AppUserBinding[]>([]);
  const [bindingsLoading, setBindingsLoading] = useState(false);
  const [extendModalVisible, setExtendModalVisible] = useState(false);
  const [extendUserId, setExtendUserId] = useState<number | null>(null);
  const [batchExtendVisible, setBatchExtendVisible] = useState(false);
  const [batchSubtractVisible, setBatchSubtractVisible] = useState(false);
  const [notExpiredAddVisible, setNotExpiredAddVisible] = useState(false);
  const [notExpiredSubtractVisible, setNotExpiredSubtractVisible] = useState(false);
  const [selectedBatchAction, setSelectedBatchAction] = useState<string>();
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  const [memberExpModalVisible, setMemberExpModalVisible] = useState(false);
  const [memberExpUser, setMemberExpUser] = useState<AppUser | null>(null);
  const [form] = Form.useForm<AppUserFormValues>();
  const [passwordForm] = Form.useForm<{newPassword: string}>();
  const [extendForm] = Form.useForm<DurationFormValues>();
  const [batchExtendForm] = Form.useForm<DurationFormValues>();
  const [batchSubtractForm] = Form.useForm<DurationFormValues>();
  const [notExpiredForm] = Form.useForm<DurationFormValues>();
  const [memberExpForm] = Form.useForm<{expires?: Dayjs}>();
  const [listFilterForm] = Form.useForm<UserFilterFormValues>();
  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 10,
    total: 0,
  });
  const [filters, setFilters] = useState<AppUserQueryDTO>({});
  const [usernameInput, setUsernameInput] = useState('');
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false);

  const batchActionOptions = [
    { label: '批量加时（选中用户）', value: 'batch-add' },
    { label: '批量扣时（选中用户）', value: 'batch-subtract' },
    { label: '批量下线（选中用户）', value: 'batch-kick' },
    { label: '批量封禁（选中用户）', value: 'batch-ban' },
    { label: '批量解禁（选中用户）', value: 'batch-unban' },
    { label: '未到期批量加时（按应用）', value: 'app-not-expired-add' },
    { label: '未到期批量扣时（按应用）', value: 'app-not-expired-subtract' },
    { label: '批量删除（选中用户）', value: 'batch-delete' },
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
      const result = await getApplicationList({ current: 1, size: 1000 });
      if (result.code === 200 && result.data) {
        setApplications(result.data.records || []);
      }
    } catch (error) {
      console.error('获取应用列表失败:', error);
    }
  };

  // 获取用户列表
  const fetchUsers = async (page = 1, size = 10, filterParams: AppUserQueryDTO = {}) => {
    setLoading(true);
    try {
      const result = await getAppUserList({
        current: page,
        size,
        ...filterParams,
      });

      if (result.code === 200 && result.data) {
        setUsers(result.data.records || []);
        setPagination({
          current: result.data.current || page,
          pageSize: result.data.size || size,
          total: result.data.total || 0,
        });
      }
    } catch (error) {
      message.error('获取用户列表失败');
      console.error('获取用户列表失败:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchApplications();
    fetchUsers();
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

    if (v.memberStatus) {
      next.memberStatus = v.memberStatus;
    } else {
      delete next.memberStatus;
    }

    if (v.expiresFilter) {
      next.memberStatus = v.expiresFilter === 'not_expired' ? 'ACTIVE' : v.expiresFilter === 'permanent' ? 'PERMANENT' : 'EXPIRED';
    } else if (!v.memberStatus) {
      delete next.memberStatus;
    }

    if (v.online === true || v.online === false) {
      next.online = v.online;
    } else {
      delete next.online;
    }

    setFilters(next);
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
    setEditingUser(user || null);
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
    }
  };

  // 提交表单
  const handleSubmit = async () => {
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
      console.error('提交失败:', error);
    }
  };

  // 删除用户
  const handleDelete = (id: number, username: string) => {
    Modal.confirm({
      title: '确认删除',
      content: `确定要删除用户 "${username}" 吗？此操作不可恢复。`,
      okText: '确定',
      cancelText: '取消',
      okType: 'danger',
      onOk: async () => {
        try {
          const result = await deleteAppUser(id);
          if (result.code === 200) {
            message.success('删除成功');
            fetchUsers(pagination.current, pagination.pageSize, filters);
          } else {
            message.error(result.message || '删除失败');
          }
        } catch (error) {
          message.error('删除失败');
          console.error('删除失败:', error);
        }
      },
    });
  };

  // 打开重置密码弹窗
  const handleOpenPasswordModal = (id: number) => {
    setResetUserId(id);
    setPasswordModalVisible(true);
    passwordForm.resetFields();
  };

  // 重置密码
  const handleResetPassword = async () => {
    try {
      const values = await passwordForm.validateFields();
      if (!resetUserId) return;

      const result = await resetPassword(resetUserId, values.newPassword);
      if (result.code === 200) {
        message.success('密码重置成功');
        setPasswordModalVisible(false);
        setResetUserId(null);
      } else {
        message.error(result.message || '重置失败');
      }
    } catch (error) {
      console.error('重置密码失败:', error);
    }
  };

  // 封禁/解封用户（不传 bindingId 时对该用户全部绑定生效；传 bindingId 时仅该条绑定）
  const handleBanUser = (
    id: number,
    username: string,
    currentBanned: boolean,
    bindingId?: number,
    deviceId?: string,
  ) => {
    Modal.confirm({
      title: currentBanned ? '确认解封' : '确认封禁',
      content: currentBanned
        ? bindingId && deviceId
          ? `确定要解封用户 "${username}" 的设备 "${deviceId}" 吗？`
          : `确定要解封用户 "${username}" 吗？其下所有已封禁的设备绑定将恢复为正常。`
        : `确定要封禁用户 "${username}" 吗？`,
      okText: '确定',
      cancelText: '取消',
      okType: currentBanned ? 'primary' : 'danger',
      onOk: async () => {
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
          message.error('操作失败');
          console.error('封禁/解封失败:', error);
        }
      },
    });
  };

  // 获取用户绑定设备列表
  const fetchUserBindings = async (userId: number) => {
    setBindingsLoading(true);
    try {
      const result = await getUserBindings(userId, 1, 100);
      if (result.code === 200 && result.data) {
        setUserBindings(result.data.records || []);
      }
    } catch (error) {
      message.error('获取设备列表失败');
      console.error('获取设备列表失败:', error);
    } finally {
      setBindingsLoading(false);
    }
  };

  const handleExtendMemberOk = async () => {
    try {
      const v = await extendForm.validateFields();
      if (!extendUserId) return;
      const unit = v.unit ?? 'DAY';
      const amount = unit === 'PERMANENT' ? undefined : Number(v.amount);
      const result = await extendMemberDuration(extendUserId, { unit, amount });
      if (result.code === 200) {
        message.success('会员已延长');
        setExtendModalVisible(false);
        setExtendUserId(null);
        fetchUsers(pagination.current, pagination.pageSize, filters);
      } else {
        message.error(result.message || '操作失败');
      }
    } catch (e) {
      console.error(e);
    }
  };

  const openBatchExtendModal = () => {
    if (selectedRowKeys.length === 0) {
      message.warning('请先勾选需要加时的用户');
      return;
    }
    batchExtendForm.setFieldsValue({ unit: 'DAY', amount: 30 });
    setBatchExtendVisible(true);
  };

  const openBatchSubtractModal = () => {
    if (selectedRowKeys.length === 0) {
      message.warning('请先勾选需要扣时的用户');
      return;
    }
    batchSubtractForm.setFieldsValue({ unit: 'DAY', amount: 1 });
    setBatchSubtractVisible(true);
  };

  const openNotExpiredInAppAddModal = () => {
    notExpiredForm.resetFields();
    notExpiredForm.setFieldsValue({ unit: 'DAY', amount: 30 });
    setNotExpiredAddVisible(true);
  };

  const openNotExpiredInAppSubtractModal = () => {
    notExpiredForm.resetFields();
    notExpiredForm.setFieldsValue({ unit: 'DAY', amount: 1 });
    setNotExpiredSubtractVisible(true);
  };

  const handleBatchExtendOk = async () => {
    if (selectedRowKeys.length === 0) {
      message.warning('请先勾选需要加时的用户');
      return;
    }
    try {
      const v = await batchExtendForm.validateFields();
      const unit = v.unit ?? 'DAY';
      const amount = unit === 'PERMANENT' ? undefined : Number(v.amount);
      const result = await batchExtendMemberDuration({
        ids: selectedRowKeys.map((k) => Number(k)),
        unit,
        amount,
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
      console.error(e);
      message.error(getErrorMessage(e, '批量加时失败'));
    }
  };

  const handleBatchSubtractOk = async () => {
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
        ids: selectedRowKeys.map((k) => Number(k)),
        unit,
        amount,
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
      console.error(e);
      message.error(getErrorMessage(e, '批量扣时失败'));
    }
  };

  const handleBatchKickWs = async () => {
    if (selectedRowKeys.length === 0) {
      message.warning('请先勾选需要下线的用户');
      return;
    }
    Modal.confirm({
      title: '确认批量下线',
      content: `确定要下线当前勾选的 ${selectedRowKeys.length} 位用户吗？客户端将收到 MEMBER_EXPIRED。`,
      okText: '下线',
      cancelText: '取消',
      okType: 'danger',
      onOk: async () => {
        const result = await batchKickAppUserWs({ ids: selectedRowKeys.map((k) => Number(k)) });
        if (result.code === 200 && result.data) {
          const r = result.data;
          setSelectedRowKeys([]);
          fetchUsers(pagination.current, pagination.pageSize, filters);
          message.success(`批量下线完成：成功 ${r.successCount} 条，失败 ${r.failCount} 条`);
        } else {
          message.error(result.message || '批量下线失败');
        }
      },
    });
  };

  const handleBatchBan = async (ban: boolean) => {
    if (selectedRowKeys.length === 0) {
      message.warning('请先勾选用户');
      return;
    }
    Modal.confirm({
      title: ban ? '确认批量封禁' : '确认批量解禁',
      content: `确定要${ban ? '封禁' : '解禁'}当前勾选的 ${selectedRowKeys.length} 位用户吗？`,
      okText: ban ? '封禁' : '解禁',
      cancelText: '取消',
      okType: 'danger',
      onOk: async () => {
        const result = await batchBanAppUsers({
          ids: selectedRowKeys.map((k) => Number(k)),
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
      },
    });
  };

  const handleBatchDelete = async () => {
    if (selectedRowKeys.length === 0) {
      message.warning('请先勾选需要删除的用户');
      return;
    }
    Modal.confirm({
      title: '确认批量删除',
      content: `确定要删除当前勾选的 ${selectedRowKeys.length} 位用户吗？此操作不可恢复。`,
      okText: '删除',
      cancelText: '取消',
      okType: 'danger',
      onOk: async () => {
        const result = await batchDeleteAppUsers({ ids: selectedRowKeys.map((k) => Number(k)) });
        if (result.code === 200 && result.data) {
          const r = result.data;
          setSelectedRowKeys([]);
          fetchUsers(pagination.current, pagination.pageSize, filters);
          message.success(`批量删除完成：成功 ${r.successCount} 条，失败 ${r.failCount} 条`);
        } else {
          message.error(result.message || '批量删除失败');
        }
      },
    });
  };

  const handleNotExpiredInApp = async (mode: 'ADD' | 'SUBTRACT') => {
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
      const result = await api({ appId, unit, amount });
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
      console.error(e);
      message.error(getErrorMessage(e, '操作失败'));
    }
  };

  const handleBatchActionConfirm = () => {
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

  const handleMemberExpiresOk = async () => {
    try {
      const { expires } = await memberExpForm.validateFields();
      if (!memberExpUser) return;
      if (!expires) {
        message.warning('请选择到期时间，或使用下方「清空会员」');
        return;
      }
      const iso = dayjs(expires).format('YYYY-MM-DDTHH:mm:ss');
      const result = await setMemberExpiresAt(memberExpUser.id, iso);
      if (result.code === 200) {
        message.success('已保存');
        setMemberExpModalVisible(false);
        setMemberExpUser(null);
        fetchUsers(pagination.current, pagination.pageSize, filters);
      } else {
        message.error(result.message || '操作失败');
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleClearMemberExpires = async () => {
    if (!memberExpUser) return;
    Modal.confirm({
      title: '清空会员',
      content: '确定取消该用户的会员到期时间？',
      onOk: async () => {
        const result = await setMemberExpiresAt(memberExpUser.id, null);
        if (result.code === 200) {
          message.success('已清空');
          setMemberExpModalVisible(false);
          setMemberExpUser(null);
          memberExpForm.resetFields();
          fetchUsers(pagination.current, pagination.pageSize, filters);
        } else {
          message.error(result.message || '操作失败');
        }
      },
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
      title: '确认解绑',
      content: `确定要解绑设备 "${deviceId}" 吗？此操作不可恢复。`,
      okText: '确定',
      cancelText: '取消',
      okType: 'danger',
      onOk: async () => {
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
          message.error('解绑失败');
          console.error('解绑失败:', error);
        }
      },
    });
  };

  const handleKickWs = (userId: number, username: string) => {
    Modal.confirm({
      title: '确认下线',
      content: `确定要强制下线用户 "${username}" 吗？客户端将收到 MEMBER_EXPIRED。`,
      okText: '下线',
      cancelText: '取消',
      okType: 'danger',
      onOk: async () => {
        try {
          const result = await kickAppUserWs(userId);
          if (result.code === 200) {
            message.success('已下线');
            fetchUsers(pagination.current, pagination.pageSize, filters);
          } else {
            message.error(result.message || '下线失败');
          }
        } catch (error) {
          message.error('下线失败');
          console.error('下线失败:', error);
        }
      },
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
          setExtendUserId(record.id);
          extendForm.setFieldsValue({ days: 30 });
          setExtendModalVisible(true);
        },
      },
      {
        key: 'set-member-expires',
        icon: <CrownOutlined />,
        label: '设置会员到期',
        onClick: () => {
          setMemberExpUser(record);
          memberExpForm.setFieldsValue({
            expires: record.memberExpiresAt ? dayjs(record.memberExpiresAt) : undefined,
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
        onClick: () => handleOpenPasswordModal(record.id),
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

  // 表格列定义
  const columns = [
    {
      title: '用户名',
      dataIndex: 'username',
      key: 'username',
      width: 180,
      render: (_: string, record: AppUser) => {
        const avatarUrl = getUserAvatar(record);
        const initial = getUserInitial(record);
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{
              width: 28,
              height: 28,
              borderRadius: '50%',
              background: avatarUrl ? 'transparent' : '#1890ff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fff',
              fontSize: 12,
              fontWeight: 500,
              flexShrink: 0,
              overflow: 'hidden',
            }}>
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={record.username}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  onError={(e) => {
                    (e.target as HTMLImageElement).style.display = 'none';
                    (e.target as HTMLImageElement).parentElement!.innerHTML = initial;
                  }}
                />
              ) : (
                initial
              )}
            </div>
            <Text
              strong
              copyable={{ text: record.username, tooltips: ['复制用户名', '已复制'] }}
              ellipsis={{ tooltip: record.username }}
              style={{ display: 'block', maxWidth: 110 }}
            >
              {record.username}
            </Text>
          </div>
        );
      },
    },
    {
      title: '昵称',
      dataIndex: 'nickname',
      key: 'nickname',
      width: 120,
      render: (text: string) => text || '-',
    },
    {
      title: '邮箱',
      dataIndex: 'email',
      key: 'email',
      width: 200,
      render: (text: string) => text || '-',
    },
    {
      title: '手机号',
      dataIndex: 'phone',
      key: 'phone',
      width: 130,
      render: (text: string) => text || '-',
    },
    {
      title: '所属应用',
      dataIndex: 'appName',
      key: 'appName',
      width: 150,
      render: (text: string) => <Tag color="blue">{text || '-'}</Tag>,
    },
    {
      title: '创建来源',
      key: 'creatorType',
      width: 200,
      render: (_: unknown, record: AppUser) => {
        if (record.creatorType === 'AGENT') {
          return <Text>{record.agentDisplayName || '-'}</Text>;
        }
        return <Tag color="blue">自己创建</Tag>;
      },
    },
    {
      title: '绑定设备',
      dataIndex: 'bindingCount',
      key: 'bindingCount',
      width: 100,
      align: 'center' as const,
      render: (count: number, record: AppUser) => (
        <Button
          type="link"
          size="small"
          onClick={() => handleOpenBindingsModal(record.id, record.username)}
          style={{ padding: 0 }}
        >
          <Tag color={count > 0 ? 'green' : 'default'}>{count || 0}</Tag>
        </Button>
      ),
    },
    {
      title: '封禁',
      key: 'banStatus',
      width: 88,
      align: 'center' as const,
      render: (_: unknown, record: AppUser) =>
        record.isBanned ? (
          <Tag color="red">已封禁</Tag>
        ) : (
          <Tag color="default">正常</Tag>
        ),
    },
    {
      title: '会员',
      key: 'member',
      width: 156,
      render: (_: unknown, record: AppUser) => {
        const active = record.memberActive;
        const exp = record.memberExpiresAt;
        return (
          <div style={{ minWidth: 0, lineHeight: 1.45 }}>
            <Tag color={active ? 'gold' : exp ? 'default' : 'blue'} style={{ marginInlineEnd: 0 }}>
              {active ? '会员有效' : exp ? '已过期' : '未开通'}
            </Tag>
            {exp ? (
              <div style={{ marginTop: 6 }}>
                <Text type="secondary" style={{ fontSize: 12, display: 'block', whiteSpace: 'nowrap' }}>
                  到期 {dayjs(exp).format('YYYY-MM-DD HH:mm')}
                </Text>
              </div>
            ) : null}
          </div>
        );
      },
    },
    {
      title: '试用',
      key: 'trial',
      width: 156,
      render: (_: unknown, record: AppUser) => {
        const applied = !!record.trialApplied;
        const active = !!record.trialActive;
        const exp = record.trialExpiresAt;
        return (
          <div style={{ minWidth: 0, lineHeight: 1.45 }}>
            <Tag color={!applied ? 'default' : active ? 'success' : 'warning'} style={{ marginInlineEnd: 0 }}>
              {!applied ? '未申请' : active ? '试用有效' : '已过期'}
            </Tag>
            {exp ? (
              <div style={{ marginTop: 6 }}>
                <Text type="secondary" style={{ fontSize: 12, display: 'block', whiteSpace: 'nowrap' }}>
                  到期 {dayjs(exp).format('YYYY-MM-DD HH:mm')}
                </Text>
              </div>
            ) : null}
          </div>
        );
      },
    },
    {
      title: '在线状态',
      dataIndex: 'online',
      key: 'online',
      width: 120,
      align: 'center' as const,
      render: (online: boolean | undefined, record: AppUser) => (
        <Space direction="vertical" size={0} style={{ fontSize: 11 }}>
          <Tooltip title="WS 为实时连接；HTTP 为最近 5 分钟成功登录，不累计在线时长">
            <Tag color={(online ?? record.wsOnline) ? 'success' : 'default'}>
              {record.wsOnline ? 'WS 在线' : record.httpOnline ? 'HTTP 近期在线' : '离线'}
            </Tag>
          </Tooltip>
          {record.wsOnline && record.wsSessionCount != null && record.wsSessionCount > 1 ? (
            <Text type="secondary">{record.wsSessionCount} 会话</Text>
          ) : null}
        </Space>
      ),
    },
    {
      title: 'WS 在线时长',
      dataIndex: 'wsOnlineSeconds',
      key: 'wsOnlineSeconds',
      width: 140,
      align: 'center' as const,
      render: (_: unknown, record: AppUser) => (
        <Space direction="vertical" size={0} style={{ fontSize: 11 }}>
          <Text style={{ fontSize: 12 }}>
            {record.wsOnline ? formatOnlineSeconds(record.wsOnlineSeconds) : '-'}
          </Text>
          <Text type="secondary" style={{ fontSize: 11 }}>
            今日 {formatOnlineSeconds(record.wsTodayOnlineSeconds)}
          </Text>
        </Space>
      ),
    },
    {
      title: '登录次数',
      dataIndex: 'loginCount',
      key: 'loginCount',
      width: 100,
      align: 'center' as const,
      render: (count: number) => <Text>{count || 0}</Text>,
    },
    {
      title: '最后登录',
      dataIndex: 'lastLoginAt',
      key: 'lastLoginAt',
      width: 160,
      render: (text: string) => (
        text ? (
          <Text style={{ fontSize: 12 }}>
            {new Date(text).toLocaleString('zh-CN', {
              year: 'numeric',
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
      title: '最后登录IP',
      dataIndex: 'lastLoginIp',
      key: 'lastLoginIp',
      width: 200,
      render: (ip: string) =>
        ip ? (
          <Popover
            trigger="click"
            placement="topLeft"
            content={
              <div style={{ maxWidth: 420 }}>
                <Text
                  copyable={{ text: ip, tooltips: ['复制IP', '已复制'] }}
                  style={{ fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace', fontSize: 12 }}
                >
                  {ip}
                </Text>
              </div>
            }
          >
            <Text
              copyable={{ text: ip, tooltips: ['复制IP', '已复制'] }}
              ellipsis={{ tooltip: '点击查看完整IP' }}
              style={{
                display: 'block',
                maxWidth: '100%',
                fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
                fontSize: 12,
                cursor: 'pointer',
              }}
            >
              {ip}
            </Text>
          </Popover>
        ) : (
          '-'
        ),
    },
    {
      title: 'IP区域',
      dataIndex: 'lastLoginIpRegion',
      key: 'lastLoginIpRegion',
      width: 170,
      ellipsis: true as const,
      render: (text: string) => text || '-',
    },
    {
      title: '最后登录设备',
      dataIndex: 'lastDeviceId',
      key: 'lastDeviceId',
      width: 200,
      ellipsis: true,
      render: (id: string) =>
        id ? (
          <Popover
            trigger="click"
            placement="topLeft"
            content={
              <div style={{ maxWidth: 520 }}>
                <Text
                  copyable={{ text: id, tooltips: ['复制设备 ID', '已复制'] }}
                  style={{ fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace', fontSize: 12 }}
                >
                  {id}
                </Text>
              </div>
            }
          >
            <Text
              copyable={{ text: id, tooltips: ['复制设备 ID', '已复制'] }}
              ellipsis={{ tooltip: '点击查看完整设备 ID' }}
              style={{
                display: 'block',
                maxWidth: '100%',
                fontSize: 12,
                fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
                lineHeight: 1.45,
                cursor: 'pointer',
              }}
            >
              {id}
            </Text>
          </Popover>
        ) : (
          '-'
        ),
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 160,
      render: (text: string) => (
        <Text style={{ fontSize: 12 }}>
          {new Date(text).toLocaleString('zh-CN', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit'
          })}
        </Text>
      ),
    },
    {
      title: '操作',
      key: 'action',
      width: 80,
      fixed: 'right' as const,
      render: (_: unknown, record: AppUser) => (
        <Dropdown menu={getActionMenu(record)} trigger={['click']}>
          <Button type="text" icon={<MoreOutlined />} />
        </Dropdown>
      ),
    },
  ];

  const MOBILE_VISIBLE_KEYS = ['username', 'member', 'online', 'action'];
  const displayColumns = isMobile
    ? columns.filter((c) => MOBILE_VISIBLE_KEYS.includes(c.key as string))
    : columns;

  const mobileUserCard = (record: AppUser) => {
    const avatarUrl = getUserAvatar(record);
    const initial = getUserInitial(record);

    // 状态颜色
    const statusColor = record.isBanned ? '#ff4d4f' : (record.online ?? record.wsOnline) ? '#52c41a' : '#d9d9d9';

    return (
      <div
        key={record.id}
        className="appuser-mobile-card"
        style={{ borderLeft: `3px solid ${statusColor}` }}
      >
        <Checkbox aria-label={`选择用户 ${record.username}`} checked={selectedRowKeys.includes(record.id)}
          onChange={event => setSelectedRowKeys(keys => event.target.checked ? [...keys, record.id] : keys.filter(key => key !== record.id))}
          style={{ marginBottom: 10 }}>选择</Checkbox>
        {/* Row 1: Avatar + Name + Tags + Menu */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="appuser-mobile-avatar" style={{
            background: avatarUrl ? 'transparent' : '#1890ff',
          }}>
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={record.username}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                onError={(e) => {
                  (e.target as HTMLImageElement).style.display = 'none';
                  (e.target as HTMLImageElement).parentElement!.innerHTML = initial;
                }}
              />
            ) : (
              initial
            )}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Text strong ellipsis style={{ fontSize: 14, maxWidth: 120 }}>{record.username}</Text>
              {record.isBanned && <Tag color="red" className="appuser-mobile-tag">封禁</Tag>}
              {(record.online ?? record.wsOnline) && <Tag color="success" className="appuser-mobile-tag">{record.wsOnline ? 'WS 在线' : 'HTTP 近期在线'}</Tag>}
              {record.appName && <Tag color="blue" className="appuser-mobile-tag">{record.appName}</Tag>}
            </div>
          </div>
          <Dropdown menu={getActionMenu(record)} trigger={['click']}>
            <Button type="text" size="small" icon={<MoreOutlined />} style={{ flexShrink: 0, width: 32, height: 32 }} />
          </Dropdown>
        </div>

        {/* Row 2: Meta info */}
        <div className="appuser-mobile-meta">
          {record.nickname && <span>{record.nickname}</span>}
          {record.memberExpiresAt && (
            <span className={record.memberActive ? 'appuser-meta-active' : 'appuser-meta-expired'}>
              会员{record.memberActive ? '有效' : '已过期'} {dayjs(record.memberExpiresAt).format('MM/DD')}
            </span>
          )}
          {record.bindingCount != null && record.bindingCount > 0 && <span>绑定 {record.bindingCount} 台</span>}
          {record.loginCount > 0 && <span>登录 {record.loginCount} 次</span>}
        </div>
      </div>
    );
  };

  return (
    <Card style={isMobile ? { padding: 0 } : undefined} styles={isMobile ? { body: { padding: 12 } } : undefined}>
      <Space direction="vertical" size={isMobile ? 'middle' : 'large'} style={{ width: '100%' }}>
        {/* 标题和操作栏 */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: isMobile ? 12 : 16,
        }}>
          <Title level={isMobile ? 5 : 4} style={{ margin: 0, whiteSpace: 'nowrap' }}>终端用户管理</Title>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <Button
              size={isMobile ? 'small' : 'middle'}
              icon={<ReloadOutlined />}
              onClick={() => fetchUsers(pagination.current, pagination.pageSize, filters)}
             
            >
              刷新
            </Button>
            <Button
              type="primary"
              size={isMobile ? 'small' : 'middle'}
              icon={<PlusOutlined />}
              onClick={() => handleOpenModal()}
             
            >
              创建
            </Button>
          </div>
        </div>

        {/* 主搜索（用户名）+ 高级筛选 */}
        <div style={isMobile ? { display: 'flex', gap: 8, alignItems: 'center' } : undefined}>
          {isMobile ? (
            <>
              <Input
                size="small"
                placeholder="搜索用户名"
                allowClear
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                onPressEnter={() => applyUsernameSearch()}
                style={{ flex: 1, minWidth: 0 }}
              />
              <Button type="primary" onClick={() => applyUsernameSearch()} style={{ flexShrink: 0 }}>搜索</Button>
              <Badge count={activeAdvancedFilterCount} size="small" offset={[-2, 2]}>
                <Button icon={<FilterOutlined />} style={{ flexShrink: 0 }} onClick={() => { setFilterPopoverOpen(true); syncListFilterFormFromFilters(); }}>筛选</Button>
              </Badge>
              <M5BottomSheet open={filterPopoverOpen} onClose={() => setFilterPopoverOpen(false)} title="筛选条件" footer={<><Button onClick={handleAdvancedFilterReset} style={{ flex: 1, height: 44, borderRadius: 10 }}>重置</Button><Button type="primary" onClick={() => { void handleAdvancedFilterQuery(); setFilterPopoverOpen(false); }} style={{ flex: 2, height: 44, borderRadius: 10 }}>查询</Button></>}>
                <Form form={listFilterForm} layout="vertical" style={{ marginBottom: 0 }}>
                  <Row gutter={12}>
                    <Col span={12}>
                      <Form.Item label="应用" name="appId">
                        <Select allowClear placeholder="选择应用" options={applications.map((app) => ({ label: app.appName, value: app.id }))} />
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
                        <Select allowClear placeholder="选择状态" options={[{ label: '已封禁', value: true }, { label: '正常', value: false }]} />
                      </Form.Item>
                    </Col>
                    <Col span={12}>
                      <Form.Item label="会员状态" name="expiresFilter">
                        <Select allowClear placeholder="到期状态" options={[{ label: '未到期', value: 'not_expired' }, { label: '已到期', value: 'expired' }, { label: '永久', value: 'permanent' }]} />
                      </Form.Item>
                    </Col>
                    <Col span={12}>
                      <Form.Item label="在线状态" name="online">
                        <Select allowClear placeholder="在线状态" options={[{ label: '在线', value: true }, { label: '离线', value: false }]} />
                      </Form.Item>
                    </Col>
                  </Row>
                </Form>
              </M5BottomSheet>
            </>
          ) : (
            <Space size={12}>
              <Space.Compact style={{ width: 360, maxWidth: 'calc(100vw - 120px)' }}>
                <Input placeholder="搜索用户名" allowClear value={usernameInput} onChange={(e) => setUsernameInput(e.target.value)} onPressEnter={() => applyUsernameSearch()} style={{ minWidth: 0 }} />
                <Button type="primary" onClick={() => applyUsernameSearch()}>搜索</Button>
              </Space.Compact>
              <Popover
                trigger="click"
                placement="bottomLeft"
                open={filterPopoverOpen}
                onOpenChange={(open) => { setFilterPopoverOpen(open); if (open) syncListFilterFormFromFilters(); }}
                content={
                  <div style={{ width: 420, maxWidth: '90vw' }}>
                    <Form form={listFilterForm} layout="vertical" style={{ marginBottom: 0 }}>
                      <Row gutter={16}>
                        <Col span={12}>
                          <Form.Item label="应用" name="appId">
                            <Select allowClear placeholder="选择应用" options={applications.map((app) => ({ label: app.appName, value: app.id }))} />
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
                            <Select allowClear placeholder="选择状态" options={[{ label: '已封禁', value: true }, { label: '正常', value: false }]} />
                          </Form.Item>
                        </Col>
                        <Col span={12}>
                          <Form.Item label="会员状态" name="expiresFilter">
                            <Select allowClear placeholder="到期状态" options={[{ label: '未到期', value: 'not_expired' }, { label: '已到期', value: 'expired' }, { label: '永久', value: 'permanent' }]} />
                          </Form.Item>
                        </Col>
                        <Col span={12}>
                          <Form.Item label="在线状态" name="online">
                            <Select allowClear placeholder="在线状态" options={[{ label: '在线', value: true }, { label: '离线', value: false }]} />
                          </Form.Item>
                        </Col>
                      </Row>
                      <Row justify="end" gutter={8} style={{ marginTop: 8 }}>
                        <Col><Button onClick={handleAdvancedFilterReset}>重置</Button></Col>
                        <Col><Button type="primary" onClick={() => void handleAdvancedFilterQuery()}>查询</Button></Col>
                      </Row>
                    </Form>
                  </div>
                }
              >
                <Badge count={activeAdvancedFilterCount} size="small" offset={[-2, 2]}>
                  <Button icon={<FilterOutlined />}>筛选</Button>
                </Badge>
              </Popover>
            </Space>
          )}
        </div>

        <Space wrap>
          <Checkbox aria-label="全选本页" disabled={!users.length || loading}
            checked={users.length > 0 && users.every(user => selectedRowKeys.includes(user.id))}
            indeterminate={users.some(user => selectedRowKeys.includes(user.id)) && !users.every(user => selectedRowKeys.includes(user.id))}
            onChange={event => setSelectedRowKeys(keys => event.target.checked
              ? Array.from(new Set([...keys, ...users.map(user => user.id)]))
              : keys.filter(key => !users.some(user => user.id === key)))}>全选本页</Checkbox>
          {selectedRowKeys.length > 0 && <Button type="link" onClick={() => setSelectedRowKeys([])}>清空选择</Button>}
        </Space>
        {/* 用户列表 */}
        {isMobile ? (
          <div className="appuser-mobile-list">
            {loading ? (
              <div style={{ padding: 40, textAlign: 'center', color: '#999' }}>加载中...</div>
            ) : users.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: '#999' }}>暂无数据</div>
            ) : (
              users.map(mobileUserCard)
            )}
          </div>
        ) : (
          <Table
            columns={displayColumns}
            dataSource={users}
            rowKey="id"
            loading={loading}
            rowSelection={{
              selectedRowKeys,
              onChange: setSelectedRowKeys,
              preserveSelectedRowKeys: true,
            }}
            pagination={false}
            scroll={{ x: 1920 }}
            size="middle"
          />
        )}
        {/* 批量操作栏 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 6 : 12, marginBottom: 12, flexWrap: 'nowrap' }}>
          {isMobile ? (
            <Dropdown
              menu={{
                items: batchActionOptions.map(opt => ({ key: opt.value, label: opt.label, onClick: () => setSelectedBatchAction(opt.value) })),
              }}
              trigger={['click']}
            >
              <Button size="small" icon={<ClockCircleOutlined />}>批量操作</Button>
            </Dropdown>
          ) : (
            <Select
              placeholder="批量操作"
              allowClear
              style={{ width: 260 }}
              size="middle"
              value={selectedBatchAction}
              onChange={(value) => setSelectedBatchAction(value)}
              options={batchActionOptions}
            />
          )}
          <Button
            size={isMobile ? 'small' : 'middle'}
            icon={<ClockCircleOutlined />}
            disabled={!selectedBatchAction || (selectedRowKeys.length === 0 && !String(selectedBatchAction).startsWith('app-not-expired'))}
            onClick={handleBatchActionConfirm}
            style={{ flexShrink: 0 }}
          >
            确定
          </Button>
          <Text type="secondary" style={{ fontSize: isMobile ? 11 : 14, whiteSpace: 'nowrap' }}>已选 {selectedRowKeys.length} 条</Text>
        </div>
        {/* 分页 */}
        <div style={{ display: 'flex', justifyContent: isMobile ? 'center' : 'flex-end', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          {isMobile && <Select aria-label="每页条数" value={pagination.pageSize} options={[10, 20, 50, 100].map(value => ({ value, label: `${value} 条/页` }))} onChange={size => { void fetchUsers(1, size, filters); }} />}
          <Pagination
            {...pagination}
            size={isMobile ? 'small' : 'default'}
            showSizeChanger={!isMobile}
            pageSizeOptions={['10', '20', '50', '100']}
            showQuickJumper={false}
            simple={isMobile}
            showTotal={isMobile ? undefined : (total) => `共 ${total} 条`}
            onChange={(page, pageSize) => {
              fetchUsers(pageSize !== pagination.pageSize ? 1 : page, pageSize, filters);
            }}
          />
        </div>
      </Space>


      {/* 创建/编辑弹窗 */}
      {isMobile ? (
        <M5BottomSheet
          open={modalVisible}
          onClose={() => setModalVisible(false)}
          title={editingUser ? '编辑用户' : '创建用户'}
          footer={<>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={() => setModalVisible(false)}>取消</Button>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} type="primary" onClick={handleSubmit}>确定</Button>
          </>}
        >
          <Form
            form={form}
            layout="vertical"
            style={{ marginTop: 20 }}
          >
            <Row gutter={16}>
              <Col span={12}>
                <Form.Item
                  label="所属应用"
                  name="appId"
                  rules={[{ required: true, message: '请选择应用' }]}
                >
                  <Select placeholder="选择应用" disabled={!!editingUser}>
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
                    { min: 3, max: 20, message: '用户名长度为3-20位' },
                  ]}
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
                  { min: 6, message: '密码至少6位' }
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
          onCancel={() => setModalVisible(false)}
          width={600}
          okText="确定"
          cancelText="取消"
        >
          <Form
            form={form}
            layout="vertical"
            style={{ marginTop: 20 }}
          >
            <Row gutter={16}>
              <Col span={12}>
                <Form.Item
                  label="所属应用"
                  name="appId"
                  rules={[{ required: true, message: '请选择应用' }]}
                >
                  <Select placeholder="选择应用" disabled={!!editingUser}>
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
                    { min: 3, max: 20, message: '用户名长度为3-20位' },
                  ]}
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
                  { min: 6, message: '密码至少6位' }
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
          onClose={() => {
            setExtendModalVisible(false);
            setExtendUserId(null);
          }}
          title="延长会员"
          footer={<>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={() => {
              setExtendModalVisible(false);
              setExtendUserId(null);
            }}>取消</Button>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} type="primary" onClick={handleExtendMemberOk}>确定</Button>
          </>}
        >
          <Form form={extendForm} layout="vertical" style={{ marginTop: 16 }}>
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
                    ]}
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
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 30" />
                </Form.Item>
              </Col>
            </Row>
            <Text type="secondary" style={{ fontSize: 12 }}>
              在「当前时间」与「原到期时间」中较晚的时间点上累加；未开通则从当前时间起算。
            </Text>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="延长会员"
          open={extendModalVisible}
          onOk={handleExtendMemberOk}
          onCancel={() => {
            setExtendModalVisible(false);
            setExtendUserId(null);
          }}
          okText="确定"
          cancelText="取消"
          width={520}
        >
          <Form form={extendForm} layout="vertical" style={{ marginTop: 16 }}>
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
                    ]}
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
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 30" />
                </Form.Item>
              </Col>
            </Row>
            <Text type="secondary" style={{ fontSize: 12 }}>
              在「当前时间」与「原到期时间」中较晚的时间点上累加；未开通则从当前时间起算。
            </Text>
          </Form>
        </Modal>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={batchExtendVisible}
          onClose={() => setBatchExtendVisible(false)}
          title="批量加时"
          footer={<>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={() => setBatchExtendVisible(false)}>取消</Button>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} type="primary" onClick={handleBatchExtendOk}>确定加时</Button>
          </>}
        >
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 位用户延长会员到期时间（按单位累加）。
          </Text>
          <Form form={batchExtendForm} layout="vertical">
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
                    ]}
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
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 30" />
                </Form.Item>
              </Col>
            </Row>
            <Text type="secondary" style={{ fontSize: 12 }}>
              在「当前时间」与「原到期时间」中较晚的时间点上累加；未开通则从当前时间起算。
            </Text>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="批量加时"
          open={batchExtendVisible}
          onOk={handleBatchExtendOk}
          onCancel={() => setBatchExtendVisible(false)}
          okText="确定加时"
          cancelText="取消"
          width={520}
        >
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 位用户延长会员到期时间（按单位累加）。
          </Text>
          <Form form={batchExtendForm} layout="vertical">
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
                    ]}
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
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 30" />
                </Form.Item>
              </Col>
            </Row>
            <Text type="secondary" style={{ fontSize: 12 }}>
              在「当前时间」与「原到期时间」中较晚的时间点上累加；未开通则从当前时间起算。
            </Text>
          </Form>
        </Modal>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={batchSubtractVisible}
          onClose={() => setBatchSubtractVisible(false)}
          title="批量扣时"
          footer={<>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={() => setBatchSubtractVisible(false)}>取消</Button>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} type="primary" onClick={handleBatchSubtractOk}>确定扣时</Button>
          </>}
        >
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 位用户扣减会员到期时间（按单位扣减）。
          </Text>
          <Form form={batchSubtractForm} layout="vertical">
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
                    ]}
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
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 1" />
                </Form.Item>
              </Col>
            </Row>
            <Text type="secondary" style={{ fontSize: 12 }}>
              直接从当前到期时间上扣减；未开通会员会计入失败明细。
            </Text>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="批量扣时"
          open={batchSubtractVisible}
          onOk={handleBatchSubtractOk}
          onCancel={() => setBatchSubtractVisible(false)}
          okText="确定扣时"
          cancelText="取消"
          width={520}
        >
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 位用户扣减会员到期时间（按单位扣减）。
          </Text>
          <Form form={batchSubtractForm} layout="vertical">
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
                    ]}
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
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 1" />
                </Form.Item>
              </Col>
            </Row>
            <Text type="secondary" style={{ fontSize: 12 }}>
              直接从当前到期时间上扣减；未开通会员会计入失败明细。
            </Text>
          </Form>
        </Modal>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={notExpiredAddVisible}
          onClose={() => setNotExpiredAddVisible(false)}
          title="未到期批量加时（按应用）"
          footer={<>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={() => setNotExpiredAddVisible(false)}>取消</Button>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} type="primary" onClick={() => handleNotExpiredInApp('ADD')}>确定</Button>
          </>}
        >
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            将筛选所选应用下所有「未到期会员（memberExpiresAt &gt; 当前时间）」的用户并批量加时。
          </Text>
          <Form form={notExpiredForm} layout="vertical">
            <Form.Item
              label="应用"
              name="appId"
              rules={[{ required: true, message: '请选择应用' }]}
            >
              <Select
                showSearch
                optionFilterProp="label"
                placeholder="选择应用"
                options={applications.map((app) => ({ label: app.appName, value: app.id }))}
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
                    ]}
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
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 30" />
                </Form.Item>
              </Col>
            </Row>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="未到期批量加时（按应用）"
          open={notExpiredAddVisible}
          onOk={() => handleNotExpiredInApp('ADD')}
          onCancel={() => setNotExpiredAddVisible(false)}
          okText="确定"
          cancelText="取消"
          width={560}
        >
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            将筛选所选应用下所有「未到期会员（memberExpiresAt &gt; 当前时间）」的用户并批量加时。
          </Text>
          <Form form={notExpiredForm} layout="vertical">
            <Form.Item
              label="应用"
              name="appId"
              rules={[{ required: true, message: '请选择应用' }]}
            >
              <Select
                showSearch
                optionFilterProp="label"
                placeholder="选择应用"
                options={applications.map((app) => ({ label: app.appName, value: app.id }))}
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
                    ]}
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
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 30" />
                </Form.Item>
              </Col>
            </Row>
          </Form>
        </Modal>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={notExpiredSubtractVisible}
          onClose={() => setNotExpiredSubtractVisible(false)}
          title="未到期批量扣时（按应用）"
          footer={<>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={() => setNotExpiredSubtractVisible(false)}>取消</Button>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} type="primary" onClick={() => handleNotExpiredInApp('SUBTRACT')}>确定</Button>
          </>}
        >
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            将筛选所选应用下所有「未到期会员（memberExpiresAt &gt; 当前时间）」的用户并批量扣时。
          </Text>
          <Form form={notExpiredForm} layout="vertical">
            <Form.Item
              label="应用"
              name="appId"
              rules={[{ required: true, message: '请选择应用' }]}
            >
              <Select
                showSearch
                optionFilterProp="label"
                placeholder="选择应用"
                options={applications.map((app) => ({ label: app.appName, value: app.id }))}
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
                    ]}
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
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 1" />
                </Form.Item>
              </Col>
            </Row>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="未到期批量扣时（按应用）"
          open={notExpiredSubtractVisible}
          onOk={() => handleNotExpiredInApp('SUBTRACT')}
          onCancel={() => setNotExpiredSubtractVisible(false)}
          okText="确定"
          cancelText="取消"
          width={560}
        >
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            将筛选所选应用下所有「未到期会员（memberExpiresAt &gt; 当前时间）」的用户并批量扣时。
          </Text>
          <Form form={notExpiredForm} layout="vertical">
            <Form.Item
              label="应用"
              name="appId"
              rules={[{ required: true, message: '请选择应用' }]}
            >
              <Select
                showSearch
                optionFilterProp="label"
                placeholder="选择应用"
                options={applications.map((app) => ({ label: app.appName, value: app.id }))}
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
                    ]}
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
                  <InputNumber min={1} max={36500} style={{ width: '100%' }} placeholder="如 1" />
                </Form.Item>
              </Col>
            </Row>
          </Form>
        </Modal>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={memberExpModalVisible}
          onClose={() => {
            setMemberExpModalVisible(false);
            setMemberExpUser(null);
          }}
          title="设置会员到期"
          footer={<>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} danger onClick={handleClearMemberExpires}>清空会员</Button>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={() => { setMemberExpModalVisible(false); setMemberExpUser(null); }}>取消</Button>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} type="primary" onClick={handleMemberExpiresOk}>保存</Button>
          </>}
        >
          <Form form={memberExpForm} layout="vertical" style={{ marginTop: 16 }}>
            <Form.Item label="到期时间" name="expires">
              <DatePicker
                showTime
                style={{ width: '100%' }}
                format="YYYY-MM-DD HH:mm:ss"
                placeholder="选择日期时间"
              />
            </Form.Item>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="设置会员到期"
          open={memberExpModalVisible}
          onOk={handleMemberExpiresOk}
          onCancel={() => {
            setMemberExpModalVisible(false);
            setMemberExpUser(null);
          }}
          footer={[
            <Button key="clear" danger onClick={handleClearMemberExpires}>
              清空会员
            </Button>,
            <Button key="cancel" onClick={() => { setMemberExpModalVisible(false); setMemberExpUser(null); }}>
              取消
            </Button>,
            <Button key="ok" type="primary" onClick={handleMemberExpiresOk}>
              保存
            </Button>,
          ]}
          width={520}
        >
          <Form form={memberExpForm} layout="vertical" style={{ marginTop: 16 }}>
            <Form.Item label="到期时间" name="expires">
              <DatePicker
                showTime
                style={{ width: '100%' }}
                format="YYYY-MM-DD HH:mm:ss"
                placeholder="选择日期时间"
              />
            </Form.Item>
          </Form>
        </Modal>
      )}

      {/* 重置密码弹窗 */}
      {isMobile ? (
        <M5BottomSheet
          open={passwordModalVisible}
          onClose={() => {
            setPasswordModalVisible(false);
            setResetUserId(null);
          }}
          title="重置密码"
          footer={<>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} onClick={() => {
              setPasswordModalVisible(false);
              setResetUserId(null);
            }}>取消</Button>
            <Button style={{ flex: 1, height: 44, borderRadius: 10 }} type="primary" onClick={handleResetPassword}>确定</Button>
          </>}
        >
          <Form
            form={passwordForm}
            layout="vertical"
            style={{ marginTop: 20 }}
          >
            <Form.Item
              label="新密码"
              name="newPassword"
              rules={[
                { required: true, message: '请输入新密码' },
                { min: 6, message: '密码至少6位' }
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
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="重置密码"
          open={passwordModalVisible}
          onOk={handleResetPassword}
          onCancel={() => {
            setPasswordModalVisible(false);
            setResetUserId(null);
          }}
          okText="确定"
          cancelText="取消"
          width={520}
        >
          <Form
            form={passwordForm}
            layout="vertical"
            style={{ marginTop: 20 }}
          >
            <Form.Item
              label="新密码"
              name="newPassword"
              rules={[
                { required: true, message: '请输入新密码' },
                { min: 6, message: '密码至少6位' }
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
          </Form>
        </Modal>
      )}

      {/* 用户绑定设备列表弹窗 */}
      <Modal
        title="用户绑定设备列表"
        open={bindingsModalVisible}
        onCancel={() => {
          setBindingsModalVisible(false);
          setSelectedUserId(null);
          setSelectedUsername('');
          setUserBindings([]);
        }}
        footer={[
          <Button key="close" onClick={() => {
            setBindingsModalVisible(false);
            setSelectedUserId(null);
            setSelectedUsername('');
            setUserBindings([]);
          }}>
            关闭
          </Button>
        ]}
        width={1000}
      >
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
                      }
                    >
                      解封
                    </Button>
                  )}
                  {record.status !== 4 && !record.isBanned && (
                    <Button
                      type="link"
                      size="small"
                      danger
                      onClick={() => selectedUserId && handleUnbindDevice(selectedUserId, record.id, record.deviceId)}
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
    </Card>
  );
};

export default AppUserManagementContent;
