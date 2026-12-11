-- =====================================================================
-- Sistema Veneza — banco de dados (Supabase / Postgres)
-- Cole este arquivo inteiro no SQL Editor do Supabase e clique em "Run".
-- Pode rodar de novo sem problema: ele não apaga dados.
-- Todos os valores em dinheiro são CENTAVOS inteiros (bigint).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Quem pode usar o sistema
-- ---------------------------------------------------------------------
create table if not exists public.usuarios_autorizados (
  email     text primary key,
  nome      text,
  criado_em timestamptz not null default now(),
  constraint email_minusculo check (email = lower(email))
);

-- E-mail do usuário logado (vem do token do Supabase Auth)
create or replace function public.email_atual()
returns text
language sql stable
set search_path = public
as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

-- true se o usuário logado está na lista de autorizados
create or replace function public.autorizado()
returns boolean
language sql stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.usuarios_autorizados u
    where u.email = public.email_atual()
  )
$$;

revoke all on function public.autorizado() from public, anon;
grant execute on function public.autorizado() to authenticated;

-- ---------------------------------------------------------------------
-- 2. Conferências de caixa (abertura e fechamento)
-- ---------------------------------------------------------------------
create table if not exists public.conferencias (
  id                             uuid primary key default gen_random_uuid(),
  tipo                           text not null check (tipo in ('abertura', 'fechamento')),
  caixa                          text not null check (length(caixa) between 1 and 40),
  operador                       text not null default '' check (length(operador) <= 80),
  data                           date not null,
  hora                           time not null,
  -- quantidade por valor, em centavos: {"200": 25, "5000": 9, "25": 37}
  contagem                       jsonb not null default '{}'::jsonb,
  -- calculados pelo banco a partir da contagem (ver gatilho abaixo)
  total_cedulas_centavos         bigint not null default 0,
  total_moedas_centavos          bigint not null default 0,
  total_centavos                 bigint not null default 0,
  -- só no fechamento: valores digitados do sistema Diamante
  fundo_centavos                 bigint check (fundo_centavos >= 0),
  vendas_dinheiro_centavos       bigint check (vendas_dinheiro_centavos >= 0),
  recebimentos_dinheiro_centavos bigint check (recebimentos_dinheiro_centavos >= 0),
  pix_centavos                   bigint check (pix_centavos >= 0),
  debito_centavos                bigint check (debito_centavos >= 0),
  credito_centavos               bigint check (credito_centavos >= 0),
  carteira_centavos              bigint check (carteira_centavos >= 0),
  troco_amanha_centavos          bigint check (troco_amanha_centavos >= 0),
  -- calculados pelo banco (somam as sangrias/suprimentos do dia e caixa)
  sangrias_centavos              bigint,
  suprimentos_centavos           bigint,
  esperado_centavos              bigint,
  diferenca_centavos             bigint,
  observacao                     text not null default '' check (length(observacao) <= 2000),
  criado_por                     text not null default public.email_atual(),
  criado_em                      timestamptz not null default now(),
  editado_por                    text,
  editado_em                     timestamptz
);

-- Conferência 2.0 (nov/2026): cupom "Fechamento de turno" do Diamante, lido do PDF ou digitado.
-- Quando existe, o banco tira dele o fundo, as vendas/recebimentos em dinheiro e as SANGRIAS.
alter table public.conferencias add column if not exists cupom jsonb;
-- Soma das sangrias lançadas no sistema (para comparar com as do cupom)
alter table public.conferencias add column if not exists sangrias_lancadas_centavos bigint;
-- Fechamento salvo só com a contagem, esperando o cupom (nov/2026): sem esperado nem diferença
-- até o cupom chegar (pela aba Importar ou editando o fechamento). Com cupom, deixa de ser pendente.
alter table public.conferencias add column if not exists pendente boolean not null default false;
-- Troco separado no fechamento para a próxima abertura (nov/2026): quantidade por valor, como a contagem.
-- Não pode ter mais de cada cédula/moeda do que foi contado. Valor do troco de cada caixa: configuracoes.troco_caixas.
alter table public.conferencias add column if not exists troco_separado jsonb;

create index if not exists conferencias_data_caixa_idx on public.conferencias (data desc, caixa);
create index if not exists conferencias_fechamento_idx on public.conferencias (caixa, data) where tipo = 'fechamento';

-- ---------------------------------------------------------------------
-- 3. Sangrias (retiradas) e suprimentos (reforço de troco)
-- ---------------------------------------------------------------------
create table if not exists public.movimentos (
  id             uuid primary key default gen_random_uuid(),
  tipo           text not null check (tipo in ('sangria', 'suprimento')),
  caixa          text not null check (length(caixa) between 1 and 40),
  data           date not null,
  hora           time not null,
  valor_centavos bigint not null check (valor_centavos > 0),
  motivo         text not null default '' check (length(motivo) <= 300),
  responsavel    text not null default '' check (length(responsavel) <= 80),
  criado_por     text not null default public.email_atual(),
  criado_em      timestamptz not null default now(),
  editado_por    text,
  editado_em     timestamptz
);

create index if not exists movimentos_data_caixa_idx on public.movimentos (data desc, caixa);

-- ---------------------------------------------------------------------
-- 4. Gatilhos: o banco confere as contas e marca quem criou/editou
-- ---------------------------------------------------------------------

-- Nome do cliente abreviado: "MARIA APARECIDA DE CARVALHO" -> "MARIA A." (igual ao diamante.js)
create or replace function public.abreviar_nome(t text)
returns text
language plpgsql immutable
set search_path = public
as $$
declare
  a text[];
  i int;
begin
  a := regexp_split_to_array(btrim(regexp_replace(regexp_replace(upper(coalesce(t, '')), '\(.*?\)', ' ', 'g'),
         '[^[:alnum:][:space:]-]', ' ', 'g')), '\s+');
  if a is null or array_length(a, 1) is null or a[1] = '' then
    return '';
  end if;
  for i in 2 .. array_length(a, 1) loop
    if a[i] not in ('DA', 'DE', 'DI', 'DO', 'DU', 'DAS', 'DOS', 'E') then
      return left(a[1], 20) || ' ' || left(a[i], 1) || '.';
    end if;
  end loop;
  return left(a[1], 20);
end;
$$;

-- Valor em centavos dentro do cupom: número inteiro (null vira 0)
create or replace function public.cupom_centavos(v jsonb, nome text, pode_negativo boolean default false)
returns bigint
language plpgsql immutable
set search_path = public
as $$
declare r bigint;
begin
  if v is null or v = 'null'::jsonb then return 0; end if;
  if jsonb_typeof(v) <> 'number' or (v #>> '{}') !~ '^-?[0-9]{1,13}$' then
    raise exception 'cupom inválido: % não é um valor em centavos', nome;
  end if;
  r := (v #>> '{}')::bigint;
  if r < 0 and not pode_negativo then
    raise exception 'cupom inválido: % negativo', nome;
  end if;
  return r;
end;
$$;

-- Confere o cupom e guarda só os campos conhecidos (nome do cliente sempre abreviado)
create or replace function public.cupom_normalizar(p jsonb)
returns jsonb
language plpgsql immutable
set search_path = public
as $$
declare
  formas jsonb := '{}'::jsonb;
  f text;
  receb jsonb := '[]'::jsonb;
  sang jsonb := '[]'::jsonb;
  x jsonb;
  t text;
begin
  if p is null or p = 'null'::jsonb then return null; end if;
  if jsonb_typeof(p) <> 'object' then raise exception 'cupom inválido'; end if;
  foreach f in array array['dinheiro', 'carteira', 'credito', 'debito', 'pix', 'pix_delivery'] loop
    formas := formas || jsonb_build_object(f, jsonb_build_object(
      'vendas', public.cupom_centavos(p #> array['formas', f, 'vendas'], f || ' vendas'),
      'receb',  public.cupom_centavos(p #> array['formas', f, 'receb'], f || ' recebimentos')));
  end loop;
  if jsonb_typeof(coalesce(p -> 'recebimentos', '[]')) <> 'array'
     or jsonb_array_length(coalesce(p -> 'recebimentos', '[]')) > 300 then
    raise exception 'cupom inválido: lista de recebimentos';
  end if;
  for x in select * from jsonb_array_elements(coalesce(p -> 'recebimentos', '[]')) loop
    if coalesce(x ->> 'forma', '') not in ('dinheiro', 'carteira', 'credito', 'debito', 'pix', 'pix_delivery') then
      raise exception 'cupom inválido: forma de recebimento';
    end if;
    receb := receb || jsonb_build_array(jsonb_build_object(
      'forma', x ->> 'forma',
      'valor', public.cupom_centavos(x -> 'valor', 'recebimento'),
      'codigo', left(regexp_replace(coalesce(x ->> 'codigo', ''), '\D', '', 'g'), 10),
      'nome', public.abreviar_nome(x ->> 'nome')));
  end loop;
  if jsonb_typeof(coalesce(p -> 'sangrias', '[]')) <> 'array'
     or jsonb_array_length(coalesce(p -> 'sangrias', '[]')) > 100 then
    raise exception 'cupom inválido: lista de sangrias';
  end if;
  for x in select * from jsonb_array_elements(coalesce(p -> 'sangrias', '[]')) loop
    sang := sang || to_jsonb(public.cupom_centavos(x, 'sangria'));
  end loop;
  t := coalesce(p ->> 'data', '');
  if t <> '' and t !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'cupom inválido: data'; end if;
  return jsonb_build_object(
    'terminal', left(regexp_replace(coalesce(p ->> 'terminal', ''), '\D', '', 'g'), 10),
    'data', t,
    'turno', left(coalesce(p ->> 'turno', ''), 20),
    'operador', left(coalesce(p ->> 'operador', ''), 80),
    'abertura', left(coalesce(p ->> 'abertura', ''), 8),
    'encerramento', left(coalesce(p ->> 'encerramento', ''), 8),
    'origem', case when p ->> 'origem' in ('pdf', 'texto', 'foto') then p ->> 'origem' else 'digitado' end,
    'formas', formas,
    'venda_bruta', public.cupom_centavos(p -> 'venda_bruta', 'venda bruta'),
    'fundo', public.cupom_centavos(p -> 'fundo', 'fundo'),
    'sangria', public.cupom_centavos(p -> 'sangria', 'sangria'),
    'devolucao', public.cupom_centavos(p -> 'devolucao', 'devolução'),
    'recebimento', public.cupom_centavos(p -> 'recebimento', 'recebimento'),
    'total_liquido', public.cupom_centavos(p -> 'total_liquido', 'total líquido', true),
    'cancelamentos', public.cupom_centavos(p -> 'cancelamentos', 'cancelamentos'),
    'desconto', public.cupom_centavos(p -> 'desconto', 'desconto'),
    'acrescimos', public.cupom_centavos(p -> 'acrescimos', 'acréscimos'),
    'recebimentos', receb,
    'sangrias', sang);
end;
$$;

-- Troco separado: só valores conhecidos, quantidades inteiras de 0 até o contado
create or replace function public.troco_normalizar(t jsonb, contagem jsonb)
returns jsonb
language plpgsql immutable
set search_path = public
as $$
declare
  k text;
  v text;
  r jsonb := '{}'::jsonb;
begin
  if t is null or t = 'null'::jsonb then return null; end if;
  if jsonb_typeof(t) <> 'object' then raise exception 'troco separado inválido'; end if;
  for k, v in select * from jsonb_each_text(t) loop
    if k not in ('5', '10', '25', '50', '100', '200', '500', '1000', '2000', '5000', '10000', '20000') or v !~ '^[0-9]{1,5}$' then
      raise exception 'troco separado inválido';
    end if;
    if v::int > coalesce((contagem ->> k)::int, 0) then
      raise exception 'O troco separado tem mais notas/moedas de % centavos do que foi contado.', k;
    end if;
    if v::int > 0 then r := r || jsonb_build_object(k, v::int); end if;
  end loop;
  return r;
end;
$$;

-- Recalcula totais, esperado e diferença de uma conferência.
-- Esperado = Fundo + Vendas dinheiro + Recebimentos dinheiro + Suprimentos − Sangrias
-- Diferença = Contado − Esperado
create or replace function public.conferencia_calcular()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_ced bigint;
  v_moe bigint;
  v_san bigint;
  v_sup bigint;
  v_dev bigint := 0;
begin
  if jsonb_typeof(new.contagem) <> 'object' then
    raise exception 'contagem inválida';
  end if;

  select
    coalesce(sum(case when k::bigint >= 200 then k::bigint * greatest(v::bigint, 0) end), 0),
    coalesce(sum(case when k::bigint <  200 then k::bigint * greatest(v::bigint, 0) end), 0)
  into v_ced, v_moe
  from jsonb_each_text(new.contagem) as t(k, v);

  new.total_cedulas_centavos := v_ced;
  new.total_moedas_centavos  := v_moe;
  new.total_centavos         := v_ced + v_moe;

  if new.tipo = 'fechamento' then
    select
      coalesce(sum(valor_centavos) filter (where tipo = 'sangria'), 0),
      coalesce(sum(valor_centavos) filter (where tipo = 'suprimento'), 0)
    into v_san, v_sup
    from public.movimentos m
    where m.data = new.data and m.caixa = new.caixa;

    new.sangrias_lancadas_centavos := v_san;
    -- Com o cupom do Diamante: fundo, dinheiro, outras formas e SANGRIAS vêm dele
    if new.cupom is not null and new.cupom <> 'null'::jsonb then
      new.cupom := public.cupom_normalizar(new.cupom);
      if new.cupom ->> 'data' <> '' and (new.cupom ->> 'data')::date <> new.data then
        raise exception 'A data do cupom (%) é diferente da data do fechamento (%).',
          to_char((new.cupom ->> 'data')::date, 'DD/MM/YYYY'), to_char(new.data, 'DD/MM/YYYY');
      end if;
      new.fundo_centavos                 := (new.cupom ->> 'fundo')::bigint;
      new.vendas_dinheiro_centavos       := (new.cupom #>> '{formas,dinheiro,vendas}')::bigint;
      new.recebimentos_dinheiro_centavos := (new.cupom #>> '{formas,dinheiro,receb}')::bigint;
      new.pix_centavos      := (new.cupom #>> '{formas,pix,vendas}')::bigint + (new.cupom #>> '{formas,pix,receb}')::bigint;
      new.debito_centavos   := (new.cupom #>> '{formas,debito,vendas}')::bigint + (new.cupom #>> '{formas,debito,receb}')::bigint;
      new.credito_centavos  := (new.cupom #>> '{formas,credito,vendas}')::bigint + (new.cupom #>> '{formas,credito,receb}')::bigint;
      new.carteira_centavos := (new.cupom #>> '{formas,carteira,vendas}')::bigint;
      v_san := (new.cupom ->> 'sangria')::bigint;
      -- devolução em dinheiro (cupom) também sai da gaveta
      v_dev := coalesce((new.cupom ->> 'devolucao')::bigint, 0);
      new.pendente := false;
    else
      new.cupom := null;
    end if;

    new.troco_separado                 := public.troco_normalizar(new.troco_separado, new.contagem);
    new.pendente                       := coalesce(new.pendente, false);
    new.fundo_centavos                 := coalesce(new.fundo_centavos, 0);
    new.vendas_dinheiro_centavos       := coalesce(new.vendas_dinheiro_centavos, 0);
    new.recebimentos_dinheiro_centavos := coalesce(new.recebimentos_dinheiro_centavos, 0);
    new.sangrias_centavos              := v_san;
    new.suprimentos_centavos           := v_sup;
    if new.pendente then
      -- falta o cupom: ainda não dá para saber o esperado
      new.esperado_centavos  := null;
      new.diferenca_centavos := null;
    else
      new.esperado_centavos := new.fundo_centavos + new.vendas_dinheiro_centavos
                             + new.recebimentos_dinheiro_centavos + v_sup - v_san - v_dev;
      new.diferenca_centavos := new.total_centavos - new.esperado_centavos;
    end if;
  else
    new.pendente                   := false;
    new.troco_separado             := null;
    new.cupom                      := null;
    new.sangrias_lancadas_centavos := null;
    new.sangrias_centavos    := null;
    new.suprimentos_centavos := null;
    new.esperado_centavos    := null;
    new.diferenca_centavos   := null;
  end if;

  return new;
end;
$$;

-- Marca autoria: no INSERT fixa quem criou; no UPDATE feito pelo usuário marca quem editou.
-- (Quando a atualização vem do gatilho de movimentos, pg_trigger_depth() > 1 e não marca.)
create or replace function public.marcar_autoria()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.criado_por  := public.email_atual();
    new.criado_em   := now();
    new.editado_por := null;
    new.editado_em  := null;
  else
    new.criado_por := old.criado_por;
    new.criado_em  := old.criado_em;
    if pg_trigger_depth() = 1 then
      new.editado_por := public.email_atual();
      new.editado_em  := now();
    else
      new.editado_por := old.editado_por;
      new.editado_em  := old.editado_em;
    end if;
  end if;
  return new;
end;
$$;

-- Quando uma sangria/suprimento muda, refaz a conta dos fechamentos daquele dia e caixa
create or replace function public.movimento_recalcular_fechamentos()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op in ('INSERT', 'UPDATE') then
    update public.conferencias c set contagem = c.contagem
    where c.tipo = 'fechamento' and c.data = new.data and c.caixa = new.caixa;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    update public.conferencias c set contagem = c.contagem
    where c.tipo = 'fechamento' and c.data = old.data and c.caixa = old.caixa;
  end if;
  return null;
end;
$$;

-- Caixa aberto não abre de novo: duas aberturas seguidas (no mesmo caixa e dia, pela hora) são recusadas.
-- Fechar sem abertura é permitido (a tela só avisa).
create or replace function public.conferencia_regras()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_ant record;
  v_dep record;
begin
  if new.tipo <> 'abertura' then return new; end if;
  if tg_op = 'UPDATE' and old.tipo = new.tipo and old.caixa = new.caixa and old.data = new.data and old.hora = new.hora then
    return new;
  end if;
  -- duas pessoas abrindo o mesmo caixa ao mesmo tempo: uma espera a outra
  perform pg_advisory_xact_lock(hashtext('conferencia:' || new.caixa || ':' || new.data::text));
  select c.tipo, c.hora into v_ant from public.conferencias c
    where c.caixa = new.caixa and c.data = new.data and c.id <> new.id and c.hora <= new.hora
    order by c.hora desc, c.criado_em desc limit 1;
  if found and v_ant.tipo = 'abertura' then
    raise exception 'Este caixa já está aberto (abertura das %). Feche o caixa antes de abrir de novo.', to_char(v_ant.hora, 'HH24:MI');
  end if;
  select c.tipo, c.hora into v_dep from public.conferencias c
    where c.caixa = new.caixa and c.data = new.data and c.id <> new.id and c.hora > new.hora
    order by c.hora, c.criado_em limit 1;
  if found and v_dep.tipo = 'abertura' then
    raise exception 'Já existe uma abertura às % sem fechamento antes dela. Registre o fechamento primeiro.', to_char(v_dep.hora, 'HH24:MI');
  end if;
  return new;
end;
$$;

drop trigger if exists conferencias_regras on public.conferencias;
create trigger conferencias_regras
  before insert or update on public.conferencias
  for each row execute function public.conferencia_regras();

drop trigger if exists conferencias_autoria on public.conferencias;
create trigger conferencias_autoria
  before insert or update on public.conferencias
  for each row execute function public.marcar_autoria();

drop trigger if exists conferencias_calcular on public.conferencias;
create trigger conferencias_calcular
  before insert or update on public.conferencias
  for each row execute function public.conferencia_calcular();

drop trigger if exists movimentos_autoria on public.movimentos;
create trigger movimentos_autoria
  before insert or update on public.movimentos
  for each row execute function public.marcar_autoria();

drop trigger if exists movimentos_recalcular on public.movimentos;
create trigger movimentos_recalcular
  after insert or update or delete on public.movimentos
  for each row execute function public.movimento_recalcular_fechamentos();

-- ---------------------------------------------------------------------
-- 5. Segurança (RLS): sem login e sem estar autorizado, nada é lido nem gravado
-- ---------------------------------------------------------------------
alter table public.usuarios_autorizados enable row level security;
alter table public.conferencias         enable row level security;
alter table public.movimentos           enable row level security;

-- Visitante sem login não tem nenhum acesso às tabelas
revoke all on public.usuarios_autorizados from anon;
revoke all on public.conferencias         from anon;
revoke all on public.movimentos           from anon;

-- A lista de autorizados só é alterada pelo painel do Supabase (SQL Editor / Table Editor).
-- Pelo site, o usuário autorizado só consegue ver a própria linha.
drop policy if exists "ver o próprio cadastro" on public.usuarios_autorizados;
create policy "ver o próprio cadastro" on public.usuarios_autorizados
  for select to authenticated
  using (email = public.email_atual());
revoke insert, update, delete on public.usuarios_autorizados from authenticated;

drop policy if exists "autorizados podem tudo" on public.conferencias;
create policy "autorizados podem tudo" on public.conferencias
  for all to authenticated
  using (public.autorizado())
  with check (public.autorizado());

drop policy if exists "autorizados podem tudo" on public.movimentos;
create policy "autorizados podem tudo" on public.movimentos
  for all to authenticated
  using (public.autorizado())
  with check (public.autorizado());

-- ---------------------------------------------------------------------
-- 7. Cielo: máquinas, troca no dia e vendas importadas do CSV (Conferência 2.0)
--    O CSV é lido no aparelho; aqui ficam só os campos necessários (sem cartão, sem CPF).
-- ---------------------------------------------------------------------
create table if not exists public.maquinas (
  numero      text primary key check (numero ~ '^[0-9]{1,20}$'),
  apelido     text not null default '' check (length(apelido) <= 40),
  caixa       text check (length(caixa) between 1 and 40),   -- caixa padrão (null = sem caixa)
  ativa       boolean not null default true,
  criado_por  text not null default public.email_atual(),
  criado_em   timestamptz not null default now(),
  editado_por text,
  editado_em  timestamptz
);

-- "Hoje a máquina X ficou no Caixa 2" (dia inteiro ou só num horário)
create table if not exists public.maquina_trocas (
  id          uuid primary key default gen_random_uuid(),
  data        date not null,
  maquina     text not null references public.maquinas (numero) on update cascade,
  caixa       text not null check (length(caixa) between 1 and 40),
  hora_de     time,
  hora_ate    time,
  observacao  text not null default '' check (length(observacao) <= 300),
  criado_por  text not null default public.email_atual(),
  criado_em   timestamptz not null default now(),
  editado_por text,
  editado_em  timestamptz,
  constraint troca_horario check (hora_de is null or hora_ate is null or hora_de <= hora_ate)
);
create index if not exists maquina_trocas_data_idx on public.maquina_trocas (data, maquina);

create table if not exists public.cielo_vendas (
  id             uuid primary key default gen_random_uuid(),
  chave          text not null unique check (length(chave) between 5 and 200),  -- não duplica ao reimportar
  data           date not null,
  hora           time not null,
  forma          text not null check (forma in ('debito', 'credito', 'pix', 'outro')),
  forma_original text not null default '' check (length(forma_original) <= 60),
  parcelas       smallint not null default 1 check (parcelas between 1 and 99),
  bandeira       text not null default '' check (length(bandeira) <= 40),
  valor_centavos bigint not null check (valor_centavos > 0),
  aprovada       boolean not null,
  status         text not null default '' check (length(status) <= 40),
  maquina        text not null check (maquina ~ '^[0-9]{1,20}$'),
  nsu            text not null default '' check (length(nsu) <= 30),
  autorizacao    text not null default '' check (length(autorizacao) <= 20),
  id_pix         text not null default '' check (length(id_pix) <= 60),
  txid           text not null default '' check (length(txid) <= 60),
  pagador        text not null default '' check (length(pagador) <= 30),  -- PIX: nome abreviado
  importado_por  text not null default public.email_atual(),
  importado_em   timestamptz not null default now()
);
create index if not exists cielo_vendas_data_idx on public.cielo_vendas (data, maquina);

-- Nome do pagador sempre abreviado, mesmo que o navegador mande inteiro
create or replace function public.cielo_venda_normalizar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.pagador := left(public.abreviar_nome(new.pagador), 30);
  if tg_op = 'INSERT' then
    new.importado_por := public.email_atual();
    new.importado_em  := now();
  else
    new.importado_por := old.importado_por;
    new.importado_em  := old.importado_em;
  end if;
  return new;
end;
$$;

drop trigger if exists cielo_vendas_normalizar on public.cielo_vendas;
create trigger cielo_vendas_normalizar
  before insert or update on public.cielo_vendas
  for each row execute function public.cielo_venda_normalizar();

drop trigger if exists maquinas_autoria on public.maquinas;
create trigger maquinas_autoria
  before insert or update on public.maquinas
  for each row execute function public.marcar_autoria();

drop trigger if exists maquina_trocas_autoria on public.maquina_trocas;
create trigger maquina_trocas_autoria
  before insert or update on public.maquina_trocas
  for each row execute function public.marcar_autoria();

alter table public.maquinas       enable row level security;
alter table public.maquina_trocas enable row level security;
alter table public.cielo_vendas   enable row level security;
revoke all on public.maquinas, public.maquina_trocas, public.cielo_vendas from anon;

drop policy if exists "autorizados podem tudo" on public.maquinas;
create policy "autorizados podem tudo" on public.maquinas
  for all to authenticated using (public.autorizado()) with check (public.autorizado());
drop policy if exists "autorizados podem tudo" on public.maquina_trocas;
create policy "autorizados podem tudo" on public.maquina_trocas
  for all to authenticated using (public.autorizado()) with check (public.autorizado());
drop policy if exists "autorizados podem tudo" on public.cielo_vendas;
create policy "autorizados podem tudo" on public.cielo_vendas
  for all to authenticated using (public.autorizado()) with check (public.autorizado());

-- ---------------------------------------------------------------------
-- 8. Banco do Brasil: lançamentos de ENTRADA importados do extrato (CSV) e configurações
--    Saídas não são importadas. CPF/CNPJ de clientes não são guardados (só PF/PJ e nome abreviado).
-- ---------------------------------------------------------------------
-- Configurações do sistema que não podem ficar no código público (ex.: cnpj_loja)
create table if not exists public.configuracoes (
  chave       text primary key check (chave ~ '^[a-z_]{1,40}$'),
  valor       text not null default '' check (length(valor) <= 500),
  criado_por  text not null default public.email_atual(),
  criado_em   timestamptz not null default now(),
  editado_por text,
  editado_em  timestamptz
);

create table if not exists public.banco_lancamentos (
  id              uuid primary key default gen_random_uuid(),
  chave           text not null unique check (length(chave) between 5 and 200),  -- não duplica ao reimportar
  data            date not null,              -- data da transação (da descrição)
  hora            time,
  data_lancamento date not null,              -- data em que o BB lançou (pode ser o dia útil seguinte)
  tipo            text not null default '' check (length(tipo) <= 60),
  categoria       text not null check (categoria in ('repasse_cielo', 'pix_maquininha', 'pix_terceiro', 'outro')),
  pagador_tipo    text not null default '' check (pagador_tipo in ('', 'pf', 'pj')),
  pagador         text not null default '' check (length(pagador) <= 30),  -- nome abreviado
  documento       text not null default '' check (documento ~ '^[0-9]{0,30}$'),  -- nº do documento do BB
  valor_centavos  bigint not null check (valor_centavos > 0),
  caixa           text check (length(caixa) between 1 and 40),  -- PIX de cliente atribuído a um caixa
  importado_por   text not null default public.email_atual(),
  importado_em    timestamptz not null default now()
);
create index if not exists banco_lancamentos_data_idx on public.banco_lancamentos (data, categoria);

-- Nome sempre abreviado e autoria da importação
create or replace function public.banco_lancamento_normalizar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.pagador := left(public.abreviar_nome(new.pagador), 30);
  if tg_op = 'INSERT' then
    new.importado_por := public.email_atual();
    new.importado_em  := now();
  else
    new.importado_por := old.importado_por;
    new.importado_em  := old.importado_em;
  end if;
  return new;
end;
$$;

drop trigger if exists banco_lancamentos_normalizar on public.banco_lancamentos;
create trigger banco_lancamentos_normalizar
  before insert or update on public.banco_lancamentos
  for each row execute function public.banco_lancamento_normalizar();

drop trigger if exists configuracoes_autoria on public.configuracoes;
create trigger configuracoes_autoria
  before insert or update on public.configuracoes
  for each row execute function public.marcar_autoria();

alter table public.configuracoes     enable row level security;
alter table public.banco_lancamentos enable row level security;
revoke all on public.configuracoes, public.banco_lancamentos from anon;

drop policy if exists "autorizados podem tudo" on public.configuracoes;
create policy "autorizados podem tudo" on public.configuracoes
  for all to authenticated using (public.autorizado()) with check (public.autorizado());
drop policy if exists "autorizados podem tudo" on public.banco_lancamentos;
create policy "autorizados podem tudo" on public.banco_lancamentos
  for all to authenticated using (public.autorizado()) with check (public.autorizado());

-- ---------------------------------------------------------------------
-- 9. Conciliação de cartões: taxas do contrato da Cielo e recebíveis (pagamentos) importados
--    Taxa em CENTÉSIMOS de ponto percentual (1,23% = 123); na tela sempre "1,23%".
--    Do CSV de recebíveis não ficam número do cartão, banco, agência, conta nem documentos.
-- ---------------------------------------------------------------------
create table if not exists public.cielo_taxas (
  id               uuid primary key default gen_random_uuid(),
  modalidade       text not null check (modalidade in ('debito', 'credito', 'parcelado', 'pix')),
  bandeira         text not null default '*' check (bandeira ~ '^(\*|[a-z]{2,20})$'),   -- "*" = todas
  parcelas         smallint not null default 1 check (parcelas between 1 and 24),
  taxa             integer not null check (taxa between 0 and 9999),
  prazo_dias_uteis smallint not null default 1 check (prazo_dias_uteis between 0 and 60),
  criado_por       text not null default public.email_atual(),
  criado_em        timestamptz not null default now(),
  editado_por      text,
  editado_em       timestamptz,
  constraint cielo_taxas_unica unique (modalidade, bandeira, parcelas),
  constraint cielo_taxas_parcelas check ((modalidade = 'parcelado') = (parcelas > 1))
);

create table if not exists public.cielo_recebiveis (
  id             uuid primary key default gen_random_uuid(),
  chave          text not null unique check (length(chave) between 5 and 250),  -- não duplica ao reimportar
  data_pagamento date not null,
  data_prevista  date,
  data_venda     date,
  hora_venda     time,
  tipo           text not null default '' check (length(tipo) <= 60),
  forma_original text not null default '' check (length(forma_original) <= 60),
  modalidade     text not null check (modalidade in ('debito', 'credito', 'parcelado', 'pix', 'outro')),
  parcela        smallint not null default 0 check (parcela between 0 and 99),
  parcelas       smallint not null default 1 check (parcelas between 1 and 99),
  bandeira       text not null default '' check (length(bandeira) <= 40),
  valor_bruto    bigint not null,           -- negativo em cobranças (aluguel, ajuste)
  taxa           bigint not null default 0, -- positiva = cobrada
  valor_liquido  bigint not null,
  status         text not null default '' check (length(status) <= 40),
  nsu            text not null default '' check (length(nsu) <= 30),
  autorizacao    text not null default '' check (length(autorizacao) <= 20),
  txid           text not null default '' check (length(txid) <= 60),
  maquina        text not null default '' check (maquina ~ '^[0-9]{0,20}$'),
  descricao      text not null default '' check (length(descricao) <= 120),
  importado_por  text not null default public.email_atual(),
  importado_em   timestamptz not null default now()
);
create index if not exists cielo_recebiveis_pagamento_idx on public.cielo_recebiveis (data_pagamento);
create index if not exists cielo_recebiveis_venda_idx on public.cielo_recebiveis (data_venda);

-- Autoria da importação (quem importou e quando; não muda depois)
create or replace function public.importacao_autoria()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.importado_por := public.email_atual();
    new.importado_em  := now();
  else
    new.importado_por := old.importado_por;
    new.importado_em  := old.importado_em;
  end if;
  return new;
end;
$$;

drop trigger if exists cielo_recebiveis_autoria on public.cielo_recebiveis;
create trigger cielo_recebiveis_autoria
  before insert or update on public.cielo_recebiveis
  for each row execute function public.importacao_autoria();

drop trigger if exists cielo_taxas_autoria on public.cielo_taxas;
create trigger cielo_taxas_autoria
  before insert or update on public.cielo_taxas
  for each row execute function public.marcar_autoria();

alter table public.cielo_taxas      enable row level security;
alter table public.cielo_recebiveis enable row level security;
revoke all on public.cielo_taxas, public.cielo_recebiveis from anon;

drop policy if exists "autorizados podem tudo" on public.cielo_taxas;
create policy "autorizados podem tudo" on public.cielo_taxas
  for all to authenticated using (public.autorizado()) with check (public.autorizado());
drop policy if exists "autorizados podem tudo" on public.cielo_recebiveis;
create policy "autorizados podem tudo" on public.cielo_recebiveis
  for all to authenticated using (public.autorizado()) with check (public.autorizado());

-- ---------------------------------------------------------------------
-- 10. Histórico de edições (nov/2026): como o registro estava ANTES de cada edição ou exclusão
--     de uma conferência ou sangria/suprimento. Serve para desfazer. Só o banco grava aqui.
-- ---------------------------------------------------------------------
create table if not exists public.versoes (
  id        bigint generated always as identity primary key,
  tabela    text not null check (tabela in ('conferencias', 'movimentos')),
  registro  uuid not null,
  operacao  text not null check (operacao in ('editado', 'apagado')),
  dados     jsonb not null,
  feito_por text not null default public.email_atual(),
  feito_em  timestamptz not null default now()
);
create index if not exists versoes_registro_idx on public.versoes (registro, feito_em desc);
create index if not exists versoes_feito_em_idx on public.versoes (feito_em desc);

create or replace function public.guardar_versao()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- recálculo feito por outro gatilho (ex.: sangria lançada) não é edição de ninguém
  if pg_trigger_depth() > 1 then return null; end if;
  if tg_op = 'UPDATE' and (to_jsonb(old) - array['editado_por', 'editado_em']) = (to_jsonb(new) - array['editado_por', 'editado_em']) then
    return null;
  end if;
  insert into public.versoes (tabela, registro, operacao, dados)
  values (tg_table_name, old.id, case when tg_op = 'DELETE' then 'apagado' else 'editado' end, to_jsonb(old));
  return null;
end;
$$;
revoke all on function public.guardar_versao() from public, anon, authenticated;

drop trigger if exists conferencias_versao on public.conferencias;
create trigger conferencias_versao
  after update or delete on public.conferencias
  for each row execute function public.guardar_versao();
drop trigger if exists movimentos_versao on public.movimentos;
create trigger movimentos_versao
  after update or delete on public.movimentos
  for each row execute function public.guardar_versao();

alter table public.versoes enable row level security;
revoke all on public.versoes from anon;
revoke insert, update, delete on public.versoes from authenticated;
drop policy if exists "autorizados leem" on public.versoes;
create policy "autorizados leem" on public.versoes
  for select to authenticated using (public.autorizado());

-- ---------------------------------------------------------------------
-- 6. Coloque aqui os e-mails de quem pode usar (troque pelos e-mails reais)
-- ---------------------------------------------------------------------
-- insert into public.usuarios_autorizados (email, nome) values
--   ('italo@exemplo.com', 'Italo'),
--   ('irma@exemplo.com',  'Sócia')
-- on conflict (email) do nothing;
