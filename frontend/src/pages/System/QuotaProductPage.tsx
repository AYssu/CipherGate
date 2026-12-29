import React from 'react';
import { Alert, Button, Card, Form, Grid, Input, InputNumber, Select, Space, Switch, Table, Tag, Typography, message } from 'antd';
import type { MembershipLevel, QuotaProduct } from '../../services/contracts';
import { sessionApi } from '../../utils/sessionApi';
import { formatMoney, yuanToFen } from '../../utils/money';
import { getErrorMessage } from '../../services/apiResponse';
import ResponsiveModal from '../../components/ResponsiveModal';
const labels: Record<string,string> = { APP_QUOTA:'应用', LICENSE_QUOTA:'卡密', USER_REGISTER_QUOTA:'终端用户', TRAFFIC_QUOTA:'下载流量', MEMBERSHIP:'会员' };
export default function QuotaProductPage() {
  const mobile = !Grid.useBreakpoint().md;
  const [products,setProducts]=React.useState<QuotaProduct[]>([]);
  const [levels,setLevels]=React.useState<MembershipLevel[]>([]);
  const [loading,setLoading]=React.useState(true);
  const [error,setError]=React.useState('');
  const [open,setOpen]=React.useState(false);
  const [editing,setEditing]=React.useState<QuotaProduct|null>(null);
  const [saving,setSaving]=React.useState(false);
  const lock=React.useRef(false);
  const [form]=Form.useForm();
  const type=Form.useWatch('productType',form);
  const load=React.useCallback(async()=>{
    setLoading(true);
    try { const [list,memberships]=await Promise.all([sessionApi<QuotaProduct[]>('/api/quota-products'),sessionApi<MembershipLevel[]>('/api/membership/levels')]);setProducts(list);setLevels(memberships);setError(''); }
    catch(failure){setError(getErrorMessage(failure));}
    finally{setLoading(false);}
  },[]);
  React.useEffect(()=>{void load();},[load]);
  const edit=(product:QuotaProduct|null)=>{setEditing(product);form.resetFields();form.setFieldsValue(product?{...product,price:String(product.price/100),quotaValue:product.productType==='TRAFFIC_QUOTA'?product.quotaValue/1024**3:product.quotaValue,status:product.status===1}:{productType:'USER_REGISTER_QUOTA',status:true,sortOrder:0});setOpen(true);};
  const save=async()=>{
    if(lock.current)return;
    lock.current=true;setSaving(true);
    try{
      const values=await form.validateFields();
      const quota=values.productType==='TRAFFIC_QUOTA'?Math.round(Number(values.quotaValue)*1024**3):Number(values.quotaValue);
      if(!Number.isSafeInteger(quota)||quota<=0)throw new Error('额度必须对应大于0的整数数量或字节');
      const body={...values,quotaValue:quota,price:yuanToFen(values.price),status:values.status?1:0};
      await sessionApi(editing?`/api/quota-products/${editing.id}`:'/api/quota-products',{method:editing?'PUT':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      message.success('商品已保存');setOpen(false);void load();
    }catch(failure){if(!(failure&&typeof failure==='object'&&'errorFields'in failure))message.error(getErrorMessage(failure));}
    finally{lock.current=false;setSaving(false);}
  };
  const quotaLabel=(product:QuotaProduct)=>product.productType==='MEMBERSHIP'?levels.find(level=>level.id===product.quotaValue)?.levelName||'等级不可用':product.productType==='TRAFFIC_QUOTA'?`${product.quotaValue/1024**3} GB`:`${product.quotaValue.toLocaleString()} ${labels[product.productType]||''}`;
  return <div className="workspace-collection"><Card title={<Typography.Title level={1} className="collection-title">额度商品管理</Typography.Title>} extra={<Button type="primary" onClick={()=>edit(null)} disabled={loading||!!error}>新增商品</Button>}>
    {error&&<Alert type="error" message="商品加载失败" description={error} action={<Button onClick={()=>void load()}>重试</Button>}/>}
    <Table rowKey="id" dataSource={products} loading={loading} scroll={mobile ? undefined : { x: 780 }} tableLayout={mobile ? "fixed" : undefined} size={mobile?'small':'middle'} columns={[
      {title:'商品',dataIndex:'productName',render:(value:string,record:QuotaProduct)=><Space direction="vertical" size={0}><Typography.Text strong>{value}</Typography.Text><Typography.Text type="secondary">{mobile ? quotaLabel(record) : record.productCode}</Typography.Text></Space>},
      ...(!mobile ? [{title:'类型',dataIndex:'productType',render:(value:string)=>labels[value]},
      {title:'每份权益',render:(_:unknown,record:QuotaProduct)=>quotaLabel(record)}] : []),
      {title:'价格',dataIndex:'price',render:(value:number)=>formatMoney(value)},
      {title:'状态',dataIndex:'status',render:(value:number)=><Tag color={value===1?'success':'default'}>{value===1?'上架':'下架'}</Tag>},
      {title:'操作',render:(_:unknown,record:QuotaProduct)=><Button type="link" onClick={()=>edit(record)}>编辑</Button>},
    ]} pagination={{defaultPageSize:20,showSizeChanger:true,pageSizeOptions:[10,20,50,100]}}/>
    <ResponsiveModal title={editing?`编辑商品 · ${editing.productName}`:'新增商品'} open={open} onOk={save} confirmLoading={saving} onCancel={()=>{if(!saving)setOpen(false);}} closable={!saving} maskClosable={!saving} keyboard={!saving} cancelButtonProps={{disabled:saving}} okText="保存商品">
      <Form form={form} layout="vertical" disabled={saving}>
        <Form.Item name="productCode" label="商品编码" rules={[{required:true},{pattern:/^[A-Za-z0-9_-]{1,50}$/,message:'使用1-50位字母、数字、横线或下划线'}]}><Input maxLength={50}/></Form.Item>
        <Form.Item name="productName" label="商品名称" rules={[{required:true,whitespace:true}]}><Input maxLength={100}/></Form.Item>
        <Form.Item name="productType" label="商品类型" rules={[{required:true}]}><Select options={Object.entries(labels).map(([value,label])=>({value,label}))} onChange={()=>form.setFieldValue('quotaValue',undefined)}/></Form.Item>
        <Form.Item name="quotaValue" label={type==='MEMBERSHIP'?'会员等级':type==='TRAFFIC_QUOTA'?'每份流量（GB）':`每份${labels[type]||'额度'}数量`} rules={[{required:true}]}>
          {type==='MEMBERSHIP'?<Select options={levels.filter(level=>level.status===1).map(level=>({value:level.id,label:`${level.levelName} · ${level.durationDays>0?`${level.durationDays}天`:'长期有效'}`}))}/>:<InputNumber min={type==='TRAFFIC_QUOTA'?0.001:1} precision={type==='TRAFFIC_QUOTA'?3:0} style={{width:'100%'}}/>}
        </Form.Item>
        <Form.Item name="price" label="每份价格（元）" rules={[{required:true},{validator:async(_,value:unknown)=>{yuanToFen(value as string);}}]}><InputNumber stringMode min="0.01" step="0.01" style={{width:'100%'}}/></Form.Item>
        <Form.Item name="description" label="商品说明"><Input.TextArea maxLength={500} rows={3}/></Form.Item>
        <Form.Item name="sortOrder" label="排序"><InputNumber precision={0} min={0}/></Form.Item>
        <Form.Item name="status" label="上架销售" valuePropName="checked"><Switch/></Form.Item>
      </Form>
    </ResponsiveModal>
  </Card></div>;
}
