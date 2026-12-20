-- Minimal synthetic baseline reconstructed from read-only production catalog.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
grant usage on schema auth to authenticated,anon;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
create table public.user_profiles(user_id uuid primary key references auth.users on delete cascade, role text not null default 'Студент', credits integer not null default 50);
create function public.create_test_profile() returns trigger language plpgsql as $$begin insert into public.user_profiles(user_id) values(new.id); return new; end$$;
create trigger create_test_profile after insert on auth.users for each row execute function public.create_test_profile();
alter table public.user_profiles enable row level security;
create policy own_profile on public.user_profiles for select to authenticated using(user_id=auth.uid());
grant select on public.user_profiles to authenticated;
create table public.user_documents(id text not null check(char_length(id) between 1 and 120),user_id uuid not null references auth.users on delete cascade,name text not null check(char_length(name) between 1 and 255),ext text not null check(char_length(ext)<=32),size text not null default '',time text not null default '',last_score integer check(last_score between 0 and 100), content text not null check(octet_length(content)<=1000000),created_at timestamptz not null default now(),primary key(id,user_id));
alter table public.user_documents enable row level security;
create policy own_documents on public.user_documents for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
grant select,insert,update,delete on public.user_documents to authenticated;
