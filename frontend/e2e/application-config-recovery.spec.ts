import { expect, test, type Page, type Route } from '@playwright/test';

const ok = (data: unknown) => ({ success: true, code: 200, data });
type Write = { path: string; method: string; body: unknown };
const apps = [101, 102].map((id, i) => ({ id, appName: i ? '应用乙' : '应用甲', ownerId: 7, status: 1, businessModel: 'APP_USER', currentVersion: '1.0.0', encryptionPlugin: 'aes-default', portalPaymentEnabled: false }));
const payment = (id: number) => ({ epayUrl: `https://pay-${id}.example.test`, epayPid: `merchant-${id}`, epayKey: `key-${id}` });
async function setup(page: Page, handle?: (route: Route, path: string) => Promise<boolean>) {
  const writes: Write[] = [];
  await page.context().route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname.replace(/^\/api/, '');
    if (path === '/csrf') { await route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'application-csrf' } }); return; }
    if (handle && await handle(route, path)) return;
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())) {
      writes.push({ path, method: request.method(), body: request.postData() ? request.postDataJSON() : null });
      await route.fulfill({ json: ok(null) }); return;
    }
    let data: unknown = [];
    if (path === '/user/info') data = { id: 7, name: 'Owner', login: 'owner', emailBindingRequired: false, roles: [{ roleCode: 'SUPER_ADMIN' }], menus: [] };
    if (path.includes('/unread/count')) data = { total: 0, showBadge: false };
    if (path === '/applications') data = { records: apps, total: 2, current: 1, size: 10 };
    if (path.endsWith('/epay-config')) data = payment(path.includes('/101/') ? 101 : 102);
    if (path.endsWith('/encryption-config')) data = { identity: path.includes('/101/') ? 'alpha' : 'beta' };
    if (path === '/applications/encryption-plugins') data = [{ pluginId: 'aes-default', pluginName: 'AES', keys: ['identity'], template: { identity: 'default' } }];
    if (path.endsWith('/agents')) data = [{ id: 501, appId: 101, agentCode: '现有代理', userId: 9, enabled: true, scopeMode: 'OWN_ONLY', permissions: ['LICENSE_LIST'], quotas: { DAY: 5 } }];
    await route.fulfill({ json: ok(data) });
  });
  await page.goto('/applications/list');
  await expect(page.getByRole('button', { name: '应用甲 更多操作', exact: true })).toBeVisible();
  return writes;
}
async function openAction(page: Page, action: string, app = '应用甲') {
  await page.getByRole('button', { name: `${app} 更多操作`, exact: true }).click();
  await page.getByRole('menuitem', { name: new RegExp(action) }).click();
}
async function closeEditor(page: Page, mobile: boolean) {
  await page.getByRole('button', { name: mobile ? /^(?:关\s*闭|取\s*消)$/ : '关闭弹窗', exact: true }).last().click();
}
const confirm = (page: Page) => page.getByRole('button', { name: /^(?:确\s*定|保\s*存|保存配置)$/, exact: true }).last();
async function doubleClick(button: ReturnType<Page['getByRole']>) {
  await button.evaluate(node => { (node as HTMLButtonElement).click(); (node as HTMLButtonElement).click(); });
}

test('payment failed read blocks saving; retry and failed write preserve draft with duplicate-save lock', async ({ page, isMobile }) => {
  let fail = true, saves = 0, pending: Route | undefined;
  const writes = await setup(page, async (route, path) => {
    if (path === '/applications/101/epay-config' && route.request().method() === 'GET' && fail) {
      await route.fulfill({ status: 503, json: { success: false, message: '支付配置暂不可用' } }); return true;
    }
    if (path === '/applications/101/epay-config' && route.request().method() === 'POST') { saves++; pending = route; return true; }
    return false;
  });
  await openAction(page, '支付配置');
  await expect(page.getByRole('button', { name: '重新加载', exact: true })).toBeVisible();
  await expect(page.getByPlaceholder('商户ID', { exact: true })).toHaveCount(0);
  if (isMobile) await expect(confirm(page)).toBeDisabled();
  expect(writes).toEqual([]); expect(saves).toBe(0);
  fail = false; await page.getByRole('button', { name: '重新加载', exact: true }).click();
  const merchant = page.getByPlaceholder('商户ID', { exact: true });
  await expect(merchant).toHaveValue('merchant-101'); await merchant.fill('edited-merchant');
  await doubleClick(page.getByRole('button', { name: '保存配置', exact: true }));
  await expect.poll(() => pending?.request().postDataJSON()).toEqual({ ...payment(101), epayPid: 'edited-merchant' });
  expect(saves).toBe(1); await expect(merchant).toBeDisabled();
  await pending!.fulfill({ status: 503, json: { success: false, message: '保存失败' } });
  await expect(merchant).toBeEnabled(); await expect(merchant).toHaveValue('edited-merchant');
  await expect(page.getByRole('button', { name: '保存配置', exact: true })).toBeEnabled();
});

test('late payment response cannot overwrite or save into another application', async ({ page, isMobile }) => {
  let stale: Route | undefined;
  const writes = await setup(page, async (route, path) => {
    if (path === '/applications/101/epay-config' && route.request().method() === 'GET') { stale = route; return true; }
    return false;
  });
  await openAction(page, '支付配置'); await expect.poll(() => Boolean(stale)).toBe(true);
  await closeEditor(page, isMobile); await openAction(page, '支付配置', '应用乙');
  const merchant = page.getByPlaceholder('商户ID', { exact: true });
  await expect(merchant).toHaveValue('merchant-102');
  const response = page.waitForResponse(result => result.url().endsWith('/applications/101/epay-config'));
  await stale!.fulfill({ json: ok(payment(101)) }); await response;
  await expect(merchant).toHaveValue('merchant-102');
  await page.getByRole('button', { name: '保存配置', exact: true }).click();
  await expect.poll(() => writes).toEqual([{ path: '/applications/102/epay-config', method: 'POST', body: payment(102) }]);
});

test('encryption failed read prevents saving; failed atomic patch retains draft and blocks duplicates', async ({ page }) => {
  let fail = true, pending: Route | undefined, saves = 0;
  const writes = await setup(page, async (route, path) => {
    if (path === '/applications/101/encryption-config' && fail) {
      await route.fulfill({ status: 503, json: { success: false, message: '加密配置暂不可用' } }); return true;
    }
    if (path === '/applications/101' && route.request().method() === 'PUT') { saves++; pending = route; return true; }
    return false;
  });
  await openAction(page, '加密配置');
  await expect(page.getByRole('button', { name: '重新加载', exact: true })).toBeVisible();
  await expect(confirm(page)).toBeDisabled(); expect(writes).toEqual([]);
  fail = false; await page.getByRole('button', { name: '重新加载', exact: true }).click();
  const editor = page.locator('.cm-content');
  await expect(editor).toContainText('alpha'); await editor.fill('{"identity":"edited-alpha"}');
  await expect(confirm(page)).toBeEnabled(); await doubleClick(confirm(page));
  await expect.poll(() => pending?.request().postDataJSON()).toEqual({ encryptionConfig: { identity: 'edited-alpha' }, encryptionPlugin: 'aes-default' });
  expect(saves).toBe(1); expect(writes).toEqual([]);
  await pending!.fulfill({ status: 503, json: { success: false, message: '保存失败' } });
  await expect(confirm(page)).toBeEnabled(); await expect(editor).toContainText('edited-alpha');
});

test('late encryption response cannot overwrite another application configuration', async ({ page, isMobile }) => {
  let stale: Route | undefined;
  const writes = await setup(page, async (route, path) => {
    if (path === '/applications/101/encryption-config') { stale = route; return true; }
    return false;
  });
  await openAction(page, '加密配置'); await expect.poll(() => Boolean(stale)).toBe(true);
  await expect(confirm(page)).toBeDisabled(); await closeEditor(page, isMobile);
  await openAction(page, '加密配置', '应用乙'); const editor = page.locator('.cm-content');
  await expect(editor).toContainText('beta');
  const response = page.waitForResponse(result => result.url().endsWith('/applications/101/encryption-config'));
  await stale!.fulfill({ json: ok({ identity: 'alpha' }) }); await response;
  await expect(editor).toContainText('beta'); await confirm(page).click();
  await expect.poll(() => writes).toEqual([{ path: '/applications/102', method: 'PUT', body: { encryptionConfig: { identity: 'beta' }, encryptionPlugin: 'aes-default' } }]);
});

test('agent quota rows validate required values and duplicate type; atomic save includes permissions and quotas', async ({ page }) => {
  let pending: Route | undefined, saves = 0;
  const writes = await setup(page, async (route, path) => {
    if (path === '/applications/101/agents/501' && route.request().method() === 'PUT') { saves++; pending = route; return true; }
    return false;
  });
  await openAction(page, '代理与额度');
  await page.locator('tr, .cg-agent-mobile-row').filter({ has: page.getByText('现有代理', { exact: true }) }).getByRole('button', { name: '编辑配置', exact: true }).click();
  // Ant's departing loading icon can remain in the accessible name after validation.
  const save = page.getByRole('button', { name: /(?:保\s*存|保存修改)$/, exact: true }), amount = page.getByRole('spinbutton', { name: /总额度$/ }).first();
  await amount.fill(''); await save.click();
  await expect(page.getByText('请输入总额度', { exact: true })).toBeVisible(); expect(saves).toBe(0); expect(writes).toEqual([]);
  await amount.fill('12'); await page.getByRole('button', { name: /添加卡密额度/ }).click();
  await page.getByRole('combobox').last().click(); await page.locator('.ant-select-item-option-content').filter({ hasText: /^天卡$/ }).click();
  await save.click(); await expect(page.getByText('同一种卡密只能设置一条额度', { exact: true })).toBeVisible();
  expect(saves).toBe(0); expect(writes).toEqual([]);
  await page.getByRole('button', { name: '移除第 2 项额度', exact: true }).click();
  await page.getByLabel('代理权限', { exact: true }).click(); await page.locator('.ant-select-item-option-content').filter({ hasText: /^卡密修改$/ }).click(); await page.keyboard.press('Escape');
  await doubleClick(save); await expect.poll(() => Boolean(pending)).toBe(true); expect(saves).toBe(1);
  expect(pending!.request().postDataJSON()).toMatchObject({ agentCode: '现有代理', userId: 9, permissions: ['LICENSE_LIST', 'LICENSE_UPDATE'], quotas: { DAY: 12 } });
  expect(writes).toEqual([]); await expect(save).toBeDisabled();
  await pending!.fulfill({ json: ok({ id: 501 }) }); await expect(save).toHaveCount(0);
});
