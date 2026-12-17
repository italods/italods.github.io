-- =====================================================================
-- Sistema Veneza — Coletor de código de barras (rode DEPOIS do schema.sql e do produtos.sql)
-- Cole no SQL Editor e clique em "Run". Pode rodar de novo: não apaga dados.
--   coletas           → cada coleta enviada pelo celular (nome, para quê, itens com código de barras e quantidade)
--   coletor_pendentes → código que não está no cadastro: quantidade + foto para o Italo lançar no Diamante
--   pasta "coletor-fotos" (privada) → as fotos dos pendentes, reduzidas no celular (~60 KB); apagadas ao resolver
-- A coleta é feita no celular (guardada nele até enviar). O id vem do aparelho: reenviar não duplica.
--
-- Arquivo para o Diamante na pasta do Drive (dez/2026): o celular manda a coleta já com o TXT pronto
-- (arquivo_nome + arquivo_texto, formato do coletor do Diamante) e drive_pedido = true. O Google Apps Script
-- da loja (supabase/apps-script/coletor.gs, no mesmo projeto dos cupons) chama a cada minuto
-- coletor_drive_pendentes(senha), grava cada arquivo na pasta "Coletor Veneza" do Drive e confirma com
-- coletor_drive_feito(senha, id, id do arquivo no Drive). A senha é a mesma do cupons-drive (segredos_internos,
-- rode o cupons-drive.sql antes); sem ela as funções recusam. São as únicas coisas daqui que o anon pode chamar.
-- =====================================================================

create table if not exists public.coletas (
  id           uuid primary key,
  nome         text not null check (length(nome) between 1 and 80),
  tipo         text not null default 'balanco' check (tipo in ('balanco', 'nota', 'pedido', 'etiquetas')),
  itens        jsonb not null default '[]'::jsonb check (jsonb_typeof(itens) = 'array'),
  produtos     integer not null default 0,
  unidades     numeric not null default 0,
  criada_em    timestamptz not null,
  enviada_em   timestamptz not null default now(),
  enviada_por  text not null default public.email_atual(),
  drive_em     timestamptz,                         -- quando o arquivo foi para a pasta do Drive
  drive_pedido boolean not null default false       -- "Enviar para o computador" tocado: o script do Drive leva
);
create index if not exists coletas_enviada on public.coletas (enviada_em desc);
alter table public.coletas add column if not exists arquivo_nome text
  check (arquivo_nome is null or arquivo_nome ~ '^[a-z0-9-]{1,40}-[0-9]{8}_[0-9]{6}\.txt$');
alter table public.coletas add column if not exists arquivo_texto text
  check (arquivo_texto is null or (length(arquivo_texto) <= 2000000 and arquivo_texto ~ '^([0-9]{1,20};[0-9]+,[0-9]{4}\r\n)*$'));
alter table public.coletas add column if not exists drive_arquivo text
  check (drive_arquivo is null or drive_arquivo ~ '^[A-Za-z0-9_-]{10,100}$');
create index if not exists coletas_drive_fila on public.coletas (enviada_em) where drive_pedido and drive_em is null;

create table if not exists public.coletor_pendentes (
  id           uuid primary key,
  coleta_id    uuid references public.coletas(id) on delete set null,
  coleta_nome  text not null default '' check (length(coleta_nome) <= 80),
  ean          text not null check (ean ~ '^[0-9]{1,20}$'),
  quantidade   numeric not null check (quantidade > 0 and quantidade < 100000),
  foto         text check (foto is null or foto ~ '^pendentes/[0-9a-f-]{36}\.jpg$'),
  observacao   text not null default '' check (length(observacao) <= 200),
  criado_em    timestamptz not null default now(),
  criado_por   text not null default public.email_atual(),
  resolvido_em timestamptz,
  resolvido_por text
);
create index if not exists coletor_pendentes_abertos on public.coletor_pendentes (criado_em desc) where resolvido_em is null;

alter table public.coletas enable row level security;
alter table public.coletor_pendentes enable row level security;
revoke all on public.coletas, public.coletor_pendentes from anon;
grant select, insert, update, delete on public.coletas, public.coletor_pendentes to authenticated;
drop policy if exists "autorizados podem tudo" on public.coletas;
create policy "autorizados podem tudo" on public.coletas for all to authenticated
  using (public.autorizado()) with check (public.autorizado());
drop policy if exists "autorizados podem tudo" on public.coletor_pendentes;
create policy "autorizados podem tudo" on public.coletor_pendentes for all to authenticated
  using (public.autorizado()) with check (public.autorizado());

-- Pasta privada das fotos dos pendentes (até 1 MB cada; o celular manda ~60 KB)
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'Storage não encontrado: pulando a pasta de fotos';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('coletor-fotos', 'coletor-fotos', false, 1048576, array['image/jpeg'])
  on conflict (id) do update set public = false, file_size_limit = 1048576, allowed_mime_types = array['image/jpeg'];

  drop policy if exists "coletor: autorizados enviam foto" on storage.objects;
  create policy "coletor: autorizados enviam foto" on storage.objects for insert to authenticated
    with check (bucket_id = 'coletor-fotos' and public.autorizado() and name ~ '^pendentes/[0-9a-f-]{36}\.jpg$');
  drop policy if exists "coletor: autorizados veem fotos" on storage.objects;
  create policy "coletor: autorizados veem fotos" on storage.objects for select to authenticated
    using (bucket_id = 'coletor-fotos' and public.autorizado());
  drop policy if exists "coletor: autorizados apagam fotos" on storage.objects;
  create policy "coletor: autorizados apagam fotos" on storage.objects for delete to authenticated
    using (bucket_id = 'coletor-fotos' and public.autorizado());
end $$;

-- ---------------------------------------------------------------------
-- Ida do arquivo para o Drive (chamado pelo Apps Script da loja com a senha)
-- ---------------------------------------------------------------------
create or replace function public.coletor_drive_senha_ok(senha text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if senha is null or length(senha) < 32 or to_regclass('public.segredos_internos') is null then return false; end if;
  return exists (select 1 from public.segredos_internos where nome = 'cupons_drive_cron' and valor = senha);
end;
$$;
revoke all on function public.coletor_drive_senha_ok(text) from public, anon, authenticated;

-- Até 10 arquivos esperando, os mais antigos primeiro: [{id, arquivo, texto}]
create or replace function public.coletor_drive_pendentes(senha text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if to_regclass('public.segredos_internos') is null then
    raise exception 'Falta rodar o cupons-drive.sql (senha do script)';
  end if;
  if not public.coletor_drive_senha_ok(senha) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'arquivo', c.arquivo_nome, 'texto', c.arquivo_texto) order by c.enviada_em)
    from (select id, arquivo_nome, arquivo_texto, enviada_em from public.coletas
          where drive_pedido and drive_em is null and arquivo_nome is not null and arquivo_texto is not null
          order by enviada_em limit 10) c), '[]'::jsonb);
end;
$$;

-- O script confirma que o arquivo está no Drive
create or replace function public.coletor_drive_feito(senha text, coleta uuid, arquivo_drive text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if to_regclass('public.segredos_internos') is null then
    raise exception 'Falta rodar o cupons-drive.sql (senha do script)';
  end if;
  if not public.coletor_drive_senha_ok(senha) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  update public.coletas set drive_em = now(), drive_arquivo = arquivo_drive
   where id = coleta and drive_pedido and drive_em is null;
  return found;
end;
$$;

revoke all on function public.coletor_drive_pendentes(text) from public;
revoke all on function public.coletor_drive_feito(text, uuid, text) from public;
grant execute on function public.coletor_drive_pendentes(text) to anon, authenticated;
grant execute on function public.coletor_drive_feito(text, uuid, text) to anon, authenticated;
