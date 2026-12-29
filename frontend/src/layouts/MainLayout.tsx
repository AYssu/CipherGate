import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Layout, Menu, Typography, Space, Avatar, Dropdown, Button, Badge, Drawer, Empty, Modal, Grid } from 'antd';
import { useNavigate, useLocation, Outlet } from 'react-router-dom';
import {
  AppstoreOutlined,
  AuditOutlined,
  CrownOutlined,
  DashboardOutlined,
  FolderOutlined,
  LockOutlined,
  LogoutOutlined,
  MenuOutlined,
  SafetyOutlined,
  SettingOutlined,
  TeamOutlined,
  ToolOutlined,
  UserOutlined,
  BellOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
} from '@ant-design/icons';
import './MainLayout.css';
import iconSvg from '../assets/icons/icon.svg';
import { userApi } from '../services/userService';
import { activityApi } from '../services/activityService';
import { messageApi, type SystemMessage } from '../services/messageService';
import { announcementApi, type SystemAnnouncement } from '../services/announcementService';
import type { DocMenuCategory } from '../services/docService';
import { docApi } from '../services/docService';
import ThemeSwitcher from '../components/ThemeSwitcher';
import EmailBindingGate from '../components/EmailBindingGate';
import NotificationInbox from '../components/NotificationInbox';
import { messageImportance } from '../utils/messagePresentation';
import type { User, Menu as UserMenu } from '../services/userService';

const { Header, Sider, Content } = Layout;
const { Text } = Typography;

type SidebarItem = { key: string; icon?: React.ReactNode; label: React.ReactNode; onClick?: () => void } & ({ children: SidebarItem[] } | { children?: undefined });

const MainLayout: React.FC = () => {
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md; // < 768px
  const [userInfo, setUserInfo] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [openKeys, setOpenKeys] = useState<string[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showBadge, setShowBadge] = useState(false);
  const [notificationVisible, setNotificationVisible] = useState(false);
  const [messages, setMessages] = useState<SystemMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [messagesError, setMessagesError] = useState('');
  const [markingAllMessagesRead, setMarkingAllMessagesRead] = useState(false);
  const markingAllMessagesRef = useRef(false);
  const messagesRequestRef = useRef(0);
  const [selectedMessage, setSelectedMessage] = useState<SystemMessage | null>(null);
  const [messageDetailVisible, setMessageDetailVisible] = useState(false);
  const [announcementVisible, setAnnouncementVisible] = useState(false);
  const [currentAnnouncement, setCurrentAnnouncement] = useState<SystemAnnouncement | null>(null);
  const [docMenuData, setDocMenuData] = useState<DocMenuCategory[]>([]);
  const navigate = useNavigate();
  const location = useLocation();

  // 处理子菜单展开/收起
  const handleOpenChange = (keys: string[]) => {
    setOpenKeys(keys);
  };

  const fetchUserInfo = useCallback(async () => {
    setLoading(true);
    try {
      const result = await userApi.getCurrentUserInfo();
      setUserInfo(result.data);
    } catch (error) {
      setUserInfo(null);
      console.error('获取用户信息失败:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  const canUseFeatures = !loading && userInfo !== null && !userInfo.emailBindingRequired;

  useEffect(() => {
    void fetchUserInfo();
  }, [fetchUserInfo]);

  useEffect(() => {
    if (canUseFeatures && location.pathname === '/bind-email') {
      navigate('/dashboard', { replace: true });
    }
  }, [canUseFeatures, location.pathname, navigate]);

  useEffect(() => {
    if (!canUseFeatures) return;
    const fetchUnreadCount = async () => {
      try {
        const result = await activityApi.getUnreadCount();
        const data = result.data;
        setUnreadCount(data.total);
        setShowBadge(data.showBadge);
      } catch (error) {
        console.error('获取未读消息数失败:', error);
      }
    };
    
    fetchUnreadCount();
    
    // 每30秒刷新一次未读消息数
    const interval = setInterval(fetchUnreadCount, 30000);
    const handleUnreadCountRefresh = () => {
      void fetchUnreadCount();
    };

    // 其他页面批量标记已读后立即刷新全局未读徽标
    window.addEventListener('ciphergate-unread-refresh', handleUnreadCountRefresh);

    return () => {
      clearInterval(interval);
      window.removeEventListener('ciphergate-unread-refresh', handleUnreadCountRefresh);
    };
  }, [canUseFeatures]);

  // 邮箱绑定完成后再加载工作台附属数据。
  useEffect(() => {
    if (!canUseFeatures) return;
    const checkAnnouncements = async () => {
      try {
        const result = await announcementApi.getActiveAnnouncements();
        const activeAnnouncements = result.data || [];
        if (activeAnnouncements.length === 0) return;

        const shownKey = 'shown_announcements';
        const shownIds: number[] = JSON.parse(localStorage.getItem(shownKey) || '[]');
        const unshown = activeAnnouncements.find((a: SystemAnnouncement) => !shownIds.includes(a.id));

        if (unshown) {
          setCurrentAnnouncement(unshown);
          setAnnouncementVisible(true);
        }
      } catch (error) {
        console.error('获取公告失败:', error);
      }
    };

    checkAnnouncements();

    // 获取文档菜单数据
    const fetchDocMenu = async () => {
      try {
        const result = await docApi.getDocMenu();
        const data = result.data || [];
        setDocMenuData(data);
      } catch {
        // 文档菜单获取失败静默处理
      }
    };
    fetchDocMenu();
  }, [canUseFeatures]);

  const handleLogout = async () => {
    try {
      await userApi.logout();
      // 退出成功后跳转到首页
      window.location.href = '/';
    } catch (error) {
      console.error('退出登录失败:', error);
      // 即使退出失败，也跳转到首页（可能是网络问题）
      window.location.href = '/';
    }
  };

  const loadMessages = async () => {
    if (markingAllMessagesRef.current) return;
    const requestId = ++messagesRequestRef.current;
    setLoadingMessages(true);
    setMessagesError('');
    try {
      const result = await messageApi.getMyMessages(20);
      if (requestId === messagesRequestRef.current) setMessages(result.data || []);
    } catch {
      if (requestId === messagesRequestRef.current) setMessagesError('消息加载失败，请重试');
    } finally {
      if (requestId === messagesRequestRef.current) setLoadingMessages(false);
    }
  };

  const handleOpenNotification = () => {
    setNotificationVisible(true);
    void loadMessages();
  };

  // 关闭通知面板
  const handleCloseNotification = () => {
    setNotificationVisible(false);
  };

  // 打开消息详情
  const handleOpenMessageDetail = (message: SystemMessage) => {
    setSelectedMessage(message);
    setMessageDetailVisible(true);
    // 如果是未读消息，标记为已读
    if (!message.isRead) {
      handleMarkMessageAsRead(message.id);
    }
  };

  // 关闭消息详情
  const handleCloseMessageDetail = () => {
    setMessageDetailVisible(false);
    setSelectedMessage(null);
  };

  // 关闭公告弹窗
  const handleAnnouncementClose = () => {
    if (currentAnnouncement) {
      const shownKey = 'shown_announcements';
      const shownIds: number[] = JSON.parse(localStorage.getItem(shownKey) || '[]');
      if (!shownIds.includes(currentAnnouncement.id)) {
        shownIds.push(currentAnnouncement.id);
        localStorage.setItem(shownKey, JSON.stringify(shownIds));
      }
    }
    setAnnouncementVisible(false);
    setCurrentAnnouncement(null);
  };

  // 标记消息为已读
  const handleMarkMessageAsRead = async (id: number) => {
    try {
      await messageApi.markAsRead(id);
      setMessages(current => current.map(item => item.id === id ? { ...item, isRead: true } : item));
      setSelectedMessage(current => current?.id === id ? { ...current, isRead: true } : current);
    } catch (error) {
      console.error('标记已读失败:', error);
      setMessagesError('标记已读失败，请重试');
      return;
    }
    try {
      const { data } = await activityApi.getUnreadCount();
      setUnreadCount(data.total);
      setShowBadge(data.showBadge);
    } catch {
      // Keep the successful local state; the periodic badge refresh can retry.
    }
  };

  // 一键标记所有系统消息为已读
  const handleMarkAllMessagesAsRead = async () => {
    if (markingAllMessagesRef.current || loadingMessages) return;
    markingAllMessagesRef.current = true;
    setMarkingAllMessagesRead(true);
    setMessagesError('');
    try {
      await messageApi.markAllAsRead();
      setMessages((current) => current.map((item) => ({
        ...item,
        isRead: true,
      })));
      setSelectedMessage(current => current ? { ...current, isRead: true } : current);
    } catch (error) {
      console.error('全部标记已读失败:', error);
      setMessagesError('全部标记已读失败，请重试');
    } finally {
      markingAllMessagesRef.current = false;
      setMarkingAllMessagesRead(false);
    }
    // Badge refresh failure must not report a successful read operation as failed.
    try {
      const { data } = await activityApi.getUnreadCount();
      setUnreadCount(data.total);
      setShowBadge(data.showBadge);
    } catch {
      // The next periodic refresh will update the global badge.
    }
  };

  const userMenuItems = [
    {
      key: 'profile',
      icon: <UserOutlined />,
      label: '个人资料',
      onClick: () => navigate('/profile'),
    },
    // 只有超级管理员才显示 API 文档入口
    ...(userInfo?.roles?.some(role => role.roleCode === 'SUPER_ADMIN') ? [{
      key: 'api-docs',
      icon: <SafetyOutlined />,
      label: 'API 文档',
      onClick: () => {
        // 在新标签页打开 API 文档
        const backendUrl = import.meta.env.DEV ? 'http://localhost:8080' : '';
        window.open(`${backendUrl}/doc.html`, '_blank');
      },
    }] : []),
    {
      key: 'divider',
      type: 'divider' as const,
    },
    {
      key: 'logout',
      icon: <LogoutOutlined />,
      label: '退出登录',
      onClick: handleLogout,
    },
  ];

  /**
   * 与后台 menus.icon 对应（存库多为 Ant Icon 组件名或小写别名）。统一小写匹配；未识别则用中性图标。
   */
  const getMenuIcon = (iconName?: string | null) => {
    const key = (iconName || '').trim().toLowerCase();
    const iconMap: Record<string, React.ReactNode> = {
      dashboard: <DashboardOutlined />,
      user: <UserOutlined />,
      setting: <SettingOutlined />,
      safety: <AuditOutlined />,
      security: <LockOutlined />,
      team: <TeamOutlined />,
      menu: <MenuOutlined />,
      lock: <LockOutlined />,
      tool: <ToolOutlined />,
      appstoreoutlined: <AppstoreOutlined />,
      appstore: <AppstoreOutlined />,
      crown: <CrownOutlined />,
      shopping: <AppstoreOutlined />,
      'file-text': <AuditOutlined />,
      message: <AuditOutlined />,
    };
    return iconMap[key] || <FolderOutlined />;
  };

  const normalizeLegacySystemPath = (path: string) => {
    if (!path.startsWith('/system?')) return path;
    try {
      const url = new URL(path, 'http://localhost');
      const tab = url.searchParams.get('tab');
      const tabRouteMap: Record<string, string> = {
        users: '/system/users',
        roles: '/system/roles',
        menus: '/system/menus',
        permissions: '/system/permissions',
        info: '/system/info',
        config: '/system/config',
      };
      return tab ? (tabRouteMap[tab] || '/system/info') : '/system/info';
    } catch {
      return path;
    }
  };

  const resolveChildRoutePath = (parentKey: string, childKey: string, rawPath?: string | null) => {
    const normalizedPath = rawPath ? normalizeLegacySystemPath(rawPath) : '';
    if (normalizedPath.startsWith('/')) {
      return normalizedPath;
    }

    // 优先按子菜单编码做全局兜底，避免依赖父级 menuCode 命名
    const globalRouteMap: Record<string, string> = {
      dashboard: '/dashboard',
      profile: '/profile',
      user_management: '/system/users',
      users: '/system/users',
      role_management: '/system/roles',
      roles: '/system/roles',
      menu_management: '/system/menus',
      menus: '/system/menus',
      permission_management: '/system/permissions',
      permissions: '/system/permissions',
      system_config: '/system/info',
      system_info: '/system/info',
      system_setting: '/system/config',
      system_settings: '/system/config',
      membership_info: '/user/membership',
      balance_management: '/user/balance',
      daily_checkin: '/user/checkin',
      invite_reward: '/user/invite',
      my_orders: '/user/orders',
      my_tickets: '/user/tickets',
      membership_level_management: '/membership/levels',
      user_membership_management: '/membership/users',
      quota_product_management: '/membership/products',
      order_management: '/operation/orders',
      ticket_management: '/operation/tickets',
      app_list_page: '/applications/list',
      license_management: '/applications/licenses',
      app_user_management: '/applications/users',
      app_user_transfer: '/applications/user-transfer',
      app_variable_management: '/applications/variables',
      plugin_list_page: '/plugins/list',
      function_plugin_list_page: '/plugins/function',
      doc_management_admin: '/admin/docs/categories',
      announcement_management: '/system/announcements',
    };
    const globalMatchedPath = globalRouteMap[childKey];
    if (globalMatchedPath) {
      return globalMatchedPath;
    }

    if (parentKey === 'system_management') {
      const systemRouteMap: Record<string, string> = {
        user_management: '/system/users',
        users: '/system/users',
        user: '/system/users',
        role_management: '/system/roles',
        roles: '/system/roles',
        role: '/system/roles',
        menu_management: '/system/menus',
        menus: '/system/menus',
        menu: '/system/menus',
        permission_management: '/system/permissions',
        permissions: '/system/permissions',
        permission: '/system/permissions',
        system_config: '/system/info',
        system_info: '/system/info',
        info: '/system/info',
        system_setting: '/system/config',
        system_settings: '/system/config',
        config: '/system/config',
        announcement_management: '/system/announcements',
        announcements: '/system/announcements',
      };
      const matchedPath = systemRouteMap[childKey];
      if (matchedPath) return matchedPath;
      return '/system/info';
    }

    if (parentKey === 'membership_management') {
      const membershipRouteMap: Record<string, string> = {
        membership_level_management: '/membership/levels',
        user_membership_management: '/membership/users',
        quota_product_management: '/membership/products',
      };
      const matchedPath = membershipRouteMap[childKey];
      if (matchedPath) return matchedPath;
      return '/membership/levels';
    }

    if (parentKey === 'operation_management') {
      const operationRouteMap: Record<string, string> = {
        order_management: '/operation/orders',
        ticket_management: '/operation/tickets',
      };
      const matchedPath = operationRouteMap[childKey];
      if (matchedPath) return matchedPath;
      return '/operation/orders';
    }

    if (parentKey === 'app_management') {
      const appRouteMap: Record<string, string> = {
        app_list_page: '/applications/list',
        license_management: '/applications/licenses',
        app_user_management: '/applications/users',
        app_user_transfer: '/applications/user-transfer',
        app_variable_management: '/applications/variables',
      };
      return appRouteMap[childKey] || `/applications/${childKey}`;
    }

    if (parentKey === 'plugin_management') {
      if (childKey === 'plugin_list_page') return '/plugins/list';
      if (childKey === 'function_plugin_list_page') return '/plugins/function';
      return `/plugins/${childKey}`;
    }

    if (parentKey === 'my_membership') {
      const membershipRouteMap: Record<string, string> = {
        membership_info: '/user/membership',
        balance_management: '/user/balance',
        daily_checkin: '/user/checkin',
        invite_reward: '/user/invite',
        my_orders: '/user/orders',
        my_tickets: '/user/tickets',
      };
      return membershipRouteMap[childKey] || `/user/${childKey}`;
    }

    // 最终兜底：尽量落到控制台，避免命中 * 路由被重定向回 /
    return '/dashboard';
  };

  const generateSidebarMenus = (menus: UserMenu[]): SidebarItem[] => {
    return menus.map(menu => {
      const menuKey = menu.menuCode.toLowerCase();
      
      // 对接文档：用API返回的动态数据构建子菜单
      if (menuKey === 'doc_management' && docMenuData.length > 0) {
        return {
          key: menuKey,
          icon: getMenuIcon(menu.icon),
          label: menu.menuName,
          children: docMenuData.map((cat) => ({
            key: `doc-cat-${cat.id}`,
            label: cat.name,
            children: (cat.items || []).map((item) => ({
              key: `doc-item-${item.id}`,
              label: item.title,
              onClick: () => navigate(`/admin/docs/view/${item.id}`),
            })),
          })),
        };
      }

      if (menu.children && menu.children.length > 0) {
        return {
          key: menuKey,
          icon: getMenuIcon(menu.icon),
          label: menu.menuName,
          children: menu.children.map((child) => {
            const childKey = child.menuCode.toLowerCase();
            
            return {
              key: childKey,
              label: child.menuName,
              onClick: () => {
                const routePath = resolveChildRoutePath(menuKey, childKey, child.path);
                navigate(routePath);
              },
            };
          }),
        };
      } else {
        return {
          key: menuKey,
          icon: getMenuIcon(menu.icon),
          label: menu.menuName,
          onClick: () => {
            if (menu.path && menu.path.startsWith('/')) {
              navigate(menu.path);
            } else if (menuKey === 'dashboard') {
              navigate('/dashboard');
            } else {
              navigate(`/${menuKey}`);
            }
          },
        };
      }
    });
  };

  const routePath = normalizeLegacySystemPath(location.pathname);
  const { selectedMenu, pageTitle, parentMenuKey } = useMemo(() => {
    const defaultMeta = {
      selectedMenu: 'dashboard',
      pageTitle: '控制台',
      parentMenuKey: '',
    };
    if (!userInfo?.menus?.length) {
      return defaultMeta;
    }

    const walk = (menus: UserMenu[], parentKey = ''): typeof defaultMeta => {
      for (const menu of menus) {
        const menuKey = menu.menuCode.toLowerCase();
        const normalizedMenuPath = menu.path ? normalizeLegacySystemPath(menu.path) : '';
        if (normalizedMenuPath && normalizedMenuPath === routePath) {
          return {
            selectedMenu: menuKey,
            pageTitle: menu.menuName || defaultMeta.pageTitle,
            parentMenuKey: parentKey,
          };
        }

        if (menu.children?.length) {
          const childHit = walk(menu.children as UserMenu[], menuKey);
          if (childHit.selectedMenu !== defaultMeta.selectedMenu || childHit.pageTitle !== defaultMeta.pageTitle || childHit.parentMenuKey) {
            return childHit;
          }
        }
      }
      return defaultMeta;
    };

    const matched = walk(userInfo.menus);
    if (matched.selectedMenu !== defaultMeta.selectedMenu || routePath === '/dashboard') {
      return matched;
    }

    if (routePath === '/profile') {
      return { selectedMenu: 'profile', pageTitle: '个人信息', parentMenuKey: '' };
    }

    if (routePath.startsWith('/admin/docs/view/')) {
      const docId = routePath.split('/admin/docs/view/')[1];
      return {
        selectedMenu: `doc-item-${docId}`,
        pageTitle: '对接文档',
        parentMenuKey: 'doc_management',
      };
    }

    if (routePath === '/admin/docs/categories') {
      return {
        selectedMenu: 'doc_management',
        pageTitle: '对接文档',
        parentMenuKey: '',
      };
    }

    return defaultMeta;
  }, [routePath, userInfo?.menus]);

  useEffect(() => {
    if (!parentMenuKey) {
      return;
    }
    setOpenKeys(prev => (prev.includes(parentMenuKey) ? prev : [parentMenuKey]));
  }, [parentMenuKey]);

  if (loading) {
    return (
      <div style={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        height: '100vh'
      }}>
        <SafetyOutlined spin style={{ fontSize: 48, color: '#1890ff' }} />
      </div>
    );
  }

  if (!userInfo) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <Empty description="暂时无法获取账号信息">
          <Space>
            <Button type="primary" onClick={() => void fetchUserInfo()}>重试</Button>
            <Button onClick={() => void handleLogout()}>退出登录</Button>
          </Space>
        </Empty>
      </div>
    );
  }

  if (userInfo.emailBindingRequired) {
    return <EmailBindingGate onBound={() => void fetchUserInfo()} onLogout={() => void handleLogout()} />;
  }

  const sidebarMenuItems = userInfo?.menus ? generateSidebarMenus(userInfo.menus) : [];

  const parentTitle = sidebarMenuItems.find(item => item.key === parentMenuKey)?.label;
  const siderContent = (
    <>
      <button type="button" className="sider-logo" aria-label="返回控制台" onClick={() => { navigate('/dashboard'); setMobileDrawerOpen(false); }}>
        <img src={iconSvg} alt="" width={32} height={32} />
        {(!collapsed || isMobile) && 'CipherGate'}
      </button>
      <Menu mode="inline" inlineIndent={18} selectedKeys={[selectedMenu]}
        openKeys={!isMobile && collapsed ? undefined : openKeys}
        onOpenChange={!isMobile && collapsed ? undefined : handleOpenChange}
        inlineCollapsed={!isMobile && collapsed} items={sidebarMenuItems}
        onClick={() => setMobileDrawerOpen(false)} className="dashboard-sidebar-menu" />
    </>
  );

  return (
    <Layout className="workspace">
      <a className="cg-skip-link" href="#cg-main-content" onClick={event => {
        event.preventDefault();
        const main = document.getElementById("cg-main-content");
        main?.focus();
        main?.scrollIntoView({ block: "start" });
      }}>跳到主要内容</a>
      {!isMobile && <Sider width={216} theme="light" collapsed={collapsed} className="workspace-nav">{siderContent}</Sider>}
      {isMobile && <Drawer placement="left" open={mobileDrawerOpen} onClose={() => setMobileDrawerOpen(false)}
        width="min(86vw, 290px)" styles={{ body: { padding: 0 } }} rootClassName="workspace-drawer" closable={false}>
        {siderContent}
      </Drawer>}
      <Layout>
        <Header className="workspace-bar">
          <Button type="text" aria-label={isMobile ? '打开导航菜单' : collapsed ? '展开导航' : '收起导航'}
            icon={isMobile ? <MenuOutlined /> : collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            onClick={() => isMobile ? setMobileDrawerOpen(true) : setCollapsed(!collapsed)} />
          <div className="workspace-path">{!isMobile && parentTitle && <span>{parentTitle} / </span>}{isMobile ? 'CipherGate' : pageTitle}</div>
          <ThemeSwitcher />
          <Button type="text" aria-label="系统消息" onClick={handleOpenNotification}>
            <Badge count={unreadCount} size="small" dot={showBadge && unreadCount === 0} overflowCount={99}>
              <BellOutlined style={{ fontSize: 18 }} />
            </Badge>
          </Button>
          <Dropdown menu={{ items: userMenuItems }} placement="bottomRight" trigger={['click']}>
            <button type="button" className="workspace-profile" aria-label="个人菜单">
              <Avatar src={userInfo?.avatarUrl} size={30} icon={!userInfo?.name && !userInfo?.login && <UserOutlined />}>
                {(userInfo?.name || userInfo?.login)?.slice(0, 1).toUpperCase()}
              </Avatar>
              {!isMobile && <span>{userInfo?.name || userInfo?.login}</span>}
            </button>
          </Dropdown>
        </Header>
        <Content className="workspace-body" id="cg-main-content" tabIndex={-1}>
          <Outlet context={{ userInfo }} />
        </Content>
      </Layout>

      <NotificationInbox open={notificationVisible} mobile={isMobile} messages={messages}
        loading={loadingMessages} error={messagesError} markingAll={markingAllMessagesRead}
        onClose={handleCloseNotification} onRefresh={() => void loadMessages()}
        onReadAll={() => void handleMarkAllMessagesAsRead()} onOpen={handleOpenMessageDetail} />

      <Modal title="消息详情" open={messageDetailVisible} onCancel={handleCloseMessageDetail}
        footer={<Button type="primary" onClick={handleCloseMessageDetail} block={isMobile}>关闭</Button>}
        width={isMobile ? '92vw' : 600}>
        {selectedMessage && <article className="message-detail">
          <h3>{selectedMessage.title}</h3>
          <div className="message-detail-meta">
            <span>{messageImportance(selectedMessage.importanceLevel)}</span>
            <time dateTime={selectedMessage.createdTime}>{new Date(selectedMessage.createdTime).toLocaleString('zh-CN')}</time>
          </div>
          <div className="message-detail-content">{selectedMessage.content}</div>
        </article>}
      </Modal>

      {/* 公告弹窗 */}
      <Modal
        title="系统公告"
        open={announcementVisible}
        onCancel={handleAnnouncementClose}
        footer={[
          <Button key="close" type="primary" onClick={handleAnnouncementClose} block={isMobile}>
            我知道了
          </Button>,
        ]}
        width={isMobile ? '92vw' : 600}
      >
        {currentAnnouncement && (
          <div>
            <Text strong style={{ fontSize: isMobile ? 15 : 16, display: 'block', marginBottom: isMobile ? 8 : 12 }}>
              {currentAnnouncement.title}
            </Text>
            <div style={{
              padding: isMobile ? 12 : 16,
              backgroundColor: '#fafafa',
              borderRadius: 8,
              lineHeight: 1.8,
              whiteSpace: 'pre-wrap',
            }}>
              {currentAnnouncement.content}
            </div>
            <div style={{ marginTop: isMobile ? 8 : 12 }}>
              <Text type="secondary" style={{ fontSize: isMobile ? 11 : 12 }}>
                {new Date(currentAnnouncement.createdAt).toLocaleString('zh-CN')}
              </Text>
            </div>
          </div>
        )}
      </Modal>
    </Layout>
  );
};



export default MainLayout;
