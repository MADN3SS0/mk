-- MK: segurança. Regra geral: o site só LÊ tabelas; tudo o que escreve passa por funções (003).
create or replace function public.is_active() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists(select 1 from public.profiles where id = auth.uid() and status = 'active') $$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin' and status = 'active') $$;
create or replace function public.is_member(conv uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select public.is_active() and exists(select 1 from public.conversation_members where conversation_id = conv and user_id = auth.uid()) $$;

do $$ declare t text; begin
  foreach t in array array['profiles','friendships','blocks','conversations','conversation_members','messages',
    'read_receipts','app_settings','rate_state','repeat_state','rate_limit_events','monthly_usage'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
grant select on public.profiles, public.friendships, public.blocks, public.conversations,
  public.conversation_members, public.messages, public.read_receipts, public.app_settings,
  public.rate_limit_events, public.monthly_usage to authenticated;

create policy p_profiles on public.profiles for select to authenticated using (id = auth.uid() or public.is_active());
create policy p_friend on public.friendships for select to authenticated using (public.is_active() and auth.uid() in (requester_id, addressee_id));
create policy p_blocks on public.blocks for select to authenticated using (public.is_active() and blocker_id = auth.uid());
create policy p_conv on public.conversations for select to authenticated using (public.is_member(id));
create policy p_members on public.conversation_members for select to authenticated using (public.is_member(conversation_id));
create policy p_messages on public.messages for select to authenticated using (public.is_member(conversation_id));
create policy p_reads on public.read_receipts for select to authenticated using (public.is_member(conversation_id));
create policy p_settings on public.app_settings for select to authenticated using (public.is_active());
create policy p_events on public.rate_limit_events for select to authenticated using (public.is_admin());
create policy p_usage on public.monthly_usage for select to authenticated using (public.is_admin());

-- Tempo real: cada utilizador só ouve o SEU canal privado. Ninguém publica a partir do browser (não há política de insert).
create policy mk_own_topic on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast' and realtime.topic() = 'user:' || auth.uid()::text and public.is_active());

-- Ficheiros
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
 ('avatars','avatars',true, 204800, array['image/webp','image/jpeg']),
 ('media','media',false, 409600, array['image/webp','image/jpeg'])
on conflict (id) do nothing;
create policy mk_avatar_add on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and public.is_active() and (storage.foldername(name))[1] = auth.uid()::text);
create policy mk_media_add on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[2] = auth.uid()::text
    and exists(select 1 from public.conversation_members m where m.user_id = auth.uid()
      and m.conversation_id::text = (storage.foldername(name))[1]) and public.is_active());
create policy mk_media_read on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.is_active() and exists(select 1 from public.conversation_members m
    where m.user_id = auth.uid() and m.conversation_id::text = (storage.foldername(name))[1]));
