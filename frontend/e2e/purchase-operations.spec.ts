import { expect, test, type Page, type Route } from '@playwright/test';

const envelope = (data: unknown) => ({ success: true, code: 200, data });
const product = { id: 10, productCode: 'USERS_100', productName: '用户扩容包', productType: 'USER_REGISTER_QUOTA',
  quotaValue: 100, price: 29, description: '增加100位用户注册额度', status: 1 };
const membership = { userId: 7, levelId: 1, balance: 10000, appUsed: 1, appTotal: 10, extraAppQuota: 0,
  licenseUsed: 0, extraLicenseQuota: 0, userRegisterUsed: 40, extraUserRegisterQuota: 20, trafficUsed: 0, extraTrafficQuota: 0 };
const level = { id: 1, level: 1, levelName: '基础会员', price: 25, userRegisterQuota: 100, appQuota: 10, licenseQuota: 100, trafficQuota: 1024 };
const pendingOrder = { id: 1, orderNo: 'CG PENDING 01', userId: 7, userLogin: 'alice-login', userName: '张甲',
  userEmail: 'alice@example.test', identityAvailable: true, productId: 10, productName: '账户余额充值', productType: 'RECHARGE',
  quantity: 1, totalAmount: 29, payAmount: 29, status: 0, paymentChannel: 'ALIPAY', createdAt: '2026-12-16T12:00:00', paidAt: null };
type Call = { path: string; url: URL; method: string; key?: string };
async function mockShop(page: Page, handle?: (route: Route, path: string) => Promise<boolean>) {
  const calls: Call[] = [];
  await page.context().route('**/mock-checkout**', route => route.fulfill({ contentType: 'text/html', body: '<h1>测试支付收银台</h1>' }));
  await page.context().route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.slice(4);
    calls.push({ path, url, method: request.method(), key: request.headers()['idempotency-key'] });
    if (path === '/csrf') { await route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'shop-csrf' } }); return; }
    if (handle && await handle(route, path)) return;
    let data: unknown = [];
    if (path === '/user/info') data = { id: 7, login: 'owner', name: 'Owner', emailBindingRequired: false, roles: [{ roleCode: 'SUPER_ADMIN' }], menus: [] };
    if (path.includes('/unread/count')) data = { total: 0, showBadge: false };
    if (path === '/user/membership/info') data = membership;
    if (path === '/quota-products/public') data = [product];
    if (path === '/membership/levels/public') data = [level];
    if (path === '/user/membership/transactions') {
      const current = Number(url.searchParams.get('page'));
      data = { current, size: Number(url.searchParams.get('size')), total: 45, records: [{ id: current, transactionType: 'RECHARGE', amount: 29,
        balanceAfter: 10000, description: `流水第${current}页`, createdAt: '2026-12-16T12:00:00' }] };
    }
    if (path === '/payment/create') data = { order: { ...pendingOrder, status: 1, orderNo: 'PURCHASE-OK' } };
    if (path === '/payment/recharge' || path.endsWith('/pay')) data = { payUrl: `${url.origin}/mock-checkout?order=CG01` };
    if (path === `/payment/orders/${encodeURIComponent(pendingOrder.orderNo)}`) data = { ...pendingOrder, status: 1 };
    if (path === '/payment/orders' || path === '/admin/payment/orders') {
      const current = Number(url.searchParams.get('page'));
      data = { current, size: Number(url.searchParams.get('size')), total: 41, records: current === 1 ? [pendingOrder,
        { ...pendingOrder, id: 2, orderNo: 'REFUNDED-02', status: 3 },
        { ...pendingOrder, id: 3, orderNo: 'ORPHAN-03', userId: 99, userLogin: null, userName: null, userEmail: null, identityAvailable: false },
      ] : [{ ...pendingOrder, id: 4, orderNo: 'SECOND-PAGE-04' }] };
    }
    await route.fulfill({ json: envelope(data) });
  });
  return calls;
}
const productCard = (page: Page) => page.getByRole('button', { name: /^用户扩容包/ });
const buy = (page: Page) => page.getByRole('button', { name: /确认购买/ });
const row = (page: Page, orderNo: string) => page.getByRole('row').filter({ has: page.getByText(orderNo, { exact: true }) });

const shopLevels = [2, 3, 4].map((value, index) => ({ id: value, level: value, levelName: ['白银会员', '金牌会员', '钻石会员'][index],
  status: 1, durationDays: 30, appQuota: value * 10, licenseQuota: value === 4 ? -1 : 2000, userRegisterQuota: value * 1000,
  trafficQuota: value * 1024 ** 3, price: value * 10, description: '', sortOrder: value }));
async function memberShop(page: Page, expires: string | null, lifetime = false) {
  return mockShop(page, async (route, path) => {
    let data: unknown;
    if (path === '/user/membership/info') data = { ...membership, levelId: 3, memberExpiresAt: expires };
    else if (path === '/membership/levels/public') data = shopLevels.map(item => lifetime ? { ...item, durationDays: 0 } : item);
    else if (path === '/quota-products/public') data = shopLevels.map(item => ({ ...product, id: item.id + 20, productType: 'MEMBERSHIP',
      quotaValue: item.id, productName: item.levelName, description: '', price: item.level * 1000 }));
    else return false;
    await route.fulfill({ json: envelope(data) }); return true;
  });
}
test('membership cards explain real entitlements and prevent an active member from choosing a lower tier', async ({ page }, info) => {
  const calls = await memberShop(page, '2035-01-01T00:00:00');
  await page.goto('/user/balance?type=MEMBERSHIP');
  const lower = page.getByRole('button', { name: /^白银会员/ });
  const current = page.getByRole('button', { name: /^金牌会员/ });
  const higher = page.getByRole('button', { name: /^钻石会员/ });
  await expect(lower).toBeDisabled();
  await expect(lower).toContainText('已享有更高等级');
  await expect(current).toBeEnabled();
  await expect(current).toContainText('2,000 张');
  await expect(current).toContainText('3,000 位');
  await expect(current).toContainText('3 GB');
  await expect(current).toContainText('续费当前会员');
  await higher.click();
  const summary = page.locator('.membership-benefits-summary');
  await expect(summary).toContainText('应用额度');
  await expect(summary).toContainText('40 个');
  await expect(summary).toContainText('卡密额度');
  await expect(summary).toContainText('不限');
  await expect(summary).toContainText('4,000 位');
  await expect(summary).toContainText('4 GB');
  await expect(page.getByRole('button', { name: '确认购买 · ¥40.00', exact: true })).toBeEnabled();
  expect(calls.filter(call => call.path === '/payment/create')).toHaveLength(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('membership-entitlements.png'), fullPage: true });
});
test('expired membership may choose a new tier but lifetime membership cannot be purchased again', async ({ page }) => {
  await memberShop(page, '2020-01-01T00:00:00');
  await page.goto('/user/balance?type=MEMBERSHIP');
  await expect(page.getByRole('button', { name: /^白银会员/ })).toBeEnabled();
  await page.unrouteAll({ behavior: 'wait' });
  await memberShop(page, null, true);
  await page.reload();
  await expect(page.getByRole('button', { name: /^金牌会员/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: /^金牌会员/ })).toContainText('当前会员长期有效');
  await expect(page.getByRole('button', { name: /^白银会员/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: /^钻石会员/ })).toBeEnabled();
});
async function adminAction(page: Page, mobile: boolean, orderNo: string, label: string) {
  if (mobile) {
    await page.getByRole('button', { name: `订单 ${orderNo} 的更多操作`, exact: true }).click();
    await page.getByRole('menuitem', { name: label, exact: true }).click();
  } else await row(page, orderNo).getByRole('button', { name: label, exact: true }).click();
}

test('product exposes unit price, total rights and quota transition; duplicate purchase only writes once', async ({ page }, testInfo) => {
  let pending: Route | undefined;
  const calls = await mockShop(page, async (route, path) => {
    if (path === '/payment/create') { pending = route; return true; }
    return false;
  });
  await page.goto('/user/balance');
  await expect(productCard(page)).toContainText('¥0.29 / 份');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await productCard(page).click();
  await page.getByRole('spinbutton', { name: '购买份数', exact: true }).fill('3');
  await expect(page.getByText('300 位用户', { exact: true })).toBeVisible();
  await expect(page.getByText('120 → 420（已用 40）', { exact: true })).toBeVisible();
  await expect(buy(page)).toHaveText('确认购买 · ¥0.87');
  await testInfo.attach('purchase-summary', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  await buy(page).evaluate(element => { (element as HTMLButtonElement).click(); (element as HTMLButtonElement).click(); });
  await expect.poll(() => calls.filter(call => call.path === '/payment/create').length).toBe(1);
  const request = calls.find(call => call.path === '/payment/create')!;
  expect(request.method).toBe('POST');
  expect(request.url.searchParams.get('productId')).toBe('10');
  expect(request.url.searchParams.get('quantity')).toBe('3');
  expect(request.key).toMatch(/^[a-f0-9]{32}$/);
  await expect(page.getByRole('spinbutton', { name: '购买份数', exact: true })).toBeDisabled();
  await pending!.fulfill({ json: envelope({ order: { ...pendingOrder, orderNo: 'PURCHASE-OK', status: 1 } }) });
  await expect(page.getByText('购买成功，订单 PURCHASE-OK', { exact: true })).toBeVisible();
});

test('rejected purchase preserves selection and retries using the same operation key', async ({ page }) => {
  let attempt = 0;
  const calls = await mockShop(page, async (route, path) => {
    if (path === '/payment/create' && ++attempt === 1) {
      await route.fulfill({ json: { success: false, code: 400, message: '本次购买未完成' } }); return true;
    }
    return false;
  });
  await page.goto('/user/balance');
  await productCard(page).click();
  await buy(page).click();
  await expect(page.getByText('本次购买未完成', { exact: true })).toBeVisible();
  await expect(productCard(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('购买成功', { exact: true })).toHaveCount(0);
  await buy(page).click();
  await expect.poll(() => calls.filter(call => call.path === '/payment/create').length).toBe(2);
  const attempts = calls.filter(call => call.path === '/payment/create');
  expect(attempts[0].key).toBe(attempts[1].key);
  expect(attempts[0].url.search).toBe(attempts[1].url.search);
});

test('insufficient balance pre-fills exact difference, retries a rejected recharge and restores selected product', async ({ page }) => {
  let rechargeAttempt = 0;
  const calls = await mockShop(page, async (route, path) => {
    if (path === '/user/membership/info') { await route.fulfill({ json: envelope({ ...membership, balance: 0 }) }); return true; }
    if (path === '/payment/recharge' && ++rechargeAttempt === 1) {
      await route.fulfill({ json: { success: false, code: 400, message: '充值订单未创建' } }); return true;
    }
    return false;
  });
  await page.goto('/user/balance');
  await productCard(page).click();
  await page.getByRole('button', { name: '充值差额 ¥0.29', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '充值余额', exact: true });
  await expect(dialog.getByRole('spinbutton', { name: '充值金额（元）', exact: true })).toHaveValue('0.29');
  await dialog.getByRole('button', { name: /前往支付/ }).click();
  await expect(page.getByText('充值订单未创建', { exact: true })).toBeVisible();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: /前往支付/ }).click();
  await expect(page).toHaveURL(/\/mock-checkout\?order=CG01$/);
  const attempts = calls.filter(call => call.path === '/payment/recharge');
  expect(attempts).toHaveLength(2);
  expect(attempts[0].url.searchParams.get('amount')).toBe('29');
  expect(attempts[0].key).toBe(attempts[1].key);
  await page.goto('/user/balance');
  await expect(productCard(page)).toHaveAttribute('aria-pressed', 'true');
});

test('unknown balance cannot purchase and ledger pagination fetches the requested server page', async ({ page }) => {
  let fail = false;
  const calls = await mockShop(page, async (route, path) => {
    if (fail && path === '/user/membership/info') {
      await route.fulfill({ status: 503, json: { success: false, message: 'unavailable' } }); return true;
    }
    return false;
  });
  await page.goto('/user/balance');
  await expect(page.getByText('流水第1页', { exact: true })).toBeVisible();
  await page.locator('.ant-pagination-next').click();
  await expect(page.getByText('流水第2页', { exact: true })).toBeVisible();
  expect(calls.filter(call => call.path === '/user/membership/transactions').at(-1)?.url.searchParams.get('page')).toBe('2');
  await productCard(page).click();
  fail = true;
  await page.getByRole('button', { name: /刷新$/ }).click();
  await expect(page.getByText('购买信息加载失败', { exact: true })).toBeVisible();
  await expect(buy(page)).toBeDisabled();
  await expect(productCard(page)).toBeDisabled();
  expect(calls.filter(call => call.path === '/payment/create')).toHaveLength(0);
});

test('pending owner recharge resumes with one encoded POST; unsafe URL preserves order until authoritative state check', async ({ page }) => {
  let pending: Route | undefined;
  const calls = await mockShop(page, async (route, path) => {
    if (path.endsWith('/pay')) { pending = route; return true; }
    return false;
  });
  await page.goto('/user/orders');
  const pay = row(page, pendingOrder.orderNo).getByRole('button', { name: '继续支付', exact: true });
  await pay.evaluate(element => { (element as HTMLButtonElement).click(); (element as HTMLButtonElement).click(); });
  await expect.poll(() => calls.filter(call => call.path.endsWith('/pay')).length).toBe(1);
  const request = calls.find(call => call.path.endsWith('/pay'))!;
  expect(request.path).toBe(`/payment/orders/${encodeURIComponent(pendingOrder.orderNo)}/pay`);
  expect(request.method).toBe('POST');
  await pending!.fulfill({ json: envelope({ payUrl: 'javascript:alert(1)' }) });
  await expect(page.getByText(/支付地址无效/)).toBeVisible();
  await expect(pay).toBeDisabled();
  await expect(row(page, pendingOrder.orderNo)).toBeVisible();
  await page.getByRole('button', { name: '查询订单状态', exact: true }).click();
  await expect(row(page, pendingOrder.orderNo)).toContainText('已支付');
  await expect(pay).toHaveCount(0);
});

test('valid recharge payment navigates to the existing checkout and order pagination is server backed', async ({ page }) => {
  const calls = await mockShop(page);
  await page.goto('/user/orders');
  await expect(row(page, pendingOrder.orderNo)).toBeVisible();
  await page.locator('.ant-pagination-next').click();
  await expect(row(page, 'SECOND-PAGE-04')).toBeVisible();
  expect(calls.filter(call => call.path === '/payment/orders').at(-1)?.url.searchParams.get('page')).toBe('2');
  await row(page, 'SECOND-PAGE-04').getByRole('button', { name: '继续支付', exact: true }).click();
  await expect(page).toHaveURL(/\/mock-checkout\?order=CG01$/);
});

test('admin grant identifies purchaser and requires explicit confirmation with a single pending write', async ({ page, isMobile }) => {
  let pending: Route | undefined;
  const calls = await mockShop(page, async (route, path) => {
    if (path === '/admin/payment/grant') { pending = route; return true; }
    return false;
  });
  await page.goto('/operation/orders');
  await expect(row(page, pendingOrder.orderNo)).toContainText('alice-login');
  await expect(row(page, pendingOrder.orderNo)).toContainText('alice@example.test');
  await adminAction(page, isMobile, pendingOrder.orderNo, '手动发放');
  const dialog = page.getByRole('dialog', { name: '确认手动发放', exact: true });
  await expect(dialog).toContainText(pendingOrder.orderNo);
  await expect(dialog).toContainText('张甲');
  await expect(dialog).toContainText('alice@example.test');
  await expect(dialog).toContainText('¥0.29');
  await expect(dialog).toContainText('增加 ¥0.29 余额');
  expect(calls.filter(call => call.path === '/admin/payment/grant')).toHaveLength(0);
  await dialog.getByRole('button', { name: '确认发放', exact: true }).evaluate(element => { (element as HTMLButtonElement).click(); (element as HTMLButtonElement).click(); });
  await expect.poll(() => calls.filter(call => call.path === '/admin/payment/grant').length).toBe(1);
  expect(calls.find(call => call.path === '/admin/payment/grant')!.url.searchParams.get('orderId')).toBe('1');
  await expect(dialog.getByRole('button', { name: /^取\s*消$/, exact: true })).toBeDisabled();
  await pending!.fulfill({ json: envelope('发放成功') });
  await expect(dialog).toBeHidden();
});

test('admin cannot grant refunded or unidentified orders and pages retrieve real server records', async ({ page, isMobile }) => {
  const calls = await mockShop(page);
  await page.goto('/operation/orders');
  await expect(row(page, 'ORPHAN-03')).toContainText('用户身份不可用');
  if (isMobile) {
    await page.getByRole('button', { name: '订单 ORPHAN-03 的更多操作', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: '手动发放', exact: true })).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '订单 REFUNDED-02 的更多操作', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: '手动发放', exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
  } else {
    await expect(row(page, 'ORPHAN-03').getByRole('button', { name: '手动发放', exact: true })).toBeDisabled();
    await expect(row(page, 'REFUNDED-02').getByRole('button', { name: '手动发放', exact: true })).toHaveCount(0);
  }
  await page.locator('.ant-pagination-next').click();
  await expect(row(page, 'SECOND-PAGE-04')).toBeVisible();
  expect(calls.filter(call => call.path === '/admin/payment/orders').at(-1)?.url.searchParams.get('page')).toBe('2');
  expect(calls.filter(call => call.path === '/admin/payment/grant')).toHaveLength(0);
});

for (const scope of ['user', 'admin'] as const) {
  test(`${scope} order list keeps previous rows on failed paging and size changes request a fresh first page`, async ({ page }) => {
    const endpoint = scope === 'admin' ? '/admin/payment/orders' : '/payment/orders';
    let fail = true;
    const calls = await mockShop(page, async (route, path) => {
      if (path === endpoint && fail) {
        await route.fulfill({ status: 503, json: { success: false, message: 'unavailable' } }); return true;
      }
      return false;
    });
    await page.goto(scope === 'admin' ? '/operation/orders' : '/user/orders');
    await expect(page.getByText('订单列表加载失败', { exact: true })).toBeVisible();
    await expect(page.getByText('订单暂不可用，请重试', { exact: true })).toBeVisible();
    fail = false;
    await page.getByRole('button', { name: '重新加载订单', exact: true }).click();
    await expect(row(page, pendingOrder.orderNo)).toBeVisible();
    fail = true;
    await page.locator('.ant-pagination-next').click();
    await expect(page.getByText('订单列表加载失败', { exact: true })).toBeVisible();
    await expect(row(page, pendingOrder.orderNo)).toBeVisible();
    fail = false;
    await page.getByRole('button', { name: '重新加载订单', exact: true }).click();
    await expect(row(page, 'SECOND-PAGE-04')).toBeVisible();
    await page.getByRole('combobox', { name: '每页订单数', exact: true }).press('ArrowDown');
    await page.locator('.ant-select-item-option').filter({ hasText: /^100 条$/ }).click();
    await expect(row(page, pendingOrder.orderNo)).toBeVisible();
    const latest = calls.filter(call => call.path === endpoint).at(-1)!;
    expect(latest.url.searchParams.get('size')).toBe('100');
    expect(latest.url.searchParams.get('page')).toBe('1');
  });
}

test('uncertain purchase locks the original product and quantity while confirming the same receipt', async ({ page }) => {
  let attempted = false;
  const calls = await mockShop(page, async (route, path) => {
    if (path === '/payment/create' && !attempted) { attempted = true; await route.abort('failed'); return true; }
    return false;
  });
  await page.goto('/user/balance');
  await productCard(page).click();
  await page.getByRole('spinbutton', { name: '购买份数', exact: true }).fill('3');
  await buy(page).click();
  await expect(page.getByText('操作结果尚未确认', { exact: true })).toBeVisible();
  await expect(productCard(page)).toBeDisabled();
  await expect(page.getByRole('spinbutton', { name: '购买份数', exact: true })).toBeDisabled();
  await expect(page.getByRole('radio', { name: '应用额度', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '确认原操作结果', exact: true }).click();
  await expect.poll(() => calls.filter(call => call.path === '/payment/create').length).toBe(2);
  const attempts = calls.filter(call => call.path === '/payment/create');
  expect(attempts[0].key).toBe(attempts[1].key);
  expect(attempts[0].url.search).toBe(attempts[1].url.search);
  expect(attempts[1].url.searchParams.get('quantity')).toBe('3');
  await expect(page.getByText('购买成功，订单 PURCHASE-OK', { exact: true })).toBeVisible();
});
