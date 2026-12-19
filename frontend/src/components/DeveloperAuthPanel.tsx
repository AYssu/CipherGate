import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Form, Input, Tabs, message } from 'antd';
import { GithubOutlined, LockOutlined, MailOutlined } from '@ant-design/icons';
import { developerAuthApi, type DeveloperAuthOptions } from '../services/developerAuthService';
import { systemApi } from '../services';
import { usePublicChallenge } from './usePublicChallenge';
import { getErrorMessage } from '../services/apiResponse';
import './PublicServiceLayout.css';

function EmailRegistration({ action, options, onLogin }: { action: 'register' | 'recover'; options: DeveloperAuthOptions | null; onLogin: () => void }) {
  const [form] = Form.useForm<{ email: string; code: string; password: string; confirmPassword: string }>();
  const challenge = usePublicChallenge(`developer-${action}`);
  const [sending, setSending] = useState(false);
  const [pending, setPending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState('');
  const locked = useRef(false);
  useEffect(() => {
    if (!cooldown) return;
    const timer = window.setTimeout(() => setCooldown(value => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);
  const ready = options?.mailReady === true && (action !== 'register' || options.registrationReady === true);
  async function send() {
    if (locked.current || cooldown || !ready) return;
    try { await form.validateFields(['email']); } catch { return; }
    const verification = challenge.get(); if (!verification) return;
    locked.current = true; setSending(true); setError('');
    try {
      const result = await developerAuthApi.sendCode(form.getFieldValue('email').trim().toLowerCase(), action, verification);
      message.success(result.message || '请查收邮箱验证码'); setCooldown(60);
    } catch (ex) { setError(getErrorMessage(ex, '发送失败，请重试')); }
    finally { locked.current = false; setSending(false); void challenge.refresh(); }
  }
  async function submit(values: { email: string; code: string; password: string }) {
    if (locked.current || !ready) return;
    locked.current = true; setPending(true); setError('');
    try {
      const payload = { email: values.email.trim().toLowerCase(), code: values.code, password: values.password };
      if (action === 'register') await developerAuthApi.register(payload);
      else await developerAuthApi.recover(payload);
      form.resetFields();
      message.success(action === 'register' ? '注册成功，请使用邮箱和密码登录' : '密码已更新，请重新登录');
      onLogin();
    } catch (ex) { setError(getErrorMessage(ex, '操作失败，请重试')); }
    finally { locked.current = false; setPending(false); }
  }
  return <Form form={form} name={`developer-${action}`} layout="vertical" requiredMark={false} onFinish={submit} disabled={!ready || pending}>
    {!ready && <Alert type="warning" showIcon message={options?.mailReady && action === 'register' && !options.registrationReady ? '平台尚未开放注册，请联系管理员' : '邮箱服务暂不可用，请稍后重试或使用 GitHub 登录'} style={{ marginBottom: 16 }} />}
    {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
    <Form.Item label="邮箱" name="email" extra={action === 'register' && options?.allowedEmailDomains?.length ? `支持的邮箱后缀：${options.allowedEmailDomains.join('、')}` : undefined}
      rules={[{ required: true, message: '请输入邮箱' }, { type: 'email', message: '请输入有效邮箱' }, { max: 254 }]}>
      <Input prefix={<MailOutlined />} placeholder="请输入邮箱" autoComplete="email" inputMode="email" maxLength={254} />
    </Form.Item>
    {challenge.fields}
    <Form.Item label="邮箱验证码">
      <div className="public-service-row">
        <Form.Item name="code" noStyle rules={[{ required: true, message: '请输入邮箱验证码' }, { pattern: /^\d{6}$/, message: '请输入六位数字验证码' }]}>
          <Input aria-label="邮箱验证码" autoComplete="one-time-code" placeholder="6位数字" inputMode="numeric" maxLength={6} />
        </Form.Item>
        <Button loading={sending} disabled={!ready || cooldown > 0 || pending} onClick={() => void send()}>{cooldown ? `${cooldown} 秒后重发` : '发送验证码'}</Button>
      </div>
    </Form.Item>
    <Form.Item label={action === 'register' ? '设置密码' : '新密码'} name="password" rules={[{ required: true, message: '请输入密码' }, { min: 6, max: 50, message: '密码长度须为6～50位' },
      { validator: (_, value: string) => !value || (value.trim() && new TextEncoder().encode(value).length <= 72) ? Promise.resolve() : Promise.reject(new Error('密码不能全为空格或超过72字节')) }]}>
      <Input.Password prefix={<LockOutlined />} placeholder="请输入6～50位密码" autoComplete="new-password" maxLength={50} />
    </Form.Item>
    <Form.Item label="确认密码" name="confirmPassword" dependencies={['password']} rules={[{ required: true, message: '请再次输入密码' }, ({ getFieldValue }) => ({ validator: (_, value) => value === getFieldValue('password') ? Promise.resolve() : Promise.reject(new Error('两次密码输入不一致')) })]}>
      <Input.Password placeholder="请再次输入密码" autoComplete="new-password" />
    </Form.Item>
    <Button block type="primary" htmlType="submit" loading={pending} disabled={!ready || sending}>{action === 'register' ? '注册开发者账号' : '重置密码'}</Button>
  </Form>;
}

export default function DeveloperAuthPanel({ onGithubLogin, onLogin }: { onGithubLogin: () => void; onLogin: () => void }) {
  const [mode, setMode] = useState('password');
  const [options, setOptions] = useState<DeveloperAuthOptions | null>(null);
  const [optionsError, setOptionsError] = useState(false);
  const [pending, setPending] = useState(false);
  const locked = useRef(false);
  async function load() {
    setOptionsError(false);
    try { const result = await developerAuthApi.options(); setOptions(result.data); }
    catch { setOptionsError(true); }
  }
  useEffect(() => { void load(); }, []);
  async function login(values: { login: string; password: string }) {
    if (locked.current) return;
    locked.current = true; setPending(true);
    try { await systemApi.passwordLogin(values); onLogin(); }
    catch { /* Request errors are displayed by the shared interceptor. */ }
    finally { locked.current = false; setPending(false); }
  }
  return <div>
    {optionsError && <Alert type="warning" message="无法读取注册设置" action={<Button size="small" onClick={() => void load()}>重试</Button>} />}
    <Tabs className="public-service-mode" activeKey={mode} onChange={key => { if (!pending) setMode(key); }} destroyOnHidden items={[
      { key: 'password', label: '密码登录', children: <Form name="developer-login" layout="vertical" requiredMark={false} onFinish={login} disabled={pending}>
        <Form.Item label="邮箱或账号" name="login" rules={[{ required: true, message: '请输入邮箱或账号' }, { max: 254 }]}>
          <Input placeholder="邮箱或 GitHub 账号名" autoComplete="username" />
        </Form.Item>
        <Form.Item label="密码" name="password" rules={[{ required: true, message: '请输入密码' }, { max: 100 }]}>
          <Input.Password placeholder="请输入密码" autoComplete="current-password" />
        </Form.Item>
        <Button block type="primary" htmlType="submit" loading={pending}>登录</Button>
        <div className="public-service-actions public-service-actions--center"><Button type="link" onClick={() => setMode('recover')}>忘记密码？</Button></div>
      </Form> },
      { key: 'register', label: '邮箱注册', children: <EmailRegistration action="register" options={options} onLogin={() => setMode('password')} /> },
      { key: 'github', label: 'GitHub', children: <Button block type="primary" icon={<GithubOutlined />} onClick={onGithubLogin}>使用 GitHub 登录</Button> },
      ...(mode === 'recover' ? [{ key: 'recover', label: '找回密码', children: <EmailRegistration action="recover" options={options} onLogin={() => setMode('password')} /> }] : []),
    ]} />
  </div>;
}
