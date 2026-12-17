import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const source = readFileSync(new URL('../src/utils/membershipPurchase.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } });
const { membershipPurchaseRestriction: restriction, membershipQuota, membershipTraffic } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
const gold = { id: 3, level: 3, status: 1, durationDays: 30 };
const silver = { id: 2, level: 2, status: 1, durationDays: 30 };
const platinum = { id: 4, level: 4, status: 1, durationDays: 30 };
const now = Date.parse('2026-12-17T12:00:00');

test('active members can renew or upgrade while lower tiers are unavailable', () => {
  const member = { levelId: 3, memberExpiresAt: '2027-01-01T00:00:00' };
  assert.equal(restriction(member, gold, silver, now), '已享有更高等级');
  assert.equal(restriction(member, gold, gold, now), null);
  assert.equal(restriction(member, gold, platinum, now), null);
  assert.equal(restriction({ ...member, memberExpiresAt: '2026-01-01T00:00:00' }, gold, silver, now), null);
});
test('permanent membership prevents redundant purchase and loss of lifetime rights', () => {
  for (const [member, current] of [
    [{ levelId: 3, memberExpiresAt: null }, { ...gold, durationDays: 0 }],
    [{ levelId: 3, memberExpiresAt: '2099-12-12T00:00:00' }, gold],
  ]) {
    assert.equal(restriction(member, current, gold, now), '当前会员长期有效');
    assert.equal(restriction(member, current, platinum, now), '已享有永久会员');
    assert.equal(restriction(member, current, { ...platinum, durationDays: 0 }, now), null);
  }
  assert.equal(restriction({ levelId: 1, memberExpiresAt: null }, { ...silver, level: 1, durationDays: 0 }, gold, now), null);
});
test('missing or unavailable entitlements cannot authorize a purchase or invent quota values', () => {
  assert.equal(restriction(null, gold, gold, now), '会员权益暂不可用');
  assert.equal(restriction({}, gold, undefined, now), '会员权益暂不可用');
  assert.equal(restriction({}, gold, { ...gold, status: 0 }, now), '会员权益暂不可用');
  assert.equal(membershipQuota(-1, '张'), '不限');
  assert.equal(membershipQuota(2000, '张'), '2,000 张');
  assert.equal(membershipTraffic(3 * 1024 ** 3), '3 GB');
  assert.equal(membershipTraffic(-1), '不限');
  assert.equal(membershipQuota(undefined, '张'), '—');
});
