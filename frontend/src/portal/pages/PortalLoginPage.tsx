import { rememberApp } from '../services/currentApp';
import type { PortalLoginInput, PortalAppInfo } from '../services/types';
import CaptchaImage from '../../components/CaptchaImage';
import PublicServiceLayout from '../../components/PublicServiceLayout';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Form, Input, Button, message, Alert } from 'antd';
import { MailOutlined, LockOutlined, KeyOutlined } from '@ant-design/icons';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { portalAuthApi } from '../services/portalAuthService';


const PortalLoginPage: React.FC = () => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [captchaUrl, setCaptchaUrl] = useState('');
  const [captchaId, setCaptchaId] = useState('');
  const [captchaLoading, setCaptchaLoading] = useState(false);
  const [captchaFailed, setCaptchaFailed] = useState(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const rawAppId = searchParams.get('appId');
  const requestedAppId = rawAppId && /^[1-9]\d*$/.test(rawAppId) && Number.isSafeInteger(Number(rawAppId))
    ? Number(rawAppId) : null;
  const mounted = useRef(false);
  const captchaGeneration = useRef(0);
  const loginPending = useRef(false);
  const [alternateLogin, setAlternateLogin] = useState<{ token: string; email: string; app: PortalAppInfo } | null>(null);
  const [loginNotice, setLoginNotice] = useState('');

  const loadCaptcha = useCallback(async () => {
    const generation = ++captchaGeneration.current;
    const current = () => mounted.current && generation === captchaGeneration.current;
    setCaptchaId(''); setCaptchaUrl(''); setCaptchaLoading(true); setCaptchaFailed(false);
    form.setFieldValue('captchaCode', '');
    try {
      const res = await portalAuthApi.getCaptcha();
      if (!current()) return;
      if (res?.data?.image && res.data.captchaId) {
        setCaptchaUrl(res.data.image); setCaptchaId(res.data.captchaId);
      } else setCaptchaFailed(true);
    } catch { if (current()) setCaptchaFailed(true); }
    finally { if (current()) setCaptchaLoading(false); }
  }, [form]);

  useEffect(() => {
    const requestRef = captchaGeneration;
    mounted.current = true;
    const initialLoad = setTimeout(() => { void loadCaptcha(); }, 0);
    return () => { mounted.current = false; requestRef.current++; clearTimeout(initialLoad); };
  }, [loadCaptcha]);

  const finishLogin = (token: string, email: string, app: PortalAppInfo) => {
    if (!mounted.current) return;
    localStorage.setItem('portal_token', token);
    localStorage.setItem('portal_email', email);
    localStorage.removeItem('portal_temp_token'); localStorage.removeItem('portal_apps');
    rememberApp(app);
    message.success('登录成功'); navigate('/portal/dashboard');
  };

  const handleLogin = async (values: Omit<PortalLoginInput, 'captchaId'>) => {
    if (loginPending.current || !captchaId) return;
    loginPending.current = true; setLoading(true); setAlternateLogin(null); setLoginNotice('');
    try {
      const res = await portalAuthApi.login({
        email: values.email, password: values.password, captchaCode: values.captchaCode, captchaId,
      });
      if (!mounted.current) return;
      const result = res.data;
      if (!result || typeof result.token !== 'string' || !result.token.trim() || typeof result.needSelectApp !== 'boolean'
        || !Array.isArray(result.apps) || !result.apps.length || result.apps.some(app => !app || !Number.isSafeInteger(app.appId) || app.appId <= 0 || typeof app.appName !== 'string')) {
        throw new Error('登录结果不完整，请重新登录');
      }
      const target = requestedAppId ? result.apps.find(app => app.appId === requestedAppId) : null;
      if (result.needSelectApp) {
        localStorage.setItem('portal_temp_token', result.token);
        localStorage.setItem('portal_email', values.email);
        localStorage.setItem('portal_apps', JSON.stringify(result.apps));
        if (target) {
          // The selection endpoint authorizes server-issued grants in this ticket.
          // The query string only selects among the accounts verified by login.
          const previousToken = localStorage.getItem('portal_token');
          localStorage.setItem('portal_token', result.token);
          try {
            const selected = await portalAuthApi.selectApp(target.appId);
            if (!mounted.current) return;
            if (typeof selected.data !== 'string' || !selected.data.trim()) throw new Error('应用登录结果不完整');
            finishLogin(selected.data, values.email, target);
            return;
          } catch {
            if (!mounted.current) return;
            message.warning('暂时无法进入指定应用，请重新选择应用后重试');
          } finally {
            if (localStorage.getItem('portal_token') === result.token) {
              if (previousToken === null) localStorage.removeItem('portal_token');
              else localStorage.setItem('portal_token', previousToken);
            }
          }
        } else if (rawAppId) message.warning('当前邮箱和密码未验证入口应用，请选择可登录的应用');
        navigate('/portal/select-app');
      } else if (rawAppId && !target) {
        setLoginNotice('当前邮箱和密码未验证入口应用。您可以检查账号或密码，也可以确认进入下方可登录的应用。');
        setAlternateLogin({ token: result.token, email: values.email, app: result.apps[0] });
        void loadCaptcha();
      } else finishLogin(result.token, values.email, target || result.apps[0]);
    } catch (error) {
      if (mounted.current) {
        if (error instanceof Error && error.message === '登录结果不完整，请重新登录') message.error(error.message);
        void loadCaptcha();
      }
    } finally {
      loginPending.current = false;
      if (mounted.current) setLoading(false);
    }
  };

  return (
    <PublicServiceLayout title="应用用户登录" description="登录后管理会员、查看订单和账号信息。" help="使用注册邮箱登录，请勿向他人透露密码或验证码。">
          {loginNotice && <Alert type="warning" showIcon message={loginNotice} style={{ marginBottom: 16 }}
            action={alternateLogin && <Button disabled={loading} onClick={() => finishLogin(alternateLogin.token, alternateLogin.email, alternateLogin.app)}>继续登录{alternateLogin.app.appName}</Button>} />}
          <Form form={form} requiredMark={false} layout="vertical" onFinish={handleLogin} size="large" disabled={loading}
            onValuesChange={() => { setAlternateLogin(null); setLoginNotice(''); }}>
            <Form.Item name="email" label="邮箱" rules={[{ required: true, message: '请输入邮箱' }, { type: 'email', message: '邮箱格式不正确' }]}>
              <Input prefix={<MailOutlined />} placeholder="请输入注册邮箱" autoComplete="email" inputMode="email"  />
            </Form.Item>

            <Form.Item name="password" label="密码" rules={[{ required: true, message: '请输入密码' }]}>
              <Input.Password prefix={<LockOutlined />} placeholder="请输入密码"  autoComplete="current-password" />
            </Form.Item>

            <Form.Item label="图形验证码" extra={captchaFailed ? <span role="status" className="public-service-error">验证码加载失败，请点击重试。</span> : "看不清可点击图片换一张"}>
              <div className="public-service-row">
                <Form.Item name="captchaCode" noStyle rules={[{ required: true, message: '请输入验证码' }]}>
                  <Input prefix={<KeyOutlined />} placeholder="验证码" aria-label="图形验证码" autoComplete="off" maxLength={4} style={{ flex: 1, minWidth: 0 }} />
                </Form.Item>
                <CaptchaImage image={captchaUrl} loading={captchaLoading} failed={captchaFailed}
                  onRefresh={() => void loadCaptcha()} onError={() => { setCaptchaFailed(true); setCaptchaUrl(''); setCaptchaId(''); }} />
              </div>
            </Form.Item>

            <Form.Item style={{ marginBottom: 12 }}>
              <Button type="primary" htmlType="submit" loading={loading} block  disabled={!captchaId}>
                登录
              </Button>
            </Form.Item>
          </Form>

          <div className="public-service-actions public-service-actions--center"><Link to="/portal/recovery">忘记密码？通过邮箱找回</Link></div>
    </PublicServiceLayout>
  );
};

export default PortalLoginPage;
