import { expect, test, type Page } from '@playwright/test';

const envelope = (data: unknown) => ({ success: true, code: 200, data });
const customer = { id: 1, appId: 40, appName: '应用甲', username: 'customer1', email: 'customer@example.test',
  loginCount: 0, memberActive: true, memberExpiresAt: '2027-12-16T00:00:00' };
type Write = { path: string; body: Record<string, unknown> };

async function managementApi(page: Page) {
  const writes: Write[] = [];
  await page.context().route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname.slice(4);
    if (path === '/csrf') {
      await route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'notification-test-csrf' } });
      return;
    }
    let data: unknown = [];
    if (path === '/user/info') data = { id: 7, login: 'owner', name: 'Owner', emailBindingRequired: false,
      roles: [{ roleCode: 'SUPER_ADMIN' }], menus: [] };
    if (path.includes('/unread/count')) data = { total: 0, showBadge: false };
    if (path === '/applications') data = { records: [{ id: 40, appName: '应用甲' }], total: 1, current: 1, size: 10 };
    if (path === '/app-users') data = { records: [customer], total: 1, current: 1, size: 10 };
    if (path.startsWith('/app-users/') && ['POST', 'PUT'].includes(route.request().method())) {
      writes.push({ path, body: route.request().postDataJSON() });
      data = path.startsWith('/app-users/1/') ? customer : { successCount: 1, failCount: 0, failures: [] };
    }
    await route.fulfill({ json: envelope(data) });
  });
  await page.goto('/applications/users');
  await expect(page.getByText('customer1', { exact: true })).toBeVisible();
  return writes;
}

const notification = (page: Page) => page.getByRole('checkbox', { name: '邮件通知用户', exact: true });
async function userAction(page: Page, name: string) {
  await page.getByRole('button', { name: 'customer1 的更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: new RegExp(`${name}$`) }).click();
  await expect(notification(page)).toBeVisible();
}
async function batchAction(page: Page, name: string) {
  await page.getByLabel('全选本页', { exact: true }).check();
  await page.getByRole('button', { name: /批量操作/ }).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
  await expect(notification(page)).toBeVisible();
}
async function dismiss(page: Page) {
  await page.getByRole('button', { name: /取\s*消/, exact: true }).click();
  await expect(notification(page)).toBeHidden();
}

test('single membership extension opts out by default, sends opt-in and resets on reopening', async ({ page }) => {
  const writes = await managementApi(page);
  await userAction(page, '延长会员');
  await expect(notification(page)).not.toBeChecked();
  await page.getByRole('button', { name: /确\s*定/, exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toEqual({ path: '/app-users/1/extend-member-duration', body: { unit: 'DAY', amount: 30, notifyEmail: false } });
  await expect(notification(page)).toBeHidden();
  await userAction(page, '延长会员');
  await notification(page).check();
  await page.getByRole('button', { name: /确\s*定/, exact: true }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1].body.notifyEmail).toBe(true);
  await expect(notification(page)).toBeHidden();
  await userAction(page, '延长会员');
  await expect(notification(page)).not.toBeChecked();
  await dismiss(page);
});

test('selected-user bulk add and deduct submit email choice and reset the next form', async ({ page }) => {
  const writes = await managementApi(page);
  for (const [action, submit, endpoint, amount] of [
    ['批量加时', '确定加时', 'batch-extend-member-duration', 30],
    ['批量扣时', '确定扣时', 'batch-subtract-member-duration', 1],
  ] as const) {
    await batchAction(page, action);
    await expect(notification(page)).not.toBeChecked();
    await notification(page).check();
    const count = writes.length;
    await page.getByRole('button', { name: submit, exact: true }).click();
    await expect.poll(() => writes.length).toBe(count + 1);
    expect(writes.at(-1)).toEqual({ path: `/app-users/${endpoint}`, body: { ids: [1], unit: 'DAY', amount, notifyEmail: true } });
    await expect(notification(page)).toBeHidden();
    await batchAction(page, action);
    await expect(notification(page)).not.toBeChecked();
    await dismiss(page);
  }
});

test('password reset and setting or clearing membership expiry carry the selected notification flag', async ({ page }) => {
  const writes = await managementApi(page);
  await userAction(page, '重置密码');
  await expect(notification(page)).not.toBeChecked();
  await page.getByPlaceholder('输入新密码', { exact: true }).fill('new-test-password');
  await page.getByPlaceholder('再次输入新密码', { exact: true }).fill('new-test-password');
  await notification(page).check();
  await page.getByRole('button', { name: /确\s*定/, exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toEqual({ path: '/app-users/1/reset-password', body: { newPassword: 'new-test-password', notifyEmail: true } });
  await expect(notification(page)).toBeHidden();
  await userAction(page, '重置密码');
  await expect(notification(page)).not.toBeChecked();
  await dismiss(page);

  await userAction(page, '设置会员到期');
  await expect(notification(page)).not.toBeChecked();
  await page.getByRole('textbox', { name: '到期时间', exact: true }).click();
  const calendar = page.locator('.ant-picker-dropdown:visible');
  await expect(calendar.locator('.ant-picker-year-btn')).toHaveText('2027年');
  await expect(calendar.locator('.ant-picker-month-btn')).toHaveText('12月');
  await calendar.getByRole('button', { name: /^确\s*定$/ }).click();
  await notification(page).check();
  await page.getByRole('button', { name: /保\s*存/, exact: true }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1]).toEqual({ path: '/app-users/1/member-expires', body: { memberExpiresAt: customer.memberExpiresAt, notifyEmail: true } });
  await expect(notification(page)).toBeHidden();
  await userAction(page, '设置会员到期');
  await expect(notification(page)).not.toBeChecked();
  await notification(page).check();
  await page.getByRole('button', { name: '清空会员', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: '清空会员', exact: true });
  await expect(confirmation.getByRole('button', { name: /^取\s*消$/ })).toBeVisible();
  await confirmation.getByRole('button', { name: /^确\s*定$/ }).click();
  await expect.poll(() => writes.length).toBe(3);
  expect(writes[2]).toEqual({ path: '/app-users/1/member-expires', body: { memberExpiresAt: null, notifyEmail: true } });
  await expect(notification(page)).toBeHidden();
});

test('application-wide active member add and deduct preserve the application and notification selection', async ({ page, isMobile }) => {
  const writes = await managementApi(page);
  for (const [action, endpoint, amount] of [
    ['未到期批量加时（按应用）', 'extend-not-expired-in-app', 30],
    ['未到期批量扣时（按应用）', 'subtract-not-expired-in-app', 1],
  ] as const) {
    await page.getByRole('button', { name: '按应用调整会员时长', exact: true }).click();
    await page.getByRole('menuitem', { name: action, exact: true }).click();
    await expect(notification(page)).not.toBeChecked();
    const form = isMobile
      ? page.locator('form:visible').filter({ has: notification(page) })
      : page.getByRole('dialog', { name: action, exact: true });
    // Ant Design preserves hidden forms whose label IDs may overlap after switching actions.
    await form.getByRole('combobox').first().click();
    await page.locator('.ant-select-item-option[title="应用甲"]').click();
    await notification(page).check();
    const count = writes.length;
    await page.getByRole('button', { name: /确\s*定/, exact: true }).click();
    await expect.poll(() => writes.length).toBe(count + 1);
    expect(writes.at(-1)).toEqual({ path: `/app-users/${endpoint}`, body: { appId: 40, unit: 'DAY', amount, notifyEmail: true } });
    await expect(notification(page)).toBeHidden();
  }
});
