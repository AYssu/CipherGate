import React, { useState, useEffect, useRef } from 'react';
import {
  Card,
  Alert,
  Spin,
  Typography,
  Space,
  Button,
  Table,
  Tag,
  Modal,
  Form,
  Input,
  message,
  Popconfirm,
  Tree,
  Checkbox,
  Grid,
  Dropdown,
  type TreeDataNode,
} from 'antd';
import M5BottomSheet from './M5BottomSheet';
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  ReloadOutlined,
  ApiOutlined,
  MenuOutlined,
  SafetyOutlined,
  MoreOutlined,
} from '@ant-design/icons';
import { roleApi } from '../services';
import { MenuService } from '../services';
import { permissionApi } from '../services';
import type { Role, Permission } from '../services';
import type { Menu } from '../services/menuService';

const { Title, Text } = Typography;

const RoleManagementContent: React.FC = () => {
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;
  const [roles, setRoles] = useState<Role[]>([]);
  const [loading, setLoading] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [menuModalVisible, setMenuModalVisible] = useState(false);
  const [permissionModalVisible, setPermissionModalVisible] = useState(false);
  const [editingRole, setEditingRole] = useState<Role | null>(null);
  const [currentRole, setCurrentRole] = useState<Role | null>(null);
  const [allMenus, setAllMenus] = useState<Menu[]>([]);
  const [allPermissions, setAllPermissions] = useState<Permission[]>([]);
  const [roleMenuIds, setRoleMenuIds] = useState<number[]>([]);
  const [rolePermissionIds, setRolePermissionIds] = useState<number[]>([]);
  const [form] = Form.useForm<Omit<Role, 'id'>>();
  const [assignmentLoading, setAssignmentLoading] = useState(false);
  const [assignmentError, setAssignmentError] = useState(false);
  const [assignmentReady, setAssignmentReady] = useState(false);
  const [assignmentSaving, setAssignmentSaving] = useState(false);
  const assignment = useRef<{ generation: number; roleId: number | null; kind: 'menu' | 'api' | null; ready: boolean; saving: boolean }>({
    generation: 0, roleId: null, kind: null, ready: false, saving: false,
  });
  const assignmentDisabled = !assignmentReady || assignmentLoading || assignmentSaving;


  // 获取角色列表
  const fetchRoles = async () => {
    setLoading(true);
    try {
      const result = await roleApi.getRoles();
      setRoles(result.data || []);
    } catch (error) {
      console.error('获取角色列表失败:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRoles();
    return () => {
      assignment.current = { generation: assignment.current.generation + 1, roleId: null, kind: null, ready: false, saving: false };
    };
  }, []);

  // Reload both prerequisites together; failed or stale reads must never enable saving.
  const loadAssignment = async (role: Role, kind: 'menu' | 'api') => {
    if (assignment.current.saving) return;
    const generation = assignment.current.generation + 1;
    assignment.current = { generation, roleId: role.id, kind, ready: false, saving: false };
    setCurrentRole(role);
    setRoleMenuIds([]);
    setRolePermissionIds([]);
    setAssignmentReady(false);
    setAssignmentError(false);
    setAssignmentLoading(true);
    setMenuModalVisible(kind === 'menu');
    setPermissionModalVisible(kind === 'api');
    const isCurrent = () => assignment.current.generation === generation;
    try {
      if (kind === 'menu') {
        const [catalog, selected] = await Promise.all([MenuService.getAllMenus(), roleApi.getRoleMenus(role.id)]);
        if (!Array.isArray(catalog.data) || !Array.isArray(selected.data)) throw new Error('Invalid menu assignment response');
        if (!isCurrent()) return;
        setAllMenus(catalog.data);
        setRoleMenuIds(selected.data);
      } else {
        const [catalog, selected] = await Promise.all([permissionApi.getPermissions(), roleApi.getRolePermissions(role.id)]);
        if (!Array.isArray(catalog.data) || !Array.isArray(selected.data)) throw new Error('Invalid permission assignment response');
        if (!isCurrent()) return;
        setAllPermissions(catalog.data);
        setRolePermissionIds(selected.data);
      }
      assignment.current.ready = true;
      setAssignmentReady(true);
    } catch {
      if (isCurrent()) setAssignmentError(true);
    } finally {
      if (isCurrent()) setAssignmentLoading(false);
    }
  };

  // 角色表格列定义
  const allRoleColumns = [
    {
      title: '角色名称',
      dataIndex: 'roleName',
      key: 'roleName',
    },
    {
      title: '角色编码',
      dataIndex: 'roleCode',
      key: 'roleCode',
      render: (code: string) => (
        <Tag color={code === 'SUPER_ADMIN' ? 'red' : code === 'ADMIN' ? 'blue' : 'green'}>
          {code}
        </Tag>
      ),
    },
    {
      title: '描述',
      dataIndex: 'description',
      key: 'description',
      render: (desc: string) => desc || '-',
    },
    {
      title: '权限数量',
      key: 'permissionCount',
      render: (record: Role) => (
        <Text>{record.permissions?.length || 0} 个权限</Text>
      ),
    },
    {
      title: '操作',
      key: 'actions',
      width: isMobile ? 80 : undefined,
      render: (record: Role) => {
        if (isMobile) {
          return (
            <Dropdown
              menu={{
                items: [
                  { key: 'menu', label: '菜单权限', icon: <MenuOutlined />, onClick: () => handleManageMenus(record) },
                  { key: 'api', label: 'API权限', icon: <ApiOutlined />, onClick: () => handleManagePermissions(record) },
                  { key: 'edit', label: '编辑', icon: <EditOutlined />, onClick: () => handleEditRole(record) },
                  { type: 'divider' },
                  { key: 'delete', label: '删除', icon: <DeleteOutlined />, danger: true, disabled: record.roleCode === 'SUPER_ADMIN', onClick: () => handleDeleteRole(record) },
                ],
              }}
              trigger={['click']}
            >
              <Button type="text" size="small" aria-label={`${record.roleName} 的更多操作`} icon={<MoreOutlined />} />
            </Dropdown>
          );
        }
        return (
          <Space>
            <Button
              type="link"
              icon={<MenuOutlined />}
              onClick={() => handleManageMenus(record)}
            >
              菜单权限
            </Button>
            <Button
              type="link"
              icon={<ApiOutlined />}
              onClick={() => handleManagePermissions(record)}
            >
              API权限
            </Button>
            <Button
              type="link"
              icon={<EditOutlined />}
              onClick={() => handleEditRole(record)}
            >
              编辑
            </Button>
            <Popconfirm
              title="确认删除"
              description={`确定要删除角色 ${record.roleName} 吗？`}
              onConfirm={() => handleDeleteRole(record)}
              okText="确定"
              cancelText="取消"
            >
              <Button
                type="link"
                danger
                icon={<DeleteOutlined />}
                disabled={record.roleCode === 'SUPER_ADMIN'}
              >
                删除
              </Button>
            </Popconfirm>
          </Space>
        );
      },
    },
  ];

  const MOBILE_VISIBLE_KEYS = ['roleName', 'roleCode', 'actions'];
  const roleColumns = isMobile
    ? allRoleColumns.filter((c) => MOBILE_VISIBLE_KEYS.includes(c.key as string) || MOBILE_VISIBLE_KEYS.includes(c.dataIndex as string))
    : allRoleColumns;

  const handleEditRole = (role: Role) => {
    setEditingRole(role);
    form.setFieldsValue({
      roleName: role.roleName,
      roleCode: role.roleCode,
      description: role.description,
    });
    setModalVisible(true);
  };

  const handleDeleteRole = async (role: Role) => {
    try {
      await roleApi.deleteRole(role.id);
      message.success('角色删除成功');
      fetchRoles();
    } catch (error) {
      console.error('删除角色失败:', error);
    }
  };

  const handleModalOk = async () => {
    try {
      const values = await form.validateFields();
      
      if (editingRole) {
        await roleApi.updateRole(editingRole.id, values);
        message.success('角色更新成功');
      } else {
        await roleApi.createRole(values);
        message.success('角色创建成功');
      }
      
      setModalVisible(false);
      setEditingRole(null);
      form.resetFields();
      fetchRoles();
    } catch (error) {
      console.error('操作角色失败:', error);
    }
  };

  const handleModalCancel = () => {
    setModalVisible(false);
    setEditingRole(null);
    form.resetFields();
  };

  const handleCreateRole = () => {
    setEditingRole(null);
    form.resetFields();
    setModalVisible(true);
  };

  const handleManageMenus = (role: Role) => loadAssignment(role, 'menu');
  const handleManagePermissions = (role: Role) => loadAssignment(role, 'api');

  // 将菜单树转换为Tree组件需要的格式
  const convertMenusToTreeData = (menus: Menu[]): TreeDataNode[] => {
    return menus.map(menu => ({
      title: menu.menuName,
      key: menu.id,
      children: menu.children && menu.children.length > 0 
        ? convertMenusToTreeData(menu.children) 
        : undefined
    }));
  };

  const closeAssignment = () => {
    if (assignment.current.saving) return;
    assignment.current = { generation: assignment.current.generation + 1, roleId: null, kind: null, ready: false, saving: false };
    setMenuModalVisible(false);
    setPermissionModalVisible(false);
    setCurrentRole(null);
    setRoleMenuIds([]);
    setRolePermissionIds([]);
    setAssignmentReady(false);
    setAssignmentLoading(false);
    setAssignmentError(false);
    setAssignmentSaving(false);
  };

  const saveAssignment = async (kind: 'menu' | 'api') => {
    const active = assignment.current;
    if (!currentRole || active.roleId !== currentRole.id || active.kind !== kind || !active.ready || active.saving) return;
    // Ref lock closes the interval before React applies the disabled button state.
    active.saving = true;
    setAssignmentSaving(true);
    try {
      if (kind === 'menu') await roleApi.assignMenusToRole(currentRole.id, roleMenuIds);
      else await roleApi.assignPermissionsToRole(currentRole.id, rolePermissionIds);
      if (assignment.current !== active) return;
      message.success(kind === 'menu' ? '菜单权限保存成功' : 'API权限保存成功');
      active.saving = false;
      closeAssignment();
      if (kind === 'api') fetchRoles();
    } catch {
      if (assignment.current === active) message.error('保存失败，已保留当前选择，请重试');
    } finally {
      if (assignment.current === active) {
        active.saving = false;
        setAssignmentSaving(false);
      }
    }
  };
  const handleSaveMenuPermissions = () => saveAssignment('menu');
  const handleSaveApiPermissions = () => saveAssignment('api');
  const handleMenuModalCancel = closeAssignment;
  const handlePermissionModalCancel = closeAssignment;
  const assignmentStatus = assignmentLoading ? (
    <div role="status" style={{ padding: 24, textAlign: 'center' }}><Spin /> 正在加载权限…</div>
  ) : assignmentError ? (
    <Alert type="error" showIcon message="权限加载失败，当前不可修改" action={
      <Button onClick={() => currentRole && assignment.current.kind && loadAssignment(currentRole, assignment.current.kind)}>重新加载</Button>
    } />
  ) : null;

  return (
    <div style={{ padding: 0 }}>
      <Card>
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 16,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <SafetyOutlined style={{ color: '#1677ff', fontSize: isMobile ? 16 : 20 }} />
            <Title level={isMobile ? 5 : 4} style={{ margin: 0, whiteSpace: 'nowrap' }}>角色管理</Title>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <Button icon={<ReloadOutlined />}
              onClick={fetchRoles}
              loading={loading}
              size={isMobile ? 'small' : 'middle'} type="text" aria-label="刷新" title="刷新" />
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={handleCreateRole}
              size={isMobile ? 'small' : 'middle'}
             
            >
              新建角色
            </Button>
          </div>
        </div>

        <Table
          columns={roleColumns}
          dataSource={roles}
          rowKey="id"
          loading={loading}
          pagination={{
            pageSize: 10,
            simple: isMobile,
            showSizeChanger: !isMobile,
            showQuickJumper: !isMobile,
            showTotal: isMobile ? undefined : (total) => `共 ${total} 条记录`,
          }}
          scroll={{ x: isMobile ? 300 : undefined }}
          size={isMobile ? 'small' : 'middle'}
          expandable={{
            expandedRowRender: (record: Role) => (
              <div style={{ padding: 16, background: '#fafafa' }}>
                <Title level={5}>权限列表</Title>
                <Space wrap>
                  {record.permissions?.map(permission => (
                    <Tag key={permission.id} color="blue">
                      {permission.permissionName}
                    </Tag>
                  )) || <Text type="secondary">暂无权限</Text>}
                </Space>
              </div>
            ),
            rowExpandable: (record: Role) => (record.permissions?.length || 0) > 0,
          }}
        />
      </Card>

      {/* 编辑/创建角色模态框 */}
      {isMobile ? (
        <M5BottomSheet
          open={modalVisible}
          onClose={handleModalCancel}
          title={editingRole ? '编辑角色' : '创建角色'}
          footer={<>
            <Button onClick={handleModalCancel} style={{ flex: 1, height: 44, borderRadius: 10 }}>取消</Button>
            <Button type="primary" onClick={handleModalOk} style={{ flex: 1, height: 44, borderRadius: 10 }}>确定</Button>
          </>}
        >
          <Form form={form} layout="vertical">
            <Form.Item label="角色名称" name="roleName" rules={[{ required: true, message: '请输入角色名称' }]}>
              <Input placeholder="请输入角色名称" />
            </Form.Item>
            <Form.Item label="角色编码" name="roleCode" rules={[{ required: true, message: '请输入角色编码' }]}>
              <Input placeholder="请输入角色编码" disabled={editingRole?.roleCode === 'SUPER_ADMIN'} />
            </Form.Item>
            <Form.Item label="角色描述" name="description">
              <Input.TextArea placeholder="请输入角色描述" rows={3} />
            </Form.Item>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title={editingRole ? '编辑角色' : '创建角色'}
          open={modalVisible}
          onOk={handleModalOk}
          onCancel={handleModalCancel}
          width={600}
          okText="确定"
          cancelText="取消"
        >
          <Form form={form} layout="vertical">
            <Form.Item label="角色名称" name="roleName" rules={[{ required: true, message: '请输入角色名称' }]}>
              <Input placeholder="请输入角色名称" />
            </Form.Item>
            <Form.Item label="角色编码" name="roleCode" rules={[{ required: true, message: '请输入角色编码' }]}>
              <Input placeholder="请输入角色编码" disabled={editingRole?.roleCode === 'SUPER_ADMIN'} />
            </Form.Item>
            <Form.Item label="角色描述" name="description">
              <Input.TextArea placeholder="请输入角色描述" rows={3} />
            </Form.Item>
          </Form>
        </Modal>
      )}

      {/* 菜单权限管理模态框 */}
      {isMobile ? (
        <M5BottomSheet
          open={menuModalVisible}
          onClose={handleMenuModalCancel}
          title={`管理角色菜单权限 - ${currentRole?.roleName}`}
          footer={<>
            <Button disabled={assignmentSaving} onClick={handleMenuModalCancel} style={{ flex: 1, height: 44, borderRadius: 10 }}>取消</Button>
            <Button type="primary" disabled={assignmentDisabled} loading={assignmentSaving} onClick={handleSaveMenuPermissions} style={{ flex: 1, height: 44, borderRadius: 10 }}>保存</Button>
          </>}
        >
          {assignmentStatus}
          {assignmentReady && <fieldset disabled={assignmentSaving} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <div style={{ marginBottom: 16 }}>
            <Text type="secondary">
              请选择该角色可以访问的菜单项，已选择 {roleMenuIds.length} 个菜单
            </Text>
          </div>
          <Tree
            checkable
            disabled={assignmentDisabled}
            checkStrictly
            checkedKeys={roleMenuIds}
            onCheck={(checkedKeys) => {
              if (!Array.isArray(checkedKeys)) {
                setRoleMenuIds(checkedKeys.checked.map(Number));
              }
            }}
            treeData={convertMenusToTreeData(allMenus)}
            defaultExpandAll
          />
          </fieldset>}
        </M5BottomSheet>
      ) : (
        <Modal
          title={`管理角色菜单权限 - ${currentRole?.roleName}`}
          open={menuModalVisible}
          onOk={handleSaveMenuPermissions}
          confirmLoading={assignmentSaving}
          okButtonProps={{ disabled: assignmentDisabled }}
          cancelButtonProps={{ disabled: assignmentSaving }}
          closable={!assignmentSaving}
          maskClosable={!assignmentSaving}
          onCancel={handleMenuModalCancel}
          width={600}
          okText="保存"
          cancelText="取消"
        >
          {assignmentStatus}
          {assignmentReady && <fieldset disabled={assignmentSaving} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <div style={{ marginBottom: 16 }}>
            <Text type="secondary">
              请选择该角色可以访问的菜单项，已选择 {roleMenuIds.length} 个菜单
            </Text>
          </div>
          <Tree
            checkable
            disabled={assignmentDisabled}
            checkStrictly
            checkedKeys={roleMenuIds}
            onCheck={(checkedKeys) => {
              if (!Array.isArray(checkedKeys)) {
                setRoleMenuIds(checkedKeys.checked.map(Number));
              }
            }}
            treeData={convertMenusToTreeData(allMenus)}
            height={400}
            defaultExpandAll
          />
          </fieldset>}
        </Modal>
      )}

      {/* 权限管理模态框 */}
      {isMobile ? (
        <M5BottomSheet
          open={permissionModalVisible}
          onClose={handlePermissionModalCancel}
          title={`管理角色API权限 - ${currentRole?.roleName}`}
          footer={<>
            <Button disabled={assignmentSaving} onClick={handlePermissionModalCancel} style={{ flex: 1, height: 44, borderRadius: 10 }}>取消</Button>
            <Button type="primary" disabled={assignmentDisabled} loading={assignmentSaving} onClick={handleSaveApiPermissions} style={{ flex: 1, height: 44, borderRadius: 10 }}>保存</Button>
          </>}
        >
          {assignmentStatus}
          {assignmentReady && <fieldset disabled={assignmentSaving} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <div style={{ marginBottom: 16 }}>
            <Text type="secondary">
              请选择该角色可以使用的API权限，已选择 {rolePermissionIds.length} 个权限
            </Text>
          </div>
          <div style={{ marginBottom: 16 }}>
            <Space wrap>
              <Button size="small" disabled={assignmentDisabled} onClick={() => setRolePermissionIds(allPermissions.map(p => p.id))}>全选</Button>
              <Button size="small" disabled={assignmentDisabled} onClick={() => setRolePermissionIds([])}>清空</Button>
            </Space>
          </div>
          <div className="hide-scrollbar" style={{ maxHeight: 400, overflowY: 'auto', paddingRight: 8 }}>
            {(() => {
              const groupedPermissions = allPermissions.reduce((groups, permission) => {
                const category = permission.permissionCode.split('_')[0];
                if (!groups[category]) groups[category] = [];
                groups[category].push(permission);
                return groups;
              }, {} as Record<string, Permission[]>);
              const categoryNames: Record<string, string> = { 'USER': '用户管理', 'ROLE': '角色管理', 'MENU': '菜单管理', 'PERMISSION': '权限管理', 'CONFIG': '系统配置', 'PROFILE': '个人信息' };
              return Object.entries(groupedPermissions).map(([category, permissions]) => (
                <div key={category} style={{ marginBottom: 20 }}>
                  <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12, paddingBottom: 8, borderBottom: '1px solid #f0f0f0' }}>
                    <Text strong style={{ marginRight: 8, fontSize: '13px' }}>{categoryNames[category] || category}</Text>
                    <Text type="secondary" style={{ fontSize: '11px' }}>({permissions.length} 个权限)</Text>
                    <div style={{ marginLeft: 'auto' }}>
                      <Checkbox
                        disabled={assignmentDisabled}
                        indeterminate={permissions.some(p => rolePermissionIds.includes(p.id)) && !permissions.every(p => rolePermissionIds.includes(p.id))}
                        checked={permissions.every(p => rolePermissionIds.includes(p.id))}
                        onChange={(e) => {
                          const ids = permissions.map(p => p.id);
                          if (e.target.checked) setRolePermissionIds([...rolePermissionIds.filter(id => !ids.includes(id)), ...ids]);
                          else setRolePermissionIds(rolePermissionIds.filter(id => !ids.includes(id)));
                        }}
                      ><span style={{ fontSize: '13px' }}>全选</span></Checkbox>
                    </div>
                  </div>
                  <div style={{ paddingLeft: 16 }}>
                    {permissions.map(permission => (
                      <div key={permission.id} style={{ marginBottom: 8 }}>
                        <Checkbox
                          disabled={assignmentDisabled}
                          checked={rolePermissionIds.includes(permission.id)}
                          onChange={(e) => {
                            if (e.target.checked) setRolePermissionIds([...rolePermissionIds, permission.id]);
                            else setRolePermissionIds(rolePermissionIds.filter(id => id !== permission.id));
                          }}
                        >
                          <div>
                            <Text strong style={{ fontSize: '13px' }}>{permission.permissionName}</Text>
                            <div style={{ marginTop: 2 }}>
                              <Tag color="blue" style={{ marginRight: 4, fontSize: '9px', padding: '0 3px' }}>{permission.permissionCode}</Tag>
                              {permission.httpMethod && <Tag color="green" style={{ fontSize: '9px', padding: '0 3px' }}>{permission.httpMethod}</Tag>}
                            </div>
                            <Text type="secondary" style={{ fontSize: '11px', display: 'block', marginTop: 2 }}>{permission.description}</Text>
                          </div>
                        </Checkbox>
                      </div>
                    ))}
                  </div>
                </div>
              ));
            })()}
          </div>
          </fieldset>}
        </M5BottomSheet>
      ) : (
        <Modal
          title={`管理角色API权限 - ${currentRole?.roleName}`}
          open={permissionModalVisible}
          onOk={handleSaveApiPermissions}
          confirmLoading={assignmentSaving}
          okButtonProps={{ disabled: assignmentDisabled }}
          cancelButtonProps={{ disabled: assignmentSaving }}
          closable={!assignmentSaving}
          maskClosable={!assignmentSaving}
          onCancel={handlePermissionModalCancel}
          width={800}
          okText="保存"
          cancelText="取消"
        >
          {assignmentStatus}
          {assignmentReady && <fieldset disabled={assignmentSaving} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <div style={{ marginBottom: 16 }}>
            <Text type="secondary">
              请选择该角色可以使用的API权限，已选择 {rolePermissionIds.length} 个权限
            </Text>
          </div>
          <div style={{ marginBottom: 16 }}>
            <Space wrap>
              <Button size="small" disabled={assignmentDisabled} onClick={() => setRolePermissionIds(allPermissions.map(p => p.id))}>全选</Button>
              <Button size="small" disabled={assignmentDisabled} onClick={() => setRolePermissionIds([])}>清空</Button>
            </Space>
          </div>
          <div className="hide-scrollbar" style={{ maxHeight: 400, overflowY: 'auto', paddingRight: 8 }}>
            {(() => {
              const groupedPermissions = allPermissions.reduce((groups, permission) => {
                const category = permission.permissionCode.split('_')[0];
                if (!groups[category]) groups[category] = [];
                groups[category].push(permission);
                return groups;
              }, {} as Record<string, Permission[]>);
              const categoryNames: Record<string, string> = { 'USER': '用户管理', 'ROLE': '角色管理', 'MENU': '菜单管理', 'PERMISSION': '权限管理', 'CONFIG': '系统配置', 'PROFILE': '个人信息' };
              return Object.entries(groupedPermissions).map(([category, permissions]) => (
                <div key={category} style={{ marginBottom: 20 }}>
                  <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12, paddingBottom: 8, borderBottom: '1px solid #f0f0f0' }}>
                    <Text strong style={{ marginRight: 8, fontSize: '13px' }}>{categoryNames[category] || category}</Text>
                    <Text type="secondary" style={{ fontSize: '11px' }}>({permissions.length} 个权限)</Text>
                    <div style={{ marginLeft: 'auto' }}>
                      <Checkbox
                        disabled={assignmentDisabled}
                        indeterminate={permissions.some(p => rolePermissionIds.includes(p.id)) && !permissions.every(p => rolePermissionIds.includes(p.id))}
                        checked={permissions.every(p => rolePermissionIds.includes(p.id))}
                        onChange={(e) => {
                          const ids = permissions.map(p => p.id);
                          if (e.target.checked) setRolePermissionIds([...rolePermissionIds.filter(id => !ids.includes(id)), ...ids]);
                          else setRolePermissionIds(rolePermissionIds.filter(id => !ids.includes(id)));
                        }}
                      ><span style={{ fontSize: '13px' }}>全选</span></Checkbox>
                    </div>
                  </div>
                  <div style={{ paddingLeft: 16 }}>
                    {permissions.map(permission => (
                      <div key={permission.id} style={{ marginBottom: 8 }}>
                        <Checkbox
                          disabled={assignmentDisabled}
                          checked={rolePermissionIds.includes(permission.id)}
                          onChange={(e) => {
                            if (e.target.checked) setRolePermissionIds([...rolePermissionIds, permission.id]);
                            else setRolePermissionIds(rolePermissionIds.filter(id => id !== permission.id));
                          }}
                        >
                          <div>
                            <Text strong style={{ fontSize: '13px' }}>{permission.permissionName}</Text>
                            <div style={{ marginTop: 2 }}>
                              <Tag color="blue" style={{ marginRight: 4, fontSize: '9px', padding: '0 3px' }}>{permission.permissionCode}</Tag>
                              {permission.httpMethod && <Tag color="green" style={{ fontSize: '9px', padding: '0 3px' }}>{permission.httpMethod}</Tag>}
                            </div>
                            <Text type="secondary" style={{ fontSize: '11px', display: 'block', marginTop: 2 }}>{permission.description}</Text>
                          </div>
                        </Checkbox>
                      </div>
                    ))}
                  </div>
                </div>
              ));
            })()}
          </div>
          </fieldset>}
        </Modal>
      )}
    </div>
  );
};

export default RoleManagementContent;
