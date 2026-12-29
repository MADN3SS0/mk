-- MK: funções. Todas validam quem chama.

-- Perfil criado automaticamente no registo
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare u text := lower(trim(new.raw_user_meta_data->>'username'));
        a text := new.raw_user_meta_data->>'avatar';
begin
  if u is null or u !~ '^[a-z0-9._]{3,20}$' then raise exception 'invalid_username'; end if;
  if a is null or a !~ '^avatars/(0[1-9]|1[0-2])\.svg$' then a := 'avatars/01.svg'; end if;
  insert into public.profiles(id, username, display_name, avatar_url, status)
  values (new.id, u, u, a,
    case when (select value from public.app_settings where key='require_approval') = 'true'::jsonb then 'pending' else 'active' end);
  return new;
end $$;
create trigger mk_new_user after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.username_available(p text) returns boolean
language sql stable security definer set search_path = '' as
$$ select not exists(select 1 from public.profiles where username = lower(p)) $$;

create or replace function public.require_active() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_active() then raise exception 'not_allowed'; end if;
  return auth.uid();
end $$;

-- Envia um evento para o canal privado de cada membro ativo
create or replace function public.notify_members(conv uuid, ev text, data jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select m.user_id from public.conversation_members m join public.profiles p on p.id = m.user_id
           where m.conversation_id = conv and p.status = 'active' loop
    perform realtime.send(data, ev, 'user:' || r.user_id::text, true); n := n + 1;
  end loop;
  return n;
end $$;
create or replace function public.notify_user(u uuid, ev text) returns void
language sql security definer set search_path = '' as
$$ select realtime.send('{}'::jsonb, ev, 'user:' || u::text, true) $$;

-- ENVIO DE MENSAGENS + PROTEÇÃO CONTRA SPAM
create or replace function public.send_message(p_conv uuid, p_kind text, p_content text default null, p_media text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.require_active();
  l jsonb := (select value from public.app_settings where key='limits');
  s public.rate_state; r public.repeat_state; m public.messages;
  t timestamptz; mt numeric; gt numeric; val text; wait numeric; why text; n int; c public.conversations;
  txt text := nullif(trim(coalesce(p_content,'')), '');
begin
  if not public.is_member(p_conv) then raise exception 'not_member'; end if;
  select * into c from public.conversations where id = p_conv;
  if c.type = 'direct' and not exists(
      select 1 from public.conversation_members o join public.friendships f
        on f.status='accepted' and least(f.requester_id,f.addressee_id)=least(me,o.user_id)
       and greatest(f.requester_id,f.addressee_id)=greatest(me,o.user_id)
      where o.conversation_id=p_conv and o.user_id<>me
        and not exists(select 1 from public.blocks b where (b.blocker_id=me and b.blocked_id=o.user_id) or (b.blocker_id=o.user_id and b.blocked_id=me)))
  then raise exception 'not_friends'; end if;

  if p_kind in ('text','emoji') then
    if txt is null or p_media is not null then raise exception 'invalid_message'; end if;
    val := lower(txt);
  elsif p_kind = 'gif' then
    if p_media is null or p_media !~ '^https://([a-z0-9-]+\.)*klipy\.com/[^\s"<>]+$' then raise exception 'invalid_media'; end if;
    txt := null; val := p_media;
  elsif p_kind = 'image' then
    if p_media is null or p_media !~ ('^' || p_conv::text || '/' || me::text || '/[a-z0-9-]+\.(webp|jpg)$') then raise exception 'invalid_media'; end if;
    txt := null; val := p_media;
  else raise exception 'invalid_message';
  end if;

  -- bloqueia a linha do utilizador: envios em paralelo ficam em fila
  insert into public.rate_state values (me, (l->>'msg_capacity')::numeric, clock_timestamp(), (l->>'gif_capacity')::numeric, clock_timestamp())
    on conflict (user_id) do nothing;
  select * into s from public.rate_state where user_id = me for update;
  t := clock_timestamp();
  mt := least((l->>'msg_capacity')::numeric, s.msg_tokens + extract(epoch from t - s.msg_at) / (l->>'msg_refill_s')::numeric);
  gt := least((l->>'gif_capacity')::numeric, s.gif_tokens + extract(epoch from t - s.gif_at) / (l->>'gif_refill_s')::numeric);
  select * into r from public.repeat_state where user_id = me and conversation_id = p_conv;

  if r.last_value = val and r.n >= (l->>'repeat_max')::int and t - r.nth_at < make_interval(secs => (l->>'repeat_block_s')::numeric) then
    why := 'repeat'; wait := (l->>'repeat_block_s')::numeric - extract(epoch from t - r.nth_at);
  elsif p_kind = 'gif' and gt < 1 then
    why := 'gif'; wait := (1 - gt) * (l->>'gif_refill_s')::numeric;
  elsif mt < 1 then
    why := 'volume'; wait := (1 - mt) * (l->>'msg_refill_s')::numeric;
  end if;
  if why is not null then
    insert into public.rate_limit_events(user_id, reason) values (me, why);
    return jsonb_build_object('ok', false, 'code', 'rate_limited', 'reason', why, 'retry_after', ceil(wait));
  end if;

  update public.rate_state set msg_tokens = mt - 1, msg_at = t,
    gif_tokens = case when p_kind='gif' then gt - 1 else gt end, gif_at = t where user_id = me;
  n := case when r.last_value = val and r.n < (l->>'repeat_max')::int then r.n + 1 else 1 end;
  insert into public.repeat_state values (me, p_conv, val, n, t)
    on conflict (user_id, conversation_id) do update set last_value = val, n = excluded.n, nth_at = excluded.nth_at;

  insert into public.messages(conversation_id, sender_id, kind, content, media_url)
    values (p_conv, me, p_kind, txt, p_media) returning * into m;
  n := public.notify_members(p_conv, 'message', to_jsonb(m));
  insert into public.monthly_usage values (date_trunc('month', now())::date, 1, n)
    on conflict (month) do update set messages = public.monthly_usage.messages + 1, deliveries = public.monthly_usage.deliveries + n;
  return jsonb_build_object('ok', true, 'message', to_jsonb(m));
end $$;

create or replace function public.send_typing(p_conv uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.require_active();
begin
  if not public.is_member(p_conv) then raise exception 'not_member'; end if;
  update public.rate_state set typing_at = now() where user_id = me and (typing_at is null or typing_at < now() - interval '3 seconds');
  if found then perform public.notify_members(p_conv, 'typing', jsonb_build_object('conversation_id', p_conv, 'user_id', me)); end if;
end $$;

create or replace function public.mark_read(p_conv uuid, p_msg bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.require_active(); n int;
begin
  if not public.is_member(p_conv) or not exists(select 1 from public.messages where id = p_msg and conversation_id = p_conv)
  then raise exception 'not_allowed'; end if;
  insert into public.read_receipts values (p_conv, me, p_msg, now())
    on conflict (conversation_id, user_id) do update set last_read_message_id = p_msg, read_at = now()
    where public.read_receipts.last_read_message_id < p_msg;
  get diagnostics n = row_count;
  if n > 0 then
    perform public.notify_members(p_conv, 'read', jsonb_build_object('conversation_id', p_conv, 'user_id', me, 'last_read_message_id', p_msg));
  end if;
end $$;

-- AMIZADES
create or replace function public.search_users(q text) returns table(id uuid, username text, display_name text, avatar_url text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username, p.display_name, p.avatar_url from public.profiles p join auth.users u on u.id = p.id
  where public.is_active() and u.email_confirmed_at is not null and p.status = 'active' and p.id <> auth.uid()
    and char_length(q) >= 2 and strpos(p.username, lower(q)) > 0
    and not exists(select 1 from public.blocks b where b.blocker_id = p.id and b.blocked_id = auth.uid())
  order by p.username limit 20 $$;

create or replace function public.request_friend(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.require_active();
begin
  if p_user = me or not exists(select 1 from public.profiles where id = p_user and status = 'active')
     or exists(select 1 from public.blocks where (blocker_id=me and blocked_id=p_user) or (blocker_id=p_user and blocked_id=me))
  then raise exception 'not_allowed'; end if;
  -- se o outro já tinha pedido, aceita
  update public.friendships set status='accepted' where requester_id = p_user and addressee_id = me;
  if not found then
    insert into public.friendships(requester_id, addressee_id) values (me, p_user) on conflict do nothing;
    if not found then return; end if;
  end if;
  perform public.notify_user(p_user, 'refresh');
end $$;

create or replace function public.respond_friend(p_id bigint, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.require_active(); f public.friendships;
begin
  select * into f from public.friendships where id = p_id and addressee_id = me and status = 'pending';
  if not found then raise exception 'not_allowed'; end if;
  if p_accept then update public.friendships set status='accepted' where id = p_id;
  else delete from public.friendships where id = p_id; end if;
  perform public.notify_user(f.requester_id, 'refresh');
end $$;

create or replace function public.remove_friend(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.require_active();
begin
  delete from public.friendships where (requester_id=me and addressee_id=p_user) or (requester_id=p_user and addressee_id=me);
  if found then perform public.notify_user(p_user, 'refresh'); end if;
end $$;

create or replace function public.set_block(p_user uuid, p_block boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.require_active();
begin
  if p_block then
    insert into public.blocks values (me, p_user) on conflict do nothing;
    perform public.remove_friend(p_user);
  else delete from public.blocks where blocker_id = me and blocked_id = p_user; end if;
end $$;

-- CONVERSAS
create or replace function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.friendships f join public.profiles p on p.id = b and p.status='active'
    where f.status='accepted' and ((f.requester_id=a and f.addressee_id=b) or (f.requester_id=b and f.addressee_id=a))) $$;

create or replace function public.create_direct(p_user uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.require_active(); k text; cid uuid;
begin
  if not public.are_friends(me, p_user) then raise exception 'not_friends'; end if;
  k := least(me,p_user)::text || ':' || greatest(me,p_user)::text;
  insert into public.conversations(type, direct_key, created_by) values ('direct', k, me) on conflict (direct_key) do nothing returning id into cid;
  if cid is null then select id into cid from public.conversations where direct_key = k;
  else
    insert into public.conversation_members(conversation_id, user_id) values (cid, me), (cid, p_user);
    perform public.notify_user(p_user, 'refresh');
  end if;
  return cid;
end $$;

create or replace function public.create_group(p_name text, p_members uuid[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.require_active(); cid uuid; u uuid;
begin
  if coalesce(trim(p_name),'') = '' then raise exception 'invalid_name'; end if;
  insert into public.conversations(type, name, created_by) values ('group', trim(p_name), me) returning id into cid;
  insert into public.conversation_members(conversation_id, user_id, role) values (cid, me, 'owner');
  foreach u in array coalesce(p_members, '{}') loop
    if not public.are_friends(me, u) then raise exception 'not_friends'; end if;
    insert into public.conversation_members(conversation_id, user_id) values (cid, u) on conflict do nothing;
  end loop;
  perform public.notify_members(cid, 'refresh', '{}');
  return cid;
end $$;

create or replace function public.group_role(conv uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.conversation_members m join public.conversations c on c.id = m.conversation_id and c.type='group'
  where m.conversation_id = conv and m.user_id = auth.uid() and public.is_active() $$;

create or replace function public.add_member(p_conv uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.group_role(p_conv),'') not in ('owner','admin') or not public.are_friends(auth.uid(), p_user)
  then raise exception 'not_allowed'; end if;
  insert into public.conversation_members(conversation_id, user_id) values (p_conv, p_user) on conflict do nothing;
  perform public.notify_members(p_conv, 'refresh', '{}');
end $$;

create or replace function public.remove_member(p_conv uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare mine text := public.group_role(p_conv); target text;
begin
  select role into target from public.conversation_members where conversation_id=p_conv and user_id=p_user;
  if coalesce(mine,'') not in ('owner','admin') or p_user = auth.uid() or target is null or target = 'owner'
     or (mine = 'admin' and target = 'admin') then raise exception 'not_allowed'; end if;
  delete from public.conversation_members where conversation_id=p_conv and user_id=p_user;
  delete from public.read_receipts where conversation_id=p_conv and user_id=p_user;
  perform public.notify_user(p_user, 'refresh');
  perform public.notify_members(p_conv, 'refresh', '{}');
end $$;

create or replace function public.leave_group(p_conv uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare mine text := public.group_role(p_conv); heir uuid;
begin
  if mine is null then raise exception 'not_allowed'; end if;
  delete from public.conversation_members where conversation_id=p_conv and user_id=auth.uid();
  delete from public.read_receipts where conversation_id=p_conv and user_id=auth.uid();
  if not exists(select 1 from public.conversation_members where conversation_id=p_conv) then
    delete from public.conversations where id=p_conv; return;
  end if;
  if mine = 'owner' then
    select user_id into heir from public.conversation_members where conversation_id=p_conv order by (role='admin') desc, joined_at limit 1;
    update public.conversation_members set role='owner' where conversation_id=p_conv and user_id=heir;
  end if;
  perform public.notify_members(p_conv, 'refresh', '{}');
end $$;

create or replace function public.set_member_role(p_conv uuid, p_user uuid, p_admin boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.group_role(p_conv),'') <> 'owner' or p_user = auth.uid() then raise exception 'not_allowed'; end if;
  update public.conversation_members set role = case when p_admin then 'admin' else 'member' end where conversation_id=p_conv and user_id=p_user;
  perform public.notify_members(p_conv, 'refresh', '{}');
end $$;

-- só aceita avatares predefinidos ou ficheiros do próprio utilizador no bucket "avatars"
create or replace function public.valid_avatar(a text) returns boolean
language sql stable set search_path = '' as $$
  select a ~ '^avatars/(0[1-9]|1[0-2])\.svg$'
      or a ~ ('^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/avatars/' || auth.uid()::text || '/[a-z0-9-]+\.(webp|jpg)$') $$;

create or replace function public.update_group(p_conv uuid, p_name text default null, p_avatar text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.group_role(p_conv),'') not in ('owner','admin') or (p_avatar is not null and not public.valid_avatar(p_avatar))
  then raise exception 'not_allowed'; end if;
  update public.conversations set name = coalesce(nullif(trim(p_name),''), name), avatar_url = coalesce(p_avatar, avatar_url) where id = p_conv;
  perform public.notify_members(p_conv, 'refresh', '{}');
end $$;

create or replace function public.update_profile(p_name text default null, p_avatar text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.require_active();
begin
  if p_avatar is not null and not public.valid_avatar(p_avatar) then raise exception 'invalid_avatar'; end if;
  update public.profiles set display_name = coalesce(nullif(left(trim(p_name),40),''), display_name), avatar_url = coalesce(p_avatar, avatar_url) where id = me;
end $$;

create or replace function public.my_conversations() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x.sort desc), '[]') from (
    select c.id, c.type, c.name, c.avatar_url,
      coalesce(lm.created_at, c.created_at) as sort, to_jsonb(lm) as last,
      (select count(*) from (select 1 from public.messages g where g.conversation_id=c.id and g.sender_id is distinct from auth.uid()
          and g.id > coalesce(rr.last_read_message_id,0) limit 100) z) as unread,
      (select jsonb_agg(jsonb_build_object('id',p.id,'username',p.username,'display_name',p.display_name,'avatar_url',p.avatar_url,
          'role',m.role,'read',coalesce(r.last_read_message_id,0)))
        from public.conversation_members m join public.profiles p on p.id=m.user_id
        left join public.read_receipts r on r.conversation_id=c.id and r.user_id=p.id
        where m.conversation_id=c.id) as members
    from public.conversation_members me
    join public.conversations c on c.id = me.conversation_id
    left join lateral (select * from public.messages g where g.conversation_id=c.id order by g.id desc limit 1) lm on true
    left join public.read_receipts rr on rr.conversation_id=c.id and rr.user_id=auth.uid()
    where me.user_id = auth.uid() and public.is_active()) x $$;

-- ADMINISTRAÇÃO
create or replace function public.require_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin if not public.is_admin() then raise exception 'not_allowed'; end if; end $$;

create or replace function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return jsonb_build_object(
    'require_approval', (select value from public.app_settings where key='require_approval'),
    'limits', (select value from public.app_settings where key='limits'),
    'users', (select coalesce(jsonb_agg(to_jsonb(p) order by p.created_at desc),'[]') from public.profiles p),
    'conversations', (select count(*) from public.conversations),
    'month', (select to_jsonb(u) from public.monthly_usage u where month = date_trunc('month',now())::date),
    'blocked', (select coalesce(jsonb_agg(b),'[]') from (select p.username, count(*) as n from public.rate_limit_events e
        join public.profiles p on p.id=e.user_id where e.created_at >= date_trunc('month',now())
        group by p.username order by n desc limit 10) b));
end $$;

create or replace function public.admin_set_status(p_user uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  if p_user = auth.uid() then raise exception 'not_allowed'; end if;
  update public.profiles set status = p_status where id = p_user;
  perform public.notify_user(p_user, 'refresh');
end $$;

create or replace function public.admin_set_setting(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  perform public.require_admin();
  if p_key = 'require_approval' and jsonb_typeof(p_value) = 'boolean' then null;
  elsif p_key = 'limits' then
    foreach k in array array['msg_capacity','msg_refill_s','gif_capacity','gif_refill_s','repeat_max','repeat_block_s'] loop
      if coalesce((p_value->>k)::numeric, 0) < 1 then raise exception 'invalid_value'; end if;
    end loop;
  else raise exception 'invalid_value';
  end if;
  update public.app_settings set value = p_value where key = p_key;
end $$;

create or replace function public.admin_reset_password(p_user uuid, p_password text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  if char_length(p_password) < 8 then raise exception 'weak_password'; end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now() where id = p_user;
  delete from auth.sessions where user_id = p_user;
end $$;

-- Permissões das funções: nada é público, exceto verificar se um username está livre
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.username_available(text) to anon, authenticated;
grant execute on function public.is_active(), public.is_admin(), public.is_member(uuid), public.send_message(uuid,text,text,text),
  public.send_typing(uuid), public.mark_read(uuid,bigint), public.search_users(text), public.request_friend(uuid),
  public.respond_friend(bigint,boolean), public.remove_friend(uuid), public.set_block(uuid,boolean), public.create_direct(uuid),
  public.create_group(text,uuid[]), public.add_member(uuid,uuid), public.remove_member(uuid,uuid), public.leave_group(uuid),
  public.set_member_role(uuid,uuid,boolean), public.update_group(uuid,text,text), public.update_profile(text,text),
  public.my_conversations(), public.admin_overview(), public.admin_set_status(uuid,text), public.admin_set_setting(text,jsonb),
  public.admin_reset_password(uuid,text) to authenticated;
