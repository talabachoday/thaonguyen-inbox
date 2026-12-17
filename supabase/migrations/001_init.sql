-- Thảo Nguyên Inbox – cơ sở dữ liệu Supabase (Postgres)
-- Tin nhắn, kênh, mã truy cập chỉ máy chủ (Edge Function, khóa service_role) được ghi.
create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ---------- Nhân viên ----------
create table if not exists public.staff (
  username text primary key check (username ~ '^[a-z0-9_.]{3,30}$'),
  user_id uuid unique references auth.users(id) on delete cascade,
  name text not null default '',
  role text not null default 'staff' check (role in ('owner','admin','staff')),
  active boolean not null default true,
  created_at bigint not null default (extract(epoch from now())*1000)::bigint
);
create or replace function public.is_staff() returns boolean language sql stable security definer set search_path = public as
$$ select exists(select 1 from staff where user_id = auth.uid() and active) $$;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public as
$$ select exists(select 1 from staff where user_id = auth.uid() and active and role in ('owner','admin')) $$;

-- ---------- Cài đặt chung (thẻ, mẫu trả lời, chia hội thoại) ----------
create table if not exists public.settings (key text primary key, value jsonb not null default '{}');

-- ---------- Kênh: Fanpage, Instagram, Zalo OA ----------
create table if not exists public.channels (
  id text primary key, platform text not null, name text not null default '', avatar text default '',
  page_id text, ig_id text, oa_id text, "on" boolean not null default true, removed boolean not null default false,
  settings jsonb not null default '{}', error text, connected_at bigint, connected_by text, removed_at bigint
);
create table if not exists public.secrets (channel_id text primary key, data jsonb not null default '{}');
create table if not exists public.pending (state text primary key, verifier text not null, by_user text, at bigint not null);

-- ---------- Hội thoại & tin nhắn ----------
create table if not exists public.conversations (
  id text primary key, channel_id text not null, platform text not null, page_name text default '', kind text not null,
  customer jsonb not null default '{}', last jsonb not null default '{}', post jsonb,
  created_at bigint not null, updated_at bigint not null, unread int not null default 0, need_reply boolean not null default false,
  phones text[] not null default '{}', has_phone boolean not null default false, last_comment_id text, last_customer_at bigint, replied_at bigint,
  assignee text, tags text[] not null default '{}', status text not null default 'open', note text default '',
  customer_phone text default '', customer_name text default '', address text default '', order_count int not null default 0, last_order_at bigint,
  read_at bigint, read_by text, pinned boolean default false, private_replied boolean default false
);
create index if not exists conversations_updated on public.conversations (updated_at desc);
create index if not exists conversations_created on public.conversations (created_at desc);
create table if not exists public.messages (
  conv_id text not null references public.conversations(id) on delete cascade, id text not null,
  sender text not null, text text not null default '', at bigint not null, by_user text, attachments jsonb,
  comment_id text, parent_id text, hidden boolean default false, deleted boolean default false, liked boolean default false,
  edited boolean default false, auto text, primary key (conv_id, id)
);
create index if not exists messages_conv_at on public.messages (conv_id, at);
create table if not exists public.cmt_index (comment_id text primary key, conv_id text not null, msg_id text not null, at bigint);
create table if not exists public.posts (id text primary key, link text default '', text text default '', picture text default '', channel_id text, at bigint);
create table if not exists public.events (id bigserial primary key, type text not null, channel_id text, conv_id text, comment_id text, err text, at bigint not null);

-- ---------- Đơn hàng & sản phẩm ----------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(), name text not null, sku text default '', price numeric not null default 0,
  stock numeric, note text default '', updated_at bigint
);
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(), code text, conv_id text, channel_id text, platform text,
  name text default '', phone text default '', address text default '', items jsonb not null default '[]',
  ship_fee numeric default 0, discount numeric default 0, subtotal numeric default 0, total numeric default 0,
  status text not null default 'moi', cod boolean default true, note text default '', history jsonb default '[]',
  created_at bigint not null, created_by text, updated_at bigint, updated_by text
);
create index if not exists orders_conv on public.orders (conv_id, created_at desc);
create index if not exists orders_created on public.orders (created_at desc);

-- ---------- Phân quyền (RLS) ----------
alter table public.staff enable row level security;
alter table public.settings enable row level security;
alter table public.channels enable row level security;
alter table public.secrets enable row level security;
alter table public.pending enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.cmt_index enable row level security;
alter table public.posts enable row level security;
alter table public.events enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;

revoke all on public.secrets, public.pending, public.cmt_index from anon, authenticated;
revoke all on all tables in schema public from anon;

drop policy if exists staff_read on public.staff;
create policy staff_read on public.staff for select to authenticated using (public.is_staff());
revoke insert, update, delete on public.staff from authenticated;

drop policy if exists settings_read on public.settings;
drop policy if exists settings_write on public.settings;
drop policy if exists settings_upd on public.settings;
create policy settings_read on public.settings for select to authenticated using (public.is_staff());
create policy settings_write on public.settings for insert to authenticated with check (public.is_admin());
create policy settings_upd on public.settings for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists channels_read on public.channels;
drop policy if exists channels_upd on public.channels;
create policy channels_read on public.channels for select to authenticated using (public.is_staff());
create policy channels_upd on public.channels for update to authenticated using (public.is_admin()) with check (public.is_admin());
revoke insert, update, delete on public.channels from authenticated;
grant update (settings, "on") on public.channels to authenticated;

drop policy if exists conv_read on public.conversations;
drop policy if exists conv_upd on public.conversations;
create policy conv_read on public.conversations for select to authenticated using (public.is_staff());
create policy conv_upd on public.conversations for update to authenticated using (public.is_staff()) with check (public.is_staff());
revoke insert, update, delete on public.conversations from authenticated;
grant update (unread, tags, assignee, status, note, phones, has_phone, customer_phone, customer_name, address,
  order_count, last_order_at, read_at, read_by, pinned, need_reply) on public.conversations to authenticated;

drop policy if exists msg_read on public.messages;
create policy msg_read on public.messages for select to authenticated using (public.is_staff());
revoke insert, update, delete on public.messages from authenticated;

drop policy if exists posts_read on public.posts;
create policy posts_read on public.posts for select to authenticated using (public.is_staff());
revoke insert, update, delete on public.posts from authenticated;

drop policy if exists events_read on public.events;
create policy events_read on public.events for select to authenticated using (public.is_admin());
revoke insert, update, delete on public.events from authenticated;

drop policy if exists prod_read on public.products;
drop policy if exists prod_write on public.products;
create policy prod_read on public.products for select to authenticated using (public.is_staff());
create policy prod_write on public.products for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists ord_read on public.orders;
drop policy if exists ord_ins on public.orders;
drop policy if exists ord_upd on public.orders;
drop policy if exists ord_del on public.orders;
create policy ord_read on public.orders for select to authenticated using (public.is_staff());
create policy ord_ins on public.orders for insert to authenticated with check (public.is_staff());
create policy ord_upd on public.orders for update to authenticated using (public.is_staff()) with check (public.is_staff());
create policy ord_del on public.orders for delete to authenticated using (public.is_admin());

-- ---------- Ghi 1 tin nhắn / bình luận (gọi từ máy chủ, chạy trong 1 giao dịch) ----------
create or replace function public.ingest(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  cid text := p->>'convId'; mid text := p->>'msgId'; m jsonb := p->'msg'; ch jsonb := p->'channel'; cust jsonb := coalesce(p->'customer', '{}');
  k text := p->>'kind'; fp boolean := coalesce((m->>'fromPage')::boolean, false);
  t bigint := coalesce((m->>'at')::bigint, (extract(epoch from clock_timestamp())*1000)::bigint);
  ph text[] := array(select jsonb_array_elements_text(coalesce(p->'phones', '[]'::jsonb)));
  is_new boolean; old public.conversations; preview text; cfg jsonb; ag jsonb; rr int; dname text; cname text;
begin
  insert into conversations (id, channel_id, platform, kind, created_at, updated_at, phones, has_phone)
    values (cid, ch->>'id', ch->>'platform', k, t, t, ph, cardinality(ph) > 0) on conflict (id) do nothing;
  is_new := found;
  select * into old from conversations where id = cid for update;
  insert into messages (conv_id, id, sender, text, at, by_user, attachments, comment_id, parent_id, hidden, auto)
    values (cid, mid, case when fp then 'page' else 'customer' end, coalesce(m->>'text', ''), t, m->>'by',
            nullif(coalesce(m->'attachments', '[]'::jsonb), '[]'::jsonb), m->>'commentId', m->>'parentId', coalesce((m->>'hidden')::boolean, false), m->>'auto')
    on conflict do nothing;
  if not found then return jsonb_build_object('dup', true, 'isNew', false, 'convId', cid); end if;
  if m->>'commentId' is not null then
    insert into cmt_index (comment_id, conv_id, msg_id, at) values (m->>'commentId', cid, mid, t)
      on conflict (comment_id) do update set conv_id = excluded.conv_id, msg_id = excluded.msg_id;
  end if;
  preview := coalesce(nullif(m->>'text', ''), case when jsonb_array_length(coalesce(m->'attachments', '[]'::jsonb)) > 0
             then case when m->'attachments'->0->>'type' = 'image' then '[Hình ảnh]' else '[Tệp đính kèm]' end else '' end);
  dname := case ch->>'platform' when 'zalo' then 'Khách Zalo' when 'ig' then 'Khách Instagram' else 'Khách Facebook' end;
  cname := coalesce(old.customer->>'name', '');
  update conversations set
    channel_id = ch->>'id', platform = ch->>'platform', page_name = coalesce(ch->>'name', ''), kind = k,
    updated_at = greatest(t, updated_at),
    last = jsonb_build_object('text', left(preview, 200), 'at', t, 'fromPage', fp, 'by', m->>'by'),
    need_reply = not fp,
    replied_at = case when fp then t else replied_at end,
    unread = case when fp then unread else unread + 1 end,
    last_customer_at = case when fp then last_customer_at else t end,
    last_comment_id = case when not fp and k = 'cmt' then m->>'commentId' else last_comment_id end,
    phones = case when is_new then phones else array(select distinct x from unnest(phones || ph) x) end,
    has_phone = has_phone or cardinality(ph) > 0,
    post = case when k = 'cmt' and p->'post' is not null and p->'post' <> 'null'::jsonb then jsonb_build_object('id', p->'post'->>'id', 'link', coalesce(p->'post'->>'link', ''),
             'text', left(coalesce(p->'post'->>'text', ''), 300), 'picture', coalesce(p->'post'->>'picture', '')) else post end,
    customer = case when is_new or (coalesce(cust->>'name', '') <> '' and (cname = '' or cname like 'Khách %'))
             then jsonb_build_object('id', cust->>'id', 'name', coalesce(nullif(cust->>'name', ''), nullif(cname, ''), dname),
                                     'avatar', coalesce(nullif(cust->>'avatar', ''), old.customer->>'avatar', ''))
             else customer end
  where id = cid;
  if is_new and not fp then
    select value into cfg from settings where key = 'inbox' for update;
    ag := coalesce(cfg->'agents', '[]'::jsonb);
    if coalesce((cfg->>'autoAssign')::boolean, false) and jsonb_array_length(ag) > 0 then
      rr := coalesce((cfg->>'rr')::int, 0);
      update conversations set assignee = ag->>(rr % jsonb_array_length(ag)) where id = cid;
      update settings set value = value || jsonb_build_object('rr', rr + 1) where key = 'inbox';
    end if;
  end if;
  return jsonb_build_object('dup', false, 'isNew', is_new, 'convId', cid);
end $$;
revoke execute on function public.ingest(jsonb) from public, anon, authenticated;

-- ---------- Realtime: app nhận cập nhật tức thì ----------
do $$ begin
  begin alter publication supabase_realtime add table public.conversations; exception when others then null; end;
  begin alter publication supabase_realtime add table public.messages; exception when others then null; end;
  begin alter publication supabase_realtime add table public.orders; exception when others then null; end;
  begin alter publication supabase_realtime add table public.channels; exception when others then null; end;
  begin alter publication supabase_realtime add table public.products; exception when others then null; end;
  begin alter publication supabase_realtime add table public.settings; exception when others then null; end;
  begin alter publication supabase_realtime add table public.staff; exception when others then null; end;
end $$;
insert into public.settings (key, value) values ('inbox', '{}') on conflict do nothing;
