-- =====================================================================
-- Sistema Veneza — Coletor de código de barras (rode DEPOIS do schema.sql e do produtos.sql)
-- Cole no SQL Editor e clique em "Run". Pode rodar de novo: não apaga dados.
--   coletas           → cada coleta enviada pelo celular (nome, para quê, itens com código de barras e quantidade)
--   coletor_pendentes → código que não está no cadastro: quantidade + foto para o Italo lançar no Diamante
--   pasta "coletor-fotos" (privada) → as fotos dos pendentes, reduzidas no celular (~60 KB); apagadas ao resolver
-- A coleta é feita no celular (guardada nele até enviar). O id vem do aparelho: reenviar não duplica.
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
