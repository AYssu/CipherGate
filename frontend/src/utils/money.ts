/** Convert decimal yuan into exact integer fen without floating-point multiplication. */
export function yuanToFen(value: number | string | null | undefined): number {
  const text = String(value ?? '').trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) throw new Error('金额最多保留两位小数');
  const [whole, fraction = ''] = text.split('.');
  const fen = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (fen <= 0n || fen > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('请输入有效的充值金额');
  return Number(fen);
}
export function formatMoney(fen: number | null | undefined): string {
  return fen == null ? '—' : `¥${(fen / 100).toFixed(2)}`;
}
export function operationKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
}
