-- Guia Mateus: Complementos (antes "Outras receitas") não entram mais na semana nem no total: são gastos no cartão do
-- Mateus que outra pessoa devolveu por Pix. Os registros do histórico feitos antes disso incluíam os complementos do mês
-- no "disponível"; aqui eles são descontados uma vez (a coluna complemento_fora marca o que já foi acertado).
-- Pode rodar de novo sem erro.

alter table mateus_historico add column if not exists complemento_fora boolean;

update mateus_historico h
   set disponivel = h.disponivel - coalesce((select sum(i.valor) from mateus_item i where i.mes = h.mes and i.secao = 'outra'), 0),
       complemento_fora = true
 where h.complemento_fora is null;

-- Registros novos já nascem sem os complementos.
alter table mateus_historico alter column complemento_fora set default true;

notify pgrst, 'reload schema';
