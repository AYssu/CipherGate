import { expect, test, type Page, type Route } from '@playwright/test';

const envelope = (data: unknown) => ({ success: true, code: 200, data });
const orderNo = 'PORTAL ORDER 01';
const paymentPath = `/api/portal/payment/orders/${encodeURIComponent(orderNo)}/pay`;
const pendingOrder = () => ({ id: 1, orderNo, planName: '月会员方案', amountFen: 2900, status: 0,
  createdAt: new Date(Date.now() - 60_000).toISOString(), paidAt: null });
type Write = { path: string; method: string };
async function mockPortal(page: Page, handle?: (route: Route, path: string) => Promise<boolean>) {
  const writes: Write[] = [];
  await page.addInitScript(() => localStorage.setItem('portal_token', 'portal-resume-test'));
  await page.context().route('**/mock-portal-checkout**', route => route.fulfill({ contentType: 'text/html', body: '<h1>门户测试收银台</h1>' }));
  await page.context().route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === 'POST') writes.push({ path, method: request.method() });
    if (handle && await handle(route, path)) return;
    let data: unknown = [];
    if (path === '/api/portal/settings/profile') data = { username: '测试用户', email: 'customer@example.test' };
    if (path === '/api/portal/payment/orders') data = [pendingOrder()];
    if (path.endsWith('/pay')) data = { payUrl: `${new URL(request.url()).origin}/mock-portal-checkout?order=original` };
    await route.fulfill({ json: envelope(data) });
  });
  return writes;
}
const continueButton = (page: Page) => page.getByRole('button', { name: /继续支付/ });

test('portal resumes exactly one original order, locks pending controls and navigates to the existing checkout', async ({ page }) => {
  let pending: Route | undefined;
  const writes = await mockPortal(page, async (route, path) => {
    if (path === paymentPath) { pending = route; return true; }
    return false;
  });
  await page.goto('/portal/orders');
  await expect(page.getByText(orderNo, { exact: true })).toBeVisible();
  await expect(page.getByText('¥29.00', { exact: true })).toBeVisible();
  await continueButton(page).evaluate(button => { (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click(); });
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toEqual({ path: paymentPath, method: 'POST' });
  await expect(continueButton(page)).toBeDisabled();
  await expect(page.getByRole('button', { name: '刷新订单', exact: true })).toBeDisabled();
  await pending!.fulfill({ json: envelope({ payUrl: 'http://127.0.0.1:5187/mock-portal-checkout?order=original' }) });
  await expect(page).toHaveURL(/\/mock-portal-checkout\?order=original$/);
  expect(writes.some(write => write.path.endsWith('/payment/create'))).toBe(false);
});

test('failed resume preserves original order and requires a successful state refresh before retry', async ({ page }) => {
  let resumeAttempts = 0;
  let failRefresh = false;
  const writes = await mockPortal(page, async (route, path) => {
    if (path === paymentPath && ++resumeAttempts === 1) {
      await route.fulfill({ status: 503, json: { success: false, message: 'unavailable' } }); return true;
    }
    if (path === '/api/portal/payment/orders' && failRefresh) {
      await route.fulfill({ status: 503, json: { success: false, message: 'unavailable' } }); return true;
    }
    return false;
  });
  await page.goto('/portal/orders');
  await continueButton(page).click();
  await expect(page.getByText('付款结果需核对', { exact: true })).toBeVisible();
  await expect(page.getByText(orderNo, { exact: true })).toBeVisible();
  await expect(continueButton(page)).toBeDisabled();
  await expect(page.getByText('支付成功', { exact: true })).toHaveCount(0);
  failRefresh = true;
  await page.getByRole('button', { name: '查询订单状态', exact: true }).click();
  await expect(page.getByText('订单加载失败', { exact: true })).toBeVisible();
  await expect(page.getByText(orderNo, { exact: true })).toBeVisible();
  await expect(continueButton(page)).toBeDisabled();
  failRefresh = false;
  await page.getByRole('button', { name: '查询订单状态', exact: true }).click();
  await expect(continueButton(page)).toBeEnabled();
  await continueButton(page).click();
  await expect(page).toHaveURL(/\/mock-portal-checkout\?order=original$/);
  expect(writes).toEqual([{ path: paymentPath, method: 'POST' }, { path: paymentPath, method: 'POST' }]);
});

test('expired and nonpending portal orders expose no continue payment action', async ({ page }) => {
  const writes = await mockPortal(page, async (route, path) => {
    if (path === '/api/portal/payment/orders') {
      await route.fulfill({ json: envelope([
        { ...pendingOrder(), createdAt: new Date(Date.now() - 30 * 60_000).toISOString() },
        { ...pendingOrder(), id: 2, orderNo: 'PAID-ORDER', status: 1 },
        { ...pendingOrder(), id: 3, orderNo: 'CLOSED-ORDER', status: 2 },
      ]) }); return true;
    }
    return false;
  });
  await page.goto('/portal/orders');
  await expect(page.getByText('已超过付款时限，请刷新订单状态', { exact: true })).toBeVisible();
  await expect(page.getByText('PAID-ORDER', { exact: true })).toBeVisible();
  await expect(continueButton(page)).toHaveCount(0);
  expect(writes).toHaveLength(0);
});

for (const payUrl of ['javascript:alert(1)', 'https://alice:secret@payment.example.test/checkout']) {
  test(`unsafe checkout URL is rejected without redirect: ${payUrl.split(':')[0]}`, async ({ page }) => {
    await mockPortal(page, async (route, path) => {
      if (path === paymentPath) { await route.fulfill({ json: envelope({ payUrl }) }); return true; }
      return false;
    });
    await page.goto('/portal/orders');
    await continueButton(page).click();
    await expect(page.getByText('付款结果需核对', { exact: true })).toBeVisible();
    await expect(page.getByText(/支付地址无效，请联系管理员/)).toBeVisible();
    await expect(page).toHaveURL(/\/portal\/orders$/);
    await expect(page.getByText(orderNo, { exact: true })).toBeVisible();
    await expect(continueButton(page)).toBeDisabled();
  });
}

test('server order state overrides the returned URL or stale pending display', async ({ page }) => {
  let paid = false;
  const writes = await mockPortal(page, async (route, path) => {
    if (path === paymentPath) {
      paid = true;
      await route.fulfill({ json: { success: false, code: 400, message: '订单状态已变化，请刷新订单记录' } }); return true;
    }
    if (path === '/api/portal/payment/orders' && paid) {
      await route.fulfill({ json: envelope([{ ...pendingOrder(), status: 1, paidAt: new Date().toISOString() }]) }); return true;
    }
    return false;
  });
  await page.goto('/portal/orders?trade_status=TRADE_SUCCESS&out_trade_no=forged');
  await expect(page.getByText('已返回订单页面', { exact: true })).toBeVisible();
  await expect(page.getByText('支付成功', { exact: true })).toHaveCount(0);
  await continueButton(page).click();
  await expect(page.getByText('付款结果需核对', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '查询订单状态', exact: true }).click();
  await expect(page.getByText('已支付', { exact: true })).toBeVisible();
  await expect(continueButton(page)).toHaveCount(0);
  expect(writes).toHaveLength(1);
});
