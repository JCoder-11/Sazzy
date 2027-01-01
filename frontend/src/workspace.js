// Small helpers every page uses. Money is always whole kobo.
export const money = kobo => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' }).format(kobo / 100);
export const quantity = (value, unit) => new Intl.NumberFormat('en-NG', { maximumFractionDigits: 3 }).format(value) + ' ' + unit;
export const kobo = value => {
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(String(value).trim());
  return match ? Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0')) : NaN;
};
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),
  byte => byte.toString(16).padStart(2, '0')).join('');