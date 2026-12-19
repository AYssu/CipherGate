import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Form, Input, Space, Typography, message } from 'antd';
import { GithubOutlined, KeyOutlined } from '@ant-design/icons';
import { useSearchParams } from 'react-router-dom';
import type { User } from '../services/userService';
import { systemApi } from '../services/systemService';
import { developerAuthApi } from '../services/developerAuthService';
import ResponsiveModal from './ResponsiveModal';
import './PublicServiceLayout.css';

type PasswordFields = { newPassword: string; confirmPassword: string; emailCode: string };

export default function DeveloperAccountSecurity({ user }: { user: User }) {
  const [params, setParams] = useSearchParams();
  const [mode, setMode] = useState<'password' | 'github' | null>(null);
  const [pending, setPending] = useState(false);
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [passwordForm] = Form.useForm<PasswordFields>();
  const [githubForm] = Form.useForm<{ currentPassword: string }>();
  const lock = useRef(false);
  const sendLock = useRef(false);
  useEffect(() => {
    const result = params.get('github');
    if (!result) return;
    if (result === 'linked') message.success('GitHub 已绑定，可使用任一方式登录原账号');
    else message.error('GitHub 绑定未完成，请重新操作；已关联其他账号的 GitHub 无法重复绑定');
    const next = new URLSearchParams(params); next.delete('github'); setParams(next, { replace: true });
  }, [params, setParams]);
  useEffect(() => {
    if (!cooldown) return;
    const timer = window.setTimeout(() => setCooldown(value => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);
  async function sendCode() {
    if (sendLock.current || cooldown) return;
    sendLock.current = true; setSending(true);
    try { await developerAuthApi.passwordCode(); setCooldown(60); message.success('验证码已发送到绑定邮箱'); }
    catch { /* shared request interceptor displays errors */ }
    finally { sendLock.current = false; setSending(false); }
  }
  function close() {
    if (lock.current || sendLock.current) return;
    setMode(null); passwordForm.resetFields(); githubForm.resetFields();
  }
  async function submit() {
    if (lock.current || sendLock.current) return;
    try {
      const values = mode === 'password' ? await passwordForm.validateFields() : await githubForm.validateFields();
      lock.current = true; setPending(true);
      if ('newPassword' in values) {
        await systemApi.setPassword({ newPassword: values.newPassword, emailCode: values.emailCode });
        message.success('密码已设置，请重新登录');
        window.location.assign('/');
      } else {
        const response = await developerAuthApi.bindGithub(values.currentPassword);
        const target = response.data.authorizationUrl;
        if (!target.startsWith('/api/oauth2/authorization/github?binding=')) throw new Error('授权地址无效');
        window.location.assign(target);
      }
    } catch { /* validation marks fields; request interceptor displays server errors */ }
    finally { lock.current = false; setPending(false); }
  }
  return <Card title="账号安全">
    <Space direction="vertical" size={20} style={{ width: '100%' }}>
      <div><Typography.Text strong>邮箱登录</Typography.Text><Typography.Paragraph style={{ margin: '6px 0 10px', overflowWrap: 'anywhere' }}>{user.email || '请先绑定并验证邮箱'}</Typography.Paragraph>
        <Button aria-label="设置登录密码" icon={<KeyOutlined />} onClick={() => setMode('password')} disabled={!user.emailBoundAt}>设置登录密码</Button>
      </div>
      <div><Typography.Text strong>GitHub 登录</Typography.Text><Typography.Paragraph type="secondary" style={{ margin: '6px 0 10px' }}>{user.githubId ? '已绑定，可继续使用 GitHub 登录同一账号' : '绑定后可通过 GitHub 登录当前账号'}</Typography.Paragraph>
        {!user.githubId && <Button aria-label="绑定 GitHub" icon={<GithubOutlined />} onClick={() => setMode('github')}>绑定 GitHub</Button>}
      </div>
    </Space>
    <ResponsiveModal title={mode === 'password' ? '设置登录密码' : '绑定 GitHub'} open={mode !== null} onCancel={close} onOk={() => void submit()} confirmLoading={pending} closable={!pending && !sending}
      maskClosable={!pending && !sending} okText={mode === 'password' ? '保存密码' : '前往 GitHub 验证'} cancelText="取消" cancelButtonProps={{ disabled: pending || sending }} okButtonProps={{ disabled: sending }} desktopWidth={460}>
      {mode === 'password' ? <Form form={passwordForm} layout="vertical" disabled={pending}>
        <Typography.Paragraph type="secondary" style={{ overflowWrap: 'anywhere' }}>验证码将发送到 {user.email}。修改后需要重新登录。</Typography.Paragraph>
        <Form.Item label="邮箱验证码" required><div className="public-service-row">
          <Form.Item name="emailCode" noStyle rules={[{ required: true, message: '请输入邮箱验证码' }, { pattern: /^\d{6}$/, message: '请输入6位数字验证码' }]}>
            <Input aria-label="邮箱验证码" placeholder="6位数字" inputMode="numeric" autoComplete="one-time-code" maxLength={6} style={{ minWidth: 0 }} />
          </Form.Item><Button onClick={() => void sendCode()} loading={sending} disabled={pending || cooldown > 0}>{cooldown ? `${cooldown} 秒后重发` : '发送验证码'}</Button>
        </div></Form.Item>
        <Form.Item name="newPassword" label="新密码" rules={[{ required: true, message: '请输入新密码' }, { min: 6, max: 50, message: '密码长度须为6～50位' }, { validator: (_, value: string) => !value || (value.trim() && new TextEncoder().encode(value).length <= 72) ? Promise.resolve() : Promise.reject(new Error('密码不能全为空格或超过72字节')) }]}>
          <Input.Password placeholder="请输入6～50位密码" autoComplete="new-password" maxLength={50} />
        </Form.Item>
        <Form.Item name="confirmPassword" label="确认密码" dependencies={['newPassword']} rules={[{ required: true, message: '请再次输入密码' }, ({ getFieldValue }) => ({ validator: (_, value) => value === getFieldValue('newPassword') ? Promise.resolve() : Promise.reject(new Error('两次密码输入不一致')) })]}>
          <Input.Password placeholder="请再次输入密码" autoComplete="new-password" />
        </Form.Item>
      </Form> : <Form form={githubForm} layout="vertical" disabled={pending}>
        <Alert type="info" showIcon message="将 GitHub 绑定到当前账号" description="请先验证当前密码，再完成 GitHub 授权。如果还未设置密码，请先设置登录密码。" style={{ marginBottom: 20 }} />
        <Form.Item name="currentPassword" label="当前登录密码" rules={[{ required: true, message: '请输入当前登录密码' }, { max: 100 }]}>
          <Input.Password autoComplete="current-password" placeholder="请输入当前账号的密码" maxLength={100} />
        </Form.Item>
      </Form>}
    </ResponsiveModal>
  </Card>;
}
