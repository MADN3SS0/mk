-- MK: tabelas. Executar primeiro.
create extension if not exists pgcrypto with schema extensions;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9._]{3,20}$'),
  display_name text not null check (char_length(display_name) between 1 and 40),
  avatar_url text,
  role text not null default 'user' check (role in ('user','admin')),
  status text not null default 'active' check (status in ('active','pending','banned')),
  created_at timestamptz not null default now()
);
create table public.friendships (
  id bigint generated always as identity primary key,
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted')),
  created_at timestamptz not null default now(),
  check (requester_id <> addressee_id)
);
create unique index friendships_pair on public.friendships (least(requester_id,addressee_id), greatest(requester_id,addressee_id));
create table public.blocks (
  blocker_id uuid references public.profiles(id) on delete cascade,
  blocked_id uuid references public.profiles(id) on delete cascade,
  primary key (blocker_id, blocked_id)
);
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('direct','group')),
  name text check (char_length(name) <= 50),
  avatar_url text,
  direct_key text unique,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.conversation_members (
  conversation_id uuid references public.conversations(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member')),
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index on public.conversation_members (user_id);
create table public.messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid references public.profiles(id) on delete set null,
  kind text not null check (kind in ('text','emoji','gif','image')),
  content text check (char_length(content) <= 4000),
  media_url text check (char_length(media_url) <= 600),
  created_at timestamptz not null default now()
);
create index on public.messages (conversation_id, id desc);
create table public.read_receipts (
  conversation_id uuid references public.conversations(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  last_read_message_id bigint not null,
  read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create table public.app_settings (key text primary key, value jsonb not null);
insert into public.app_settings values
 ('require_approval','false'),
 ('limits','{"msg_capacity":5,"msg_refill_s":3,"gif_capacity":3,"gif_refill_s":3,"repeat_max":3,"repeat_block_s":10}');
create table public.rate_state (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  msg_tokens numeric not null, msg_at timestamptz not null,
  gif_tokens numeric not null, gif_at timestamptz not null,
  typing_at timestamptz
);
create table public.repeat_state (
  user_id uuid references public.profiles(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete cascade,
  last_value text not null, n int not null, nth_at timestamptz not null,
  primary key (user_id, conversation_id)
);
create table public.rate_limit_events (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles(id) on delete cascade,
  reason text not null,
  created_at timestamptz not null default now()
);
create table public.monthly_usage (month date primary key, messages bigint not null default 0, deliveries bigint not null default 0);
