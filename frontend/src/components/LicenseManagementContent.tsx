import { listMyAgents, type MyAgentSummary } from '../services/appAgentService';
import { isAxiosError } from 'axios';
import { getErrorMessage } from '../services/apiResponse';
import React, { useState, useEffect, useRef } from 'react';
import M5BottomSheet from './M5BottomSheet';
import LicenseImportPanel from './LicenseImportPanel';
import { licenseKeyLength, clipLicenseKey, validateLicenseKey } from '../utils/licenseKeyCode';
import {
  Typography,
  Alert,
  Space,
  Button,
  Table,
  Tag,
  Modal,
  Form,
  Input,
  Select,
  message,
  Row,
  Col,
  InputNumber,
  Badge,
  Dropdown,
  type MenuProps,
  type FormInstance,
  type BadgeProps,
  DatePicker,
  TimePicker,
  Switch,
  Tooltip,
  Spin,
  Checkbox,
  Pagination,
  Grid,
} from 'antd';
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  ReloadOutlined,
  MoreOutlined,
  PoweroffOutlined,
  CheckCircleOutlined,
  ExportOutlined,
  ImportOutlined,
  KeyOutlined,
  DisconnectOutlined,
} from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import {
  getLicenseList,
  createLicense,
  batchCreateLicenses,
  batchAddLicenseTime,
  batchSubtractLicenseTime,
  batchUpdateLicenseStatus,
  batchUnbindLicenses,
  batchSetLicenseUseLimit,
  batchSetLicenseUnbindLimit,
  batchSetLicenseUseTime,
  batchDeleteLicenses,
  updateLicense,
  deleteLicense,
  updateLicenseStatus,
  unbindLicenseDevice,
  unbindLicenseIp,
  exportLicenses,
  downloadImportTemplate,
  importLicenses,
  type LicenseKey,
  type LicenseKeyDTO,
  type LicenseKeyQuery,
  type LicenseBatchCreateDTO,
  type LicenseBatchOperateResult,
  type LicenseImportResult,
} from '../services/licenseService';
import { getAllApplicationOptions, type Application } from '../services/applicationService';

import { applicationScope } from '../utils/applicationScope';
import { ListEmpty, ListFilters, ListHeading, ListSearch, SelectionBar } from './ManagementList';

const { Text, Paragraph } = Typography;
const { TextArea } = Input;
const { Option } = Select;
const BATCH_FORM_PRESET_KEY = 'license.batchFormPreset.v1';
const CREATE_FORM_PRESET_KEY = 'license.createFormPreset.v1';

type LicenseFormValues = Omit<LicenseKeyDTO, 'expiresAt' | 'useTimeStart' | 'useTimeEnd'> & {
  keyCode?: string;
  expiresAt?: Dayjs | null;
  useTimeStart?: Dayjs | null;
  useTimeEnd?: Dayjs | null;
};
type BatchFormValues = LicenseBatchCreateDTO & { durationUnit?: string };
type LicensePreset = Partial<BatchFormValues>;
function readLicensePreset(raw: string): LicensePreset {
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const preset: LicensePreset = {};
  if ('appId' in value && typeof value.appId === 'number') preset.appId = value.appId;
  if ('keyPrefix' in value && typeof value.keyPrefix === 'string') preset.keyPrefix = value.keyPrefix;
  if ('keyType' in value && typeof value.keyType === 'string') preset.keyType = value.keyType;
  if ('durationValue' in value && typeof value.durationValue === 'number') preset.durationValue = value.durationValue;
  if ('durationUnit' in value && typeof value.durationUnit === 'string') preset.durationUnit = value.durationUnit;
  if ('totalCount' in value && typeof value.totalCount === 'number') preset.totalCount = value.totalCount;
  if ('useLimit' in value && typeof value.useLimit === 'number') preset.useLimit = value.useLimit;
  if ('unbindLimit' in value && typeof value.unbindLimit === 'number') preset.unbindLimit = value.unbindLimit;
  if ('remark' in value && typeof value.remark === 'string') preset.remark = value.remark;
  return preset;
}
function isFormValidationError(error: unknown): boolean {
  return !!error && typeof error === 'object' && 'errorFields' in error;
}

const lengthOptions = Array.from({ length: 28 }, (_, index) => ({
  value: index + 5,
  label: `${index + 5} 位`,
}));

function CardLength({ single = false }: { single?: boolean }) {
  return <Form.Item noStyle shouldUpdate>
    {({ getFieldValue }) => {
      const length = getFieldValue('keyLength') ?? 16;
      const prefix = licenseKeyLength(getFieldValue(single ? 'keyCode' : 'keyPrefix') || '');
      const custom = single && prefix >= 6;
      return <Form.Item label="制卡位数" name="keyLength" initialValue={16}
        extra={custom ? `使用完整卡密，共 ${prefix} 位` : prefix >= length ? '前缀须短于制卡位数' : `含前缀 ${prefix} 位，随机生成 ${length - prefix} 位`}>
        <Select options={lengthOptions} disabled={custom} />
      </Form.Item>;
    }}
  </Form.Item>;
}

/** 批量生成卡密表单（移动端 & 桌面端复用） */
const BatchGenerateForm: React.FC<{
  mutationPending: boolean;
  form: FormInstance<BatchFormValues>;
  applications: Application[];
  keyTypeOptions: { label: string; value: string }[];
}> = ({ form, applications, keyTypeOptions, mutationPending }) => (
  <Form form={form} layout="vertical" style={{ marginTop: 16 }} disabled={mutationPending}>
    <Row gutter={16}>
      <Col span={12}>
        <Form.Item label="所属应用" name="appId" rules={[{ required: true, message: '请选择应用' }]}>
          <Select placeholder="选择应用" disabled={mutationPending}>
            {applications.map(app => (<Option key={app.id} value={app.id}>{app.appName}</Option>))}
          </Select>
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item label="批次名称" name="batchName" rules={[{ required: true, message: '请输入批次名称' }]}>
          <Input placeholder="例如：2024年1月批次" />
        </Form.Item>
      </Col>
    </Row>
    <Row gutter={16}>
      <Col span={12}><CardLength /></Col>
      <Col span={12}>
        <Form.Item
          label="卡密前缀"
          name="keyPrefix" dependencies={["keyLength"]}
          extra="支持中文、字母、数字和常用符号，前缀计入总位数。"
          rules={[{ validator: (_, value: string | undefined) => validateLicenseKey(value, 1, (form.getFieldValue("keyLength") ?? 16) - 1) }]}
          getValueFromEvent={(e) => (e?.target?.value ?? '').replace(/[a-z]/g, (letter: string) => letter.toUpperCase())}
        >
          <Input placeholder="例如：VIP（可留空）" showCount count={{ max: 31, strategy: licenseKeyLength, exceedFormatter: clipLicenseKey }} />
        </Form.Item>
      </Col>
    </Row>
    <Row gutter={16}>
      <Col span={12}>
        <Form.Item label="卡密类型" name="keyType" rules={[{ required: true, message: '请选择卡密类型' }]}>
          <Select placeholder="选择类型" onChange={(v) => { if (v === 'CUSTOM') form.setFieldValue('durationUnit', 'DAY'); }} disabled={mutationPending}>
            {keyTypeOptions.map(opt => (<Option key={opt.value} value={opt.value}>{opt.label}</Option>))}
          </Select>
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item label="生成数量" name="totalCount" rules={[{ required: true, message: '请输入生成数量' }]}>
          <InputNumber min={1} max={1000} style={{ width: '100%' }} precision={0} />
        </Form.Item>
      </Col>
      <Col span={12} />
    </Row>
    <Form.Item noStyle shouldUpdate={(p, c) => p.keyType !== c.keyType}>
      {({ getFieldValue }) => {
        const kt = getFieldValue('keyType');
        if (kt === 'CUSTOM') {
          return (
            <Row gutter={16}>
              <Col span={12}>
                <Form.Item label="时长数值" name="durationValue" rules={[{ required: true, message: '请输入时长数值' }]}>
                  <InputNumber min={1} style={{ width: '100%' }} placeholder="例如：3、100、365" precision={0} />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item label="时长单位" name="durationUnit" rules={[{ required: true, message: '请选择时长单位' }]}>
                  <Select placeholder="选择单位" disabled={mutationPending}>
                    <Option value="HOUR">小时</Option><Option value="DAY">天</Option><Option value="MONTH">月</Option><Option value="YEAR">年</Option>
                  </Select>
                </Form.Item>
              </Col>
            </Row>
          );
        }
        if (kt && kt !== 'PERMANENT' && kt !== 'CUSTOM') {
          return (
            <Form.Item label="倍数" name="durationValue" tooltip="例如：3天卡输入3，5月卡输入5" rules={[{ required: true, message: '请输入倍数' }]}>
              <InputNumber min={1} max={999} style={{ width: '100%' }} placeholder="输入倍数，例如：1、3、5、10" precision={0} />
            </Form.Item>
          );
        }
        return null;
      }}
    </Form.Item>
    <Row gutter={16}>
      <Col span={12}>
        <Form.Item label="使用次数限制" name="useLimit" tooltip="0表示不限制">
          <InputNumber min={0} style={{ width: '100%' }} placeholder="0=不限" precision={0} />
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item label="解绑次数限制" name="unbindLimit" tooltip="0表示不限制">
          <InputNumber min={0} style={{ width: '100%' }} placeholder="0=不限" precision={0} />
        </Form.Item>
      </Col>
    </Row>
    <Row gutter={16}>
      <Col span={12}><Form.Item label="验证设备" name="deviceCheckEnabled" valuePropName="checked"><Switch /></Form.Item></Col>
      <Col span={12}><Form.Item label="验证IP" name="ipCheckEnabled" valuePropName="checked"><Switch /></Form.Item></Col>
    </Row>
    <Form.Item label="备注" name="remark">
      <TextArea rows={3} placeholder="输入批次备注信息" />
    </Form.Item>
  </Form>
);

/** 创建/编辑卡密表单（移动端 & 桌面端复用） */
const CreateEditForm: React.FC<{
  mutationPending: boolean;
  form: FormInstance<LicenseFormValues>;
  editingLicense: LicenseKey | null;
  applications: Application[];
  keyTypeOptions: { label: string; value: string }[];
}> = ({ form, editingLicense, applications, keyTypeOptions, mutationPending }) => (
  <Form form={form} layout="vertical" style={{ marginTop: 16 }} disabled={mutationPending}>
    <Row gutter={16}>
      <Col span={12}>
        <Form.Item label="所属应用" name="appId" rules={[{ required: true, message: '请选择应用' }]}>
          <Select placeholder="选择应用" disabled={mutationPending || (!!editingLicense)}>
            {applications.map(app => (
              <Option key={app.id} value={app.id}>{app.appName}</Option>
            ))}
          </Select>
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item label="卡密类型" name="keyType" rules={[{ required: true, message: '请选择卡密类型' }]}>
          <Select
            placeholder="选择类型"
            disabled={mutationPending || (!!editingLicense)}
            onChange={(value) => { if (value === 'CUSTOM') form.setFieldValue('durationUnit', 'DAY'); }}
          >
            {keyTypeOptions.map(opt => (
              <Option key={opt.value} value={opt.value}>{opt.label}</Option>
            ))}
          </Select>
        </Form.Item>
      </Col>
    </Row>

    {!editingLicense && (
      <Form.Item
        label="自定义卡密"
        name="keyCode" dependencies={["keyLength"]}
        extra="支持中文、字母、数字和常用符号，不支持空格或换行；英文字母自动转大写。"
        rules={[{ validator: (_, value: string | undefined) => validateLicenseKey(value, 1, licenseKeyLength(value || "") < 6 ? (form.getFieldValue("keyLength") ?? 16) - 1 : 64) }]}
      >
        <Input
          placeholder="留空随机生成，1–5 位为前缀，6 位起为完整卡密"
          showCount
          count={{ max: 64, strategy: licenseKeyLength, exceedFormatter: clipLicenseKey }}
          onChange={(e) => form.setFieldValue('keyCode', e.target.value.replace(/[a-z]/g, letter => letter.toUpperCase()))}
        />
      </Form.Item>
    )}
    {!editingLicense && <CardLength single />}

    <Form.Item noStyle shouldUpdate={(prev, cur) => prev.keyType !== cur.keyType}>
      {({ getFieldValue }) => {
        const keyType = getFieldValue('keyType');
        const locked = !!editingLicense;
        if (keyType === 'CUSTOM') {
          return (
            <Row gutter={16}>
              <Col span={12}>
                <Form.Item label="时长数值" name="durationValue" rules={[{ required: !locked, message: '请输入时长数值' }]}>
                  <InputNumber min={1} style={{ width: '100%' }} placeholder="例如：3、100、365" disabled={locked} precision={0} />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item label="时长单位" name="durationUnit" rules={[{ required: !locked, message: '请选择时长单位' }]}>
                  <Select placeholder="选择单位" disabled={mutationPending || (locked)}>
                    <Option value="HOUR">小时</Option>
                    <Option value="DAY">天</Option>
                    <Option value="MONTH">月</Option>
                    <Option value="YEAR">年</Option>
                  </Select>
                </Form.Item>
              </Col>
            </Row>
          );
        }
        if (keyType && keyType !== 'PERMANENT' && keyType !== 'CUSTOM') {
          return (
            <Form.Item label="倍数" name="durationValue" tooltip="例如：3天卡输入3，5月卡输入5" rules={[{ required: !locked, message: '请输入倍数' }]}>
              <InputNumber min={1} max={999} style={{ width: '100%' }} placeholder="输入倍数，例如：1、3、5、10" disabled={locked} precision={0} />
            </Form.Item>
          );
        }
        return null;
      }}
    </Form.Item>

    {editingLicense && (
      <Row gutter={16}>
        <Col span={12}>
          <Form.Item label="到期时间" name="expiresAt" tooltip="直接修改该卡密的实际到期时间">
            <DatePicker showTime format="YYYY-MM-DD HH:mm:ss" style={{ width: '100%' }} placeholder="选择到期日期和时间" />
          </Form.Item>
        </Col>
      </Row>
    )}

    <Row gutter={16}>
      <Col span={12}>
        <Form.Item label="使用次数限制" name="useLimit" tooltip="0表示不限制">
          <InputNumber min={0} style={{ width: '100%' }} placeholder="0=不限" precision={0} />
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item label="解绑次数限制" name="unbindLimit" tooltip="0表示不限制">
          <InputNumber min={0} style={{ width: '100%' }} placeholder="0=不限" precision={0} />
        </Form.Item>
      </Col>
    </Row>

    <Row gutter={16}>
      <Col span={12}>
        <Form.Item label="使用时段开始" name="useTimeStart">
          <TimePicker format="HH:mm:ss" style={{ width: '100%' }} />
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item label="使用时段结束" name="useTimeEnd">
          <TimePicker format="HH:mm:ss" style={{ width: '100%' }} />
        </Form.Item>
      </Col>
    </Row>

    <Row gutter={16}>
      <Col span={12}>
        <Form.Item label="验证设备" name="deviceCheckEnabled" valuePropName="checked">
          <Switch />
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item label="验证IP" name="ipCheckEnabled" valuePropName="checked">
          <Switch />
        </Form.Item>
      </Col>
    </Row>

    {editingLicense && (
      <Row gutter={16}>
        <Col span={12}>
          <Form.Item label="绑定设备" name="bindDeviceId" tooltip="可修改或清空。清空后该卡密下次登录可重新绑定设备（开启设备校验时生效）。">
            <Input allowClear placeholder="输入设备ID，留空表示清空" />
          </Form.Item>
        </Col>
        <Col span={12}>
          <Form.Item label="绑定IP" name="bindIp" tooltip="可修改或清空。清空后该卡密下次登录可重新绑定IP（开启IP校验时生效）。">
            <Input allowClear placeholder="输入IP，留空表示清空" />
          </Form.Item>
        </Col>
      </Row>
    )}

    <Form.Item label="备注" name="remark">
      <TextArea rows={3} placeholder="输入备注信息" />
    </Form.Item>
  </Form>
);

const LicenseManagementContent: React.FC = () => {
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;
  const [licenses, setLicenses] = useState<LicenseKey[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [loading, setLoading] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [batchModalVisible, setBatchModalVisible] = useState(false);
  const [batchAddTimeVisible, setBatchAddTimeVisible] = useState(false);
  const [batchSubtractTimeVisible, setBatchSubtractTimeVisible] = useState(false);
  const [batchUnbindVisible, setBatchUnbindVisible] = useState(false);
  const [batchUseLimitVisible, setBatchUseLimitVisible] = useState(false);
  const [batchUnbindLimitVisible, setBatchUnbindLimitVisible] = useState(false);
  const [batchUseTimeVisible, setBatchUseTimeVisible] = useState(false);
  const [importVisible, setImportVisible] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importAppId, setImportAppId] = useState<number>();
  const [templateDownloading, setTemplateDownloading] = useState(false);
  const [importResult, setImportResult] = useState<LicenseImportResult | null>(null);
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  const [showAllColumns, setShowAllColumns] = useState(false);
  const [editingLicense, setEditingLicense] = useState<LicenseKey | null>(null);
  const [form] = Form.useForm<LicenseFormValues>();
  const [batchForm] = Form.useForm<BatchFormValues>();
  const [agentQuotes, setAgentQuotes] = useState<MyAgentSummary[]>([]);
  useEffect(() => {
    if (!modalVisible && !batchModalVisible) return;
    let active = true;
    void listMyAgents().then(result => {
      if (active && result.code === 200 && Array.isArray(result.data)) setAgentQuotes(result.data);
    }).catch(() => { if (active) setAgentQuotes([]); });
    return () => { active = false; };
  }, [modalVisible, batchModalVisible]);
  const singleApp = Form.useWatch('appId', form);
  const singleType = Form.useWatch('keyType', form);
  const batchApp = Form.useWatch('appId', batchForm);
  const batchType = Form.useWatch('keyType', batchForm);
  const batchCount = Form.useWatch('totalCount', batchForm);
  const quote = (appId?: number, type?: string, quantity = 1) => {
    const agent = agentQuotes.find(item => item.appId === appId);
    if (!agent || !type || !Number.isSafeInteger(quantity) || quantity < 1) return null;
    const unitFen = Math.round((agent.prices?.[type] ?? 0) * 100);
    const cost = unitFen * quantity;
    const balance = Math.round(agent.balance * 100);
    const remaining = agent.remaining[type] ?? 0;
    const money = (fen: number) => (fen / 100).toLocaleString('zh-CN', { style: 'currency', currency: 'CNY' });
    return <Alert className="license-cost-preview" type={cost > balance || quantity > remaining ? 'warning' : 'info'}
      message={`预计扣款 ${money(cost)}`}
      description={`单价 ${money(unitFen)} / 张 · ${quantity} 张 · 扣后余额 ${money(balance - cost)} · 剩余额度 ${remaining} 张`} />;
  };
  const [addTimeForm] = Form.useForm<{ durationValue: number; durationUnit: string }>();
  const [subtractTimeForm] = Form.useForm<{ durationValue: number; durationUnit: string }>();
  const [batchUnbindForm] = Form.useForm<{ unbindDevice: boolean; unbindIp: boolean }>();
  const [batchUseLimitForm] = Form.useForm<{ useLimit: number }>();
  const [batchUnbindLimitForm] = Form.useForm<{ unbindLimit: number }>();
  const [batchUseTimeForm] = Form.useForm<{ useTimeStart?: Dayjs | null; useTimeEnd?: Dayjs | null; clearTimeRange?: boolean }>();
  const [listFilterForm] = Form.useForm<Omit<LicenseKeyQuery, 'appId' | 'status' | 'isOnline'> & { appId?: number | ''; status?: number | ''; isOnline?: boolean | '' }>();
  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 10,
    total: 0,
  });
  const [filters, setFilters] = useState<LicenseKeyQuery>(applicationScope);
  const [keyCodeInput, setKeyCodeInput] = useState('');
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false);
  const [batchFormPreset, setBatchFormPreset] = useState<LicensePreset>({});
  const [createFormPreset, setCreateFormPreset] = useState<LicensePreset>({});
  const selectedLicenseIds = selectedRowKeys.map((k) => Number(k));
  const [mutationPending, setMutationPending] = useState(false);
  const mutationLock = useRef(false);
  const guardedMutation = async (action: () => Promise<unknown>) => {
    if (mutationLock.current) return;
    mutationLock.current = true; setMutationPending(true);
    try { await action(); }
    catch (error) {
      if (!isFormValidationError(error)) message.error(getErrorMessage(error, '操作失败，已保留输入，请重试'));
    } finally { mutationLock.current = false; setMutationPending(false); }
  };
  const cardIdentity = (record: LicenseKey) => `${record.appName || applications.find(app => app.id === record.appId)?.appName || `应用 #${record.appId}`} · 卡密尾号 ${record.keyCode.slice(-4)} · #${record.id}`;


  const showGeneratedKeysModal = (title: string, keys: string[], onViewBatch?: () => void) => {
    const list = (keys || []).map((k) => (k ?? '').trim()).filter(Boolean);
    if (!list.length) {
      return;
    }
    const text = list.join('\n');
    const doCopyAll = async () => {
      try {
        await navigator.clipboard.writeText(text);
        message.success('已复制');
      } catch {
        message.warning('复制失败，请手动复制');
      }
    };
    const generatedModal = Modal.info({
      title,
      width: 720,
      icon: null,
      closable: true,
      maskClosable: true,
      footer: (
        <div style={{ textAlign: 'right' }}>
          {onViewBatch && <Button onClick={() => { generatedModal.destroy(); onViewBatch(); }}>查看本批卡密</Button>}
          <Button type="primary" onClick={() => void doCopyAll()} disabled={mutationPending}>
            一键复制
          </Button>
        </div>
      ),
      content: (
        <div>
          <Space style={{ marginBottom: 12 }} wrap>
            <Text type="secondary">共 {list.length} 条</Text>
          </Space>
          <TextArea
            value={text}
            readOnly
            autoSize={{ minRows: 8, maxRows: 16 }}
            style={{ fontFamily: 'Consolas, Monaco, monospace' }}
            onFocus={(e) => e.target.select()}
          />
        </div>
      ),
    });
  };

  const activeAdvancedFilterCount = [
    filters.appId,
    filters.keyType,
    filters.status,
    filters.isOnline,
    filters.remark,
    filters.batchName,
    filters.batchId,
  ].filter((v) => v !== undefined && v !== null && v !== '').length;

  // 卡密类型选项
  const keyTypeOptions = [
    { label: '天卡', value: 'DAY' },
    { label: '周卡', value: 'WEEK' },
    { label: '月卡', value: 'MONTH' },
    { label: '季卡', value: 'QUARTER' },
    { label: '半年卡', value: 'HALF_YEAR' },
    { label: '年卡', value: 'YEAR' },
    { label: '永久卡', value: 'PERMANENT' },
    { label: '自定义', value: 'CUSTOM' },
  ];

  const batchActionOptions = [
    { label: '批量加时', value: 'addTime' },
    { label: '批量扣时', value: 'subtractTime' },
    { label: '批量解绑', value: 'unbind' },
    { label: '批量启用', value: 'enable' },
    { label: '批量禁用', value: 'disable' },
    { label: '批量删除', value: 'delete' },
    { label: '批量设置使用次数限制', value: 'setUseLimit' },
    { label: '批量设置解绑次数限制', value: 'setUnbindLimit' },
    { label: '批量设置使用时间段限制', value: 'setUseTime' },
  ];

  // 获取应用列表
  const fetchApplications = async () => {
    try {
      const result = await getAllApplicationOptions();
      if (result.code === 200 && result.data) {
        setApplications(result.data.records || []);
      }
    } catch (error) {
      message.error(getErrorMessage(error, '请求失败，请重试'));
    }
  };

  // 获取卡密列表
  const listRequest = useRef(0);
  const fetchLicenses = async (page = 1, size = 10, filterParams: LicenseKeyQuery = {}) => {
    const request = ++listRequest.current;
    setLoading(true);
    try {
      const result = await getLicenseList({
        current: page,
        size: size,
        ...filterParams,
      });
      
      if (request !== listRequest.current) return;
      if (result.code === 200 && result.data) {
        setLicenses(result.data.records || []);
        setPagination({
          current: result.data.current || page,
          pageSize: result.data.size || size,
          total: result.data.total || 0,
        });
      }
    } catch (error) {
      if (request !== listRequest.current) return;
      message.error(getErrorMessage(error, '获取卡密列表失败'));
    } finally {
      if (request === listRequest.current) setLoading(false);
    }
  };

  useEffect(() => {
    fetchApplications();
    fetchLicenses(1, 10, applicationScope());
  }, []);

  useEffect(() => {
    setKeyCodeInput(filters.keyword ?? '');
  }, [filters.keyword]);

  useEffect(() => {
    try {
      const batchRaw = localStorage.getItem(BATCH_FORM_PRESET_KEY);
      if (batchRaw) {
        setBatchFormPreset(readLicensePreset(batchRaw));
      }
      const createRaw = localStorage.getItem(CREATE_FORM_PRESET_KEY);
      if (createRaw) {
        setCreateFormPreset(readLicensePreset(createRaw));
      }
    } catch {
      /* ignore */
    }
  }, []);

  const syncListFilterFormFromFilters = () => {
    listFilterForm.setFieldsValue({
      appId: filters.appId,
      keyType: filters.keyType,
      status: filters.status,
      isOnline: filters.isOnline,
      remark: filters.remark,
      batchName: filters.batchName,
    });
  };

  const handleAdvancedFilterQuery = async () => {
    const v = await listFilterForm.validateFields();
    const next = { ...filters };
    if (v.appId != null && v.appId !== '') {
      next.appId = v.appId;
    } else {
      delete next.appId;
    }
    if (v.keyType) {
      next.keyType = v.keyType;
    } else {
      delete next.keyType;
    }
    if (v.status != null && v.status !== '') {
      next.status = v.status;
    } else {
      delete next.status;
    }
    if (v.isOnline != null && v.isOnline !== '') {
      next.isOnline = v.isOnline;
    } else {
      delete next.isOnline;
    }
    if (v.remark) {
      next.remark = v.remark.trim();
    } else {
      delete next.remark;
    }
    if (v.batchName) {
      next.batchName = v.batchName.trim();
    } else {
      delete next.batchName;
    }
    setFilters(next);
    setSelectedRowKeys([]);
    fetchLicenses(1, pagination.pageSize, next);
    setFilterPopoverOpen(false);
  };

  const handleAdvancedFilterReset = () => {
    listFilterForm.resetFields();
    const next = { ...filters };
    delete next.appId;
    delete next.keyType;
    delete next.status;
    delete next.isOnline;
    delete next.remark;
    delete next.batchName;
    delete next.batchId;
    setFilters(next);
    setSelectedRowKeys([]);
    fetchLicenses(1, pagination.pageSize, next);
  };

  const applyKeyCodeSearch = (raw?: string) => {
    const trimmed = (raw ?? keyCodeInput).trim();
    const next = { ...filters };
    if (trimmed) {
      next.keyword = trimmed;
    } else {
      delete next.keyword;
    }
    setFilters(next);
    setSelectedRowKeys([]);
    fetchLicenses(1, pagination.pageSize, next);
  };

  // 打开创建/编辑弹窗
  const handleOpenModal = (license?: LicenseKey) => {
    if (mutationLock.current) return;
    setEditingLicense(license || null);
    if (license) {
      form.setFieldsValue({
        appId: license.appId,
        keyType: license.keyType,
        durationValue: license.durationValue,
        expiresAt: license.expiresAt ? dayjs(license.expiresAt) : null,
        useLimit: license.useLimit,
        unbindLimit: license.unbindLimit,
        bindDeviceId: license.bindDeviceId,
        bindIp: license.bindIp,
        useTimeStart: license.useTimeStart ? dayjs(license.useTimeStart, 'HH:mm:ss') : null,
        useTimeEnd: license.useTimeEnd ? dayjs(license.useTimeEnd, 'HH:mm:ss') : null,
        deviceCheckEnabled: license.deviceCheckEnabled,
        ipCheckEnabled: license.ipCheckEnabled,
        remark: license.remark,
      });
    } else {
      form.resetFields();
      form.setFieldsValue({
        useLimit: 0,
        unbindLimit: 0,
        deviceCheckEnabled: true,
        ipCheckEnabled: false,
        ...createFormPreset,
        durationValue: createFormPreset.keyType === 'CUSTOM' ? createFormPreset.durationValue ?? 1 : 1,
        ...(filters.appId && { appId: filters.appId }),
      });
      form.setFieldsValue({
        deviceCheckEnabled: true,
        ipCheckEnabled: false,
      });
    }
    setModalVisible(true);
  };

  // 打开批量生成弹窗
  const handleOpenBatchModal = () => {
    if (mutationLock.current) return;
    batchForm.resetFields();
    batchForm.setFieldsValue({
      totalCount: 10,
      useLimit: 0,
      unbindLimit: 0,
      deviceCheckEnabled: true,
      ipCheckEnabled: false,
      ...batchFormPreset,
      durationValue: batchFormPreset.keyType === 'CUSTOM' ? batchFormPreset.durationValue ?? 1 : 1,
      ...(filters.appId && { appId: filters.appId }),
    });
    batchForm.setFieldsValue({
      deviceCheckEnabled: true,
      ipCheckEnabled: false,
    });
    setBatchModalVisible(true);
  };

  // 提交创建/编辑
  const handleSubmit = () => guardedMutation(async () => {
    try {
      const values = await form.validateFields();
      
      const clearUseTimeRange = !values.useTimeStart && !values.useTimeEnd
        && !!(editingLicense?.useTimeStart || editingLicense?.useTimeEnd);
      if (!!values.useTimeStart !== !!values.useTimeEnd) {
        message.warning('请同时填写开始和结束时间，或同时清空以取消限制');
        return;
      }
      const dto = {
        ...values,
        clearUseTimeRange,
        expiresAt: values.expiresAt ? values.expiresAt.format('YYYY-MM-DDTHH:mm:ss') : undefined,
        useTimeStart: values.useTimeStart ? values.useTimeStart.format('HH:mm:ss') : undefined,
        useTimeEnd: values.useTimeEnd ? values.useTimeEnd.format('HH:mm:ss') : undefined,
        // 编辑时：始终传绑定字段，空值传空字符串以触发后端清空
        bindDeviceId: editingLicense
          ? (values.bindDeviceId == null ? '' : String(values.bindDeviceId).trim())
          : undefined,
        bindIp: editingLicense
          ? (values.bindIp == null ? '' : String(values.bindIp).trim())
          : undefined,
      };

      if (editingLicense) {
        // 类型与时长生成后固定，不参与更新请求
        const updateDto: Partial<LicenseKeyDTO> = { ...dto };
        delete updateDto.keyType;
        delete updateDto.durationValue;
        delete updateDto.durationUnit;
        delete updateDto.appId;
        await updateLicense(editingLicense.id, updateDto);
        message.success('卡密更新成功');
      } else {
        const nextCreatePreset = {
          appId: values.appId,
          keyType: values.keyType,
          durationValue: values.durationValue,
          durationUnit: values.durationUnit,
          useLimit: values.useLimit,
          unbindLimit: values.unbindLimit,
          remark: values.remark,
        };
        setCreateFormPreset(nextCreatePreset);
        try {
          localStorage.setItem(CREATE_FORM_PRESET_KEY, JSON.stringify(nextCreatePreset));
        } catch {
          /* ignore */
        }
        const result = await createLicense(dto);
        message.success(result?.message || '卡密创建成功');
        const keyCode = result?.data?.keyCode;
        if (keyCode) {
          showGeneratedKeysModal('已生成卡密', [String(keyCode)]);
        }
      }

      setModalVisible(false);
      fetchLicenses(pagination.current, pagination.pageSize, filters);
    } catch (error: unknown) {
      message.error(getErrorMessage(error, '操作失败'));
    }
  });

  const openBatchAddTimeModal = () => {
    if (selectedRowKeys.length === 0) {
      message.warning('请先勾选需要加时的卡密');
      return;
    }
    addTimeForm.setFieldsValue({ durationValue: 1, durationUnit: 'DAY' });
    setBatchAddTimeVisible(true);
  };

  const openBatchSubtractTimeModal = () => {
    if (selectedRowKeys.length === 0) {
      message.warning('请先勾选需要扣时的卡密');
      return;
    }
    subtractTimeForm.setFieldsValue({ durationValue: 1, durationUnit: 'DAY' });
    setBatchSubtractTimeVisible(true);
  };

  const showBatchResult = (title: string, result: LicenseBatchOperateResult | { successCount: number; failCount: number; failures?: Array<{ keyCode?: string; id: number; reason: string }> }) => {
    message.success(`${title}完成：成功 ${result.successCount} 条，失败 ${result.failCount} 条`);
    if (result.failures?.length) {
      Modal.warning({
        title: `以下卡密未${title}`,
        width: 600,
        content: (
          <ul style={{ maxHeight: 280, overflow: 'auto', margin: '8px 0 0', paddingLeft: 20 }}>
            {result.failures.map((f, i) => (
              <li key={i} style={{ marginBottom: 4 }}>
                <Tag>{f.keyCode || `#${f.id}`}</Tag>：{f.reason}
              </li>
            ))}
          </ul>
        ),
      });
    }
  };

  const handleBatchActionConfirm = (selectedBatchAction: string) => {
    if (mutationLock.current) return;
    if (selectedRowKeys.length === 0) {
      message.warning('请先勾选需要操作的卡密');
      return;
    }
    switch (selectedBatchAction) {
      case 'addTime':
        openBatchAddTimeModal();
        break;
      case 'subtractTime':
        openBatchSubtractTimeModal();
        break;
      case 'unbind':
        batchUnbindForm.setFieldsValue({ unbindDevice: true, unbindIp: false });
        setBatchUnbindVisible(true);
        break;
      case 'enable':
      case 'disable': {
        const enable = selectedBatchAction === 'enable';
        const action = enable ? '启用' : '禁用';
        Modal.confirm({
      maskClosable: false, keyboard: false, closable: false,
      onCancel: (close: () => void) => { if (!mutationLock.current) close(); },
          title: `批量${action}卡密`,
          content: `确定${action}当前已勾选的 ${selectedRowKeys.length} 条卡密吗？`,
          okText: `确定${action}`,
          cancelText: '取消',
          okType: enable ? 'primary' : 'danger',
          onOk: () => handleBatchStatusSubmit(enable),
        });
        break;
      }
      case 'setUseLimit':
        batchUseLimitForm.setFieldsValue({ useLimit: 0 });
        setBatchUseLimitVisible(true);
        break;
      case 'setUnbindLimit':
        batchUnbindLimitForm.setFieldsValue({ unbindLimit: 0 });
        setBatchUnbindLimitVisible(true);
        break;
      case 'setUseTime':
        batchUseTimeForm.setFieldsValue({
          clearTimeRange: false,
          useTimeStart: null,
          useTimeEnd: null,
        });
        setBatchUseTimeVisible(true);
        break;
      case 'delete':
        Modal.confirm({
      maskClosable: false, keyboard: false, closable: false,
      onCancel: (close: () => void) => { if (!mutationLock.current) close(); },
          title: '批量删除卡密',
          content: `确定删除当前已勾选的 ${selectedRowKeys.length} 条卡密吗？此操作不可恢复。`,
          okText: '确定删除',
          cancelText: '取消',
          okType: 'danger',
          onOk: () => handleBatchDeleteSubmit(),
        });
        break;
      default:
        message.warning('请先选择批量操作');
    }
  };

  const handleBatchDeleteSubmit = () => guardedMutation(async () => {
    try {
      const result = await batchDeleteLicenses({ ids: selectedLicenseIds });
      if (result.code === 200 && result.data) {
        setSelectedRowKeys([]);
        fetchLicenses(pagination.current, pagination.pageSize, filters);
        showBatchResult('删除', result.data);
      }
    } catch (error: unknown) {
      message.error(getErrorMessage(error, '批量删除失败'));
    }
  });

  const handleBatchAddTimeSubmit = () => guardedMutation(async () => {
    if (selectedRowKeys.length === 0) {
      message.warning('请先勾选需要加时的卡密');
      return;
    }
    try {
      const values = await addTimeForm.validateFields();
      const result = await batchAddLicenseTime({
        ids: selectedRowKeys.map((k) => Number(k)),
        durationValue: values.durationValue,
        durationUnit: values.durationUnit,
      });
      if (result.code === 200 && result.data) {
        const r = result.data;
        setBatchAddTimeVisible(false);
        setSelectedRowKeys([]);
        fetchLicenses(pagination.current, pagination.pageSize, filters);
        showBatchResult('加时', r);
      }
    } catch (error: unknown) {
      if (isFormValidationError(error)) {
        return;
      }
      message.error(getErrorMessage(error, '批量加时失败'));
    }
  });

  const handleBatchSubtractTimeSubmit = () => guardedMutation(async () => {
    if (selectedRowKeys.length === 0) {
      message.warning('请先勾选需要扣时的卡密');
      return;
    }
    try {
      const values = await subtractTimeForm.validateFields();
      const result = await batchSubtractLicenseTime({
        ids: selectedRowKeys.map((k) => Number(k)),
        durationValue: values.durationValue,
        durationUnit: values.durationUnit,
      });
      if (result.code === 200 && result.data) {
        const r = result.data;
        setBatchSubtractTimeVisible(false);
        setSelectedRowKeys([]);
        fetchLicenses(pagination.current, pagination.pageSize, filters);
        showBatchResult('扣时', r);
      }
    } catch (error: unknown) {
      if (isFormValidationError(error)) {
        return;
      }
      message.error(getErrorMessage(error, '批量扣时失败'));
    }
  });

  const handleBatchStatusSubmit = (enable: boolean) => guardedMutation(async () => {
    const action = enable ? '启用' : '禁用';
    try {
      const result = await batchUpdateLicenseStatus({
        ids: selectedLicenseIds,
        ...(enable ? { enable: true } : { status: 4 }),
      });
      if (result.code === 200 && result.data) {
        setSelectedRowKeys([]);
        fetchLicenses(pagination.current, pagination.pageSize, filters);
        showBatchResult(action, result.data);
      }
    } catch (error: unknown) {
      message.error(getErrorMessage(error, `批量${action}失败`));
    }
  });

  const handleBatchUnbindSubmit = () => guardedMutation(async () => {
    try {
      const values = await batchUnbindForm.validateFields();
      if (!values.unbindDevice && !values.unbindIp) {
        message.warning('请至少选择一种解绑类型');
        return;
      }
      const result = await batchUnbindLicenses({
        ids: selectedLicenseIds,
        unbindDevice: values.unbindDevice,
        unbindIp: values.unbindIp,
      });
      if (result.code === 200 && result.data) {
        setBatchUnbindVisible(false);
        setSelectedRowKeys([]);
        fetchLicenses(pagination.current, pagination.pageSize, filters);
        showBatchResult('解绑', result.data);
      }
    } catch (error: unknown) {
      if (isFormValidationError(error)) {
        return;
      }
      message.error(getErrorMessage(error, '批量解绑失败'));
    }
  });

  const handleBatchUseLimitSubmit = () => guardedMutation(async () => {
    try {
      const values = await batchUseLimitForm.validateFields();
      const result = await batchSetLicenseUseLimit({
        ids: selectedLicenseIds,
        useLimit: values.useLimit,
      });
      if (result.code === 200 && result.data) {
        setBatchUseLimitVisible(false);
        setSelectedRowKeys([]);
        fetchLicenses(pagination.current, pagination.pageSize, filters);
        showBatchResult('设置使用次数限制', result.data);
      }
    } catch (error: unknown) {
      if (isFormValidationError(error)) {
        return;
      }
      message.error(getErrorMessage(error, '批量设置使用次数限制失败'));
    }
  });

  const handleBatchUnbindLimitSubmit = () => guardedMutation(async () => {
    try {
      const values = await batchUnbindLimitForm.validateFields();
      const result = await batchSetLicenseUnbindLimit({
        ids: selectedLicenseIds,
        unbindLimit: values.unbindLimit,
      });
      if (result.code === 200 && result.data) {
        setBatchUnbindLimitVisible(false);
        setSelectedRowKeys([]);
        fetchLicenses(pagination.current, pagination.pageSize, filters);
        showBatchResult('设置解绑次数限制', result.data);
      }
    } catch (error: unknown) {
      if (isFormValidationError(error)) {
        return;
      }
      message.error(getErrorMessage(error, '批量设置解绑次数限制失败'));
    }
  });

  const handleBatchUseTimeSubmit = () => guardedMutation(async () => {
    try {
      const values = await batchUseTimeForm.validateFields();
      const clearTimeRange = !!values.clearTimeRange;
      const result = await batchSetLicenseUseTime({
        ids: selectedLicenseIds,
        clearTimeRange,
        useTimeStart: clearTimeRange || !values.useTimeStart ? undefined : values.useTimeStart.format('HH:mm:ss'),
        useTimeEnd: clearTimeRange || !values.useTimeEnd ? undefined : values.useTimeEnd.format('HH:mm:ss'),
      });
      if (result.code === 200 && result.data) {
        setBatchUseTimeVisible(false);
        setSelectedRowKeys([]);
        fetchLicenses(pagination.current, pagination.pageSize, filters);
        showBatchResult(clearTimeRange ? '清空使用时间段限制' : '设置使用时间段限制', result.data);
      }
    } catch (error: unknown) {
      if (isFormValidationError(error)) {
        return;
      }
      message.error(getErrorMessage(error, '批量设置使用时间段限制失败'));
    }
  });

  // 提交批量生成
  const handleBatchSubmit = () => guardedMutation(async () => {
    try {
      const values = await batchForm.validateFields();
      const nextPreset = {
        appId: values.appId,
        keyPrefix: values.keyPrefix,
        keyType: values.keyType,
        durationValue: values.durationValue,
        durationUnit: values.durationUnit,
        totalCount: values.totalCount,
        useLimit: values.useLimit,
        unbindLimit: values.unbindLimit,
        remark: values.remark,
      };
      setBatchFormPreset(nextPreset);
      try {
        localStorage.setItem(BATCH_FORM_PRESET_KEY, JSON.stringify(nextPreset));
      } catch {
        /* ignore */
      }
      
      const dto: LicenseBatchCreateDTO = values;

      const result = await batchCreateLicenses(dto);
      
      if (result.code === 200) {
        message.success(result?.message || `成功生成 ${values.totalCount} 个卡密`);
        setBatchModalVisible(false);
        fetchLicenses(pagination.current, pagination.pageSize, filters);
        const keys = Array.isArray(result?.data) ? result.data.map((k: LicenseKey) => k.keyCode).filter(Boolean) : [];
        if (keys.length) {
          const id = result.data?.[0]?.batchId;
          showGeneratedKeysModal('批量生成结果', keys, id == null ? undefined : () => {
            const next = { appId: values.appId, batchId: id };
            setSelectedRowKeys([]);
            setFilters(next);
            void fetchLicenses(1, pagination.pageSize, next);
          });
        }
      }
    } catch (error: unknown) {
      message.error(getErrorMessage(error, '批量生成失败'));
    }
  });

  // 删除卡密
  const handleDelete = (id: number) => guardedMutation(async () => {
    try {
      await deleteLicense(id);
      message.success('卡密删除成功');
      fetchLicenses(pagination.current, pagination.pageSize, filters);
    } catch (error: unknown) {
      message.error(getErrorMessage(error, '删除失败'));
    }
  });

  // 更新状态
  const handleUpdateStatus = (id: number, status: number) => guardedMutation(async () => {
    try {
      await updateLicenseStatus(id, status);
      message.success('状态更新成功');
      fetchLicenses(pagination.current, pagination.pageSize, filters);
    } catch (error: unknown) {
      message.error(getErrorMessage(error, '更新状态失败'));
    }
  });

  const unbindQuotaHint = (record: LicenseKey) => {
    const limit = record.unbindLimit ?? 0;
    const count = record.unbindCount ?? 0;
    if (limit <= 0) {
      return '解绑次数未设上限。每次解绑设备或解绑 IP 各计 1 次解绑次数。';
    }
    return `解绑次数：已用 ${count} / 上限 ${limit}。本次操作将占用 1 次。`;
  };

  const handleUnbindDevice = (id: number) => guardedMutation(async () => {
    try {
      const result = await unbindLicenseDevice(id);
      if (result.code === 200) {
        message.success(result.message || '已解绑设备');
        fetchLicenses(pagination.current, pagination.pageSize, filters);
      } else {
        message.error(result.message || '解绑设备失败');
      }
    } catch (error: unknown) {
      message.error(getErrorMessage(error, '解绑设备失败'));
    }
  });

  const handleUnbindIp = (id: number) => guardedMutation(async () => {
    try {
      const result = await unbindLicenseIp(id);
      if (result.code === 200) {
        message.success(result.message || '已解绑IP');
        fetchLicenses(pagination.current, pagination.pageSize, filters);
      } else {
        message.error(result.message || '解绑IP失败');
      }
    } catch (error: unknown) {
      message.error(getErrorMessage(error, '解绑IP失败'));
    }
  });

  const parseExportFilename = (contentDisposition: string | undefined): string | null => {
    if (!contentDisposition) return null;
    const star = contentDisposition.match(/filename\*=UTF-8''([^;\s]+)/i);
    if (star) {
      try {
        return decodeURIComponent(star[1].trim());
      } catch {
        return star[1];
      }
    }
    const quoted = contentDisposition.match(/filename="([^"]+)"/i);
    return quoted ? quoted[1] : null;
  };

  // 导出卡密（后端 Hutool 生成 .xlsx）
  const handleExport = async () => {
    if (selectedLicenseIds.length === 0) {
      message.warning('请先勾选需要导出的卡密');
      return;
    }
    try {
      const res = await exportLicenses({ ...filters, ids: selectedLicenseIds });
      const blob = res.data;
      if (!(blob instanceof Blob)) {
        message.error('导出失败');
        return;
      }
      if (blob.type && blob.type.includes('application/json')) {
        const text = await blob.text();
        try {
          const j: unknown = JSON.parse(text);
          message.error(getErrorMessage(j, '导出失败'));
        } catch {
          message.error('导出失败');
        }
        return;
      }
      const name =
        parseExportFilename(res.headers['content-disposition']) ||
        `卡密导出_${Date.now()}.xlsx`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.click();
      URL.revokeObjectURL(url);
      message.success('导出成功');
      setSelectedRowKeys([]);
    } catch (error: unknown) {
      let msg = '导出失败';
      const d: unknown = isAxiosError<unknown>(error) ? error.response?.data : undefined;
      if (d instanceof Blob) {
        try {
          const t = await d.text();
          const j: unknown = JSON.parse(t);
          msg = getErrorMessage(j, msg);
        } catch {
          /* ignore */
        }
      }
      message.error(msg);
    }
  };

  // 下载导入模板
  const handleDownloadTemplate = async () => {
    if (templateDownloading) return;
    setTemplateDownloading(true);
    try {
      const res = await downloadImportTemplate();
      const blob = new Blob([res.data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `卡密导入模板_${Date.now()}.xlsx`;
      link.click();
      URL.revokeObjectURL(url);
      message.success('模板下载成功');
    } catch {
      message.error('模板下载失败');
    } finally {
      setTemplateDownloading(false);
    }
  };

  // 导入卡密
  const handleImport = (file: File) => guardedMutation(async () => {
    if (!importAppId) {
      message.warning('请先选择导入应用');
      return false;
    }
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      message.warning('请选择 .xlsx 格式的文件');
      return false;
    }
    if (file.size > 10 * 1024 * 1024) {
      message.warning('导入文件不能超过 10 MB');
      return false;
    }
    setImporting(true);
    setImportResult(null);
    try {
      const res = await importLicenses(file, importAppId);
      setImportResult(res.data);
      if (res.data.totalRows === 0) {
        message.warning('文件中没有可导入的数据，请填写“导入数据”页');
      } else if (res.data.failCount === 0) {
        message.success(`导入成功: ${res.data.successCount} 条`);
      } else {
        message.warning(`导入完成: 成功 ${res.data.successCount} 条，失败 ${res.data.failCount} 条`);
      }
      fetchLicenses(pagination.current, pagination.pageSize, filters);
    } catch (error: unknown) {
      message.error(getErrorMessage(error, '导入失败'));
    } finally {
      setImporting(false);
    }
    return false;
  });

  // 获取卡密类型标签
  const getKeyTypeLabel = (type: string) => {
    const option = keyTypeOptions.find(opt => opt.value === type);
    return option ? option.label : type;
  };

  // 获取状态Badge
  const getStatusBadge = (status: number) => {
    const map: Record<number, { text: string; status: 'success' | 'processing' | 'error' | 'default' }> = {
      1: { text: '未使用', status: 'default' },
      2: { text: '使用中', status: 'processing' },
      3: { text: '已到期', status: 'error' },
      4: { text: '已禁用', status: 'error' },
    };
    const item = map[status] || { text: '未知', status: 'default' };
    return <Badge status={item.status} text={item.text} />;
  };

  // 表格列定义
  const columns = [
    {
      title: '卡密',
      dataIndex: 'keyCode',
      key: 'keyCode',
      width: 180,
      render: (text: string) => (
        <Space>
          <Text 
            copyable={{ text, tooltips: ['复制', '已复制'] }} 
            style={{ fontFamily: 'Consolas, Monaco, monospace', fontSize: 12, color: '#666' }}
          >
            {text}
          </Text>
        </Space>
      ),
    },
    {
      title: '应用',
      dataIndex: 'appName',
      key: 'appName',
      width: 150,
      render: (text: string) => <Text>{text || '-'}</Text>,
    },
    {
      title: '创建来源',
      key: 'creatorType',
      width: 130,
      render: (_: unknown, record: LicenseKey) => {
        if (record.creatorType === 'AGENT') {
          return <Text>{record.agentDisplayName || '-'}</Text>;
        }
        return <Tag color="blue">自己创建</Tag>;
      },
    },
    {
      title: '类型',
      dataIndex: 'keyType',
      key: 'keyType',
      width: 120,
      render: (type: string, record: LicenseKey) => {
        let label = getKeyTypeLabel(type);
        
        // 显示倍数或自定义时长
        if (type === 'CUSTOM' && record.durationValue && record.durationUnit) {
          const unitMap: Record<string, string> = {
            'HOUR': '小时',
            'DAY': '天',
            'MONTH': '月',
            'YEAR': '年'
          };
          label = `${record.durationValue}${unitMap[record.durationUnit] || record.durationUnit}`;
        } else if (type !== 'PERMANENT' && record.durationValue) {
          label = `${record.durationValue}x${label}`;
        }
        
        return <Tag color="blue">{label}</Tag>;
      },
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      align: 'center' as const,
      render: (status: number, record: LicenseKey) => record.redeemedAt ? <Tag color="purple">已兑换</Tag> : getStatusBadge(status),
    },
    {
      title: '在线',
      dataIndex: 'isOnline',
      key: 'isOnline',
      width: 80,
      align: 'center' as const,
      render: (isOnline: boolean) => (
        isOnline ? <Badge status="success" text="在线" /> : <Badge status="default" text="离线" />
      ),
    },
    {
      title: '绑定设备',
      dataIndex: 'bindDeviceId',
      key: 'bindDeviceId',
      width: 200,
      ellipsis: true,
      render: (_: string, record: LicenseKey) => {
        const dev = record.bindDeviceId?.trim();
        if (!dev) {
          return <Text type="secondary">-</Text>;
        }
        const ipHint = record.bindIp?.trim()
          ? `绑定 IP：${record.bindIp}`
          : undefined;
        const inner = (
          <Text
            copyable={{ text: dev, tooltips: ['复制设备码', '已复制'] }}
            style={{ fontFamily: 'Consolas, Monaco, monospace', fontSize: 12 }}
          >
            {dev}
          </Text>
        );
        return ipHint ? <Tooltip title={ipHint}>{inner}</Tooltip> : inner;
      },
    },
    {
      title: 'IP区域',
      dataIndex: 'bindIpRegion',
      key: 'bindIpRegion',
      width: 170,
      ellipsis: true as const,
      render: (text: string) => <Text>{text || '-'}</Text>,
    },
    {
      title: '使用次数',
      key: 'useCount',
      width: 100,
      align: 'center' as const,
      render: (_: unknown, record: LicenseKey) => (
        <Text style={{ fontSize: 12 }}>
          {record.useCount} / {record.useLimit === 0 ? '∞' : record.useLimit}
        </Text>
      ),
    },
    {
      title: '解绑次数',
      key: 'unbindCount',
      width: 110,
      align: 'center' as const,
      render: (_: unknown, record: LicenseKey) => (
        <Text style={{ fontSize: 12 }}>
          {record.unbindCount ?? 0} / {(record.unbindLimit ?? 0) === 0 ? '∞' : record.unbindLimit}
        </Text>
      ),
    },
    {
      title: '批次',
      dataIndex: 'batchName',
      key: 'batchName',
      width: 140,
      ellipsis: true as const,
      render: (text: string) => <Text>{text || '-'}</Text>,
    },
    {
      title: '备注',
      dataIndex: 'remark',
      key: 'remark',
      width: 180,
      ellipsis: true as const,
      render: (text: string) => <Text>{text || '-'}</Text>,
    },
    {
      title: '到期时间',
      dataIndex: 'expiresAt',
      key: 'expiresAt',
      width: 130,
      render: (text: string) => (
        text ? (
          <Text style={{ fontSize: 12 }}>
            {new Date(text).toLocaleString('zh-CN', { 
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit'
            })}
          </Text>
        ) : '-'
      ),
    },
    {
      title: '激活时间',
      dataIndex: 'firstUsedAt',
      key: 'firstUsedAt',
      width: 130,
      render: (text: string) => (
        text ? (
          <Text style={{ fontSize: 12 }}>
            {new Date(text).toLocaleString('zh-CN', {
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </Text>
        ) : '-'
      ),
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 160,
      render: (text: string) => (
        <Text style={{ fontSize: 12 }}>
          {new Date(text).toLocaleString('zh-CN', { 
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit'
          })}
        </Text>
      ),
    },
    {
      title: '操作',
      key: 'action',
      width: 150,
      fixed: 'right' as const,
      render: (_: unknown, record: LicenseKey) => {
        const menuItems: MenuProps['items'] = [
          {
            key: 'edit',
            icon: <EditOutlined />,
            label: '编辑',
            onClick: () => handleOpenModal(record),
          },
          {
            key: 'status',
            icon: record.status === 4 ? <CheckCircleOutlined /> : <PoweroffOutlined />,
            label: record.status === 4 ? '启用' : '禁用',
            onClick: () => {
              const newStatus = record.status === 4 ? 1 : 4;
              const action = record.status === 4 ? '启用' : '禁用';
              Modal.confirm({
      maskClosable: false, keyboard: false, closable: false,
      onCancel: (close: () => void) => { if (!mutationLock.current) close(); },
                title: `${action}卡密`,
                content: `确定要${action}卡密"${cardIdentity(record)}"吗？`,
                okText: '确定',
                cancelText: '取消',
                onOk: () => handleUpdateStatus(record.id, newStatus),
              });
            },
          },
        ];
        if (record.bindDeviceId?.trim()) {
          menuItems.push({
            key: 'unbindDevice',
            icon: <DisconnectOutlined />,
            label: '解绑设备',
            onClick: () => {
              Modal.confirm({
      maskClosable: false, keyboard: false, closable: false,
      onCancel: (close: () => void) => { if (!mutationLock.current) close(); },
                title: '解绑设备',
                content: (
                  <div>
                    <p>
                      确定解绑卡密「{cardIdentity(record)}」的当前设备吗？解绑后用户可使用新设备再次通过卡密登录完成绑定（需该卡密开启设备校验）。
                    </p>
                    <p style={{ marginTop: 8, color: '#666', fontSize: 12 }}>{unbindQuotaHint(record)}</p>
                    <p style={{ marginTop: 8, color: '#666', fontSize: 12 }}>
                      管理员解绑不会缩短卡密到期时间；若应用开启换绑扣时，仅三方接口换绑设备时会扣时。
                    </p>
                  </div>
                ),
                okText: '解绑',
                cancelText: '取消',
                onOk: () => handleUnbindDevice(record.id),
              });
            },
          });
        }
        if (record.bindIp?.trim()) {
          menuItems.push({
            key: 'unbindIp',
            icon: <DisconnectOutlined />,
            label: '解绑IP',
            onClick: () => {
              Modal.confirm({
      maskClosable: false, keyboard: false, closable: false,
      onCancel: (close: () => void) => { if (!mutationLock.current) close(); },
                title: '解绑IP',
                content: (
                  <div>
                    <p>
                      确定解绑卡密「{cardIdentity(record)}」的当前绑定 IP 吗？解绑后用户可在新 IP 下再次登录绑定（需该卡密开启 IP 校验）。
                    </p>
                    <p style={{ marginTop: 8, color: '#666', fontSize: 12 }}>{unbindQuotaHint(record)}</p>
                    <p style={{ marginTop: 8, color: '#666', fontSize: 12 }}>
                      管理员解绑不会缩短卡密到期时间；若应用开启换绑扣时，仅三方接口换绑设备时会扣时。
                    </p>
                  </div>
                ),
                okText: '解绑',
                cancelText: '取消',
                onOk: () => handleUnbindIp(record.id),
              });
            },
          });
        }
        menuItems.push(
          { type: 'divider' },
          {
            key: 'delete',
            icon: <DeleteOutlined />,
            label: '删除',
            danger: true,
            onClick: () => {
              Modal.confirm({
      maskClosable: false, keyboard: false, closable: false,
      onCancel: (close: () => void) => { if (!mutationLock.current) close(); },
                title: '删除卡密',
                content: `确定要删除卡密"${cardIdentity(record)}"吗？删除后无法恢复。`,
                okText: '确定',
                okType: 'danger',
                cancelText: '取消',
                onOk: () => handleDelete(record.id),
              });
            },
          }
        );

        return (
          <Space size="small">
            {!isMobile && (
              <Button
                type="link"
                size="small"
                icon={<EditOutlined />}
                onClick={() => handleOpenModal(record)} disabled={mutationPending}
              >
                编辑
              </Button>
            )}
            <Dropdown menu={{ items: menuItems }} trigger={['click']}>
              <Button type="text" size="small" icon={<MoreOutlined />} disabled={mutationPending} />
            </Dropdown>
          </Space>
        );
      },
    },
  ];

  const summaryColumns = ['keyCode', 'appName', 'keyType', 'status', 'expiresAt', 'isOnline', 'action'];
  const displayColumns = showAllColumns ? columns : summaryColumns.flatMap(key => columns.filter(column => column.key === key));

  const getLicenseMenuItems = (record: LicenseKey): MenuProps['items'] => {
    const menuItems: MenuProps['items'] = [
      {
        key: 'edit',
        icon: <EditOutlined />,
        label: '编辑',
        onClick: () => handleOpenModal(record),
      },
      {
        key: 'status',
        icon: record.status === 4 ? <CheckCircleOutlined /> : <PoweroffOutlined />,
        label: record.status === 4 ? '启用' : '禁用',
        onClick: () => {
          const newStatus = record.status === 4 ? 1 : 4;
          const action = record.status === 4 ? '启用' : '禁用';
          Modal.confirm({
      maskClosable: false, keyboard: false, closable: false,
      onCancel: (close: () => void) => { if (!mutationLock.current) close(); },
            title: `${action}卡密`,
            content: `确定要${action}卡密"${cardIdentity(record)}"吗？`,
            okText: '确定',
            cancelText: '取消',
            onOk: () => handleUpdateStatus(record.id, newStatus),
          });
        },
      },
    ];
    if (record.bindDeviceId?.trim()) {
      menuItems.push({
        key: 'unbindDevice',
        icon: <DisconnectOutlined />,
        label: '解绑设备',
        onClick: () => {
          Modal.confirm({
      maskClosable: false, keyboard: false, closable: false,
      onCancel: (close: () => void) => { if (!mutationLock.current) close(); },
            title: '解绑设备',
            content: (
              <div>
                <p>
                  确定解绑卡密「{cardIdentity(record)}」的当前设备吗？
                </p>
                <p style={{ marginTop: 8, color: '#666', fontSize: 12 }}>{unbindQuotaHint(record)}</p>
              </div>
            ),
            okText: '解绑',
            cancelText: '取消',
            onOk: () => handleUnbindDevice(record.id),
          });
        },
      });
    }
    if (record.bindIp?.trim()) {
      menuItems.push({
        key: 'unbindIp',
        icon: <DisconnectOutlined />,
        label: '解绑IP',
        onClick: () => {
          Modal.confirm({
      maskClosable: false, keyboard: false, closable: false,
      onCancel: (close: () => void) => { if (!mutationLock.current) close(); },
            title: '解绑IP',
            content: (
              <div>
                <p>
                  确定解绑卡密「{cardIdentity(record)}」的当前绑定 IP 吗？
                </p>
                <p style={{ marginTop: 8, color: '#666', fontSize: 12 }}>{unbindQuotaHint(record)}</p>
              </div>
            ),
            okText: '解绑',
            cancelText: '取消',
            onOk: () => handleUnbindIp(record.id),
          });
        },
      });
    }
    menuItems.push(
      { type: 'divider' },
      {
        key: 'delete',
        icon: <DeleteOutlined />,
        label: '删除',
        danger: true,
        onClick: () => {
          Modal.confirm({
      maskClosable: false, keyboard: false, closable: false,
      onCancel: (close: () => void) => { if (!mutationLock.current) close(); },
            title: '删除卡密',
            content: `确定要删除卡密"${cardIdentity(record)}"吗？删除后无法恢复。`,
            okText: '确定',
            okType: 'danger',
            cancelText: '取消',
            onOk: () => handleDelete(record.id),
          });
        },
      }
    );
    return menuItems;
  };

  const renderMobileLicenseCard = (record: LicenseKey) => {
    const statusMap: Record<number, { text: string; color: NonNullable<BadgeProps['status']>; border: string }> = {
      1: { text: '未使用', color: 'default', border: '#d9d9d9' },
      2: { text: '使用中', color: 'processing', border: '#1890ff' },
      3: { text: '已到期', color: 'error', border: '#ff4d4f' },
      4: { text: '已禁用', color: 'error', border: '#ff4d4f' },
    };
    const statusInfo = record.redeemedAt ? { text: '已兑换', color: 'default' as const, border: '#722ed1' } : statusMap[record.status] || { text: '未知', color: 'default', border: '#d9d9d9' };

    let typeLabel = getKeyTypeLabel(record.keyType);
    if (record.keyType === 'CUSTOM' && record.durationValue && record.durationUnit) {
      const unitMap: Record<string, string> = { 'HOUR': '小时', 'DAY': '天', 'MONTH': '月', 'YEAR': '年' };
      typeLabel = `${record.durationValue}${unitMap[record.durationUnit] || record.durationUnit}`;
    } else if (record.keyType !== 'PERMANENT' && record.durationValue) {
      typeLabel = `${record.durationValue}x${typeLabel}`;
    }

    const isExpired = record.expiresAt && new Date(record.expiresAt) < new Date();
    const isOnline = record.isOnline;

    return (
      <div
        key={record.id}
        className="license-mobile-card"
        style={{ borderLeft: `3px solid ${statusInfo.border}` }}
      >
        <Checkbox className="license-check" aria-label={`选择卡密 ${cardIdentity(record)}`} checked={selectedRowKeys.includes(record.id)}
          onChange={e => setSelectedRowKeys(keys => e.target.checked ? [...keys, record.id] : keys.filter(key => key !== record.id))} disabled={mutationPending} />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <Text
            copyable={{ text: record.keyCode, tooltips: ['复制', '已复制'] }}
            className="license-mobile-key"
          >
            {record.keyCode}
          </Text>
          <Dropdown menu={{ items: getLicenseMenuItems(record) }} trigger={['click']}>
            <Button type="text" size="small" icon={<MoreOutlined />} style={{ flexShrink: 0, width: 32, height: 32 }} disabled={mutationPending} />
          </Dropdown>
        </div>

        {/* Row 2: Status + Tags */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', marginBottom: 8 }}>
          <Badge color={record.redeemedAt ? '#722ed1' : undefined} status={statusInfo.color} text={<span style={{ fontSize: 11 }}>{statusInfo.text}</span>} />
          {isOnline && <Tag color="success" className="license-mobile-tag">在线</Tag>}
          <Tag color="blue" className="license-mobile-tag">{typeLabel}</Tag>
          {record.appName && <Tag className="license-mobile-tag">{record.appName}</Tag>}
        </div>

        {/* Row 3: Metadata grid */}
        <div className="license-mobile-meta">
          {record.expiresAt && (
            <span className={isExpired ? 'license-meta-expired' : ''}>
              {isExpired ? '已过期' : '到期'} {dayjs(record.expiresAt).format('MM/DD HH:mm')}
            </span>
          )}
          <span>使用 {record.useCount}/{record.useLimit === 0 ? '∞' : record.useLimit}</span>
          {(record.unbindLimit ?? 0) > 0 && (
            <span>解绑 {record.unbindCount ?? 0}/{record.unbindLimit}</span>
          )}
          {record.bindDeviceId?.trim() && <span className="license-meta-device">已绑设备</span>}
          {record.bindIp?.trim() && <span className="license-meta-ip">已绑IP</span>}
        </div>
      </div>
    );
  };

  const empty = <ListEmpty label="卡密" filtered={!!activeAdvancedFilterCount || !!filters.keyword}
    onCreate={() => handleOpenModal()} onReset={handleAdvancedFilterReset} />;
  return (
    <section className="list-workspace license-list">
      <ListHeading title="卡密管理" total={pagination.total}>
        <Dropdown trigger={['click']} menu={{ items: [
          { key: 'refresh', label: '刷新', icon: <ReloadOutlined />, onClick: () => fetchLicenses(pagination.current, pagination.pageSize, filters) },
          { key: 'import', label: '导入卡密', icon: <ImportOutlined />, onClick: () => { setImportAppId(filters.appId); setImportVisible(true); setImportResult(null); } },
          { key: 'export', label: '导出卡密', icon: <ExportOutlined />, onClick: handleExport },
        ] }}><Button type="text" aria-label="更多操作" icon={<MoreOutlined />} disabled={mutationPending}>{!isMobile && '更多'}</Button></Dropdown>
        <Dropdown trigger={['click']} menu={{ items: [
          { key: 'single', label: '创建单张', icon: <PlusOutlined />, onClick: () => handleOpenModal() },
          { key: 'many', label: '批量生成', icon: <KeyOutlined />, onClick: handleOpenBatchModal },
        ] }}><Button type="primary" icon={<PlusOutlined />} disabled={mutationPending}>生成卡密</Button></Dropdown>
      </ListHeading>
      {filters.batchId != null && <Alert type="info" message={`当前批次 #${filters.batchId}`}
        action={<Button onClick={() => {
          const next = { ...filters };
          delete next.batchId;
          setSelectedRowKeys([]);
          setFilters(next);
          void fetchLicenses(1, pagination.pageSize, next);
        }}>查看全部批次</Button>} />}
      <ListSearch placeholder="搜索卡密" value={keyCodeInput} onChange={setKeyCodeInput} onSearch={applyKeyCodeSearch}
        count={activeAdvancedFilterCount} onFilter={() => { syncListFilterFormFromFilters(); setFilterPopoverOpen(true); }}>
        {!isMobile && <Select aria-label="按应用查看" placeholder="全部应用" allowClear value={filters.appId}
          options={applications.map(a => ({ label: a.appName, value: a.id }))} onChange={appId => {
            const next = { ...filters, appId };
            setSelectedRowKeys([]); setFilters(next); void fetchLicenses(1, pagination.pageSize, next);
          }} disabled={mutationPending} />}
      </ListSearch>
      <ListFilters open={filterPopoverOpen} onClose={() => { if (mutationLock.current) return; (() => setFilterPopoverOpen(false))(); }} onReset={handleAdvancedFilterReset} onQuery={handleAdvancedFilterQuery}>
        <Form form={listFilterForm} layout="vertical" style={{ marginBottom: 0 }} disabled={mutationPending}>
        <Row gutter={16}>
          <Col span={12}>
            <Form.Item label="应用" name="appId">
              <Select
                allowClear
                placeholder="选择应用"
                options={applications.map((app) => ({
                  label: app.appName,
                  value: app.id,
                }))} disabled={mutationPending}
              />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label="卡密类型" name="keyType">
              <Select
                allowClear
                placeholder="卡密类型"
                options={keyTypeOptions.map((opt) => ({
                  label: opt.label,
                  value: opt.value,
                }))} disabled={mutationPending}
              />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label="批次名称" name="batchName">
              <Input allowClear placeholder="模糊匹配批次名称" />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label="备注" name="remark">
              <Input allowClear placeholder="模糊匹配备注" />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label="状态" name="status">
              <Select
                allowClear
                placeholder="状态"
                options={[
                  { label: '未使用', value: 1 },
                  { label: '使用中', value: 2 },
                  { label: '已到期', value: 3 },
                  { label: '已禁用', value: 4 },
                ]} disabled={mutationPending}
              />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label="在线状态" name="isOnline">
              <Select
                allowClear
                placeholder="在线状态"
                options={[
                  { label: '在线', value: true },
                  { label: '离线', value: false },
                ]} disabled={mutationPending}
              />
            </Form.Item>
          </Col>
        </Row>
        </Form>
      </ListFilters>
      <SelectionBar ids={licenses.map(license => license.id)} selected={selectedRowKeys} onChange={keys => { if (!mutationLock.current) setSelectedRowKeys(keys); }}
        options={batchActionOptions} onAction={handleBatchActionConfirm}>
        {!isMobile && <Button type="link" onClick={() => setShowAllColumns(v => !v)} disabled={mutationPending}>{showAllColumns ? '精简列' : '显示全部列'}</Button>}
      </SelectionBar>
      {isMobile ? <Spin spinning={loading}><div className="license-mobile-list">
        {licenses.length ? licenses.map(renderMobileLicenseCard) : !loading && empty}
      </div></Spin> : <Table columns={displayColumns} dataSource={licenses} rowKey="id" loading={loading}
        locale={{ emptyText: empty }} rowSelection={{ selectedRowKeys, onChange: keys => { if (!mutationLock.current) setSelectedRowKeys(keys); }, preserveSelectedRowKeys: true, hideSelectAll: true, columnWidth: 38 }}
        pagination={false} scroll={{ x: showAllColumns ? 2000 : 940 }} size="middle" />}
      <div className="list-pager">
        <Pagination {...pagination} size={isMobile ? 'small' : 'default'} showSizeChanger={!isMobile}
          pageSizeOptions={['10', '20', '50', '100', '200', '400']} showQuickJumper={!isMobile} simple={isMobile}
          showTotal={total => `共 ${total} 条`} onChange={(page, size) => fetchLicenses(size === pagination.pageSize ? page : 1, size, filters)} />
      </div>

      {/* 创建/编辑弹窗 */}
      {isMobile ? (
        <M5BottomSheet
          open={modalVisible}
          onClose={() => { if (mutationLock.current) return; (() => setModalVisible(false))(); }}
          title={editingLicense ? '编辑卡密' : '创建卡密'}
          maxHeight="90vh"
          footer={<>
            <Button onClick={() => { if (mutationLock.current) return; (() => setModalVisible(false))(); }} style={{ flex: 1, height: 44, borderRadius: 10, fontWeight: 500 }} disabled={mutationPending}>取消</Button>
            <Button type="primary" onClick={handleSubmit} style={{ flex: 2, height: 44, borderRadius: 10, fontWeight: 500 }} loading={mutationPending} disabled={mutationPending}>确定</Button>
          </>}
        >
          <CreateEditForm mutationPending={mutationPending} form={form} editingLicense={editingLicense} applications={applications} keyTypeOptions={keyTypeOptions} />
          {!editingLicense && quote(singleApp, singleType)}
        </M5BottomSheet>
      ) : (
        <Modal
          title={editingLicense ? '编辑卡密' : '创建卡密'}
          open={modalVisible}
          onOk={handleSubmit}
          onCancel={() => { if (mutationLock.current) return; (() => setModalVisible(false))(); }}
          width={700}
          okText="确定"
          cancelText="取消" keyboard={!mutationPending} maskClosable={!mutationPending} closable={!mutationPending} cancelButtonProps={{ disabled: mutationPending }} confirmLoading={mutationPending}
        >
          <CreateEditForm mutationPending={mutationPending} form={form} editingLicense={editingLicense} applications={applications} keyTypeOptions={keyTypeOptions} />
          {!editingLicense && quote(singleApp, singleType)}
        </Modal>
      )}

      {/* 批量生成弹窗 */}
      {isMobile ? (
        <M5BottomSheet
          open={batchModalVisible}
          onClose={() => { if (mutationLock.current) return; (() => setBatchModalVisible(false))(); }}
          title="批量生成卡密"
          maxHeight="90vh"
          footer={<>
            <Button onClick={() => { if (mutationLock.current) return; (() => setBatchModalVisible(false))(); }} style={{ flex: 1, height: 44, borderRadius: 10, fontWeight: 500 }} disabled={mutationPending}>取消</Button>
            <Button type="primary" onClick={handleBatchSubmit} style={{ flex: 2, height: 44, borderRadius: 10, fontWeight: 500 }} loading={mutationPending} disabled={mutationPending}>生成</Button>
          </>}
        >
          <BatchGenerateForm mutationPending={mutationPending} form={batchForm} applications={applications} keyTypeOptions={keyTypeOptions} />
          {quote(batchApp, batchType, batchCount ?? 0)}
        </M5BottomSheet>
      ) : (
        <Modal
          title="批量生成卡密"
          open={batchModalVisible}
          onOk={handleBatchSubmit}
          onCancel={() => { if (mutationLock.current) return; (() => setBatchModalVisible(false))(); }}
          width={700}
          okText="生成"
          cancelText="取消" keyboard={!mutationPending} maskClosable={!mutationPending} closable={!mutationPending} cancelButtonProps={{ disabled: mutationPending }} confirmLoading={mutationPending}
        >
          <BatchGenerateForm mutationPending={mutationPending} form={batchForm} applications={applications} keyTypeOptions={keyTypeOptions} />
          {quote(batchApp, batchType, batchCount ?? 0)}
        </Modal>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={batchUnbindVisible}
          onClose={() => { if (mutationLock.current) return; (() => setBatchUnbindVisible(false))(); }}
          title="批量解绑"
          footer={<>
            <Button onClick={() => { if (mutationLock.current) return; (() => setBatchUnbindVisible(false))(); }} style={{ flex: 1, height: 44, borderRadius: 10 }} disabled={mutationPending}>取消</Button>
            <Button type="primary" onClick={handleBatchUnbindSubmit} style={{ flex: 1, height: 44, borderRadius: 10 }} loading={mutationPending} disabled={mutationPending}>确定解绑</Button>
          </>}
        >
          <Paragraph type="secondary" style={{ marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 条卡密执行解绑操作。
          </Paragraph>
          <Form form={batchUnbindForm} layout="vertical" disabled={mutationPending}>
            <Form.Item label="解绑类型">
              <Space direction="vertical">
                <Form.Item name="unbindDevice" valuePropName="checked" noStyle>
                  <Checkbox disabled={mutationPending}>解绑设备</Checkbox>
                </Form.Item>
                <Form.Item name="unbindIp" valuePropName="checked" noStyle>
                  <Checkbox disabled={mutationPending}>解绑 IP</Checkbox>
                </Form.Item>
              </Space>
            </Form.Item>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="批量解绑"
          open={batchUnbindVisible}
          onOk={handleBatchUnbindSubmit}
          onCancel={() => { if (mutationLock.current) return; (() => setBatchUnbindVisible(false))(); }}
          okText="确定解绑"
          cancelText="取消"
          width={520} keyboard={!mutationPending} maskClosable={!mutationPending} closable={!mutationPending} cancelButtonProps={{ disabled: mutationPending }} confirmLoading={mutationPending}
        >
          <Paragraph type="secondary" style={{ marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 条卡密执行解绑操作。
          </Paragraph>
          <Form form={batchUnbindForm} layout="vertical" disabled={mutationPending}>
            <Form.Item label="解绑类型">
              <Space direction="vertical">
                <Form.Item name="unbindDevice" valuePropName="checked" noStyle>
                  <Checkbox disabled={mutationPending}>解绑设备</Checkbox>
                </Form.Item>
                <Form.Item name="unbindIp" valuePropName="checked" noStyle>
                  <Checkbox disabled={mutationPending}>解绑 IP</Checkbox>
                </Form.Item>
              </Space>
            </Form.Item>
          </Form>
        </Modal>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={batchUseLimitVisible}
          onClose={() => { if (mutationLock.current) return; (() => setBatchUseLimitVisible(false))(); }}
          title="批量设置使用次数限制"
          footer={<>
            <Button onClick={() => { if (mutationLock.current) return; (() => setBatchUseLimitVisible(false))(); }} style={{ flex: 1, height: 44, borderRadius: 10 }} disabled={mutationPending}>取消</Button>
            <Button type="primary" onClick={handleBatchUseLimitSubmit} style={{ flex: 1, height: 44, borderRadius: 10 }} loading={mutationPending} disabled={mutationPending}>确定设置</Button>
          </>}
        >
          <Paragraph type="secondary" style={{ marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 条卡密统一设置使用次数限制。
            输入 <Text code>0</Text> 表示不限制。
          </Paragraph>
          <Form form={batchUseLimitForm} layout="vertical" disabled={mutationPending}>
            <Form.Item
              label="使用次数限制"
              name="useLimit"
              rules={[{ required: true, message: '请输入使用次数限制' }]}
            >
              <InputNumber min={0} style={{ width: '100%' }} placeholder="0=不限" precision={0} />
            </Form.Item>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="批量设置使用次数限制"
          open={batchUseLimitVisible}
          onOk={handleBatchUseLimitSubmit}
          onCancel={() => { if (mutationLock.current) return; (() => setBatchUseLimitVisible(false))(); }}
          okText="确定设置"
          cancelText="取消"
          width={520} keyboard={!mutationPending} maskClosable={!mutationPending} closable={!mutationPending} cancelButtonProps={{ disabled: mutationPending }} confirmLoading={mutationPending}
        >
          <Paragraph type="secondary" style={{ marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 条卡密统一设置使用次数限制。
            输入 <Text code>0</Text> 表示不限制。
          </Paragraph>
          <Form form={batchUseLimitForm} layout="vertical" disabled={mutationPending}>
            <Form.Item
              label="使用次数限制"
              name="useLimit"
              rules={[{ required: true, message: '请输入使用次数限制' }]}
            >
              <InputNumber min={0} style={{ width: '100%' }} placeholder="0=不限" precision={0} />
            </Form.Item>
          </Form>
        </Modal>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={batchUnbindLimitVisible}
          onClose={() => { if (mutationLock.current) return; (() => setBatchUnbindLimitVisible(false))(); }}
          title="批量设置解绑次数限制"
          footer={<>
            <Button onClick={() => { if (mutationLock.current) return; (() => setBatchUnbindLimitVisible(false))(); }} style={{ flex: 1, height: 44, borderRadius: 10 }} disabled={mutationPending}>取消</Button>
            <Button type="primary" onClick={handleBatchUnbindLimitSubmit} style={{ flex: 1, height: 44, borderRadius: 10 }} loading={mutationPending} disabled={mutationPending}>确定设置</Button>
          </>}
        >
          <Paragraph type="secondary" style={{ marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 条卡密统一设置解绑次数限制。
            输入 <Text code>0</Text> 表示不限制。
          </Paragraph>
          <Form form={batchUnbindLimitForm} layout="vertical" disabled={mutationPending}>
            <Form.Item
              label="解绑次数限制"
              name="unbindLimit"
              rules={[{ required: true, message: '请输入解绑次数限制' }]}
            >
              <InputNumber min={0} style={{ width: '100%' }} placeholder="0=不限" precision={0} />
            </Form.Item>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="批量设置解绑次数限制"
          open={batchUnbindLimitVisible}
          onOk={handleBatchUnbindLimitSubmit}
          onCancel={() => { if (mutationLock.current) return; (() => setBatchUnbindLimitVisible(false))(); }}
          okText="确定设置"
          cancelText="取消"
          width={520} keyboard={!mutationPending} maskClosable={!mutationPending} closable={!mutationPending} cancelButtonProps={{ disabled: mutationPending }} confirmLoading={mutationPending}
        >
          <Paragraph type="secondary" style={{ marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 条卡密统一设置解绑次数限制。
            输入 <Text code>0</Text> 表示不限制。
          </Paragraph>
          <Form form={batchUnbindLimitForm} layout="vertical" disabled={mutationPending}>
            <Form.Item
              label="解绑次数限制"
              name="unbindLimit"
              rules={[{ required: true, message: '请输入解绑次数限制' }]}
            >
              <InputNumber min={0} style={{ width: '100%' }} placeholder="0=不限" precision={0} />
            </Form.Item>
          </Form>
        </Modal>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={batchUseTimeVisible}
          onClose={() => { if (mutationLock.current) return; (() => setBatchUseTimeVisible(false))(); }}
          title="批量设置使用时间段限制"
          footer={<>
            <Button onClick={() => { if (mutationLock.current) return; (() => setBatchUseTimeVisible(false))(); }} style={{ flex: 1, height: 44, borderRadius: 10 }} disabled={mutationPending}>取消</Button>
            <Button type="primary" onClick={handleBatchUseTimeSubmit} style={{ flex: 1, height: 44, borderRadius: 10 }} loading={mutationPending} disabled={mutationPending}>确定设置</Button>
          </>}
        >
          <Paragraph type="secondary" style={{ marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 条卡密统一设置可使用时间段。
          </Paragraph>
          <Form form={batchUseTimeForm} layout="vertical" disabled={mutationPending}>
            <Form.Item name="clearTimeRange" valuePropName="checked">
              <Checkbox disabled={mutationPending}>清空时间段限制</Checkbox>
            </Form.Item>
            <Form.Item noStyle shouldUpdate>
              {({ getFieldValue }) => {
                const clearTimeRange = !!getFieldValue('clearTimeRange');
                return (
                  <Row gutter={16}>
                    <Col span={12}>
                      <Form.Item
                        label="开始时间"
                        name="useTimeStart"
                        rules={clearTimeRange ? [] : [{ required: true, message: '请选择开始时间' }]}
                      >
                        <TimePicker
                          format="HH:mm:ss"
                          style={{ width: '100%' }}
                          disabled={clearTimeRange}
                        />
                      </Form.Item>
                    </Col>
                    <Col span={12}>
                      <Form.Item
                        label="结束时间"
                        name="useTimeEnd"
                        rules={clearTimeRange ? [] : [{ required: true, message: '请选择结束时间' }]}
                      >
                        <TimePicker
                          format="HH:mm:ss"
                          style={{ width: '100%' }}
                          disabled={clearTimeRange}
                        />
                      </Form.Item>
                    </Col>
                  </Row>
                );
              }}
            </Form.Item>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="批量设置使用时间段限制"
          open={batchUseTimeVisible}
          onOk={handleBatchUseTimeSubmit}
          onCancel={() => { if (mutationLock.current) return; (() => setBatchUseTimeVisible(false))(); }}
          okText="确定设置"
          cancelText="取消"
          width={560} keyboard={!mutationPending} maskClosable={!mutationPending} closable={!mutationPending} cancelButtonProps={{ disabled: mutationPending }} confirmLoading={mutationPending}
        >
          <Paragraph type="secondary" style={{ marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 条卡密统一设置可使用时间段。
          </Paragraph>
          <Form form={batchUseTimeForm} layout="vertical" disabled={mutationPending}>
            <Form.Item name="clearTimeRange" valuePropName="checked">
              <Checkbox disabled={mutationPending}>清空时间段限制</Checkbox>
            </Form.Item>
            <Form.Item noStyle shouldUpdate>
              {({ getFieldValue }) => {
                const clearTimeRange = !!getFieldValue('clearTimeRange');
                return (
                  <Row gutter={16}>
                    <Col span={12}>
                      <Form.Item
                        label="开始时间"
                        name="useTimeStart"
                        rules={clearTimeRange ? [] : [{ required: true, message: '请选择开始时间' }]}
                      >
                        <TimePicker
                          format="HH:mm:ss"
                          style={{ width: '100%' }}
                          disabled={clearTimeRange}
                        />
                      </Form.Item>
                    </Col>
                    <Col span={12}>
                      <Form.Item
                        label="结束时间"
                        name="useTimeEnd"
                        rules={clearTimeRange ? [] : [{ required: true, message: '请选择结束时间' }]}
                      >
                        <TimePicker
                          format="HH:mm:ss"
                          style={{ width: '100%' }}
                          disabled={clearTimeRange}
                        />
                      </Form.Item>
                    </Col>
                  </Row>
                );
              }}
            </Form.Item>
          </Form>
        </Modal>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={batchAddTimeVisible}
          onClose={() => { if (mutationLock.current) return; (() => setBatchAddTimeVisible(false))(); }}
          title="批量加时"
          footer={<>
            <Button onClick={() => { if (mutationLock.current) return; (() => setBatchAddTimeVisible(false))(); }} style={{ flex: 1, height: 44, borderRadius: 10 }} disabled={mutationPending}>取消</Button>
            <Button type="primary" onClick={handleBatchAddTimeSubmit} style={{ flex: 1, height: 44, borderRadius: 10 }} loading={mutationPending} disabled={mutationPending}>确定加时</Button>
          </>}
        >
          <Paragraph type="secondary" style={{ marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 条卡密延长到期时间。
            仅<strong>已激活</strong>（已首次使用）且有到期时间的卡密会生效；未激活的会在结果中提示「该卡密未激活」。
          </Paragraph>
          <Form form={addTimeForm} layout="vertical" disabled={mutationPending}>
            <Row gutter={16}>
              <Col span={12}>
                <Form.Item
                  label="延长数值"
                  name="durationValue"
                  rules={[{ required: true, message: '请输入延长数值' }]}
                >
                  <InputNumber min={1} max={99999} style={{ width: '100%' }} placeholder="正整数" precision={0} />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  label="单位"
                  name="durationUnit"
                  rules={[{ required: true, message: '请选择单位' }]}
                >
                  <Select placeholder="选择单位" disabled={mutationPending}>
                    <Option value="MINUTE">分钟</Option>
                    <Option value="HOUR">小时</Option>
                    <Option value="DAY">天</Option>
                    <Option value="WEEK">周</Option>
                    <Option value="MONTH">月</Option>
                    <Option value="YEAR">年</Option>
                  </Select>
                </Form.Item>
              </Col>
            </Row>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="批量加时"
          open={batchAddTimeVisible}
          onOk={handleBatchAddTimeSubmit}
          onCancel={() => { if (mutationLock.current) return; (() => setBatchAddTimeVisible(false))(); }}
          okText="确定加时"
          cancelText="取消"
          width={520} keyboard={!mutationPending} maskClosable={!mutationPending} closable={!mutationPending} cancelButtonProps={{ disabled: mutationPending }} confirmLoading={mutationPending}
        >
          <Paragraph type="secondary" style={{ marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 条卡密延长到期时间。
            仅<strong>已激活</strong>（已首次使用）且有到期时间的卡密会生效；未激活的会在结果中提示「该卡密未激活」。
          </Paragraph>
          <Form form={addTimeForm} layout="vertical" disabled={mutationPending}>
            <Row gutter={16}>
              <Col span={12}>
                <Form.Item
                  label="延长数值"
                  name="durationValue"
                  rules={[{ required: true, message: '请输入延长数值' }]}
                >
                  <InputNumber min={1} max={99999} style={{ width: '100%' }} placeholder="正整数" precision={0} />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  label="单位"
                  name="durationUnit"
                  rules={[{ required: true, message: '请选择单位' }]}
                >
                  <Select placeholder="选择单位" disabled={mutationPending}>
                    <Option value="MINUTE">分钟</Option>
                    <Option value="HOUR">小时</Option>
                    <Option value="DAY">天</Option>
                    <Option value="WEEK">周</Option>
                    <Option value="MONTH">月</Option>
                    <Option value="YEAR">年</Option>
                  </Select>
                </Form.Item>
              </Col>
            </Row>
          </Form>
        </Modal>
      )}
      {isMobile ? (
        <M5BottomSheet
          open={batchSubtractTimeVisible}
          onClose={() => { if (mutationLock.current) return; (() => setBatchSubtractTimeVisible(false))(); }}
          title="批量扣时"
          footer={<>
            <Button onClick={() => { if (mutationLock.current) return; (() => setBatchSubtractTimeVisible(false))(); }} style={{ flex: 1, height: 44, borderRadius: 10 }} disabled={mutationPending}>取消</Button>
            <Button type="primary" onClick={handleBatchSubtractTimeSubmit} style={{ flex: 1, height: 44, borderRadius: 10 }} loading={mutationPending} disabled={mutationPending}>确定扣时</Button>
          </>}
        >
          <Paragraph type="secondary" style={{ marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 条卡密扣减到期时间。
            仅<strong>已激活</strong>（已首次使用）且有到期时间的卡密会生效；未激活的会在结果中提示「该卡密未激活」。
          </Paragraph>
          <Form form={subtractTimeForm} layout="vertical" disabled={mutationPending}>
            <Row gutter={16}>
              <Col span={12}>
                <Form.Item
                  label="扣减数值"
                  name="durationValue"
                  rules={[{ required: true, message: '请输入扣减数值' }]}
                >
                  <InputNumber min={1} max={99999} style={{ width: '100%' }} placeholder="正整数" precision={0} />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  label="单位"
                  name="durationUnit"
                  rules={[{ required: true, message: '请选择单位' }]}
                >
                  <Select placeholder="选择单位" disabled={mutationPending}>
                    <Option value="MINUTE">分钟</Option>
                    <Option value="HOUR">小时</Option>
                    <Option value="DAY">天</Option>
                    <Option value="WEEK">周</Option>
                    <Option value="MONTH">月</Option>
                    <Option value="YEAR">年</Option>
                  </Select>
                </Form.Item>
              </Col>
            </Row>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="批量扣时"
          open={batchSubtractTimeVisible}
          onOk={handleBatchSubtractTimeSubmit}
          onCancel={() => { if (mutationLock.current) return; (() => setBatchSubtractTimeVisible(false))(); }}
          okText="确定扣时"
          cancelText="取消"
          width={520} keyboard={!mutationPending} maskClosable={!mutationPending} closable={!mutationPending} cancelButtonProps={{ disabled: mutationPending }} confirmLoading={mutationPending}
        >
          <Paragraph type="secondary" style={{ marginBottom: 16 }}>
            将对当前已勾选的 <Text strong>{selectedRowKeys.length}</Text> 条卡密扣减到期时间。
            仅<strong>已激活</strong>（已首次使用）且有到期时间的卡密会生效；未激活的会在结果中提示「该卡密未激活」。
          </Paragraph>
          <Form form={subtractTimeForm} layout="vertical" disabled={mutationPending}>
            <Row gutter={16}>
              <Col span={12}>
                <Form.Item
                  label="扣减数值"
                  name="durationValue"
                  rules={[{ required: true, message: '请输入扣减数值' }]}
                >
                  <InputNumber min={1} max={99999} style={{ width: '100%' }} placeholder="正整数" precision={0} />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  label="单位"
                  name="durationUnit"
                  rules={[{ required: true, message: '请选择单位' }]}
                >
                  <Select placeholder="选择单位" disabled={mutationPending}>
                    <Option value="MINUTE">分钟</Option>
                    <Option value="HOUR">小时</Option>
                    <Option value="DAY">天</Option>
                    <Option value="WEEK">周</Option>
                    <Option value="MONTH">月</Option>
                    <Option value="YEAR">年</Option>
                  </Select>
                </Form.Item>
              </Col>
            </Row>
          </Form>
        </Modal>
      )}

      {/* 导入卡密弹窗 */}
      {isMobile ? (
        <M5BottomSheet open={importVisible} title="导入卡密" closeText="关闭" maxHeight="90vh"
          onClose={() => { if (!mutationLock.current) { setImportVisible(false); setImportResult(null); } }}>
          <LicenseImportPanel applications={applications} appId={importAppId} onAppChange={id => { setImportAppId(id); setImportResult(null); }}
            pending={mutationPending || importing} downloading={templateDownloading} onDownload={handleDownloadTemplate} onImport={handleImport} result={importResult} />
        </M5BottomSheet>
      ) : (
        <Modal title="导入卡密" open={importVisible} footer={null} width={680}
          onCancel={() => { if (!mutationLock.current) { setImportVisible(false); setImportResult(null); } }}
          keyboard={!mutationPending} maskClosable={!mutationPending} closable={!mutationPending}>
          <LicenseImportPanel applications={applications} appId={importAppId} onAppChange={id => { setImportAppId(id); setImportResult(null); }}
            pending={mutationPending || importing} downloading={templateDownloading} onDownload={handleDownloadTemplate} onImport={handleImport} result={importResult} />
        </Modal>
      )}
    </section>
  );
};

export default LicenseManagementContent;
