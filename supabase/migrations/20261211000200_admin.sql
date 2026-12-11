begin;
create schema if not exists pcm_private;
revoke all on schema pcm_private from public, anon, authenticated;
create table pcm_private.admins (id uuid primary key references auth.users(id) on delete cascade);
do $$ begin
 if (select count(*) from auth.users) <> 1 then
 raise exception 'Deve existir exatamente um usuario antes de configurar o administrador';
 end if;
 insert into pcm_private.admins select id from auth.users;
end $$;
create function public.pcm_is_admin() returns boolean language sql stable security definer set search_path = '' as $$ select exists(select 1 from pcm_private.admins where id = auth.uid()) $$;
revoke all on function public.pcm_is_admin() from public;
grant execute on function public.pcm_is_admin() to authenticated;
do $$ declare t text; begin
 foreach t in array array['empresas','setores','equipamentos','colaboradores','grupos','mensagens','ordens_servico','conferencia','historico_os'] loop
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy admin_read on public.%I for select to authenticated using ((select public.pcm_is_admin()))',t);
 end loop;
 foreach t in array array['setores','equipamentos','colaboradores','grupos','ordens_servico','conferencia'] loop
 execute format('grant insert, update on public.%I to authenticated',t);
 execute format('create policy admin_insert on public.%I for insert to authenticated with check ((select public.pcm_is_admin()))',t);
 execute format('create policy admin_update on public.%I for update to authenticated using ((select public.pcm_is_admin())) with check ((select public.pcm_is_admin()))',t);
 execute format('grant usage on sequence public.%I to authenticated',t || '_id_seq');
 end loop;
end $$;
commit;
select count(*) as administradores from pcm_private.admins;