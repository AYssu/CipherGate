import { ListHeading } from '../../components/ManagementList';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  Modal,
  Space,
  Table,
  Tag,
  Typography,
  Upload,
  Dropdown,
  message,
  Grid,
  Spin,
} from 'antd';
import { ReloadOutlined, UploadOutlined, MoreOutlined } from '@ant-design/icons';
import M5BottomSheet from '../../components/M5BottomSheet';
import type { ColumnsType } from 'antd/es/table';
import {
  disablePlugin,
  deletePlugin,
  enablePlugin,
  getPluginConfig,
  getPluginConfigSchema,
  listPlugins,
  type PluginModule,
  updatePluginConfig,
  uploadPlugin,
} from '../../services/pluginService';

const getErrorMessage = (error: unknown, fallback: string): string => {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
};

interface PluginConfigEnvelope {
  configSchema?: string;
  configDefaults?: string;
}

interface PluginConfigState {
  configValues?: string;
}

const statusMap: Record<number, { text: string; color: string }> = {
  0: { text: '已上传', color: 'default' },
  1: { text: '已启用', color: 'green' },
  2: { text: '已停用', color: 'orange' },
  3: { text: '加载失败', color: 'red' },
};

const PluginManagementPage = () => {
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [plugins, setPlugins] = useState<PluginModule[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [form] = Form.useForm();

  const [configOpen, setConfigOpen] = useState(false);
  const [configSaving, setConfigSaving] = useState(false);
  const [activePlugin, setActivePlugin] = useState<PluginModule | null>(null);
  const [pluginSchema, setPluginSchema] = useState<string>('');
  const [pluginDefaults, setPluginDefaults] = useState<string>('');
  const [configJson, setConfigJson] = useState<string>('{}');
  const [configLoading, setConfigLoading] = useState(false);
  const [configError, setConfigError] = useState('');
  const [configSaveError, setConfigSaveError] = useState('');
  const [configReady, setConfigReady] = useState(false);
  const [listError, setListError] = useState('');
  const configRequest = useRef({ generation: 0, pluginId: null as number | null, ready: false });
  const configPending = useRef(false);
  const listGeneration = useRef(0);
  const lifecyclePending = useRef(new Set<number>());


  const loadPlugins = async () => {
    const generation = ++listGeneration.current;
    setLoading(true);
    setListError('');
    try {
      const res = await listPlugins() as unknown as { data?: PluginModule[] };
      if (generation === listGeneration.current) setPlugins(res.data || []);
    } catch (error) {
      if (generation === listGeneration.current) setListError(getErrorMessage(error, '插件列表加载失败'));
    } finally {
      if (generation === listGeneration.current) setLoading(false);
    }
  };

  useEffect(() => {
    const lists = listGeneration, configs = configRequest;
    void loadPlugins();
    return () => { lists.current++; configs.current.generation++; };
  }, []);

  const closeConfig = () => {
    if (configPending.current) return;
    configRequest.current = { generation: configRequest.current.generation + 1, pluginId: null, ready: false };
    setConfigOpen(false);
    setActivePlugin(null);
    setConfigReady(false);
    setConfigJson('{}');
    setConfigError('');
    setConfigSaveError('');
  };

  const openConfig = async (plugin: PluginModule) => {
    if (configPending.current) return;
    const generation = configRequest.current.generation + 1;
    configRequest.current = { generation, pluginId: plugin.id, ready: false };
    const current = () => configRequest.current.generation === generation && configRequest.current.pluginId === plugin.id;
    setActivePlugin(plugin);
    setConfigOpen(true);
    setConfigLoading(true);
    setConfigReady(false);
    setConfigError('');
    setConfigSaveError('');
    setConfigJson('{}');
    setPluginSchema('');
    setPluginDefaults('');
    try {
      const [schemaRaw, cfgRaw] = await Promise.all([
        getPluginConfigSchema(plugin.id), getPluginConfig(plugin.id),
      ]);
      if (!current()) return;
      const schemaPayload = (schemaRaw as unknown as { data?: PluginConfigEnvelope }).data;
      const cfgPayload = (cfgRaw as unknown as { data?: PluginConfigState }).data;
      if (!schemaPayload || !cfgPayload) throw new Error('配置读取结果不完整，请重新加载');
      const raw = cfgPayload.configValues || schemaPayload.configDefaults || '{}';
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('插件配置必须是 JSON 对象');
      setPluginSchema(schemaPayload.configSchema || '');
      setPluginDefaults(schemaPayload.configDefaults || '');
      setConfigJson(JSON.stringify(parsed, null, 2));
      configRequest.current.ready = true;
      setConfigReady(true);
    } catch (error) {
      if (current()) setConfigError(getErrorMessage(error, '加载插件配置失败'));
    } finally {
      if (current()) setConfigLoading(false);
    }
  };

  const savePluginConfig = async () => {
    const target = activePlugin;
    const request = { ...configRequest.current };
    if (configPending.current || !target || !request.ready || request.pluginId !== target.id) return;
    let obj: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(configJson || '{}');
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error();
      obj = parsed as Record<string, unknown>;
    } catch {
      message.error('配置不是合法 JSON 对象');
      return;
    }
    configPending.current = true;
    setConfigSaving(true);
    setConfigSaveError('');
    try {
      await updatePluginConfig(target.id, obj);
      if (request.generation === configRequest.current.generation && target.id === configRequest.current.pluginId) {
        message.success('已保存插件配置');
      }
    } catch (error) {
      if (request.generation === configRequest.current.generation) setConfigSaveError(getErrorMessage(error, '保存失败，已保留输入，请重试'));
    } finally {
      configPending.current = false;
      setConfigSaving(false);
    }
  };

  const confirmDelete = (plugin: PluginModule) => {
    Modal.confirm({
      title: `删除插件「${plugin.pluginName || plugin.pluginId}」？`,
      content: '删除后不可恢复，已加载的插件会先卸载。',
      okText: '删除', cancelText: '取消', okType: 'danger',
      onOk: async () => {
        if (lifecyclePending.current.has(plugin.id)) return;
        lifecyclePending.current.add(plugin.id);
        try {
          await deletePlugin(plugin.id);
          message.success('插件已删除');
          await loadPlugins();
        } catch (error) {
          message.error(getErrorMessage(error, '删除失败，请重试'));
          throw error;
        } finally { lifecyclePending.current.delete(plugin.id); }
      },
    });
  };

  const configFeedback = <>
    {configLoading && <Spin tip="正在读取插件配置"><div style={{ minHeight: 48 }} /></Spin>}
    {configError && <Alert type="error" showIcon message={configError}
      action={<Button onClick={() => activePlugin && void openConfig(activePlugin)}>重新加载</Button>} />}
    {configSaveError && <Alert type="error" showIcon message={configSaveError}
      action={<Button disabled={configSaving} onClick={() => void savePluginConfig()}>重试保存</Button>} />}
  </>;

  const allColumns: ColumnsType<PluginModule> = [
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
        title: '对象路径',
        dataIndex: 'objectKey',
        render: (v: string) => (
          <Typography.Text copyable style={{ maxWidth: 380 }} ellipsis>
            {v}
          </Typography.Text>
        ),
      },
      {
        title: '操作',
        key: 'actions',
        width: isMobile ? 80 : 300,
        render: (_, record) => {
          if (isMobile) {
            return (
              <Dropdown
                menu={{
                  items: [
                    { key: 'config', label: '配置', onClick: () => openConfig(record) },
                    { key: 'enable', label: '启用', disabled: record.status === 1, onClick: async () => { await enablePlugin(record.id); message.success('插件已启用'); await loadPlugins(); } },
                    { key: 'disable', label: '停用', disabled: record.status !== 1, onClick: async () => { await disablePlugin(record.id); message.success('插件已停用'); await loadPlugins(); } },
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
              <Button size="small" onClick={() => openConfig(record)}>配置</Button>
              <Button type="primary" size="small" disabled={record.status === 1} onClick={async () => { await enablePlugin(record.id); message.success('插件已启用'); await loadPlugins(); }}>启用</Button>
              <Button danger size="small" disabled={record.status !== 1} onClick={async () => { await disablePlugin(record.id); message.success('插件已停用'); await loadPlugins(); }}>停用</Button>
              <Button danger size="small" onClick={() => confirmDelete(record)}>删除</Button>
            </Space>
          );
        },
      },
    ];

  const MOBILE_VISIBLE_KEYS = ['pluginName', 'status', 'actions'];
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
      await uploadPlugin(formData);
      message.success('插件上传成功');
      setUploadOpen(false);
      setSelectedFile(null);
      form.resetFields();
      await loadPlugins();
    } finally {
      setUploading(false);
    }
  };

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <ListHeading title="插件列表">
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

      {isMobile ? (
        <M5BottomSheet
          open={uploadOpen}
          onClose={() => setUploadOpen(false)}
          title="上传插件"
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
                onRemove={() => {
                  setSelectedFile(null);
                }}
              >
                <Button icon={<UploadOutlined />}>选择 Jar 文件</Button>
              </Upload>
            </Form.Item>
          </Form>
        </M5BottomSheet>
      ) : (
        <Modal
          title="上传插件"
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
                onRemove={() => {
                  setSelectedFile(null);
                }}
              >
                <Button icon={<UploadOutlined />}>选择 Jar 文件</Button>
              </Upload>
            </Form.Item>
          </Form>
        </Modal>
      )}

      {isMobile ? (
        <M5BottomSheet
          open={configOpen}
          onClose={closeConfig}
          title={`插件配置${activePlugin ? ` - ${activePlugin.pluginId}@${activePlugin.pluginVersion}` : ''}`}
          maxHeight="90vh"
          footer={<>
            <Button disabled={configSaving} onClick={closeConfig} style={{ flex: 1, height: 44, borderRadius: 10 }}>关闭</Button>
            <Button type="primary" loading={configSaving} disabled={!configReady || configLoading || !!configError} onClick={savePluginConfig} style={{ flex: 1, height: 44, borderRadius: 10 }}>保存配置</Button>
          </>}
        >
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            {configFeedback}
            <Alert type="info" showIcon message="说明" description="这里展示插件的配置Schema/默认值，并保存插件配置值(JSON)。" />
            <Card size="small" title="插件配置 Schema (只读)">
              <Input.TextArea value={pluginSchema} readOnly autoSize={{ minRows: 6, maxRows: 12 }} style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace' }} />
            </Card>
            <Card size="small" title="插件默认配置 (只读)">
              <Input.TextArea value={pluginDefaults} readOnly autoSize={{ minRows: 4, maxRows: 8 }} style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace' }} />
            </Card>
            <Card size="small" title="插件 configValues (可编辑JSON)">
              <Input.TextArea disabled={!configReady || configLoading || configSaving} value={configJson} onChange={(e) => setConfigJson(e.target.value)} autoSize={{ minRows: 8, maxRows: 16 }} style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace' }} placeholder='例如：{"aesKey":"cg_demo_key_1234"}' />
            </Card>
          </Space>
        </M5BottomSheet>
      ) : (
        <Modal
          title={`插件配置${activePlugin ? ` - ${activePlugin.pluginId}@${activePlugin.pluginVersion}` : ''}`}
          open={configOpen}
          onCancel={closeConfig}
          footer={null}
          width={900}
        >
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            {configFeedback}
            <Alert type="info" showIcon message="说明" description="这里展示插件的配置Schema/默认值，并保存插件配置值(JSON)。" />
            <Card size="small" title="保存插件配置">
              <Button type="primary" loading={configSaving} disabled={!configReady || configLoading || !!configError} onClick={savePluginConfig}>保存配置</Button>
            </Card>
            <Card size="small" title="插件配置 Schema (只读)">
              <Input.TextArea value={pluginSchema} readOnly autoSize={{ minRows: 10, maxRows: 18 }} style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace' }} />
            </Card>
            <Card size="small" title="插件默认配置 (只读)">
              <Input.TextArea value={pluginDefaults} readOnly autoSize={{ minRows: 6, maxRows: 12 }} style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace' }} />
            </Card>
            <Card size="small" title="插件 configValues (可编辑JSON)">
              <Input.TextArea disabled={!configReady || configLoading || configSaving} value={configJson} onChange={(e) => setConfigJson(e.target.value)} autoSize={{ minRows: 12, maxRows: 22 }} style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace' }} placeholder='例如：{"aesKey":"cg_demo_key_1234"}' />
            </Card>
          </Space>
        </Modal>
      )}
    </Space>
  );
};

export default PluginManagementPage;
