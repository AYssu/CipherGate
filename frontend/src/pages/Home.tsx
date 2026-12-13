import { rememberApp } from '../portal/services/currentApp';
import React, { useState, useEffect, useCallback } from 'react';
import { Button, ConfigProvider, Form, Input, message, Modal, Tabs } from 'antd';
import {
  ApiOutlined, AppstoreOutlined, ArrowRightOutlined, BookOutlined,
  CloudUploadOutlined, CodeOutlined, GithubOutlined, HistoryOutlined, TeamOutlined,
  CloseOutlined, KeyOutlined, LockOutlined, MailOutlined, MenuOutlined, ReadOutlined, RightOutlined, UserOutlined,
} from '@ant-design/icons';
import CaptchaImage from '../components/CaptchaImage';
import { systemApi } from '../services';
import { portalAuthApi } from '../portal/services/portalAuthService';
import type { PortalAppInfo } from '../portal/services/types';
import '../components/PublicServiceLayout.css';
import gateway from '../assets/home/gateway.svg';
import './Home.css';
import HomeShowcase from './HomeShowcase';

const docs = (import.meta.env.VITE_DOCS_URL || '/docs/').replace(/\/?$/, '/');
const repository = 'https://github.com/AYssu/CipherGate';

const capabilities = [
  { icon: KeyOutlined, title: '卡密授权', text: '批量生成卡密，按时长、次数或设备限制使用范围。', path: 'license' },
  { icon: TeamOutlined, title: '用户与会员', text: '管理试用、会员有效期和设备绑定，支持卡密充值与在线续费。', path: 'app-user' },
  { icon: CloudUploadOutlined, title: '版本分发', text: '发布更新包和版本说明，设置客户端最低支持版本。', path: 'application' },
  { icon: ApiOutlined, title: '第三方接入', text: '为合作方分配独立凭证，按应用开放接口，查看调用记录。', path: 'credential' },
];

const modalProps = {
  className: 'home-modal',
  classNames: { content: 'public-service-panel' },
  footer: null,
  width: 440,
  centered: true,
};

const Home: React.FC = () => {
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [loginModalVisible, setLoginModalVisible] = useState(false);
  const [initModalVisible, setInitModalVisible] = useState(false);
  const [initForm] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [siteInfo, setSiteInfo] = useState({ icpRecordNo: '', publicSecurityRecordNo: '', icpLicenseNo: '' });
  const [loginMode, setLoginMode] = useState<'github' | 'password'>('github');
  const [passwordLoginForm] = Form.useForm();
  const [passwordLoginLoading, setPasswordLoginLoading] = useState(false);

  const [appUserModalVisible, setAppUserModalVisible] = useState(false);
  const [appUserLoginForm] = Form.useForm();
  const [appUserLoading, setAppUserLoading] = useState(false);
  const [captchaUrl, setCaptchaUrl] = useState('');
  const [captchaId, setCaptchaId] = useState('');
  const [captchaLoading, setCaptchaLoading] = useState(false);
  const [tempToken, setTempToken] = useState('');
  const [selectAppPending, setSelectAppPending] = useState<number | null>(null);
  const [appList, setAppList] = useState<PortalAppInfo[]>([]);
  const [selectAppVisible, setSelectAppVisible] = useState(false);

  // ── Init check
  useEffect(() => {
    checkSystemInit();
    loadSiteInfo();
    showOAuthErrorMessage();
  }, []);

  const showOAuthErrorMessage = () => {
    const url = new URL(window.location.href);
    const error = url.searchParams.get('error');
    if (error === 'oauth2_failed') {
      message.error('登录失败，请重试');
      url.searchParams.delete('error');
      const clean = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState({}, '', clean || '/');
    }
  };

  const checkSystemInit = async () => {
    try {
      const response = await systemApi.checkInitStatus();
      const initialized = response?.data?.initialized;
      if (response?.success && initialized === false) {
        setInitModalVisible(true);
      }
    } catch (error) {
      console.error('检查初始化状态失败:', error);
    }
  };

  const loadSiteInfo = async () => {
    try {
      const response = await systemApi.getPublicSiteInfo();
      const data = response?.data || {};
      setSiteInfo({
        icpRecordNo: (data.icpRecordNo || '').trim(),
        publicSecurityRecordNo: (data.publicSecurityRecordNo || '').trim(),
        icpLicenseNo: (data.icpLicenseNo || '').trim()
      });
    } catch {
      setSiteInfo({ icpRecordNo: '', publicSecurityRecordNo: '', icpLicenseNo: '' });
    }
  };

  const handleInitSubmit = async () => {
    try {
      const values = await initForm.validateFields();
      setLoading(true);
      const response = await systemApi.initializeSystem({
        clientId: values.clientId,
        clientSecret: values.clientSecret,
        redirectUri: values.redirectUri,
        frontendUrl: values.frontendUrl
      });
      if (response?.success) {
        message.success('系统初始化成功！');
        setInitModalVisible(false);
        initForm.resetFields();
      } else {
        message.error(response?.message || '初始化失败');
      }
    } catch (error: unknown) {
      if (error && typeof error === 'object' && 'errorFields' in error) {
        message.error('请填写所有必填项');
      } else {
        message.error('初始化失败，请稍后重试');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGithubLogin = async () => {
    try {
      const response = await systemApi.getPublicOAuth2Login();
      const url = response?.data?.oauth2AuthorizationUrl as string | undefined;
      if (url) {
        window.location.href = url;
      } else {
        message.error('暂时无法登录，请稍后重试');
      }
    } catch {
      // handled by interceptor
    }
  };

  const handlePasswordLogin = async () => {
    try {
      const values = await passwordLoginForm.validateFields();
      setPasswordLoginLoading(true);
      const response = await systemApi.passwordLogin({
        login: values.login,
        password: values.password,
      });
      if (response?.success) {
        message.success('登录成功');
        setLoginModalVisible(false);
        passwordLoginForm.resetFields();
        window.location.href = '/dashboard';
      } else {
        message.error(response?.message || '登录失败');
      }
    } catch (error: unknown) {
      if (error && typeof error === 'object' && 'errorFields' in error) {
        message.error('请填写所有必填项');
      }
    } finally {
      setPasswordLoginLoading(false);
    }
  };

  const loadCaptcha = useCallback(async () => {
    setCaptchaId('');
    setCaptchaUrl('');
    setCaptchaLoading(true);
    appUserLoginForm.setFieldValue('captchaCode', '');
    try {
      const res = await portalAuthApi.getCaptcha();
      if (res?.data?.image && res.data.captchaId) {
        setCaptchaUrl(res.data.image);
        setCaptchaId(res.data.captchaId);
      }
    } catch {
      // CaptchaImage offers a retry if no image is available.
    } finally {
      setCaptchaLoading(false);
    }
  }, [appUserLoginForm]);

  const handleAppUserLogin = () => {
    setAppUserModalVisible(true);
    if (!captchaLoading) void loadCaptcha();
  };

  const handleAppUserLoginSubmit = async () => {
    try {
      const values = await appUserLoginForm.validateFields();
      setAppUserLoading(true);
      const res = await portalAuthApi.login({
        email: values.email,
        password: values.password,
        captchaCode: values.captchaCode,
        captchaId: captchaId,
      });
      if (res?.data?.needSelectApp) {
        setTempToken(res.data.token);
        localStorage.setItem('portal_email', values.email);
        setAppList(res.data.apps || []);
        setSelectAppVisible(true);
        setAppUserModalVisible(false);
      } else {
        localStorage.setItem('portal_token', res.data.token);
        localStorage.setItem('portal_email', values.email);
        rememberApp(res.data.apps?.[0]);
        message.success('登录成功');
        setAppUserModalVisible(false);
        appUserLoginForm.resetFields();
        window.location.href = '/portal/dashboard';
      }
    } catch {
      loadCaptcha();
    } finally {
      setAppUserLoading(false);
    }
  };

  const handleSelectApp = async (appId: number) => {
    if (selectAppPending !== null) return;
    setSelectAppPending(appId);
    try {
      localStorage.setItem('portal_token', tempToken);
      const res = await portalAuthApi.selectApp(appId);
      if (res?.data) {
        localStorage.setItem('portal_token', res.data);
        rememberApp(appList.find(app => app.appId === appId));
      }
      message.success('登录成功');
      setSelectAppVisible(false);
      window.location.href = '/portal/dashboard';
    } catch {
      // Request errors are shown by the shared portal client.
    } finally { setSelectAppPending(null); }
  };

  const securityCode = siteInfo.publicSecurityRecordNo.replace(/\D/g, '');
  const registrations = [
    { text: siteInfo.icpRecordNo, href: 'https://beian.miit.gov.cn/#/Integrated/index', title: '工信部 ICP 备案查询' },
    { text: siteInfo.publicSecurityRecordNo, href: securityCode
      ? `https://beian.mps.gov.cn/#/query/webSearch?code=${securityCode}`
      : 'https://beian.mps.gov.cn/', title: '公安机关联网备案查询' },
    { text: siteInfo.icpLicenseNo, href: 'https://dxzhgl.miit.gov.cn/', title: '电信业务经营许可证查询' },
  ].filter(record => record.text);

  const loginActions = (
    <div className="home-entrances">
      <button type="button" onClick={() => { setNavigationOpen(false); setLoginModalVisible(true); }}><CodeOutlined aria-hidden="true" />开发者登录</button>
      <button type="button" aria-label="应用用户登录" onClick={() => { setNavigationOpen(false); handleAppUserLogin(); }}><UserOutlined aria-hidden="true" />用户登录</button>
    </div>
  );

  return (
    <div className="cg-home">
      <header className="home-top" onKeyDown={event => {
        if (event.key === 'Escape' && navigationOpen) {
          setNavigationOpen(false);
          event.currentTarget.querySelector<HTMLButtonElement>('.home-menu-toggle')?.focus();
        }
      }}>
        <div className="home-wrap">
          <a className="home-brand" href="/"><img src="/favicon.svg" alt="" />CipherGate</a>
          <button type="button" className="home-menu-toggle" aria-label={navigationOpen ? '收起网站导航' : '展开网站导航'}
            aria-expanded={navigationOpen} aria-controls="home-navigation" onClick={() => setNavigationOpen(open => !open)}>
            {navigationOpen ? <CloseOutlined /> : <MenuOutlined />}
          </button>
          <nav id="home-navigation" aria-label="网站导航" data-open={navigationOpen} onClick={() => setNavigationOpen(false)}>
            <a href="#capabilities">产品能力</a>
            <a href="#scenarios">应用场景</a>
            <a href="#integration">接入与管理</a>
          </nav>
          <div className="home-reference">
            <a href={repository} aria-label="GitHub" target="_blank" rel="noopener noreferrer"><GithubOutlined /><span>GitHub</span></a>
            <a href={docs}><BookOutlined />使用文档</a>
          </div>
        </div>
      </header>
      <main>
        <section className="home-hero" aria-labelledby="home-title">
          <div className="home-wrap">
            <div className="home-copy">
              <h1 id="home-title">企业级应用授权<br /><span>与身份管理平台</span></h1>
              <p>CipherGate 将账号认证、卡密授权与版本分发集中在一个平台，帮助团队管理多个应用的用户和访问权限。</p>
              {loginActions}
              <div className="home-help"><span>用户登录后可查看会员期限和订单。 </span><a href="/portal/recovery">找回密码</a></div>
            </div>
            <img src={gateway} className="home-gateway" width="760" height="600" alt="" fetchPriority="high" />
          </div>
        </section>
        <section id="capabilities" className="home-wrap home-capabilities" aria-labelledby="capabilities-title">
          <div className="home-section-head">
            <h2 id="capabilities-title">产品能力</h2>
            <a href={`${docs}developer/`}>开发者指南 <ArrowRightOutlined /></a>
          </div>
          <div className="home-capability-list">
            {capabilities.map(({ icon: Icon, title, text, path }) => (
              <a key={title} href={`${docs}developer/${path}.html`}>
                <Icon className="capability-icon" />
                <h3>{title} <RightOutlined /></h3>
                <p>{text}</p>
              </a>
            ))}
          </div>
        </section>
        <HomeShowcase docs={docs} />
        <section className="home-wrap home-guides" aria-label="登录入口">
          <h2>开始使用 CipherGate</h2>
          {loginActions}
        </section>
      </main>
      <footer className="home-bottom">
        <div className="home-wrap">
          <a className="home-brand" href="/"><img src="/favicon.svg" alt="" />CipherGate</a>
          <nav aria-label="用户服务和开发资源">
            <a href={`${docs}portal/`}><ReadOutlined />用户指南</a>
            <a href={`${docs}developer/`}><CodeOutlined />开发者指南</a>
            <a href={`${repository}/releases`} target="_blank" rel="noopener noreferrer"><HistoryOutlined />更新日志</a>
            <a href={repository} target="_blank" rel="noopener noreferrer"><GithubOutlined />GitHub</a>
          </nav>
          <div className="home-legal">
            <span>© {new Date().getFullYear()} CipherGate by AYssu</span>
            {registrations.length > 0 && <div className="home-registrations">
              {registrations.map(({ text, href, title }) => (
                <a key={title} title={title} href={href} target="_blank" rel="noopener noreferrer">{text}</a>
              ))}
            </div>}
          </div>
        </div>
      </footer>

      <ConfigProvider theme={{ token: { colorPrimary: '#175bc1', colorText: '#172b42', colorBorder: '#d8e0e9', borderRadius: 7 } }}>
        <Modal
          {...modalProps}
          title={<h2>开发者登录</h2>}
          open={loginModalVisible}
          onCancel={() => setLoginModalVisible(false)}
        >
          <Tabs
            className="public-service-mode"
            activeKey={loginMode}
            onChange={(key) => setLoginMode(key as 'github' | 'password')}
            items={[
              {
                key: 'github',
                label: 'GitHub',
                children: (
                  <Button type="primary" icon={<GithubOutlined />} block onClick={handleGithubLogin}>
                    使用 GitHub 登录
                  </Button>
                ),
              },
              {
                key: 'password',
                label: '密码登录',
                children: (
                  <Form name="developer" form={passwordLoginForm} requiredMark={false} layout="vertical" onFinish={handlePasswordLogin}>
                    <Form.Item name="login" label="GitHub 账号名" rules={[{ required: true, message: '请输入 GitHub 账号名' }]}>
                      <Input prefix={<UserOutlined />} placeholder="GitHub 账号名" autoComplete="username" />
                    </Form.Item>
                    <Form.Item name="password" label="平台密码" rules={[{ required: true, message: '请输入密码' }]}>
                      <Input.Password prefix={<LockOutlined />} placeholder="密码" autoComplete="current-password" />
                    </Form.Item>
                    <Button type="primary" htmlType="submit" loading={passwordLoginLoading} block>登录</Button>
                    <p className="public-service-help">还没有平台密码？请先通过 GitHub 登录，再到个人资料中设置。</p>
                  </Form>
                ),
              },
            ]}
          />
        </Modal>

        <Modal
          {...modalProps}
          title={<h2>系统初始化配置</h2>}
          open={initModalVisible}
          closable={false}
          maskClosable={false}
          keyboard={false}
          width={510}
        >
          <p className="public-service-note">首次使用请配置 GitHub 登录。回调地址须与 GitHub OAuth App 中的设置一致。</p>
          <Form
            form={initForm}
            layout="vertical"
            onFinish={handleInitSubmit}
            initialValues={{
              redirectUri: `${window.location.origin}/api/login/oauth2/code/github`,
              frontendUrl: `${window.location.origin}/dashboard`,
            }}
          >
            <Form.Item label="GitHub OAuth2 Client ID" name="clientId" rules={[{ required: true, message: '请输入 Client ID' }]}>
              <Input placeholder="请输入 GitHub OAuth2 Client ID" />
            </Form.Item>
            <Form.Item label="GitHub OAuth2 Client Secret" name="clientSecret" rules={[{ required: true, message: '请输入 Client Secret' }]}>
              <Input.Password placeholder="请输入 GitHub OAuth2 Client Secret" />
            </Form.Item>
            <Form.Item label="回调地址 (Redirect URI)" name="redirectUri" rules={[{ required: true, message: '请输入 Redirect URI' }]}>
              <Input placeholder="请输入 Redirect URI" />
            </Form.Item>
            <Form.Item label="前端地址" name="frontendUrl" rules={[{ required: true, message: '请输入前端地址' }]} tooltip="登录成功后重定向的前端地址">
              <Input placeholder="请输入前端地址" />
            </Form.Item>
            <Button type="primary" htmlType="submit" block loading={loading}>完成初始化</Button>
          </Form>
        </Modal>

        <Modal
          {...modalProps}
          title={<h2>应用用户登录</h2>}
          open={appUserModalVisible}
          onCancel={() => { setAppUserModalVisible(false); appUserLoginForm.resetFields(); }}
        >
          <Form form={appUserLoginForm} requiredMark={false} layout="vertical" onFinish={handleAppUserLoginSubmit}>
            <Form.Item
              name="email"
              label="邮箱"
              rules={[{ required: true, message: '请输入邮箱' }, { type: 'email', message: '邮箱格式不正确' }]}
            >
              <Input prefix={<MailOutlined />} placeholder="邮箱地址" autoComplete="email" inputMode="email" />
            </Form.Item>
            <Form.Item name="password" label="密码" rules={[{ required: true, message: '请输入密码' }]}>
              <Input.Password prefix={<LockOutlined />} placeholder="密码" autoComplete="current-password" />
            </Form.Item>
            <Form.Item label="图形验证码" htmlFor="captchaCode">
              <div className="public-service-row">
                <Form.Item name="captchaCode" noStyle rules={[{ required: true, message: '请输入验证码' }]}>
                  <Input prefix={<KeyOutlined />} placeholder="验证码" aria-label="图形验证码" autoComplete="off" />
                </Form.Item>
                <CaptchaImage
                  image={captchaUrl}
                  failed={!captchaLoading && !captchaUrl}
                  loading={captchaLoading}
                  onRefresh={loadCaptcha}
                  onError={() => { setCaptchaUrl(''); setCaptchaId(''); }}
                />
              </div>
            </Form.Item>
            <Button type="primary" htmlType="submit" loading={appUserLoading} disabled={!captchaId} block>登录</Button>
          </Form>
          <div className="public-service-actions public-service-actions--center"><a href="/portal/recovery">忘记密码？</a></div>
        </Modal>

        <Modal
          {...modalProps}
          title={<h2>选择应用</h2>}
          open={selectAppVisible}
          onCancel={() => setSelectAppVisible(false)}
        >
          <div className="home-apps">
            {appList.map((app) => (
              <Button
                key={app.appId}
                icon={<AppstoreOutlined />}
                onClick={() => handleSelectApp(app.appId)}
                aria-label={`进入${app.appName || `应用 #${app.appId}`}`}
                disabled={selectAppPending !== null}
                loading={selectAppPending === app.appId}
              >
                {app.appName || `应用 #${app.appId}`}
              </Button>
            ))}
          </div>
        </Modal>
      </ConfigProvider>
    </div>
  );
};

export default Home;
