import { expect, test, type Page, type Route } from '@playwright/test';
const ok = (data: unknown) => ({ success: true, code: 200, data });
const categories = [{ id: 1, name: '分类甲', status: 1, sortOrder: 0 }, { id: 2, name: '分类乙', status: 1, sortOrder: 1 }];
const documents = [
  { id: 11, categoryId: 1, title: '文档甲', content: '甲的正文', status: 1 },
  { id: 12, categoryId: 1, title: '停用文档', content: '未发布正文', status: 0 },
  { id: 21, categoryId: 2, title: '文档乙', content: '乙的正文', status: 1 },
];
type Write = { method: string; path: string; body: Record<string, unknown> | null };
type Hook = (route: Route, path: string, method: string) => Promise<boolean>;
async function mockDocs(page: Page, hook?: Hook) {
  const docs = structuredClone(documents), cats = structuredClone(categories), writes: Write[] = [];
  await page.context().route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname, method = route.request().method();
    if (path === '/api/csrf') { await route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'doc-test-csrf' } }); return; }
    if (method !== 'GET') writes.push({ method, path, body: route.request().postData() ? route.request().postDataJSON() : null });
    if (hook && await hook(route, path, method)) return;
    let data: unknown = [];
    if (path === '/api/user/info') data = { id: 7, login: 'owner', name: '管理员', emailBindingRequired: false, roles: [{ roleCode: 'SUPER_ADMIN' }], menus: [] };
    if (path.includes('/unread/count')) data = { total: 0, showBadge: false };
    if (path === '/api/doc/admin/categories') data = cats;
    const category = path.match(/^\/api\/doc\/categories\/(\d+)$/);
    if (category) { const found = cats.find(item => item.id === Number(category[1])); if (method === 'PUT' && found) Object.assign(found, route.request().postDataJSON()); data = found; }
    const list = path.match(/^\/api\/doc\/admin\/items\/category\/(\d+)$/);
    if (list) data = docs.filter(item => item.categoryId === Number(list[1]));
    const detail = path.match(/^\/api\/doc\/admin\/items\/(\d+)$/);
    if (detail) { const found = docs.find(item => item.id === Number(detail[1])); data = found ? { ...found, attachments: [{ id: found.id + 100, docId: found.id, fileName: `${found.title}.txt`, fileUrl: 'key', downloadCount: 0 }] } : null; }
    const item = path.match(/^\/api\/doc\/items\/(\d+)$/);
    if (item && method === 'PUT') { const found = docs.find(doc => doc.id === Number(item[1])); if (found) Object.assign(found, route.request().postDataJSON()); data = found; }
    await route.fulfill({ json: ok(data) });
  });
  await page.goto('/admin/docs/categories'); await expect(page.getByRole('button', { name: '分类甲', exact: true })).toBeVisible();
  return { writes, docs, cats };
}
const choose = (page: Page, name = '分类甲') => page.getByRole('button', { name, exact: true }).click();
async function action(page: Page, title: string, label: string) { await page.getByRole('button', { name: `${title} 的更多操作`, exact: true }).click(); await page.getByRole('menuitem', { name: new RegExp(`${label}$`) }).click(); }
const editor = (page: Page, title: string) => page.getByRole('dialog', { name: `编辑文档：${title}`, exact: true });
async function release(route: Route, data: unknown) { await route.fulfill({ json: ok(data) }).catch(() => undefined); }

test('late category response never replaces currently selected documents', async ({ page }) => {
  let held: Route | undefined;
  await mockDocs(page, async (route, path) => { if (path === '/api/doc/admin/items/category/1') { held = route; return true; } return false; });
  await choose(page); await expect.poll(() => !!held).toBe(true); await choose(page, '分类乙');
  await expect(page.getByRole('cell', { name: '文档乙', exact: true })).toBeVisible();
  await release(held!, documents.filter(item => item.categoryId === 1));
  await expect(page.getByRole('cell', { name: '文档乙', exact: true })).toBeVisible(); await expect(page.getByRole('cell', { name: '文档甲', exact: true })).toHaveCount(0);
});

test('late editor response cannot change another document form or write target', async ({ page }) => {
  let held: Route | undefined;
  const { writes } = await mockDocs(page, async (route, path) => { if (path === '/api/doc/admin/items/11') { held = route; return true; } return false; });
  await choose(page); await action(page, '文档甲', '编辑'); await expect.poll(() => !!held).toBe(true);
  await editor(page, '文档甲').getByRole('button', { name: /^取\s*消$/ }).click();
  await choose(page, '分类乙'); await action(page, '文档乙', '编辑'); const dialog = editor(page, '文档乙');
  await expect(dialog.getByRole('textbox', { name: /标题$/ })).toHaveValue('文档乙'); await release(held!, { ...documents[0], attachments: [] });
  await expect(dialog.getByRole('textbox', { name: /标题$/ })).toHaveValue('文档乙'); await dialog.getByRole('textbox', { name: /标题$/ }).fill('文档乙修订');
  await dialog.getByRole('button', { name: '保存文档', exact: true }).click(); await expect.poll(() => writes.filter(write => write.method === 'PUT')).toHaveLength(1);
  expect(writes.find(write => write.method === 'PUT')).toMatchObject({ path: '/api/doc/items/21', body: { title: '文档乙修订', content: '乙的正文', categoryId: 2 } });
});

test('failed read blocks save until retry then inactive document can be republished', async ({ page }) => {
  let fail = true;
  const { writes } = await mockDocs(page, async (route, path) => { if (path === '/api/doc/admin/items/12' && fail) { await route.fulfill({ status: 503, json: { success: false, code: 503 } }); return true; } return false; });
  await choose(page); await action(page, '停用文档', '编辑'); const dialog = editor(page, '停用文档');
  await expect(dialog.getByRole('button', { name: '保存文档', exact: true })).toBeDisabled(); await expect(dialog.getByRole('button', { name: '重新加载', exact: true })).toBeVisible(); expect(writes).toHaveLength(0);
  fail = false; await dialog.getByRole('button', { name: '重新加载', exact: true }).click(); await expect(dialog.getByRole('textbox', { name: /标题$/ })).toHaveValue('停用文档');
  await expect(dialog.getByRole('switch')).not.toBeChecked(); await dialog.getByRole('switch').check(); await dialog.getByRole('button', { name: '保存文档', exact: true }).click();
  await expect.poll(() => writes.filter(write => write.method === 'PUT')).toHaveLength(1); expect(writes[0]).toMatchObject({ path: '/api/doc/items/12', body: { status: 1, content: '未发布正文' } });
  await expect(page.getByRole('row').filter({ has: page.getByRole('cell', { name: '停用文档', exact: true }) }).getByText('已发布', { exact: true })).toBeVisible();
});

test('failed save preserves text and editor rather than pretending success', async ({ page }) => {
  const { writes } = await mockDocs(page, async (route, path, method) => { if (path === '/api/doc/items/11' && method === 'PUT') { await route.fulfill({ json: { success: false, code: 400, message: '文档保存失败测试' } }); return true; } return false; });
  await choose(page); await action(page, '文档甲', '编辑'); const dialog = editor(page, '文档甲');
  await expect(dialog.getByRole('textbox', { name: /标题$/ })).toHaveValue('文档甲'); await dialog.getByRole('textbox', { name: /标题$/ }).fill('必须保留的修改'); await dialog.getByRole('button', { name: '保存文档', exact: true }).click();
  await expect(page.getByText('文档保存失败测试', { exact: true })).toBeVisible(); await expect(dialog.getByRole('textbox', { name: /标题$/ })).toHaveValue('必须保留的修改'); expect(writes).toHaveLength(1);
});

test('late attachment response never appears beneath another document title', async ({ page }) => {
  let held: Route | undefined;
  await mockDocs(page, async (route, path) => { if (path === '/api/doc/admin/items/11') { held = route; return true; } return false; });
  await choose(page); await action(page, '文档甲', '附件'); await expect.poll(() => !!held).toBe(true);
  await page.getByRole('dialog', { name: '文档附件管理', exact: true }).getByRole('button', { name: /^关\s*闭$/ }).last().click();
  await choose(page, '分类乙'); await action(page, '文档乙', '附件'); const dialog = page.getByRole('dialog', { name: '文档附件管理', exact: true });
  await expect(dialog.getByText('文档乙.txt', { exact: true })).toBeVisible(); await release(held!, { ...documents[0], attachments: [{ id: 111, fileName: '文档甲.txt', fileUrl: 'old-key' }] });
  await expect(dialog.getByText('文档乙.txt', { exact: true })).toBeVisible(); await expect(dialog.getByText('文档甲.txt', { exact: true })).toHaveCount(0);
});

test('failed attachment read offers retry and disables upload and deletion', async ({ page }) => {
  let fail = true;
  await mockDocs(page, async (route, path) => { if (path === '/api/doc/admin/items/11' && fail) { await route.fulfill({ status: 503, json: { success: false, code: 503 } }); return true; } return false; });
  await choose(page); await action(page, '文档甲', '附件'); const dialog = page.getByRole('dialog', { name: '文档附件管理', exact: true });
  await expect(dialog.getByRole('button', { name: /^重\s*试$/ })).toBeVisible(); await expect(dialog.locator('input[type=file]')).toBeDisabled(); await expect(dialog.getByRole('button', { name: /删除/ })).toHaveCount(0);
  fail = false; await dialog.getByRole('button', { name: /^重\s*试$/ }).click(); await expect(dialog.getByText('文档甲.txt', { exact: true })).toBeVisible(); await expect(dialog.locator('input[type=file]')).toBeEnabled();
});

test('category load failure blocks save and retry preserves real status on editing', async ({ page }) => {
  let fail = true;
  const { writes } = await mockDocs(page, async (route, path, method) => { if (path === '/api/doc/categories/1' && method === 'GET' && fail) { await route.fulfill({ status: 503, json: { success: false, code: 503 } }); return true; } return false; });
  await action(page, '分类甲', '编辑分类'); const dialog = page.getByRole('dialog', { name: '编辑分类：分类甲', exact: true });
  await expect(dialog.getByRole('button', { name: '保存分类', exact: true })).toBeDisabled(); expect(writes).toHaveLength(0);
  fail = false; await dialog.getByRole('button', { name: '重新加载', exact: true }).click(); await expect(dialog.getByRole('textbox', { name: /分类名称$/ })).toHaveValue('分类甲');
  await dialog.getByRole('switch').uncheck(); await dialog.getByRole('button', { name: '保存分类', exact: true }).click(); await expect.poll(() => writes.filter(write => write.method === 'PUT')).toHaveLength(1);
  expect(writes[0]).toMatchObject({ path: '/api/doc/categories/1', body: { status: 0, name: '分类甲' } }); await expect(page.getByText('已停用', { exact: true })).toBeVisible();
});

for (const kind of ['category', 'document', 'attachment'] as const) {
  test(`${kind}: desktop and mobile deletion require named confirmation; cancel does not delete`, async ({ page }) => {
    const { writes } = await mockDocs(page);
    if (kind === 'category') await action(page, '分类甲', '删除分类');
    else { await choose(page); if (kind === 'document') await action(page, '文档甲', '删除'); else { await action(page, '文档甲', '附件'); await page.getByRole('button', { name: '删除 文档甲.txt', exact: true }).click(); } }
    const confirm = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: '确认删除', exact: true }) });
    await expect(confirm).toBeVisible(); await expect(confirm.getByText(kind === 'category' ? /分类甲/ : /文档甲/).first()).toBeVisible(); expect(writes.filter(write => write.method === 'DELETE')).toHaveLength(0);
    await confirm.getByRole('button', { name: /^取\s*消$/ }).click(); expect(writes.filter(write => write.method === 'DELETE')).toHaveLength(0);
  });
}
