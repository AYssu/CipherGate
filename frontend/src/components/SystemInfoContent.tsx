import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Card,
  Typography,
  Row,
  Col,
  Statistic,
  Spin,
  Descriptions,
  Progress,
  Alert,
  Button,
  Grid,
} from 'antd';
import {
  InfoCircleOutlined,
  ClockCircleOutlined,
  DatabaseOutlined,
  CloudServerOutlined,
  CheckCircleOutlined,
  WarningOutlined
} from '@ant-design/icons';
import { systemApi } from '../services';
import type { SystemInfo, SystemStatus } from '../services';

const { Title, Text } = Typography;

const SystemInfoContent: React.FC = () => {
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [infoError,setInfoError] = useState('');
  const [statusError,setStatusError] = useState('');
  const [updatedAt,setUpdatedAt] = useState('');

  const [refreshing, setRefreshing] = useState(false);
  const mounted = useRef(false);
  const requestGeneration = useRef(0);
  const inFlight = useRef(false);

  const loadData = useCallback(async () => {
    if (inFlight.current || !mounted.current) return;
    inFlight.current = true;
    const generation = ++requestGeneration.current;
    const current = () => mounted.current && generation === requestGeneration.current;
    setRefreshing(true);
    const [infoResult, statusResult] = await Promise.allSettled([
      systemApi.getSystemInfo(), systemApi.getSystemStatus(),
    ]);
    if (!current()) return;
    const info = infoResult.status === 'fulfilled' ? infoResult.value.data : null;
    const status = statusResult.status === 'fulfilled' ? statusResult.value.data : null;
    const validInfo = info && typeof info === 'object' && !Array.isArray(info)
      && info.application && typeof info.application === 'object';
    const validStatus = status && typeof status === 'object' && !Array.isArray(status)
      && typeof status.status === 'string' && status.status.trim();
    setSystemInfo(validInfo ? info : null);
    setInfoError(validInfo ? '' : '系统信息加载失败');
    setSystemStatus(validStatus ? status : null);
    setStatusError(validStatus ? '' : '当前运行状态无法确认');
    if (validInfo && validStatus) setUpdatedAt(new Date().toLocaleString('zh-CN'));
    setLoading(false);
    setRefreshing(false);
    inFlight.current = false;
  }, []);

  const formatUptime = (uptime: number) => {
    const days = Math.floor(uptime / (1000 * 60 * 60 * 24));
    const hours = Math.floor((uptime % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((uptime % (1000 * 60 * 60)) / (1000 * 60));

    if (days > 0) return `${days}天 ${hours}小时 ${minutes}分钟`;
    if (hours > 0) return `${hours}小时 ${minutes}分钟`;
    return `${minutes}分钟`;
  };

  const formatMemorySize = (bytes: number) => {
    const gb = bytes / (1024 * 1024 * 1024);
    return `${gb.toFixed(2)} GB`;
  };

  useEffect(() => {
    mounted.current = true;
    const initialLoad = setTimeout(() => { void loadData(); }, 0);
    const interval = setInterval(() => { void loadData(); }, 30000);
    return () => {
      mounted.current = false;
      requestGeneration.current += 1;
      inFlight.current = false;
      clearTimeout(initialLoad);
      clearInterval(interval);
    };
  }, [loadData]);

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '400px' }}>
        <Spin size="large" />
      </div>
    );
  }

  // An old snapshot must not imply current health while a refresh is pending.
  const info = refreshing ? null : systemInfo;
  const status = refreshing ? null : systemStatus;
  const numeric = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
  const text = (value: unknown): string =>
    typeof value === 'string' && value.trim() ? value : '—';
  const memoryValue = numeric(info?.memory?.usagePercent);
  const memoryUsage = memoryValue !== null && memoryValue <= 100 ? memoryValue : null;
  const systemLoad = numeric(status?.systemLoad);
  const uptime = numeric(status?.uptime);
  const usedMemory = numeric(info?.memory?.used);
  const maxMemory = numeric(info?.memory?.max);
  const processors = numeric(info?.operatingSystem?.processors);
  const statusText = status ? text(status.status) : '状态未知';
  const healthy = ['正常运行', 'UP', 'RUNNING', 'HEALTHY'].includes(statusText.toUpperCase());
  const unhealthy = ['异常', '运行异常', 'DOWN', 'FAILED', 'UNHEALTHY'].includes(statusText.toUpperCase());
  const statusColor = healthy ? '#52c41a' : unhealthy ? '#ff4d4f' : '#8c8c8c';
  const usageColor = (value: number | null) => value === null ? '#8c8c8c'
    : value > 80 ? '#ff4d4f' : value > 60 ? '#faad14' : '#52c41a';

  return (
    <div style={{ padding: 0 }}>
      {(infoError || statusError) && <Alert type="error" showIcon message={[infoError, statusError].filter(Boolean).join('；')} action={<Button loading={refreshing} disabled={refreshing} onClick={() => { void loadData(); }}>重新加载</Button>} style={{ marginBottom: 16 }} />}
      <div style={{ marginBottom: 12 }}><Text type="secondary">{refreshing ? '正在更新，当前状态待确认' : updatedAt ? `最近完整更新时间：${updatedAt}${infoError || statusError ? '（当前部分数据不可用）' : ''}` : '尚无完整的监控数据'}</Text></div>
      <Card style={{ marginBottom: isMobile ? 16 : 24 }}>
        <Title level={isMobile ? 5 : 4} style={{ margin: '0 0 16px 0' }}>
          <CloudServerOutlined style={{ marginRight: 8, color: '#1890ff' }} />
          系统状态概览
        </Title>

        <Row gutter={[isMobile ? 8 : 16, isMobile ? 8 : 16]}>
          <Col span={isMobile ? 24 : 6}>
            <Card size="small">
              <Statistic
                title="系统版本"
                value={text(info?.application?.name)}
                suffix={info?.application?.version ? text(info.application.version) : undefined}
                valueStyle={{ fontSize: isMobile ? 14 : 16, color: '#1890ff' }}
              />
            </Card>
          </Col>
          <Col span={isMobile ? 24 : 6}>
            <Card size="small">
              <Statistic
                title="运行状态"
                value={statusText}
                valueStyle={{ fontSize: isMobile ? 14 : 16, color: statusColor }}
                prefix={healthy ? <CheckCircleOutlined /> : <WarningOutlined />}
              />
            </Card>
          </Col>
          <Col span={isMobile ? 24 : 6}>
            <Card size="small">
              <Statistic
                title="系统负载"
                value={systemLoad ?? '—'}
                suffix={systemLoad === null ? undefined : '%'}
                valueStyle={{
                  fontSize: isMobile ? 14 : 16,
                  color: usageColor(systemLoad)
                }}
                prefix={systemLoad === null || systemLoad > 80 ? <WarningOutlined /> : <CheckCircleOutlined />}
              />
            </Card>
          </Col>
          <Col span={isMobile ? 24 : 6}>
            <Card size="small">
              <Statistic
                title="运行时间"
                value={uptime === null ? '—' : formatUptime(uptime)}
                valueStyle={{ fontSize: isMobile ? 12 : 14, color: '#722ed1' }}
                prefix={<ClockCircleOutlined />}
              />
            </Card>
          </Col>
        </Row>
      </Card>

      <Card style={{ marginBottom: isMobile ? 16 : 24 }}>
        <Title level={isMobile ? 5 : 4} style={{ margin: '0 0 16px 0' }}>
          <DatabaseOutlined style={{ marginRight: 8, color: '#1890ff' }} />
          系统资源监控
        </Title>

        <Row gutter={[isMobile ? 16 : 24, isMobile ? 16 : 24]}>
          <Col span={isMobile ? 24 : 12}>
            <div style={{ marginBottom: 16 }}>
              <Text strong>内存使用情况</Text>
              <div style={{ marginTop: 8 }}>
                {memoryUsage === null ? <Text type="secondary">—</Text> : <Progress
                  percent={memoryUsage}
                  strokeColor={usageColor(memoryUsage)}
                  format={() => `${memoryUsage}%`}
                />}
                <div style={{ marginTop: 8, fontSize: 13, color: '#666' }}>
                  已用: {usedMemory === null ? '—' : formatMemorySize(usedMemory)} /
                  总计: {maxMemory === null ? '—' : formatMemorySize(maxMemory)}
                </div>
              </div>
            </div>

            <div>
              <Text strong>CPU 信息</Text>
              <div style={{ marginTop: 8 }}>
                <Descriptions size="small" column={1}>
                  <Descriptions.Item label="处理器核心">{processors === null ? '—' : `${processors} 核`}</Descriptions.Item>
                  <Descriptions.Item label="系统负载">{systemLoad === null ? '—' : `${systemLoad}%`}</Descriptions.Item>
                </Descriptions>
              </div>
            </div>
          </Col>

          <Col span={isMobile ? 24 : 12}>
            <div style={{ marginBottom: 16 }}>
              <Text strong>技术栈信息</Text>
              <div style={{ marginTop: 8 }}>
                <Descriptions size="small" column={1}>
                  <Descriptions.Item label="后端框架">{text(info?.techStack?.backend)}</Descriptions.Item>
                  <Descriptions.Item label="前端框架">{text(info?.techStack?.frontend)}</Descriptions.Item>
                  <Descriptions.Item label="数据库">{text(info?.techStack?.database)}</Descriptions.Item>
                  <Descriptions.Item label="认证方式">{text(info?.techStack?.authentication)}</Descriptions.Item>
                </Descriptions>
              </div>
            </div>
          </Col>
        </Row>
      </Card>

      <Row gutter={[isMobile ? 16 : 16, isMobile ? 16 : 16]}>
        <Col span={isMobile ? 24 : 12}>
          <Card>
            <Title level={5} style={{ margin: '0 0 16px 0' }}>
              <InfoCircleOutlined style={{ marginRight: 8, color: '#1890ff' }} />
              操作系统
            </Title>
            <Descriptions size="small" column={1}>
              <Descriptions.Item label="系统名称">{text(info?.operatingSystem?.name)}</Descriptions.Item>
              <Descriptions.Item label="系统版本">{text(info?.operatingSystem?.version)}</Descriptions.Item>
              <Descriptions.Item label="系统架构">{text(info?.operatingSystem?.arch)}</Descriptions.Item>
            </Descriptions>
          </Card>
        </Col>

        <Col span={isMobile ? 24 : 12}>
          <Card>
            <Title level={5} style={{ margin: '0 0 16px 0' }}>
              <InfoCircleOutlined style={{ marginRight: 8, color: '#1890ff' }} />
              Java 环境
            </Title>
            <Descriptions size="small" column={1}>
              <Descriptions.Item label="Java 版本">{text(info?.java?.version)}</Descriptions.Item>
              <Descriptions.Item label="Java 厂商">{text(info?.java?.vendor)}</Descriptions.Item>
              <Descriptions.Item label="安装路径" span={2}>
                <Text style={{ fontSize: 12, wordBreak: 'break-all' }}>
                  {text(info?.java?.home)}
                </Text>
              </Descriptions.Item>
            </Descriptions>
          </Card>
        </Col>
      </Row>
    </div>
  );
};

export default SystemInfoContent;
