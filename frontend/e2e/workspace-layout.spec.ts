import { expect, test } from '@playwright/test';

const app = { id: 40, appName: 'FastScan V3', ownerId: 7, status: 1, currentVersion: '3.1.0' };
const rows = (records: unknown[]) => ({ records, total: records.length, size: 10, current: 1 });

test.beforeEach(async ({ page }) => {
  const fixture: Record<string, unknown> = {
    '/user/info': { id: 7, name: 'Owner', login: 'owner', roles: [{ roleCode: 'SUPER_ADMIN' }], menus: [] },
    '/applications': rows([app]),
    '/app-users': rows(['2099-01-01T00:00:00', '2089-12-31T23:59:59'].map((memberExpiresAt, i) => ({
      id: i + 1, username: `customer${i}`, appId: 40, appName: app.appName, lastDeviceId: 'mobile-device', memberActive: true, memberExpiresAt,
    }))),
    '/licenses': rows([{ id: 1, keyCode: 'DEMO1234', keyType: 'DAY', status: 1, appId: 40, appName: app.appName, useLimit: 1, useCount: 0 }]),
    '/dashboard/trend/7d': [{ date: '2026-12-03', appUserRegistered: 5, cardLogin: 12, appUserWsLogin: 44 }],
    '/dashboard/access/recent': rows([]), '/dashboard/access/stats': null,
    '/activity/unread/count': { total: 0, showBadge: false },
  };
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname.slice(4);
    return route.fulfill({ json: path === '/csrf' ? { headerName: 'X-CSRF-TOKEN', token: 'test' }
      : { code: 200, success: true, data: Object.hasOwn(fixture, path) ? fixture[path] : [] } });
  });
});

test('application shortcuts scope both management pages and expose details without horizontal scrolling', async ({ page, isMobile }) => {
  for (const [label, endpoint] of [['用户管理', 'app-users'], ['卡密管理', 'licenses']]) {
    await page.goto('/applications/list');
    const request = page.waitForRequest(req => new URL(req.url()).pathname === `/api/${endpoint}`);
    await page.getByRole('link', { name: label }).first().click();
    expect(new URL((await request).url()).searchParams.get('appId')).toBe('40');
    if (label === '用户管理') {
      await expect(page.locator('.user-permanent')).toHaveCount(1);
      await expect(page.getByText('2089-12-31', { exact: true })).toBeVisible();
      if (isMobile) await page.getByText('customer0', { exact: true }).click();
      else await page.getByRole('button', { name: '详情', exact: true }).first().click();
      await expect(page.getByRole('dialog').getByText('mobile-device')).toBeVisible();
    } else {
      await page.getByLabel('全选本页').check();
      await page.getByRole('button', { name: /批量操作/ }).click();
      await expect(page.getByRole('menuitem', { name: '批量加时' })).toBeVisible();
    }
  }
});

test('trend fits its container after sidebar and viewport changes', async ({ page, isMobile }) => {
  await page.goto('/dashboard');
  const canvas = page.locator('.cg-overview-trend canvas').first();
  await expect(canvas).toBeVisible();
  async function checkFit() {
    await expect.poll(() => canvas.evaluate(el => {
      const host = el.closest('.cg-overview-trend')!.getBoundingClientRect();
      const plot = el.getBoundingClientRect();
      return plot.width > 180 && plot.right <= host.right && document.documentElement.scrollWidth <= innerWidth;
    })).toBe(true);
  }
  await checkFit();
  if (!isMobile) {
    expect(await page.locator('.workspace-nav').evaluate(node => getComputedStyle(node, '::-webkit-scrollbar').width)).toBe('5px');
    await page.getByRole('button', { name: '收起导航' }).click();
    await expect(page.locator('.workspace-nav')).toHaveCSS('width', '80px');
    await page.getByRole('button', { name: '展开导航' }).click();
    await expect(page.locator('.workspace-nav')).toHaveCSS('width', '216px');
    await checkFit();
  }
  await page.setViewportSize({ width: 320, height: 740 });
  await checkFit();
});

test('login records identify the account and email on desktop and mobile without exposing card secrets', async ({ page }, info) => {
  await page.route('**/api/dashboard/access/recent?**', route => route.fulfill({ json: { success: true, code: 200, data: rows([
    { id: 1, appId: 40, appName: 'FastScan V3', identityType: 'USER', identityId: 'user_1497', userId: 1497,
      username: '张三的账号', email: 'customer@example.test', deviceHash: '9662a0a43ea3abcdef', clientIp: '192.0.2.10', createdAt: '2026-12-17T14:29:40' },
    { id: 2, appId: 40, appName: 'FastScan V3', identityType: 'USER', identityId: 'user_1250', userId: 1250,
      username: null, email: null, clientIp: '192.0.2.11', createdAt: '2026-12-17T14:29:30' },
  ]) } }));
  await page.goto('/dashboard');
  await expect(page.getByText('张三的账号', { exact: true })).toBeVisible();
  await expect(page.getByText('customer@example.test', { exact: true })).toBeVisible();
  await expect(page.getByText('账号信息已不可用', { exact: true })).toBeVisible();
  await expect(page.getByText('用户 ID：1250', { exact: true })).toBeVisible();
  const refresh = page.getByRole('button', { name: '刷新登录记录', exact: true });
  await expect(refresh).toHaveClass(/ant-btn-text/);
  await expect(refresh).toHaveText('');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByText('近 7 天成功登录记录', { exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('login-record-accounts.png') });
});
