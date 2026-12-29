import React from 'react';
import { Alert, Button, Card, Descriptions, Empty, Grid, InputNumber, Modal, Radio, Space, Spin, Table, Tag, Typography, message } from 'antd';
import { ReloadOutlined, WalletOutlined } from '@ant-design/icons';
import { useSearchParams } from 'react-router-dom';
import type { BalanceTransaction, MembershipLevel, PageResult, PaymentOrder, QuotaProduct, UserMembership } from '../../services/contracts';
import { ApiError, getErrorMessage } from '../../services/apiResponse';
import { sessionApi } from '../../utils/sessionApi';
import { formatMoney, operationKey, yuanToFen } from '../../utils/money';
import M5BottomSheet from '../../components/M5BottomSheet';
import MembershipBenefits from '../../components/MembershipBenefits';
import { isPermanentMembership, membershipPurchaseRestriction } from '../../utils/membershipPurchase';

const { Text, Title } = Typography;
const types: Record<string, string> = { APP_QUOTA: '应用额度', LICENSE_QUOTA: '卡密额度', USER_REGISTER_QUOTA: '用户注册额度', TRAFFIC_QUOTA: '下载流量', MEMBERSHIP: '会员续费与升级' };
const units: Record<string, string> = { APP_QUOTA: '个应用', LICENSE_QUOTA: '张卡密', USER_REGISTER_QUOTA: '位用户' };
const transactionTypes: Record<string, string> = { RECHARGE: '充值', PURCHASE: '消费', INVITE_REWARD: '邀请奖励', CHECKIN_REWARD: '签到奖励', ADMIN_GRANT: '管理员充值', REFUND: '退款' };
const resumeStorage = 'ciphergate-purchase-selection';
const pendingStorage = 'ciphergate-pending-financial-operation';
function quantityLabel(product: QuotaProduct, quantity: number, levels: MembershipLevel[]) {
  if (product.productType === 'MEMBERSHIP') {
    const level = levels.find(item => item.id === product.quotaValue);
    return level ? `${level.levelName} · ${level.durationDays > 0 ? `${level.durationDays} 天` : '永久'}` : '会员权益';
  }
  const value = product.quotaValue * quantity;
  if (product.productType === 'TRAFFIC_QUOTA') return `${(value / 1024 ** 3).toLocaleString('zh-CN', { maximumFractionDigits: 3 })} GB 下载流量`;
  return `${value.toLocaleString('zh-CN')} ${units[product.productType] || '份额度'}`;
}

export default function BalancePage() {
  const isMobile = !Grid.useBreakpoint().md;
  const [search] = useSearchParams();
  const [member, setMember] = React.useState<UserMembership | null>(null);
  const [levels, setLevels] = React.useState<MembershipLevel[]>([]);
  const [products, setProducts] = React.useState<QuotaProduct[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [revision, refresh] = React.useReducer(value => value + 1, 0);
  const [category, setCategory] = React.useState(search.get('type') || 'USER_REGISTER_QUOTA');
  const [selectedId, setSelectedId] = React.useState<number | null>(null);
  const [quantity, setQuantity] = React.useState(1);
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);
  const [uncertain,setUncertain] = React.useState<'purchase'|'recharge'|null>(null);
  const uncertainFailure = (failure: unknown) => !(failure instanceof ApiError) || failure.code === 0 || failure.code === 408 || failure.code >= 500;
  const purchaseKey = React.useRef('');
  const pendingPurchase = React.useRef<{ productId: number; quantity: number } | null>(null);
  const rechargeKey = React.useRef('');
  const [rechargeVisible, setRechargeVisible] = React.useState(false);
  const [rechargeAmount, setRechargeAmount] = React.useState<number | null>(10);
  const [transactions, setTransactions] = React.useState<BalanceTransaction[]>([]);
  const [transactionTotal, setTransactionTotal] = React.useState(0);
  const [page, setPage] = React.useState(1);
  const [size, setSize] = React.useState(15);
  const [ledgerLoading, setLedgerLoading] = React.useState(true);
  const [ledgerError, setLedgerError] = React.useState('');

  React.useEffect(() => {
    let current = true;
    setLoading(true);
    Promise.all([
      sessionApi<UserMembership>('/api/user/membership/info'),
      sessionApi<QuotaProduct[]>('/api/quota-products/public'),
      sessionApi<MembershipLevel[]>('/api/membership/levels/public'),
    ]).then(([info, list, membershipLevels]) => {
      if (!current) return;
      setMember(info); setProducts(list); setLevels(membershipLevels); setError('');
      try {
        const stored = JSON.parse(sessionStorage.getItem(resumeStorage) || 'null') as { productId?: number; quantity?: number } | null;
        const restored = list.find(product => product.id === stored?.productId);
        if (restored) { setSelectedId(restored.id); setCategory(restored.productType); setQuantity(restored.productType === 'MEMBERSHIP' ? 1 : Math.max(1, Math.min(10000, Math.trunc(stored?.quantity || 1)))); }
      } catch { sessionStorage.removeItem(resumeStorage); }
      try {
        const pending = JSON.parse(sessionStorage.getItem(pendingStorage) || 'null') as { userId: number; kind: 'purchase'|'recharge'; key: string; productId?: number; quantity?: number; amount?: number } | null;
        if (pending && pending.userId === info.userId && /^[a-f0-9]{32}$/.test(pending.key)) {
          if (pending.kind === 'purchase' && Number.isSafeInteger(pending.productId) && pending.productId! > 0 && Number.isSafeInteger(pending.quantity) && pending.quantity! >= 1 && pending.quantity! <= 10000) {
            pendingPurchase.current={productId:pending.productId!,quantity:pending.quantity!};
            const product=list.find(item=>item.id===pending.productId);
            setSelectedId(pending.productId || null);setQuantity(pending.quantity || 1);purchaseKey.current=pending.key;setUncertain('purchase');
            if (product) setCategory(product.productType);
            else setError('上次购买的商品暂不可见，原操作凭证已保留。请点击“确认原操作结果”核对。');
          } else if (pending.kind === 'recharge' && pending.amount && pending.amount>0) {
            rechargeKey.current=pending.key;setRechargeAmount(pending.amount/100);setRechargeVisible(true);setUncertain('recharge');
          }
        }
      } catch { /* Keep malformed private state from authorizing a financial request. */ }
    }).catch(failure => { if (current) { setError(getErrorMessage(failure)); setMember(null); } })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [revision]);

  React.useEffect(() => {
    let current = true; setLedgerLoading(true);
    sessionApi<PageResult<BalanceTransaction>>(`/api/user/membership/transactions?page=${page}&size=${size}`)
      .then(result => { if (current) { setTransactions(result.records); setTransactionTotal(result.total); setLedgerError(''); } })
      .catch(failure => { if (current) setLedgerError(getErrorMessage(failure)); })
      .finally(() => { if (current) setLedgerLoading(false); });
    return () => { current = false; };
  }, [page, size, revision]);

  const selected = products.find(product => product.id === selectedId);
  const currentLevel = levels.find(level => level.id === member?.levelId);
  const membershipActive = member && currentLevel && (isPermanentMembership(member, currentLevel)
    || Boolean(member.memberExpiresAt && new Date(member.memberExpiresAt).getTime() > Date.now()));
  const selectedLevel = selected?.productType === 'MEMBERSHIP' ? levels.find(level => level.id === selected.quotaValue) : undefined;
  const restriction = selected?.productType === 'MEMBERSHIP' ? membershipPurchaseRestriction(member, currentLevel, selectedLevel) : null;
  const total = selected ? selected.price * quantity : 0;
  const valid = Boolean(selected && Number.isSafeInteger(quantity) && quantity>=1 && quantity<=10000
    && (selected.productType !== 'MEMBERSHIP' || quantity===1) && Number.isSafeInteger(total) && total > 0
    && Number.isSafeInteger(selected.quotaValue*quantity) && member && !loading && !error && !restriction);
  const shortfall = member && valid ? Math.max(0, total - member.balance) : 0;
  const selectProduct = (id: number) => { if (busyRef.current || uncertain) return; setSelectedId(id); setQuantity(1); purchaseKey.current = ''; sessionStorage.removeItem(resumeStorage); };
  const openRecharge = (amount = 10) => { if (uncertain) return; rechargeKey.current = ''; setRechargeAmount(amount); setRechargeVisible(true); };
  const startRecharge = async () => {
    if (busyRef.current) return;
    let amount: number;
    try { amount = yuanToFen(rechargeAmount); if (amount > 1000000) throw new Error('单次充值不超过 10,000 元'); }
    catch (failure) { message.error(getErrorMessage(failure)); return; }
    busyRef.current = true; setBusy(true);
    rechargeKey.current ||= operationKey();
    try {
      if (!member) throw new Error('请先加载当前账户信息');
      sessionStorage.setItem(pendingStorage,JSON.stringify({userId:member.userId,kind:'recharge',key:rechargeKey.current,amount}));
      if (selected) sessionStorage.setItem(resumeStorage, JSON.stringify({ productId: selected.id, quantity }));
      const result = await sessionApi<{ payUrl: string | null; status?: number }>(`/api/payment/recharge?amount=${amount}`, { method: 'POST', headers: { 'Idempotency-Key': rechargeKey.current } });
      if (result.status===1) { sessionStorage.removeItem(pendingStorage);setUncertain(null);setRechargeVisible(false);refresh();message.success('本次充值已到账');return; }
      const checkout = new URL(result.payUrl || '');
      if (!['https:','http:'].includes(checkout.protocol) || checkout.username || checkout.password) throw new Error('支付地址无效，请联系管理员');
      sessionStorage.removeItem(pendingStorage);setUncertain(null);
      window.location.assign(checkout.toString());
    } catch (failure) { setUncertain(uncertainFailure(failure) ? 'recharge' : null); if (!uncertainFailure(failure)) sessionStorage.removeItem(pendingStorage); message.error(getErrorMessage(failure)); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const purchase = async () => {
    const recovering = uncertain === 'purchase' && pendingPurchase.current;
    if (busyRef.current || !member || (!recovering && (!valid || !selected))) return;
    if (shortfall > 0 && !recovering) { openRecharge(shortfall / 100); return; }
    const original = recovering || { productId: selected!.id, quantity };
    pendingPurchase.current = original;
    busyRef.current = true; setBusy(true); purchaseKey.current ||= operationKey();
    try {
      sessionStorage.setItem(pendingStorage,JSON.stringify({userId:member.userId,kind:'purchase',key:purchaseKey.current,productId:original.productId,quantity:original.quantity}));
      const result = await sessionApi<{ order: PaymentOrder }>(`/api/payment/create?productId=${original.productId}&quantity=${original.quantity}`, { method: 'POST', headers: { 'Idempotency-Key': purchaseKey.current } });
      message.success(`购买成功，订单 ${result.order.orderNo}`);
      sessionStorage.removeItem(pendingStorage);setUncertain(null); sessionStorage.removeItem(resumeStorage); setSelectedId(null); purchaseKey.current = ''; pendingPurchase.current = null; refresh();
    } catch (failure) { setUncertain(uncertainFailure(failure) ? 'purchase' : null); if (!uncertainFailure(failure)) sessionStorage.removeItem(pendingStorage); message.error(getErrorMessage(failure)); }
    finally { busyRef.current = false; setBusy(false); }
  };

  const currentQuota = selected && member && currentLevel ? ({
    APP_QUOTA: [member.appUsed, currentLevel.appQuota, member.extraAppQuota],
    LICENSE_QUOTA: [member.licenseUsed, currentLevel.licenseQuota, member.extraLicenseQuota],
    USER_REGISTER_QUOTA: [member.userRegisterUsed, currentLevel.userRegisterQuota, member.extraUserRegisterQuota],
    TRAFFIC_QUOTA: [member.trafficUsed, currentLevel.trafficQuota, member.extraTrafficQuota],
  } as Record<string, number[]>)[selected.productType] : undefined;
  const quotaLabel = (value: number) => value === -1 ? '不限' : selected?.productType === 'TRAFFIC_QUOTA' ? `${(value / 1024 ** 3).toLocaleString()} GB` : value.toLocaleString();
  const currentTotal = currentQuota ? currentQuota[1] === -1 ? -1 : currentQuota[1] + currentQuota[2] : 0;
  const confirmText = shortfall > 0 ? `充值差额 ${formatMoney(shortfall)}` : `确认购买 · ${formatMoney(total)}`;
  const rechargeContent = <Space direction="vertical" style={{ width: '100%' }} size="middle">
    <Text>充值到账户余额后，可继续购买已选商品。</Text>
    <InputNumber aria-label="充值金额（元）" min={0.01} max={10000} precision={2} value={rechargeAmount} onChange={value => { setRechargeAmount(value); rechargeKey.current = ''; }} addonBefore="¥" style={{ width: '100%' }} disabled={busy || !!uncertain} />
    <Space wrap>{[10, 20, 50, 100, 200, 500].map(amount => <Button key={amount} disabled={busy || !!uncertain} onClick={() => { setRechargeAmount(amount); rechargeKey.current = ''; }}>{formatMoney(amount * 100)}</Button>)}</Space>
  </Space>;

  return <div className="workspace-account">
    <Card style={{ marginBottom: 16 }}>
      <Space style={{ width: '100%', justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div><Text type="secondary">当前余额</Text><Title level={2} style={{ margin: '4px 0' }}>{loading ? '加载中…' : formatMoney(member?.balance)}</Title></div>
        <Space><Button onClick={refresh} icon={<ReloadOutlined />} disabled={busy || !!uncertain} loading={loading} type="text" aria-label="刷新" title="刷新" /><Button icon={<WalletOutlined />} onClick={() => openRecharge()} disabled={busy || !!uncertain || !member}>充值余额</Button></Space>
      </Space>
    </Card>
    {uncertain && <Alert type="warning" showIcon message="操作结果尚未确认" description="请保持本次商品、数量或充值金额不变。重试会查询并确认原操作结果。" action={<Button loading={busy} onClick={uncertain === 'purchase' ? purchase : startRecharge}>确认原操作结果</Button>} style={{ marginBottom:16 }} />}
    {error && <Alert type="error" showIcon message="购买信息加载失败" description={error} action={<Button onClick={refresh}>重试</Button>} style={{ marginBottom: 16 }} />}
    <Card title="购买额度与会员" style={{ marginBottom: 16 }}>
      <Spin spinning={loading}>
        {category === 'MEMBERSHIP' && currentLevel && <Space wrap style={{ marginBottom: 16 }}><Text type="secondary">当前会员</Text><Tag color="blue">{currentLevel.levelName}</Tag><Text type="secondary">{membershipActive ? '选择续费或更高等级' : '选择适合的会员等级'}</Text></Space>}
        <Radio.Group className="membership-shop-categories" disabled={busy || !!uncertain} value={category} onChange={event => { setCategory(event.target.value); setSelectedId(null); setQuantity(1); purchaseKey.current = ''; }} optionType="button" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
          {Object.entries(types).map(([value, label]) => <Radio.Button key={value} value={value}>{label}</Radio.Button>)}
        </Radio.Group>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 12 }}>
          {products.filter(product => product.productType === category).map(product => {
            const targetLevel = product.productType === 'MEMBERSHIP' ? levels.find(level => level.id === product.quotaValue) : undefined;
            const unavailable = product.productType === 'MEMBERSHIP' ? membershipPurchaseRestriction(member, currentLevel, targetLevel) : null;
            return <button key={product.id} type="button" className="membership-product" aria-pressed={selectedId === product.id} disabled={busy || !!uncertain || Boolean(error) || Boolean(unavailable)} onClick={() => selectProduct(product.id)}
            style={{ textAlign: 'left', cursor: 'pointer', padding: 20, borderRadius: 12, color: 'inherit', background: selectedId === product.id ? 'var(--blue-light, #e6f4ff)' : 'var(--surface, #fff)', border: `2px solid ${selectedId === product.id ? 'var(--blue, #1677ff)' : 'var(--border-color, #e8e8e8)'}` }}>
            <Text strong>{product.productName}</Text><div className="membership-product-label">{targetLevel ? targetLevel.durationDays > 0 ? `${targetLevel.durationDays} 天有效期` : '长期有效' : quantityLabel(product, 1, levels)}</div>
            {targetLevel && <MembershipBenefits level={targetLevel} />}
            {product.description && <div style={{ marginBottom: 12 }}><Text type="secondary">{product.description}</Text></div>}
            <Text strong className="membership-product-price" style={{ color: 'var(--blue)' }}>{formatMoney(product.price)} / {targetLevel ? '期' : '份'}</Text>
            {targetLevel && <span className="membership-product-note">{unavailable || (targetLevel.id === currentLevel?.id ? '续费当前会员' : targetLevel.level > (currentLevel?.level ?? 0) ? '升级至此等级' : '开通此等级')}</span>}
          </button>; })}
        </div>
        {!loading && !error && !products.some(product => product.productType === category) && <Empty description="此分类暂无可购买的商品" />}
        {selected && <Card size="small" title="确认本次购买" style={{ marginTop: 20 }}>
          <Space direction="vertical" size="middle" style={{ width: '100%' }}>
            {selected.productType !== 'MEMBERSHIP' && <label>购买份数 <InputNumber aria-label="购买份数" min={1} max={10000} precision={0} value={quantity} disabled={busy || !!uncertain} onChange={value => { setQuantity(value || 1); purchaseKey.current = ''; }} /></label>}
            <Descriptions column={isMobile ? 1 : 2} size="small">
              <Descriptions.Item label="获得权益">{quantityLabel(selected, quantity, levels)}</Descriptions.Item>
              <Descriptions.Item label="支付金额">{formatMoney(total)}</Descriptions.Item>
              {currentQuota && <Descriptions.Item label="额度变化">{quotaLabel(currentTotal)} → {quotaLabel(currentTotal === -1 ? -1 : currentTotal + selected.quotaValue * quantity)}（已用 {quotaLabel(currentQuota[0])}）</Descriptions.Item>}
              {selected.productType === 'MEMBERSHIP' && <Descriptions.Item label="续费规则">未到期将在当前到期时间后顺延；有效会员不可降级。</Descriptions.Item>}
              <Descriptions.Item label="购买后余额">{member ? shortfall > 0 ? `还差 ${formatMoney(shortfall)}` : formatMoney(member.balance - total) : '—'}</Descriptions.Item>
            </Descriptions>
            {selectedLevel && <div className="membership-benefits-summary"><Text strong>本次会员自带权益</Text><MembershipBenefits level={selectedLevel} /><Text type="secondary">续费延长有效期，保留已购额外额度。</Text></div>}
            {restriction && <Alert type="info" showIcon message={restriction} />}
            <Button type="primary" onClick={purchase} loading={busy} disabled={!valid} block={isMobile}>{confirmText}</Button>
          </Space>
        </Card>}
      </Spin>
    </Card>
    <Card title="余额流水">
      {ledgerError && <Alert type="error" message="流水加载失败" description={ledgerError} action={<Button onClick={refresh}>重试</Button>} />}
      <Table rowKey="id" dataSource={transactions} loading={ledgerLoading} columns={isMobile ? [
        { title: '流水', key: 'transaction', render: (_, record) => <Space direction="vertical" size={2}>
          <Text strong>{transactionTypes[record.transactionType] || record.transactionType}</Text>
          <Text type="secondary">{record.createdAt?.replace('T', ' ')}</Text>
          {record.description && <Text>{record.description}</Text>}
        </Space> },
        { title: '金额', key: 'amount', align: 'right', width: 120, render: (_, record) => <Space direction="vertical" size={2}>
          <Text strong>{record.amount > 0 ? '+' : ''}{formatMoney(record.amount)}</Text>
          <Text type="secondary">余额 {formatMoney(record.balanceAfter)}</Text>
        </Space> },
      ] : [
        { title: '类型', dataIndex: 'transactionType', render: (value: string) => <Tag>{transactionTypes[value] || value}</Tag> },
        { title: '金额', dataIndex: 'amount', render: (value: number) => `${value > 0 ? '+' : ''}${(value / 100).toFixed(2)} 元` },
        { title: '余额', dataIndex: 'balanceAfter', render: (value: number) => formatMoney(value) },
        { title: '描述', dataIndex: 'description' }, { title: '时间', dataIndex: 'createdAt' },
      ]} scroll={isMobile ? undefined : { x: 600 }} tableLayout={isMobile ? "fixed" : undefined} size={isMobile ? 'small' : 'middle'} pagination={{ current: page, pageSize: size, total: transactionTotal, showSizeChanger: true, pageSizeOptions: [15, 20, 50, 100], onChange: (next, nextSize) => { setPage(next); setSize(nextSize); }, showTotal: count => `共 ${count} 条` }} />
    </Card>
    {isMobile ? <M5BottomSheet open={rechargeVisible} onClose={() => { if (!busy && !uncertain) setRechargeVisible(false); }} title="充值余额" footer={<Button type="primary" block loading={busy} onClick={startRecharge}>前往支付</Button>}>{rechargeContent}</M5BottomSheet>
      : <Modal open={rechargeVisible} title="充值余额" okText="前往支付" confirmLoading={busy} cancelButtonProps={{ disabled: busy }} closable={!busy && !uncertain} maskClosable={!busy && !uncertain} keyboard={!busy && !uncertain} onCancel={() => { if (!busy && !uncertain) setRechargeVisible(false); }} onOk={startRecharge}>{rechargeContent}</Modal>}
  </div>;
}
