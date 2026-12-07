-- =====================================================================
-- Sistema Veneza — Inventário rotativo (rode DEPOIS do schema.sql, produtos.sql, vendas.sql e mapa.sql)
-- Cole no SQL Editor e clique em "Run". Pode rodar de novo: não apaga dados.
--   acesso_funcionarios → funcionários que podem entrar (só veem "Minhas contagens"). Criado pelo sistema em Funcionários >
--                         pessoa > "Acesso ao inventário" (função acesso-funcionario): usuário + senha; o e-mail é
--                         interno, <usuario>@func.italods.com.br
--   inventarios         → cada contagem: nome, para quem, prazo, situação
--   inventario_itens    → produtos da contagem: lugar no mapa, estoque do sistema na hora (o funcionário NÃO vê),
--                         custo estimado, quanto contou ou "não achei"
-- O funcionário NÃO está em usuarios_autorizados: não lê nenhuma tabela. Só usa as funções inventario_* abaixo
-- (security definer), que mostram e gravam só as contagens que são dele.
-- =====================================================================

create table if not exists public.acesso_funcionarios (
  email          text primary key check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  nome           text not null check (length(btrim(nome)) between 1 and 60),
  funcionario_id uuid,                               -- rh_funcionarios.id (opcional)
  ativo          boolean not null default true,
  criado_em      timestamptz not null default now()
);
alter table public.acesso_funcionarios add column if not exists usuario text check (usuario is null or usuario ~ '^[a-z0-9][a-z0-9._-]{2,29}$');
alter table public.acesso_funcionarios add column if not exists user_id uuid;
create unique index if not exists acesso_funcionarios_usuario on public.acesso_funcionarios (usuario) where usuario is not null;
create unique index if not exists acesso_funcionarios_funcionario on public.acesso_funcionarios (funcionario_id) where funcionario_id is not null;

create table if not exists public.inventarios (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null check (length(btrim(nome)) between 1 and 80),
  origem        text not null default '' check (length(origem) <= 120),     -- de onde vieram os produtos (texto)
  responsavel   text not null references public.acesso_funcionarios(email) on update cascade,
  prazo         timestamptz,
  situacao      text not null default 'aberta' check (situacao in ('aberta', 'terminada', 'fechada')),
  criado_em     timestamptz not null default now(),
  criado_por    text not null default public.email_atual(),
  terminado_em  timestamptz,
  fechado_em    timestamptz
);
create index if not exists inventarios_responsavel on public.inventarios (responsavel, situacao);

create table if not exists public.inventario_itens (
  inventario_id    uuid not null references public.inventarios(id) on delete cascade,
  codigo           integer not null references public.produtos(codigo) on delete cascade,
  ordem            integer not null default 0,
  local            text,
  modulo           smallint,
  prateleira       smallint,
  estoque_sistema  numeric(14,4),             -- estoque do cadastro quando a contagem foi criada
  estoque_em       timestamptz,
  custo_centavos   bigint,                    -- custo unitário estimado (curva ABC); null = usa o preço
  preco_centavos   bigint,
  contado          numeric(14,4) check (contado is null or (contado >= 0 and contado < 1000000)),
  nao_achou        boolean not null default false,
  contado_em       timestamptz,
  primary key (inventario_id, codigo)
);

alter table public.acesso_funcionarios enable row level security;
alter table public.inventarios enable row level security;
alter table public.inventario_itens enable row level security;
revoke all on public.acesso_funcionarios, public.inventarios, public.inventario_itens from anon;
grant select, insert, update, delete on public.acesso_funcionarios, public.inventarios, public.inventario_itens to authenticated;
drop policy if exists "autorizados podem tudo" on public.acesso_funcionarios;
create policy "autorizados podem tudo" on public.acesso_funcionarios for all to authenticated
  using (public.autorizado()) with check (public.autorizado());
drop policy if exists "autorizados podem tudo" on public.inventarios;
create policy "autorizados podem tudo" on public.inventarios for all to authenticated
  using (public.autorizado()) with check (public.autorizado());
drop policy if exists "autorizados podem tudo" on public.inventario_itens;
create policy "autorizados podem tudo" on public.inventario_itens for all to authenticated
  using (public.autorizado()) with check (public.autorizado());

-- ---------------------------------------------------------------------
-- Montar a lista (Italo). security invoker: respeita o RLS (só autorizados)
-- origem: 'lugar' (p_local, módulos p_mod_de..p_mod_ate), 'curva_a', 'negativo', 'sem_contar' (em uso e não contado há 30 dias)
-- ---------------------------------------------------------------------
create or replace function public.inventario_sugerir(p_origem text, p_local text default null, p_mod_de int default null,
                                                     p_mod_ate int default null, p_limite int default 30)
returns table (codigo integer, descricao text, estoque numeric, local text, modulo smallint, prateleira smallint, vendido bigint)
language sql
stable
security invoker
set search_path = public
as $$
  with mes as (select max(mes) m from public.vendas_mensais),
  lugar as (
    select distinct on (mp.codigo) mp.codigo, mp.local, mp.modulo, mp.prateleira
    from public.mapa_produtos mp
    order by mp.codigo, (mp.local = p_local) desc, mp.modulo nulls last, mp.prateleira nulls last
  ),
  base as (
    select p.codigo, p.descricao, p.estoque, l.local, l.modulo, l.prateleira, coalesce(v.total_centavos, 0)::bigint as vendido, v.classe,
           (select max(i.contado_em) from public.inventario_itens i where i.codigo = p.codigo and (i.contado is not null or i.nao_achou)) as ultima
    from public.produtos p
    left join lugar l on l.codigo = p.codigo
    left join public.vendas_mensais v on v.codigo = p.codigo and v.mes = (select m from mes)
  )
  select b.codigo, b.descricao, b.estoque, b.local, b.modulo, b.prateleira, b.vendido
  from base b
  where case p_origem
    when 'lugar' then b.local = p_local
      and (p_mod_de is null or b.modulo >= p_mod_de) and (p_mod_ate is null or b.modulo <= p_mod_ate)
    when 'curva_a' then b.classe = 'A'
    when 'negativo' then b.estoque < 0
    when 'sem_contar' then (coalesce(b.estoque, 0) <> 0 or b.vendido > 0) and (b.ultima is null or b.ultima < now() - interval '30 days')
    else false end
  order by case when p_origem = 'lugar' then 0 else 1 end,
           case when p_origem = 'lugar' then coalesce(b.modulo, 99) end, case when p_origem = 'lugar' then coalesce(nullif(b.prateleira, 0), 98) end,
           b.vendido desc, b.descricao
  limit least(greatest(coalesce(p_limite, 30), 1), 500);
$$;
revoke all on function public.inventario_sugerir(text, text, int, int, int) from anon, public;
grant execute on function public.inventario_sugerir(text, text, int, int, int) to authenticated;

-- Cria a contagem com os produtos escolhidos (guarda o estoque e o custo de agora). Ordem = ordem do corredor.
create or replace function public.inventario_criar(p_nome text, p_origem text, p_responsavel text, p_prazo timestamptz, p_codigos integer[])
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare v_id uuid;
begin
  if coalesce(array_length(p_codigos, 1), 0) = 0 then raise exception 'Escolha pelo menos um produto.'; end if;
  if array_length(p_codigos, 1) > 500 then raise exception 'No máximo 500 produtos por contagem.'; end if;
  insert into public.inventarios (nome, origem, responsavel, prazo) values (btrim(p_nome), coalesce(p_origem, ''), lower(p_responsavel), p_prazo)
  returning id into v_id;
  insert into public.inventario_itens (inventario_id, codigo, ordem, local, modulo, prateleira, estoque_sistema, estoque_em, custo_centavos, preco_centavos)
  select v_id, p.codigo, row_number() over (order by l.local nulls last, l.modulo nulls last, coalesce(nullif(l.prateleira, 0), 98), p.descricao),
         l.local, l.modulo, l.prateleira, p.estoque, p.estoque_em,
         case when v.lucro_centavos is not null and v.quantidade > 0 then round((v.total_centavos - v.lucro_centavos) / v.quantidade)::bigint end,
         p.preco_centavos
  from public.produtos p
  left join lateral (select mp.local, mp.modulo, mp.prateleira from public.mapa_produtos mp where mp.codigo = p.codigo
                     order by mp.modulo nulls last limit 1) l on true
  left join lateral (select vm.* from public.vendas_mensais vm where vm.codigo = p.codigo order by vm.mes desc limit 1) v on true
  where p.codigo = any(p_codigos);
  return v_id;
end;
$$;
revoke all on function public.inventario_criar(text, text, text, timestamptz, integer[]) from anon, public;
grant execute on function public.inventario_criar(text, text, text, timestamptz, integer[]) to authenticated;

-- ---------------------------------------------------------------------
-- Funcionário: só as contagens dele, sem o estoque do sistema
-- ---------------------------------------------------------------------
create or replace function public.inventario_quem_sou()
returns table (email text, nome text)
language sql
stable
security definer
set search_path = public
as $$
  select a.email, a.nome from public.acesso_funcionarios a where a.email = public.email_atual() and a.ativo;
$$;
revoke all on function public.inventario_quem_sou() from anon, public;
grant execute on function public.inventario_quem_sou() to authenticated;

create or replace function public.inventario_minhas()
returns table (id uuid, nome text, prazo timestamptz, situacao text, criado_em timestamptz, total bigint, contados bigint)
language sql
stable
security definer
set search_path = public
as $$
  select i.id, i.nome, i.prazo, i.situacao, i.criado_em, count(t.codigo),
         count(t.codigo) filter (where t.contado is not null or t.nao_achou)
  from public.inventarios i
  join public.acesso_funcionarios a on a.email = i.responsavel and a.ativo
  left join public.inventario_itens t on t.inventario_id = i.id
  where i.responsavel = public.email_atual() and i.situacao = 'aberta'
  group by i.id
  order by i.prazo nulls last, i.criado_em;
$$;
revoke all on function public.inventario_minhas() from anon, public;
grant execute on function public.inventario_minhas() to authenticated;

create or replace function public.inventario_itens_meus(p_inventario uuid)
returns table (codigo integer, descricao text, ean text, unidade text, ordem integer, local text, modulo smallint, prateleira smallint,
               contado numeric, nao_achou boolean)
language sql
stable
security definer
set search_path = public
as $$
  select t.codigo, p.descricao, p.ean, p.unidade, t.ordem, t.local, t.modulo, t.prateleira, t.contado, t.nao_achou
  from public.inventario_itens t
  join public.inventarios i on i.id = t.inventario_id
  join public.acesso_funcionarios a on a.email = i.responsavel and a.ativo
  join public.produtos p on p.codigo = t.codigo
  where t.inventario_id = p_inventario and i.responsavel = public.email_atual() and i.situacao = 'aberta'
  order by t.ordem;
$$;
revoke all on function public.inventario_itens_meus(uuid) from anon, public;
grant execute on function public.inventario_itens_meus(uuid) to authenticated;

-- Grava a contagem de um produto (p_contado null + p_nao_achou false = apaga o que tinha)
create or replace function public.inventario_contar(p_inventario uuid, p_codigo integer, p_contado numeric, p_nao_achou boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_contado is not null and (p_contado < 0 or p_contado >= 1000000) then raise exception 'Quantidade inválida.'; end if;
  update public.inventario_itens t
     set contado = case when coalesce(p_nao_achou, false) then null else p_contado end,
         nao_achou = coalesce(p_nao_achou, false),
         contado_em = case when p_contado is null and not coalesce(p_nao_achou, false) then null else now() end
    from public.inventarios i
   where i.id = t.inventario_id and t.inventario_id = p_inventario and t.codigo = p_codigo
     and i.situacao = 'aberta'
     and (i.responsavel = public.email_atual() and exists (select 1 from public.acesso_funcionarios a where a.email = i.responsavel and a.ativo)
          or public.autorizado());
  if not found then raise exception 'Esta contagem não está aberta para você.'; end if;
end;
$$;
revoke all on function public.inventario_contar(uuid, integer, numeric, boolean) from anon, public;
grant execute on function public.inventario_contar(uuid, integer, numeric, boolean) to authenticated;

create or replace function public.inventario_terminar(p_inventario uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.inventarios i set situacao = 'terminada', terminado_em = now()
   where i.id = p_inventario and i.situacao = 'aberta'
     and (i.responsavel = public.email_atual() and exists (select 1 from public.acesso_funcionarios a where a.email = i.responsavel and a.ativo)
          or public.autorizado());
  if not found then raise exception 'Esta contagem não está aberta para você.'; end if;
end;
$$;
revoke all on function public.inventario_terminar(uuid) from anon, public;
grant execute on function public.inventario_terminar(uuid) to authenticated;
