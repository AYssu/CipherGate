import { useEffect, useState } from 'react';
import { Alert, Button, Card, Form, Input, InputNumber, Modal, Space, Typography, message } from 'antd';
import { MailOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import request from '../utils/request';
import type { ApiResponse } from '../services/apiResponse';

type Props = { onBound: () => void; onLogout: () => void };
type MailSetup = { smtpHost: string; smtpPort: number; smtpUsername: string; smtpPassword: string; fromEmail: string };

export default function EmailBindingGate({ onBound, onLogout }: Props) {
  const [form] = Form.useForm<{ email: string; code: string }>();
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [resendAt, setResendAt] = useState(0);
  const [sentEmail, setSentEmail] = useState('');
  const [mailOptions, setMailOptions] = useState<{ mailReady?: boolean; canConfigureMail?: boolean }>({});
  const [setupOpen, setSetupOpen] = useState(false);
  const [configuring, setConfiguring] = useState(false);
  const [mailForm] = Form.useForm<MailSetup>();

  useEffect(() => {
    void request.get<unknown, ApiResponse<typeof mailOptions>>('/user/email-binding/options')
      .then(result => setMailOptions(result.data || {})).catch(() => {});
  }, []);

  useEffect(() => {
    if (!resendAt) return;
    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000));
      setCooldown(seconds);
      if (!seconds) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [resendAt]);

  async function sendCode() {
    const { email } = await form.validateFields(['email']);
    setSending(true);
    try {
      await request.post<unknown, ApiResponse<null>>('/user/email-binding/send-code', { email });
      setSentEmail(email.trim());
      setCooldown(60);
      setResendAt(Date.now() + 60_000);
      message.success('验证码已发送，请查收邮件');
    } finally { setSending(false); }
  }

  async function bind(values: { email: string; code: string }) {
    setSaving(true);
    try {
      await request.post<unknown, ApiResponse<null>>('/user/email-binding/confirm', values);
      message.success('邮箱绑定成功');
      onBound();
    } catch { /* The shared client displays the safe server error; retain input for retry. */ }
    finally { setSaving(false); }
  }

  async function setupMail(values: MailSetup) {
    setConfiguring(true);
    try {
      await request.post('/user/email-binding/mail-setup', values);
      setMailOptions(current => ({ ...current, mailReady: true }));
      mailForm.resetFields(); setSetupOpen(false);
      message.success('邮件服务设置已保存');
    } catch { /* Keep the form open on a rejected save. */ }
    finally { setConfiguring(false); }
  }

  return (
    <main style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 20, background: 'var(--bg-secondary, #f3f6fb)' }}>
      <Card style={{ width: '100%', maxWidth: 460, borderRadius: 20 }}>
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <SafetyCertificateOutlined style={{ fontSize: 32, color: '#2563eb' }} />
          <div>
            <Typography.Title level={2} style={{ marginTop: 0 }}>绑定联系邮箱</Typography.Title>
            <Typography.Paragraph type="secondary">验证邮箱后，即可进入工作台。</Typography.Paragraph>
          </div>
          {sentEmail && <Alert type="success" showIcon message={`验证码已发送至 ${sentEmail}`} />}
          {mailOptions.mailReady === false && <Alert type="warning" showIcon message={mailOptions.canConfigureMail ? '请先设置邮件服务，再获取验证码' : '邮件服务暂不可用，请联系平台管理员'} />}
          <Form form={form} layout="vertical" onFinish={bind} requiredMark={false}>
            <Form.Item name="email" label="邮箱" rules={[{ required: true, message: '请输入邮箱' }, { type: 'email', message: '请输入有效邮箱' }, { max: 254 }]}>
              <Input prefix={<MailOutlined />} placeholder="请输入常用邮箱" autoComplete="email" maxLength={254} size="large" />
            </Form.Item>
            <Form.Item label="邮箱验证码" required>
              <Space.Compact style={{ width: '100%' }}>
                <Form.Item name="code" noStyle rules={[{ required: true, message: '请输入验证码' }, { pattern: /^\d{6}$/, message: '请输入六位数字验证码' }]}>
                  <Input aria-label="邮箱验证码" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="六位验证码" size="large" />
                </Form.Item>
                <Button size="large" loading={sending} disabled={cooldown > 0} onClick={() => { void sendCode().catch(() => {}); }}>
                  {cooldown > 0 ? `${cooldown} 秒后重发` : '获取验证码'}
                </Button>
              </Space.Compact>
            </Form.Item>
            <Button type="primary" size="large" htmlType="submit" loading={saving} block>验证并进入工作台</Button>
          </Form>
          <Button type="text" onClick={onLogout} block>退出登录</Button>
          {mailOptions.mailReady === false && mailOptions.canConfigureMail && <Button type="link" onClick={() => setSetupOpen(true)} block>邮件服务设置</Button>}
        </Space>
      </Card>
      <Modal title="邮件服务设置" open={setupOpen} onCancel={() => { setSetupOpen(false); mailForm.resetFields(); }}
        onOk={() => mailForm.submit()} okText="保存" confirmLoading={configuring} destroyOnHidden>
        <Form form={mailForm} layout="vertical" onFinish={setupMail} initialValues={{ smtpPort: 587 }} requiredMark={false}>
          <Form.Item name="smtpHost" label="SMTP 主机" rules={[{ required: true }]}><Input autoComplete="off" maxLength={254} /></Form.Item>
          <Form.Item name="smtpPort" label="SMTP 端口" rules={[{ required: true }]}><InputNumber min={1} max={65535} style={{ width: '100%' }} /></Form.Item>
          <Form.Item name="smtpUsername" label="SMTP 用户名" rules={[{ required: true }]}><Input autoComplete="off" maxLength={254} /></Form.Item>
          <Form.Item name="smtpPassword" label="SMTP 密码" rules={[{ required: true }]}><Input.Password autoComplete="new-password" maxLength={1024} /></Form.Item>
          <Form.Item name="fromEmail" label="发件邮箱" rules={[{ required: true }, { type: 'email' }]}><Input autoComplete="email" maxLength={254} /></Form.Item>
        </Form>
      </Modal>
    </main>
  );
}
