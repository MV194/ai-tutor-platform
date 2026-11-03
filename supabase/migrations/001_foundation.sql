create extension if not exists pgcrypto;
create table public.profiles (
 id uuid primary key references auth.users on delete cascade,
 display_name text not null default '', created_at timestamptz not null default now()
);
create table public.assessments (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
 title text not null check(length(title) between 1 and 200), subject text not null,
 course text not null default '', assessment_type text not null check(assessment_type in ('Quiz','Test','Exam','Assignment','Other')),
 assessment_date date, earned_marks numeric check(earned_marks>=0), total_marks numeric check(total_marks>0),
 status text not null default 'draft' check(status in ('draft','review','ready','analyzing','complete','failed')),
 revision integer not null default 0, created_at timestamptz not null default now(),
 check(earned_marks is null or total_marks is null or earned_marks<=total_marks), unique(id,user_id)
);
create table public.assessment_documents (
 id uuid primary key default gen_random_uuid(), assessment_id uuid not null, user_id uuid not null,
 document_type text not null check(document_type in ('student','teacher','rubric')),
 storage_path text not null unique, file_metadata jsonb not null, created_at timestamptz not null default now(),
 foreign key(assessment_id,user_id) references public.assessments(id,user_id) on delete cascade
);
create table public.assessment_questions (
 id uuid primary key default gen_random_uuid(), assessment_id uuid not null, user_id uuid not null,
 question_number text not null, question_text text not null, student_answer text not null,
 teacher_solution text not null default '', rubric text not null default '',
 source_references jsonb not null default '[]', ambiguity text not null default '',
 maximum_marks numeric, awarded_marks numeric, extraction_status text not null default 'review',
 foreign key(assessment_id,user_id) references public.assessments(id,user_id) on delete cascade,
 unique(assessment_id,question_number), unique(id,assessment_id,user_id),
 check(maximum_marks is null or maximum_marks>=0), check(awarded_marks is null or awarded_marks>=0),
 check(awarded_marks is null or maximum_marks is null or awarded_marks<=maximum_marks)
);
create table public.analysis_runs (
 id uuid primary key default gen_random_uuid(), assessment_id uuid not null, user_id uuid not null,
 revision integer not null, status text not null check(status in ('running','complete','failed')),
 model text not null, prompt_version text not null default 'comparison-v1',
 started_at timestamptz not null default now(), completed_at timestamptz, error_details text,
 foreign key(assessment_id,user_id) references public.assessments(id,user_id) on delete cascade,
 unique(id,assessment_id,user_id)
);
create unique index one_active_analysis on public.analysis_runs(assessment_id) where status='running';
create unique index one_completed_revision on public.analysis_runs(assessment_id,revision) where status='complete';
create table public.question_feedback (
 id uuid primary key default gen_random_uuid(), analysis_run_id uuid not null, question_id uuid not null,
 assessment_id uuid not null, user_id uuid not null, findings jsonb not null, created_at timestamptz not null default now(),
 foreign key(analysis_run_id,assessment_id,user_id) references public.analysis_runs(id,assessment_id,user_id) on delete cascade,
 foreign key(question_id,assessment_id,user_id) references public.assessment_questions(id,assessment_id,user_id) on delete cascade,
 unique(analysis_run_id,question_id)
);
create table public.diagnosis_attempts (
 id uuid primary key default gen_random_uuid(), user_id uuid not null, assessment_id uuid not null, question_id uuid not null,
 diagnosis jsonb not null, created_at timestamptz not null default now(),
 foreign key(question_id,assessment_id,user_id) references public.assessment_questions(id,assessment_id,user_id) on delete cascade
);
do $$ declare t text; begin
 foreach t in array array['profiles','assessments','assessment_documents','assessment_questions','analysis_runs','question_feedback','diagnosis_attempts'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('create policy owner on public.%I for all to authenticated using (%I = auth.uid()) with check (%I = auth.uid())',t,case when t='profiles' then 'id' else 'user_id' end,case when t='profiles' then 'id' else 'user_id' end);
 if t <> 'profiles' then execute format('create index on public.%I(user_id)',t); end if;
 end loop;
end $$;

-- Security invoker functions retain RLS and serialize mutations on each assessment.
create function public.save_questions(aid uuid, items jsonb, confirmed boolean) returns void language plpgsql security invoker set search_path=public as $$
declare a assessments; q jsonb;
begin
 select * into a from assessments where id=aid and user_id=auth.uid() for update;
 if a.id is null then raise exception 'Not found'; end if;
 if a.status='analyzing' then raise exception 'Analysis in progress'; end if;
 if jsonb_array_length(items) not between 1 and 50 then raise exception 'Invalid question count'; end if;
 delete from assessment_questions where assessment_id=aid;
 for q in select * from jsonb_array_elements(items) loop
 insert into assessment_questions(assessment_id,user_id,question_number,question_text,student_answer,teacher_solution,rubric,source_references,ambiguity,maximum_marks,awarded_marks,extraction_status)
 values(aid,auth.uid(),q->>'question_number',q->>'question_text',q->>'student_answer',coalesce(q->>'teacher_solution',''),coalesce(q->>'rubric',''),q->'source_references',coalesce(q->>'ambiguity',''),(q->>'maximum_marks')::numeric,(q->>'awarded_marks')::numeric,case when confirmed then 'confirmed' else 'review' end);
 end loop;
 update assessments set revision=revision+1,status=case when confirmed then 'ready' else 'review' end where id=aid;
end $$;
create function public.claim_analysis(aid uuid, model_name text) returns uuid language plpgsql security invoker set search_path=public as $$
declare a assessments; rid uuid;
begin
 select * into a from assessments where id=aid and user_id=auth.uid() for update;
 if a.id is null then raise exception 'Not found'; end if;
 update analysis_runs set status='failed',error_details='Processing lease expired',completed_at=now() where assessment_id=aid and status='running' and started_at<now()-interval '10 minutes';
 if exists(select 1 from analysis_runs where assessment_id=aid and status='running') then raise exception 'Analysis already running'; end if;
 if exists(select 1 from analysis_runs where assessment_id=aid and revision=a.revision and status='complete') then raise exception 'Revision already analyzed; edit and confirm before reanalysis'; end if;
 if not exists(select 1 from assessment_questions where assessment_id=aid) or exists(select 1 from assessment_questions where assessment_id=aid and extraction_status<>'confirmed') then raise exception 'Confirm extracted questions first'; end if;
 if (select count(*) from analysis_runs where user_id=auth.uid() and started_at>now()-interval '1 day')>=20 then raise exception 'Daily analysis limit reached'; end if;
 insert into analysis_runs(assessment_id,user_id,revision,status,model) values(aid,auth.uid(),a.revision,'running',model_name) returning id into rid;
 update assessments set status='analyzing' where id=aid;
 return rid;
end $$;
create function public.finish_analysis(rid uuid, results jsonb) returns void language plpgsql security invoker set search_path=public as $$
declare r analysis_runs; f jsonb;
begin
 select * into r from analysis_runs where id=rid and user_id=auth.uid() and status='running' for update;
 if r.id is null then raise exception 'Run unavailable'; end if;
 if jsonb_array_length(results)<>(select count(*) from assessment_questions where assessment_id=r.assessment_id) then raise exception 'Incomplete results'; end if;
 for f in select * from jsonb_array_elements(results) loop
 insert into question_feedback(analysis_run_id,question_id,assessment_id,user_id,findings) values(rid,(f->>'questionId')::uuid,r.assessment_id,auth.uid(),f);
 end loop;
 update analysis_runs set status='complete',completed_at=now() where id=rid;
 update assessments set status='complete' where id=r.assessment_id;
end $$;
revoke all on function public.save_questions(uuid,jsonb,boolean), public.claim_analysis(uuid,text),public.finish_analysis(uuid,jsonb) from public, anon;
grant execute on function public.save_questions(uuid,jsonb,boolean), public.claim_analysis(uuid,text),public.finish_analysis(uuid,jsonb) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('assessments','assessments',false,10485760,array['application/pdf','image/jpeg','image/png']) on conflict(id) do nothing;
create policy private_assessment_files on storage.objects for all to authenticated using(bucket_id='assessments' and (storage.foldername(name))[1]=auth.uid()::text) with check(bucket_id='assessments' and (storage.foldername(name))[1]=auth.uid()::text);
