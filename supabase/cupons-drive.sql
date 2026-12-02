-- =====================================================================
-- Sistema Veneza — Cupons do Diamante buscados no Google Drive
-- Rodar DEPOIS do schema.sql. Pode rodar de novo sem apagar dados.
--
-- Um Google Apps Script na conta da loja (supabase/apps-script/cupons-drive.gs) manda os PDFs novos
-- da pasta da conferência para a função "cupons-drive" (supabase/functions/cupons-drive), que lê e
-- grava cada cupom no seu fechamento: à noite sozinho e logo depois do botão "Buscar no Drive agora".
-- Aqui fica só o resultado de cada arquivo (o PDF não é guardado).
-- =====================================================================

create table if not exists public.cupons_drive (
  arquivo_id    text primary key check (arquivo_id ~ '^[A-Za-z0-9_-]{10,100}$'),  -- id do arquivo no Drive
  arquivo_nome  text not null default '' check (length(arquivo_nome) <= 200),
  modificado    timestamptz,                    -- data do arquivo no Drive (mudou = lê de novo)
  cupom         jsonb,                          -- cupom lido (normalizado: nomes abreviados)
  caixa         text check (length(caixa) between 1 and 40),
  data          date,
  situacao      text not null check (situacao in
                  ('gravado', 'ja_tinha', 'sem_fechamento', 'conferir', 'erro', 'ignorado')),
  conferencia   uuid references public.conferencias(id) on delete set null,
  mensagem      text not null default '' check (length(mensagem) <= 1000),
  lido_em       timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists cupons_drive_data_idx on public.cupons_drive (data desc);

-- O cupom guardado passa pela mesma limpeza do fechamento (só campos conhecidos, nomes abreviados)
create or replace function public.cupons_drive_normalizar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.cupom is not null and new.cupom <> 'null'::jsonb then
    new.cupom := public.cupom_normalizar(new.cupom);
  else
    new.cupom := null;
  end if;
  new.atualizado_em := now();
  return new;
end;
$$;

drop trigger if exists cupons_drive_normalizar on public.cupons_drive;
create trigger cupons_drive_normalizar
  before insert or update on public.cupons_drive
  for each row execute function public.cupons_drive_normalizar();

-- Só autorizados leem; gravar, só a função (service_role)
alter table public.cupons_drive enable row level security;
revoke all on public.cupons_drive from anon;
revoke insert, update, delete on public.cupons_drive from authenticated;
drop policy if exists "autorizados leem" on public.cupons_drive;
create policy "autorizados leem" on public.cupons_drive
  for select to authenticated using (public.autorizado());

-- Senha que o script do Google manda para a função (gerada aqui, nunca vai para o código)
create table if not exists public.segredos_internos (
  nome  text primary key,
  valor text not null
);
alter table public.segredos_internos enable row level security;
revoke all on public.segredos_internos from anon, authenticated;
insert into public.segredos_internos (nome, valor)
values ('cupons_drive_cron', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (nome) do nothing;
