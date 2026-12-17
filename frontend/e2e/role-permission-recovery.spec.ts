import { expect, test, type Page, type Route } from '@playwright/test';

const envelope = (data: unknown) => ({ success: true, code: 200, data });
const roles = [
  { id: 11, roleName: '审核员甲', roleCode: 'REVIEW_A', description: '' },
  { id: 12, roleName: '审核员乙', roleCode: 'REVIEW_B', description: '' },
];
const catalog = {
  menu: [{ id: 101, menuName: '菜单甲', children: [] }, { id: 102, menuName: '菜单乙', children: [] }],
  api: [
    { id: 101, permissionName: '权限甲', permissionCode: 'USER_READ', description: '读取用户' },
    { id: 102, permissionName: '权限乙', permissionCode: 'USER_WRITE', description: '修改用户' },
  ],
};
type Kind = keyof typeof catalog;
type Write = { path: string; ids: number[] };
const endpoint = (kind: Kind) => kind === 'menu' ? 'menus' : 'permissions';
const label = (kind: Kind) => kind === 'menu' ? '菜单权限' : 'API权限';
const saveButton = (page: Page) => page.getByRole('button', { name: /^保\s*存$/, exact: true });

async function mockRoles(page: Page, handle?: (route: Route, path: string) => Promise<boolean>) {
  const writes: Write[] = [];
  await page.context().route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api/, '');
    if (path === '/csrf') {
      await route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'role-test-csrf' } });
      return;
    }
    if (handle && await handle(route, path)) return;
    if (/^\/roles\/\d+\/(menus|permissions)$/.test(path) && route.request().method() === 'POST') {
      writes.push({ path, ids: route.request().postDataJSON() });
      await route.fulfill({ json: envelope(null) });
      return;
    }
    let data: unknown = [];
    if (path === '/user/info') data = { id: 7, login: 'owner', name: 'Owner', emailBindingRequired: false,
      roles: [{ roleCode: 'SUPER_ADMIN' }], menus: [] };
    if (path.includes('/unread/count')) data = { total: 0, showBadge: false };
    if (path === '/roles') data = roles;
    if (path === '/menus/all') data = catalog.menu;
    if (path === '/permissions') data = catalog.api;
    if (/^\/roles\/11\/(menus|permissions)$/.test(path)) data = [101];
    if (/^\/roles\/12\/(menus|permissions)$/.test(path)) data = [102];
    await route.fulfill({ json: envelope(data) });
  });
  await page.goto('/system/roles');
  await expect(page.getByText('审核员甲', { exact: true })).toBeVisible();
  return writes;
}

async function openEditor(page: Page, mobile: boolean, kind: Kind, name = '审核员甲') {
  if (mobile) {
    await page.getByRole('button', { name: `${name} 的更多操作`, exact: true }).click();
    await page.getByRole('menuitem', { name: new RegExp(label(kind)) }).click();
  } else {
    await page.getByRole('row').filter({ has: page.getByText(name, { exact: true }) })
      .getByRole('button', { name: new RegExp(label(kind)) }).click();
  }
  await expect(page.getByText(`管理角色${label(kind)} - ${name}`, { exact: true })).toBeVisible();
}

for (const kind of ['menu', 'api'] as const) {
  for (const failedRead of ['catalog', 'assignment'] as const) {
    test(`${kind}: failed ${failedRead} cannot clear or save existing grants; retry preserves selection`, async ({ page, isMobile }) => {
      let fail = true;
      const failedPath = failedRead === 'catalog'
        ? (kind === 'menu' ? '/menus/all' : '/permissions')
        : `/roles/11/${endpoint(kind)}`;
      const writes = await mockRoles(page, async (route, path) => {
        if (fail && path === failedPath && route.request().method() === 'GET') {
          await route.fulfill({ status: 503, json: { success: false, message: '暂时不可用' } });
          return true;
        }
        return false;
      });
      await openEditor(page, isMobile, kind);
      await expect(page.getByText('权限加载失败，当前不可修改', { exact: true })).toBeVisible();
      await expect(saveButton(page)).toBeDisabled();
      await expect(page.getByRole('button', { name: '清空', exact: true })).toHaveCount(0);
      await expect(page.getByRole('checkbox')).toHaveCount(0);
      expect(writes).toEqual([]);
      fail = false;
      await page.getByRole('button', { name: '重新加载', exact: true }).click();
      await expect(saveButton(page)).toBeEnabled();
      await saveButton(page).evaluate(button => { (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click(); });
      await expect.poll(() => writes).toEqual([{ path: `/roles/11/${endpoint(kind)}`, ids: [101] }]);
      await expect(saveButton(page)).toBeHidden();
    });
  }

  test(`${kind}: cancelled slow role read cannot overwrite a different role`, async ({ page, isMobile }) => {
    let stale: Route | undefined;
    const writes = await mockRoles(page, async (route, path) => {
      if (path === `/roles/11/${endpoint(kind)}` && route.request().method() === 'GET') {
        stale = route;
        return true;
      }
      return false;
    });
    await openEditor(page, isMobile, kind);
    await expect.poll(() => Boolean(stale)).toBe(true);
    await expect(saveButton(page)).toBeDisabled();
    await page.getByRole('button', { name: /^取\s*消$/, exact: true }).click();
    await expect(saveButton(page)).toBeHidden();
    await openEditor(page, isMobile, kind, '审核员乙');
    await expect(saveButton(page)).toBeEnabled();
    await stale!.fulfill({ json: envelope([101]) });
    // The request completing is observable without timing assumptions.
    await page.waitForFunction(() => !document.body.textContent?.includes('正在加载权限'));
    await saveButton(page).click();
    await expect.poll(() => writes).toEqual([{ path: `/roles/12/${endpoint(kind)}`, ids: [102] }]);
  });

  test(`${kind}: unmounted slow editor cannot reopen after navigation`, async ({ page, isMobile }) => {
    let stale: Route | undefined;
    await mockRoles(page, async (route, path) => {
      if (path === `/roles/11/${endpoint(kind)}` && route.request().method() === 'GET') {
        stale = route;
        return true;
      }
      return false;
    });
    await openEditor(page, isMobile, kind);
    await expect.poll(() => Boolean(stale)).toBe(true);
    await page.goto('/dashboard');
    await stale!.fulfill({ json: envelope([101]) }).catch(() => {});
    await page.goto('/system/roles');
    await expect(page.getByText('审核员甲', { exact: true })).toBeVisible();
    await expect(saveButton(page)).toHaveCount(0);
    await openEditor(page, isMobile, kind, '审核员乙');
    await expect(saveButton(page)).toBeEnabled();
  });
}
