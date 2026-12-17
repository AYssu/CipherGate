import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const { outputText } = ts.transpileModule(readFileSync(new URL('../src/utils/operationReceipt.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } });
const { needsOperationReceipt, prepareOperationReceipt, finishOperationReceipt } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
function store() { const data = new Map(); return { getItem: k => data.get(k) ?? null, setItem: (k,v) => data.set(k,v), removeItem: k => data.delete(k), data }; }
test('receipts only cover supported non-idempotent management operations', () => {
  for (const url of ['/licenses','/licenses/batch','/licenses/import','/licenses/batch-add-time','/licenses/batch-subtract-time','/api/app-users/12/extend-member','/app-users/batch-subtract-member-duration']) assert.equal(needsOperationReceipt('post', url), true, url);
  for (const url of ['/licenses/12','/app-users','/app-users/batch-kick-ws','/user/info','/licenses/batch-delete']) assert.equal(needsOperationReceipt('post', url), false, url);
  assert.equal(needsOperationReceipt('get','/licenses'),false);
});
test('retry and reload reuse a key, success allows a fresh operation, identities stay isolated', async () => {
  const storage = store();
  const a = await prepareOperationReceipt('/licenses', {appId:1, count:2}, undefined, 1, storage);
  assert.deepEqual(await prepareOperationReceipt('/licenses', JSON.stringify({count:2, appId:1}), undefined, 1, storage), a);
  assert.notEqual((await prepareOperationReceipt('/licenses',{appId:1,count:2},undefined,2,storage)).key,a.key);
  assert.notEqual((await prepareOperationReceipt('/licenses',{appId:1,count:3},undefined,1,storage)).key,a.key);
  finishOperationReceipt(a,storage);
  assert.notEqual((await prepareOperationReceipt('/licenses',{appId:1,count:2},undefined,1,storage)).key,a.key);
  for (const [key,value] of storage.data) { assert.match(key,/^ciphergate-operation-receipt:[a-f0-9]{64}$/); assert.match(value,/^[a-f0-9]{32}$/); }
});
test('concurrent equivalent requests share one receipt', async () => {
  const storage=store(); const values=await Promise.all(Array.from({length:10},()=>prepareOperationReceipt('/licenses/batch',{appId:4,count:20},undefined,1,storage)));
  assert.equal(new Set(values.map(v=>v.key)).size,1);
});
test('import retry keys include actual file contents and application', async () => {
  const storage=store(); const form=text=>{ const data=new FormData();data.append('file',new File([text],'cards.xlsx'));data.append('appId','1');return data;};
  const a=await prepareOperationReceipt('/licenses/import',form('A'),undefined,1,storage);
  assert.deepEqual(await prepareOperationReceipt('/licenses/import',form('A'),undefined,1,storage),a);
  assert.notEqual((await prepareOperationReceipt('/licenses/import',form('B'),undefined,1,storage)).key,a.key);
});
test('HTTP preview without SubtleCrypto still preserves retry keys without storing request contents', async () => {
  const original = globalThis.crypto;
  const storage = store();
  try {
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues: original.getRandomValues.bind(original) } });
    const a = await prepareOperationReceipt('/licenses', {secret:'private-license-value'}, undefined, 1, storage);
    assert.deepEqual(await prepareOperationReceipt('/licenses', {secret:'private-license-value'}, undefined, 1, storage), a);
    assert.notEqual((await prepareOperationReceipt('/licenses', {secret:'another-value'}, undefined, 1, storage)).key,a.key);
    assert.doesNotMatch(JSON.stringify([...storage.data]),/private-license-value|another-value/);
  } finally { Object.defineProperty(globalThis,'crypto',{configurable:true,value:original}); }
});
