import { Button, Input, Select, Space, Table, Tag, Typography, Upload } from 'antd';
import { DownloadOutlined, UploadOutlined } from '@ant-design/icons';
import type { Application } from '../services/applicationService';
import type { LicenseImportResult } from '../services/licenseService';
import './LicenseImportPanel.css';

const { Text } = Typography;

export default function LicenseImportPanel({ applications, appId, onAppChange, pending, downloading, onDownload, onImport, result }: {
  applications: Application[];
  appId?: number;
  onAppChange: (id: number) => void;
  pending: boolean;
  downloading: boolean;
  onDownload: () => void;
  onImport: (file: File) => void;
  result: LicenseImportResult | null;
}) {
  return <div className="license-import-panel">
    <div className="license-import-target">
      <label htmlFor="license-import-application">导入到应用</label>
      <Select id="license-import-application" value={appId} placeholder="请选择实际应用" disabled={pending}
        showSearch optionFilterProp="label" onChange={onAppChange}
        options={applications.map(app => ({ value: app.id, label: app.appName }))} />
      <Text type="secondary">文件中的“应用”列不会改变这里的选择。</Text>
    </div>

    <div className="license-import-template">
      <div><strong>按模板填写</strong><p>只在“导入数据”页填写真实卡密，另附填写示例和字段说明。</p></div>
      <Button icon={<DownloadOutlined />} onClick={onDownload} loading={downloading} disabled={pending}>下载导入模板</Button>
    </div>

    <div className="license-import-reference">
      <div className="license-import-reference-heading"><strong>填写参考</strong><Tag>必填两项</Tag></div>
      <div className="license-import-example"><span>卡密</span><Input value="会员卡-中文#2027" readOnly tabIndex={-1} aria-label="卡密填写示例" /></div>
      <div className="license-import-example"><span>类型</span><span>月卡、3天卡、72小时、永久卡</span></div>
      <div className="license-import-example"><span>状态</span><span>自动设为“未使用”，无需填写</span></div>
      <p>使用与解绑次数填上限，0 表示不限；到期时间选填。</p>
    </div>

    <Upload.Dragger accept=".xlsx" showUploadList={false} multiple={false}
      beforeUpload={file => { onImport(file); return false; }} disabled={pending || !appId}>
      <p className="ant-upload-drag-icon"><UploadOutlined /></p>
      <p className="ant-upload-text">{pending ? '正在导入，请稍候' : appId ? '选择或拖入填写好的文件' : '请先选择导入应用'}</p>
      <p className="ant-upload-hint">仅支持 .xlsx，最大 10 MB；重复卡密不会重复导入。</p>
    </Upload.Dragger>

    {result && <section className="license-import-result" aria-label="导入结果" aria-live="polite">
      <strong>导入结果</strong>
      <Space wrap className="license-import-totals">
        <span>共 {result.totalRows} 条</span><Text type="success">成功 {result.successCount} 条</Text>
        <Text type={result.failCount ? 'danger' : 'secondary'}>失败 {result.failCount} 条</Text>
      </Space>
      {result.totalRows === 0 && <p>文件中没有可导入的数据，请在“导入数据”页填写后重新上传。</p>}
      {result.failItems.length > 0 && <Table size="small" dataSource={result.failItems} rowKey="rowNumber" pagination={false}
        scroll={{ x: 520, y: 220 }} columns={[
          { title: '行号', dataIndex: 'rowNumber', width: 64 },
          { title: '卡密', dataIndex: 'keyCode', width: 200, render: (value: string) => <span className="license-import-key">{value || '—'}</span> },
          { title: '失败原因', dataIndex: 'reason', width: 256 },
        ]} />}
    </section>}
  </div>;
}
