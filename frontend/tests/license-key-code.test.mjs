import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const source = readFileSync(new URL('../src/utils/licenseKeyCode.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } });
const { normalizeLicenseKey, licenseKeyLength, clipLicenseKey, validateLicenseKey } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);

test('Chinese and punctuation remain opaque characters while ASCII casing stays compatible', async () => {
  assert.equal(normalizeLicenseKey(' 中文abc#ß '), '中文ABC#ß');
  for (const key of ['中文会员#2027', '=SUM(1,2)', `[]{}()<>+-=*/%&!@#$^_\`~|:;,.?\\"'`, '汉'.repeat(64), '𠮷'.repeat(64)]) await validateLicenseKey(key);
  assert.equal(licenseKeyLength('𠮷'.repeat(64)), 64);
  assert.equal(clipLicenseKey('𠮷'.repeat(65), { max: 64 }), '𠮷'.repeat(64));
});
test('length, whitespace and invisible characters use the same limits as the backend', async () => {
  for (const key of ['ABCDE', '汉'.repeat(65), '中文 卡密123', 'KEY\n123', 'KEY\t123', 'KEY\u0000123', 'KEY\u200B123', 'KEY\u202E123', 'KEY\uD800123']) await assert.rejects(validateLicenseKey(key));
  await validateLicenseKey('中#文', 1, 15);
  await validateLicenseKey('VIP', 1); // Existing short imports remain queryable and redeemable.
  await assert.rejects(validateLicenseKey('汉'.repeat(16), 1, 15));
});
