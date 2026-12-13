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
    await page.getByRole('button', { name: '收起导航' }).click();
    await expect(page.locator('.workspace-nav')).toHaveCSS('width', '80px');
    await page.getByRole('button', { name: '展开导航' }).click();
    await expect(page.locator('.workspace-nav')).toHaveCSS('width', '216px');
    await checkFit();
  }
  await page.setViewportSize({ width: 320, height: 740 });
  await checkFit();
});
