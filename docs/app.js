// Thảo Nguyên Inbox – hộp thư gộp Facebook Fanpage, Instagram, Zalo OA + lên đơn. Chạy trên Supabase.
import * as CONF from './config.js';
const { SUPABASE_URL, APP_NAME } = CONF;
// Khóa công khai (anon) và FB App ID lấy từ máy chủ, khỏi phải sửa file khi đổi dự án
let SRV = {};
try { SRV = await fetch(SUPABASE_URL + '/functions/v1/inbox/config').then(r => r.json()); } catch (e) { /* dùng config.js */ }
const SUPABASE_KEY = CONF.SUPABASE_KEY || SRV.key;
const FB_APP_ID = CONF.FB_APP_ID || SRV.fbAppId || '';
if (!SUPABASE_KEY) document.getElementById('boot').innerHTML = '<p style="padding:24px;text-align:center">Không kết nối được máy chủ. Kiểm tra mạng rồi tải lại trang.</p>';

// ====================== Khởi tạo ======================
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
async function api(action, data = {}) {
  const { data: r, error } = await sb.functions.invoke('inbox', { body: { action, ...data } });
  if (error) {
    let msg = error.message;
    try { const j = await error.context.json(); msg = j.error || msg; } catch (e) { /* giữ nguyên */ }
    throw new Error(msg || 'Lỗi máy chủ');
  }
  return r;
}
// Đổi tên cột Postgres (snake_case) ↔ tên dùng trong app (camelCase)
const camel = o => { if (!o) return o; const r = {}; for (const k in o) r[k.replace(/_([a-z])/g, (m, c) => c.toUpperCase())] = o[k]; return r; };
const snake = o => { const r = {}; for (const k in o) r[k.replace(/[A-Z]/g, c => '_' + c.toLowerCase())] = o[k]; return r; };
const ok = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const updConv = (id, patch) => sb.from('conversations').update(snake(patch)).eq('id', id).then(ok);
const uniq = a => [...new Set(a.filter(Boolean))];
const DOMAIN = 'thaonguyen-inbox.app';
const ROLES = { owner: 'Chủ', admin: 'Quản lý', staff: 'Nhân viên' };
const PLAT = { fb: ['Facebook', '#1877f2', 'f'], ig: ['Instagram', '#d62976', 'ig'], zalo: ['Zalo', '#0068ff', 'Z'] };
const OST = {
  moi: ['Mới', '#2563eb'], xac_nhan: ['Đã xác nhận', '#7c3aed'], dong_goi: ['Đóng gói', '#b7791f'], dang_giao: ['Đang giao', '#0891b2'],
  da_giao: ['Đã giao', '#16a34a'], hoan: ['Hoàn', '#9a3412'], huy: ['Hủy', '#6b7280']
};
const DEF_TAGS = [{ name: 'Hỏi giá', color: '#2563eb' }, { name: 'Đã chốt', color: '#16a34a' }, { name: 'Chờ tư vấn', color: '#d97706' }, { name: 'Khách sỉ', color: '#7c3aed' }, { name: 'Bom hàng', color: '#dc2626' }];
const DEF_QUICK = [
  { key: 'chao', text: 'Dạ em chào anh/chị {ten} ạ. Em có thể giúp gì cho anh/chị ạ?' },
  { key: 'gia', text: 'Dạ sản phẩm này bên em đang có giá ưu đãi ạ. Anh/chị cho em xin số điện thoại để em tư vấn chi tiết nhé!' },
  { key: 'sdt', text: 'Anh/chị để lại số điện thoại giúp em, bên em gọi tư vấn ngay ạ.' },
  { key: 'camon', text: 'Em cảm ơn anh/chị {ten} đã tin tưởng ủng hộ shop ạ ❤️' }
];

const S = {
  me: null, uid: null, role: null, staff: [], cfg: { inbox: {} }, rt: null, channels: {}, convs: [], convLim: 300,
  f: { tab: 'all', ch: '', tag: '', q: '' }, cur: null, msgs: [], orders: [], products: [],
  mode: 'reply', sending: false, seen: new Set()
};

// ====================== Tiện ích ======================
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const now = () => Date.now();
const emailOf = u => u + '@' + DOMAIN;
const money = n => (Math.round(Number(n) || 0)).toLocaleString('vi-VN') + 'đ';
const num = v => Number(String(v || '').replace(/[^\d.-]/g, '')) || 0;
function toast(m, ms = 2800) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, ms); }
function normPhone(p) {
  let s = String(p || '').replace(/[^\d+]/g, '');
  if (s.startsWith('+84')) s = '0' + s.slice(3); else if (s.startsWith('84') && s.length >= 11) s = '0' + s.slice(2);
  s = s.replace(/\D/g, ''); if (s.length === 9) s = '0' + s; return s;
}
function timeShort(t) {
  if (!t) return ''; const d = new Date(t), n = new Date();
  if (d.toDateString() === n.toDateString()) return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  if (now() - t < 6 * 864e5) return ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][d.getDay()];
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
}
const fmtT = t => t ? new Date(t).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: '2-digit' }) : '';
const initials = n => String(n || '?').trim().split(/\s+/).slice(-2).map(w => w[0]).join('').toUpperCase();
const avColor = s => ['#02829b', '#2563eb', '#7c3aed', '#b7791f', '#0f766e', '#db2777'][[...String(s || '')].reduce((a, c) => a + c.charCodeAt(0), 0) % 6];
function randPw(n = 10) { const c = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'; return [...crypto.getRandomValues(new Uint32Array(n))].map(x => c[x % c.length]).join(''); }
const staffOf = u => S.staff.find(x => x.username === u);
const nameOf = u => !u ? '—' : u === 'auto' ? 'Tự động' : u === 'fanpage' ? 'Trang (ngoài app)' : u === 'zalo-oa' ? 'OA (ngoài app)' : (staffOf(u) || {}).name || u;
const roleOf = u => (staffOf(u) || {}).role || 'staff';
const allStaff = () => S.staff.filter(x => x.active).map(x => x.username);
const isAdmin = () => ['owner', 'admin'].includes(S.role);
const inbox = () => S.cfg.inbox || {};
const tags = () => inbox().tags || DEF_TAGS;
const quick = () => inbox().quick || DEF_QUICK;
const tagColor = n => (tags().find(t => t.name === n) || {}).color || '#64748b';
const opt = (v, l, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`;
const fill = (t, c) => String(t).replace(/\{ten\}/g, String((c && c.customer && c.customer.name) || 'anh/chị').trim().split(/\s+/).pop()).replace(/\{hoten\}/g, (c && c.customer && c.customer.name) || 'anh/chị');
const platBadge = p => { const x = PLAT[p] || ['?', '#888', '?']; return `<span class="pb" style="background:${x[1]}" title="${x[0]}">${x[2]}</span>`; };
function avatar(c, size = '') {
  const n = (c.customer && c.customer.name) || '?', url = c.customer && c.customer.avatar;
  return `<div class="av ${size}" style="background:${avColor(n)}">${url ? `<img src="${esc(url)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<span>${esc(initials(n))}</span>${platBadge(c.platform)}</div>`;
}
const IC = {
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
  box: '<path d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8"/>',
  tag: '<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/>',
  back: '<path d="M15 18l-6-6 6-6"/>', info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M17.9 17.9A10 10 0 0 1 12 20c-7 0-11-8-11-8a18 18 0 0 1 5.1-5.9M9.9 4.2A9 9 0 0 1 12 4c7 0 11 8 11 8a18 18 0 0 1-2.2 3.2M1 1l22 22"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>', zap: '<path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/>',
  cart: '<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/>'
};
const ic = (n, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n]}</svg>`;

function openModal(html, onMount) {
  const m = $('#modal'), sh = $('.sheet', m);
  sh.innerHTML = '<button class="x" aria-label="Đóng" data-close>×</button>' + html;
  m.hidden = false; onMount && onMount(sh);
}
function closeModal() { $('#modal').hidden = true; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });

// Tiếng "ting" khi có tin mới
let actx;
function ding() {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(), g = actx.createGain(); o.type = 'sine'; o.frequency.value = 880;
    g.gain.setValueAtTime(.0001, actx.currentTime); g.gain.exponentialRampToValueAtTime(.25, actx.currentTime + .02); g.gain.exponentialRampToValueAtTime(.0001, actx.currentTime + .35);
    o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + .4);
  } catch (e) { }
}

// ====================== Đăng nhập ======================
function showLogin(msg = '', setup = false) {
  $('#boot').hidden = true; const el = $('#app'); el.hidden = false;
  el.innerHTML = `<div class="loginwrap"><div class="lbrand"><img src="logo-full.png" alt="Thảo Nguyên"><p>Hộp thư gộp Fanpage · Instagram · Zalo OA</p></div><div class="login">
    <h1>${setup ? 'Cài đặt lần đầu' : 'Đăng nhập'}</h1>
    <p class="mute">${setup ? 'Tạo tài khoản chủ (quản trị cao nhất).' : esc(APP_NAME)}</p>
    <form id="lf">
      ${setup ? '<label class="f"><span>Họ tên</span><input name="name" required></label>' : ''}
      <label class="f"><span>Tên đăng nhập</span><input name="u" autocomplete="username" autocapitalize="none" required pattern="[a-z0-9_.]{3,30}" title="3–30 ký tự: chữ thường không dấu, số, _ hoặc ."></label>
      <label class="f"><span>Mật khẩu</span><input name="p" type="password" autocomplete="${setup ? 'new-password' : 'current-password'}" required minlength="6"></label>
      <p class="err" id="lerr">${esc(msg)}</p>
      <button class="btn pri" style="width:100%">${setup ? 'Tạo tài khoản chủ' : 'Đăng nhập'}</button>
    </form>
    <p class="small" style="margin-top:18px"><a href="#" id="lsw">${setup ? '← Quay lại đăng nhập' : 'Cài đặt lần đầu? Tạo tài khoản chủ'}</a></p>
  </div></div>`;
  $('#lsw').onclick = e => { e.preventDefault(); showLogin('', !setup); };
  $('#lf').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target), u = fd.get('u').trim().toLowerCase(), p = fd.get('p'), btn = e.target.querySelector('button');
    btn.disabled = true; $('#lerr').textContent = '';
    try {
      if (setup) await api('setup', { username: u, password: p, name: fd.get('name').trim() });
      const { error } = await sb.auth.signInWithPassword({ email: emailOf(u), password: p });
      if (error) throw error;
    } catch (er) {
      const c = (er.code || '') + ' ' + (er.message || '');
      $('#lerr').textContent = /invalid_credentials|Invalid login/i.test(c) ? 'Sai tên đăng nhập hoặc mật khẩu.'
        : /rate|too many/i.test(c) ? 'Thử sai quá nhiều lần, đợi vài phút.' : (er.message || c);
      btn.disabled = false;
    }
  };
}
sb.auth.onAuthStateChange((ev, session) => {
  const uid = session && session.user ? session.user.id : null;
  if (S.authInit && uid === S.uid && ev !== 'SIGNED_OUT') return;
  S.authInit = true; S.uid = uid;
  setTimeout(() => { if (uid) boot(session.user); else { stopAll(); S.me = null; showLogin(S.deniedMsg || ''); S.deniedMsg = ''; } }, 0);
});
function stopAll() {
  if (S.rt) { sb.removeChannel(S.rt); S.rt = null; }
  stopConv(); if (S.ordAllRt) { sb.removeChannel(S.ordAllRt); S.ordAllRt = null; }
}
async function loadStaff() { S.staff = ok(await sb.from('staff').select('*').order('created_at')); const me = S.staff.find(x => x.user_id === S.uid); S.me = me && me.active ? me.username : null; S.role = me ? me.role : null; }
async function loadSettings() { const r = ok(await sb.from('settings').select('*').eq('key', 'inbox').maybeSingle()); S.cfg.inbox = (r && r.value) || {}; }
async function loadChannels() { S.channels = {}; ok(await sb.from('channels').select('*')).forEach(c => S.channels[c.id] = camel(c)); }
async function loadProducts() { S.products = ok(await sb.from('products').select('*').order('name')).map(camel); }
async function saveInbox(patch) { const v = { ...inbox(), ...patch }; ok(await sb.from('settings').upsert({ key: 'inbox', value: v })); S.cfg.inbox = v; }
async function boot(user) {
  stopAll();
  try { await loadStaff(); } catch (e) { S.me = null; }
  if (!S.me) return denied();
  await Promise.all([loadSettings(), loadChannels(), loadProducts()]).catch(e => toast('Lỗi tải dữ liệu: ' + e.message));
  const rerender = () => { if (S.view === 'inbox') renderConvList(); else render(); };
  S.rt = sb.channel('app')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'staff' }, async () => { await loadStaff(); if (!S.me) return denied(); render(); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, async () => { await loadSettings(); rerender(); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'channels' }, async () => { await loadChannels(); rerender(); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, async () => { await loadProducts(); if (S.view === 'sanpham') render(); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, onConvChange)
    .subscribe(st => { if (st === 'SUBSCRIBED' && S.rtReady) loadConvs(); if (st === 'SUBSCRIBED') S.rtReady = true; });
  await loadConvs();
  if (!S.started) { S.started = true; window.addEventListener('hashchange', render); document.addEventListener('visibilitychange', () => { if (!document.hidden && S.me) loadConvs(); }); }
  $('#boot').hidden = true; $('#app').hidden = false; $('#app').innerHTML = '';
  render();
  if ('Notification' in window && Notification.permission === 'default') setTimeout(() => Notification.requestPermission().catch(() => {}), 4000);
}
function denied() { S.deniedMsg = 'Tài khoản này không có quyền vào (đã bị khóa hoặc chưa được thêm).'; showLogin(S.deniedMsg); sb.auth.signOut(); }
async function loadConvs() {
  const r = await sb.from('conversations').select('*').order('updated_at', { ascending: false }).limit(S.convLim);
  if (r.error) return toast('Không tải được hội thoại: ' + r.error.message);
  S.convs = r.data.map(camel); afterConvs();
}
function onConvChange(pl) {
  if (pl.eventType === 'DELETE') { S.convs = S.convs.filter(x => x.id !== pl.old.id); return afterConvs(); }
  const c = camel(pl.new), i = S.convs.findIndex(x => x.id === c.id);
  if (i >= 0) S.convs[i] = c; else S.convs.push(c);
  S.convs.sort((a, b) => b.updatedAt - a.updatedAt);
  if (c.last && !c.last.fromPage && c.last.at > now() - 60e3 && !S.seen.has(c.id + c.last.at)) {
    S.seen.add(c.id + c.last.at);
    if (!c.assignee || c.assignee === S.me) {
      ding();
      if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
        const n = new Notification((c.customer && c.customer.name) || 'Tin mới', { body: c.last.text, icon: 'icon-192.png', tag: c.id });
        n.onclick = () => { window.focus(); location.hash = '#inbox/' + c.id; n.close(); };
      }
    }
  }
  afterConvs();
}
function afterConvs() {
  const unread = S.convs.reduce((a, c) => a + ((c.unread || 0) > 0 ? 1 : 0), 0);
  document.title = (unread ? `(${unread}) ` : '') + APP_NAME;
  if (S.view === 'inbox') { renderConvList(); if (S.cur) { const c = S.convs.find(x => x.id === S.cur); if (c) { renderChatHead(c); renderSide(c); } } }
}

// ====================== Khung app ======================
function route() { const h = (location.hash || '#inbox').slice(1).split('?')[0].split('/'); return { view: h[0] || 'inbox', id: h[1] || null }; }
function render() {
  const views = [['inbox', 'Hội thoại', 'chat'], ['donhang', 'Đơn hàng', 'cart'], ['sanpham', 'Sản phẩm', 'box'], ['baocao', 'Báo cáo', 'chart'], ['caidat', isAdmin() ? 'Cài đặt' : 'Tài khoản', 'gear']];
  let { view, id } = route(); if (!views.some(v => v[0] === view)) view = 'inbox';
  const el = $('#app');
  if (!$('.shell', el)) {
    el.innerHTML = `<div class="shell"><nav class="rail"><img class="rlogo" src="logo-mark.png" alt="Thảo Nguyên"><div class="rnav"></div>
      <div class="rme"><div class="av sm" id="meav"></div><button class="iconbtn" id="out" title="Đăng xuất">${ic('out', 18)}</button></div></nav>
      <div class="main" id="main"></div></div>`;
    $('#out').onclick = () => { if (confirm('Đăng xuất?')) sb.auth.signOut(); };
  }
  const unread = S.convs.filter(c => (c.unread || 0) > 0).length;
  $('.rnav', el).innerHTML = views.map(v => `<a href="#${v[0]}" class="${v[0] === view ? 'on' : ''}" title="${v[1]}">${ic(v[2], 22)}<span>${v[1]}</span>${v[0] === 'inbox' && unread ? `<b class="rbadge">${unread > 99 ? '99+' : unread}</b>` : ''}</a>`).join('');
  $('#meav').textContent = initials(nameOf(S.me)); $('#meav').style.background = avColor(S.me); $('#meav').title = nameOf(S.me) + ' · ' + ROLES[S.role];
  const changed = S.view !== view; S.view = view;
  if (view !== 'inbox') { stopConv(); S.cur = null; }
  if (view !== 'donhang' && S.ordAllRt) { sb.removeChannel(S.ordAllRt); S.ordAllRt = null; }
  if (view === 'inbox') renderInbox(id, changed);
  else if (view === 'donhang') renderOrders();
  else if (view === 'sanpham') renderProducts();
  else if (view === 'baocao') renderReport();
  else renderSettings();
}

// ====================== Hộp thư ======================
function renderInbox(id, rebuild) {
  const m = $('#main');
  if (rebuild || !$('.inbox', m)) {
    m.innerHTML = `<div class="inbox">
      <section class="clist"><div class="chead">
        <div class="row"><h1>Hội thoại</h1><span class="grow"></span><select id="fch" title="Lọc theo kênh"><option value="">Tất cả kênh</option></select></div>
        <input id="fq" type="search" placeholder="Tìm tên, SĐT, nội dung…" value="${esc(S.f.q)}">
        <div class="ftabs" id="ftabs"></div>
        <div class="row"><select id="ftag"><option value="">Mọi thẻ</option></select></div>
      </div><div class="citems" id="citems"></div></section>
      <section class="chat" id="chat"><div class="empty big">${ic('chat', 48)}<p>Chọn một hội thoại để bắt đầu</p></div></section>
      <aside class="cside" id="cside"></aside></div>`;
    let t; $('#fq').oninput = e => { clearTimeout(t); t = setTimeout(() => { S.f.q = e.target.value; renderConvList(); }, 150); };
    $('#fch').onchange = e => { S.f.ch = e.target.value; renderConvList(); };
    $('#ftag').onchange = e => { S.f.tag = e.target.value; renderConvList(); };
    $('#citems').onclick = e => { const r = e.target.closest('[data-cid]'); if (r) location.hash = '#inbox/' + r.dataset.cid; if (e.target.id === 'cmore') { S.convLim += 300; loadConvs(); } };
  }
  renderConvList();
  if (id && id !== S.cur) openConv(id);
  if (!id && S.cur) { S.cur = null; stopConv(); $('#chat').innerHTML = `<div class="empty big">${ic('chat', 48)}<p>Chọn một hội thoại để bắt đầu</p></div>`; $('#cside').innerHTML = ''; }
  $('.inbox').classList.toggle('open', !!id);
}
function convFiltered() {
  const f = S.f, q = f.q.trim().toLowerCase(), qp = normPhone(q);
  return S.convs.filter(c => {
    if (f.ch && c.channelId !== f.ch) return false;
    if (f.tag && !(c.tags || []).includes(f.tag)) return false;
    if (f.tab === 'unread' && !(c.unread > 0)) return false;
    if (f.tab === 'msg' && c.kind !== 'msg') return false;
    if (f.tab === 'cmt' && c.kind !== 'cmt') return false;
    if (f.tab === 'phone' && !c.hasPhone) return false;
    if (f.tab === 'noreply' && !c.needReply) return false;
    if (f.tab === 'mine' && c.assignee !== S.me) return false;
    if (q) {
      const hay = [c.customer && c.customer.name, c.last && c.last.text, (c.phones || []).join(' '), c.customerPhone, c.note].join(' ').toLowerCase();
      if (!hay.includes(q) && !(qp.length >= 4 && (c.phones || []).concat(c.customerPhone || []).some(p => p.includes(qp)))) return false;
    }
    return true;
  });
}
function renderConvList() {
  const box = $('#citems'); if (!box) return;
  const chs = Object.values(S.channels).filter(c => !c.removed);
  $('#fch').innerHTML = '<option value="">Mọi kênh</option>' + chs.map(c => opt(c.id, (PLAT[c.platform] || [''])[0] + ' · ' + c.name, S.f.ch)).join('');
  $('#ftag').innerHTML = '<option value="">Mọi thẻ</option>' + tags().map(t => opt(t.name, t.name, S.f.tag)).join('');
  const cnt = k => S.convs.filter(c => k === 'unread' ? c.unread > 0 : k === 'noreply' ? c.needReply : k === 'mine' ? c.assignee === S.me : true).length;
  $('#ftabs').innerHTML = [['all', 'Tất cả'], ['unread', 'Chưa đọc', cnt('unread')], ['noreply', 'Chưa trả lời', cnt('noreply')], ['msg', 'Tin nhắn'], ['cmt', 'Bình luận'], ['phone', 'Có SĐT'], ['mine', 'Của tôi', cnt('mine')]]
    .map(([k, l, n]) => `<button class="${S.f.tab === k ? 'on' : ''}" data-tab="${k}">${l}${n ? ` <b>${n}</b>` : ''}</button>`).join('');
  $('#ftabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { S.f.tab = b.dataset.tab; renderConvList(); } };
  const L = convFiltered();
  box.innerHTML = L.length ? L.map(c => `<div class="ci${c.id === S.cur ? ' on' : ''}${c.unread > 0 ? ' unread' : ''}" data-cid="${esc(c.id)}">
      ${avatar(c)}
      <div class="cb"><div class="row1"><b class="nm">${esc((c.customer && c.customer.name) || 'Khách')}</b><span class="tm">${timeShort(c.updatedAt)}</span></div>
        <div class="row2"><span class="kind">${c.kind === 'cmt' ? '💬' : ''}</span><span class="pv">${c.last && c.last.fromPage ? '<i>Bạn: </i>' : ''}${esc((c.last && c.last.text) || '')}</span>${c.unread > 0 ? `<b class="ub">${c.unread}</b>` : ''}</div>
        <div class="row3">${c.hasPhone ? `<span class="ph">${ic('phone', 11)} ${esc((c.phones || [])[0] || '')}</span>` : ''}${(c.tags || []).map(t => `<span class="tg" style="--c:${tagColor(t)}">${esc(t)}</span>`).join('')}${c.assignee ? `<span class="as">${esc(nameOf(c.assignee))}</span>` : ''}<span class="pg">${esc(c.pageName || '')}</span></div></div></div>`).join('')
    + (S.convs.length >= S.convLim ? '<button class="btn sm" id="cmore" style="margin:10px auto;display:block">Tải thêm</button>' : '')
    : `<div class="empty">${Object.keys(S.channels).length ? 'Không có hội thoại nào khớp bộ lọc.' : 'Chưa kết nối kênh nào. ' + (isAdmin() ? '<a href="#caidat">Vào Cài đặt để kết nối Fanpage / Zalo OA</a>' : 'Nhờ quản lý kết nối kênh.')}</div>`;
  const rb = $('.rnav .rbadge'), unread = S.convs.filter(c => c.unread > 0).length;
  if (rb) rb.textContent = unread > 99 ? '99+' : unread; else if (unread && $('.rnav a')) $('.rnav a').insertAdjacentHTML('beforeend', `<b class="rbadge">${unread}</b>`);
}

function openConv(id) {
  S.cur = id; S.msgs = []; S.mode = 'reply'; S.replyTo = null;
  stopConv();
  const c = S.convs.find(x => x.id === id);
  $('#chat').innerHTML = `<header class="chhead" id="chhead"></header><div class="msgs" id="msgs"><div class="center"><div class="spin"></div></div></div><div class="composer" id="composer"></div>`;
  if (c) { renderChatHead(c); renderSide(c); renderComposer(c); }
  else sb.from('conversations').select('*').eq('id', id).maybeSingle().then(r => { if (r.data) { const x = camel(r.data); S.convs.push(x); renderChatHead(x); renderSide(x); renderComposer(x); } });
  const loadMsgs = async () => { const r = await sb.from('messages').select('*').eq('conv_id', id).order('at', { ascending: false }).limit(200); if (S.cur === id && r.data) { S.msgs = r.data.map(camel).reverse(); renderMsgs(); } };
  const loadOrd = async () => { const r = await sb.from('orders').select('*').eq('conv_id', id).order('created_at', { ascending: false }).limit(20); if (S.cur === id && r.data) { S.orders = r.data.map(camel); const cc = S.convs.find(x => x.id === S.cur); if (cc) renderSide(cc); } };
  S.convRt = sb.channel('conv-' + id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: 'conv_id=eq.' + id }, pl => {
      const m = camel(pl.new); if (!m || !m.id) return; const i = S.msgs.findIndex(x => x.id === m.id);
      if (i >= 0) S.msgs[i] = m; else S.msgs.push(m); S.msgs.sort((a, b) => a.at - b.at); renderMsgs();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: 'conv_id=eq.' + id }, loadOrd)
    .subscribe(st => { if (st === 'SUBSCRIBED') loadMsgs(); });
  loadMsgs(); loadOrd();
  if (c && c.unread > 0) updConv(id, { unread: 0, readAt: now(), readBy: S.me }).catch(() => {});
  renderConvList();
}
function stopConv() { if (S.convRt) { sb.removeChannel(S.convRt); S.convRt = null; } }
function curConv() { return S.convs.find(x => x.id === S.cur); }
function renderChatHead(c) {
  const h = $('#chhead'); if (!h) return;
  if (c.unread > 0 && !document.hidden) updConv(c.id, { unread: 0, readAt: now(), readBy: S.me }).catch(() => {});
  h.innerHTML = `<a href="#inbox" class="iconbtn mback">${ic('back')}</a>${avatar(c, 'sm')}
    <div class="grow chn"><b>${esc((c.customer && c.customer.name) || 'Khách')}</b><div class="small mute">${(PLAT[c.platform] || [''])[0]} · ${esc(c.pageName || '')} · ${c.kind === 'cmt' ? 'Bình luận' : 'Tin nhắn'}</div></div>
    <select id="asg" title="Người phụ trách"><option value="">Chưa giao</option>${allStaff().map(u => opt(u, nameOf(u), c.assignee || '')).join('')}</select>
    <button class="btn sm" id="done" title="Đánh dấu đã xử lý">${c.needReply ? '✓ Xong' : 'Đã xong'}</button>
    <button class="iconbtn minfo" id="sinfo" title="Thông tin khách">${ic('info')}</button>`;
  $('#asg').onchange = e => updConv(c.id, { assignee: e.target.value || null }).then(() => toast('Đã giao hội thoại'), er => toast(er.message));
  $('#done').onclick = () => updConv(c.id, { needReply: false, unread: 0 }).catch(er => toast(er.message));
  $('#sinfo').onclick = () => $('.inbox').classList.toggle('side');
}
function renderMsgs() {
  const box = $('#msgs'), c = curConv(); if (!box) return;
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80 || !box.dataset.ready;
  let html = '';
  if (c && c.kind === 'cmt' && c.post) html += `<div class="post">${c.post.picture ? `<img src="${esc(c.post.picture)}" alt="" referrerpolicy="no-referrer">` : ''}<div><div class="small mute">Bài viết</div><div class="ptext">${esc(c.post.text || '(không có nội dung)')}</div>${c.post.link ? `<a href="${esc(c.post.link)}" target="_blank" rel="noopener" class="small">Mở bài viết ↗</a>` : ''}</div></div>`;
  let lastDay = '';
  for (const m of S.msgs) {
    const day = new Date(m.at).toLocaleDateString('vi-VN');
    if (day !== lastDay) { html += `<div class="day">${day}</div>`; lastDay = day; }
    const mine = m.sender === 'page';
    const att = (m.attachments || []).map(a => a.type === 'image' && a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener"><img class="mimg" src="${esc(a.url)}" alt="" referrerpolicy="no-referrer"></a>` : a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener" class="matt">📎 ${esc(a.type || 'Tệp')}</a>` : `<span class="matt">[${esc(a.type || 'đính kèm')}]</span>`).join('');
    const cmtAct = c && c.kind === 'cmt' && m.commentId && !mine && !m.deleted ? `<div class="mact">
        <button data-act="reply" data-cm="${esc(m.commentId)}">Trả lời</button>
        ${c.platform !== 'zalo' ? `<button data-act="private" data-cm="${esc(m.commentId)}">Nhắn riêng</button>` : ''}
        <button data-act="${m.hidden ? 'unhide' : 'hide'}" data-cm="${esc(m.commentId)}">${m.hidden ? 'Hiện' : 'Ẩn'}</button>
        ${c.platform === 'fb' ? `<button data-act="like" data-cm="${esc(m.commentId)}">${m.liked ? '♥ Đã thích' : 'Thích'}</button>` : ''}
        ${isAdmin() ? `<button data-act="del" data-cm="${esc(m.commentId)}" class="red">Xóa</button>` : ''}</div>` : '';
    html += `<div class="m ${mine ? 'out' : 'in'}${m.hidden ? ' hidden' : ''}${m.deleted ? ' deleted' : ''}">
      <div class="bub">${m.hidden ? `<span class="hflag">${ic('eyeoff', 12)} Đã ẩn</span>` : ''}${m.deleted ? '<span class="hflag">Đã xóa</span>' : ''}${esc(m.text).replace(/\n/g, '<br>')}${att}</div>
      <div class="meta">${mine ? esc(nameOf(m.byUser)) + (m.auto ? ' · ⚡' : '') + ' · ' : ''}${fmtT(m.at)}${m.edited ? ' · đã sửa' : ''}</div>${cmtAct}</div>`;
  }
  box.innerHTML = html || '<div class="empty">Chưa có tin nhắn.</div>';
  box.dataset.ready = 1;
  if (atBottom) box.scrollTop = box.scrollHeight;
  box.onclick = async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const cm = b.dataset.cm, a = b.dataset.act;
    if (a === 'reply' || a === 'private') { S.mode = a; S.replyTo = cm; renderComposer(curConv()); $('#ctext').focus(); return; }
    b.disabled = true;
    try {
      if (a === 'hide' || a === 'unhide') { await api('hideComment', { convId: S.cur, commentId: cm, hide: a === 'hide' }); toast(a === 'hide' ? 'Đã ẩn bình luận' : 'Đã hiện bình luận'); }
      if (a === 'like') { await api('likeComment', { convId: S.cur, commentId: cm }); toast('Đã thích'); }
      if (a === 'del') { if (!confirm('Xóa hẳn bình luận này trên Facebook?')) { b.disabled = false; return; } await api('deleteComment', { convId: S.cur, commentId: cm }); toast('Đã xóa'); }
    } catch (er) { toast(er.message, 6000); b.disabled = false; }
  };
}
function renderComposer(c) {
  const box = $('#composer'); if (!box || !c) return;
  const isCmt = c.kind === 'cmt';
  if (isCmt && S.mode !== 'private') S.mode = 'reply';
  const win = c.kind === 'msg' && c.lastCustomerAt ? now() - c.lastCustomerAt : 0;
  const limitH = c.platform === 'zalo' ? 7 * 24 : 24;
  const warn = c.kind === 'msg' && c.platform !== 'zalo' && win > 24 * 3600e3 ? 'Đã quá 24 giờ từ tin cuối của khách: Facebook/Instagram có thể chặn tin nhắn này.'
    : c.platform === 'zalo' && win > 7 * 24 * 3600e3 ? 'Đã quá 7 ngày từ lần tương tác cuối: Zalo không cho nhắn tiếp.' : '';
  box.innerHTML = `${isCmt ? `<div class="cmode"><button data-mode="reply" class="${S.mode === 'reply' ? 'on' : ''}">Trả lời bình luận</button>${c.platform !== 'zalo' ? `<button data-mode="private" class="${S.mode === 'private' ? 'on' : ''}"${c.privateReplied && !S.replyTo ? ' title="Đã nhắn riêng 1 lần"' : ''}>Nhắn riêng (Messenger)</button>` : ''}
      ${S.replyTo ? `<span class="small mute">→ trả lời bình luận đã chọn <a href="#" id="clrrep">bỏ chọn</a></span>` : '<span class="small mute">→ bình luận mới nhất</span>'}</div>` : ''}
    ${warn ? `<div class="warn small">⚠ ${warn}</div>` : ''}
    <div class="qbar" id="qbar">${quick().map((q, i) => `<button data-q="${i}" title="${esc(q.text)}">/${esc(q.key)}</button>`).join('')}</div>
    <div class="crow"><textarea id="ctext" rows="1" placeholder="${isCmt ? (S.mode === 'private' ? 'Nhắn riêng vào Messenger của khách…' : 'Trả lời công khai dưới bình luận…') : 'Nhập tin nhắn… (gõ / để chọn mẫu)'}"></textarea>
      <button class="btn pri" id="csend" title="Gửi">${ic('send', 18)}</button></div>
    <div class="qpop" id="qpop" hidden></div>`;
  const ta = $('#ctext');
  box.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { S.mode = b.dataset.mode; renderComposer(curConv()); $('#ctext').focus(); });
  if ($('#clrrep')) $('#clrrep').onclick = e => { e.preventDefault(); S.replyTo = null; renderComposer(curConv()); };
  $('#qbar').onclick = e => { const b = e.target.closest('[data-q]'); if (b) { ta.value = fill(quick()[+b.dataset.q].text, curConv()); ta.focus(); grow(); } };
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(160, ta.scrollHeight) + 'px'; };
  const pop = $('#qpop');
  ta.oninput = () => {
    grow();
    const m = ta.value.match(/^\/(\S*)$/);
    if (!m) { pop.hidden = true; return; }
    const L = quick().filter(q => q.key.startsWith(m[1]) || q.text.toLowerCase().includes(m[1].toLowerCase()));
    pop.innerHTML = L.map((q, i) => `<button data-k="${esc(q.key)}" class="${i === 0 ? 'on' : ''}"><b>/${esc(q.key)}</b> ${esc(q.text.slice(0, 80))}</button>`).join('') || '<div class="small mute" style="padding:8px">Không có mẫu</div>';
    pop.hidden = false;
  };
  pop.onclick = e => { const b = e.target.closest('[data-k]'); if (b) { ta.value = fill(quick().find(q => q.key === b.dataset.k).text, curConv()); pop.hidden = true; ta.focus(); grow(); } };
  ta.onkeydown = e => {
    if (!pop.hidden && (e.key === 'Enter' || e.key === 'Tab')) { const b = pop.querySelector('.on'); if (b) { e.preventDefault(); b.click(); return; } }
    if (e.key === 'Escape') pop.hidden = true;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  };
  $('#csend').onclick = send;
  async function send() {
    const text = ta.value.trim(), c2 = curConv(); if (!text || S.sending || !c2) return;
    S.sending = true; $('#csend').disabled = true;
    try {
      if (c2.kind === 'msg') await api('send', { convId: c2.id, text });
      else if (S.mode === 'private') { const r = await api('privateReply', { convId: c2.id, commentId: S.replyTo, text }); toast('Đã nhắn riêng. Hội thoại Messenger đã được tạo.'); if (r && r.msgConv) setTimeout(() => toast('Mở mục Tin nhắn để tiếp tục trò chuyện'), 1500); }
      else await api('replyComment', { convId: c2.id, commentId: S.replyTo, text });
      ta.value = ''; grow(); S.replyTo = null; if (c2.kind === 'cmt') renderComposer(c2);
    } catch (er) { toast(er.message, 7000); }
    S.sending = false; if ($('#csend')) $('#csend').disabled = false;
  }
}

// ---------- Cột phải: khách hàng + đơn hàng ----------
function renderSide(c) {
  const box = $('#cside'); if (!box) return;
  if (box.contains(document.activeElement) && document.activeElement.matches('input,textarea')) return; // đang gõ thì không vẽ lại
  const phones = [...new Set([c.customerPhone, ...(c.phones || [])].filter(Boolean))];
  box.innerHTML = `<button class="btn sm sclose" onclick="document.querySelector('.inbox').classList.remove('side')">← Quay lại chat</button><div class="sblock center-t">${avatar(c, 'lg')}<h3>${esc(c.customerName || (c.customer && c.customer.name) || 'Khách')}</h3>
      <div class="small mute">${(PLAT[c.platform] || [''])[0]} · ${esc(c.pageName || '')}</div>
      <div class="small mute">Bắt đầu ${fmtT(c.createdAt)}</div></div>
    <div class="sblock"><h4>Số điện thoại</h4>${phones.length ? phones.map(p => `<div class="phrow"><a href="tel:${esc(p)}">${ic('phone', 14)} ${esc(p)}</a><button class="iconbtn sm" data-copy="${esc(p)}" title="Sao chép">⧉</button></div>`).join('') : '<p class="small mute">Chưa có. Số điện thoại khách gửi trong tin nhắn/bình luận sẽ tự hiện ở đây.</p>'}</div>
    <div class="sblock"><h4>Thẻ</h4><div class="tags">${tags().map(t => `<button class="tg${(c.tags || []).includes(t.name) ? ' on' : ''}" style="--c:${t.color}" data-tag="${esc(t.name)}">${esc(t.name)}</button>`).join('')}</div></div>
    <div class="sblock"><h4>Thông tin giao hàng</h4>
      <input id="cname" placeholder="Họ tên" value="${esc(c.customerName || (c.customer && c.customer.name) || '')}">
      <input id="cphone" placeholder="Số điện thoại" inputmode="tel" value="${esc(c.customerPhone || phones[0] || '')}">
      <textarea id="caddr" rows="2" placeholder="Địa chỉ giao hàng">${esc(c.address || '')}</textarea>
      <textarea id="cnote" rows="2" placeholder="Ghi chú nội bộ (khách không thấy)">${esc(c.note || '')}</textarea>
      <button class="btn sm" id="csave">Lưu thông tin</button></div>
    <div class="sblock"><div class="row"><h4 class="grow">Đơn hàng (${S.orders.length})</h4><button class="btn sm gold" id="neword">${ic('cart', 15)} Tạo đơn</button></div>
      ${S.orders.map(o => `<div class="ordmini" data-oid="${o.id}"><div class="row"><b class="grow">#${esc(o.code || o.id.slice(0, 6))}</b><span class="badge" style="background:${(OST[o.status] || ['', '#888'])[1]}">${(OST[o.status] || [o.status])[0]}</span></div>
        <div class="small">${(o.items || []).map(i => esc(i.name) + ' ×' + i.qty).join(', ')}</div><div class="small"><b>${money(o.total)}</b> · ${fmtT(o.createdAt)}</div></div>`).join('') || '<p class="small mute">Chưa có đơn.</p>'}</div>`;
  box.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => navigator.clipboard.writeText(b.dataset.copy).then(() => toast('Đã sao chép')));
  box.querySelectorAll('[data-tag]').forEach(b => b.onclick = () => { const t = b.dataset.tag, L = c.tags || []; updConv(c.id, { tags: L.includes(t) ? L.filter(x => x !== t) : L.concat(t) }).catch(er => toast(er.message)); });
  $('#csave').onclick = () => {
    const ph = normPhone($('#cphone').value);
    updConv(c.id, { customerName: $('#cname').value.trim(), customerPhone: ph, address: $('#caddr').value.trim(), note: $('#cnote').value.trim(), ...(ph ? { hasPhone: true, phones: uniq([...(c.phones || []), ph]) } : {}) })
      .then(() => toast('Đã lưu')).catch(e => toast(e.message));
  };
  $('#neword').onclick = () => orderForm(null, c);
  box.querySelectorAll('[data-oid]').forEach(el => el.onclick = () => orderForm(S.orders.find(o => o.id === el.dataset.oid), c));
}

// ====================== Đơn hàng ======================
function orderForm(o, c) {
  const isNew = !o;
  o = o || { items: [], shipFee: 0, discount: 0, status: 'moi', name: c ? (c.customerName || (c.customer && c.customer.name) || '') : '', phone: c ? (c.customerPhone || (c.phones || [])[0] || '') : '', address: c ? c.address || '' : '' };
  let items = (o.items || []).map(x => ({ ...x }));
  openModal(`<h2>${isNew ? 'Tạo đơn hàng' : 'Đơn #' + esc(o.code || o.id.slice(0, 6))}</h2>
    <form id="of" style="margin-top:12px">
      <div class="grid2f"><label class="f"><span>Tên người nhận</span><input name="name" required value="${esc(o.name)}"></label>
      <label class="f"><span>Số điện thoại</span><input name="phone" required inputmode="tel" value="${esc(o.phone)}"></label></div>
      <label class="f"><span>Địa chỉ giao hàng</span><textarea name="address" rows="2" required>${esc(o.address)}</textarea></label>
      <label class="f"><span>Thêm sản phẩm</span><input id="psearch" list="plist" placeholder="Gõ tên hoặc mã sản phẩm rồi chọn…"><datalist id="plist">${S.products.map(p => `<option value="${esc(p.name)}">${esc(p.sku || '')} · ${money(p.price)}</option>`).join('')}</datalist></label>
      <div id="oitems"></div>
      <button type="button" class="btn sm" id="addline">＋ Thêm dòng tự nhập</button>
      <div class="grid2f" style="margin-top:12px"><label class="f"><span>Phí giao hàng</span><input name="shipFee" inputmode="numeric" value="${o.shipFee || 0}"></label>
      <label class="f"><span>Giảm giá</span><input name="discount" inputmode="numeric" value="${o.discount || 0}"></label></div>
      <div class="grid2f"><label class="f"><span>Trạng thái</span><select name="status">${Object.entries(OST).map(([k, v]) => opt(k, v[0], o.status)).join('')}</select></label>
      <label class="f"><span>Thu hộ (COD)</span><select name="cod">${opt('1', 'Có – khách trả khi nhận', o.cod === false ? '0' : '1')}${opt('0', 'Không – đã chuyển khoản', o.cod === false ? '0' : '1')}</select></label></div>
      <label class="f"><span>Ghi chú đơn</span><input name="note" value="${esc(o.note || '')}"></label>
      <div class="ototal">Tổng cộng: <b id="otot"></b></div>
      <p class="err" id="oerr"></p>
      <div class="row"><button class="btn pri grow">${isNew ? 'Tạo đơn' : 'Lưu đơn'}</button>${c && c.kind === 'msg' ? '<button type="button" class="btn" id="osend">Lưu &amp; gửi xác nhận cho khách</button>' : ''}${!isNew && isAdmin() ? '<button type="button" class="btn red" id="odel">Xóa</button>' : ''}</div>
    </form>`, sh => {
    const f = $('#of', sh);
    const draw = () => {
      $('#oitems', sh).innerHTML = items.length ? `<table class="otab"><thead><tr><th>Sản phẩm</th><th class="n">SL</th><th class="n">Đơn giá</th><th class="n">Thành tiền</th><th></th></tr></thead><tbody>${items.map((it, i) => `<tr>
        <td><input data-i="${i}" data-k="name" value="${esc(it.name)}"></td><td class="n"><input data-i="${i}" data-k="qty" inputmode="numeric" value="${it.qty}" style="width:56px"></td>
        <td class="n"><input data-i="${i}" data-k="price" inputmode="numeric" value="${it.price}" style="width:100px"></td><td class="n">${money(it.qty * it.price)}</td><td><button type="button" class="iconbtn sm" data-rm="${i}">✕</button></td></tr>`).join('')}</tbody></table>` : '<p class="small mute">Chưa có sản phẩm.</p>';
      calc();
    };
    const total = () => items.reduce((a, it) => a + it.qty * it.price, 0) + num(f.shipFee.value) - num(f.discount.value);
    const calc = () => { $('#otot', sh).textContent = money(total()); };
    $('#oitems', sh).oninput = e => { const i = e.target.dataset.i; if (i == null) return; const k = e.target.dataset.k; items[i][k] = k === 'name' ? e.target.value : num(e.target.value); calc(); };
    $('#oitems', sh).onchange = () => draw();
    $('#oitems', sh).onclick = e => { const b = e.target.closest('[data-rm]'); if (b) { items.splice(+b.dataset.rm, 1); draw(); } };
    f.shipFee.oninput = f.discount.oninput = calc;
    $('#psearch', sh).onchange = e => { const p = S.products.find(x => x.name === e.target.value || x.sku === e.target.value); if (p) { const ex = items.find(x => x.pid === p.id); if (ex) ex.qty++; else items.push({ pid: p.id, name: p.name, sku: p.sku || '', price: p.price || 0, qty: 1 }); e.target.value = ''; draw(); } };
    $('#addline', sh).onclick = () => { items.push({ name: '', price: 0, qty: 1 }); draw(); };
    draw();
    const save = async (sendConfirm) => {
      $('#oerr', sh).textContent = '';
      items = items.filter(it => it.name && it.qty > 0);
      if (!items.length) { $('#oerr', sh).textContent = 'Đơn cần ít nhất 1 sản phẩm.'; return; }
      const fd = new FormData(f), t = now();
      const d = { name: fd.get('name').trim(), phone: normPhone(fd.get('phone')), address: fd.get('address').trim(), items, shipFee: num(fd.get('shipFee')), discount: num(fd.get('discount')), status: fd.get('status'), cod: fd.get('cod') === '1', note: fd.get('note').trim(), updatedAt: t, updatedBy: S.me };
      d.subtotal = items.reduce((a, it) => a + it.qty * it.price, 0); d.total = d.subtotal + d.shipFee - d.discount;
      try {
        let id = o.id, code = o.code;
        if (isNew) {
          id = crypto.randomUUID();
          code = new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + id.slice(0, 4).toUpperCase();
          Object.assign(d, { code, createdAt: t, createdBy: S.me, convId: c ? c.id : null, channelId: c ? c.channelId : null, platform: c ? c.platform : null, history: [{ status: d.status, by: S.me, at: t }] });
          ok(await sb.from('orders').insert(snake({ id, ...d })));
          if (c) await updConv(c.id, { orderCount: (c.orderCount || 0) + 1, lastOrderAt: t, customerName: d.name, customerPhone: d.phone, address: d.address, hasPhone: true, phones: uniq([...(c.phones || []), d.phone]), tags: uniq([...(c.tags || []), 'Đã chốt']) }).catch(() => {});
        } else {
          if (d.status !== o.status) d.history = (o.history || []).concat([{ status: d.status, by: S.me, at: t }]);
          ok(await sb.from('orders').update(snake(d)).eq('id', id));
        }
        if (sendConfirm && c) {
          const msg = `Dạ em xác nhận đơn hàng #${code}:\n${items.map(i => `• ${i.name} × ${i.qty} = ${money(i.qty * i.price)}`).join('\n')}${d.shipFee ? `\n• Phí giao: ${money(d.shipFee)}` : ''}${d.discount ? `\n• Giảm giá: -${money(d.discount)}` : ''}\nTổng: ${money(d.total)}${d.cod ? ' (thanh toán khi nhận hàng)' : ''}\nNgười nhận: ${d.name} – ${d.phone}\nĐịa chỉ: ${d.address}\nAnh/chị kiểm tra giúp em nhé ạ!`;
          await api('send', { convId: c.id, text: msg });
        }
        closeModal(); toast(isNew ? 'Đã tạo đơn #' + code : 'Đã lưu đơn');
      } catch (er) { $('#oerr', sh).textContent = er.message; }
    };
    f.onsubmit = e => { e.preventDefault(); save(false); };
    if ($('#osend', sh)) $('#osend', sh).onclick = () => { if (f.reportValidity()) save(true); };
    if ($('#odel', sh)) $('#odel', sh).onclick = async () => { if (confirm('Xóa đơn này?')) { ok(await sb.from('orders').delete().eq('id', o.id)); closeModal(); toast('Đã xóa đơn'); } };
  });
}
let ordersAll = [], ordSt = 'all', ordQ = '';
async function renderOrders() {
  const m = $('#main');
  m.innerHTML = `<div class="page"><div class="row"><h1 class="grow">Đơn hàng</h1><input id="oq" type="search" placeholder="Tìm mã đơn, tên, SĐT…" value="${esc(ordQ)}" style="max-width:280px"><button class="btn gold" id="onew">${ic('cart', 16)} Tạo đơn</button></div>
    <div class="card pad0"><div class="stabs" id="otabs"></div><div id="olist" class="tw"><div class="center" style="min-height:160px"><div class="spin"></div></div></div></div></div>`;
  $('#onew').onclick = () => orderForm(null, null);
  let t; $('#oq').oninput = e => { clearTimeout(t); t = setTimeout(() => { ordQ = e.target.value; drawOrders(); }, 150); };
  const load = async () => { const r = await sb.from('orders').select('*').order('created_at', { ascending: false }).limit(500); if (r.data) { ordersAll = r.data.map(camel); if (S.view === 'donhang') drawOrders(); } };
  if (S.ordAllRt) sb.removeChannel(S.ordAllRt);
  S.ordAllRt = sb.channel('orders-all').on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, load).subscribe();
  load();
}
function drawOrders() {
  const q = ordQ.trim().toLowerCase();
  const base = ordersAll.filter(o => !q || [o.code, o.name, o.phone, o.address].join(' ').toLowerCase().includes(q));
  const cnt = k => base.filter(o => k === 'all' || o.status === k).length;
  $('#otabs').innerHTML = [['all', 'Tất cả'], ...Object.entries(OST).map(([k, v]) => [k, v[0]])].map(([k, l]) => `<button class="stab${ordSt === k ? ' on' : ''}" data-s="${k}">${l}<b>${cnt(k)}</b></button>`).join('');
  $('#otabs').onclick = e => { const b = e.target.closest('[data-s]'); if (b) { ordSt = b.dataset.s; drawOrders(); } };
  const L = base.filter(o => ordSt === 'all' || o.status === ordSt);
  const sum = L.filter(o => o.status !== 'huy' && o.status !== 'hoan').reduce((a, o) => a + (o.total || 0), 0);
  $('#olist').innerHTML = L.length ? `<table class="dtable"><thead><tr><th>Mã đơn</th><th>Khách</th><th>Sản phẩm</th><th class="n">Tổng</th><th>Trạng thái</th><th>Kênh</th><th>Người tạo</th><th>Ngày</th></tr></thead><tbody>
    ${L.map(o => `<tr data-oid="${o.id}"><td><b>#${esc(o.code || o.id.slice(0, 6))}</b></td><td>${esc(o.name)}<div class="small mute">${esc(o.phone)}</div></td>
      <td class="wrap small">${(o.items || []).map(i => esc(i.name) + ' ×' + i.qty).join(', ')}</td><td class="n"><b>${money(o.total)}</b>${o.cod ? '<div class="small mute">COD</div>' : ''}</td>
      <td><select data-st="${o.id}" class="stsel" style="--c:${(OST[o.status] || ['', '#888'])[1]}">${Object.entries(OST).map(([k, v]) => opt(k, v[0], o.status)).join('')}</select></td>
      <td>${o.platform ? platBadge(o.platform) : '—'}</td><td class="small">${esc(nameOf(o.createdBy))}</td><td class="small mute">${fmtT(o.createdAt)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="3"><b>${L.length} đơn</b> (không tính Hủy/Hoàn)</td><td class="n"><b>${money(sum)}</b></td><td colspan="4"></td></tr></tfoot></table>` : '<div class="empty">Chưa có đơn hàng.</div>';
  $('#olist').onchange = async e => {
    const s = e.target.closest('[data-st]'); if (!s) return;
    const o = ordersAll.find(x => x.id === s.dataset.st), t = now();
    ok(await sb.from('orders').update(snake({ status: s.value, updatedAt: t, updatedBy: S.me, history: (o.history || []).concat([{ status: s.value, by: S.me, at: t }]) })).eq('id', o.id));
    toast('Đã chuyển sang ' + OST[s.value][0]);
  };
  $('#olist').onclick = e => {
    if (e.target.closest('select')) return;
    const r = e.target.closest('[data-oid]'); if (!r) return;
    const o = ordersAll.find(x => x.id === r.dataset.oid);
    orderForm(o, o.convId ? S.convs.find(c => c.id === o.convId) || null : null);
  };
}

// ====================== Sản phẩm ======================
function renderProducts() {
  const m = $('#main');
  m.innerHTML = `<div class="page"><div class="row"><h1 class="grow">Sản phẩm (${S.products.length})</h1>${isAdmin() ? `<button class="btn gold" id="pnew">＋ Thêm sản phẩm</button>` : ''}</div>
    <div class="card pad0 tw">${S.products.length ? `<table class="dtable"><thead><tr><th>Tên sản phẩm</th><th>Mã</th><th class="n">Giá bán</th><th class="n">Tồn kho</th><th>Ghi chú</th></tr></thead><tbody>
      ${S.products.map(p => `<tr data-pid="${p.id}"><td><b>${esc(p.name)}</b></td><td>${esc(p.sku || '')}</td><td class="n">${money(p.price)}</td><td class="n">${p.stock == null || p.stock === '' ? '—' : p.stock}</td><td class="small mute wrap">${esc(p.note || '')}</td></tr>`).join('')}</tbody></table>`
      : '<div class="empty">Chưa có sản phẩm. Thêm sản phẩm để lên đơn nhanh trong khung chat.</div>'}</div></div>`;
  if ($('#pnew')) $('#pnew').onclick = () => productForm();
  m.querySelectorAll('[data-pid]').forEach(r => r.onclick = () => isAdmin() && productForm(S.products.find(p => p.id === r.dataset.pid)));
}
function productForm(p) {
  const isNew = !p; p = p || {};
  openModal(`<h2>${isNew ? 'Thêm sản phẩm' : 'Sửa sản phẩm'}</h2><form id="pf" style="margin-top:12px">
    <label class="f"><span>Tên sản phẩm</span><input name="name" required value="${esc(p.name || '')}"></label>
    <div class="grid2f"><label class="f"><span>Mã (SKU)</span><input name="sku" value="${esc(p.sku || '')}"></label><label class="f"><span>Giá bán</span><input name="price" inputmode="numeric" required value="${p.price || ''}"></label></div>
    <div class="grid2f"><label class="f"><span>Tồn kho (để trống nếu không theo dõi)</span><input name="stock" inputmode="numeric" value="${p.stock ?? ''}"></label><label class="f"><span>Ghi chú</span><input name="note" value="${esc(p.note || '')}"></label></div>
    <div class="row"><button class="btn pri grow">Lưu</button>${isNew ? '' : '<button type="button" class="btn red" id="pdel">Xóa</button>'}</div></form>`, sh => {
    $('#pf', sh).onsubmit = async e => {
      e.preventDefault(); const fd = new FormData(e.target);
      const d = { name: fd.get('name').trim(), sku: fd.get('sku').trim(), price: num(fd.get('price')), stock: fd.get('stock') === '' ? null : num(fd.get('stock')), note: fd.get('note').trim(), updatedAt: now() };
      try { ok(isNew ? await sb.from('products').insert(snake(d)) : await sb.from('products').update(snake(d)).eq('id', p.id)); await loadProducts(); render(); closeModal(); toast('Đã lưu'); } catch (er) { toast(er.message); }
    };
    if ($('#pdel', sh)) $('#pdel', sh).onclick = async () => { if (confirm('Xóa sản phẩm?')) { ok(await sb.from('products').delete().eq('id', p.id)); await loadProducts(); render(); closeModal(); } };
  });
}

// ====================== Báo cáo ======================
async function renderReport() {
  const m = $('#main');
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  S.rp = S.rp || 7;
  m.innerHTML = `<div class="page"><div class="row"><h1 class="grow">Báo cáo</h1><div class="chips">${[[1, 'Hôm nay'], [7, '7 ngày'], [30, '30 ngày']].map(([k, l]) => `<button class="chip${S.rp === k ? ' on' : ''}" data-r="${k}">${l}</button>`).join('')}</div></div><div id="rout"><div class="center" style="min-height:200px"><div class="spin"></div></div></div></div>`;
  m.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { S.rp = +b.dataset.r; renderReport(); });
  const from = d0.getTime() - (S.rp - 1) * 864e5;
  try {
    const [cq, oq] = await Promise.all([
      sb.from('conversations').select('channel_id,kind,has_phone,created_at').gte('created_at', from).limit(5000).then(ok),
      sb.from('orders').select('channel_id,status,total,created_by,created_at').gte('created_at', from).limit(5000).then(ok)]);
    const C = cq.map(camel), O = oq.map(camel).filter(o => o.status !== 'huy');
    const byCh = {}; C.forEach(c => { const k = c.channelId; const x = byCh[k] = byCh[k] || { msg: 0, cmt: 0, phone: 0, ord: 0, rev: 0 }; x[c.kind === 'cmt' ? 'cmt' : 'msg']++; if (c.hasPhone) x.phone++; });
    O.forEach(o => { if (!o.channelId) return; const x = byCh[o.channelId] = byCh[o.channelId] || { msg: 0, cmt: 0, phone: 0, ord: 0, rev: 0 }; x.ord++; x.rev += o.total || 0; });
    const byU = {}; O.forEach(o => { const x = byU[o.createdBy] = byU[o.createdBy] || { n: 0, rev: 0 }; x.n++; x.rev += o.total || 0; });
    const phones = C.filter(c => c.hasPhone).length, rev = O.reduce((a, o) => a + (o.total || 0), 0);
    $('#rout').innerHTML = `<div class="kpis">
        <div class="kpi"><div class="v">${C.length}</div><div class="l">Hội thoại mới</div></div>
        <div class="kpi"><div class="v">${phones}</div><div class="l">Khách để lại SĐT · ${C.length ? Math.round(phones * 100 / C.length) : 0}%</div></div>
        <div class="kpi"><div class="v">${O.length}</div><div class="l">Đơn hàng (trừ hủy)</div></div>
        <div class="kpi"><div class="v">${money(rev)}</div><div class="l">Doanh thu đơn</div></div></div>
      <div class="card pad0 tw"><h2 class="ph2">Theo kênh</h2><table class="dtable"><thead><tr><th>Kênh</th><th class="n">Tin nhắn</th><th class="n">Bình luận</th><th class="n">Có SĐT</th><th class="n">Đơn</th><th class="n">Doanh thu</th></tr></thead><tbody>
        ${Object.entries(byCh).map(([k, x]) => { const ch = S.channels[k] || {}; return `<tr><td>${platBadge(ch.platform)} ${esc(ch.name || k)}</td><td class="n">${x.msg}</td><td class="n">${x.cmt}</td><td class="n">${x.phone}</td><td class="n">${x.ord}</td><td class="n">${money(x.rev)}</td></tr>`; }).join('') || '<tr><td colspan="6" class="mute">Chưa có dữ liệu</td></tr>'}</tbody></table></div>
      <div class="card pad0 tw"><h2 class="ph2">Theo nhân viên</h2><table class="dtable"><thead><tr><th>Nhân viên</th><th class="n">Số đơn</th><th class="n">Doanh thu</th></tr></thead><tbody>
        ${Object.entries(byU).sort((a, b) => b[1].rev - a[1].rev).map(([u, x]) => `<tr><td>${esc(nameOf(u))}</td><td class="n">${x.n}</td><td class="n">${money(x.rev)}</td></tr>`).join('') || '<tr><td colspan="3" class="mute">Chưa có đơn</td></tr>'}</tbody></table></div>`;
  } catch (e) { $('#rout').innerHTML = `<p class="err">Không tải được báo cáo: ${esc(e.message)}</p>`; }
}

// ====================== Cài đặt ======================
function renderSettings() {
  const m = $('#main');
  const q = new URLSearchParams((location.hash.split('?')[1]) || '');
  if (q.get('zalo') === 'ok') { toast('Đã kết nối Zalo OA'); history.replaceState(null, '', '#caidat'); }
  if (q.get('zalo') === 'loi') { toast('Kết nối Zalo lỗi: ' + (q.get('msg') || ''), 8000); history.replaceState(null, '', '#caidat'); }
  const chs = Object.values(S.channels).filter(c => !c.removed);
  m.innerHTML = `<div class="page narrow"><h1>${isAdmin() ? 'Cài đặt' : 'Tài khoản'}</h1>
    <div class="card"><h2>Tài khoản của tôi</h2><p class="small">Tên đăng nhập: <b>${esc(S.me)}</b> · ${ROLES[S.role]}</p>
      <div class="row"><button class="btn" id="chpw">Đổi mật khẩu</button><button class="btn" id="noti">🔔 Bật thông báo trên máy này</button></div></div>
    ${isAdmin() ? `
    <div class="card"><h2>Kênh đã kết nối (${chs.length})</h2>
      <div class="row" style="margin-bottom:12px"><button class="btn fbbtn" id="cfb">${platBadge('fb')} Kết nối Facebook / Instagram</button><button class="btn zabtn" id="cza">${platBadge('zalo')} Kết nối Zalo OA</button></div>
      ${chs.map(c => `<div class="chrow"><div class="av sm" style="background:${(PLAT[c.platform] || [])[1]}">${c.avatar ? `<img src="${esc(c.avatar)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<span>${esc(initials(c.name))}</span>${platBadge(c.platform)}</div>
        <div class="grow"><b>${esc(c.name)}</b><div class="small mute">${(PLAT[c.platform] || [''])[0]} · kết nối ${fmtT(c.connectedAt)}${c.on === false ? ' · <b>đang tắt</b>' : ''}</div>${c.error ? `<div class="small err">${esc(c.error)}</div>` : ''}</div>
        <button class="btn sm" data-chset="${c.id}">⚡ Tự động</button></div>`).join('') || '<p class="small mute">Chưa có kênh nào.</p>'}
    </div>
    <div class="card"><h2>Thẻ hội thoại</h2><p class="small mute">Mỗi dòng 1 thẻ: <code>Tên thẻ | #màu</code></p>
      <textarea id="tagsTa" rows="6">${esc(tags().map(t => t.name + ' | ' + t.color).join('\n'))}</textarea><button class="btn pri sm" id="tagsSave">Lưu thẻ</button></div>
    <div class="card"><h2>Mẫu trả lời nhanh</h2><p class="small mute">Mỗi mẫu 1 dòng: <code>từ khóa | nội dung</code>. Trong ô chat gõ <b>/từ khóa</b>. Dùng <code>{ten}</code>, <code>{hoten}</code> để tự điền tên khách.</p>
      <textarea id="quickTa" rows="7">${esc(quick().map(q => q.key + ' | ' + q.text).join('\n'))}</textarea><button class="btn pri sm" id="quickSave">Lưu mẫu</button></div>
    <div class="card"><h2>Tự chia hội thoại mới</h2>
      <label class="row"><input type="checkbox" id="aaOn"${inbox().autoAssign ? ' checked' : ''}> Tự giao hội thoại mới lần lượt cho các nhân viên được chọn</label>
      <div class="chips" style="flex-wrap:wrap;margin:10px 0">${allStaff().map(u => `<label class="chip"><input type="checkbox" data-ag="${esc(u)}"${(inbox().agents || []).includes(u) ? ' checked' : ''}> ${esc(nameOf(u))}</label>`).join('')}</div>
      <button class="btn pri sm" id="aaSave">Lưu</button></div>
    <div class="card"><h2>Nhân viên (${allStaff().length})</h2>
      <div class="tw"><table class="dtable"><thead><tr><th>Tên đăng nhập</th><th>Họ tên</th><th>Vai trò</th><th></th></tr></thead><tbody>
      ${S.staff.map(x => x.username).map(u => `<tr><td>${esc(u)}</td><td>${esc(nameOf(u))}</td><td>${ROLES[roleOf(u)]}${staffOf(u).active ? '' : ' · <b class="err">đã khóa</b>'}</td><td>${roleOf(u) === 'owner' ? '' : `<button class="btn sm" data-ed="${esc(u)}">Sửa</button>`}</td></tr>`).join('')}</tbody></table></div>
      <button class="btn pri" id="addst" style="margin-top:10px">＋ Thêm nhân viên</button></div>
    <div class="card"><h2>Nhật ký tự động</h2><div id="evs" class="small mute">Đang tải…</div></div>` : ''}</div>`;
  $('#chpw').onclick = changePw;
  $('#noti').onclick = () => Notification.requestPermission().then(p => toast(p === 'granted' ? 'Đã bật thông báo khi có tin mới (lúc app đang mở)' : 'Bạn chưa cho phép thông báo'));
  if (!isAdmin()) return;
  $('#cfb').onclick = connectFacebook;
  $('#cza').onclick = async () => { try { const r = await api('zaloConnectUrl'); location.href = r.url; } catch (e) { toast(e.message, 7000); } };
  m.querySelectorAll('[data-chset]').forEach(b => b.onclick = () => channelSettings(S.channels[b.dataset.chset]));
  $('#tagsSave').onclick = () => {
    const L = $('#tagsTa').value.split('\n').map(l => l.split('|').map(s => s.trim())).filter(x => x[0]).map(([name, color]) => ({ name, color: /^#[0-9a-f]{3,6}$/i.test(color || '') ? color : '#64748b' }));
    saveInbox({ tags: L }).then(() => toast('Đã lưu thẻ'), er => toast(er.message));
  };
  $('#quickSave').onclick = () => {
    const L = $('#quickTa').value.split('\n').map(l => { const i = l.indexOf('|'); return i < 0 ? null : { key: l.slice(0, i).trim().replace(/^\//, '').replace(/\s+/g, ''), text: l.slice(i + 1).trim() }; }).filter(x => x && x.key && x.text);
    saveInbox({ quick: L }).then(() => toast('Đã lưu mẫu'), er => toast(er.message));
  };
  $('#aaSave').onclick = () => saveInbox({ autoAssign: $('#aaOn').checked, agents: [...m.querySelectorAll('[data-ag]:checked')].map(x => x.dataset.ag) }).then(() => toast('Đã lưu'), er => toast(er.message));
  $('#addst').onclick = () => staffForm();
  m.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => staffForm(b.dataset.ed));
  sb.from('events').select('*').order('at', { ascending: false }).limit(30).then(ok).then(q => {
    const L = q.map(camel);
    $('#evs').innerHTML = L.length ? L.map(e => `<div class="evrow">${fmtT(e.at)} · ${e.type === 'hide' ? '🙈 Đã tự ẩn 1 bình luận có SĐT' : e.type === 'auto_err' ? '<span class="err">⚠ ' + esc(e.err || '') + '</span>' : esc(e.type)} ${e.convId ? `<a href="#inbox/${esc(e.convId)}">xem</a>` : ''}</div>`).join('') : 'Chưa có hoạt động tự động.';
  }).catch(() => { $('#evs').textContent = 'Không tải được.'; });
}
function channelSettings(ch) {
  const s = ch.settings || {}, isMsg = true, hasCmt = ch.platform !== 'zalo';
  openModal(`<h2>${platBadge(ch.platform)} ${esc(ch.name)}</h2><p class="small mute">Cài đặt tự động cho kênh này. Mẫu có thể dùng <code>{ten}</code> (tên khách), <code>{hoten}</code>, <code>{trang}</code> (tên trang). Viết nhiều mẫu, cách nhau bằng dòng <code>---</code>, hệ thống chọn ngẫu nhiên để đỡ bị Facebook coi là spam.</p>
    <form id="chf" style="margin-top:12px">
      <label class="row f"><input type="checkbox" name="on"${ch.on !== false ? ' checked' : ''}> <b>Nhận tin từ kênh này</b></label>
      ${hasCmt ? `<h3>Bình luận</h3>
      <label class="row f"><input type="checkbox" name="hidePhone"${s.hidePhone ? ' checked' : ''}> Tự ẩn bình luận có số điện thoại (đối thủ không lấy được số, khách và trang vẫn thấy)</label>
      <label class="row f"><input type="checkbox" name="hideAll"${s.hideAll ? ' checked' : ''}> <span>Ẩn <b>tất cả</b> bình luận của khách</span></label>
      <label class="row f"><input type="checkbox" name="cmtReplyOn"${s.cmtReplyOn ? ' checked' : ''}> Tự trả lời công khai bình luận đầu tiên của mỗi người</label>
      <textarea name="cmtReply" rows="3" placeholder="VD: Dạ shop đã inbox {ten} rồi ạ, {ten} kiểm tra tin nhắn giúp shop nhé ❤️">${esc(s.cmtReply || '')}</textarea>
      <label class="row f" style="margin-top:10px"><input type="checkbox" name="privateOn"${s.privateOn ? ' checked' : ''}> Tự nhắn riêng (Messenger) cho người bình luận</label>
      <textarea name="privateMsg" rows="3" placeholder="VD: Chào {ten}, shop gửi bảng giá sản phẩm ạ. {ten} cho shop xin SĐT để tư vấn nhé!">${esc(s.privateMsg || '')}</textarea>` : ''}
      ${isMsg ? `<h3>Tin nhắn</h3>
      <label class="row f"><input type="checkbox" name="welcomeOn"${s.welcomeOn ? ' checked' : ''}> Tự chào khi khách nhắn lần đầu</label>
      <textarea name="welcome" rows="3" placeholder="VD: Dạ shop chào anh/chị ạ! Nhân viên sẽ trả lời trong ít phút. Anh/chị để lại SĐT để được tư vấn nhanh nhé.">${esc(s.welcome || '')}</textarea>` : ''}
      <div class="row" style="margin-top:14px"><button class="btn pri grow">Lưu</button>${S.role === 'owner' ? '<button type="button" class="btn red" id="chrm">Gỡ kênh</button>' : ''}</div></form>`, sh => {
    $('#chf', sh).onsubmit = async e => {
      e.preventDefault(); const f = e.target, v = n => f[n] ? (f[n].type === 'checkbox' ? f[n].checked : f[n].value.trim()) : undefined;
      const st = {}; ['hidePhone', 'hideAll', 'cmtReplyOn', 'cmtReply', 'privateOn', 'privateMsg', 'welcomeOn', 'welcome'].forEach(k => { const x = v(k); if (x !== undefined) st[k] = x; });
      try { ok(await sb.from('channels').update({ settings: st, on: f.on.checked }).eq('id', ch.id)); await loadChannels(); closeModal(); render(); toast('Đã lưu. Có hiệu lực trong vòng 1 phút.'); } catch (er) { toast(er.message); }
    };
    if ($('#chrm', sh)) $('#chrm', sh).onclick = async () => { if (!confirm('Gỡ kênh ' + ch.name + '? App sẽ ngừng nhận tin từ kênh này.')) return; try { await api('removeChannel', { channelId: ch.id }); closeModal(); toast('Đã gỡ kênh'); } catch (er) { toast(er.message); } };
  });
}
// Đăng nhập Facebook (SDK chính thức) để lấy quyền quản lý Fanpage, rồi gửi mã cho máy chủ
function loadFbSdk() {
  return new Promise((res, rej) => {
    if (window.FB) return res(window.FB);
    if (!FB_APP_ID) return rej(new Error('Chưa điền FB_APP_ID trong config.js'));
    window.fbAsyncInit = () => { window.FB.init({ appId: FB_APP_ID, cookie: false, xfbml: false, version: 'v21.0' }); res(window.FB); };
    const s = document.createElement('script'); s.src = 'https://connect.facebook.net/vi_VN/sdk.js'; s.async = true; s.onerror = () => rej(new Error('Không tải được Facebook SDK'));
    document.head.appendChild(s);
  });
}
async function connectFacebook() {
  try {
    const FB = await loadFbSdk();
    FB.login(resp => {
      if (!resp.authResponse) return toast('Bạn chưa cấp quyền Facebook');
      toast('Đang kết nối các Fanpage…', 10000);
      api('connectFb', { userToken: resp.authResponse.accessToken }).then(async r => {
        await loadChannels().catch(() => {}); if (S.view === 'caidat') render();
        const L = r.pages || [];
        openModal(`<h2>Đã kết nối ${L.length} Fanpage</h2><ul>${L.map(p => `<li><b>${esc(p.name)}</b>${p.ig ? ' + Instagram @' + esc(p.ig) : ''} ${p.ok ? '✅' : '<span class="err">⚠ ' + esc(p.err || '') + '</span>'}</li>`).join('') || '<li>Không có Fanpage nào. Hãy chọn Fanpage khi Facebook hỏi quyền.</li>'}</ul>
          <p class="small mute">Không muốn nhận tin từ trang nào thì bấm ⚡ Tự động ở trang đó → bỏ chọn "Nhận tin từ kênh này".</p>`);
      }).catch(e => toast(e.message, 8000));
    }, { scope: 'pages_show_list,pages_messaging,pages_manage_metadata,pages_read_engagement,pages_manage_engagement,pages_read_user_content,instagram_basic,instagram_manage_messages,instagram_manage_comments,business_management', return_scopes: true });
  } catch (e) { toast(e.message, 7000); }
}
function changePw() {
  openModal(`<h2>Đổi mật khẩu</h2><form id="pwf" style="margin-top:12px">
    <label class="f"><span>Mật khẩu hiện tại</span><input name="o" type="password" required autocomplete="current-password"></label>
    <label class="f"><span>Mật khẩu mới (ít nhất 6 ký tự)</span><input name="n" type="password" minlength="6" required autocomplete="new-password"></label>
    <p class="err" id="pwerr"></p><button class="btn pri" style="width:100%">Đổi mật khẩu</button></form>`, sh => {
    $('#pwf', sh).onsubmit = async e => {
      e.preventDefault(); const fd = new FormData(e.target);
      try {
        const a = await sb.auth.signInWithPassword({ email: emailOf(S.me), password: fd.get('o') });
        if (a.error) throw new Error('Mật khẩu hiện tại không đúng.');
        const u = await sb.auth.updateUser({ password: fd.get('n') }); if (u.error) throw u.error;
        closeModal(); toast('Đã đổi mật khẩu');
      } catch (er) { $('#pwerr', sh).textContent = er.message; }
    };
  });
}
function staffForm(u) {
  const isNew = !u, r = u ? roleOf(u) : 'staff';
  openModal(`<h2>${isNew ? 'Thêm nhân viên' : 'Sửa: ' + esc(nameOf(u))}</h2><form id="sf" style="margin-top:12px">
    ${isNew ? `<label class="f"><span>Tên đăng nhập (chữ thường không dấu, số, _ .)</span><input name="u" required pattern="[a-z0-9_.]{3,30}" autocapitalize="none"></label>
    <label class="f"><span>Mật khẩu ban đầu</span><input name="p" required minlength="6" value="${randPw(8)}"></label>` : `<label class="f"><span>Đặt lại mật khẩu (để trống nếu không đổi)</span><input name="np" minlength="6" autocomplete="new-password"></label>`}
    <label class="f"><span>Họ tên</span><input name="name" required value="${esc(u ? nameOf(u) : '')}"></label>
    <label class="f"><span>Vai trò</span><select name="role">${(S.role === 'owner' ? ['staff', 'admin'] : ['staff']).map(x => opt(x, ROLES[x] + (x === 'admin' ? ' – kết nối kênh, cài đặt, xóa đơn' : ' – chat, lên đơn'), r)).join('')}</select></label>
    <p class="err" id="sferr"></p><button class="btn pri" style="width:100%">${isNew ? 'Tạo tài khoản' : 'Lưu'}</button>
    ${!isNew && staffOf(u).active ? '<button type="button" class="btn red" id="lock" style="margin-top:10px">Khóa tài khoản</button>' : ''}${!isNew && !staffOf(u).active ? '<p class="small mute">Bấm Lưu để mở khóa tài khoản này.</p>' : ''}</form>`, sh => {
    $('#sf', sh).onsubmit = async e => {
      e.preventDefault(); const fd = new FormData(e.target), uu = isNew ? fd.get('u').trim().toLowerCase() : u;
      try {
        if (isNew && S.staff.some(x => x.username === uu)) throw new Error('Tên đăng nhập đã có.');
        await api('saveStaff', { username: uu, password: isNew ? fd.get('p') : (fd.get('np') || ''), name: fd.get('name').trim(), role: fd.get('role'), active: true });
        await loadStaff();
        closeModal(); render();
        if (isNew) alert(`Đã tạo tài khoản.\n\nGửi cho nhân viên:\nLink: ${location.origin + location.pathname}\nTên đăng nhập: ${uu}\nMật khẩu: ${fd.get('p')}`); else toast('Đã lưu');
      } catch (er) { $('#sferr', sh).textContent = er.message; }
    };
    if ($('#lock', sh)) $('#lock', sh).onclick = async () => {
      if (!confirm('Khóa tài khoản ' + nameOf(u) + '?')) return;
      try { await api('saveStaff', { username: u, name: nameOf(u), role: roleOf(u), active: false }); await loadStaff(); closeModal(); render(); toast('Đã khóa'); } catch (er) { $('#sferr', sh).textContent = er.message; }
    };
  });
}
