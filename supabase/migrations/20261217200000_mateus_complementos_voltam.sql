-- Guia Mateus: Complementos voltam a entrar na semana e no total, como qualquer outra receita.
-- Desfaz 20261217180000_mateus_complementos.sql: os registros do histórico que tiveram os complementos descontados
-- (complemento_fora = true) recebem o valor de volta, uma vez. Pode rodar de novo sem erro.

alter table mateus_historico add column if not exists complemento_fora boolean;

update mateus_historico h
   set disponivel = h.disponivel + coalesce((select sum(i.valor) from mateus_item i where i.mes = h.mes and i.secao = 'outra'), 0),
       complemento_fora = false
 where h.complemento_fora is true;

alter table mateus_historico alter column complemento_fora set default false;

notify pgrst, 'reload schema';
