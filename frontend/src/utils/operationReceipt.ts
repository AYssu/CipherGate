/** Retry receipts contain only a request digest and a random key, never request contents. */
const prefix = 'ciphergate-operation-receipt:';
export const needsOperationReceipt = (method: string | undefined, url: string | undefined) => {
  if (method?.toUpperCase() !== 'POST') return false;
  const path = (url ?? '').split('?')[0].replace(/^\/api/, '');
  return /^\/licenses(?:\/(?:batch|batch-add-time|batch-subtract-time|import))?$/.test(path)
    || /^\/app-users\/(?:\d+\/(?:extend-member|extend-member-duration|reset-password)|batch-extend-member|batch-extend-member-duration|batch-subtract-member-duration|extend-not-expired-in-app|subtract-not-expired-in-app)$/.test(path);
};
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)]));
  return value;
}
async function digest(value: BufferSource) {
  if (globalThis.crypto?.subtle)
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', value)), b => b.toString(16).padStart(2, '0')).join('');
  // HTTP previews lack SubtleCrypto. This fallback only indexes private retry state;
  // authorization and SHA-256 payload verification always happen on the server.
  const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return Array.from({ length: 8 }, (_, seed) => {
    let hash = (0x811c9dc5 ^ Math.imul(seed + 1, 0x9e3779b9)) >>> 0;
    for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
    return hash.toString(16).padStart(8, '0');
  }).join('');
}
export async function prepareOperationReceipt(url: string, data: unknown, params: unknown, actorId: string | number, storage: Storage = sessionStorage) {
  let body: unknown = data;
  if (typeof data === 'string') { try { body = JSON.parse(data); } catch { body = data; } }
  if (typeof FormData !== 'undefined' && data instanceof FormData) {
    const parts = [];
    for (const [name, value] of data.entries()) parts.push([name, typeof value === 'string' ? value : { digest: await digest(await value.arrayBuffer()), name: value.name }]);
    body = parts;
  }
  const fingerprint = await digest(new TextEncoder().encode(JSON.stringify(canonical({ actorId, url, body, params }))));
  const storageKey = prefix + fingerprint;
  const previous = storage.getItem(storageKey);
  const key = previous && /^[a-f0-9]{32}$/.test(previous) ? previous : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  storage.setItem(storageKey, key);
  return { storageKey, key };
}
export function finishOperationReceipt(receipt: { storageKey: string; key: string } | undefined, storage: Storage = sessionStorage) {
  if (receipt && storage.getItem(receipt.storageKey) === receipt.key) storage.removeItem(receipt.storageKey);
}
