// Gọi API của Facebook (Graph API, dùng chung cho Instagram) và Zalo OA.
// Địa chỉ API đổi được bằng biến môi trường để chạy thử với máy chủ giả.
import { hmacHex } from './util.js';

let ENV = () => '';
export function setEnv(fn) { ENV = fn; }
const GRAPH = () => ENV('GRAPH_BASE') || 'https://graph.facebook.com/v21.0';
const ZALO_API = () => ENV('ZALO_API_BASE') || 'https://openapi.zalo.me';
const ZALO_OAUTH = () => ENV('ZALO_OAUTH_BASE') || 'https://oauth.zaloapp.com';

export class ApiError extends Error {
  constructor(msg, code, raw) { super(msg); this.code = code; this.raw = raw; }
}

// ---------------- Facebook / Instagram ----------------
async function graph(method, path, token, params = {}, appSecret) {
  const u = new URL(GRAPH() + path);
  const q = { ...params };
  if (token) { q.access_token = token; if (appSecret) q.appsecret_proof = await hmacHex(appSecret, token); }
  let body;
  if (method === 'GET') Object.entries(q).forEach(([k, v]) => u.searchParams.set(k, typeof v === 'object' ? JSON.stringify(v) : v));
  else body = new URLSearchParams(Object.entries(q).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)]));
  const r = await fetch(u, { method, body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    const e = j.error || {};
    throw new ApiError(fbErrorVi(e) || `Facebook lỗi ${r.status}`, e.code || r.status, e);
  }
  return j;
}
function fbErrorVi(e) {
  if (!e || !e.message) return '';
  if (e.code === 10 && /outside of allowed window|24/.test(e.message)) return 'Quá 24 giờ kể từ tin cuối của khách: Facebook không cho nhắn tiếp. Hãy chờ khách nhắn lại.';
  if (e.code === 551 || /isn't available|not available right now/.test(e.message)) return 'Người này hiện không nhận được tin nhắn (đã chặn trang hoặc khóa tài khoản).';
  if (e.code === 190) return 'Mã truy cập Facebook đã hết hạn. Vào Cài đặt → Kết nối lại Facebook.';
  if (e.code === 200 || e.code === 10) return 'Thiếu quyền Facebook: ' + e.message;
  if (/private reply|already been replied/i.test(e.message)) return 'Bình luận này đã được nhắn riêng rồi (Facebook chỉ cho 1 lần).';
  return e.message;
}
export const fb = {
  exchangeToken: (appId, appSecret, shortToken) => graph('GET', '/oauth/access_token', null, { grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: shortToken }),
  async pages(userToken, appSecret) {
    const out = []; let after = null;
    for (let i = 0; i < 10; i++) {
      const p = { fields: 'id,name,access_token,picture{url},instagram_business_account{id,username,name,profile_picture_url}', limit: 100 };
      if (after) p.after = after;
      const j = await graph('GET', '/me/accounts', userToken, p, appSecret);
      out.push(...(j.data || []));
      after = j.paging && j.paging.next && j.paging.cursors && j.paging.cursors.after;
      if (!after) break;
    }
    return out;
  },
  subscribe: (pageId, pageToken, appSecret) => graph('POST', `/${pageId}/subscribed_apps`, pageToken, { subscribed_fields: 'messages,message_echoes,messaging_postbacks,feed' }, appSecret),
  sendText: (pageId, pageToken, psid, text, appSecret, tag) => graph('POST', `/${pageId}/messages`, pageToken,
    tag ? { recipient: { id: psid }, messaging_type: 'MESSAGE_TAG', tag, message: { text } } : { recipient: { id: psid }, messaging_type: 'RESPONSE', message: { text } }, appSecret),
  sendImage: (pageId, pageToken, psid, url, appSecret) => graph('POST', `/${pageId}/messages`, pageToken, { recipient: { id: psid }, messaging_type: 'RESPONSE', message: { attachment: { type: 'image', payload: { url, is_reusable: true } } } }, appSecret),
  privateReply: (pageId, pageToken, commentId, text, appSecret) => graph('POST', `/${pageId}/messages`, pageToken, { recipient: { comment_id: commentId }, message: { text } }, appSecret),
  replyComment: (commentId, pageToken, text, appSecret) => graph('POST', `/${commentId}/comments`, pageToken, { message: text }, appSecret),
  hideComment: (commentId, pageToken, hide, appSecret) => graph('POST', `/${commentId}`, pageToken, { is_hidden: hide ? 'true' : 'false' }, appSecret),
  likeComment: (commentId, pageToken, appSecret) => graph('POST', `/${commentId}/likes`, pageToken, {}, appSecret),
  deleteComment: (commentId, pageToken, appSecret) => graph('DELETE', `/${commentId}`, pageToken, {}, appSecret),
  profile: (psid, pageToken, appSecret) => graph('GET', `/${psid}`, pageToken, { fields: 'name,first_name,last_name,profile_pic' }, appSecret),
  post: (postId, pageToken, appSecret) => graph('GET', `/${postId}`, pageToken, { fields: 'message,permalink_url,full_picture' }, appSecret)
};
export const ig = {
  sendText: (pageId, pageToken, igsid, text, appSecret) => graph('POST', `/${pageId}/messages`, pageToken, { recipient: { id: igsid }, message: { text } }, appSecret),
  privateReply: (pageId, pageToken, commentId, text, appSecret) => graph('POST', `/${pageId}/messages`, pageToken, { recipient: { comment_id: commentId }, message: { text } }, appSecret),
  replyComment: (commentId, pageToken, text, appSecret) => graph('POST', `/${commentId}/replies`, pageToken, { message: text }, appSecret),
  hideComment: (commentId, pageToken, hide, appSecret) => graph('POST', `/${commentId}`, pageToken, { hide: hide ? 'true' : 'false' }, appSecret),
  deleteComment: (commentId, pageToken, appSecret) => graph('DELETE', `/${commentId}`, pageToken, {}, appSecret),
  profile: (igsid, pageToken, appSecret) => graph('GET', `/${igsid}`, pageToken, { fields: 'name,username,profile_pic' }, appSecret),
  media: (mediaId, pageToken, appSecret) => graph('GET', `/${mediaId}`, pageToken, { fields: 'caption,permalink,media_url,thumbnail_url' }, appSecret)
};

// ---------------- Zalo OA ----------------
async function zaloCall(method, path, token, { query, json } = {}) {
  const u = new URL(ZALO_API() + path);
  Object.entries(query || {}).forEach(([k, v]) => u.searchParams.set(k, typeof v === 'object' ? JSON.stringify(v) : v));
  const r = await fetch(u, { method, headers: { access_token: token, ...(json ? { 'Content-Type': 'application/json' } : {}) }, body: json ? JSON.stringify(json) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || (j.error && j.error !== 0)) throw new ApiError(zaloErrorVi(j) || `Zalo lỗi ${r.status}`, j.error || r.status, j);
  return j;
}
function zaloErrorVi(j) {
  const c = j && j.error, m = (j && j.message) || '';
  if (c === -216 || c === -124) return 'Mã truy cập Zalo OA đã hết hạn. Vào Cài đặt → Kết nối lại Zalo OA.';
  if (c === -213 || /not follow|interact/i.test(m)) return 'Người này chưa quan tâm OA hoặc đã quá 7 ngày kể từ lần tương tác cuối: Zalo không cho nhắn.';
  if (c === -230) return 'Người dùng chưa tương tác với OA trong 7 ngày qua.';
  if (c === -240 || /quota/i.test(m)) return 'Đã hết hạn mức tin nhắn của gói Zalo OA.';
  return m;
}
async function zaloToken(appId, appSecret, params) {
  const r = await fetch(ZALO_OAUTH() + '/v4/oa/access_token', {
    method: 'POST', headers: { secret_key: appSecret, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ app_id: appId, ...params })
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) throw new ApiError('Không lấy được mã truy cập Zalo: ' + (j.error_description || j.error_name || j.message || r.status), j.error, j);
  return j;
}
export const zalo = {
  permissionUrl: (appId, redirect, challenge, state) => `${ZALO_OAUTH()}/v4/oa/permission?app_id=${encodeURIComponent(appId)}&redirect_uri=${encodeURIComponent(redirect)}&code_challenge=${challenge}&state=${state}`,
  exchangeCode: (appId, appSecret, code, verifier) => zaloToken(appId, appSecret, { code, grant_type: 'authorization_code', code_verifier: verifier }),
  refresh: (appId, appSecret, refresh) => zaloToken(appId, appSecret, { refresh_token: refresh, grant_type: 'refresh_token' }),
  oaInfo: token => zaloCall('GET', '/v2.0/oa/getoa', token),
  profile: (token, userId) => zaloCall('GET', '/v3.0/oa/user/detail', token, { query: { data: { user_id: userId } } }),
  sendText: (token, userId, text) => zaloCall('POST', '/v3.0/oa/message/cs', token, { json: { recipient: { user_id: userId }, message: { text } } }),
  sendImage: (token, userId, url) => zaloCall('POST', '/v3.0/oa/message/cs', token, { json: { recipient: { user_id: userId }, message: { attachment: { type: 'template', payload: { template_type: 'media', elements: [{ media_type: 'image', url }] } } } } })
};

