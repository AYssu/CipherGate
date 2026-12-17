import { test, expect, type Page } from '@playwright/test';
const ok = (data: unknown) => ({ success: true, code: 200, data });

async function setup(page: Page, appCount = 1) {
  const writes: { path: string; body: string }[] = [];
  await page.context().route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.slice(4);
    if (path === '/csrf') { await route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'license-test-csrf' } }); return; }
    if (path === '/licenses/import-template') {
      await route.fulfill({ contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: Buffer.from('template-download') }); return;
    }
    if (request.method() === 'POST') writes.push({ path, body: request.postDataBuffer()?.toString() || '' });
    let data: unknown = [];
    if (path === '/user/info') data = { id: 7, login: 'owner', emailBindingRequired: false, roles: [{ roleCode: 'SUPER_ADMIN' }], menus: [] };
    if (path.includes('/unread/count')) data = { total: 0, showBadge: false };
    if (path === '/applications') data = { records: Array.from({ length: appCount }, (_, index) => ({ id: 40 + index, appName: index ? `应用 ${index + 1}` : '正式应用', ownerId: 7 })), total: appCount, current: 1, size: 100 };
    if (path === '/licenses') data = request.method() === 'GET' ? { records: [], total: 0, current: 1, size: 10 } : { keyCode: JSON.parse(request.postData() || '{}').keyCode };
    if (path === '/licenses/import') data = { totalRows: 1, successCount: 0, failCount: 1, failItems: [{ rowNumber: 2, keyCode: '<中文卡密#9>', reason: '卡密已存在' }] };
    if (path.endsWith('/challenge')) data = { captchaId: 'captcha', image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6V8AAAAASUVORK5CYII=' };
    if (path.endsWith('/query-remaining')) data = { keyCodeMasked: '中文****#9', status: 1, remainingSeconds: null };
    await route.fulfill({ json: ok(data) });
  });
  return writes;
}

async function select(page: Page, name: string, option: string) {
  await page.locator('.ant-select').filter({ has: page.getByLabel(name, { exact: true }) }).click();
  await page.locator('.ant-select-item-option-content').filter({ hasText: new RegExp(`^${option}$`) }).click();
}

test('import identifies its real application, offers examples and download, and safely displays row failures', async ({ page }, info) => {
  const writes = await setup(page);
  await page.goto('/applications/licenses');
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: /导入卡密/ }).click();
  const dialog = page.getByRole('dialog', { name: '导入卡密', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('请先选择导入应用', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: '卡密填写示例' })).toHaveValue('会员卡-中文#2027');
  await expect(dialog.getByText('自动设为“未使用”，无需填写', { exact: true })).toBeVisible();
  await select(page, '导入到应用', '正式应用');
  const downloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: /下载导入模板$/ }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^卡密导入模板_.*\.xlsx$/);
  await expect(dialog.getByText('选择或拖入填写好的文件', { exact: true })).toBeVisible();
  await dialog.locator('input[type=file]').setInputFiles({ name: 'keys.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('fixture') });
  await expect(dialog.getByRole('region', { name: '导入结果' })).toBeVisible();
  await expect(dialog.getByText('<中文卡密#9>', { exact: true })).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0].body).toContain('name="appId"\r\n\r\n40');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('import-panel.png'), fullPage: true });
});

test('custom key accepts Chinese and symbols, shows exact length, and blocks invisible characters', async ({ page }, info) => {
  const writes = await setup(page);
  await page.goto('/applications/licenses');
  await page.getByRole('button', { name: /生成卡密/ }).click();
  await page.getByRole('menuitem', { name: /创建单张/ }).click();
  await select(page, '所属应用', '正式应用');
  await select(page, '卡密类型', '月卡');
  await page.getByLabel('倍数', { exact: true }).fill('1');
  const key = page.getByRole('textbox', { name: '自定义卡密', exact: true });
  await key.fill('中#');
  await expect(page.getByText('当前输入作为前缀，生成后为 16 位卡密。', { exact: true })).toBeVisible();
  await key.fill('中文卡密#9');
  await expect(page.getByText('将使用你输入的完整卡密（6 位）。', { exact: true })).toBeVisible();
  await expect(page.getByText('6 / 64', { exact: true })).toBeVisible();
  await key.fill('𠮷'.repeat(65));
  await expect(key).toHaveValue('𠮷'.repeat(64));
  await expect(page.getByText('64 / 64', { exact: true })).toBeVisible();
  await key.fill('中文\u200B卡密#9');
  await page.getByRole('button', { name: /确\s*定$/, exact: true }).last().click();
  await expect(page.getByText(/卡密支持中文.*不能包含空格/).first()).toBeVisible();
  expect(writes).toHaveLength(0);
  await key.fill('=中文卡密#9');
  await expect(page.getByText(/卡密支持中文.*不能包含空格/)).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('custom-key.png'), fullPage: true });
  await page.getByRole('button', { name: /确\s*定$/, exact: true }).last().click();
  await expect(page.getByRole('dialog', { name: '已生成卡密', exact: true })).toBeVisible();
  expect(JSON.parse(writes[0].body).keyCode).toBe('=中文卡密#9');
});

test('self service sends Chinese and punctuation keys without stripping or treating them as markup', async ({ page }) => {
  const writes = await setup(page);
  await page.goto('/license?id=40');
  const key = page.getByRole('textbox', { name: '卡密', exact: true });
  await key.fill("中文卡密#A&B'<>");
  await page.getByRole('textbox', { name: '查询验证码', exact: true }).fill('1234');
  await page.getByRole('button', { name: /查询$/ }).click();
  await expect(page.getByText('尚未激活', { exact: true }).first()).toBeVisible();
  expect(JSON.parse(writes[0].body).keyCode).toBe("中文卡密#A&B'<>");
  await key.fill('vip');
  await page.getByRole('textbox', { name: '查询验证码', exact: true }).fill('1234');
  await page.getByRole('button', { name: /查询$/ }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(JSON.parse(writes[1].body).keyCode).toBe('VIP');
});

test('time picker, modal and empty states use Chinese in the production build', async ({ page }, info) => {
  await setup(page);
  await page.goto('/applications/licenses');
  await page.getByRole('button', { name: /生成卡密/ }).click();
  await page.getByRole('menuitem', { name: /创建单张/ }).click();
  const dialog = page.getByRole('dialog').last();
  const start = dialog.getByRole('textbox', { name: '使用时段开始', exact: true });
  await start.scrollIntoViewIfNeeded();
  await expect(start).toHaveAttribute('placeholder', /(?:请选择时间|选择开始时间)/);
  await start.click();
  const picker = page.locator('.ant-picker-dropdown:visible');
  await expect(picker.getByText('此刻', { exact: true })).toBeVisible();
  await expect(picker.getByRole('button', { name: /^确\s*定$/ })).toBeVisible();
  await dialog.getByText('使用时段开始', { exact: true }).click();
  if (info.project.name === 'chromium') {
    await expect(dialog.getByRole('button', { name: /^取\s*消$/ })).toBeVisible();
    await expect(dialog.getByRole('button', { name: '关闭弹窗', exact: true })).toBeVisible();
  }
  await expect(page.getByPlaceholder('Select time', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^(Cancel|Close)$/ })).toHaveCount(0);
});

test('mobile application dropdown and sheet content both respond to real touch scrolling', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile-chromium', 'Real touch regression uses a mobile browser context');
  await page.setViewportSize({ width: 390, height: 640 });
  await setup(page, 60);
  await page.goto('/applications/licenses');
  const initialScroll = await page.evaluate(() => window.scrollY);
  await page.getByRole('button', { name: /生成卡密/ }).click();
  await page.getByRole('menuitem', { name: /创建单张/ }).click();
  const dialog = page.getByRole('dialog').last();
  await expect(dialog).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
  const content = dialog.locator(':scope > div').nth(1);
  const session = await page.context().newCDPSession(page);
  async function swipe(locator: ReturnType<Page['locator']>, distance = 230) {
    const box = await locator.boundingBox();
    expect(box).toBeTruthy();
    const x = Math.round(box!.x + box!.width * 0.48);
    const y = Math.round(box!.y + box!.height * (distance > 0 ? 0.8 : 0.2));
    const travel = Math.sign(distance) * Math.min(Math.abs(distance), box!.height * 0.65);
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let step = 1; step <= 16; step++) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - travel * step / 16 }] });
      await page.waitForTimeout(16); // Gesture duration determines native scrolling and momentum.
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await expect(content).toBeVisible();
  await swipe(content);
  await expect.poll(() => content.evaluate(node => node.scrollTop)).toBeGreaterThan(80);
  await swipe(content, -350);
  await expect.poll(() => content.evaluate(node => node.scrollTop)).toBe(0);
  const app = dialog.getByRole('combobox', { name: /所属应用/ });
  await app.locator('..').click();
  const holder = page.locator('.ant-select-dropdown:visible .rc-virtual-list-holder');
  await expect(holder).toBeVisible();
  const before = await page.locator('.ant-select-dropdown:visible .ant-select-item-option-content').allTextContents();
  await swipe(holder);
  await expect.poll(() => page.locator('.ant-select-dropdown:visible .ant-select-item-option-content').allTextContents()).not.toEqual(before);
  await expect.poll(async () => {
    const top = await holder.evaluate(node => node.scrollTop);
    await page.waitForTimeout(120); // Allow touch momentum to settle before choosing a row.
    return Math.abs(await holder.evaluate(node => node.scrollTop) - top);
  }).toBe(0);
  const option = page.locator('.ant-select-dropdown:visible .ant-select-item-option-content').nth(3);
  const label = await option.innerText();
  await option.tap();
  await expect(dialog.locator('.ant-select-selection-item').first()).toContainText(label);
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(initialScroll);
  await page.screenshot({ path: info.outputPath('mobile-application-selection.png') });
  await session.detach();
});
