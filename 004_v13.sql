-- MK 1.3: executar UMA vez, depois dos ficheiros 001 a 003. Não apaga contas nem mensagens.
begin;

alter table public.messages drop constraint messages_kind_check;
alter table public.messages add constraint messages_kind_check check (kind in ('text','emoji','gif','image','audio','poll'));
alter table public.rate_state add column act_tokens numeric not null default 10, add column act_at timestamptz not null default now();

create table public.reactions (
  message_id bigint references public.messages(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  emoji text not null check (emoji in ('👍','❤️','😂','😮','😢','🔥')),
  primary key (message_id, user_id)
);
create index on public.reactions (conversation_id, message_id);
create table public.polls (
  message_id bigint primary key references public.messages(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  options text[] not null,
  anonymous boolean not null,
  closed boolean not null default false
);
create table public.poll_votes (
  message_id bigint references public.polls(message_id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  option int not null,
  primary key (message_id, user_id)
);
create table public.reminders (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  body text not null check (char_length(body) between 1 and 200),
  due_at timestamptz not null
);
create index on public.reminders (conversation_id, due_at);
create table public.mutes (
  user_id uuid references public.profiles(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete cascade,
  primary key (user_id, conversation_id)
);

do $$ declare t text; begin
  foreach t in array array['reactions','polls','poll_votes','reminders','mutes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
-- poll_votes não é legível pelo site: só através de poll_info (para o voto anónimo ser mesmo anónimo)
grant select on public.reactions, public.reminders, public.mutes to authenticated;
create policy p_reactions on public.reactions for select to authenticated using (public.is_member(conversation_id));
create policy p_reminders on public.reminders for select to authenticated using (public.is_member(conversation_id));
create policy p_mutes on public.mutes for select to authenticated using (user_id = auth.uid());

update storage.buckets set allowed_mime_types = array['image/webp','image/jpeg','audio/webm','audio/mp4'] where id = 'media';

-- limite para ações rápidas (reações, votos, lembretes): 10 seguidas, depois 1 por segundo
create or replace function public.take_action() returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.require_active(); s public.rate_state; t timestamptz; k numeric;
begin
  insert into public.rate_state(user_id, msg_tokens, msg_at, gif_tokens, gif_at) values (me, 5, clock_timestamp(), 3, clock_timestamp())
    on conflict (user_id) do nothing;
  select * into s from public.rate_state where user_id = me for update;
  t := clock_timestamp();
  k := least(10, s.act_tokens + greatest(0, extract(epoch from t - s.act_at)));
  if k < 1 then raise exception 'slow_down'; end if;
  update public.rate_state set act_tokens = k - 1, act_at = t where user_id = me;
end $$;

-- envio de mensagens: agora também aceita notas de voz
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
  elsif p_kind = 'audio' then
    if p_media is null or p_media !~ ('^' || p_conv::text || '/' || me::text || '/[a-z0-9-]+\.(webm|m4a)$') then raise exception 'invalid_media'; end if;
    if txt is null or txt !~ '^([1-9]|1[0-5])$' then raise exception 'invalid_message'; end if;
    val := p_media;
  else raise exception 'invalid_message';
  end if;

  -- bloqueia a linha do utilizador: envios em paralelo ficam em fila
  insert into public.rate_state(user_id, msg_tokens, msg_at, gif_tokens, gif_at) values (me, (l->>'msg_capacity')::numeric, clock_timestamp(), (l->>'gif_capacity')::numeric, clock_timestamp())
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

create or replace function public.react(p_msg bigint, p_emoji text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.require_active(); conv uuid;
begin
  select conversation_id into conv from public.messages where id = p_msg;
  if conv is null or not public.is_member(conv) then raise exception 'not_allowed'; end if;
  perform public.take_action();
  if p_emoji is null then delete from public.reactions where message_id = p_msg and user_id = me;
  else insert into public.reactions values (p_msg, me, conv, p_emoji)
         on conflict (message_id, user_id) do update set emoji = excluded.emoji;
  end if;
  perform public.notify_members(conv, 'reaction', jsonb_build_object('conversation_id', conv, 'message_id', p_msg,
    'list', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'emoji', emoji)), '[]') from public.reactions where message_id = p_msg)));
end $$;

create or replace function public.create_poll(p_conv uuid, p_question text, p_options text[], p_anonymous boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare opts text[]; res jsonb; mid bigint;
begin
  if coalesce(public.group_role(p_conv), '') = '' then raise exception 'not_allowed'; end if;
  select array_agg(trim(o) order by i) into opts from unnest(p_options) with ordinality u(o, i) where coalesce(trim(o), '') <> '';
  if coalesce(cardinality(opts), 0) < 2 or cardinality(opts) > 6 or exists(select 1 from unnest(opts) o where char_length(o) > 80)
     or char_length(trim(coalesce(p_question, ''))) not between 1 and 200 then raise exception 'invalid_poll'; end if;
  -- a pergunta passa pelos mesmos limites anti-spam das mensagens
  res := public.send_message(p_conv, 'text', p_question, null);
  if not (res->>'ok')::boolean then return res; end if;
  mid := (res->'message'->>'id')::bigint;
  update public.messages set kind = 'poll' where id = mid;
  insert into public.polls(message_id, conversation_id, options, anonymous) values (mid, p_conv, opts, coalesce(p_anonymous, false));
  perform public.notify_members(p_conv, 'poll', jsonb_build_object('conversation_id', p_conv, 'message_id', mid));
  return jsonb_build_object('ok', true, 'message', (select to_jsonb(m) from public.messages m where m.id = mid));
end $$;

create or replace function public.poll_info(p_ids bigint[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('message_id', p.message_id, 'options', p.options, 'anonymous', p.anonymous, 'closed', p.closed,
    'counts', (select jsonb_agg((select count(*) from public.poll_votes v where v.message_id = p.message_id and v.option = i) order by i)
               from generate_series(0, cardinality(p.options) - 1) i),
    'mine', (select v.option from public.poll_votes v where v.message_id = p.message_id and v.user_id = auth.uid()),
    'voters', case when p.anonymous then null else
       (select coalesce(jsonb_agg(jsonb_build_object('user_id', v.user_id, 'option', v.option)), '[]') from public.poll_votes v where v.message_id = p.message_id) end
  )), '[]')
  from public.polls p where p.message_id = any(p_ids) and public.is_member(p.conversation_id) $$;

create or replace function public.vote_poll(p_msg bigint, p_option int) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.require_active(); p public.polls;
begin
  select * into p from public.polls where message_id = p_msg;
  if p.message_id is null or not public.is_member(p.conversation_id) then raise exception 'not_allowed'; end if;
  if p.closed then raise exception 'poll_closed'; end if;
  if p_option < 0 or p_option >= cardinality(p.options) then raise exception 'invalid_poll'; end if;
  perform public.take_action();
  insert into public.poll_votes values (p_msg, me, p_option) on conflict (message_id, user_id) do update set option = excluded.option;
  perform public.notify_members(p.conversation_id, 'poll', jsonb_build_object('conversation_id', p.conversation_id, 'message_id', p_msg));
end $$;

create or replace function public.close_poll(p_msg bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.require_active(); p public.polls; author uuid;
begin
  select * into p from public.polls where message_id = p_msg;
  select sender_id into author from public.messages where id = p_msg;
  if p.message_id is null or not public.is_member(p.conversation_id)
     or not (author = me or coalesce(public.group_role(p.conversation_id), '') in ('owner', 'admin')) then raise exception 'not_allowed'; end if;
  update public.polls set closed = true where message_id = p_msg;
  perform public.notify_members(p.conversation_id, 'poll', jsonb_build_object('conversation_id', p.conversation_id, 'message_id', p_msg));
end $$;

create or replace function public.add_reminder(p_conv uuid, p_body text, p_due timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.require_active();
begin
  if coalesce(public.group_role(p_conv), '') = '' then raise exception 'not_allowed'; end if;
  if p_due is null or p_due < now() - interval '1 day' or p_due > now() + interval '2 years' then raise exception 'invalid_date'; end if;
  if (select count(*) from public.reminders where conversation_id = p_conv and due_at > now() - interval '1 day') >= 20 then raise exception 'too_many_reminders'; end if;
  perform public.take_action();
  insert into public.reminders(conversation_id, created_by, body, due_at) values (p_conv, me, trim(p_body), p_due);
  perform public.notify_members(p_conv, 'reminder', jsonb_build_object('conversation_id', p_conv));
end $$;

create or replace function public.delete_reminder(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.require_active(); r public.reminders;
begin
  select * into r from public.reminders where id = p_id;
  if r.id is null or not public.is_member(r.conversation_id)
     or not (r.created_by = me or coalesce(public.group_role(r.conversation_id), '') in ('owner', 'admin')) then raise exception 'not_allowed'; end if;
  delete from public.reminders where id = p_id;
  perform public.notify_members(r.conversation_id, 'reminder', jsonb_build_object('conversation_id', r.conversation_id));
end $$;

create or replace function public.set_mute(p_conv uuid, p_mute boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.require_active();
begin
  if not public.is_member(p_conv) then raise exception 'not_allowed'; end if;
  if p_mute then insert into public.mutes values (me, p_conv) on conflict do nothing;
  else delete from public.mutes where user_id = me and conversation_id = p_conv; end if;
end $$;

create or replace function public.search_messages(p_conv uuid, p_q text default null, p_from timestamptz default null, p_to timestamptz default null)
returns setof public.messages language sql stable security definer set search_path = '' as $$
  select * from public.messages m
  where public.is_member(p_conv) and m.conversation_id = p_conv
    and (coalesce(trim(p_q), '') = '' or (m.kind in ('text','emoji','poll') and strpos(lower(m.content), lower(trim(p_q))) > 0))
    and (p_from is null or m.created_at >= p_from) and (p_to is null or m.created_at < p_to)
  order by m.id desc limit 60 $$;

-- lista de conversas: agora indica se está silenciada
create or replace function public.my_conversations() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x.sort desc), '[]') from (
    select c.id, c.type, c.name, c.avatar_url,
      exists(select 1 from public.mutes mu where mu.user_id=auth.uid() and mu.conversation_id=c.id) as muted,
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

revoke execute on function public.take_action(), public.react(bigint,text), public.create_poll(uuid,text,text[],boolean), public.poll_info(bigint[]),
  public.vote_poll(bigint,int), public.close_poll(bigint), public.add_reminder(uuid,text,timestamptz), public.delete_reminder(bigint),
  public.set_mute(uuid,boolean), public.search_messages(uuid,text,timestamptz,timestamptz) from public, anon, authenticated;
grant execute on function public.react(bigint,text), public.create_poll(uuid,text,text[],boolean), public.poll_info(bigint[]),
  public.vote_poll(bigint,int), public.close_poll(bigint), public.add_reminder(uuid,text,timestamptz), public.delete_reminder(bigint),
  public.set_mute(uuid,boolean), public.search_messages(uuid,text,timestamptz,timestamptz) to authenticated;
commit;
