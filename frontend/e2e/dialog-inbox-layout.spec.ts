import { expect, test, type Page, type Route } from '@playwright/test';

const ok = (data: unknown) => ({ success: true, code: 200, data });
const title = '应用授权服务更新通知：请查看本次升级后的使用安排与账号信息';
const messages = [
  { id: 1, title, content: '你的应用已经完成升级。\n登录和卡密功能正常开放。', importanceLevel: 'HIGH', isRead: false, createdTime: '2026-12-17T14:00:00' },
  { id: 2, title: '订单处理完成', content: '充值已到账，可前往额度页面查看。', importanceLevel: 'LOW', isRead: true, createdTime: '2026-12-16T12:30:00' },
  { id: 3, title: '安全提醒', content: '<img src=x onerror="alert(1)">\n这是一条普通文本消息。', importanceLevel: 'URGENT', isRead: false, createdTime: '2026-12-15T12:30:00' },
];

async function setup(page: Page, handle?: (route: Route, path: string) => Promise<boolean>) {
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname.slice(4);
    if (path === '/csrf') { await route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'inbox-fixture' } }); return; }
    if (handle && await handle(route, path)) return;
    let data: unknown = [];
    if (path === '/user/info') data = { id: 7, login: 'owner', name: '预览用户', emailBindingRequired: false, roles: [{ roleCode: 'SUPER_ADMIN' }], menus: [] };
    if (path === '/activity/unread/count') data = { total: 2, showBadge: true };
    if (path === '/messages/my') data = messages;
    if (path === '/applications') data = { records: [{ id: 40, appName: '正式应用：终端授权服务与会员管理', encryptionPlugin: 'aes-default', businessModel: 'APP_USER', status: 1, currentVersion: '1.3.3' }], total: 1 };
    if (path === '/applications/encryption-plugins') data = [{ pluginId: 'aes-default', pluginName: 'AES', keys: ['identity'], template: { identity: 'default' } }];
    if (path.endsWith('/encryption-config')) data = { identity: 'preview' };
    if (path === '/licenses') data = { records: [], total: 0 };
    await route.fulfill({ json: ok(data) });
  });
}

test('message list wraps long titles, filters unread and opens a keyboard accessible plain text detail', async ({ page }, info) => {
  await setup(page);
  await page.goto('/applications/list');
  await page.getByRole('button', { name: '系统消息', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: '系统消息', exact: true });
  await expect(drawer.getByRole('button', { name: title, exact: true })).toBeVisible();
  await expect(drawer.getByRole('button', { name: '全部已读', exact: true })).toBeVisible();
  await drawer.getByRole('radiogroup', { name: '消息筛选' }).getByText('未读', { exact: true }).click();
  await expect(drawer.getByRole('button', { name: '订单处理完成', exact: true })).toHaveCount(0);
  const first = drawer.getByRole('button', { name: title, exact: true });
  await first.focus();
  await page.keyboard.press('Enter');
  const detail = page.getByRole('dialog', { name: '消息详情', exact: true });
  await expect(detail.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await detail.getByRole('button', { name: /^关\s*闭$/, exact: true }).click();
  await expect(drawer.getByRole('button', { name: title, exact: true })).toHaveCount(0);
  await drawer.getByRole('button', { name: '安全提醒', exact: true }).click();
  await expect(detail.getByText('<img src=x onerror="alert(1)">', { exact: false })).toBeVisible();
  await expect(detail.locator('img')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('message-detail.png'), fullPage: true });
  await detail.getByRole('button', { name: /^关\s*闭$/, exact: true }).click();
  await drawer.getByRole('radiogroup', { name: '消息筛选' }).getByText('全部', { exact: true }).click();
  await expect(drawer.getByRole('button', { name: '订单处理完成', exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('message-list.png'), fullPage: true });
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(drawer.getByRole('button', { name: '刷新消息', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await drawer.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
});

test('message loading failure is retryable and never shown as an empty inbox', async ({ page }) => {
  let fail = true;
  await setup(page, async (route, path) => {
    if (path !== '/messages/my' || !fail) return false;
    await route.fulfill({ status: 503, json: { success: false, message: '暂时不可用' } }); return true;
  });
  await page.goto('/applications/list');
  await page.getByRole('button', { name: '系统消息', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: '系统消息', exact: true });
  await expect(drawer.getByRole('alert')).toContainText('消息加载失败，请重试');
  await expect(drawer.getByText('暂无消息', { exact: true })).toHaveCount(0);
  fail = false;
  await drawer.getByRole('button', { name: '重试', exact: true }).click();
  await expect(drawer.getByRole('button', { name: title, exact: true })).toBeVisible();
  await expect(drawer.getByRole('alert')).toHaveCount(0);
});

test('reopening a loading inbox ignores an older late response', async ({ page }) => {
  let pending: Route | undefined, calls = 0;
  await setup(page, async (route, path) => {
    if (path !== '/messages/my') return false;
    calls++;
    if (calls === 1) pending = route;
    else await route.fulfill({ json: ok([{ ...messages[0], id: 10, title: '最新消息' }]) });
    return true;
  });
  await page.goto('/applications/list');
  await page.getByRole('button', { name: '系统消息', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: '系统消息', exact: true });
  await expect(drawer.getByRole('status', { name: '正在加载消息', exact: true })).toBeVisible();
  await expect(drawer.getByText('暂无消息', { exact: true })).toHaveCount(0);
  await drawer.getByRole('button', { name: '关闭面板', exact: true }).click();
  await page.getByRole('button', { name: '系统消息', exact: true }).click();
  await expect(drawer.getByRole('button', { name: '最新消息', exact: true })).toBeVisible();
  const response = page.waitForResponse(item => item.url().includes('/messages/my'));
  await pending!.fulfill({ json: ok(messages) });
  await response;
  await expect(drawer.getByRole('button', { name: '最新消息', exact: true })).toBeVisible();
  await expect(drawer.getByRole('button', { name: title, exact: true })).toHaveCount(0);
});

test('read all blocks repeat writes and preserves unread messages after a failed write', async ({ page }) => {
  let pending: Route | undefined, calls = 0;
  await setup(page, async (route, path) => {
    if (path !== '/messages/read/all') return false;
    calls++;
    pending = route;
    return true;
  });
  await page.goto('/applications/list');
  await page.getByRole('button', { name: '系统消息', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: '系统消息', exact: true });
  const readAll = drawer.getByRole('button', { name: '全部已读', exact: true });
  await expect(readAll).toBeEnabled();
  await readAll.evaluate(node => { (node as HTMLButtonElement).click(); (node as HTMLButtonElement).click(); });
  await expect.poll(() => Boolean(pending)).toBe(true);
  await expect(readAll).toBeDisabled();
  expect(calls).toBe(1);
  await pending!.fulfill({ status: 503, json: { success: false, message: '保存失败' } });
  await expect(drawer.getByRole('alert')).toContainText('全部标记已读失败');
  await expect(readAll).toBeEnabled();
  await readAll.click();
  await expect.poll(() => calls).toBe(2);
  await pending!.fulfill({ json: ok(null) });
  await expect(readAll).toBeDisabled();
  await drawer.getByRole('radiogroup', { name: '消息筛选' }).getByText('未读', { exact: true }).click();
  await expect(drawer.getByText('当前列表暂无未读消息', { exact: true })).toBeVisible();
});

test('encryption title action and close control never overlap; body and footer keep separate spacing', async ({ page, isMobile }, info) => {
  await setup(page);
  await page.goto('/applications/list');
  await page.getByRole('button', { name: '正式应用：终端授权服务与会员管理 更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: /加密配置/ }).click();
  const dialog = page.getByRole('dialog', { name: /加密配置/ });
  await expect(dialog.locator('.cm-content')).toContainText('preview');
  if (isMobile) {
    const body = dialog.locator('.cg-sheet-body');
    expect(await body.evaluate(node => parseFloat(getComputedStyle(node).paddingBottom))).toBeGreaterThanOrEqual(20);
    const footer = dialog.locator('.cg-sheet-footer');
    await expect.poll(async () => {
      const bounds = await footer.boundingBox();
      return bounds!.y + bounds!.height;
    }).toBeLessThanOrEqual(page.viewportSize()!.height + 1);
    await expect(footer.getByRole('button', { name: /^(?:确\s*定|保\s*存)$/ })).toBeVisible();
  } else {
    const action = dialog.getByRole('button', { name: /模板检测/ });
    const close = dialog.getByRole('button', { name: '关闭弹窗', exact: true });
    const actionBounds = await action.boundingBox(), closeBounds = await close.boundingBox();
    expect(actionBounds!.x + actionBounds!.width).toBeLessThanOrEqual(closeBounds!.x - 8);
    const footer = dialog.locator('.ant-modal-footer');
    expect(await footer.evaluate(node => parseFloat(getComputedStyle(node).paddingTop))).toBeGreaterThanOrEqual(16);
    expect(await footer.evaluate(node => parseFloat(getComputedStyle(node).marginTop))).toBeGreaterThanOrEqual(20);
  }
  await page.screenshot({ path: info.outputPath('encryption-dialog-spacing.png'), fullPage: true, animations: 'disabled' });
});
