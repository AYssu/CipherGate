import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/services/applicationService.ts', import.meta.url), 'utf8')
  .replace("import request from '../utils/request';", 'const request = {};');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 },
});
const { createApplicationOptionsLoader } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
const app = id => ({ id, appName: `应用 ${id}` });
const page = (records, current, total, size = 100) => ({ success: true, code: 200, data: { records, current, size, ...(total === undefined ? {} : { total }) } });

test('loads every application beyond the first hundred and preserves filters without changing normal table paging', async () => {
  const applications = Array.from({ length: 251 }, (_, index) => app(index + 1));
  const calls = [];
  const load = createApplicationOptionsLoader(async query => {
    calls.push(query);
    return page(applications.slice((query.current - 1) * 100, query.current * 100), query.current, 251);
  });
  const result = await load({ appName: '应用', ownerId: 42, current: 999, size: 2000 });
  assert.deepEqual(result.data.records.map(item => item.id), applications.map(item => item.id));
  assert.equal(result.data.total, 251);
  assert.equal(result.success, true);
  assert.deepEqual(calls, [1, 2, 3].map(current => ({ appName: '应用', ownerId: 42, current, size: 100 })));
});

test('later-page transport or business failure rejects instead of returning a partial selector', async () => {
  for (const failure of ['transport', 'business', 'shape']) {
    let calls = 0;
    const load = createApplicationOptionsLoader(async query => {
      calls++;
      if (query.current === 1) return page(Array.from({ length: 100 }, (_, i) => app(i + 1)), 1, 101);
      if (failure === 'transport') throw new Error('network failed');
      if (failure === 'business') return { success: false, code: 403, data: null };
      return { success: true, code: 200, data: {} };
    });
    await assert.rejects(load()); assert.equal(calls, 2);
  }
});

test('deduplicates overlapping pages while requiring genuine forward progress', async () => {
  const load = createApplicationOptionsLoader(async query => query.current === 1
    ? page([app(1), app(2)], 1, 3, 2)
    : page([app(2), app(3)], 2, 3, 2));
  assert.deepEqual((await load()).data.records.map(item => item.id), [1, 2, 3]);
  for (const missingCurrent of [false, true]) {
    let count = 0;
    const repeat = createApplicationOptionsLoader(async query => {
      count++;
      const response = page([app(1)], query.current, 2);
      if (missingCurrent) delete response.data.current;
      return response;
    });
    await assert.rejects(repeat(), /未能继续/); assert.equal(count, 2);
  }
});

test('wrong page index, truncated empty tail, changing totals and invalid records never report complete options', async () => {
  const cases = [
    query => page([app(query.current)], 1, 2),
    query => page(query.current === 1 ? [app(1)] : [], query.current, 2),
    query => page([app(query.current)], query.current, query.current === 1 ? 2 : 3),
    () => page([{ id: 0, appName: 'invalid' }], 1, 1),
    () => page([{ id: 1, appName: '' }], 1, 1),
    () => page([app(1)], 1, -1),
    () => page([app(1)], 1, 1, 0),
  ];
  for (const fetch of cases) await assert.rejects(createApplicationOptionsLoader(fetch)());
});

test('without total requires an explicit short page and still rejects an endlessly repeated page', async () => {
  const load = createApplicationOptionsLoader(async query => query.current === 1
    ? page(Array.from({ length: 100 }, (_, i) => app(i + 1)), 1)
    : page([app(101)], 2));
  assert.equal((await load()).data.total, 101);
  let count = 0;
  const repeated = createApplicationOptionsLoader(async query => {
    count++;
    return page(Array.from({ length: 100 }, (_, i) => app(i + 1)), query.current);
  });
  await assert.rejects(repeated(), /未能继续/); assert.equal(count, 2);
});

test('empty collection succeeds and a backend smaller page size is respected', async () => {
  const empty = await createApplicationOptionsLoader(async () => page([], 1, 0))();
  assert.deepEqual(empty.data.records, []); assert.equal(empty.data.total, 0);
  const load = createApplicationOptionsLoader(async query => page([app(query.current)], query.current, 3, 1));
  assert.deepEqual((await load()).data.records.map(item => item.id), [1, 2, 3]);
});
