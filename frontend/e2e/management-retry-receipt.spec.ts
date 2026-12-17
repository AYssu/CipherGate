import { expect, test, type Page, type Route } from '@playwright/test';
const ok = (data: unknown) => ({ success: true, code: 200, data });
const customer = { id: 1, appId: 40, appName: '应用甲', username: 'customer1', email: 'customer@example.test', loginCount: 0, memberActive: true, memberExpiresAt: '2027-12-16T00:00:00' };
const member = { id: 1, userId: 7, levelId: 1, balance: 10000, appUsed: 0, licenseUsed: 0, userRegisterUsed: 0, trafficUsed: 0, extraAppQuota: 0, extraLicenseQuota: 0, extraUserRegisterQuota: 0, extraTrafficQuota: 0 };
const product = { id: 10, productCode: 'USERS_100', productName: '用户扩容包', productType: 'USER_REGISTER_QUOTA', quotaValue: 100, price: 29, status: 1 };
type Write = { path: string; key?: string; body: unknown };
async function setup(page: Page, actor: { id: number }, handle?: (route: Route, path: string) => Promise<boolean>) {
  const writes: Write[] = [];
  await page.context().route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname.slice(4);
    if (path === '/csrf') { await route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'receipt-csrf' } }); return; }
    if (request.method() === 'POST') writes.push({ path, key: request.headers()['idempotency-key'], body: request.postData() ? request.postDataJSON() : null });
    if (handle && await handle(route, path)) return;
    let data: unknown = [];
    if (path === '/user/info') data = { id: actor.id, login: `owner-${actor.id}`, emailBindingRequired: false, roles: [{ roleCode: 'SUPER_ADMIN' }], menus: [] };
    if (path.includes('/unread/count')) data = { total: 0, showBadge: false };
    if (path === '/applications') data = { records: [{ id: 40, appName: '应用甲', ownerId: actor.id }], total: 1, current: 1, size: 100 };
    if (path === '/app-users') data = { records: [customer], total: 1, current: 1, size: 10 };
    if (path === '/app-users/1/extend-member-duration') data = customer;
    if (path === '/licenses') data = request.method() === 'GET' ? { records: [], total: 0, current: 1, size: 10 } : { keyCode: 'GENERATED12345678' };
    if (path === '/user/membership/info') data = { ...member, userId: actor.id };
    if (path === '/quota-products/public') data = [product];
    if (path === '/membership/levels/public') data = [{ id: 1, levelName: '基础会员', level: 1, appQuota: 10, userRegisterQuota: 100, licenseQuota: 100, trafficQuota: 1024 }];
    if (path === '/user/membership/transactions') data = { records: [], total: 0, current: 1, size: 15 };
    if (path === '/payment/create') data = { order: { orderNo: 'ORIGINAL-PURCHASE', status: 1 } };
    await route.fulfill({ json: ok(data) });
  }); return writes;
}
const save = (page: Page) => page.getByRole('button', { name: /确\s*定$/, exact: true }).last();
async function extend(page: Page) {
  await page.getByRole('button', { name: 'customer1 的更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: /延长会员$/ }).click();
  await expect(page.getByRole('checkbox', { name: '邮件通知用户', exact: true })).toBeVisible();
}
async function generate(page: Page) {
  await page.getByRole('button', { name: /生成卡密/ }).click();
  await page.getByRole('menuitem', { name: /创建单张/ }).click();
  // A saved preset places a selected-value span over the readonly combobox input.
  // Click the visible Select control, as a user would, rather than that covered input.
  await page.locator('.ant-select').filter({ has: page.getByLabel('所属应用', { exact: true }) }).click();
  await page.locator('.ant-select-item-option-content').filter({ hasText: /^应用甲$/ }).click();
  await page.locator('.ant-select').filter({ has: page.getByLabel('卡密类型', { exact: true }) }).click();
  await page.locator('.ant-select-item-option-content').filter({ hasText: /^天卡$/ }).click();
  await page.getByLabel('倍数', { exact: true }).fill('1');
}
const receipts = (page: Page) => page.evaluate(() => Object.entries(sessionStorage).filter(([key]) => key.startsWith('ciphergate-operation-receipt:')));
async function awaitFailure(page: Page) {
  await expect(save(page)).toBeEnabled();
  await expect(page.getByText(/连接中断|连接失败|网络|超时|请求失败/).first()).toBeVisible();
}
for (const kind of ['extension', 'generation'] as const) test(`${kind} reuses timeout receipt across retry and reload; confirmed response permits a new operation`, async ({ page }) => {
  let attempts = 0;
  const writes = await setup(page, { id: 7 }, async (route, path) => {
    if (route.request().method() === 'POST' && (path === '/app-users/1/extend-member-duration' || path === '/licenses') && ++attempts <= 2) { await route.abort('timedout'); return true; }
    return false;
  });
  await page.goto(kind === 'extension' ? '/applications/users' : '/applications/licenses');
  if (kind === 'extension') await extend(page); else await generate(page);
  await save(page).click(); await expect.poll(() => writes.length).toBe(1); await awaitFailure(page);
  expect(writes[0].key).toMatch(/^[a-f0-9]{32}$/);
  const stored = await receipts(page); expect(stored).toHaveLength(1);
  expect(JSON.stringify(stored)).not.toContain('customer@example.test'); expect(JSON.stringify(stored)).not.toContain('customer1');
  await save(page).click(); await expect.poll(() => writes.length).toBe(2); await awaitFailure(page); expect(writes[1]).toEqual(writes[0]);
  await page.reload(); if (kind === 'extension') await extend(page); else await generate(page);
  await save(page).click(); await expect.poll(() => writes.length).toBe(3); expect(writes[2]).toEqual(writes[0]);
  await expect.poll(() => receipts(page)).toHaveLength(0);
  if (kind === 'generation') {
    await expect(page.getByRole('dialog', { name: '已生成卡密', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Close', exact: true }).last().click();
  }
  if (kind === 'extension') await extend(page); else await generate(page);
  await save(page).click(); await expect.poll(() => writes.length).toBe(4);
  expect(writes[3].key).not.toBe(writes[0].key); expect(writes[3].body).toEqual(writes[0].body);
});

test('a different signed-in actor cannot reuse another user-extension receipt', async ({ page }) => {
  const actor = { id: 7 };
  const writes = await setup(page, actor, async (route, path) => {
    if (path === '/app-users/1/extend-member-duration') { await route.abort('timedout'); return true; } return false;
  });
  await page.goto('/applications/users'); await extend(page); await save(page).click();
  await expect.poll(() => writes.length).toBe(1); await awaitFailure(page);
  actor.id = 8; await page.reload(); await extend(page); await save(page).click(); await expect.poll(() => writes.length).toBe(2);
  expect(writes[1].key).toMatch(/^[a-f0-9]{32}$/); expect(writes[1].key).not.toBe(writes[0].key); expect(writes[1].body).toEqual(writes[0].body);
});

test('definitive rejected mutation clears its receipt so a new attempt receives a new key', async ({ page }) => {
  const writes = await setup(page, { id: 7 }, async (route, path) => {
    if (path === '/app-users/1/extend-member-duration') { await route.fulfill({ status: 400, json: { success: false, code: 400, message: '本次加时已拒绝' } }); return true; } return false;
  });
  await page.goto('/applications/users'); await extend(page); await save(page).click();
  await expect(page.getByText('本次加时已拒绝', { exact: true }).first()).toBeVisible(); await expect(save(page)).toBeEnabled();
  await expect.poll(() => receipts(page)).toHaveLength(0); await save(page).click(); await expect.poll(() => writes.length).toBe(2);
  expect(writes[1].key).not.toBe(writes[0].key);
});

test('HTTP 408 preserves the original receipt for retry after a proxy timeout', async ({ page }) => {
  let attempts = 0;
  const writes = await setup(page, { id: 7 }, async (route, path) => {
    if (path === '/app-users/1/extend-member-duration' && ++attempts === 1) {
      await route.fulfill({ status: 408, contentType: 'text/html', body: '<h1>Request Timeout</h1>' }); return true;
    }
    return false;
  });
  await page.goto('/applications/users'); await extend(page); await save(page).click();
  await expect.poll(() => writes.length).toBe(1); await awaitFailure(page);
  await expect.poll(() => receipts(page)).toHaveLength(1);
  await save(page).click(); await expect.poll(() => writes.length).toBe(2);
  expect(writes[1]).toEqual(writes[0]);
  await expect.poll(() => receipts(page)).toHaveLength(0);
});

test('financial purchase restores its receipt and confirms the original request even when refreshed balance is zero', async ({ page }) => {
  let attempts = 0;
  const writes = await setup(page, { id: 7 }, async (route, path) => {
    if (path === '/payment/create' && ++attempts === 1) { await route.abort('timedout'); return true; }
    if (path === '/user/membership/info' && attempts >= 1) {
      await route.fulfill({ json: ok({ ...member, balance: 0 }) }); return true;
    }
    return false;
  });
  await page.goto('/user/balance'); await page.getByRole('button', { name: /^用户扩容包/ }).click();
  await page.getByRole('button', { name: /^确认购买/ }).click();
  await expect(page.getByText('操作结果尚未确认', { exact: true })).toBeVisible(); expect(writes).toHaveLength(1);
  const pending = await page.evaluate(() => JSON.parse(sessionStorage.getItem('ciphergate-pending-financial-operation') || 'null'));
  expect(pending).toMatchObject({ userId: 7, kind: 'purchase', productId: 10, quantity: 1, key: writes[0].key });
  await page.reload(); await expect(page.getByText('操作结果尚未确认', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '¥0.00', exact: true })).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: '购买份数', exact: true })).toBeDisabled(); expect(writes).toHaveLength(1);
  await page.getByRole('button', { name: '确认原操作结果', exact: true }).click();
  await expect.poll(() => writes.length).toBe(2); expect(writes[1]).toEqual(writes[0]);
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('ciphergate-pending-financial-operation'))).toBeNull();
});

test('a delisted product cannot erase a pending purchase and its original receipt remains confirmable', async ({ page }) => {
  let attempts = 0;
  const writes = await setup(page, { id: 7 }, async (route, path) => {
    if (path === '/payment/create' && ++attempts === 1) { await route.abort('timedout'); return true; }
    if (path === '/quota-products/public' && attempts > 0) { await route.fulfill({ json: ok([]) }); return true; }
    return false;
  });
  await page.goto('/user/balance');
  await page.getByRole('button', { name: /^用户扩容包/ }).click();
  await page.getByRole('button', { name: /确认购买/ }).click();
  await expect(page.getByText('操作结果尚未确认', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('操作结果尚未确认', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /^用户扩容包/ })).toHaveCount(0);
  await page.getByRole('button', { name: '确认原操作结果', exact: true }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1]).toEqual(writes[0]);
  await expect(page.getByText('购买成功，订单 ORIGINAL-PURCHASE', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('ciphergate-pending-financial-operation'))).toBeNull();
});
