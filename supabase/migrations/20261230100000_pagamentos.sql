-- Guia Pagamentos (2026-12-30): o que já foi pago no mês (despesas da guia Mateus + despesas da casa).
-- As contas continuam vindo de mateus_item e casa_despesa; aqui fica só a marcação. Como essas linhas são
-- apagadas e recriadas a cada "Salvar", a marcação é ligada pelo nome da despesa. Só o Mateus lê e grava.
-- Pode rodar de novo sem erro.

create table if not exists pagamento (
  mes        competencia not null,                  -- mês da guia Mateus
  origem     text not null check (origem in ('mateus', 'casa')),
  chave      text not null,                         -- nome da despesa, sem espaços nas pontas e em minúsculas
  valor_pago bigint not null,                       -- centavos, o valor na hora do check
  pago_em    date not null default hoje_sp(),
  primary key (mes, origem, chave)
);

alter table pagamento enable row level security;
drop policy if exists "mateus tudo" on pagamento;
create policy "mateus tudo" on pagamento for all to authenticated using (eh_mateus()) with check (eh_mateus());
revoke all on pagamento from anon;
grant select, insert, update, delete on pagamento to authenticated;

notify pgrst, 'reload schema';
