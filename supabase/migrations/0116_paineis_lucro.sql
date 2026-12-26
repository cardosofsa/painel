-- ============================================================
-- 0116 — Tela Lucro: o resultado do fechamento diário, um arquivo por mês.
--
-- Por quê: o fechamento (DRE, custos por dia, Ads, preço mínimo por canal) é calculado fora do
-- Sertão. A tela /lucro só mostra esse resultado; não recalcula nem mistura com `dre_mensal`.
--
--   paineis_lucro   uma linha por conta e mês. `dados` é o JSON gerado por
--                   scripts/painel-lucro/gerar.py, já validado no servidor. Só totais: sem
--                   pedido nem comprador. Importar o mesmo mês de novo substitui.
--
-- Tabela nova: nada existente muda. Idempotente. Termina com NOTIFY.
-- ============================================================

create table if not exists paineis_lucro (
  user_id       uuid not null references auth.users on delete cascade default auth.uid(),
  mes           text not null check (mes ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  dados         jsonb not null check (jsonb_typeof(dados) = 'object' and octet_length(dados::text) <= 1500000),
  gerado_em     timestamptz not null,
  importado_em  timestamptz not null default now(),
  primary key (user_id, mes)
);

alter table paineis_lucro enable row level security;
drop policy if exists "dono_paineis_lucro" on paineis_lucro;
create policy "dono_paineis_lucro" on paineis_lucro for all
  using (auth.uid() = user_id and conta_ativa())
  with check (auth.uid() = user_id and conta_ativa());

NOTIFY pgrst, 'reload schema';
