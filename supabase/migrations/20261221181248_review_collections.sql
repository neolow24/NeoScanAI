-- Draft: apply only after review and integration testing.
begin;
create table public.review_collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (user_id,id),
  unique (user_id,name)
);
create table public.review_collection_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  collection_id uuid not null,
  student_name text not null check (char_length(btrim(student_name)) between 1 and 160),
  document_name text not null check (char_length(document_name) between 1 and 1024),
  source_text text not null check (octet_length(source_text) between 1 and 4000000),
  report_text text not null check (octet_length(report_text) between 1 and 1000000),
  score smallint not null check (score between 0 and 100),
  created_at timestamptz not null default now(),
  foreign key (user_id,collection_id) references public.review_collections(user_id,id) on delete no action
);
create index review_collection_items_owner_folder_date on public.review_collection_items(user_id,collection_id,created_at desc);
alter table public.review_collections enable row level security;
alter table public.review_collection_items enable row level security;
revoke all on public.review_collections,public.review_collection_items from public,anon,authenticated;
grant select,insert,delete on public.review_collections,public.review_collection_items to authenticated;
grant update(name) on public.review_collections to authenticated;
grant update(collection_id) on public.review_collection_items to authenticated;
create policy review_collections_teacher_owner on public.review_collections for all to authenticated
using (user_id=(select auth.uid()) and exists(select 1 from public.user_profiles p where p.user_id=(select auth.uid()) and p.role='Преподаватель'))
with check (user_id=(select auth.uid()) and exists(select 1 from public.user_profiles p where p.user_id=(select auth.uid()) and p.role='Преподаватель'));
create policy review_collection_items_teacher_owner on public.review_collection_items for all to authenticated
using (user_id=(select auth.uid()) and exists(select 1 from public.user_profiles p where p.user_id=(select auth.uid()) and p.role='Преподаватель'))
with check (user_id=(select auth.uid()) and exists(select 1 from public.user_profiles p where p.user_id=(select auth.uid()) and p.role='Преподаватель'));
commit;
