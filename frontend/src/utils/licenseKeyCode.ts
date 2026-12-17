export const normalizeLicenseKey = (value: string) => value.trim().replace(/[a-z]/g, letter => letter.toUpperCase());
export const clipLicenseKey = (value: string, { max }: { max: number }) => Array.from(value).slice(0, max).join('');
export const licenseKeyLength = (value: string) => Array.from(value).length;
const characters = /^[\p{L}\p{N}\p{P}\p{S}]+$/u;

export function validateLicenseKey(value: string | undefined, minimum = 6, maximum = 64) {
  if (!value) return Promise.resolve(); // Required fields are checked by their own form rule.
  if (!characters.test(value)) return Promise.reject(new Error('卡密支持中文、字母、数字和常用符号，不能包含空格、换行或不可见字符'));
  const length = licenseKeyLength(value);
  if (length < minimum || length > maximum) return Promise.reject(new Error(`请输入 ${minimum}–${maximum} 个字符`));
  return Promise.resolve();
}
