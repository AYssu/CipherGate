import { expect, test, type Page, type Route } from '@playwright/test';

const envelope = (data: unknown) => ({ success: true, code: 200, data });
const plugins = [
  { id: 11, pluginId: 'alpha', pluginName: '插件甲', pluginVersion: '1.0.0', status: 0 },
  { id: 12, pluginId: 'beta', pluginName: '插件乙', pluginVersion: '1.0.0', status: 0 },
];
type Write = { path: string; body: unknown };

async function setup(page: Page, kind: 'plain' | 'function', handle?: (route: Route, path: string) => Promise<boolean>) {
  const writes: Write[] = [];
  await page.context().route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api/, '');
    if (path === '/csrf') {
      await route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'plugin-csrf' } }); return;
    }
    if (handle && await handle(route, path)) return;
    if (['PUT', 'POST', 'DELETE'].includes(route.request().method())) {
      writes.push({ path, body: route.request().postData() ? route.request().postDataJSON() : null });
      await route.fulfill({ json: envelope(null) }); return;
    }
    let data: unknown = [];
    if (path === '/user/info') data = { id: 7, name: 'Owner', login: 'owner', emailBindingRequired: false,
      roles: [{ roleCode: 'SUPER_ADMIN' }], menus: [] };
    if (path.includes('/unread/count')) data = { total: 0, showBadge: false };
    if (path === '/plugins' || path === '/function-plugins') data = plugins;
    if (path.endsWith('/config-schema')) data = { configSchema: '{}', configDefaults: '{}' };
    if (path.endsWith('/config')) data = { configValues: JSON.stringify({ identity: path.includes('/11/') ? 'alpha' : 'beta' }) };
    if (path === '/applications') data = { records: [{ id: 101, appName: '应用甲' }, { id: 102, appName: '应用乙' }], total: 2 };
    if (path.endsWith('/app-access')) data = [path.includes('/11/') ? 101 : 102];
    if (path.endsWith('/functions')) data = ['echo', 'other'].map(name => ({ name, pluginId: path.includes('/11/') ? 'alpha' : 'beta', exampleInput: { func: name } }));
    await route.fulfill({ json: envelope(data) });
  });
  await page.goto(kind === 'plain' ? '/plugins/list' : '/plugins/function');
  await expect(page.getByText('插件甲', { exact: true })).toBeVisible();
  return writes;
}

async function openAction(page: Page, mobile: boolean, label: string, name = '插件甲') {
  const row = page.getByRole('row').filter({ has: page.getByText(name, { exact: true }) });
  if (mobile) {
    await row.getByRole('button').click();
    await page.getByRole('menuitem', { name: label, exact: true }).click();
  } else await row.getByRole('button', { name: new RegExp(label.split('').join('\\s*') + '$') }).click();
}

async function closeEditor(page: Page, mobile: boolean) {
  await page.getByRole('button', { name: mobile ? /^关\s*闭$/ : 'Close', exact: true }).last().click();
}

test('plugin config failed read blocks writes; retry and duplicate save retain the correct input', async ({ page, isMobile }) => {
  let fail = true, saves = 0, pending: Route | undefined;
  const writes = await setup(page, 'plain', async (route, path) => {
    if (path === '/plugins/11/config' && route.request().method() === 'GET' && fail) {
      await route.fulfill({ status: 503, json: { success: false } }); return true;
    }
    if (path === '/plugins/11/config' && route.request().method() === 'PUT') { saves++; pending = route; return true; }
    return false;
  });
  await openAction(page, isMobile, '配置');
  const save = page.getByRole('button', { name: '保存配置', exact: true });
  await expect(page.getByRole('button', { name: '重新加载', exact: true })).toBeVisible();
  await expect(save).toBeDisabled(); expect(writes).toEqual([]);
  fail = false;
  await page.getByRole('button', { name: '重新加载', exact: true }).click();
  await expect(save).toBeEnabled();
  const editor = page.getByPlaceholder('例如：{"aesKey":"cg_demo_key_1234"}');
  await editor.fill('{"identity":"edited-alpha"}');
  await save.evaluate(button => { (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click(); });
  await expect.poll(() => pending?.request().postDataJSON()).toEqual({ identity: 'edited-alpha' });
  expect(saves).toBe(1);
  expect(writes).toEqual([]);
  await pending!.fulfill({ status: 503, json: { success: false } });
  await expect(page.getByRole('button', { name: '重试保存', exact: true })).toBeVisible();
  await expect(editor).toHaveValue('{"identity":"edited-alpha"}');
});

test('closed slow config response cannot overwrite a different plugin', async ({ page, isMobile }) => {
  let stale: Route | undefined;
  const writes = await setup(page, 'plain', async (route, path) => {
    if (path === '/plugins/11/config' && route.request().method() === 'GET') { stale = route; return true; }
    return false;
  });
  await openAction(page, isMobile, '配置');
  await expect.poll(() => Boolean(stale)).toBe(true);
  await expect(page.getByRole('button', { name: '保存配置', exact: true })).toBeDisabled();
  await closeEditor(page, isMobile);
  await openAction(page, isMobile, '配置', '插件乙');
  const editor = page.getByPlaceholder('例如：{"aesKey":"cg_demo_key_1234"}');
  await expect(editor).toHaveValue(/beta/);
  const staleResponse = page.waitForResponse(response => response.url().endsWith('/plugins/11/config'));
  await stale!.fulfill({ json: envelope({ configValues: '{"identity":"alpha"}' }) });
  await staleResponse;
  await expect(editor).toHaveValue(/beta/);
  await page.getByRole('button', { name: '保存配置', exact: true }).click();
  await expect.poll(() => writes).toEqual([{ path: '/plugins/12/config', body: { identity: 'beta' } }]);
});

test('failed function authorization read cannot clear grants; successful save is locked against duplicate clicks', async ({ page, isMobile }) => {
  let fail = true, saves = 0, pending: Route | undefined;
  const writes = await setup(page, 'function', async (route, path) => {
    if (path === '/function-plugins/11/app-access' && route.request().method() === 'GET' && fail) {
      await route.fulfill({ status: 503, json: { success: false } }); return true;
    }
    if (path === '/function-plugins/11/app-access' && route.request().method() === 'PUT') {
      saves++; pending = route; return true;
    }
    return false;
  });
  await openAction(page, isMobile, '授权应用');
  const save = page.getByRole('button', { name: /^保\s*存$/, exact: true });
  await expect(page.getByRole('button', { name: '重新加载', exact: true })).toBeVisible();
  await expect(save).toBeDisabled(); expect(writes).toEqual([]); expect(saves).toBe(0);
  fail = false;
  await page.getByRole('button', { name: '重新加载', exact: true }).click();
  await expect(save).toBeEnabled();
  await save.evaluate(button => { (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click(); });
  await expect.poll(() => pending?.request().postDataJSON()).toEqual({ appIds: [101] });
  expect(saves).toBe(1);
  await expect(page.getByRole('button', { name: /^取\s*消$/, exact: true })).toBeDisabled();
  await pending!.fulfill({ json: envelope(null) });
  await expect(save).toBeHidden();
});

test('late application authorization response stays bound to its original plugin', async ({ page, isMobile }) => {
  let stale: Route | undefined;
  const writes = await setup(page, 'function', async (route, path) => {
    if (path === '/function-plugins/11/app-access' && route.request().method() === 'GET') { stale = route; return true; }
    return false;
  });
  await openAction(page, isMobile, '授权应用');
  await expect.poll(() => Boolean(stale)).toBe(true);
  await page.getByRole('button', { name: /^取\s*消$/, exact: true }).click();
  await openAction(page, isMobile, '授权应用', '插件乙');
  const save = page.getByRole('button', { name: /^保\s*存$/, exact: true });
  await expect(save).toBeEnabled();
  const response = page.waitForResponse(result => result.url().endsWith('/function-plugins/11/app-access'));
  await stale!.fulfill({ json: envelope([101]) }); await response;
  await save.click();
  await expect.poll(() => writes).toEqual([{ path: '/function-plugins/12/app-access', body: { appIds: [102] } }]);
});

for (const kind of ['plain', 'function'] as const) test(`${kind} plugin delete identifies its target and cancellation never deletes`, async ({ page, isMobile }) => {
  const writes = await setup(page, kind);
  await openAction(page, isMobile, '删除');
  await expect(page.getByRole('dialog', { name: '删除插件「插件甲」？', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^取\s*消$/, exact: true }).click();
  expect(writes).toEqual([]);
});

test('function tests retain failed input and lock function/plugin switching until the same-target result returns', async ({ page, isMobile }) => {
  let pending: Route | undefined, count = 0;
  await setup(page, 'function', async (route, path) => {
    if (path === '/function-plugins/test') { count++; pending = route; return true; }
    return false;
  });
  await openAction(page, isMobile, '详情/测试');
  await page.getByRole('tab', { name: '在线测试', exact: true }).click();
  await page.getByRole('button', { name: /echo$/ }).click();
  const input = page.getByPlaceholder('{"key": "value"}');
  await input.fill('{"text":"keep-my-input"}');
  await page.getByRole('button', { name: /执行测试$/ }).evaluate(button => {
    (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click();
  });
  await expect.poll(() => pending?.request().postDataJSON()).toEqual({ pluginId: 'alpha', func: 'echo', params: { text: 'keep-my-input' } });
  expect(count).toBe(1);
  await expect(page.getByRole('button', { name: /other$/ })).toBeDisabled();
  await expect(input).toBeDisabled();
  await pending!.fulfill({ status: 503, json: { success: false } });
  await expect(input).toBeEnabled(); await expect(input).toHaveValue('{"text":"keep-my-input"}');
  await page.getByRole('button', { name: /other$/ }).click();
  await expect(input).toHaveValue(/other/);
  await expect(page.getByText('执行结果:', { exact: true })).toBeHidden();
});
