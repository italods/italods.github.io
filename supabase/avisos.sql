-- =====================================================================
-- Sistema Veneza — Avisos no celular (notificação do lembrete da noite)
-- Rodar DEPOIS do schema.sql e do cupons-drive.sql. Pode rodar de novo sem apagar dados.
--
-- Cada aparelho que ligou os avisos (Configurações > Avisos no celular) fica em push_inscricoes.
-- Às 21h do Piauí (00:00 UTC) o pg_cron chama a função "avisos" (supabase/functions/avisos), que
-- confere o dia (caixa sem fechamento, fechamento sem cupom, Cielo/extrato atrasados) e, se houver
-- pendência, manda a notificação. As chaves VAPID são criadas pela própria função em segredos_internos.
-- =====================================================================

create table if not exists public.push_inscricoes (
  endpoint     text primary key check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh       text not null check (length(p256dh) between 20 and 200),
  auth         text not null check (length(auth) between 8 and 100),
  aparelho     text not null default '' check (length(aparelho) <= 80),
  email        text not null default public.email_atual(),
  criado_em    timestamptz not null default now(),
  ultimo_envio timestamptz,
  falhas       integer not null default 0
);

alter table public.push_inscricoes enable row level security;
revoke all on public.push_inscricoes from anon;
drop policy if exists "autorizados cuidam das suas" on public.push_inscricoes;
create policy "autorizados cuidam das suas" on public.push_inscricoes
  for all to authenticated
  using (public.autorizado() and email = public.email_atual())
  with check (public.autorizado() and email = public.email_atual());

-- Lembrete todo dia às 21h (horário do Piauí = 00:00 UTC). Usa a mesma senha interna do cupons-drive.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('avisos-noite', '0 0 * * *', $cron$
  select net.http_post(
    url := 'https://ywpdngjtqostisqoehzi.supabase.co/functions/v1/avisos',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron', (select valor from public.segredos_internos where nome = 'cupons_drive_cron')),
    body := '{"acao":"noite"}'::jsonb,
    timeout_milliseconds := 30000
  );
$cron$);
