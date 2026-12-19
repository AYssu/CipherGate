import { expect, test, type Page } from '@playwright/test';

const ok = (data: unknown) => ({ success: true, code: 200, data });
const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6V8AAAAASUVORK5CYII=';
async function mock(page: Page, options: { mailReady?: boolean; failPolicy?: boolean } = {}) {
  const writes: { path: string; data: Record<string, unknown> }[] = [];
  let policyAttempts = 0;
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname.slice(4);
    if (path === '/csrf') { await route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'email-auth-test' } }); return; }
    if (['POST', 'PUT'].includes(route.request().method())) writes.push({ path, data: route.request().postDataJSON() });
    let data: unknown = [];
    if (path === '/config/init/status') data = { initialized: true };
    if (path === '/config/public/site-info') data = {};
    if (path === '/auth/email/options') data = { mailReady: options.mailReady ?? true, registrationReady: true, allowedEmailDomains: ['qq.com', 'example.test'] };
    if (path === '/public/challenge') data = { captchaId: 'email-auth-image', image };
    if (path.startsWith('/public/app-user/register/options/')) data = { id: 12, appName: '测试应用', allowedEmailDomains: ['qq.com'] };
    if (path === '/user/info') data = { id: 7, name: '邮箱用户', login: 'email_internal_opaque', email: 'owner@example.test', emailBoundAt: '2026-12-19T10:00:00', githubId: null, status: 1, roles: [{ roleCode: 'SUPER_ADMIN' }], menus: [] };
    if (path.includes('/unread/count')) data = { total: 0, showBadge: false };
    if (path === '/config/settings') data = {};
    if (path === '/applications') data = { records: [{ id: 12, ownerId: 7, appName: '邮箱规则应用', businessModel: 1, status: 1, registrationEmailDomains: 'qq.com' }], total: 1, current: 1, size: 10 };
    if (path === '/config/developer-registration') {
      if (route.request().method() === 'GET') {
        policyAttempts++;
        if (options.failPolicy && policyAttempts === 1) { await route.fulfill({ status: 503, json: { message: 'private error' } }); return; }
      }
      data = { allowedEmailDomains: 'qq.com\nexample.test' };
    }
    if (path === '/user/github-binding/start') data = { authorizationUrl: '/api/oauth2/authorization/github?binding=test-ticket' };
    await route.fulfill({ json: ok(data) });
  });
  return { writes };
}
async function openLogin(page: Page) {
  await page.goto('/');
  await page.locator('.home-hero').getByRole('button', { name: '开发者登录', exact: true }).click();
  return page.getByRole('dialog');
}

test('developer email registration shows policy and sends purpose-bound CAPTCHA and normalized email', async ({ page }, info) => {
  const api = await mock(page);
  const dialog = await openLogin(page);
  await dialog.getByRole('tab', { name: '邮箱注册' }).click();
  await expect(dialog.getByText('支持的邮箱后缀：qq.com、example.test')).toBeVisible();
  await dialog.getByLabel('邮箱', { exact: true }).fill('Alice@Example.test');
  await dialog.getByLabel('图形验证码', { exact: true }).fill('12345');
  await expect(dialog.getByRole('img', { name: '图形验证码图片', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '发送验证码', exact: true }).click();
  await expect.poll(() => api.writes.find(w => w.path === '/auth/email/send-code')?.data).toEqual({ email: 'alice@example.test', action: 'register', challenge: { captchaId: 'email-auth-image', captchaCode: '12345' } });
  await expect(dialog.getByRole('button', { name: '60 秒后重发' })).toBeDisabled();
  await dialog.getByLabel('邮箱验证码', { exact: true }).fill('123456');
  await dialog.getByLabel('设置密码', { exact: true }).fill('secret123');
  await dialog.getByLabel('确认密码', { exact: true }).fill('secret123');
  await info.attach('developer-register', { body: await page.screenshot(), contentType: 'image/png' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await dialog.getByRole('button', { name: '注册开发者账号', exact: true }).click();
  await expect(dialog.getByRole('tab', { name: '密码登录' })).toHaveAttribute('aria-selected', 'true');
  expect(api.writes.find(w => w.path === '/auth/email/register')?.data).toEqual({ email: 'alice@example.test', code: '123456', password: 'secret123' });
});

test('mail unavailability blocks email registration and recovery while GitHub remains available', async ({ page }) => {
  const api = await mock(page, { mailReady: false });
  const dialog = await openLogin(page);
  await dialog.getByRole('tab', { name: '邮箱注册' }).click();
  await expect(dialog.getByRole('button', { name: '注册开发者账号' })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: '发送验证码' })).toBeDisabled();
  await dialog.getByRole('tab', { name: 'GitHub', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '使用 GitHub 登录' })).toBeEnabled();
  expect(api.writes).toEqual([]);
});

test('developer recovery has its own purpose and returns to password login', async ({ page }) => {
  const api = await mock(page);
  const dialog = await openLogin(page);
  await dialog.getByRole('button', { name: '忘记密码？' }).click();
  await dialog.getByLabel('邮箱', { exact: true }).fill('old@example.test');
  await dialog.getByLabel('图形验证码', { exact: true }).fill('12345');
  await dialog.getByRole('button', { name: '发送验证码', exact: true }).click();
  await dialog.getByLabel('邮箱验证码', { exact: true }).fill('123456');
  await dialog.getByLabel('新密码', { exact: true }).fill('secret123');
  await dialog.getByLabel('确认密码', { exact: true }).fill('secret123');
  await dialog.getByRole('button', { name: '重置密码', exact: true }).click();
  await expect(dialog.getByRole('tab', { name: '密码登录' })).toHaveAttribute('aria-selected', 'true');
  expect(api.writes.find(w => w.path === '/auth/email/send-code')?.data.action).toBe('recover');
  expect(api.writes.find(w => w.path === '/auth/email/recover')?.data).toEqual({ email: 'old@example.test', code: '123456', password: 'secret123' });
});

test('email developer profile identifies the user and requires current password before GitHub binding', async ({ page }, info) => {
  const api = await mock(page);
  await page.goto('/profile');
  await expect(page.getByText('邮箱账号', { exact: true })).toBeVisible();
  await expect(page.getByText('@email_internal_opaque', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '绑定 GitHub', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '绑定 GitHub', exact: true });
  await dialog.getByRole('button', { name: '前往 GitHub 验证' }).click();
  await expect(dialog.getByText('请输入当前登录密码')).toBeVisible();
  expect(api.writes).toEqual([]);
  await dialog.getByLabel('当前登录密码').fill('secret123');
  await info.attach('github-binding', { body: await page.screenshot(), contentType: 'image/png' });
  await page.route('**/api/oauth2/authorization/github?binding=*', route => route.fulfill({ contentType: 'text/html', body: 'GitHub authorization fixture' }));
  await dialog.getByRole('button', { name: '前往 GitHub 验证' }).click();
  await expect(page).toHaveURL(/binding=test-ticket$/);
  expect(api.writes.find(w => w.path === '/user/github-binding/start')?.data).toEqual({ currentPassword: 'secret123' });
});

test('password settings require verification code and consistent passwords', async ({ page }) => {
  const api = await mock(page);
  await page.goto('/profile');
  await page.getByRole('button', { name: '设置登录密码', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '设置登录密码', exact: true });
  await dialog.getByRole('button', { name: '发送验证码', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '60 秒后重发' })).toBeDisabled();
  await dialog.getByLabel('新密码', { exact: true }).fill('secret123');
  await dialog.getByLabel('确认密码', { exact: true }).fill('different');
  await dialog.getByRole('button', { name: '保存密码', exact: true }).click();
  await expect(dialog.getByText('请输入邮箱验证码')).toBeVisible();
  await expect(dialog.getByText('两次密码输入不一致')).toBeVisible();
  expect(api.writes.some(w => w.path === '/auth/set-password')).toBe(false);
});

test('developer domain rules fail closed and can be loaded and saved after retry', async ({ page }) => {
  const api = await mock(page, { failPolicy: true });
  await page.goto('/system/config#registration');
  await expect(page.getByText('注册规则读取失败，请重试后再保存')).toBeVisible();
  await expect(page.getByRole('button', { name: '保存注册规则' })).toBeDisabled();
  await page.getByRole('button', { name: /重\s*试/, exact: true }).click();
  await expect(page.getByLabel('开发者注册允许的邮箱后缀')).toHaveValue('qq.com\nexample.test');
  await page.getByLabel('开发者注册允许的邮箱后缀').fill('qq.com\nexample.com');
  await page.getByRole('button', { name: '保存注册规则' }).click();
  await expect.poll(() => api.writes.find(w => w.path === '/config/developer-registration')?.data).toEqual({ allowedEmailDomains: 'qq.com\nexample.com' });
});

test('application registration shows its own domain policy and blocks unavailable configuration', async ({ page }) => {
  await mock(page);
  await page.goto('/register?id=12');
  await expect(page.getByText('仅支持 qq.com 邮箱', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '创建账户', exact: true })).toBeEnabled();
  await page.route('**/api/public/app-user/register/options/12', route => route.fulfill({ status: 503, json: { message: 'unavailable' } }));
  await page.reload();
  await expect(page.getByText('暂时无法读取应用注册配置，请刷新后重试')).toBeVisible();
  await expect(page.getByRole('button', { name: '创建账户', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '发送验证码', exact: true })).toBeDisabled();
});

test('application editor loads and saves its separate registration domains on desktop and mobile', async ({ page, isMobile }) => {
  const api=await mock(page);
  await page.goto('/applications/list');
  await expect(page.getByRole('button', { name: '邮箱规则应用 ID 12', exact: true })).toBeVisible();
  if (isMobile) {
    await page.getByRole('button', { name: '邮箱规则应用 更多操作' }).click();
    await page.getByRole('menuitem', { name: /编辑/ }).click();
  } else await page.getByRole('button', { name: '编辑 邮箱规则应用', exact: true }).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByLabel('终端用户注册邮箱后缀')).toHaveValue('qq.com');
  await dialog.getByLabel('终端用户注册邮箱后缀').fill('qq.com\nexample.test');
  await dialog.getByRole('button', { name: /确\s*定/, exact: true }).click();
  await expect.poll(() => api.writes.find(w => w.path === '/applications/12')?.data.registrationEmailDomains).toBe('qq.com\nexample.test');
});
