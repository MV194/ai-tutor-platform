create table public.tutor_messages (
 id uuid primary key default gen_random_uuid(), assessment_id uuid not null, user_id uuid not null,
 role text not null check(role in ('user','assistant')), content text not null check(length(content)<=20000),
 created_at timestamptz not null default now(),
 foreign key(assessment_id,user_id) references public.assessments(id,user_id) on delete cascade
);
alter table public.tutor_messages enable row level security;
create policy owner on public.tutor_messages for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create index on public.tutor_messages(assessment_id,created_at);
create table public.feedback_reports (
 id uuid primary key default gen_random_uuid(), user_id uuid not null, assessment_id uuid not null,
 reason text not null check(length(reason) between 1 and 5000), created_at timestamptz not null default now(),
 foreign key(assessment_id,user_id) references public.assessments(id,user_id) on delete cascade
);
alter table public.feedback_reports enable row level security;
create policy owner on public.feedback_reports for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create index on public.feedback_reports(user_id);

-- The only elevated operation deletes the caller, never a supplied identity.
-- Files must be removed through the Storage API first, not by deleting metadata.
create function public.delete_own_account() returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if exists(select 1 from storage.objects where bucket_id='assessments' and (storage.foldername(name))[1]=auth.uid()::text) then raise exception 'Delete stored files first'; end if;
 delete from auth.users where id=auth.uid();
end $$;
revoke all on function public.delete_own_account() from public,anon;
grant execute on function public.delete_own_account() to authenticated;
