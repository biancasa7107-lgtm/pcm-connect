begin;
create table public.empresas (
 id bigint generated always as identity primary key,
 nome text not null unique
);
insert into public.empresas(nome) values ('Hellen'), ('King House');
create table public.setores (
 id bigint generated always as identity primary key,
 empresa_id bigint not null references public.empresas(id),
 nome text not null,
 unique(empresa_id,nome), unique(empresa_id,id)
);
create table public.equipamentos (
 id bigint generated always as identity primary key,
 empresa_id bigint not null references public.empresas(id),
 setor_id bigint,
 nome text not null,
 patrimonio text,
 unique(empresa_id,id), unique(empresa_id,patrimonio),
 foreign key(empresa_id,setor_id) references public.setores(empresa_id,id)
);
create table public.colaboradores (
 id bigint generated always as identity primary key,
 empresa_id bigint not null references public.empresas(id),
 nome text not null, funcao text, contato text,
 unique(empresa_id,id)
);
create table public.grupos (
 id bigint generated always as identity primary key,
 empresa_id bigint not null references public.empresas(id),
 nome text not null, identificador text unique,
 ativo boolean not null default false,
 unique(empresa_id,id)
);
create table public.mensagens (
 id bigint generated always as identity primary key,
 empresa_id bigint not null references public.empresas(id),
 grupo_id bigint not null,
 identificador text not null, remetente text, conteudo text,
 enviada_em timestamptz not null,
 unique(grupo_id,identificador), unique(empresa_id,id),
 foreign key(empresa_id,grupo_id) references public.grupos(empresa_id,id)
);
create table public.ordens_servico (
 id bigint generated always as identity primary key,
 empresa_id bigint not null references public.empresas(id),
 numero bigint not null,
 setor_id bigint, equipamento_id bigint, solicitante_id bigint, tecnico_id bigint,
 mensagem_abertura_id bigint, mensagem_baixa_id bigint,
 problema text not null, atividade text,
 tipo text not null default 'A classificar',
 status text not null default 'Aberta' check(status in ('Aberta','Em atendimento','Aguardando material','Concluída','Em revisão','Cancelada')),
 aberta_em timestamptz not null default now(),
 inicio_em timestamptz, concluida_em timestamptz,
 maquina_parada boolean,
 unique(empresa_id,numero), unique(empresa_id,id),
 foreign key(empresa_id,setor_id) references public.setores(empresa_id,id),
 foreign key(empresa_id,equipamento_id) references public.equipamentos(empresa_id,id),
 foreign key(empresa_id,solicitante_id) references public.colaboradores(empresa_id,id),
 foreign key(empresa_id,tecnico_id) references public.colaboradores(empresa_id,id),
 foreign key(empresa_id,mensagem_abertura_id) references public.mensagens(empresa_id,id),
 foreign key(empresa_id,mensagem_baixa_id) references public.mensagens(empresa_id,id),
 check(status <> 'Concluída' or (concluida_em is not null and atividade is not null)),
 check(concluida_em is null or concluida_em >= aberta_em)
);
create table public.conferencia (
 id bigint generated always as identity primary key,
 empresa_id bigint not null references public.empresas(id),
 mensagem_id bigint, os_id bigint, motivo text not null,
 resolvida boolean not null default false,
 foreign key(empresa_id,mensagem_id) references public.mensagens(empresa_id,id),
 foreign key(empresa_id,os_id) references public.ordens_servico(empresa_id,id)
);
create table public.historico_os (
 id bigint generated always as identity primary key,
 os_id bigint not null references public.ordens_servico(id),
 evento text not null, detalhes jsonb, criado_em timestamptz not null default now()
);
do $$ declare t text; begin
 foreach t in array array['empresas','setores','equipamentos','colaboradores','grupos','mensagens','ordens_servico','conferencia','historico_os'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on table public.%I from anon, authenticated',t);
 end loop;
end $$;
commit;
select nome from public.empresas order by nome;