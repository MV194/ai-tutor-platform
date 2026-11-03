-- Serialize accepted uploads with assessment changes; do not accept client IDs as ownership.
create function public.register_document(aid uuid, object_path text, kind text, metadata jsonb) returns uuid
language plpgsql security invoker set search_path=public as $$
declare a assessments; did uuid; size_bytes bigint;
begin
 select * into a from assessments where id=aid and user_id=auth.uid() for update;
 if a.id is null then raise exception 'Not found'; end if;
 if split_part(object_path,'/',1)<>auth.uid()::text or split_part(object_path,'/',2)<>aid::text
 or array_length(string_to_array(object_path,'/'),1)<>3 then raise exception 'Invalid storage path'; end if;
 select id into did from assessment_documents where storage_path=object_path and assessment_id=aid;
 if did is not null then return did; end if;
 if a.status<>'draft' then raise exception 'Documents are locked'; end if;
 size_bytes=(metadata->>'size')::bigint;
 if size_bytes is null or size_bytes<1 or size_bytes>10485760 then raise exception 'Invalid size'; end if;
 if (select count(*) from assessment_documents where assessment_id=aid)>=8 then raise exception 'File limit reached'; end if;
 if size_bytes+coalesce((select sum((file_metadata->>'size')::bigint) from assessment_documents where assessment_id=aid),0)>31457280 then raise exception 'Assessment exceeds 30 MB'; end if;
 insert into assessment_documents(assessment_id,user_id,document_type,storage_path,file_metadata)
 values(aid,auth.uid(),kind,object_path,metadata) returning id into did;
 return did;
end $$;
revoke all on function public.register_document(uuid,text,text,jsonb) from public,anon;
grant execute on function public.register_document(uuid,text,text,jsonb) to authenticated;
