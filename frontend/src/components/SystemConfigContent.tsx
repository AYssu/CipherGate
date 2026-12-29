import { sessionApi } from '../utils/sessionApi';
import React, { useCallback, useEffect, useState } from 'react';
import { Button, Card, Checkbox, Col, Form, Input, InputNumber, Row, Space, Spin, Switch, Tabs, Typography, Upload, message, Grid, Tag, Select, Divider } from 'antd';
import { UploadOutlined, ApiOutlined, CheckCircleOutlined, CloseCircleOutlined } from '@ant-design/icons';
import { systemApi } from '../services';
import CardRelaySettings from './CardRelaySettings';
import DeveloperRegistrationSettings from './DeveloperRegistrationSettings';
import type { SystemSettings } from '../services/systemService';

const { Title, Text } = Typography;

interface PaymentConfigPayload {
  epayUrl?: string;
  epayPid?: string;
  epayKey?: string;
  epayNotifyUrl?: string;
  epayReturnUrl?: string;
  successRedirectUrl?: string;
  portalNotifyUrl?: string;
  portalReturnUrl?: string;
  portalSuccessUrl?: string;
}

interface ProxyTestResponse {
  googleStatus?: number;
  googlestatus?: number;
  googleReachable?: boolean;
  ipReachable?: boolean;
  ipreachable?: boolean;
  githubreachable?: boolean;
  apireachable?: boolean;
  githublatencyMs?: number;
  apilatencyMs?: number;
  publicIp?: string;
  publicip?: string;
  proxyType?: string;
  proxytype?: string;
}

const getErrorMessage = (error: unknown, fallback: string): string => {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const value = (error as { message?: unknown }).message;
    if (typeof value === 'string' && value) return value;
  }
  return fallback;
};

const isFormValidationError = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'errorFields' in error;

const SystemConfigContent: React.FC = () => {
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [geoIpSaving, setGeoIpSaving] = useState(false);
  const [ip2RegionSaving, setIp2RegionSaving] = useState(false);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [githubForm] = Form.useForm();
  const [siteForm] = Form.useForm();
  const [emailForm] = Form.useForm();
  const [paymentForm] = Form.useForm();
  const [paymentSaving, setPaymentSaving] = useState(false);
  const [inviteForm] = Form.useForm();
  const [inviteSaving, setInviteSaving] = useState(false);
  const [proxyForm] = Form.useForm();
  const [proxySaving, setProxySaving] = useState(false);
  const [proxyTesting, setProxyTesting] = useState(false);
  const [proxyPasswordSet, setProxyPasswordSet] = useState(false);
  const [proxyTestResult, setProxyTestResult] = useState<{
    success: boolean;
    googleStatus: number;
    publicIp: string;
    githubLatency: number;
    apiLatency: number;
    proxyType?: string;
  } | null>(null);
  const [activeTab, setActiveTab] = useState(() => {
    const hash = window.location.hash.replace('#', '');
    const validTabs = ['github', 'site', 'email', 'payment', 'proxy', 'invite', 'registration', 'card-relay'];
    return validTabs.includes(hash) ? hash : 'github';
  });

  const handleTabChange = (key: string) => {
    setActiveTab(key);
    window.location.hash = key;
  };

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const response = await systemApi.getSystemSettings();
      const data: SystemSettings = response.data;
      setSettings(data);
      githubForm.setFieldsValue({
        clientId: data.githubClientId || '',
        clientSecret: '',
        redirectUri: data.githubRedirectUri || '',
        frontendUrl: data.frontendUrl || ''
      });
      siteForm.setFieldsValue({
        publicSecurityRecordNo: data.sitePublicSecurityRecordNo || '',
        icpLicenseNo: data.siteIcpLicenseNo || '',
        icpRecordNo: data.siteIcpRecordNo || ''
      });
      emailForm.setFieldsValue({
        smtpHost: data.emailSmtpHost || '',
        smtpPort: data.emailSmtpPort || '',
        smtpUsername: data.emailSmtpUsername || '',
        smtpPassword: '',
        fromEmail: data.emailFrom || '',
        fromDisplayName: data.emailFromDisplayName || '',
        enabled: !!data.emailEnabled
      });
      // 加载支付配置
      try {
        const payRes = await systemApi.getPaymentConfig();
        const payData = payRes.data;
        paymentForm.setFieldsValue({
          epayUrl: payData?.epayUrl || '',
          epayPid: payData?.epayPid || '',
          epayKey: '',
          epayNotifyUrl: payData?.epayNotifyUrl || '',
          epayReturnUrl: payData?.epayReturnUrl || '',
          successRedirectUrl: payData?.successRedirectUrl || '/user/balance',
          portalNotifyUrl: payData?.portalNotifyUrl || '',
          portalReturnUrl: payData?.portalReturnUrl || '',
          portalSuccessUrl: payData?.portalSuccessUrl || '',
        });
      } catch (error) {
        console.warn('加载支付配置失败:', error);
      }
      // 加载邀请配置
      try {
        const inviteRes = await systemApi.getInviteConfig();
        const inviteData = inviteRes.data;
        inviteForm.setFieldsValue({
          enabled: inviteData?.enabled !== false,
          maxCount: inviteData?.maxCount ?? 20,
          rewardAmount: inviteData?.rewardAmount != null ? inviteData.rewardAmount / 100 : 3,
        });
      } catch (error) {
        console.warn('加载邀请配置失败:', error);
      }
      // 加载代理配置
      try {
        const proxyRes = await systemApi.getOAuth2ProxySettings();
        const proxyData = proxyRes.data;
        setProxyPasswordSet(!!proxyData?.passwordSet);
        proxyForm.setFieldsValue({
          enabled: !!proxyData?.enabled,
          host: proxyData?.host || '',
          port: proxyData?.port || '1080',
          username: proxyData?.username || '',
          password: '',
          type: proxyData?.type || 'socks5',
        });
      } catch (error) {
        console.warn('加载代理配置失败:', error);
      }
    } catch (error) {
      console.error('加载系统配置失败:', error);
      message.error('加载系统配置失败');
    } finally {
      setLoading(false);
    }
  }, [githubForm, siteForm, emailForm, paymentForm, inviteForm, proxyForm]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const submitGithub = async () => {
    try {
      const values = await githubForm.validateFields();
      setSaving(true);
      await systemApi.updateGithubSettings(values);
      message.success('GitHub 配置已保存');
      githubForm.setFieldValue('clientSecret', '');
      await loadSettings();
    } catch (error) {
      if (!isFormValidationError(error)) {
        message.error(getErrorMessage(error, '保存 GitHub 配置失败'));
      }
    } finally {
      setSaving(false);
    }
  };

  const submitSite = async () => {
    try {
      const values = await siteForm.validateFields();
      setSaving(true);
      await systemApi.updateSiteSettings(values);
      message.success('备案信息已保存');
      await loadSettings();
    } catch (error) {
      if (!isFormValidationError(error)) {
        message.error(getErrorMessage(error, '保存备案信息失败'));
      }
    } finally {
      setSaving(false);
    }
  };

  const [testRecipient, setTestRecipient] = useState('');
  const [testingEmail, setTestingEmail] = useState(false);
  const testEmailLock = React.useRef(false);
  const testEmail = async () => {
    if (testEmailLock.current) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testRecipient.trim())) { message.error('请输入有效的测试收件邮箱'); return; }
    testEmailLock.current = true; setTestingEmail(true);
    try {
      await sessionApi('/api/config/settings/email/test', { method: 'POST', headers: { 'Content-Type':'application/json' }, body: JSON.stringify({ recipient: testRecipient.trim() }) });
      message.success('测试邮件已提交，请检查收件箱及垃圾邮件');
    } catch (failure) { message.error(getErrorMessage(failure, '发送测试邮件失败')); }
    finally { testEmailLock.current = false; setTestingEmail(false); }
  };

  const submitEmail = async () => {
    try {
      const values = await emailForm.validateFields();
      setSaving(true);
      await systemApi.updateEmailSettings(values);
      message.success('邮箱配置已保存');
      emailForm.setFieldValue('smtpPassword', '');
      await loadSettings();
    } catch (error) {
      if (!isFormValidationError(error)) {
        message.error(getErrorMessage(error, '保存邮箱配置失败'));
      }
    } finally {
      setSaving(false);
    }
  };

  const submitPayment = async () => {
    try {
      const values = await paymentForm.validateFields();
      setPaymentSaving(true);
      const data: PaymentConfigPayload = {};
      if (values.epayUrl) data.epayUrl = values.epayUrl;
      if (values.epayPid) data.epayPid = values.epayPid;
      if (values.epayKey) data.epayKey = values.epayKey;
      if (values.epayNotifyUrl) data.epayNotifyUrl = values.epayNotifyUrl;
      if (values.epayReturnUrl) data.epayReturnUrl = values.epayReturnUrl;
      if (values.successRedirectUrl) data.successRedirectUrl = values.successRedirectUrl;
      if (values.portalNotifyUrl) data.portalNotifyUrl = values.portalNotifyUrl;
      if (values.portalReturnUrl) data.portalReturnUrl = values.portalReturnUrl;
      if (values.portalSuccessUrl) data.portalSuccessUrl = values.portalSuccessUrl;
      await systemApi.updatePaymentConfig(data);
      message.success('支付配置已保存');
      paymentForm.setFieldValue('epayKey', '');
      await loadSettings();
    } catch (error) {
      if (!isFormValidationError(error)) {
        message.error(getErrorMessage(error, '保存支付配置失败'));
      }
    } finally {
      setPaymentSaving(false);
    }
  };

  const submitInvite = async () => {
    try {
      const values = await inviteForm.validateFields();
      setInviteSaving(true);
      await systemApi.updateInviteConfig({
        enabled: values.enabled,
        maxCount: values.maxCount,
        rewardAmount: Math.round(values.rewardAmount * 100),
      });
      message.success('邀请配置已保存');
      await loadSettings();
    } catch (error) {
      if (!isFormValidationError(error)) {
        message.error(getErrorMessage(error, '保存邀请配置失败'));
      }
    } finally {
      setInviteSaving(false);
    }
  };

  const submitProxy = async () => {
    try {
      const values = await proxyForm.validateFields();
      setProxySaving(true);
      const clearPassword = values.clearPassword === true;
      await systemApi.updateOAuth2ProxySettings({
        enabled: values.enabled,
        host: values.host,
        port: values.port,
        username: values.username,
        password: clearPassword ? undefined : values.password || undefined,
        clearPassword,
        type: values.type,
      });
      message.success('代理配置已保存');
      proxyForm.setFieldValue('password', '');
      proxyForm.setFieldValue('clearPassword', false);
      setProxyTestResult(null);
      await loadSettings();
    } catch (error) {
      if (!isFormValidationError(error)) {
        message.error(getErrorMessage(error, '保存代理配置失败'));
      }
    } finally {
      setProxySaving(false);
    }
  };

  const testProxy = async () => {
    try {
      setProxyTesting(true);
      setProxyTestResult(null);
      const values = await proxyForm.validateFields();
      const clearPassword = values.clearPassword === true;
      const res = await systemApi.testOAuth2Proxy({
        enabled: values.enabled === true,
        host: values.host || '',
        port: String(values.port || ''),
        username: values.username || '',
        password: clearPassword ? undefined : values.password || undefined,
        passwordSet: proxyPasswordSet,
        clearPassword,
        type: values.type || 'socks5',
      });
      const raw = res as unknown;
      const data = typeof raw === 'object' && raw !== null && 'data' in raw
        ? (raw as { data?: ProxyTestResponse }).data
        : raw as ProxyTestResponse | undefined;
      const githubReachable = data?.githubreachable;
      const apiReachable = data?.apireachable;
      const googleStatus = data?.googleStatus ?? data?.googlestatus ?? -1;
      const googleReachable = data?.googleReachable ?? (googleStatus >= 200 && googleStatus < 400);
      const ipReachable = !!data?.ipReachable || !!data?.ipreachable;
      const passed = !!googleReachable && ipReachable && !!githubReachable && !!apiReachable;
      setProxyTestResult({
        success: passed,
        googleStatus,
        publicIp: data?.publicIp || data?.publicip || '',
        githubLatency: data?.githublatencyMs ?? -1,
        apiLatency: data?.apilatencyMs ?? -1,
        proxyType: data?.proxyType || data?.proxytype,
      });
      if (passed) {
        message.success('代理连通性测试通过');
      } else {
        message.error('代理连通性测试失败，请检查代理配置');
      }
    } catch (error) {
      setProxyTestResult({ success: false, googleStatus: -1, publicIp: '', githubLatency: -1, apiLatency: -1 });
      message.error(getErrorMessage(error, '代理连通性测试失败'));
    } finally {
      setProxyTesting(false);
    }
  };

  const toggleGeoIp = async (enabled: boolean) => {
    try {
      setGeoIpSaving(true);
      await systemApi.updateGeoIpSettings({ enabled });
      message.success(enabled ? '已开启 IP 解析' : '已关闭 IP 解析');
      await loadSettings();
    } catch (error) {
      message.error(getErrorMessage(error, '更新 IP 解析开关失败'));
    } finally {
      setGeoIpSaving(false);
    }
  };

  const uploadGeoDb = async (dbType: 'country' | 'city', file: File) => {
    try {
      setGeoIpSaving(true);
      await systemApi.uploadGeoIpDb(dbType, file);
      message.success(`${dbType === 'country' ? '国家库' : '城市库'}上传成功`);
      await loadSettings();
    } catch (error) {
      message.error(getErrorMessage(error, '上传失败'));
    } finally {
      setGeoIpSaving(false);
    }
    return false;
  };

  const toggleIp2Region = async (enabled: boolean) => {
    try {
      setIp2RegionSaving(true);
      await systemApi.updateIp2RegionSettings({ enabled });
      message.success(enabled ? '已开启 ip2region' : '已关闭 ip2region');
      await loadSettings();
    } catch (error) {
      message.error(getErrorMessage(error, '更新 ip2region 开关失败'));
    } finally {
      setIp2RegionSaving(false);
    }
  };

  const uploadIp2RegionDb = async (file: File) => {
    try {
      setIp2RegionSaving(true);
      await systemApi.uploadIp2RegionDb(file);
      message.success('ip2region 数据库上传成功');
      await loadSettings();
    } catch (error) {
      message.error(getErrorMessage(error, '上传失败'));
    } finally {
      setIp2RegionSaving(false);
    }
    return false;
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: 320 }}>
        <Spin size="large" />
      </div>
    );
  }

  return (
    <Card>
      <Title level={isMobile ? 5 : 4} style={{ marginTop: 0 }}>系统配置</Title>
      <Tabs
        tabPosition={isMobile ? 'top' : 'top'}
        size={isMobile ? 'small' : 'middle'}
        activeKey={activeTab}
        onChange={handleTabChange}
        items={[
          { key: 'card-relay', label: '应用接口调用白名单', children: <CardRelaySettings /> },
          {
            key: 'github',
            label: 'GitHub 配置',
            children: (
              <Form form={githubForm} layout="vertical">
                <Row gutter={isMobile ? [0, 0] : 16}>
                  <Col span={isMobile ? 24 : 12}>
                    <Form.Item name="clientId" label="Client ID" rules={[{ required: true, message: '请输入 Client ID' }]}>
                      <Input placeholder="GitHub OAuth2 Client ID" />
                    </Form.Item>
                  </Col>
                  <Col span={isMobile ? 24 : 12}>
                    <Form.Item name="clientSecret" label="Client Secret（不填则保持不变）">
                      <Input.Password placeholder="GitHub OAuth2 Client Secret" />
                    </Form.Item>
                  </Col>
                </Row>
                <Row gutter={isMobile ? [0, 0] : 16}>
                  <Col span={isMobile ? 24 : 12}>
                    <Form.Item name="redirectUri" label="Redirect URI" rules={[{ required: true, message: '请输入 Redirect URI' }]}>
                      <Input placeholder="http://localhost:8080/login/oauth2/code/github" />
                    </Form.Item>
                  </Col>
                  <Col span={isMobile ? 24 : 12}>
                    <Form.Item name="frontendUrl" label="前端地址" rules={[{ required: true, message: '请输入前端地址' }]}>
                      <Input placeholder="http://localhost:5173/dashboard" />
                    </Form.Item>
                  </Col>
                </Row>
                <Space>
                  <Button type="primary" loading={saving} onClick={submitGithub}>保存 GitHub 配置</Button>
                </Space>
              </Form>
            )
          },
          {
            key: 'site',
            label: '备案信息',
            children: (
              <Form form={siteForm} layout="vertical">
                <Row gutter={isMobile ? [0, 0] : 16}>
                  <Col span={isMobile ? 24 : 12}>
                    <Form.Item name="publicSecurityRecordNo" label="公网安备号">
                      <Input placeholder="京公网安备11000002000001号" />
                    </Form.Item>
                  </Col>
                  <Col span={isMobile ? 24 : 12}>
                    <Form.Item name="icpLicenseNo" label="ICP证号">
                      <Input placeholder="京ICP证030173号" />
                    </Form.Item>
                  </Col>
                </Row>
                <Row gutter={isMobile ? [0, 0] : 16}>
                  <Col span={isMobile ? 24 : 12}>
                    <Form.Item name="icpRecordNo" label="ICP备案号（可选）">
                      <Input placeholder="京ICP备xxxxxxx号" />
                    </Form.Item>
                  </Col>
                </Row>
                <Space>
                  <Button type="primary" loading={saving} onClick={submitSite}>保存备案配置</Button>
                </Space>
              </Form>
            )
          },
          {
            key: 'email',
            label: '邮箱配置',
            children: (
              <Form form={emailForm} layout="vertical">
                <Row gutter={isMobile ? [0, 0] : 16}>
                  <Col span={isMobile ? 24 : 8}>
                    <Form.Item name="smtpHost" label="SMTP Host">
                      <Input placeholder="smtp.example.com" />
                    </Form.Item>
                  </Col>
                  <Col span={isMobile ? 24 : 4}>
                    <Form.Item name="smtpPort" label="SMTP Port">
                      <Input placeholder="465/587" />
                    </Form.Item>
                  </Col>
                  <Col span={isMobile ? 24 : 12}>
                    <Form.Item name="smtpUsername" label="SMTP 用户名">
                      <Input placeholder="username@example.com" />
                    </Form.Item>
                  </Col>
                </Row>
                <Row gutter={isMobile ? [0, 0] : 16}>
                  <Col span={isMobile ? 24 : 8}>
                    <Form.Item name="smtpPassword" label="SMTP 密码（不填则保持不变）">
                      <Input.Password placeholder="******" />
                    </Form.Item>
                  </Col>
                  <Col span={isMobile ? 24 : 8}>
                    <Form.Item name="fromEmail" label="发件人邮箱">
                      <Input placeholder="noreply@example.com" />
                    </Form.Item>
                  </Col>
                  <Col span={isMobile ? 24 : 8}>
                    <Form.Item name="enabled" label="启用邮箱通知" valuePropName="checked">
                      <Switch />
                    </Form.Item>
                  </Col>
                </Row>
                <Row gutter={isMobile ? [0, 0] : 16}>
                  <Col span={24}>
                    <Form.Item
                      name="fromDisplayName"
                      label="发件人显示名称（可选）"
                      tooltip="收件人列表里看到的名称，可中文；真实发信地址仍为上方「发件人邮箱」"
                    >
                      <Input placeholder="例如 CipherGate 或 公司名称" maxLength={100} />
                    </Form.Item>
                  </Col>
                </Row>
                <Space align="center" direction={isMobile ? 'vertical' : 'horizontal'} style={{ width: isMobile ? '100%' : undefined }}>
                  <Button type="primary" loading={saving} onClick={submitEmail} block={isMobile}>保存邮箱配置</Button>
                  <Text type="secondary">
                    当前密码状态：{settings?.emailPasswordSet ? '已设置' : '未设置'}
                  </Text>
                </Space>
                <Divider />
                <Form.Item label="测试收件邮箱" extra="使用已保存的配置发送；更改配置后请先保存。">
                  <Input type="email" autoComplete="email" value={testRecipient} maxLength={254} onChange={event => setTestRecipient(event.target.value)} disabled={testingEmail} placeholder="请输入测试收件邮箱" />
                </Form.Item>
                <Button onClick={() => void testEmail()} loading={testingEmail} disabled={saving}>发送测试邮件</Button>
              </Form>
            )
          },
          {
            key: 'payment',
            label: '支付配置',
            children: (
              <Form form={paymentForm} layout="vertical">
                <Row gutter={isMobile ? [0, 0] : 16}>
                  <Col span={isMobile ? 24 : 12}>
                    <Form.Item name="epayUrl" label="SK 支付网关地址" rules={[{ required: true, message: '请输入接口地址' }]}>
                      <Input placeholder="https://pay.ayssu.com" />
                    </Form.Item>
                  </Col>
                  <Col span={isMobile ? 24 : 12}>
                    <Form.Item name="epayPid" label="商户ID (PID)" rules={[{ required: true, message: '请输入商户ID' }]}>
                      <Input placeholder="10001" />
                    </Form.Item>
                  </Col>
                </Row>
                <Row gutter={isMobile ? [0, 0] : 16}>
                  <Col span={isMobile ? 24 : 12}>
                    <Form.Item name="epayKey" label="商户密钥（不填则保持不变）">
                      <Input.Password placeholder="输入密钥" />
                    </Form.Item>
                  </Col>
                </Row>
                <Row gutter={isMobile ? [0, 0] : 16}>
                  <Col span={isMobile ? 24 : 12}>
                    <Form.Item name="epayNotifyUrl" label="异步回调地址" rules={[{ required: true, message: '请输入回调地址' }]}>
                      <Input placeholder="https://你的域名/api/payment/notify" />
                    </Form.Item>
                  </Col>
                  <Col span={isMobile ? 24 : 12}>
                    <Form.Item name="epayReturnUrl" label="同步跳转地址" rules={[{ required: true, message: '请输入跳转地址' }]}>
                      <Input placeholder="https://你的域名/api/payment/return" />
                    </Form.Item>
                  </Col>
                </Row>
                <Row gutter={isMobile ? [0, 0] : 16}>
                  <Col span={isMobile ? 24 : 12}>
                    <Form.Item name="successRedirectUrl" label="支付成功跳转地址" tooltip="支付成功后前端跳转的页面地址">
                      <Input placeholder="/user/balance" />
                    </Form.Item>
                  </Col>
                </Row>
                <div style={{ borderTop: '1px solid #f0f0f0', paddingTop: 16, marginTop: 8, marginBottom: 16 }}>
                  <Text strong style={{ fontSize: 14 }}>终端用户门户支付配置</Text>
                  <div style={{ marginTop: 4 }}>
                    <Text type="secondary" style={{ fontSize: 12 }}>以下配置供终端用户（应用用户）购买会员使用，应用创建者只需配置支付域名、商户ID和密钥</Text>
                  </div>
                </div>
                <Row gutter={isMobile ? [0, 0] : 16}>
                  <Col span={isMobile ? 24 : 12}>
                    <Form.Item name="portalNotifyUrl" label="门户异步回调地址" rules={[{ required: true, message: '请输入回调地址' }]} tooltip="支付网关服务器主动调用，用于验签和更新订单状态">
                      <Input placeholder="http://你的域名:8080/api/portal/payment/notify" />
                    </Form.Item>
                  </Col>
                  <Col span={isMobile ? 24 : 12}>
                    <Form.Item name="portalReturnUrl" label="门户同步跳转地址" tooltip="支付完成后浏览器跳转，后端验签处理订单后跳转到成功页面">
                      <Input placeholder="http://你的域名:8080/api/portal/payment/return" />
                    </Form.Item>
                  </Col>
                </Row>
                <Row gutter={isMobile ? [0, 0] : 16}>
                  <Col span={isMobile ? 24 : 12}>
                    <Form.Item name="portalSuccessUrl" label="门户支付成功跳转地址" tooltip="同步回调处理完成后跳转的前端页面地址（不含支付参数的干净URL）">
                      <Input placeholder="http://你的域名:5173/portal/orders" />
                    </Form.Item>
                  </Col>
                </Row>
                <Space align="center" direction={isMobile ? 'vertical' : 'horizontal'} style={{ width: isMobile ? '100%' : undefined }}>
                  <Button type="primary" loading={paymentSaving} onClick={submitPayment} block={isMobile}>保存支付配置</Button>
                  <Text type="secondary">使用 SK 支付 HMAC-SHA256 协议，填写网关根地址；不支持旧 MD5 易支付接口</Text>
                </Space>
              </Form>
            )
          },
          {
            key: 'geoip',
            label: 'IP解析',
            children: (
              <Space direction="vertical" size={16} style={{ width: '100%' }}>
                <Title level={5}>ip2region（推荐）</Title>
                <Text type="secondary">
                  ip2region 是一个离线IP地址定位库，支持中国IP精准定位，数据库文件约7MB，查询速度极快。
                </Text>
                <div style={{ padding: '8px 12px', background: '#f6f8fa', borderRadius: 6, border: '1px solid #d0d7de' }}>
                  <Text strong>下载地址：</Text>
                  <br />
                  <Text>
                    <a href="https://github.com/lionsoul2014/ip2region/tree/master/data" target="_blank" rel="noopener noreferrer">
                      https://github.com/lionsoul2014/ip2region/tree/master/data
                    </a>
                  </Text>
                  <br />
                  <Text type="secondary">下载 ip2region.xdb 文件，上传到此处即可。</Text>
                </div>
                <Row gutter={isMobile ? [0, 8] : 16} align="middle">
                  <Col span={isMobile ? 16 : 8}>
                    <Text>启用 ip2region</Text>
                  </Col>
                  <Col span={isMobile ? 8 : 16}>
                    <Switch
                      checked={!!settings?.ip2RegionEnabled}
                      loading={ip2RegionSaving}
                      onChange={toggleIp2Region}
                    />
                  </Col>
                </Row>
                <Row gutter={isMobile ? [0, 16] : 16}>
                  <Col span={isMobile ? 24 : 12}>
                    <Space>
                      <Text>ip2region 数据库：</Text>
                      <Text type={settings?.ip2RegionUploaded ? 'success' : 'secondary'}>
                        {settings?.ip2RegionUploaded ? '已上传' : '未上传'}
                      </Text>
                    </Space>
                    <div style={{ marginTop: 8 }}>
                      <Upload
                        accept=".xdb"
                        showUploadList={false}
                        beforeUpload={(file) => uploadIp2RegionDb(file)}
                      >
                        <Button icon={<UploadOutlined />} loading={ip2RegionSaving} block={isMobile}>上传 ip2region.xdb</Button>
                      </Upload>
                    </div>
                  </Col>
                </Row>
                <Text type={settings?.ip2RegionReady ? 'success' : 'warning'}>
                  当前状态：{settings?.ip2RegionReady ? '就绪' : '未就绪'}
                  {settings?.ip2RegionLastError ? `（${settings.ip2RegionLastError}）` : ''}
                </Text>

                <Title level={5}>MaxMind GeoIP（备用）</Title>
                <Text type="secondary">
                  MaxMind GeoIP2 是国际通用的IP地理定位库，需要同时上传 Country 和 City 两个数据库文件。
                </Text>
                <div style={{ padding: '8px 12px', background: '#f6f8fa', borderRadius: 6, border: '1px solid #d0d7de' }}>
                  <Text strong>下载地址：</Text>
                  <br />
                  <Text>
                    <a href="https://dev.maxmind.com/geoip/geolite2-free-geolocation-data" target="_blank" rel="noopener noreferrer">
                      https://dev.maxmind.com/geoip/geolite2-free-geolocation-data
                    </a>
                  </Text>
                  <br />
                  <Text type="secondary">
                    需要注册 MaxMind 账号（免费），下载 GeoLite2 Country 和 GeoLite2 City 的 .mmdb 格式文件。
                  </Text>
                </div>
                <Row gutter={isMobile ? [0, 8] : 16} align="middle">
                  <Col span={isMobile ? 16 : 8}>
                    <Text>启用 MaxMind GeoIP</Text>
                  </Col>
                  <Col span={isMobile ? 8 : 16}>
                    <Switch
                      checked={!!settings?.geoIpEnabled}
                      loading={geoIpSaving}
                      onChange={toggleGeoIp}
                    />
                  </Col>
                </Row>
                <Row gutter={isMobile ? [0, 16] : 16}>
                  <Col span={isMobile ? 24 : 12}>
                    <Space>
                      <Text>Country 库：</Text>
                      <Text type={settings?.geoIpCountryUploaded ? 'success' : 'secondary'}>
                        {settings?.geoIpCountryUploaded ? '已上传' : '未上传'}
                      </Text>
                    </Space>
                    <div style={{ marginTop: 8 }}>
                      <Upload
                        accept=".mmdb"
                        showUploadList={false}
                        beforeUpload={(file) => uploadGeoDb('country', file)}
                      >
                        <Button icon={<UploadOutlined />} loading={geoIpSaving} block={isMobile}>上传 Country.mmdb</Button>
                      </Upload>
                    </div>
                  </Col>
                  <Col span={isMobile ? 24 : 12}>
                    <Space>
                      <Text>City 库：</Text>
                      <Text type={settings?.geoIpCityUploaded ? 'success' : 'secondary'}>
                        {settings?.geoIpCityUploaded ? '已上传' : '未上传'}
                      </Text>
                    </Space>
                    <div style={{ marginTop: 8 }}>
                      <Upload
                        accept=".mmdb"
                        showUploadList={false}
                        beforeUpload={(file) => uploadGeoDb('city', file)}
                      >
                        <Button icon={<UploadOutlined />} loading={geoIpSaving} block={isMobile}>上传 City.mmdb</Button>
                      </Upload>
                    </div>
                  </Col>
                </Row>
                <Text type={settings?.geoIpReady ? 'success' : 'warning'}>
                  当前状态：{settings?.geoIpReady ? '就绪' : '未就绪'}
                  {settings?.geoIpLastError ? `（${settings.geoIpLastError}）` : ''}
                </Text>
              </Space>
            ),
          },
          {
            key: 'proxy',
            label: '代理配置',
            children: (
              <Form form={proxyForm} layout="vertical">
                <Row gutter={isMobile ? [0, 0] : 16}>
                  <Col span={isMobile ? 24 : 8}>
                    <Form.Item name="enabled" label="启用代理" valuePropName="checked">
                      <Switch />
                    </Form.Item>
                  </Col>
                  <Col span={isMobile ? 24 : 8}>
                    <Form.Item name="type" label="代理类型">
                      <Select options={[{ value: 'socks5', label: 'SOCKS5' }, { value: 'http', label: 'HTTP' }]} />
                    </Form.Item>
                  </Col>
                </Row>
                <Row gutter={isMobile ? [0, 0] : 16}>
                  <Col span={isMobile ? 24 : 8}>
                    <Form.Item name="host" label="代理主机">
                      <Input placeholder="127.0.0.1" />
                    </Form.Item>
                  </Col>
                  <Col span={isMobile ? 24 : 8}>
                    <Form.Item name="port" label="代理端口">
                      <Input placeholder="1080" />
                    </Form.Item>
                  </Col>
                </Row>
                <Row gutter={isMobile ? [0, 0] : 16}>
                  <Col span={isMobile ? 24 : 8}>
                    <Form.Item name="username" label="用户名（无认证可留空）">
                      <Input placeholder="用户名" />
                    </Form.Item>
                  </Col>
                  <Col span={isMobile ? 24 : 8}>
                    <Form.Item name="password" label={proxyPasswordSet ? '密码（已保存，留空保持不变）' : '密码（无认证可留空）'}>
                      <Input.Password placeholder="密码" />
                    </Form.Item>
                  </Col>
                </Row>
                {proxyPasswordSet && (
                  <Form.Item name="clearPassword" valuePropName="checked" style={{ marginTop: -8, marginBottom: 12 }}>
                    <Checkbox>清除已保存的代理密码</Checkbox>
                  </Form.Item>
                )}
                <Space direction={isMobile ? 'vertical' : 'horizontal'} size={8}>
                  <Button type="primary" loading={proxySaving} onClick={submitProxy}>保存代理配置</Button>
                  <Button icon={<ApiOutlined />} loading={proxyTesting} onClick={testProxy}>测试连通性</Button>
                </Space>
                {proxyTestResult && (
                  <div style={{ marginTop: 16, padding: '12px 16px', background: proxyTestResult.success ? '#f6ffed' : '#fff2f0', border: `1px solid ${proxyTestResult.success ? '#b7eb8f' : '#ffa39e'}`, borderRadius: 6 }}>
                    <Space direction="vertical" size={4}>
                      <Space>
                        {proxyTestResult.success ? <CheckCircleOutlined style={{ color: '#52c41a' }} /> : <CloseCircleOutlined style={{ color: '#ff4d4f' }} />}
                        <Text strong style={{ color: proxyTestResult.success ? '#52c41a' : '#ff4d4f' }}>
                          {proxyTestResult.success ? '代理连通性测试通过' : '代理连通性测试失败'}
                        </Text>
                      </Space>
                      <Space wrap size={8}>
                        <Text type="secondary">Google 状态：</Text>
                        <Tag color={proxyTestResult.googleStatus >= 200 && proxyTestResult.googleStatus < 400 ? 'green' : 'red'}>
                          {proxyTestResult.googleStatus > 0 ? proxyTestResult.googleStatus : '失败'}
                        </Tag>
                        <Text type="secondary">公网 IP：</Text>
                        <Tag color={proxyTestResult.publicIp ? 'green' : 'red'}>
                          {proxyTestResult.publicIp || '获取失败'}
                        </Tag>
                      </Space>
                      <Space wrap size={8}>
                        <Text type="secondary">GitHub OAuth：</Text>
                        <Tag color={proxyTestResult.githubLatency >= 0 ? 'green' : 'red'}>
                          github.com {proxyTestResult.githubLatency >= 0 ? `${proxyTestResult.githubLatency}ms` : '失败'}
                        </Tag>
                        <Tag color={proxyTestResult.apiLatency >= 0 ? 'green' : 'red'}>
                          api.github.com {proxyTestResult.apiLatency >= 0 ? `${proxyTestResult.apiLatency}ms` : '失败'}
                        </Tag>
                      </Space>
                      {proxyTestResult.proxyType && (
                        <Text type="secondary">测试代理类型：{proxyTestResult.proxyType.toUpperCase()}</Text>
                      )}
                    </Space>
                  </div>
                )}
              </Form>
            ),
          },
          {
            key: 'invite',
            label: '邀请有奖',
            children: (
              <Form form={inviteForm} layout="vertical">
                <Row gutter={isMobile ? [0, 0] : 16}>
                  <Col span={isMobile ? 24 : 8}>
                    <Form.Item name="enabled" label="启用邀请功能" valuePropName="checked">
                      <Switch />
                    </Form.Item>
                  </Col>
                  <Col span={isMobile ? 24 : 8}>
                    <Form.Item name="maxCount" label="最大邀请人数" rules={[{ required: true, message: '请输入最大邀请人数' }]}>
                      <InputNumber min={1} placeholder="20" style={{ width: '100%' }} />
                    </Form.Item>
                  </Col>
                  <Col span={isMobile ? 24 : 8}>
                    <Form.Item name="rewardAmount" label="每人奖励金额（元）" rules={[{ required: true, message: '请输入奖励金额' }]}>
                      <InputNumber min={0} step={0.1} placeholder="3" style={{ width: '100%' }} />
                    </Form.Item>
                  </Col>
                </Row>
                <Space>
                  <Button type="primary" loading={inviteSaving} onClick={submitInvite}>保存邀请配置</Button>
                </Space>
              </Form>
            ),
          },
          {
            key: 'registration',
            label: '注册规则',
            children: <DeveloperRegistrationSettings />,
          },
        ]}
      />
    </Card>
  );
};

export default SystemConfigContent;
