import { rememberApp } from '../services/currentApp';
import type { PortalProfile, PortalPasswordChange, PortalEmailChange } from '../services/types';
import React, { useCallback, useEffect, useState } from 'react';
import { Card, Typography, Form, Input, Button, message, Space, Alert, Divider, Flex, Skeleton } from 'antd';
import { UserOutlined, LockOutlined, MailOutlined } from '@ant-design/icons';
import { portalSettingsApi } from '../services/portalSettingsService';
import { useNavigate } from 'react-router-dom';
import { portalAuthApi } from '../services/portalAuthService';

const { Title, Text } = Typography;
type Setting = 'nickname' | 'password' | 'email';

const PortalSettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const [editing, setEditing] = useState<Setting | null>(null);
  const [profileFailed, setProfileFailed] = useState(false);
  const [emailForm] = Form.useForm<PortalEmailChange>();
  const [loading, setLoading] = useState(false);
  const [codeSending, setCodeSending] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [profile, setProfile] = useState<PortalProfile | null>(null);

  useEffect(() => {
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [countdown]);

  const loadProfile = useCallback(async () => {
    setProfileFailed(false);
    try {
      const res = await portalSettingsApi.getProfile();
      if (res?.data) {
        setProfile(res.data);
        localStorage.setItem('portal_email', res.data.email);
      } else {
        setProfileFailed(true);
      }
    } catch {
      setProfileFailed(true);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleUpdateNickname = async (values: { nickname: string }) => {
    setLoading(true);
    try {
      await portalSettingsApi.updateNickname(values.nickname);
      setProfile(current => current && { ...current, nickname: values.nickname });
      setEditing(null);
      message.success('昵称更新成功');
    } catch {
      // Field validation and the shared portal client surface errors.
    } finally {
      setLoading(false);
    }
  };

  const requireFreshLogin = () => {
    rememberApp();
    for (const key of ['portal_token', 'portal_temp_token', 'portal_apps']) localStorage.removeItem(key);
    navigate('/portal/login');
  };

  const handleChangePassword = async (values: PortalPasswordChange) => {
    setLoading(true);
    try {
      await portalSettingsApi.changePassword({ oldPassword: values.oldPassword, newPassword: values.newPassword });
      message.success('密码修改成功，请重新登录');
      requireFreshLogin();
    } catch {
      // Field validation and the shared portal client surface errors.
    } finally {
      setLoading(false);
    }
  };

  const handleSendCode = async () => {
    setCodeSending(true);
    try {
      const { newEmail } = await emailForm.validateFields(['newEmail']);
      await portalAuthApi.sendEmailVerifyCode(newEmail);
      message.success('验证码已发送到新邮箱');
      setCountdown(60);
    } catch {
      // Field validation and the shared portal client surface errors.
    } finally {
      setCodeSending(false);
    }
  };

  const handleChangeEmail = async (values: PortalEmailChange) => {
    setLoading(true);
    try {
      await portalSettingsApi.changeEmail({
        currentPassword: values.currentPassword,
        newEmail: values.newEmail,
        verifyCode: values.verifyCode,
      });
      message.success('邮箱更换成功，请使用新邮箱登录');
      requireFreshLogin();
    } catch {
      // Field validation and the shared portal client surface errors.
    } finally {
      setLoading(false);
    }
  };

  const setting = (key: Setting, icon: React.ReactNode, title: string, value: string, action: string, editor: React.ReactNode) => {
    const expanded = editing === key;
    return (
      <section aria-label={`${title}设置`}>
        <Flex align="center" gap={12}>
          <span className="portal-icon" style={{ flexShrink: 0 }}>{icon}</span>
          <Flex vertical gap={4} style={{ minWidth: 0, flex: 1 }}>
            <Text strong>{title}</Text>
            <Text type="secondary" style={{ overflowWrap: 'anywhere' }}>{value}</Text>
          </Flex>
          <Button
            aria-expanded={expanded}
            aria-label={expanded ? '取消编辑' : action}
            disabled={loading || codeSending}
            onClick={() => setEditing(expanded ? null : key)}
          >
            {expanded ? '取消' : action}
          </Button>
        </Flex>
        {expanded && <div className="portal-section-gap settings-panel">{editor}</div>}
      </section>
    );
  };

  return (
    <div className="portal-settings">
      <header className="portal-page__header">
        <Title level={4} className="portal-page__title">账号设置</Title>
      </header>
      {profileFailed && <Alert type="error" showIcon message="账号信息加载失败"
        action={<Button onClick={loadProfile}>重新加载</Button>} />}
      {!profile && !profileFailed && <Skeleton active paragraph={{ rows: 4 }} />}
      {profile && (
        <Card className="portal-panel">
          {setting('nickname', <UserOutlined />, '昵称', profile.nickname || '未设置', '修改昵称', (
            <Form
              initialValues={{ nickname: profile.nickname }}
              layout="vertical"
              requiredMark={false}
              onFinish={handleUpdateNickname}
            >
              <Form.Item label="昵称" name="nickname" rules={[{ required: true, whitespace: true, message: '请输入昵称' }]}>
                <Input placeholder="请输入昵称" autoComplete="nickname" />
              </Form.Item>
              <Button type="primary" htmlType="submit" loading={loading}>保存昵称</Button>
            </Form>
          ))}
          <Divider />
          {setting('password', <LockOutlined />, '登录密码', '修改后需重新登录', '修改密码', (
            <Form layout="vertical" requiredMark={false} onFinish={handleChangePassword}>
              <Form.Item label="当前密码" name="oldPassword" rules={[{ required: true, message: '请输入当前密码' }]}>
                <Input.Password placeholder="当前密码" autoComplete="current-password" />
              </Form.Item>
              <Form.Item label="新密码" name="newPassword" rules={[
                { required: true, whitespace: true, message: '请输入新密码' },
                { min: 6, max: 50, message: '密码长度须为6～50位' },
                { validator: (_, value?: string) => !value || new TextEncoder().encode(value).length <= 72
                  ? Promise.resolve() : Promise.reject(new Error('密码过长，请减少字符后重试')) },
              ]}>
                <Input.Password placeholder="新密码" autoComplete="new-password" />
              </Form.Item>
              <Form.Item
                label="确认新密码"
                name="confirmPassword"
                dependencies={['newPassword']}
                rules={[
                  { required: true, message: '请确认新密码' },
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      if (!value || getFieldValue('newPassword') === value) return Promise.resolve();
                      return Promise.reject(new Error('两次密码输入不一致'));
                    },
                  }),
                ]}
              >
                <Input.Password placeholder="确认新密码" autoComplete="new-password" />
              </Form.Item>
              <Button type="primary" htmlType="submit" loading={loading}>确认修改密码</Button>
            </Form>
          ))}
          <Divider />
          {setting('email', <MailOutlined />, '登录邮箱', profile.email || '未绑定', '更换邮箱', (
            <Form form={emailForm} layout="vertical" requiredMark={false} clearOnDestroy onFinish={handleChangeEmail}>
              <p className="settings-guidance">更换后请使用新邮箱重新登录。</p>
              <Form.Item
                name="currentPassword"
                rules={[{ required: true, message: '请输入当前密码以验证身份' }]}
                label="当前密码"
              >
                <Input.Password placeholder="请输入当前密码" autoComplete="current-password" />
              </Form.Item>
              <Form.Item
                name="newEmail"
                rules={[{ required: true, type: 'email', message: '请输入有效邮箱' }]}
                label="新邮箱"
              >
                <Input placeholder="请输入新邮箱地址" inputMode="email" autoComplete="email" />
              </Form.Item>
              <Form.Item label="验证码" htmlFor="verifyCode">
                <Space.Compact block>
                  <Form.Item name="verifyCode" noStyle rules={[{ required: true, message: '请输入验证码' }]}>
                    <Input placeholder="请输入验证码" autoComplete="one-time-code" />
                  </Form.Item>
                  <Button onClick={handleSendCode} loading={codeSending} disabled={loading || countdown > 0}>
                    {countdown > 0 ? `${countdown}s` : '获取验证码'}
                  </Button>
                </Space.Compact>
              </Form.Item>
              <Button type="primary" htmlType="submit" disabled={codeSending} loading={loading}>确认更换邮箱</Button>
            </Form>
          ))}
        </Card>
      )}
    </div>
  );
};

export default PortalSettingsPage;
