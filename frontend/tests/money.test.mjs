import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const { outputText } = ts.transpileModule(readFileSync(new URL('../src/utils/money.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } });
const { yuanToFen } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
test('decimal money is exact integer fen', () => {
  for (const [input, expected] of [[0.01, 1], [0.29, 29], [2.01, 201], ['1234.56', 123456], [10, 1000], ['1.2', 120]]) assert.equal(yuanToFen(input), expected);
});
test('invalid precision, nonpositive amounts and unsafe integers never reach payment', () => {
  for (const value of ['', null, undefined, 0, -1, '1.001', '1e3', NaN, Infinity, '90071992547410.00']) assert.throws(() => yuanToFen(value));
});
