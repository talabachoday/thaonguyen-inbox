// Tiện ích dùng chung (chạy được cả Deno lẫn Node: chỉ dùng Web Crypto)
const enc = new TextEncoder();
export const PHONE_RE = /(?:\+?84|0)(?:[\s.\-]?\d){9}(?!\d)/g;
export function normPhone(p) {
  let s = String(p || '').replace(/[^\d+]/g, '');
  if (s.startsWith('+84')) s = '0' + s.slice(3);
  else if (s.startsWith('84') && s.length >= 11) s = '0' + s.slice(2);
  s = s.replace(/\D/g, '');
  if (s.length === 9) s = '0' + s;
  return s;
}
export function findPhones(text) {
  const out = new Set();
  for (const m of String(text || '').matchAll(PHONE_RE)) {
    const p = normPhone(m[0]);
    if (/^0[35789]\d{8}$/.test(p)) out.add(p);
  }
  return [...out];
}
export function fillTpl(t, ctx = {}) {
  const name = String(ctx.name || '').trim();
  const short = name.split(/\s+/).pop() || '';
  return String(t || '').replace(/\{ten\}/g, short || 'anh/chị').replace(/\{hoten\}/g, name || 'anh/chị').replace(/\{trang\}/g, ctx.page || '');
}
// Nhiều mẫu cách nhau bằng dòng "---" → chọn ngẫu nhiên
export function pick(t) { const a = String(t || '').split(/\n-{3,}\n/).map(x => x.trim()).filter(Boolean); return a[Math.floor(Math.random() * a.length)] || ''; }
export const safeId = s => String(s).replace(/[\/\s#?\[\]]/g, '_').slice(0, 500);
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
export const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const randStr = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
export const sha256 = async s => crypto.subtle.digest('SHA-256', typeof s === 'string' ? enc.encode(s) : s);
export const sha256Hex = async s => hex(await sha256(s));
export async function hmacHex(key, data) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, typeof data === 'string' ? enc.encode(data) : data));
}
export function safeEqual(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
export const now = () => Date.now();
