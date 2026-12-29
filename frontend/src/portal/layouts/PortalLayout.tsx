import { rememberApp } from '../services/currentApp';
import { sessionFetch } from '../../utils/csrf';
import React, { useState, useEffect } from 'react';
import { Layout, Menu, Button, Drawer, Grid, Typography, Avatar, Dropdown } from 'antd';
import {
  DashboardOutlined,
  CrownOutlined,
  WalletOutlined,
  OrderedListOutlined,
  SettingOutlined,
  MenuOutlined,
  LogoutOutlined,
} from '@ant-design/icons';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import './PortalLayout.css';

const { Header, Sider, Content } = Layout;
const { Text } = Typography;

const menuItems = [
  { key: '/portal/dashboard', icon: <DashboardOutlined />, label: '控制台' },
  { key: '/portal/membership', icon: <CrownOutlined />, label: '会员信息' },
  { key: '/portal/recharge', icon: <WalletOutlined />, label: '充值续费' },
  { key: '/portal/orders', icon: <OrderedListOutlined />, label: '订单记录' },
  { key: '/portal/settings', icon: <SettingOutlined />, label: '账号设置' },
];

function getAvatarUrl(email: string): string | undefined {
  if (email && email.endsWith('@qq.com')) {
    const qqNumber = email.split('@')[0];
    return `https://q.qlogo.cn/headimg_dl?dst_uin=${qqNumber}&spec=640&img_type=jpg`;
  }
  return undefined;
}

const PortalLayout: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [displayName, setDisplayName] = useState(() => {
    const email = localStorage.getItem('portal_email') || '';
    return email.split('@')[0] || email;
  });

  useEffect(() => {
    const token = localStorage.getItem('portal_token');
    if (!token) {
      navigate('/portal/login');
      return;
    }
    // 获取用户名
    sessionFetch('/api/portal/settings/profile', {
      headers: { Authorization: `Bearer ${token}` }
    }).then(r => r.json()).then(res => {
      if (res?.data?.username) {
        setDisplayName(res.data.username);
      } else if (res?.data?.nickname) {
        setDisplayName(res.data.nickname);
      } else if (res?.data?.email) {
        setDisplayName(res.data.email.split('@')[0]);
      }
    }).catch(() => {});
  }, [navigate]);

  const handleLogout = () => {
    localStorage.removeItem('portal_token');
    rememberApp();
    localStorage.removeItem('portal_email');
    navigate('/portal/login');
  };

  const selectedKey = menuItems.find((item) => location.pathname.startsWith(item.key))?.key || '/portal/dashboard';
  const email = localStorage.getItem('portal_email') || '用户';
  const avatarUrl = getAvatarUrl(email);

  const siderContent = (
    <>
      <div className="portal-identity">
        <img src="/favicon.svg" alt="" width={32} height={32} />
        <strong className="portal-identity__copy">CipherGate</strong>
      </div>
      <Menu
        mode="inline"
        selectedKeys={[selectedKey]}
        items={menuItems}
        onClick={({ key }) => {
          navigate(key);
          if (isMobile) setDrawerOpen(false);
        }}
        style={{ borderRight: 0 }}
      />
    </>
  );

  return (
    <Layout className="portal-shell" style={{ minHeight: '100vh' }}>
      <a className="cg-skip-link" href="#cg-main-content" onClick={event => {
        event.preventDefault();
        const main = document.getElementById("cg-main-content");
        main?.focus();
        main?.scrollIntoView({ block: "start" });
      }}>跳到主要内容</a>
      {isMobile ? (
        <Drawer rootClassName="portal-navigation-drawer" placement="left" open={drawerOpen} onClose={() => setDrawerOpen(false)} width={240} styles={{ body: { padding: 0 } }}>
          {siderContent}
        </Drawer>
      ) : (
        <Sider collapsible collapsed={collapsed} onCollapse={setCollapsed} width={216} theme="light" className="portal-side">
          {siderContent}
        </Sider>
      )}

      <Layout className="portal-workspace">
        <Header className="portal-bar">
          {isMobile && <Button type="text" icon={<MenuOutlined />} aria-label="打开导航菜单" onClick={() => setDrawerOpen(true)} />}
          <Text strong>{isMobile ? 'CipherGate' : '用户中心'}</Text>
          <Dropdown trigger={['click']} menu={{ items: [
            { key: 'settings', icon: <SettingOutlined />, label: '账号设置', onClick: () => navigate('/portal/settings') },
            { key: 'logout', icon: <LogoutOutlined />, label: '退出登录', onClick: handleLogout },
          ] }}>
            <Button type="text" className="portal-user" aria-label="个人菜单">
              <Avatar src={avatarUrl} size={30}>{displayName?.charAt(0).toUpperCase() || '?'}</Avatar>
              {!isMobile && <span>{displayName || '用户'}</span>}
            </Button>
          </Dropdown>
        </Header>

        <Content className="portal-content" id="cg-main-content" tabIndex={-1}>
          <div className="portal-content__inner"><Outlet /></div>
        </Content>
      </Layout>
    </Layout>
  );
};

export default PortalLayout;
