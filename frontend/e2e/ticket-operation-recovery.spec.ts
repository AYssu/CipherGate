import { expect, test, type Page, type Route } from '@playwright/test';

const envelope = (data: unknown) => ({ success: true, code: 200, data });
const ticket = (id: number, suffix: string) => ({ id, ticketNo: `TK-${suffix}`, title: `${suffix} 的订单问题`,
  userId: id + 10, userName: `客户${suffix}`, userLogin: `customer-${suffix}`, userEmail: `${suffix.toLowerCase()}@example.test`,
  status: 1, category: 'BILLING', priority: 2, assignedTo: 7, createdAt: '2026-12-16T12:00:00', lastReplyAt: null });
const tickets = [ticket(1, 'A'), ticket(2, 'B')];
type Scope = 'user' | 'admin';
type Call = { path: string; method: string; url: URL; body: unknown };
const base = (scope: Scope) => scope === 'admin' ? '/admin/tickets' : '/tickets';
const pagePath = (scope: Scope) => scope === 'admin' ? '/operation/tickets' : '/user/tickets';
const rows = (page: Page, no: string) => page.getByRole('row').filter({ has: page.getByText(no, { exact: true }) });
const detail = (page: Page) => page.getByRole('dialog', { name: '工单详情', exact: true });
async function mockTickets(page: Page, scope: Scope, handle?: (route: Route, path: string) => Promise<boolean>) {
  const calls: Call[] = [];
  await page.context().route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.slice(4);
    calls.push({ path, method: request.method(), url, body: request.postData() ? request.postDataJSON() : null });
    if (path === '/csrf') { await route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'ticket-csrf' } }); return; }
    if (handle && await handle(route, path)) return;
    let data: unknown = [];
    if (path === '/user/info') data = { id: 7, login: 'owner', name: 'Owner', emailBindingRequired: false, roles: [{ roleCode: 'SUPER_ADMIN' }], menus: [] };
    if (path.includes('/unread/count')) data = { total: 0, showBadge: false };
    if (path === base(scope) && request.method() === 'GET') {
      const current = Number(url.searchParams.get('page'));
      const filter = url.searchParams.get('status');
      const records = filter ? tickets.filter(item => item.status === Number(filter)) : current === 1 ? tickets : [ticket(3, 'C')];
      data = { current, size: Number(url.searchParams.get('size')), total: filter ? records.length : 45, records };
    }
    const selected = tickets.find(item => path === `${base(scope)}/${item.ticketNo}`);
    if (selected && request.method() === 'GET') data = { ticket: selected,
      messages: [{ id: selected.id, ticketId: selected.id, senderId: 7, senderType: 'USER', senderName: selected.userName,
        content: `${selected.ticketNo} 原有消息`, createdAt: '2026-12-16T12:00:00' }] };
    await route.fulfill({ json: envelope(data) });
  });
  await page.goto(pagePath(scope));
  return calls;
}
async function openTicket(page: Page, no: string) {
  await rows(page, no).getByRole('button', { name: /查看$/ }).click();
  await expect(detail(page)).toBeVisible();
}
async function closeTicket(page: Page) {
  await detail(page).getByRole('button', { name: /^关\s*闭$/ }).click();
  await expect(detail(page)).toBeHidden();
}

for (const scope of ['user', 'admin'] as const) {
  test(`${scope}: failed reply retains the draft and never reports success; A and B drafts remain separate`, async ({ page }) => {
    const calls = await mockTickets(page, scope, async (route, path) => {
      if (path.endsWith('/messages') && route.request().method() === 'POST') {
        await route.fulfill({ json: { success: false, code: 400, message: '回复未提交' } }); return true;
      }
      return false;
    });
    await openTicket(page, 'TK-A');
    await detail(page).getByRole('textbox', { name: '回复内容', exact: true }).fill('A 的草稿内容');
    await detail(page).getByRole('button', { name: '发送回复', exact: true }).click();
    await expect(detail(page).getByText('回复未提交', { exact: true })).toBeVisible();
    await expect(detail(page).getByRole('textbox', { name: '回复内容', exact: true })).toHaveValue('A 的草稿内容');
    await expect(page.locator('.ant-message-success')).toHaveCount(0);
    const writes = calls.filter(call => call.method === 'POST' && call.path.endsWith('/messages'));
    expect(writes).toHaveLength(1);
    expect(writes[0].path).toBe(`${base(scope)}/TK-A/messages`);
    expect(writes[0].body).toEqual({ content: 'A 的草稿内容' });
    await closeTicket(page);
    await openTicket(page, 'TK-B');
    await expect(detail(page).getByRole('textbox', { name: '回复内容', exact: true })).toHaveValue('');
    await detail(page).getByRole('textbox', { name: '回复内容', exact: true }).fill('B 的独立草稿');
    await closeTicket(page);
    await openTicket(page, 'TK-A');
    await expect(detail(page).getByRole('textbox', { name: '回复内容', exact: true })).toHaveValue('A 的草稿内容');
    await closeTicket(page);
    await openTicket(page, 'TK-B');
    await expect(detail(page).getByRole('textbox', { name: '回复内容', exact: true })).toHaveValue('B 的独立草稿');
  });

  test(`${scope}: out-of-order A detail cannot overwrite B identity, messages or draft`, async ({ page }) => {
    let slowA: Route | undefined;
    await mockTickets(page, scope, async (route, path) => {
      if (path === `${base(scope)}/TK-A`) { slowA = route; return true; }
      return false;
    });
    await openTicket(page, 'TK-A');
    await expect.poll(() => Boolean(slowA)).toBe(true);
    await closeTicket(page);
    await openTicket(page, 'TK-B');
    await expect(detail(page).getByText('TK-B 原有消息', { exact: true })).toBeVisible();
    await detail(page).getByRole('textbox', { name: '回复内容', exact: true }).fill('只给客户 B 的草稿');
    const completed = page.waitForResponse(response => new URL(response.url()).pathname === `/api${base(scope)}/TK-A`);
    await slowA!.fulfill({ json: envelope({ ticket: tickets[0], messages: [{ id: 99, content: 'A 的迟到内容', senderType: 'USER' }] }) });
    await (await completed).finished();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(detail(page)).toContainText('B 的订单问题');
    await expect(detail(page)).not.toContainText('A 的迟到内容');
    await expect(detail(page).getByRole('textbox', { name: '回复内容', exact: true })).toHaveValue('只给客户 B 的草稿');
  });

  test(`${scope}: server detail status is authoritative over an older open list row`, async ({ page }) => {
    await mockTickets(page, scope, async (route, path) => {
      if (path === `${base(scope)}/TK-A`) {
        await route.fulfill({ json: envelope({ ticket: { ...tickets[0], status: 4 }, messages: [] }) }); return true;
      }
      return false;
    });
    await openTicket(page, 'TK-A');
    await expect(detail(page).getByText('已关闭', { exact: true })).toBeVisible();
    await expect(detail(page).getByRole('textbox', { name: '回复内容', exact: true })).toHaveCount(0);
    await expect(detail(page).getByRole('button', { name: '发送回复', exact: true })).toHaveCount(0);
    await expect(detail(page).getByRole('button', { name: /标记已解决$/ })).toHaveCount(0);
  });

  test(`${scope}: real pagination requests page 2; changing status returns to page 1`, async ({ page }) => {
    const calls = await mockTickets(page, scope);
    await expect(rows(page, 'TK-A')).toBeVisible();
    await page.locator('.ant-pagination-next').click();
    await expect(rows(page, 'TK-C')).toBeVisible();
    const next = calls.filter(call => call.path === base(scope)).at(-1)!;
    expect(next.url.searchParams.get('page')).toBe('2');
    expect(next.url.searchParams.get('size')).toBe('15');
    await page.getByRole('tab', { name: '已解决', exact: true }).click();
    await expect.poll(() => calls.filter(call => call.path === base(scope)).at(-1)?.url.searchParams.get('status')).toBe('3');
    expect(calls.filter(call => call.path === base(scope)).at(-1)?.url.searchParams.get('page')).toBe('1');
  });

  test(`${scope}: list failure is visible, keeps loaded rows and recovers through retry`, async ({ page }) => {
    let fail = true;
    await mockTickets(page, scope, async (route, path) => {
      if (fail && path === base(scope)) {
        await route.fulfill({ status: 503, json: { success: false, message: 'unavailable' } }); return true;
      }
      return false;
    });
    await expect(page.getByText('工单加载失败', { exact: true })).toBeVisible();
    await expect(page.getByText('工单尚未加载成功，请重试', { exact: true })).toBeVisible();
    fail = false;
    await page.getByRole('button', { name: '重新加载', exact: true }).click();
    await expect(rows(page, 'TK-A')).toBeVisible();
    fail = true;
    await page.getByRole('button', { name: /刷新$/ }).click();
    await expect(page.getByText('工单加载失败', { exact: true })).toBeVisible();
    await expect(rows(page, 'TK-A')).toBeVisible();
  });

  test(`${scope}: failed detail cannot send or resolve until a successful retry`, async ({ page }) => {
    let fail = true;
    await mockTickets(page, scope, async (route, path) => {
      if (fail && path === `${base(scope)}/TK-A`) {
        await route.fulfill({ status: 503, json: { success: false, message: 'unavailable' } }); return true;
      }
      return false;
    });
    await openTicket(page, 'TK-A');
    await expect(detail(page).getByText('工单详情加载失败', { exact: true })).toBeVisible();
    await expect(detail(page).getByRole('textbox', { name: '回复内容', exact: true })).toHaveCount(0);
    await expect(detail(page).getByRole('button', { name: '发送回复', exact: true })).toHaveCount(0);
    fail = false;
    await detail(page).getByRole('button', { name: /^重\s*试$/ }).click();
    await expect(detail(page).getByRole('textbox', { name: '回复内容', exact: true })).toBeVisible();
  });
}

for (const sendEmail of [false, true]) {
  test(`admin quick resolve uses the same confirmation and preserves remark with sendEmail=${sendEmail}`, async ({ page }) => {
    let pending: Route | undefined;
    let resolved = false;
    const calls = await mockTickets(page, 'admin', async (route, path) => {
      if (path === '/admin/tickets/TK-A/status' && route.request().method() === 'PUT') { pending = route; return true; }
      if (path === '/admin/tickets/TK-A' && resolved) {
        await route.fulfill({ json: envelope({ ticket: { ...tickets[0], status: 3 }, messages: [] }) }); return true;
      }
      return false;
    });
    await rows(page, 'TK-A').getByRole('button', { name: /^解\s*决$/ }).click();
    const confirm = page.getByRole('dialog', { name: '标记工单已解决', exact: true });
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText('TK-A');
    await expect(confirm).toContainText('客户A');
    expect(calls.filter(call => call.path.endsWith('/status') && call.method === 'PUT')).toHaveLength(0);
    await confirm.getByRole('textbox', { name: '处理备注', exact: true }).fill('已经核实到账，问题已解决');
    const checkbox = confirm.getByRole('checkbox', { name: '同时发送邮件通知用户', exact: true });
    await expect(checkbox).not.toBeChecked();
    if (sendEmail) await checkbox.check();
    await confirm.getByRole('button', { name: '确认解决', exact: true }).evaluate(element => { (element as HTMLButtonElement).click(); (element as HTMLButtonElement).click(); });
    await expect.poll(() => calls.filter(call => call.path.endsWith('/status') && call.method === 'PUT').length).toBe(1);
    const write = calls.find(call => call.path.endsWith('/status') && call.method === 'PUT')!;
    expect(write.path).toBe('/admin/tickets/TK-A/status');
    expect(write.body).toEqual({ status: 3, sendEmail, remark: '已经核实到账，问题已解决' });
    await expect(confirm.getByRole('button', { name: /^取\s*消$/, exact: true })).toBeDisabled();
    await expect(checkbox).toBeDisabled();
    resolved = true;
    await pending!.fulfill({ json: envelope('updated') });
    await expect(confirm).toBeHidden();
    await expect(detail(page).getByText('已解决', { exact: true })).toBeVisible();
  });
}

test('failed ticket creation keeps every field and cannot be submitted concurrently', async ({ page }) => {
  let pending: Route | undefined;
  const calls = await mockTickets(page, 'user', async (route, path) => {
    if (path === '/tickets' && route.request().method() === 'POST') { pending = route; return true; }
    return false;
  });
  await page.getByRole('button', { name: /创建工单$/ }).click();
  const create = page.getByRole('dialog', { name: '创建工单', exact: true });
  await create.getByRole('textbox', { name: /标题$/ }).fill('购买额度没有到账');
  await create.getByRole('combobox', { name: /分类$/ }).press('ArrowDown');
  await page.locator('.ant-select-item-option').filter({ hasText: /^账单问题$/ }).click();
  await create.getByRole('textbox', { name: /问题描述$/ }).fill('已完成支付，希望核查这笔订单');
  await create.getByRole('button', { name: '创建工单', exact: true }).evaluate(element => { (element as HTMLButtonElement).click(); (element as HTMLButtonElement).click(); });
  await expect.poll(() => calls.filter(call => call.path === '/tickets' && call.method === 'POST').length).toBe(1);
  await expect(create.getByRole('button', { name: /^取\s*消$/, exact: true })).toBeDisabled();
  await pending!.fulfill({ json: { success: false, code: 400, message: '创建未受理，请稍后重试' } });
  await expect(create.getByText('创建未受理，请稍后重试', { exact: true })).toBeVisible();
  await expect(create.getByRole('textbox', { name: /标题$/ })).toHaveValue('购买额度没有到账');
  await expect(create.getByRole('textbox', { name: /问题描述$/ })).toHaveValue('已完成支付，希望核查这笔订单');
  await expect(create).toContainText('账单问题');
  await expect(page.locator('.ant-message-success')).toHaveCount(0);
});
