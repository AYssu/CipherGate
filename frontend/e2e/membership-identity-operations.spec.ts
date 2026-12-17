import { expect, test, type Page, type Route } from '@playwright/test';

const envelope = (data: unknown) => ({ success: true, code: 200, data });
const member = (id: number, login: string, name: string, email: string) => ({
  id: id + 100, userId: id, levelId: 1, levelName: '基础会员', userLogin: login, userName: name, userEmail: email,
  userStatus: 1, identityAvailable: true, balance: 100, appUsed: 2, appTotal: -1, licenseUsed: 0, licenseTotal: -1,
  userRegisterUsed: 10, userRegisterTotal: -1, trafficUsed: 0, trafficTotal: -1,
  extraAppQuota: 30, extraLicenseQuota: 0, extraUserRegisterQuota: 50, extraTrafficQuota: 0,
  memberExpiresAt: '2030-01-01T00:00:00', createdAt: '2026-01-01T00:00:00',
});
const members = [member(7, 'alice-login', '张甲', 'alice@example.test'), member(8, 'bob-login', '王乙', 'bob@example.test'),
  { ...member(99, '', '', ''), identityAvailable: false }];
type Write = { path: string; body: unknown; key: string | undefined };

async function api(page: Page, handle?: (route: Route, path: string) => Promise<boolean>) {
  const writes: Write[] = [];
  await page.context().route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api/, '');
    if (path === '/csrf') { await route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'member-ops-csrf' } }); return; }
    if (path.startsWith('/membership/users/') && ['POST', 'PUT'].includes(request.method())) {
      writes.push({ path, body: request.postDataJSON(), key: request.headers()['idempotency-key'] });
    }
    if (handle && await handle(route, path)) return;
    let data: unknown = [];
    if (path === '/user/info') data = { id: 1, login: 'owner', name: 'Owner', emailBindingRequired: false, roles: [{ roleCode: 'SUPER_ADMIN' }], menus: [] };
    if (path.includes('/unread/count')) data = { total: 0, showBadge: false };
    if (path === '/membership/users') data = members;
    if (path === '/membership/levels') data = [{ id: 1, levelName: '基础会员', price: 25 }];
    if (path === '/config/public/invite-status') data = { enabled: true };
    await route.fulfill({ json: envelope(data) });
  });
  await page.goto('/membership/users');
  return writes;
}
const row = (page: Page, name: string) => page.getByRole('row').filter({ has: page.getByText(name, { exact: true }) });
const save = (page: Page) => page.getByRole('button', { name: /确认保存$/ });
async function action(page: Page, isMobile: boolean, name: string, label: string, id = name === 'alice-login' ? 7 : 8) {
  if (isMobile) {
    await page.getByRole('button', { name: `${name}（ID ${id}）的更多操作`, exact: true }).click();
    await page.getByRole('menuitem', { name: label, exact: true }).click();
  } else await row(page, name).getByRole('button', { name: label, exact: true }).click();
}

test('account, nickname, email and ID identify each user on both layouts and support search', async ({ page, isMobile }, testInfo) => {
  await api(page);
  for (const text of ['alice-login', '张甲', 'alice@example.test', '用户 ID：7', 'bob-login', '王乙', 'bob@example.test']) {
    await expect(page.getByText(text, { exact: true })).toBeVisible();
  }
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(row(page, 'alice-login')).toContainText('不限');
  await testInfo.attach('membership-identities', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  for (const search of ['bob-login', '王乙', 'bob@example.test', '8']) {
    await page.getByLabel('搜索用户', { exact: true }).fill(search);
    await expect(row(page, 'bob-login')).toBeVisible();
    await expect(row(page, 'alice-login')).toHaveCount(0);
  }
  await page.getByLabel('搜索用户', { exact: true }).fill('');
  await action(page, isMobile, 'bob-login', '详情');
  const dialog = page.getByRole('dialog', { name: '会员详情 · bob-login' });
  await expect(dialog.getByText('王乙', { exact: true })).toBeVisible();
  await expect(dialog.getByText('bob@example.test', { exact: true })).toBeVisible();
  await expect(dialog.getByText('用户 ID：8', { exact: true })).toBeVisible();
});

test('grant confirms beneficiary, sends exact fen and prevents concurrent double submission', async ({ page, isMobile }) => {
  let pending: Route | undefined;
  const writes = await api(page, async (route, path) => {
    if (path.endsWith('/grant-balance')) { pending = route; return true; }
    return false;
  });
  await expect(row(page, 'bob-login')).toBeVisible();
  await action(page, isMobile, 'bob-login', '充值');
  await expect(page.getByText('充值余额 · bob-login（ID 8）', { exact: true })).toBeVisible();
  await expect(page.getByText('bob@example.test', { exact: true }).last()).toBeVisible();
  await page.getByRole('spinbutton', { name: /充值金额（元）/ }).fill('0.29');
  await save(page).evaluate(button => { (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click(); });
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].path).toBe('/membership/users/8/grant-balance');
  expect(writes[0].body).toEqual({ amount: 29, description: '管理员充值' });
  expect(writes[0].key).toMatch(/^[a-f0-9]{32}$/);
  await expect(page.getByRole('button', { name: /^取\s*消$/, exact: true })).toBeDisabled();
  await expect(page.getByRole('spinbutton', { name: /充值金额（元）/ })).toBeDisabled();
  await pending!.fulfill({ json: envelope('充值成功') });
  await expect(save(page)).toBeHidden();
  expect(writes).toHaveLength(1);
});

test('extra quota means absolute total, shows old to new and rejects fractional values', async ({ page, isMobile }) => {
  const writes = await api(page);
  await expect(row(page, 'alice-login')).toBeVisible();
  await action(page, isMobile, 'alice-login', '改额度');
  await expect(page.getByText('修改额外额度 · alice-login（ID 7）', { exact: true })).toBeVisible();
  await page.getByRole('spinbutton', { name: /应用额外额度总额/ }).fill('12.5');
  await save(page).click();
  await expect(page.getByText('请输入非负整数', { exact: true })).toBeVisible();
  expect(writes).toHaveLength(0);
  await page.getByRole('spinbutton', { name: /应用额外额度总额/ }).fill('12');
  await expect(page.getByText('原额外额度 30 → 新额外额度 12', { exact: true })).toBeVisible();
  await save(page).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].path).toBe('/membership/users/7/extra-quota');
  expect(writes[0].body).toEqual({ extraAppQuota: 12, extraLicenseQuota: 0, extraUserRegisterQuota: 50, extraTrafficQuota: 0 });
});

test('missing identity disables all monetary and membership changes', async ({ page, isMobile }) => {
  const writes = await api(page);
  await expect(page.getByText('用户身份不可用', { exact: true })).toBeVisible();
  if (isMobile) {
    await page.getByRole('button', { name: '身份不可用（ID 99）的更多操作', exact: true }).click();
    for (const label of ['改等级', '改额度', '充值']) await expect(page.getByRole('menuitem', { name: label, exact: true })).toHaveAttribute('aria-disabled', 'true');
  } else {
    const missing = page.getByRole('row').filter({ has: page.getByText('用户 ID：99', { exact: true }) });
    for (const label of ['改等级', '改额度', '充值']) await expect(missing.getByRole('button', { name: label, exact: true })).toBeDisabled();
  }
  expect(writes).toHaveLength(0);
});

test('loading failure is visible and recoverable without pretending there are no users', async ({ page }) => {
  let fail = true;
  await api(page, async (route, path) => {
    if (fail && path === '/membership/users') {
      await route.fulfill({ status: 503, json: { code: 503, success: false, message: 'unavailable' } }); return true;
    }
    return false;
  });
  await expect(page.getByText(/用户列表加载失败：/)).toBeVisible();
  await expect(page.getByText('用户列表暂不可用，请重新加载', { exact: true })).toBeVisible();
  await expect(page.getByText('暂无用户', { exact: true })).toHaveCount(0);
  fail = false;
  await page.getByRole('button', { name: '重新加载用户', exact: true }).click();
  await expect(row(page, 'alice-login')).toBeVisible();
  fail = true;
  await page.getByRole('button', { name: '刷新用户列表', exact: true }).click();
  await expect(page.getByText(/用户列表加载失败：/)).toBeVisible();
  await expect(row(page, 'alice-login')).toBeVisible();
});

test('lost grant response locks amount and identity, checks balance then retries the same receipt', async ({ page, isMobile }) => {
  let grantAttempts = 0;
  const writes = await api(page, async (route, path) => {
    if (path.endsWith('/grant-balance') && ++grantAttempts === 1) { await route.abort('failed'); return true; }
    return false;
  });
  await expect(row(page, 'alice-login')).toBeVisible();
  await action(page, isMobile, 'alice-login', '充值');
  await page.getByRole('spinbutton', { name: /充值金额（元）/ }).fill('0.29');
  await save(page).click();
  await expect(page.getByText('本次充值结果待确认', { exact: true })).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: /充值金额（元）/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: '重试本次充值', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '查询最新余额', exact: true }).click();
  await expect(page.getByText('最新余额已读取，重试将确认原充值结果。', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '重试本次充值', exact: true }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[0].key).toBe(writes[1].key);
  expect(writes[0].body).toEqual(writes[1].body);
  expect(writes[0].path).toBe(writes[1].path);
});

test('rejected grant preserves input and key, changing amount creates a new confirmed operation', async ({ page, isMobile }) => {
  let attempts = 0;
  const writes = await api(page, async (route, path) => {
    if (path.endsWith('/grant-balance') && ++attempts <= 2) {
      await route.fulfill({ json: { code: 400, success: false, message: '本次充值暂未受理' } });
      return true;
    }
    return false;
  });
  await expect(row(page, 'bob-login')).toBeVisible();
  await action(page, isMobile, 'bob-login', '充值');
  const amount = page.getByRole('spinbutton', { name: /充值金额（元）/ });
  await amount.fill('0.29');
  await save(page).click();
  await expect(page.getByText('本次充值暂未受理', { exact: true })).toBeVisible();
  await expect(amount).toHaveValue('0.29');
  await save(page).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[0].key).toBe(writes[1].key);
  await expect(save(page)).toBeEnabled();
  await amount.fill('0.30');
  await save(page).click();
  await expect.poll(() => writes.length).toBe(3);
  expect(writes[2].key).not.toBe(writes[1].key);
  expect(writes[2].body).toEqual({ amount: 30, description: '管理员充值' });
});

const pendingStorage = 'ciphergate-admin-balance-pending-v1';

test('reload recovers the same beneficiary and receipt after a lost grant response', async ({ page, isMobile }) => {
  let attempts = 0;
  const writes = await api(page, async (route, path) => {
    if (path.endsWith('/grant-balance') && ++attempts === 1) { await route.abort('failed'); return true; }
    return false;
  });
  await expect(row(page, 'bob-login')).toBeVisible();
  await action(page, isMobile, 'bob-login', '充值');
  await page.getByRole('spinbutton', { name: /充值金额（元）/ }).fill('0.29');
  await save(page).click();
  await expect(page.getByText('本次充值结果待确认', { exact: true })).toBeVisible();
  const stored = await page.evaluate(key => sessionStorage.getItem(key), pendingStorage);
  expect(JSON.parse(stored!)).toEqual({ actorId: 1, userId: 8, key: writes[0].key, amount: 29, description: '管理员充值' });
  expect(stored).not.toContain('bob-login');
  expect(stored).not.toContain('bob@example.test');
  await page.reload();
  await expect(page.getByText('充值余额 · bob-login（ID 8）', { exact: true })).toBeVisible();
  await expect(page.getByText('本次充值结果待确认', { exact: true })).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: /充值金额（元）/ })).toHaveValue('0.29');
  await expect(page.getByRole('spinbutton', { name: /充值金额（元）/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: '重试本次充值', exact: true })).toBeDisabled();
  expect(writes).toHaveLength(1);
  await page.getByRole('button', { name: '查询最新余额', exact: true }).click();
  await expect(page.getByText('最新余额已读取，重试将确认原充值结果。', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '重试本次充值', exact: true }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1]).toEqual(writes[0]);
  await expect.poll(() => page.evaluate(key => sessionStorage.getItem(key), pendingStorage)).toBeNull();
});

test('a different administrator cannot recover or reuse another actor receipt', async ({ page, isMobile }) => {
  let actor = 1;
  const writes = await api(page, async (route, path) => {
    if (path === '/user/info') {
      await route.fulfill({ json: envelope({ id: actor, login: `owner-${actor}`, emailBindingRequired: false, roles: [{ roleCode: 'SUPER_ADMIN' }], menus: [] }) });
      return true;
    }
    if (path.endsWith('/grant-balance')) { await route.abort('failed'); return true; }
    return false;
  });
  await expect(row(page, 'alice-login')).toBeVisible();
  await action(page, isMobile, 'alice-login', '充值');
  await page.getByRole('spinbutton', { name: /充值金额（元）/ }).fill('0.29');
  await save(page).click();
  await expect(page.getByText('本次充值结果待确认', { exact: true })).toBeVisible();
  const firstKey = writes[0].key;
  actor = 2;
  await page.reload();
  await expect(row(page, 'alice-login')).toBeVisible();
  await expect(page.getByText('本次充值结果待确认', { exact: true })).toHaveCount(0);
  await expect.poll(() => page.evaluate(key => sessionStorage.getItem(key), pendingStorage)).toBeNull();
  expect(writes).toHaveLength(1);
  await action(page, isMobile, 'alice-login', '充值');
  await page.getByRole('spinbutton', { name: /充值金额（元）/ }).fill('0.30');
  await save(page).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1].key).not.toBe(firstKey);
  const pending = await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)!), pendingStorage);
  expect(pending.actorId).toBe(2);
  expect(pending.amount).toBe(30);
});

const malformedPending = [
  ['broken JSON', '{bad json'],
  ['invalid receipt', JSON.stringify({ actorId: 1, userId: 8, key: 'invalid', amount: 29, description: '管理员充值' })],
  ['invalid amount', JSON.stringify({ actorId: 1, userId: 8, key: 'a'.repeat(32), amount: 0, description: '管理员充值' })],
  ['invalid target', JSON.stringify({ actorId: 1, userId: '8', key: 'a'.repeat(32), amount: 29, description: '管理员充值' })],
  ['untrusted identity fields', JSON.stringify({ actorId: 1, userId: 8, key: 'a'.repeat(32), amount: 29, description: '管理员充值', userLogin: 'spoofed' })],
];
for (const [label, state] of malformedPending) {
  test(`malformed persisted operation cannot restore an authorized grant: ${label}`, async ({ page }) => {
    const writes = await api(page);
    await expect(row(page, 'alice-login')).toBeVisible();
    await page.evaluate(({ key, value }) => sessionStorage.setItem(key, value), { key: pendingStorage, value: state });
    await page.reload();
    await expect(row(page, 'alice-login')).toBeVisible();
    await expect(page.getByText('本次充值结果待确认', { exact: true })).toHaveCount(0);
    await expect(page.getByText('充值余额 · bob-login（ID 8）', { exact: true })).toHaveCount(0);
    await expect.poll(() => page.evaluate(key => sessionStorage.getItem(key), pendingStorage)).toBeNull();
    expect(writes).toHaveLength(0);
  });
}

test('a definite rejection clears persisted uncertainty and unlocks the original amount', async ({ page, isMobile }) => {
  let attempts = 0;
  const writes = await api(page, async (route, path) => {
    if (path.endsWith('/grant-balance')) {
      if (++attempts === 1) await route.abort('failed');
      else await route.fulfill({ status: 400, json: { code: 400, success: false, message: '确认本次充值未受理' } });
      return true;
    }
    return false;
  });
  await expect(row(page, 'bob-login')).toBeVisible();
  await action(page, isMobile, 'bob-login', '充值');
  await page.getByRole('spinbutton', { name: /充值金额（元）/ }).fill('0.29');
  await save(page).click();
  await expect(page.getByText('本次充值结果待确认', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '查询最新余额', exact: true }).click();
  await expect(page.getByText('最新余额已读取，重试将确认原充值结果。', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '重试本次充值', exact: true }).click();
  await expect(page.getByText('确认本次充值未受理', { exact: true })).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: /充值金额（元）/ })).toBeEnabled();
  await expect(page.getByRole('spinbutton', { name: /充值金额（元）/ })).toHaveValue('0.29');
  expect(writes[1].key).toBe(writes[0].key);
  await expect.poll(() => page.evaluate(key => sessionStorage.getItem(key), pendingStorage)).toBeNull();
});

test('persisted operation without a safe beneficiary blocks new grants until identity recovers', async ({ page, isMobile }) => {
  let missingTarget = true;
  const writes = await api(page, async (route, path) => {
    if (path === '/membership/users' && missingTarget) {
      await route.fulfill({ json: envelope(members.filter(user => user.userId !== 8)) }); return true;
    }
    return false;
  });
  await expect(row(page, 'alice-login')).toBeVisible();
  await page.evaluate(key => sessionStorage.setItem(key, JSON.stringify({ actorId: 1, userId: 8, key: 'a'.repeat(32), amount: 29, description: '管理员充值' })), pendingStorage);
  await page.reload();
  await expect(page.getByText(/用户列表加载失败：待确认充值的用户身份暂不可用/)).toBeVisible();
  if (isMobile) {
    await page.getByRole('button', { name: 'alice-login（ID 7）的更多操作', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: '充值', exact: true })).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Escape');
  } else await expect(row(page, 'alice-login').getByRole('button', { name: '充值', exact: true })).toBeDisabled();
  expect(writes).toHaveLength(0);
  missingTarget = false;
  await page.getByRole('button', { name: '重新加载用户', exact: true }).click();
  await expect(page.getByText('充值余额 · bob-login（ID 8）', { exact: true })).toBeVisible();
  await expect(page.getByText('本次充值结果待确认', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '重试本次充值', exact: true })).toBeDisabled();
  expect(writes).toHaveLength(0);
});
