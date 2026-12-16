import { expect, test, type Page, type Route } from '@playwright/test';

const ok = (data: unknown) => ({ success: true, code: 200, data });
const member = { id: 1, userId: 7, levelId: 1, balance: 0, appUsed: 1, licenseUsed: 0, userRegisterUsed: 0,
  trafficUsed: 0, extraAppQuota: 0, extraLicenseQuota: 0, extraUserRegisterQuota: 0, extraTrafficQuota: 0,
  inviteCount: 0, consecutiveCheckinDays: 0, totalCheckinDays: 0 };
const level = { id: 1, level: 1, levelName: '基础会员', price: 0, appQuota: 10, licenseQuota: 100,
  userRegisterQuota: 100, trafficQuota: 1024, durationDays: 30, description: '基础额度', status: 1 };
const apps = [{ appId: 101, appName: '应用甲' }, { appId: 102, appName: '应用乙' }];
const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6V8AAAAASUVORK5CYII=';

async function setup(page: Page, handle?: (route: Route, path: string) => Promise<boolean>) {
  const selections: { appId: string | null; bearer?: string }[] = [];
  await page.context().route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname.slice(4);
    if (path === '/csrf') { await route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'context-csrf' } }); return; }
    if (path === '/portal/auth/select-app') selections.push({ appId: url.searchParams.get('appId'), bearer: request.headers().authorization });
    if (handle && await handle(route, path)) return;
    let data: unknown = [];
    if (path === '/user/info') data = { id: 7, name: 'Owner', login: 'owner', emailBindingRequired: false, roles: [{ roleCode: 'SUPER_ADMIN' }], menus: [] };
    if (path.includes('/unread/count')) data = { total: 0, showBadge: false };
    if (path === '/user/membership/info') data = member;
    if (path === '/membership/levels/public') data = [level];
    if (path === '/user/invite/stats') data = { enabled: true, rewardAmount: 0, maxInviteCount: 20, inviteCount: 0 };
    if (path === '/portal/auth/captcha') data = { captchaId: 'captcha-context', image };
    if (path === '/portal/auth/login') data = { needSelectApp: true, token: 'verified-selection-ticket', apps };
    if (path === '/portal/auth/select-app') data = 'formal-selected-session';
    if (path === '/portal/settings/profile') data = { id: 17, email: 'user@example.test', username: 'app-user', nickname: null };
    if (path === '/portal/membership/info') data = { appId: 102, memberActive: true, memberStatus: 'ACTIVE', memberExpiresAt: '2027-01-01T00:00:00', trialActive: false };
    if (path === '/portal/dashboard/stats') data = { totalLoginCount: 0, portalLoginCount: 0, appLoginCount: 0, boundDeviceCount: 0, loginTrend: [], ipDistribution: [] };
    if (path === '/portal/dashboard/login-history') data = { records: [], total: 0, current: 1, size: 10 };
    await route.fulfill({ json: ok(data) });
  });
  return selections;
}
async function submitLogin(page: Page, appId: number) {
  await page.goto(`/portal/login?appId=${appId}`);
  await page.getByPlaceholder('请输入注册邮箱').fill('user@example.test');
  await page.getByPlaceholder('请输入密码', { exact: true }).fill('password-123');
  await page.getByPlaceholder('验证码', { exact: true }).fill('1234');
  const login = page.getByRole('button', { name: /^登\s*录$/, exact: true });
  await expect(login).toBeEnabled();
  await login.evaluate(button => { (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click(); });
}
async function oldSession(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('portal_token', 'previous-unrelated-session');
    localStorage.setItem('portal_app_id', '77'); localStorage.setItem('portal_app_name', '原应用');
  });
}

test('membership failure has explicit recovery without inventing a balance or quota', async ({ page }) => {
  let fail = true;
  await setup(page, async (route, path) => {
    if (path === '/user/membership/info' && fail) { await route.fulfill({ status: 503, json: { success: false, message: '会员信息暂不可用' } }); return true; }
    return false;
  });
  await page.goto('/user/membership');
  await expect(page.getByRole('alert').filter({ has: page.getByRole('button', { name: '重新加载', exact: true }) })).toBeVisible();
  await expect(page.getByText('账户余额', { exact: true })).toHaveCount(0);
  await expect(page.getByText('额度使用详情', { exact: true })).toHaveCount(0);
  fail = false; await page.getByRole('button', { name: '重新加载', exact: true }).click();
  await expect(page.getByText('账户余额', { exact: true })).toBeVisible();
  await expect(page.getByText('额度使用详情', { exact: true })).toBeVisible();
});

test('invite failure shows unknown rather than default rewards; retry preserves a configured zero reward', async ({ page }) => {
  let fail = true;
  await setup(page, async (route, path) => {
    if (path === '/user/invite/stats' && fail) { await route.fulfill({ status: 503, json: { success: false, message: '邀请信息暂不可用' } }); return true; }
    return false;
  });
  await page.goto('/user/membership');
  await expect(page.getByRole('alert').filter({ has: page.getByRole('button', { name: '重新加载邀请信息', exact: true }) })).toBeVisible();
  await expect(page.getByText('账户余额', { exact: true })).toBeVisible();
  await expect(page.getByText('已邀请人数', { exact: true })).toHaveCount(0);
  await page.getByText('Lv.1', { exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: /会员等级对比/ });
  await expect(dialog).toBeVisible(); await expect(dialog.getByText(/余额奖励|邀请好友注册即可|¥3\.00/)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  fail = false; await page.getByRole('button', { name: '重新加载邀请信息', exact: true }).click();
  await expect(page.getByText('已邀请人数', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert').filter({ has: page.getByRole('button', { name: '重新加载邀请信息', exact: true }) })).toHaveCount(0);
  await page.getByText('Lv.1', { exact: true }).first().click();
  await expect(dialog).toBeVisible(); await expect(dialog.getByText(/余额奖励|¥3\.00/)).toHaveCount(0);
});

test('registration application context selects only its verified grant and commits the returned session once', async ({ page }) => {
  await oldSession(page);
  let pending: Route | undefined, loginCount = 0;
  const selections = await setup(page, async (route, path) => {
    if (path === '/portal/auth/login') loginCount++;
    if (path === '/portal/auth/select-app') { pending = route; return true; }
    return false;
  });
  await submitLogin(page, 102);
  await expect.poll(() => Boolean(pending)).toBe(true);
  expect(loginCount).toBe(1); expect(selections).toEqual([{ appId: '102', bearer: 'Bearer verified-selection-ticket' }]);
  expect(await page.evaluate(() => localStorage.getItem('portal_app_id'))).toBe('77');
  await pending!.fulfill({ json: ok('formal-context-session') });
  await expect(page).toHaveURL(/\/portal\/dashboard$/);
  expect(await page.evaluate(() => localStorage.getItem('portal_token'))).toBe('formal-context-session');
  expect(await page.evaluate(() => localStorage.getItem('portal_app_id'))).toBe('102');
  expect(await page.evaluate(() => localStorage.getItem('portal_app_name'))).toBe('应用乙');
  expect(await page.evaluate(() => localStorage.getItem('portal_temp_token'))).toBeNull();
});

test('failed contextual selection restores the previous token and keeps verified choices for retry', async ({ page }) => {
  await oldSession(page);
  const selections = await setup(page, async (route, path) => {
    if (path === '/portal/auth/select-app') { await route.fulfill({ status: 503, json: { success: false, message: '选择暂不可用' } }); return true; }
    return false;
  });
  await submitLogin(page, 102);
  await expect(page).toHaveURL(/\/portal\/select-app$/);
  await expect(page.getByRole('button', { name: '进入应用甲', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '进入应用乙', exact: true })).toBeVisible();
  expect(selections).toEqual([{ appId: '102', bearer: 'Bearer verified-selection-ticket' }]);
  expect(await page.evaluate(() => localStorage.getItem('portal_token'))).toBe('previous-unrelated-session');
  expect(await page.evaluate(() => localStorage.getItem('portal_app_id'))).toBe('77');
  expect(await page.evaluate(() => localStorage.getItem('portal_temp_token'))).toBe('verified-selection-ticket');
});

test('unverified application query never grants access and leaves the verified multi-app choices', async ({ page }) => {
  await oldSession(page); const selections = await setup(page);
  await submitLogin(page, 999);
  await expect(page).toHaveURL(/\/portal\/select-app$/);
  await expect(page.getByText('当前邮箱和密码未验证入口应用，请选择可登录的应用', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '进入应用甲', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '进入应用乙', exact: true })).toBeVisible();
  expect(selections).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('portal_token'))).toBe('previous-unrelated-session');
  expect(await page.evaluate(() => localStorage.getItem('portal_app_id'))).toBe('77');
});

test('single-app mismatch requires explicit confirmation rather than silently entering a different app', async ({ page }) => {
  await oldSession(page);
  const selections = await setup(page, async (route, path) => {
    if (path === '/portal/auth/login') { await route.fulfill({ json: ok({ needSelectApp: false, token: 'verified-single-session', apps: [apps[0]] }) }); return true; }
    return false;
  });
  await submitLogin(page, 999);
  await expect(page.getByText('当前邮箱和密码未验证入口应用。您可以检查账号或密码，也可以确认进入下方可登录的应用。', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/portal\/login\?appId=999$/);
  expect(selections).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('portal_token'))).toBe('previous-unrelated-session');
  await page.getByRole('button', { name: '继续登录应用甲', exact: true }).click();
  await expect(page).toHaveURL(/\/portal\/dashboard$/);
  expect(await page.evaluate(() => localStorage.getItem('portal_token'))).toBe('verified-single-session');
  expect(await page.evaluate(() => localStorage.getItem('portal_app_id'))).toBe('101');
});
