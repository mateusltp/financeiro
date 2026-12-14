-- Parte das despesas que vem das compras divididas no cartão da Nathalia (metade do total, como crédito).
-- Separada do resto porque volta inteira na semana em que entra no app (ela já pagou a compra cheia na
-- fatura), enquanto as outras mudanças (luz, aluguel, compras conjuntas) se espalham nas semanas que faltam.
-- Nula nos registros antigos: sem ela, a mudança seguinte é tratada toda como "outras".
alter table despesas_historico add column credito_cartao bigint;
