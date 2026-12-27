-- AURA CALCULATOR — secure multiplayer database
-- Fresh Supabase project only. Run this whole file once in SQL Editor.
-- Requires Supabase Auth anonymous sign-ins to be enabled.
-- IMPORTANT: This schema uses relational tables + RPCs. The current JSONB
-- rooms.state frontend must be migrated to these RPCs before multiplayer works.

begin;

create extension if not exists pgcrypto;

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9]{5,8}$'),
  host_id uuid not null references auth.users(id) on delete restrict,
  status text not null default 'lobby'
    check (status in ('lobby','game','chaos','guess','reveal','closed')),
  rounds smallint not null default 3 check (rounds between 1 and 5),
  turn_seconds smallint not null default 60 check (turn_seconds between 20 and 120),
  current_round smallint not null default 1,
  turn_index smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.players (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 18),
  emoji text not null default '😎' check (char_length(emoji) between 1 and 16),
  score integer not null default 0,
  chaos_bonus integer not null default 0,
  guess_bonus integer not null default 0,
  joined_at timestamptz not null default now(),
  primary key (room_id,user_id)
);

create table if not exists public.statements (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  player_id uuid not null,
  round_number smallint not null,
  body text not null check (char_length(body) between 1 and 240),
  status text not null default 'voting' check (status in ('voting','closed')),
  created_at timestamptz not null default now(),
  foreign key (room_id,player_id) references public.players(room_id,user_id) on delete cascade,
  unique (room_id,player_id,round_number)
);

create table if not exists public.votes (
  statement_id uuid not null references public.statements(id) on delete cascade,
  voter_id uuid not null references auth.users(id) on delete cascade,
  value integer not null check (value in (-1000,-500,0,500,1000)),
  comment text check (comment is null or char_length(comment) <= 120),
  created_at timestamptz not null default now(),
  primary key (statement_id,voter_id)
);

create table if not exists public.chaos_submissions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  player_id uuid not null,
  prompt text not null check (char_length(prompt) between 1 and 180),
  body text not null check (char_length(body) between 1 and 500),
  status text not null default 'voting' check (status in ('voting','closed')),
  created_at timestamptz not null default now(),
  foreign key (room_id,player_id) references public.players(room_id,user_id) on delete cascade,
  unique (room_id,player_id)
);

create table if not exists public.chaos_votes (
  submission_id uuid not null references public.chaos_submissions(id) on delete cascade,
  voter_id uuid not null references auth.users(id) on delete cascade,
  value integer not null check (value in (-1000,-500,0,500,1000)),
  created_at timestamptz not null default now(),
  primary key (submission_id,voter_id)
);

create table if not exists public.score_guesses (
  room_id uuid not null references public.rooms(id) on delete cascade,
  player_id uuid not null references auth.users(id) on delete cascade,
  guess integer not null check (guess between -100000 and 100000),
  last_words text check (last_words is null or char_length(last_words) <= 140),
  guess_accuracy integer,
  created_at timestamptz not null default now(),
  primary key (room_id,player_id)
);

create index if not exists players_user_idx on public.players(user_id);
create index if not exists statements_room_round_idx on public.statements(room_id,round_number);
create index if not exists chaos_submissions_room_idx on public.chaos_submissions(room_id);

alter table public.rooms enable row level security;
alter table public.players enable row level security;
alter table public.statements enable row level security;
alter table public.votes enable row level security;
alter table public.chaos_submissions enable row level security;
alter table public.chaos_votes enable row level security;
alter table public.score_guesses enable row level security;

create or replace function public.is_aura_member(p_room uuid)
returns boolean language sql stable security definer
set search_path = public, auth, pg_temp
as $$
  select exists (
    select 1 from public.players p
    where p.room_id = p_room and p.user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_aura_member(uuid) from public, anon;
grant execute on function public.is_aura_member(uuid) to authenticated;

drop policy if exists aura_room_read on public.rooms;
create policy aura_room_read on public.rooms for select to authenticated
using (public.is_aura_member(id));

drop policy if exists aura_players_read on public.players;
create policy aura_players_read on public.players for select to authenticated
using (public.is_aura_member(room_id));

drop policy if exists aura_statements_read on public.statements;
create policy aura_statements_read on public.statements for select to authenticated
using (public.is_aura_member(room_id));

drop policy if exists aura_votes_read_after_close on public.votes;
create policy aura_votes_read_after_close on public.votes for select to authenticated
using (
  exists (
    select 1 from public.statements s
    where s.id = statement_id and s.status = 'closed'
      and public.is_aura_member(s.room_id)
  )
);

drop policy if exists aura_chaos_read on public.chaos_submissions;
create policy aura_chaos_read on public.chaos_submissions for select to authenticated
using (public.is_aura_member(room_id));

drop policy if exists aura_chaos_votes_read_after_close on public.chaos_votes;
create policy aura_chaos_votes_read_after_close on public.chaos_votes for select to authenticated
using (
  exists (
    select 1 from public.chaos_submissions cs
    where cs.id = submission_id and cs.status = 'closed'
      and public.is_aura_member(cs.room_id)
  )
);

drop policy if exists aura_guesses_read_after_reveal on public.score_guesses;
create policy aura_guesses_read_after_reveal on public.score_guesses for select to authenticated
using (
  exists (
    select 1 from public.rooms r
    where r.id = room_id and r.status = 'reveal'
      and public.is_aura_member(r.id)
  )
);

revoke all on public.rooms, public.players, public.statements, public.votes,
  public.chaos_submissions, public.chaos_votes, public.score_guesses
from anon, authenticated;
grant select on public.rooms, public.players, public.statements, public.votes,
  public.chaos_submissions, public.chaos_votes, public.score_guesses
to authenticated;

-- Create a room. The creator becomes its host and first player.
create or replace function public.create_aura_room(
  p_code text, p_nickname text, p_emoji text default '😎',
  p_rounds integer default 3, p_turn_seconds integer default 60
) returns uuid
language plpgsql security definer
set search_path = public, auth, pg_temp
as $$
declare v_room uuid;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  if upper(trim(p_code)) !~ '^[A-Z0-9]{5,8}$' then raise exception 'Room code must be 5-8 letters or numbers'; end if;
  if char_length(trim(p_nickname)) not between 1 and 18 then raise exception 'Nickname must be 1-18 characters'; end if;
  if p_rounds not between 1 and 5 or p_turn_seconds not between 20 and 120 then raise exception 'Invalid game settings'; end if;
  insert into public.rooms(code,host_id,rounds,turn_seconds)
  values (upper(trim(p_code)),auth.uid(),p_rounds,p_turn_seconds)
  returning id into v_room;
  insert into public.players(room_id,user_id,nickname,emoji)
  values (v_room,auth.uid(),trim(p_nickname),coalesce(nullif(trim(p_emoji),''),'😎'));
  return v_room;
end;
$$;

-- Join is allowed only while the lobby is open; maximum 12 players.
create or replace function public.join_aura_room(
  p_code text, p_nickname text, p_emoji text default '😎'
) returns uuid
language plpgsql security definer
set search_path = public, auth, pg_temp
as $$
declare v_room uuid; v_status text; v_count integer;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  if char_length(trim(p_nickname)) not between 1 and 18 then raise exception 'Nickname must be 1-18 characters'; end if;
  select id,status into v_room,v_status
  from public.rooms where code=upper(trim(p_code)) for update;
  if v_room is null or v_status <> 'lobby' then raise exception 'Party not found or already started'; end if;
  select count(*) into v_count from public.players where room_id=v_room;
  if v_count >= 12 then raise exception 'Lobby is full'; end if;
  insert into public.players(room_id,user_id,nickname,emoji)
  values(v_room,auth.uid(),trim(p_nickname),coalesce(nullif(trim(p_emoji),''),'😎'))
  on conflict (room_id,user_id) do update
  set nickname=excluded.nickname, emoji=excluded.emoji;
  return v_room;
end;
$$;

create or replace function public.start_aura_game(p_room uuid)
returns void language plpgsql security definer
set search_path = public, auth, pg_temp
as $$
begin
  perform 1 from public.rooms where id=p_room and host_id=auth.uid() and status='lobby' for update;
  if not found then raise exception 'Only the room creator can start the lobby'; end if;
  if (select count(*) from public.players where room_id=p_room) < 2 then
    raise exception 'At least two players are required';
  end if;
  update public.rooms set status='game',current_round=1,turn_index=0,updated_at=now()
  where id=p_room;
end;
$$;

-- Only the player whose turn it is may submit one statement for that round.
create or replace function public.submit_aura_statement(p_room uuid,p_body text)
returns uuid language plpgsql security definer
set search_path = public, auth, pg_temp
as $$
declare v_round integer; v_turn integer; v_expected uuid; v_id uuid;
begin
  select current_round,turn_index into v_round,v_turn
  from public.rooms where id=p_room and status='game' for update;
  if not found then raise exception 'Game is not accepting statements'; end if;
  select user_id into v_expected from public.players
  where room_id=p_room order by joined_at,user_id offset v_turn limit 1;
  if v_expected is distinct from auth.uid() then raise exception 'It is not your turn'; end if;
  if char_length(trim(p_body)) not between 1 and 240 then raise exception 'Statement must be 1-240 characters'; end if;
  insert into public.statements(room_id,player_id,round_number,body)
  values(p_room,auth.uid(),v_round,trim(p_body)) returning id into v_id;
  return v_id;
end;
$$;

-- Each member may vote once per other player's statement; changing the vote is allowed
-- until the statement automatically closes after every other player has voted.
create or replace function public.cast_aura_vote(
  p_statement uuid,p_value integer,p_comment text default null
) returns void
language plpgsql security definer
set search_path = public, auth, pg_temp
as $$
declare v_room uuid; v_owner uuid; v_status text; v_members integer; v_votes integer; v_total integer;
begin
  if p_value not in (-1000,-500,0,500,1000) then raise exception 'Invalid vote value'; end if;
  select room_id,player_id,status into v_room,v_owner,v_status
  from public.statements where id=p_statement for update;
  if v_room is null or v_status <> 'voting' then raise exception 'Voting is closed'; end if;
  if v_owner=auth.uid() then raise exception 'You cannot vote on your own statement'; end if;
  if not exists(select 1 from public.players where room_id=v_room and user_id=auth.uid()) then raise exception 'Not a room member'; end if;
  insert into public.votes(statement_id,voter_id,value,comment)
  values(p_statement,auth.uid(),p_value,left(nullif(trim(p_comment),''),120))
  on conflict(statement_id,voter_id) do update
    set value=excluded.value,comment=excluded.comment,created_at=now();
  select count(*) into v_members from public.players where room_id=v_room;
  select count(*) into v_votes from public.votes where statement_id=p_statement;
  if v_votes >= v_members-1 then
    select coalesce(sum(value),0) into v_total from public.votes where statement_id=p_statement;
    update public.statements set status='closed' where id=p_statement;
    update public.players set score=score+v_total where room_id=v_room and user_id=v_owner;
    update public.rooms r
      set turn_index = case when r.turn_index+1 >= v_members then 0 else r.turn_index+1 end,
          current_round = case when r.turn_index+1 >= v_members and r.current_round < r.rounds then r.current_round+1 else r.current_round end,
          status = case when r.turn_index+1 >= v_members and r.current_round >= r.rounds then 'chaos' else 'game' end,
          updated_at=now()
    where r.id=v_room;
  end if;
end;
$$;

-- Submit one Chaos response. Chaos voting starts only after every player submits.
create or replace function public.submit_aura_chaos(
  p_room uuid,p_prompt text,p_body text
) returns uuid
language plpgsql security definer
set search_path = public, auth, pg_temp
as $$
declare v_id uuid; v_count integer; v_players integer;
begin
  perform 1 from public.rooms where id=p_room and status='chaos' for update;
  if not found then raise exception 'Chaos round is not open'; end if;
  if char_length(trim(p_prompt)) not between 1 and 180 then raise exception 'Invalid Chaos prompt'; end if;
  if char_length(trim(p_body)) not between 1 and 500 then raise exception 'Response must be 1-500 characters'; end if;
  insert into public.chaos_submissions(room_id,player_id,prompt,body)
  values(p_room,auth.uid(),trim(p_prompt),trim(p_body)) returning id into v_id;
  select count(*) into v_count from public.chaos_submissions where room_id=p_room;
  select count(*) into v_players from public.players where room_id=p_room;
  return v_id;
end;
$$;

-- Vote on every other player's Chaos response using the same five vote values.
-- Each vote may be changed until the full Chaos ballot is complete.
create or replace function public.cast_aura_chaos_vote(
  p_submission uuid,p_value integer
) returns void
language plpgsql security definer
set search_path = public, auth, pg_temp
as $$
declare v_room uuid; v_owner uuid; v_status text; v_players integer; v_submissions integer; v_votes integer; v_expected integer;
begin
  if p_value not in (-1000,-500,0,500,1000) then raise exception 'Invalid vote value'; end if;
  select room_id,player_id,status into v_room,v_owner,v_status
  from public.chaos_submissions where id=p_submission for update;
  if v_room is null or v_status <> 'voting' then raise exception 'Chaos voting is closed'; end if;
  if v_owner=auth.uid() then raise exception 'You cannot vote on your own response'; end if;
  -- Serialize Chaos ballots at room level so the final simultaneous votes
  -- cannot race past the all-votes-complete check.
  perform 1 from public.rooms where id=v_room and status='chaos' for update;
  if not found then raise exception 'Chaos round is not active'; end if;
  if not exists(select 1 from public.players where room_id=v_room and user_id=auth.uid()) then raise exception 'Not a room member'; end if;
  select count(*) into v_submissions from public.chaos_submissions where room_id=v_room;
  select count(*) into v_players from public.players where room_id=v_room;
  if v_submissions < v_players then raise exception 'Wait until everyone has submitted Chaos'; end if;
  insert into public.chaos_votes(submission_id,voter_id,value)
  values(p_submission,auth.uid(),p_value)
  on conflict(submission_id,voter_id) do update set value=excluded.value,created_at=now();

  select count(*) into v_votes
  from public.chaos_votes cv
  join public.chaos_submissions cs on cs.id=cv.submission_id
  where cs.room_id=v_room;
  v_expected := v_players*(v_players-1);
  if v_votes >= v_expected then
    update public.chaos_submissions set status='closed' where room_id=v_room;
    update public.players p set chaos_bonus=coalesce((
      select sum(cv.value) from public.chaos_votes cv
      join public.chaos_submissions cs on cs.id=cv.submission_id
      where cs.room_id=p.room_id and cs.player_id=p.user_id
    ),0)
    where p.room_id=v_room;
    update public.rooms set status='guess',updated_at=now() where id=v_room;
  end if;
end;
$$;

-- Lock each player's private guess. Guesses remain unreadable until reveal.
-- Accuracy bonus: exact +500, within 10 +350, within 25 +200, otherwise 0.
create or replace function public.submit_aura_guess(
  p_room uuid,p_guess integer,p_last_words text default null
) returns void
language plpgsql security definer
set search_path = public, auth, pg_temp
as $$
declare v_players integer; v_guesses integer;
begin
  perform 1 from public.rooms where id=p_room and status='guess' for update;
  if not found then raise exception 'Guess phase is not open'; end if;
  if p_guess not between -100000 and 100000 then raise exception 'Guess is out of range'; end if;
  if p_last_words is not null and char_length(p_last_words)>140 then raise exception 'Last words must be 140 characters or fewer'; end if;
  insert into public.score_guesses(room_id,player_id,guess,last_words)
  values(p_room,auth.uid(),p_guess,left(nullif(trim(p_last_words),''),140));
  select count(*) into v_guesses from public.score_guesses where room_id=p_room;
  select count(*) into v_players from public.players where room_id=p_room;
  if v_guesses >= v_players then
    update public.score_guesses g
    set guess_accuracy=abs(g.guess-(p.score+p.chaos_bonus))
    from public.players p
    where p.room_id=g.room_id and p.user_id=g.player_id and g.room_id=p_room;
    update public.players p
    set guess_bonus=case
      when abs(g.guess-(p.score+p.chaos_bonus))=0 then 500
      when abs(g.guess-(p.score+p.chaos_bonus))<=10 then 350
      when abs(g.guess-(p.score+p.chaos_bonus))<=25 then 200
      else 0 end
    from public.score_guesses g
    where g.room_id=p.room_id and g.player_id=p.user_id and p.room_id=p_room;
    update public.rooms set status='reveal',updated_at=now() where id=p_room;
  end if;
end;
$$;

-- Host authority ends when the game starts. Any member can leave; if the host
-- leaves during the lobby, the next joined player becomes host.
create or replace function public.leave_aura_room(p_room uuid)
returns void language plpgsql security definer
set search_path = public, auth, pg_temp
as $$
declare v_host uuid; v_next uuid; v_status text;
begin
  select host_id,status into v_host,v_status from public.rooms where id=p_room for update;
  if v_host is null then return; end if;
  delete from public.players where room_id=p_room and user_id=auth.uid();
  if v_host=auth.uid() and v_status='lobby' then
    select user_id into v_next from public.players where room_id=p_room order by joined_at,user_id limit 1;
    if v_next is null then delete from public.rooms where id=p_room;
    else update public.rooms set host_id=v_next,updated_at=now() where id=p_room;
    end if;
  end if;
end;
$$;

-- Expose only the intended RPC entry points to signed-in/anonymous-auth users.
revoke all on function public.create_aura_room(text,text,text,integer,integer) from public, anon;
revoke all on function public.join_aura_room(text,text,text) from public, anon;
revoke all on function public.start_aura_game(uuid) from public, anon;
revoke all on function public.submit_aura_statement(uuid,text) from public, anon;
revoke all on function public.cast_aura_vote(uuid,integer,text) from public, anon;
revoke all on function public.submit_aura_chaos(uuid,text,text) from public, anon;
revoke all on function public.cast_aura_chaos_vote(uuid,integer) from public, anon;
revoke all on function public.submit_aura_guess(uuid,integer,text) from public, anon;
revoke all on function public.leave_aura_room(uuid) from public, anon;

grant execute on function public.create_aura_room(text,text,text,integer,integer) to authenticated;
grant execute on function public.join_aura_room(text,text,text) to authenticated;
grant execute on function public.start_aura_game(uuid) to authenticated;
grant execute on function public.submit_aura_statement(uuid,text) to authenticated;
grant execute on function public.cast_aura_vote(uuid,integer,text) to authenticated;
grant execute on function public.submit_aura_chaos(uuid,text,text) to authenticated;
grant execute on function public.cast_aura_chaos_vote(uuid,integer) to authenticated;
grant execute on function public.submit_aura_guess(uuid,integer,text) to authenticated;
grant execute on function public.leave_aura_room(uuid) to authenticated;

-- Realtime changes are visible only where the SELECT RLS policies allow access.
do $$
begin
  alter publication supabase_realtime add table public.rooms;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.players;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.statements;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.chaos_submissions;
exception when duplicate_object then null;
end $$;

commit;
