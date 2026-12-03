import { test, expect } from '@playwright/test';

test('user management supports permanent filtering, selecting a page and 100 rows', async ({ page, isMobile }) => {
  const queries: URLSearchParams[] = [];
  await page.context().route('**/api/**', async route => {
    const url = new URL(route.request().url());
    let data: unknown = [];
    if (url.pathname === '/api/csrf') {
      await route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'test' } }); return;
    }
    if (url.pathname === '/api/user/info') data = { id: 7, name: 'Owner', login: 'owner', roles: [{ roleCode: 'SUPER_ADMIN' }], menus: [] };
    if (url.pathname === '/api/applications') data = { records: [{ id: 40, appName: 'FastScanV3' }], total: 1 };
    if (url.pathname === '/api/app-users') {
      queries.push(url.searchParams);
      data = { records: [1, 2].map(id => ({ id, appId: 40, username: `customer${id}`, email: `customer${id}@example.test`,
        loginCount: 0, memberActive: true, memberExpiresAt: '2099-12-31T23:59:59' })),
        current: Number(url.searchParams.get('current') || 1), size: Number(url.searchParams.get('size') || 10), total: 179 };
    }
    if (url.pathname.includes('/unread/count')) data = { total: 0, showBadge: false };
    await route.fulfill({ json: { code: 200, success: true, data } });
  });
  await page.goto('/applications/users');
  await expect(page.getByText('customer1', { exact: true })).toBeVisible();
  await page.getByLabel('全选本页', { exact: true }).check();
  await expect(page.getByText('已选 2 条', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '清空选择', exact: true }).click();
  await expect(page.getByText('已选 0 条', { exact: true })).toBeVisible();
  if (isMobile) {
    await page.getByLabel('选择用户 customer1', { exact: true }).check();
    await expect(page.getByText('已选 1 条', { exact: true })).toBeVisible();
    await page.locator('.ant-select').filter({ has: page.getByRole('combobox', { name: '每页条数', exact: true }) }).click();
  } else {
    await page.locator('.ant-pagination-options .ant-select').click();
  }
  await page.locator('.ant-select-item-option').filter({ hasText: /^100/ }).click();
  await expect.poll(() => queries.at(-1)?.get('size')).toBe('100');
  await expect.poll(() => queries.at(-1)?.get('current')).toBe('1');
  await page.getByRole('button', { name: /筛选/ }).click();
  await page.getByLabel('会员状态', { exact: true }).locator('..').click();
  await page.locator('.ant-select-item-option[title="永久"]').click();
  await page.getByRole('button', { name: /查\s*询/ }).click();
  await expect.poll(() => queries.at(-1)?.get('memberStatus')).toBe('PERMANENT');
  await expect.poll(() => queries.at(-1)?.get('size')).toBe('100');
});
