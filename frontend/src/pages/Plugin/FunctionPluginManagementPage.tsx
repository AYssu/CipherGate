import { ListHeading } from '../../components/ManagementList';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Form,
  Input,
  Modal,
  Row,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
  Upload,
  Dropdown,
  message,
  Grid,
  Tooltip,
  Divider,
  Spin,
} from 'antd';
import {
  ReloadOutlined,
  UploadOutlined,
  MoreOutlined,
  CodeOutlined,
  PlayCircleOutlined,
  CopyOutlined,
} from '@ant-design/icons';
import M5BottomSheet from '../../components/M5BottomSheet';
import type { ColumnsType } from 'antd/es/table';
import {
  disableFunctionPlugin,
  deleteFunctionPlugin,
  enableFunctionPlugin,
  listFunctionPlugins,
  getFunctionPluginFunctions,
  getFunctionPluginAppAccess,
  replaceFunctionPluginAppAccess,
  testFunction,
  type FunctionPluginModule,
  type FunctionInfo,
  type TestFunctionResponse,
  uploadFunctionPlugin,
} from '../../services/functionPluginService';
import { getAllApplicationOptions, type Application } from '../../services/applicationService';

const getErrorMessage = (error: unknown, fallback: string): string => {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
};

const statusMap: Record<number, { text: string; color: string }> = {
  0: { text: '已上传', color: 'default' },
  1: { text: '已启用', color: 'green' },
  2: { text: '已停用', color: 'orange' },
  3: { text: '加载失败', color: 'red' },
};

const FunctionPluginManagementPage = () => {
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [plugins, setPlugins] = useState<FunctionPluginModule[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [form] = Form.useForm();

  // 详情/测试相关状态
  const [detailOpen, setDetailOpen] = useState(false);
  const [activePlugin, setActivePlugin] = useState<FunctionPluginModule | null>(null);
  const [functions, setFunctions] = useState<FunctionInfo[]>([]);
  const [loadingFunctions, setLoadingFunctions] = useState(false);

  // 测试控制台状态
  const [selectedFunc, setSelectedFunc] = useState<string>('');
  const [testInput, setTestInput] = useState<string>('{}');
  const [testOutput, setTestOutput] = useState<string>('');
  const [testing, setTesting] = useState(false);

  // 应用授权
  const [accessOpen, setAccessOpen] = useState(false);
  const [accessPlugin, setAccessPlugin] = useState<FunctionPluginModule | null>(null);
  const [accessLoading, setAccessLoading] = useState(false);
  const [accessSaving, setAccessSaving] = useState(false);
  const [applications, setApplications] = useState<Application[]>([]);
  const [allowedAppIds, setAllowedAppIds] = useState<number[]>([]);
  const [accessReady, setAccessReady] = useState(false);
  const [accessError, setAccessError] = useState('');
  const [accessSaveError, setAccessSaveError] = useState('');
  const [functionsError, setFunctionsError] = useState('');
  const [listError, setListError] = useState('');
  const accessRequest = useRef({ generation: 0, pluginId: null as number | null, ready: false });
  const detailRequest = useRef({ generation: 0, pluginId: null as number | null, ready: false });
  const accessPending = useRef(false);
  const testPending = useRef(false);
  const testGeneration = useRef(0);
  const listGeneration = useRef(0);
  const lifecyclePending = useRef(new Set<number>());


  const loadPlugins = async () => {
    const generation = ++listGeneration.current;
    setLoading(true);
    setListError('');
    try {
      const res = await listFunctionPlugins() as unknown as { data?: FunctionPluginModule[] };
      if (generation === listGeneration.current) setPlugins(res.data || []);
    } catch (error) {
      if (generation === listGeneration.current) setListError(getErrorMessage(error, '插件列表加载失败'));
    } finally {
      if (generation === listGeneration.current) setLoading(false);
    }
  };

  useEffect(() => {
    const lists = listGeneration, access = accessRequest, detail = detailRequest, tests = testGeneration;
    void loadPlugins();
    return () => { lists.current++; access.current.generation++; detail.current.generation++; tests.current++; };
  }, []);

  const closeAccess = () => {
    if (accessPending.current) return;
    accessRequest.current = { generation: accessRequest.current.generation + 1, pluginId: null, ready: false };
    setAccessOpen(false); setAccessPlugin(null); setAllowedAppIds([]); setAccessReady(false);
  };

  const openAppAccess = async (plugin: FunctionPluginModule) => {
    if (accessPending.current) return;
    const generation = accessRequest.current.generation + 1;
    accessRequest.current = { generation, pluginId: plugin.id, ready: false };
    const current = () => accessRequest.current.generation === generation && accessRequest.current.pluginId === plugin.id;
    setAccessPlugin(plugin); setAccessOpen(true); setAccessLoading(true); setAccessReady(false);
    setAccessError(''); setAccessSaveError(''); setAllowedAppIds([]); setApplications([]);
    try {
      const [appsRaw, accessRaw] = await Promise.all([
        getAllApplicationOptions(), getFunctionPluginAppAccess(plugin.id),
      ]);
      if (!current()) return;
      const appData = (appsRaw as unknown as { data?: Application[] | { records?: Application[]; list?: Application[] } }).data;
      const accessData = (accessRaw as unknown as { data?: number[] }).data;
      const appRows = Array.isArray(appData) ? appData : appData?.records || appData?.list;
      if (!Array.isArray(appRows) || !Array.isArray(accessData)
          || accessData.some(id => !Number.isSafeInteger(id) || id <= 0)) throw new Error('应用授权读取不完整，请重新加载');
      setApplications(appRows);
      setAllowedAppIds(accessData);
      accessRequest.current.ready = true;
      setAccessReady(true);
    } catch (error) {
      if (current()) setAccessError(getErrorMessage(error, '加载应用授权失败'));
    } finally {
      if (current()) setAccessLoading(false);
    }
  };

  const saveAppAccess = async () => {
    const target = accessPlugin;
    const request = { ...accessRequest.current };
    if (accessPending.current || !target || !request.ready || request.pluginId !== target.id) return;
    accessPending.current = true;
    setAccessSaving(true); setAccessSaveError('');
    try {
      await replaceFunctionPluginAppAccess(target.id, [...allowedAppIds]);
      if (request.generation === accessRequest.current.generation && request.pluginId === accessRequest.current.pluginId) {
        message.success('应用授权已更新');
        accessRequest.current.ready = false;
        setAccessReady(false); setAccessOpen(false);
      }
    } catch (error) {
      if (request.generation === accessRequest.current.generation) setAccessSaveError(getErrorMessage(error, '更新失败，已保留选择，请重试'));
    } finally {
      accessPending.current = false;
      setAccessSaving(false);
    }
  };

  const closeDetail = () => {
    if (testPending.current) return;
    detailRequest.current = { generation: detailRequest.current.generation + 1, pluginId: null, ready: false };
    testGeneration.current++;
    setDetailOpen(false); setActivePlugin(null); setFunctions([]); setSelectedFunc('');
    setTestInput('{}'); setTestOutput(''); setFunctionsError('');
  };

  const openDetail = async (plugin: FunctionPluginModule) => {
    if (testPending.current) return;
    const generation = detailRequest.current.generation + 1;
    detailRequest.current = { generation, pluginId: plugin.id, ready: false };
    const current = () => detailRequest.current.generation === generation && detailRequest.current.pluginId === plugin.id;
    testGeneration.current++;
    setActivePlugin(plugin); setDetailOpen(true); setFunctions([]); setSelectedFunc('');
    setTestInput('{}'); setTestOutput(''); setFunctionsError(''); setLoadingFunctions(true);
    try {
      const res = await getFunctionPluginFunctions(plugin.id) as unknown as { data?: FunctionInfo[] };
      if (!current()) return;
      if (!Array.isArray(res.data)) throw new Error('函数列表读取不完整，请重新加载');
      setFunctions(res.data);
      detailRequest.current.ready = true;
    } catch (error) {
      if (current()) setFunctionsError(getErrorMessage(error, '加载函数列表失败'));
    } finally {
      if (current()) setLoadingFunctions(false);
    }
  };

  const handleTestFunction = async () => {
    const target = activePlugin;
    const request = { ...detailRequest.current };
    const func = selectedFunc;
    if (testPending.current || !target || !request.ready || request.pluginId !== target.id
        || !functions.some(item => item.name === func)) return;
    let params: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(testInput || '{}');
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error();
      params = parsed as Record<string, unknown>;
    } catch {
      message.error('输入参数必须是合法的 JSON 对象'); return;
    }
    const generation = ++testGeneration.current;
    const current = () => generation === testGeneration.current && request.generation === detailRequest.current.generation
      && request.pluginId === detailRequest.current.pluginId;
    testPending.current = true;
    setTesting(true); setTestOutput('');
    try {
      const res = await testFunction({ pluginId: target.pluginId, func, params });
      if (!current()) return;
      const result = (res as unknown as { data?: TestFunctionResponse }).data;
      if (!result) throw new Error('测试接口未返回结果');
      setTestOutput(JSON.stringify(result, null, 2));
      if (result.success) message.success('函数执行成功');
      else message.error(`函数执行失败: ${result.message || '请检查输入后重试'}`);
    } catch (error) {
      if (current()) {
        setTestOutput(JSON.stringify({ error: getErrorMessage(error, '测试请求失败，已保留输入，可重试') }, null, 2));
      }
    } finally {
      testPending.current = false;
      if (current()) setTesting(false);
    }
  };

  const loadExampleInput = (funcName: string) => {
    if (testPending.current || !detailRequest.current.ready) return;
    const func = functions.find(item => item.name === funcName);
    if (func) {
      testGeneration.current++;
      setTestOutput('');
      setTestInput(JSON.stringify(func.exampleInput || func.inputExample || {}, null, 2));
    }
  };

  const confirmDelete = (plugin: FunctionPluginModule) => {
    Modal.confirm({
      title: `删除插件「${plugin.pluginName || plugin.pluginId}」？`,
      content: '删除后不可恢复，已加载的插件会先卸载。', okText: '删除', cancelText: '取消', okType: 'danger',
      onOk: async () => {
        if (lifecyclePending.current.has(plugin.id)) return;
        lifecyclePending.current.add(plugin.id);
        try {
          await deleteFunctionPlugin(plugin.id); message.success('插件已删除'); await loadPlugins();
        } catch (error) {
          message.error(getErrorMessage(error, '删除失败，请重试')); throw error;
        } finally { lifecyclePending.current.delete(plugin.id); }
      },
    });
  };

  const parseFunctions = (functionsStr?: string): string[] => {
    if (!functionsStr) return [];
    const readNames = (items: unknown[]): string[] => items
      .map((item) => {
        if (typeof item === 'string') return item;
        if (typeof item === 'object' && item !== null && 'name' in item) {
          const name = (item as { name?: unknown }).name;
          return typeof name === 'string' ? name : '';
        }
        return '';
      })
      .filter((name) => name.length > 0);

    try {
      const parsed: unknown = JSON.parse(functionsStr);
      // 兼容简单数组与 {"functions": [{"name": "echo"}]} 两种格式。
      if (Array.isArray(parsed)) return readNames(parsed);
      if (typeof parsed === 'object' && parsed !== null && 'functions' in parsed) {
        const functionsValue = (parsed as { functions?: unknown }).functions;
        if (Array.isArray(functionsValue)) return readNames(functionsValue);
      }
      return [];
    } catch {
      return [];
    }
  };

  const allColumns: ColumnsType<FunctionPluginModule> = [
      { title: 'ID', dataIndex: 'id', width: 80 },
      { title: '插件ID', dataIndex: 'pluginId' },
      { title: '名称', dataIndex: 'pluginName', render: (v) => v || '-' },
      { title: '版本', dataIndex: 'pluginVersion', width: 120 },
      {
        title: '状态',
        dataIndex: 'status',
        width: 120,
        render: (status: number) => {
          const item = statusMap[status] || { text: `未知(${status})`, color: 'default' };
          return <Tag color={item.color}>{item.text}</Tag>;
        },
      },
      {
        title: '提供的函数',
        dataIndex: 'functions',
        render: (v: string) => {
          const funcs = parseFunctions(v);
          if (funcs.length === 0) return '-';
          return (
            <Space size={[4, 4]} wrap>
              {funcs.map((f) => (
                <Tag key={f} icon={<CodeOutlined />} color="blue">
                  {f}
                </Tag>
              ))}
            </Space>
          );
        },
      },
      {
        title: '操作',
        key: 'actions',
        width: isMobile ? 80 : 280,
        render: (_, record) => {
          if (isMobile) {
            return (
              <Dropdown
                menu={{
                  items: [
                    { key: 'detail', label: '详情/测试', onClick: () => openDetail(record) },
                    { key: 'access', label: '授权应用', onClick: () => { void openAppAccess(record); } },
                    { key: 'enable', label: '启用', disabled: record.status === 1, onClick: async () => { await enableFunctionPlugin(record.id); message.success('插件已启用'); await loadPlugins(); } },
                    { key: 'disable', label: '停用', disabled: record.status !== 1, onClick: async () => { await disableFunctionPlugin(record.id); message.success('插件已停用'); await loadPlugins(); } },
                    { type: 'divider' },
                    { key: 'delete', label: '删除', danger: true, onClick: () => confirmDelete(record) },
                  ],
                }}
                trigger={['click']}
              >
                <Button type="text" size="small" icon={<MoreOutlined />} />
              </Dropdown>
            );
          }
          return (
            <Space>
              <Button size="small" icon={<CodeOutlined />} onClick={() => openDetail(record)}>详情/测试</Button>
              <Button size="small" onClick={() => { void openAppAccess(record); }}>授权应用</Button>
              <Tooltip title={record.status === 1 ? '已启用' : ''}>
                <Button type="primary" size="small" disabled={record.status === 1} onClick={async () => { await enableFunctionPlugin(record.id); message.success('插件已启用'); await loadPlugins(); }}>启用</Button>
              </Tooltip>
              <Tooltip title={record.status !== 1 ? '未启用' : ''}>
                <Button danger size="small" disabled={record.status !== 1} onClick={async () => { await disableFunctionPlugin(record.id); message.success('插件已停用'); await loadPlugins(); }}>停用</Button>
              </Tooltip>
              <Button danger size="small" onClick={() => confirmDelete(record)}>删除</Button>
            </Space>
          );
        },
      },
    ];

  const MOBILE_VISIBLE_KEYS = ['pluginName', 'status', 'functions', 'actions'];
  const displayColumns = isMobile
    ? allColumns.filter((column) => {
      const dataIndex = 'dataIndex' in column && typeof column.dataIndex === 'string'
        ? column.dataIndex
        : undefined;
      const keys = [column.key, dataIndex]
        .filter((key): key is string | number => key !== undefined && key !== null);
      return keys.some((key) => MOBILE_VISIBLE_KEYS.includes(String(key)));
    })
    : allColumns;

  const handleSubmitUpload = async () => {
    const values = await form.validateFields();
    if (!selectedFile) {
      message.error('请先选择 Jar 文件');
      return;
    }
    const formData = new FormData();
    formData.append('file', selectedFile);
    if (values.pluginName) {
      formData.append('pluginName', values.pluginName);
    }
    if (values.remark) {
      formData.append('remark', values.remark);
    }

    setUploading(true);
    try {
      await uploadFunctionPlugin(formData);
      message.success('函数插件上传成功');
      setUploadOpen(false);
      setSelectedFile(null);
      form.resetFields();
      await loadPlugins();
    } finally {
      setUploading(false);
    }
  };

  // 渲染详情/测试弹窗内容
  const renderDetailContent = () => (
    <>
    {functionsError && <Alert type="error" showIcon message={functionsError}
      action={<Button onClick={() => activePlugin && void openDetail(activePlugin)}>重新加载</Button>} />}
    <Tabs
      defaultActiveKey="functions"
      items={[
        {
          key: 'functions',
          label: '函数列表',
          children: (
            <Spin spinning={loadingFunctions}>
              {functions.length === 0 && !loadingFunctions && !functionsError ? (
                <Alert message="该插件暂无已注册的函数" type="info" showIcon />
              ) : (
                <Space direction="vertical" size={12} style={{ width: '100%' }}>
                  {functions.map((func) => (
                    <Card
                      key={func.name}
                      size="small"
                      title={
                        <Space>
                          <Tag icon={<CodeOutlined />} color="blue" style={{ fontSize: 14 }}>{func.name}</Tag>
                          <Typography.Text type="secondary">插件: {func.pluginId}</Typography.Text>
                        </Space>
                      }
                    >
                      <Row gutter={16}>
                        <Col span={12}>
                          <Typography.Text strong>入参示例:</Typography.Text>
                          <Input.TextArea
                            value={JSON.stringify(func.exampleInput || func.inputExample, null, 2)}
                            readOnly
                            autoSize={{ minRows: 3, maxRows: 6 }}
                            style={{ fontFamily: 'monospace', marginTop: 4 }}
                          />
                        </Col>
                        <Col span={12}>
                          <Typography.Text strong>出参示例:</Typography.Text>
                          <Input.TextArea
                            value={JSON.stringify(func.exampleOutput || func.outputExample, null, 2)}
                            readOnly
                            autoSize={{ minRows: 3, maxRows: 6 }}
                            style={{ fontFamily: 'monospace', marginTop: 4 }}
                          />
                        </Col>
                      </Row>
                    </Card>
                  ))}
                </Space>
              )}
            </Spin>
          ),
        },
        {
          key: 'test',
          label: '在线测试',
          children: (
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
              <Alert
                message="函数测试控制台"
                description="选择函数，输入参数，点击执行按钮测试函数。"
                type="info"
                showIcon
              />

              <div>
                <Typography.Text strong>选择函数:</Typography.Text>
                <Space wrap style={{ marginTop: 8 }}>
                  {functions.map((func) => (
                    <Button
                      key={func.name}
                      type={selectedFunc === func.name ? 'primary' : 'default'}
                      icon={<CodeOutlined />}
                      disabled={testing || loadingFunctions || !!functionsError}
                      onClick={() => {
                        if (testPending.current) return;
                        setSelectedFunc(func.name);
                        loadExampleInput(func.name);
                      }}
                    >
                      {func.name}
                    </Button>
                  ))}
                </Space>
              </div>

              {selectedFunc && (
                <>
                  <Divider style={{ margin: '12px 0' }} />

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <Typography.Text strong>输入参数 (JSON):</Typography.Text>
                      <Button
                        size="small"
                        disabled={testing || loadingFunctions || !!functionsError}
                        onClick={() => loadExampleInput(selectedFunc)}
                      >
                        加载示例
                      </Button>
                    </div>
                    <Input.TextArea
                      value={testInput}
                      disabled={testing || loadingFunctions || !!functionsError}
                      onChange={(e) => { setTestInput(e.target.value); setTestOutput(''); testGeneration.current++; }}
                      autoSize={{ minRows: 6, maxRows: 12 }}
                      style={{ fontFamily: 'monospace' }}
                      placeholder='{"key": "value"}'
                    />
                  </div>

                  <Button
                    type="primary"
                    icon={<PlayCircleOutlined />}
                    loading={testing}
                    disabled={loadingFunctions || !!functionsError || !detailRequest.current.ready}
                    onClick={handleTestFunction}
                    block
                  >
                    执行测试
                  </Button>

                  {testOutput && (
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                        <Typography.Text strong>执行结果:</Typography.Text>
                        <Button
                          size="small"
                          icon={<CopyOutlined />}
                          onClick={async () => {
                            try { await navigator.clipboard.writeText(testOutput); message.success('已复制到剪贴板'); }
                            catch { message.error('复制失败，请手动复制'); }
                          }}
                        >
                          复制
                        </Button>
                      </div>
                      <Input.TextArea
                        value={testOutput}
                        readOnly
                        autoSize={{ minRows: 8, maxRows: 16 }}
                        style={{
                          fontFamily: 'monospace',
                          backgroundColor: '#f6f8fa',
                        }}
                      />
                    </div>
                  )}
                </>
              )}
            </Space>
          ),
        },
      ]}
    />
    </>
  );

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <ListHeading title="函数插件">
        <Button type="text" aria-label="刷新" icon={<ReloadOutlined />} onClick={loadPlugins} title="刷新" />
        <Button type="primary" icon={<UploadOutlined />} onClick={() => setUploadOpen(true)}>上传插件</Button>
      </ListHeading>
      {listError && <Alert type="error" showIcon message={listError} action={<Button onClick={() => void loadPlugins()}>重试</Button>} />}
        <Table
          locale={{ emptyText: '暂无插件，上传 JAR 文件后可在此启用。' }}
          rowKey="id"
          loading={loading}
          columns={displayColumns}
          dataSource={plugins}
          pagination={{ pageSize: 10, simple: isMobile, showTotal: isMobile ? undefined : (total) => `共 ${total} 条` }}
          scroll={{ x: isMobile ? 300 : undefined }}
          size={isMobile ? 'small' : 'middle'}
        />

      {/* 上传弹窗 */}
      {isMobile ? (
        <M5BottomSheet
          open={uploadOpen}
          onClose={() => setUploadOpen(false)}
          title="上传函数插件"
          footer={<><Button onClick={() => setUploadOpen(false)} style={{ flex: 1, height: 44, borderRadius: 10 }}>取消</Button><Button type="primary" onClick={handleSubmitUpload} loading={uploading} style={{ flex: 1, height: 44, borderRadius: 10 }}>确定</Button></>}
        >
          <Form form={form} layout="vertical">
            <Form.Item label="插件名称" name="pluginName">
              <Input placeholder="可选，不填则使用 plugin.id" />
            </Form.Item>
            <Form.Item label="备注" name="remark">
              <Input.TextArea rows={3} placeholder="可选" />
            </Form.Item>
            <Form.Item label="Jar 文件" required>
              <Upload
                beforeUpload={(file) => {
                  const isJar = file.name.toLowerCase().endsWith('.jar');
                  if (!isJar) {
                    message.error('只支持 .jar 文件');
                    return Upload.LIST_IGNORE;
                  }
                  if (file.size > 50 * 1024 * 1024) {
                    message.error('插件文件不能超过 50MB');
                    return Upload.LIST_IGNORE;
                  }
                  setSelectedFile(file as unknown as File);
                  return false;
                }}
                maxCount={1}
                onRemove={() => setSelectedFile(null)}
              >
                <Button icon={<UploadOutlined />}>选择 Jar 文件</Button>
              </Upload>
            </Form.Item>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="上传函数插件"
          open={uploadOpen}
          onCancel={() => setUploadOpen(false)}
          onOk={handleSubmitUpload}
          confirmLoading={uploading}
          width={520}
        >
          <Form form={form} layout="vertical">
            <Form.Item label="插件名称" name="pluginName">
              <Input placeholder="可选，不填则使用 plugin.id" />
            </Form.Item>
            <Form.Item label="备注" name="remark">
              <Input.TextArea rows={3} placeholder="可选" />
            </Form.Item>
            <Form.Item label="Jar 文件" required>
              <Upload
                beforeUpload={(file) => {
                  const isJar = file.name.toLowerCase().endsWith('.jar');
                  if (!isJar) {
                    message.error('只支持 .jar 文件');
                    return Upload.LIST_IGNORE;
                  }
                  if (file.size > 50 * 1024 * 1024) {
                    message.error('插件文件不能超过 50MB');
                    return Upload.LIST_IGNORE;
                  }
                  setSelectedFile(file as unknown as File);
                  return false;
                }}
                maxCount={1}
                onRemove={() => setSelectedFile(null)}
              >
                <Button icon={<UploadOutlined />}>选择 Jar 文件</Button>
              </Upload>
            </Form.Item>
          </Form>
        </Modal>
      )}

      {/* 详情/测试弹窗 */}
      {isMobile ? (
        <M5BottomSheet
          open={detailOpen}
          onClose={closeDetail}
          title={`函数插件详情${activePlugin ? ` - ${activePlugin.pluginId}` : ''}`}
          maxHeight="90vh"
          footer={<Button disabled={testing} onClick={closeDetail} style={{ width: '100%', height: 44, borderRadius: 10 }}>关闭</Button>}
        >
          {renderDetailContent()}
        </M5BottomSheet>
      ) : (
        <Modal
          title={`函数插件详情${activePlugin ? ` - ${activePlugin.pluginId}@${activePlugin.pluginVersion}` : ''}`}
          open={detailOpen}
          onCancel={closeDetail}
          footer={null}
          width={900}
        >
          {renderDetailContent()}
        </Modal>
      )}

      <Modal
        title={accessPlugin ? `应用授权 - ${accessPlugin.pluginId}` : '应用授权'}
        open={accessOpen}
        onCancel={closeAccess}
        onOk={saveAppAccess}
        confirmLoading={accessSaving}
        okButtonProps={{ disabled: !accessReady || accessLoading || !!accessError }}
        cancelButtonProps={{ disabled: accessSaving }}
        closable={!accessSaving}
        maskClosable={!accessSaving}
        keyboard={!accessSaving}
        okText="保存"
        cancelText="取消"
        width={640}
      >
        <Alert
          type="warning"
          showIcon
          message="默认拒绝"
          description="只有勾选的应用才能通过 WebSocket 调用该插件函数；未勾选应用调用时会返回 PLUGIN_ACCESS_DENIED。"
          style={{ marginBottom: 16 }}
        />
        {accessError && <Alert type="error" showIcon message={accessError}
          action={<Button onClick={() => accessPlugin && void openAppAccess(accessPlugin)}>重新加载</Button>} />}
        {accessSaveError && <Alert type="error" showIcon message={accessSaveError}
          action={<Button disabled={accessSaving} onClick={() => void saveAppAccess()}>重试保存</Button>} />}
        <Spin spinning={accessLoading}>
          <Select
            disabled={!accessReady || accessLoading || accessSaving || !!accessError}
            mode="multiple"
            style={{ width: '100%' }}
            placeholder="请选择允许调用该插件的应用"
            value={allowedAppIds}
            onChange={(values: number[]) => setAllowedAppIds(values)}
            options={applications.map((app) => ({ value: app.id, label: `${app.appName} (#${app.id})` }))}
            filterOption={(input, option) =>
              String(option?.label || '').toLowerCase().includes(input.toLowerCase())
            }
          />
        </Spin>
      </Modal>
    </Space>
  );
};

export default FunctionPluginManagementPage;
