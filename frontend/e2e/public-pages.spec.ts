/// <reference lib="dom" />
import { test, expect, type Page } from '@playwright/test';
const envelope = (data: unknown) => ({ success: true, code: 200, data });
async function mock(page: Page) {
  await page.route('**/api/**', async route => {
    if (new URL(route.request().url()).pathname === '/api/csrf') {
      await route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'mock-session-csrf-token' } }); return;
    }
    const path = new URL(route.request().url()).pathname;
    let data: unknown = [];
    if (path.includes('/register/options/')) data = { id: 12, appName: '测试应用', allowedEmailDomains: [] };
    if (path === '/api/auth/email/options') data = { mailReady: true, registrationReady: true, allowedEmailDomains: [] };
    if (path.endsWith('/captcha') || path.endsWith('/challenge')) data = { captchaId: 'captcha', image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6V8AAAAASUVORK5CYII=' };
    if (path.endsWith('/recovery/apps')) data = [{ appId: 1, appName: '我的应用' }];
    if (path.endsWith('/query-remaining')) data = { keyCodeMasked: 'ABCD****1234', status: 2, remainingSeconds: 86400, boundDevice: true, boundIp: false, unbindCount: 0, unbindLimit: 3, unbindRemaining: 3 };
    if (path.endsWith('/query-expire')) data = { emailMasked: 'us***@example.com', memberActive: false, remainingSeconds: 0 };
    await route.fulfill({ json: envelope(data) });
  });
}
for (const [path, title] of [
  ['/register?id=1', '创建应用账户'], ['/app-user?id=1', '用户自助管理'], ['/license?id=1', '卡密自助管理'],
  ['/portal/login', '应用用户登录'], ['/portal/recovery', '找回密码'], ['/portal/select-app', '选择应用'],
]) test(`public page ${path} supports narrow screens and keyboard navigation`, async ({ page }, info) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await mock(page);
  await page.goto(path); await page.waitForLoadState('networkidle');
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('page.png'), fullPage: true });
  await page.setViewportSize({ width: 320, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: '跳到主要内容' });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  expect(errors).toEqual([]);
});

test('registration sends the exact form values and shows a success receipt', async ({ page }) => {
  await mock(page); let submitted: unknown;
  await page.route('**/api/public/app-user/register/submit', async route => { submitted = route.request().postDataJSON(); await route.fulfill({ json: envelope(null) }); });
  await page.goto('/register?id=12');
  await page.getByLabel('账号', { exact: true }).fill('alice_1');
  await page.getByLabel('注册邮箱', { exact: true }).fill('Alice@example.com');
  await page.getByLabel('邮箱验证码', { exact: true }).fill('123456');
  await page.getByLabel('设置密码', { exact: true }).fill('password-123');
  await page.getByLabel('确认密码', { exact: true }).fill('password-123');
  await page.getByRole('button', { name: '创建账户', exact: true }).click();
  await expect(page.getByRole('heading', { name: '注册成功', exact: true })).toBeVisible();
  expect(submitted).toEqual({ appId: 12, username: 'alice_1', email: 'alice@example.com', emailCode: '123456', password: 'password-123' });
});

test('registration accepts six digits and blocks passwords exceeding the UTF-8 limit', async ({ page }) => {
  await mock(page); const submitted: unknown[] = [];
  await page.route('**/api/public/app-user/register/submit', async route => {
    submitted.push(route.request().postDataJSON());
    await route.fulfill({ json: envelope(null) });
  });
  await page.goto('/register?id=12');
  await page.getByLabel('账号', { exact: true }).fill('3636672835');
  await page.getByLabel('注册邮箱', { exact: true }).fill('test@example.com');
  await page.getByLabel('邮箱验证码', { exact: true }).fill('123456');
  await page.getByLabel('设置密码', { exact: true }).fill('密'.repeat(25));
  await page.getByLabel('确认密码', { exact: true }).fill('密'.repeat(25));
  await page.getByRole('button', { name: '创建账户', exact: true }).click();
  await expect(page.getByText('密码不能全为空格或过长，请减少字符后重试', { exact: true })).toBeVisible();
  expect(submitted).toHaveLength(0);
  await page.getByLabel('设置密码', { exact: true }).fill('123456');
  await page.getByLabel('确认密码', { exact: true }).fill('123456');
  await page.getByRole('button', { name: '创建账户', exact: true }).click();
  await expect(page.getByRole('heading', { name: '注册成功', exact: true })).toBeVisible();
  expect(submitted).toHaveLength(1);
});

test('card query binds its input, masks the secret and invalidates stale actions', async ({ page }) => {
  await mock(page); let payload: unknown;
  await page.route('**/api/public/license/query-remaining', async route => {
    payload = route.request().postDataJSON();
    await route.fulfill({ json: envelope({ keyCodeMasked: 'ABCD****1234', status: 2, remainingSeconds: 86400, boundDevice: true, boundIp: false, unbindCount: 0, unbindLimit: 3, unbindRemaining: 3 }) });
  });
  await page.goto('/license?id=12');
  const unbind = page.getByRole('button', { name: /解绑设备与 IP/ });
  await expect(unbind).toHaveCount(0);
  await page.getByLabel('卡密', { exact: true }).fill('abcd1234');
  await expect(page.getByLabel('卡密', { exact: true })).toHaveAttribute('type', 'password');
  await page.getByLabel('查询验证码', { exact: true }).fill('12345');
  await page.getByRole('button', { name: /查\s*询$/ }).click();
  await expect(page.getByText('ABCD****1234', { exact: true })).toBeVisible();
  expect(payload).toEqual({ appId: 12, keyCode: 'ABCD1234', captchaId: 'captcha', captchaCode: '12345' });
  await expect(unbind).toBeEnabled();
  await page.getByLabel('卡密', { exact: true }).fill('changed');
  await expect(unbind).toHaveCount(0);
  await expect(page.getByText('ABCD****1234', { exact: true })).not.toBeVisible();
});

test('recovery progresses with labelled fields and submits the selected application', async ({ page }) => {
  await mock(page); let payload: unknown;
  await page.route('**/api/portal/auth/recovery/reset-password', async route => { payload = route.request().postDataJSON(); await route.fulfill({ json: envelope(null) }); });
  await page.goto('/portal/recovery');
  await page.getByLabel('注册邮箱', { exact: true }).fill('user@example.com');
  await page.getByLabel('图形验证码', { exact: true }).fill('1234');
  await page.getByRole('button', { name: '发送验证码', exact: true }).click();
  await expect(page.getByText('验证码已发送至 user@example.com')).toBeVisible();
  await page.getByLabel('邮箱验证码', { exact: true }).fill('123456');
  await page.getByRole('button', { name: '验证邮箱', exact: true }).click();
  await page.getByRole('combobox', { name: '需要重置的应用' }).click();
  await page.getByRole('combobox', { name: '需要重置的应用' }).press('ArrowDown');
  await page.getByRole('combobox', { name: '需要重置的应用' }).press('Enter');
  await page.getByLabel('新密码', { exact: true }).fill('new-password');
  await page.getByRole('button', { name: '重置密码', exact: true }).click();
  await expect(page).toHaveURL(/\/portal\/login$/);
  expect(payload).toEqual({ email: 'user@example.com', verifyCode: '123456', appId: 1, newPassword: 'new-password' });
});

test('damaged application selection storage offers login recovery', async ({ page }) => {
  await mock(page);
  await page.addInitScript(() => localStorage.setItem('portal_apps', '{invalid'));
  await page.goto('/portal/select-app');
  await expect(page.getByText('登录信息已失效', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '请重新登录后选择应用' })).toBeVisible();
});

test('application selection uses the temporary session and blocks duplicate submissions', async ({ page }) => {
  await mock(page);
  await page.addInitScript(() => {
    localStorage.setItem('portal_temp_token', 'temporary-session');
    localStorage.setItem('portal_apps', JSON.stringify([{ appId: 12, appName: '应用甲' }, { appId: 13, appName: '应用乙' }]));
  });
  let finish: (() => Promise<void>) | undefined;
  let attempts = 0;
  await page.route('**/api/portal/auth/select-app?appId=12', async route => {
    attempts++;
    expect(route.request().headers().authorization).toBe('Bearer temporary-session');
    finish = () => route.fulfill({ json: envelope('selected-session') });
  });
  await page.goto('/portal/select-app');
  await page.getByRole('button', { name: '进入应用甲', exact: true }).click();
  await expect(page.getByRole('button', { name: '进入应用乙', exact: true })).toBeDisabled();
  await expect.poll(() => finish !== undefined).toBe(true);
  await finish!();
  await expect(page).toHaveURL(/\/portal\/dashboard$/);
  expect(attempts).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem('portal_token'))).toBe('selected-session');
  expect(await page.evaluate(() => localStorage.getItem('portal_app_id'))).toBe('12');
  expect(await page.evaluate(() => localStorage.getItem('portal_temp_token'))).toBeNull();
});


test('public membership query requires password and an action-scoped challenge', async ({ page }) => {
  await mock(page); let payload: unknown;
  await page.route('**/api/public/app-user/self/query-expire', async route => {
    payload = route.request().postDataJSON();
    await route.fulfill({ json: envelope({ emailMasked: 'us***@example.com', memberActive: false, remainingSeconds: 0 }) });
  });
  await page.goto('/app-user?id=12');
  await page.getByLabel('邮箱', { exact: true }).fill('user@example.com');
  await page.getByRole('button', { name: /查\s*询$/ }).click();
  expect(payload).toBeUndefined();
  await page.getByLabel('账号密码', { exact: true }).fill('password-123');
  await page.getByLabel('图形验证码', { exact: true }).fill('12345');
  await page.getByRole('button', { name: /查\s*询$/ }).click();
  await expect(page.getByText('us***@example.com', { exact: true })).toBeVisible();
  expect(payload).toEqual({ appId: 12, email: 'user@example.com', password: 'password-123', captchaId: 'captcha', captchaCode: '12345' });
});

test('public route does not load management editors or charts', async ({ page }) => {
  const scripts: string[] = [];
  page.on('request', request => { if (request.resourceType() === 'script') scripts.push(new URL(request.url()).pathname); });
  await mock(page); await page.goto('/license?id=12'); await page.waitForLoadState('networkidle');
  expect(scripts.some(path => /(?:DocManagement|Dashboard|echarts|codemirror|md-editor)/i.test(path))).toBe(false);
  expect(scripts.some(path => /LicenseSelfServicePage/.test(path))).toBe(true);
});

test('failed login preserves an existing unrelated portal session', async ({ page }) => {
  await mock(page);
  await page.addInitScript(() => { localStorage.setItem('portal_token', 'existing-session'); localStorage.setItem('portal_app_id', '12'); });
  await page.route('**/api/portal/auth/login', async route => route.fulfill({ status: 401, json: { code: 401, message: '邮箱或密码错误' } }));
  await page.goto('/portal/login');
  await page.getByPlaceholder('请输入注册邮箱').fill('other@example.com');
  await page.getByPlaceholder('请输入密码', { exact: true }).fill('wrong-password');
  await page.getByPlaceholder('验证码', { exact: true }).fill('1234');
  await page.getByRole('button', { name: /登\s*录/, exact: true }).click();
  await expect(page.getByText('邮箱或密码错误', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('portal_token'))).toBe('existing-session');
  expect(await page.evaluate(() => localStorage.getItem('portal_app_id'))).toBe('12');
});

test('home login binds captcha and exchanges a selection ticket for the string session response', async ({ page }) => {
  await mock(page);
  let loginPayload: unknown;
  await page.route('**/api/portal/auth/login', async route => {
    loginPayload = route.request().postDataJSON();
    await route.fulfill({ json: envelope({ token: 'temporary-home-ticket', needSelectApp: true, apps: [{ appId: 1, appName: '测试应用' }, { appId: 2, appName: '其他应用' }] }) });
  });
  await page.route('**/api/portal/auth/select-app?appId=1', async route => {
    expect(route.request().headers().authorization).toBe('Bearer temporary-home-ticket');
    await route.fulfill({ json: envelope('formal-home-session') });
  });
  await page.goto('/');
  await page.getByRole('button', { name: /应用用户登录|用户登录/ }).first().click();
  const dialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: '应用用户登录', exact: true }) });
  await dialog.getByPlaceholder('邮箱地址').fill('user@example.com');
  await dialog.getByPlaceholder('密码', { exact: true }).fill('valid-password');
  await dialog.getByPlaceholder('验证码', { exact: true }).fill('1234');
  await dialog.getByRole('button', { name: /登\s*录/, exact: true }).click();
  await page.getByRole('button', { name: '进入测试应用', exact: true }).click();
  await expect(page).toHaveURL(/\/portal\/dashboard$/);
  expect(loginPayload).toEqual({ email: 'user@example.com', password: 'valid-password', captchaCode: '1234', captchaId: 'captcha' });
  expect(await page.evaluate(() => localStorage.getItem('portal_token'))).toBe('formal-home-session');
  expect(await page.evaluate(() => localStorage.getItem('portal_app_id'))).toBe('1');
});


test('membership and recharge tabs preserve separate forms without redeeming', async ({ page }) => {
  await mock(page);
  const redemptions: unknown[] = [];
  await page.route('**/api/public/app-user/self/redeem-license', async route => {
    redemptions.push(route.request().postDataJSON());
    await route.fulfill({ json: envelope(null) });
  });
  await page.goto('/app-user?id=12');
  await expect(page.getByRole('tab', { name: '会员查询' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('充值邮箱', { exact: true })).not.toBeVisible();
  await page.getByLabel('邮箱', { exact: true }).fill('query@example.com');
  await page.getByLabel('账号密码', { exact: true }).fill('password-123');
  await page.getByRole('tab', { name: '卡密充值' }).click();
  await expect(page.getByLabel('账号密码', { exact: true })).not.toBeVisible();
  await page.getByLabel('充值邮箱', { exact: true }).fill('recharge@example.com');
  await page.getByLabel('充值卡密', { exact: true }).fill('KEEP-THIS-CARD');
  await page.getByRole('tab', { name: '会员查询' }).click();
  await expect(page.getByLabel('邮箱', { exact: true })).toHaveValue('query@example.com');
  await expect(page.getByLabel('账号密码', { exact: true })).toHaveValue('password-123');
  await page.getByRole('tab', { name: '卡密充值' }).click();
  await expect(page.getByLabel('充值邮箱', { exact: true })).toHaveValue('recharge@example.com');
  await expect(page.getByLabel('充值卡密', { exact: true })).toHaveValue('KEEP-THIS-CARD');
  await page.setViewportSize({ width: 320, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(redemptions).toEqual([]);
});

test('homepage keeps both login paths visible and links each scenario to its own guide', async ({ page, isMobile }) => {
  await mock(page);
  if (isMobile) await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/');
  const hero = page.locator('.home-hero');
  const developer = hero.getByRole('button', { name: '开发者登录', exact: true });
  await expect(developer).toBeInViewport();
  await expect(hero.getByRole('button', { name: '应用用户登录', exact: true })).toBeInViewport();
  await developer.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: '密码登录' }).click();
  await expect(dialog.getByLabel('邮箱或账号')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  if (isMobile) await page.getByRole('button', { name: '展开网站导航' }).click();
  await page.getByRole('navigation', { name: '网站导航' }).getByRole('link', { name: '应用场景' }).click();
  await expect(page).toHaveURL(/#scenarios$/);
  for (const [title, result, guide] of [
    ['应用会员续费', '已续费', 'portal/recharge.html'],
    ['客户端版本更新', '可下载', 'developer/application.html'],
    ['桌面软件激活', '已激活', 'developer/license.html'],
  ]) {
    const section = page.getByRole('region', { name: '应用场景' });
    await section.getByRole('button', { name: title }).click();
    await expect(section.getByRole('button', { name: title })).toHaveAttribute('aria-pressed', 'true');
    await expect(section.getByRole('figure')).toContainText(result);
    await expect(section.getByRole('link')).toHaveAttribute('href', `/docs/${guide}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('touch scroll changes the displayed use case and reduced motion keeps the diagram static', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Touch gesture on mobile Chromium');
  await mock(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const rail = page.locator('.scene-track');
  await rail.scrollIntoViewIfNeeded();
  const box = (await rail.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const point = (fraction: number) => [{ x: box.x + box.width * fraction, y: box.y + box.height / 2 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(.87) });
  for (const x of [.78, .67, .56, .45, .34, .23, .12]) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(x) });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.getByRole('button', { name: '应用会员续费' })).toHaveAttribute('aria-pressed', 'true');
  await expect(rail.getByRole('figure')).toContainText('已续费');
  await page.locator('#integration').scrollIntoViewIfNeeded();
  await expect(page.locator('#integration')).toHaveAttribute('data-visible', 'true');
  await expect(page.locator('.map-pulses')).toHaveCSS('animation-name', 'none');
});

test('footer links only configured site records to official query services', async ({ page }) => {
  await mock(page);
  await page.goto('/');
  const footer = page.getByRole('contentinfo');
  await expect(footer).toBeVisible();
  await expect(footer.locator('.home-registrations')).toHaveCount(0);
  await page.route('**/api/config/public/site-info', route => route.fulfill({ json: envelope({
    icpRecordNo: ' 测ICP备00000000号-1 ', publicSecurityRecordNo: '测公网安备 00000000000000 号', icpLicenseNo: '测ICP证000000号',
  }) }));
  await page.reload();
  for (const [name, href] of [
    ['测ICP备00000000号-1', 'https://beian.miit.gov.cn/#/Integrated/index'],
    ['测公网安备 00000000000000 号', 'https://beian.mps.gov.cn/#/query/webSearch?code=00000000000000'],
    ['测ICP证000000号', 'https://dxzhgl.miit.gov.cn/'],
  ]) {
    const link = footer.getByRole('link', { name, exact: true });
    await expect(link).toHaveAttribute('href', href);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /noopener/);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const permanent of [false, true]) test(`card query distinguishes unactivated regular and permanent cards: ${permanent}`, async ({ page }) => {
  await mock(page);
  await page.route('**/api/public/license/query-remaining', route => route.fulfill({ json: envelope({
    keyCodeMasked: 'ABCD****1234', status: 1, permanent, remainingSeconds: permanent ? -1 : null,
    boundDevice: false, boundIp: false, unbindCount: 0, unbindLimit: 0, unbindRemaining: -1,
  }) }));
  await page.goto('/license?id=12');
  await page.getByLabel('卡密', { exact: true }).fill('abcd1234');
  await page.getByLabel('查询验证码', { exact: true }).fill('12345');
  await page.getByRole('button', { name: /查\s*询$/ }).click();
  await expect(page.getByText('ABCD****1234', { exact: true })).toBeVisible();
  await expect(page.getByText(permanent ? '永久' : '尚未激活', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(permanent ? '尚未激活' : '永久', { exact: true })).toHaveCount(0);
});
