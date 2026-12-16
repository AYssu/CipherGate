import { expect, test, type Page } from '@playwright/test';

const envelope = (data: unknown) => ({ success: true, code: 200, data });
const protectedPath = (path: string) => /^\/(?:dashboard|activity|doc)(?:\/|$)/.test(path);

async function bindingApi(page: Page, rejectConfirmation = false,
  options: { mailReady?: boolean; canConfigureMail?: boolean } = {}) {
  const requests: string[] = [];
  const sends: unknown[] = [];
  const confirmations: unknown[] = [];
  const mailSetups: unknown[] = [];
  let mailReady = options.mailReady ?? true;
  let verified = false;
  await page.context().route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname.slice(4);
    requests.push(path);
    if (path === '/csrf') {
      await route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'binding-test-csrf' } });
      return;
    }
    let data: unknown = [];
    if (path === '/user/info') {
      // An email imported from GitHub must not bypass the server's verification flag.
      data = { id: 7, githubId: 'github-owner', login: 'owner', name: 'Owner',
        email: verified ? 'owner@example.test' : 'github-import@example.test',
        emailBindingRequired: !verified, emailBoundAt: verified ? '2026-12-16T10:00:00' : null,
        roles: [{ roleCode: options.canConfigureMail ? 'SUPER_ADMIN' : 'USER' }], menus: [] };
    }
    if (path === '/user/email-binding/options') data = { mailReady, canConfigureMail: options.canConfigureMail ?? false };
    if (path === '/user/email-binding/mail-setup') {
      mailSetups.push(route.request().postDataJSON());
      mailReady = true;
    }
    if (path === '/user/email-binding/send-code') {
      if (!mailReady) {
        await route.fulfill({ status: 400, json: { success: false, code: 400, message: '邮件服务暂不可用' } });
        return;
      }
      sends.push(route.request().postDataJSON());
    }
    if (path === '/user/email-binding/confirm') {
      confirmations.push(route.request().postDataJSON());
      if (rejectConfirmation) {
        await route.fulfill({ status: 400, json: { success: false, code: 400, message: '验证码错误或已过期' } });
        return;
      }
      verified = true;
    }
    if (path.includes('/unread/count')) data = { total: 0, showBadge: false };
    if (path === '/dashboard/overview') data = { appCount: 0, appUserTotal: 0, licenseTotal: 0, cardLogin7d: 0, appUserWsLogin7d: 0 };
    if (path === '/dashboard/access/recent') data = { records: [], total: 0, current: 1, size: 10 };
    await route.fulfill({ json: envelope(data) });
  });
  return { requests, sends, confirmations, mailSetups };
}

test('unverified GitHub account is gated before dashboard, navigation and background requests', async ({ page }) => {
  await page.clock.install();
  const api = await bindingApi(page);
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: '绑定联系邮箱' })).toBeVisible();
  await expect(page.locator('.workspace')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '系统消息' })).toHaveCount(0);
  await page.clock.runFor(31_000);
  expect(api.requests.filter(protectedPath)).toEqual([]);
  expect(api.requests.filter(path => path === '/user/info')).toHaveLength(1);
});

test('invalid verification code keeps account gated without fetching protected pages', async ({ page }) => {
  const api = await bindingApi(page, true);
  await page.goto('/bind-email');
  await page.getByLabel('邮箱', { exact: true }).fill('owner@example.test');
  await page.getByRole('button', { name: '获取验证码', exact: true }).click();
  await expect.poll(() => api.sends).toEqual([{ email: 'owner@example.test' }]);
  await page.getByLabel('邮箱验证码', { exact: true }).fill('000000');
  await page.getByRole('button', { name: '验证并进入工作台' }).click();
  await expect(page.getByText('验证码错误或已过期', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '绑定联系邮箱' })).toBeVisible();
  await expect(page.locator('.workspace')).toHaveCount(0);
  expect(api.confirmations).toEqual([{ email: 'owner@example.test', code: '000000' }]);
  expect(api.requests.filter(protectedPath)).toEqual([]);
  expect(api.requests.filter(path => path === '/user/info')).toHaveLength(1);
});

test('send-code cooldown expires after 60 seconds and verified binding unlocks dashboard', async ({ page }) => {
  await page.clock.install();
  const api = await bindingApi(page);
  await page.goto('/bind-email');
  await page.getByLabel('邮箱', { exact: true }).fill('owner@example.test');
  await page.getByRole('button', { name: '获取验证码', exact: true }).click();
  await expect(page.getByRole('button', { name: '60 秒后重发' })).toBeDisabled();
  await page.clock.runFor(1_000);
  await expect(page.getByRole('button', { name: '59 秒后重发' })).toBeDisabled();
  await page.clock.runFor(59_250);
  await expect(page.getByRole('button', { name: /获取验证码$/ })).toBeEnabled();
  expect(api.sends).toHaveLength(1);
  await page.getByRole('button', { name: /获取验证码$/ }).click();
  await expect.poll(() => api.sends.length).toBe(2);
  expect(api.requests.filter(protectedPath)).toEqual([]);
  await page.getByLabel('邮箱验证码', { exact: true }).fill('123456');
  await page.getByRole('button', { name: '验证并进入工作台' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.locator('.workspace')).toBeVisible();
  await expect(page.getByRole('heading', { name: '绑定联系邮箱' })).toHaveCount(0);
  await expect.poll(() => api.requests.filter(path => path === '/user/info').length).toBe(2);
  await expect.poll(() => api.requests.some(path => path === '/dashboard/overview')).toBe(true);
  await expect.poll(() => api.requests.some(path => path === '/activity/unread/count')).toBe(true);
  expect(api.confirmations).toEqual([{ email: 'owner@example.test', code: '123456' }]);
});


test('configured SMTP hides setup from an unbound super administrator while keeping email verification available', async ({ page }, testInfo) => {
  const api = await bindingApi(page, false, { mailReady: true, canConfigureMail: true });
  await page.goto('/bind-email');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('heading', { name: '绑定联系邮箱' })).toBeVisible();
  await expect(page.getByRole('button', { name: '邮件服务设置', exact: true })).toHaveCount(0);
  await expect(page.getByText('请先设置邮件服务，再获取验证码', { exact: true })).toHaveCount(0);
  await testInfo.attach('configured-mail-binding', { body: await page.screenshot(), contentType: 'image/png' });
  await page.getByLabel('邮箱', { exact: true }).fill('owner@example.test');
  await page.getByRole('button', { name: '获取验证码', exact: true }).click();
  await expect.poll(() => api.sends).toEqual([{ email: 'owner@example.test' }]);
  expect(api.mailSetups).toEqual([]);
  expect(api.requests.filter(protectedPath)).toEqual([]);
});

test('unbound super administrator can initialize SMTP before verifying email without opening the workspace', async ({ page }) => {
  const api = await bindingApi(page, false, { mailReady: false, canConfigureMail: true });
  await page.goto('/bind-email');
  await page.getByRole('button', { name: '邮件服务设置', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '邮件服务设置', exact: true });
  await dialog.getByLabel('SMTP 主机', { exact: true }).fill('smtp.example.test');
  await dialog.getByLabel('SMTP 端口', { exact: true }).fill('587');
  await dialog.getByLabel('SMTP 用户名', { exact: true }).fill('mailer@example.test');
  await dialog.getByLabel('SMTP 密码', { exact: true }).fill('test-smtp-password');
  await dialog.getByLabel('发件邮箱', { exact: true }).fill('mailer@example.test');
  await dialog.getByRole('button', { name: /保\s*存/, exact: true }).click();
  await expect.poll(() => api.mailSetups).toEqual([{
    smtpHost: 'smtp.example.test', smtpPort: 587, smtpUsername: 'mailer@example.test',
    smtpPassword: 'test-smtp-password', fromEmail: 'mailer@example.test',
  }]);
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: '邮件服务设置', exact: true })).toHaveCount(0);
  await expect(page.getByText('请先设置邮件服务，再获取验证码', { exact: true })).toHaveCount(0);
  await expect(page.locator('.workspace')).toHaveCount(0);
  expect(api.requests.filter(protectedPath)).toEqual([]);
  await page.getByLabel('邮箱', { exact: true }).fill('owner@example.test');
  await page.getByRole('button', { name: '获取验证码', exact: true }).click();
  await expect.poll(() => api.sends).toEqual([{ email: 'owner@example.test' }]);
  await page.getByLabel('邮箱验证码', { exact: true }).fill('123456');
  await page.getByRole('button', { name: '验证并进入工作台' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.locator('.workspace')).toBeVisible();
});

test('ordinary unbound developer cannot see SMTP administration when mail is unavailable', async ({ page }) => {
  const api = await bindingApi(page, false, { mailReady: false, canConfigureMail: false });
  await page.goto('/bind-email');
  await expect(page.getByRole('heading', { name: '绑定联系邮箱' })).toBeVisible();
  await expect.poll(() => api.requests.includes('/user/email-binding/options')).toBe(true);
  await expect(page.getByRole('button', { name: '邮件服务设置', exact: true })).toHaveCount(0);
  await expect(page.locator('.workspace')).toHaveCount(0);
  expect(api.mailSetups).toEqual([]);
  expect(api.requests.filter(protectedPath)).toEqual([]);
});
