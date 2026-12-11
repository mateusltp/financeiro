-- Histórico de "Despesas de casa + compras conjuntas" de cada mês da Nathalia.
-- O valor é calculado da planilha de contas de casa (src/lib/nathalia/despesas.ts). Cada vez que a planilha
-- entra no banco (sincronização diária ou upload), o app grava aqui o valor do mês atual e do seguinte,
-- se mudou. O plano semanal usa o histórico para descontar uma mudança só da semana em que ela
-- aconteceu e das que faltam, sem mexer nas semanas que já passaram.
create table despesas_historico (
  id         bigint generated always as identity primary key,
  mes        competencia not null,
  data       date not null,
  valor      bigint not null,
  criado_em  timestamptz not null default now()
);
create index despesas_historico_mes on despesas_historico (mes, id);

alter table despesas_historico enable row level security;
create policy "membros leem" on despesas_historico for select to authenticated using (eh_membro());
-- Grava o Mateus (upload na tela Configurações); a sincronização usa a chave secreta, que passa por cima do RLS.
create policy "mateus grava" on despesas_historico for insert to authenticated with check (eh_mateus());
revoke all on despesas_historico from anon;
