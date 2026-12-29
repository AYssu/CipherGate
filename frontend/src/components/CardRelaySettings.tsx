import { useEffect, useState } from 'react';
import { Button, Form, Input, Select, Typography, message } from 'antd';
import { getAllApplicationOptions } from '../services/applicationService';
import type { ApiResponse } from '../services/apiResponse';
import request from '../utils/request';

type Policy = { ips: string };

export default function CardRelaySettings() {
  const [applications, setApplications] = useState<{ label: string; value: number }[]>([]);
  const [appId, setAppId] = useState<number>();
  const [ips, setIps] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void getAllApplicationOptions().then(result => {
      setApplications(result.data.records.map(app => ({ label: app.appName, value: app.id })));
    }).catch(error => message.error(error.message || '无法读取应用列表'));
  }, []);

  useEffect(() => {
    if (appId === undefined) return;
    let active = true;
    void request.get<unknown, ApiResponse<Policy>>(`/config/card-relay/${appId}`).then(result => {
      if (!active) return;
      if (result.code !== 200) throw new Error(result.message);
      setIps(result.data.ips);
      setLoaded(true);
    }).catch(error => {
      if (active) message.error(error.message || '无法读取白名单');
    });
    return () => { active = false; };
  }, [appId]);

  const save = async () => {
    if (!loaded || appId === undefined || saving) return;
    setSaving(true);
    try {
      const result = await request.put<unknown, ApiResponse<Policy>>(`/config/card-relay/${appId}`, { ips });
      if (result.code !== 200) throw new Error(result.message);
      setIps(result.data.ips);
      message.success('白名单已保存');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Form layout="vertical" onFinish={save} style={{ maxWidth: 640 }}>
      <Form.Item label="应用" htmlFor="relay-app" required>
        <Select id="relay-app" showSearch optionFilterProp="label" options={applications} value={appId}
          placeholder="请选择应用" disabled={saving} onChange={value => {
            setLoaded(false);
            setIps('');
            setAppId(value);
          }} />
      </Form.Item>
      <Form.Item label="固定出口 IP" htmlFor="relay-ips"
        extra="支持逗号分隔的 IPv4 或 IPv6，最多 10 个。清空后保存可移除白名单。">
        <Input.TextArea id="relay-ips" rows={3} maxLength={1024} value={ips} disabled={!loaded || saving}
          placeholder="192.0.2.7, 2001:db8::7" onChange={event => setIps(event.target.value)} />
      </Form.Item>
      <Typography.Paragraph type="secondary">
        应用和来源 IP 同时命中时，卡密登录及换绑免除连续失败临时封禁。每分钟频控和卡密校验照常执行。
      </Typography.Paragraph>
      <Button type="primary" htmlType="submit" disabled={!loaded} loading={saving}>保存白名单</Button>
    </Form>
  );
}
