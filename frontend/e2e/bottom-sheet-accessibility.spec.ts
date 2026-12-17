import { expect, test, type Page, type Route } from '@playwright/test';

const envelope = (data: unknown) => ({ success: true, code: 200, data });
async function mockApp(page: Page, holdGrant?: (route: Route) => void) {
  // Desktop Chromium still exercises the mobile sheet using keyboard and pointer input.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api/, '');
    if (path === '/csrf') { await route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'sheet-csrf' } }); return; }
    if (path.endsWith('/grant-balance') && holdGrant) { holdGrant(route); return; }
    let data: unknown = [];
    if (path === '/user/info') data = { id: 1, login: 'owner', name: 'Owner', emailBindingRequired: false, roles: [{ roleCode: 'SUPER_ADMIN' }], menus: [] };
    if (path.includes('/unread/count')) data = { total: 0, showBadge: false };
    if (path === '/roles') data = [{ id: 11, roleName: '审核员', roleCode: 'REVIEWER', description: '' }];
    if (path === '/menus/all') data = [{ id: 101, menuName: '菜单甲', children: [] }];
    if (path === '/roles/11/menus') data = [101];
    if (path === '/membership/users') data = [{ id: 107, userId: 7, levelId: 1, level: 1, levelName: '基础会员',
      userLogin: 'alice-login', userName: '张甲', userEmail: 'alice@example.test', userStatus: 1, identityAvailable: true,
      balance: 100, appTotal: 10, appUsed: 0, extraAppQuota: 0 }];
    if (path === '/membership/levels') data = [{ id: 1, levelName: '基础会员', price: 25 }, { id: 2, levelName: '专业会员', price: 50 }];
    if (path === '/config/public/invite-status') data = { enabled: true };
    await route.fulfill({ json: envelope(data) });
  });
}
async function memberAction(page: Page, label: string) {
  await page.goto('/membership/users');
  const trigger = page.getByRole('button', { name: 'alice-login（ID 7）的更多操作', exact: true });
  await trigger.focus();
  await trigger.click();
  await page.getByRole('menuitem', { name: label, exact: true }).click();
  return trigger;
}

test('sheet announces its title, contains keyboard focus, closes with Escape and restores exact body styles', async ({ page }) => {
  await mockApp(page);
  await page.goto('/system/roles');
  await page.evaluate(() => { document.body.style.overflow = 'scroll'; document.body.style.touchAction = 'pan-y'; });
  const opener = page.getByRole('button', { name: /新建角色$/ });
  await opener.focus();
  await opener.click();
  const dialog = page.getByRole('dialog', { name: '创建角色', exact: true });
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(dialog).toHaveAttribute('aria-labelledby', /.+/);
  await expect(dialog.getByRole('textbox', { name: '角色名称' })).toBeFocused();
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('hidden');
  const last = dialog.getByRole('button', { name: /^确\s*定$/, exact: true });
  await last.focus();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('textbox', { name: '角色名称' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(last).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect.poll(() => page.evaluate(() => ({ overflow: document.body.style.overflow, touchAction: document.body.style.touchAction })))
    .toEqual({ overflow: 'scroll', touchAction: 'pan-y' });
});

test('Select body portal keeps focus and consumes Escape before its parent sheet', async ({ page }) => {
  await mockApp(page);
  await memberAction(page, '改等级');
  const dialog = page.getByRole('dialog', { name: '修改会员等级 · alice-login（ID 7）', exact: true });
  const select = dialog.getByRole('combobox', { name: /会员等级/ });
  await select.press('ArrowDown');
  const option = page.locator('.ant-select-item-option').filter({ hasText: '专业会员 (¥50)' });
  await expect(option).toBeVisible();
  await select.press('ArrowDown');
  await select.press('Enter');
  await expect(dialog).toContainText('专业会员 (¥50)');
  await select.press('ArrowDown');
  await expect(select).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(select).toHaveAttribute('aria-expanded', 'false');
  await expect(dialog).toBeVisible();
  await expect(page.locator('.ant-select-dropdown:visible')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('a cancelled drag returns the sheet to its position and preserves the next close animation', async ({ page }) => {
  await mockApp(page);
  await page.goto('/system/roles');
  await page.getByRole('button', { name: /新建角色$/ }).click();
  const dialog = page.getByRole('dialog', { name: '创建角色', exact: true });
  await expect(dialog).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
  const handle = dialog.locator(':scope > div').first();
  await handle.dispatchEvent('touchstart', { touches: [{ identifier: 1, clientX: 100, clientY: 100 }] });
  await handle.dispatchEvent('touchmove', { touches: [{ identifier: 1, clientX: 100, clientY: 140 }] });
  await expect(dialog).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 40)');
  await handle.dispatchEvent('touchcancel');
  await expect(dialog).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
  await expect(dialog).toHaveCSS('transition-duration', '0.35s');
  await expect(dialog).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('hidden');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('');
});

test('Escape respects the parent pending lock until the server completes', async ({ page }) => {
  let pending: Route | undefined;
  await mockApp(page, route => { pending = route; });
  const opener = await memberAction(page, '充值');
  const dialog = page.getByRole('dialog', { name: '充值余额 · alice-login（ID 7）', exact: true });
  await dialog.getByRole('spinbutton', { name: /充值金额（元）/ }).fill('0.29');
  await dialog.getByRole('button', { name: /确认保存$/ }).click();
  await expect.poll(() => Boolean(pending)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^取\s*消$/, exact: true })).toBeDisabled();
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('hidden');
  await pending!.fulfill({ json: envelope('充值成功') });
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('top sheet alone traps focus and releasing a closing sibling keeps the body locked', async ({ page }) => {
  await mockApp(page);
  await page.goto('/system/roles');
  await page.getByRole('button', { name: /新建角色$/ }).click();
  const first = page.getByRole('dialog', { name: '创建角色', exact: true });
  await expect(first).toBeVisible();
  // Exercise a second real sheet on the same page while the first one exits.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '审核员 的更多操作', exact: true }).evaluate(element => (element as HTMLElement).click());
  await page.getByRole('menuitem', { name: /菜单权限$/ }).evaluate(element => (element as HTMLElement).click());
  const second = page.getByRole('dialog', { name: '管理角色菜单权限 - 审核员', exact: true });
  await expect(second).toBeVisible();
  await expect(first).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('hidden');
  for (let index = 0; index < 6; index++) {
    await page.keyboard.press('Tab');
    await expect.poll(() => second.evaluate(element => element.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(second).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
});

test('only the top of two open sheets handles keyboard and closing it restores focus to the lower sheet', async ({ page }) => {
  await mockApp(page);
  await page.goto('/system/roles');
  const opener = page.getByRole('button', { name: /新建角色$/ });
  await opener.focus();
  await opener.click();
  const lower = page.getByRole('dialog', { name: '创建角色', exact: true });
  await expect(lower.getByRole('textbox', { name: '角色名称' })).toBeFocused();
  await page.getByRole('button', { name: '审核员 的更多操作', exact: true }).evaluate(element => (element as HTMLElement).click());
  await page.getByRole('menuitem', { name: /菜单权限$/ }).evaluate(element => (element as HTMLElement).click());
  const upper = page.getByRole('dialog', { name: '管理角色菜单权限 - 审核员', exact: true });
  await expect(upper).toBeVisible();
  for (let index = 0; index < 6; index++) {
    await page.keyboard.press('Tab');
    await expect.poll(() => upper.evaluate(element => element.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(upper).toHaveCount(0);
  await expect(lower).toBeVisible();
  await expect.poll(() => lower.evaluate(element => element.contains(document.activeElement))).toBe(true);
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('hidden');
  await page.keyboard.press('Escape');
  await expect(lower).toHaveCount(0);
  await expect(opener).toBeFocused();
});
