import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Form, Input, message, Spin } from 'antd';
import { developerAuthApi } from '../services/developerAuthService';

export default function DeveloperRegistrationSettings() {
  const [form] = Form.useForm<{ allowedEmailDomains: string }>();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const load = useCallback(async () => {
    setLoading(true); setFailed(false);
    try {
      const result = await developerAuthApi.getRegistrationPolicy();
      if (!result.success || typeof result.data?.allowedEmailDomains !== 'string') throw new Error('配置不完整');
      form.setFieldsValue(result.data);
    } catch { setFailed(true); }
    finally { setLoading(false); }
  }, [form]);
  useEffect(() => { void load(); }, [load]);
  async function save(values: { allowedEmailDomains: string }) {
    if (lock.current || loading || failed) return;
    lock.current = true; setPending(true);
    try {
      await developerAuthApi.setRegistrationPolicy(values.allowedEmailDomains || '');
      message.success('开发者注册规则已保存');
      await load();
    } catch { /* shared request interceptor displays server errors */ }
    finally { lock.current = false; setPending(false); }
  }
  return <Spin spinning={loading}>
    {failed && <Alert type="error" showIcon message="注册规则读取失败，请重试后再保存" action={<Button onClick={() => void load()}>重试</Button>} style={{ marginBottom: 16 }} />}
    <Form form={form} layout="vertical" onFinish={save} disabled={loading || failed || pending}>
      <Form.Item name="allowedEmailDomains" label="开发者注册允许的邮箱后缀"
        extra="每行一个完整域名，例如 qq.com；留空表示不限。仅影响新开发者的邮箱注册，已有账号仍可登录。"
        rules={[{ max: 4000, message: '邮箱后缀配置不能超过4000个字符' }]}>
        <Input.TextArea placeholder={'qq.com\nexample.com'} autoSize={{ minRows: 3, maxRows: 8 }} maxLength={4000} showCount />
      </Form.Item>
      <Button htmlType="submit" type="primary" loading={pending}>保存注册规则</Button>
    </Form>
  </Spin>;
}
