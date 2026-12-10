-- Importação da fatura do cartão (PDF lido no navegador). Regras de legacy/Codigo.gs (saveInvoice):
-- importar o mesmo mês de novo substitui a fatura, mantendo categorias corrigidas antes.
-- Novo: o mesmo arquivo (hash SHA-256) não pode ser importado duas vezes.

create function salvar_fatura(p_mes competencia, p_vencimento date, p_fechamento date,
  p_total bigint, p_hash text, p_itens jsonb)
returns table (itens int, substituida boolean)
language plpgsql security invoker set search_path = public as $$
declare
  v_mes text;
  v_n int;
  v_cats jsonb;
  v_subst boolean;
begin
  if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then raise exception 'Arquivo inválido.'; end if;
  select f.mes into v_mes from fatura f where f.arquivo_hash = p_hash;
  if found then raise exception 'Este PDF já foi importado (fatura %).', v_mes; end if;
  if p_vencimento is null or p_fechamento is null or p_total is null then
    raise exception 'Fatura sem vencimento, fechamento ou total.';
  end if;
  if jsonb_typeof(p_itens) is distinct from 'array' then raise exception 'Lançamentos inválidos.'; end if;
  v_n := jsonb_array_length(p_itens);
  if v_n < 1 or v_n > 1000 then raise exception 'Fatura sem lançamentos ou com mais de 1000.'; end if;

  -- Categorias corrigidas da importação anterior do mesmo mês.
  select coalesce(jsonb_object_agg(chave, categoria), '{}') into v_cats from (
    select distinct on (chave) fi.data_compra || '|' || fi.descricao || '|' || fi.valor || '|' || fi.cartao_final as chave, fi.categoria
    from fatura_item fi where fi.mes = p_mes
  ) s;

  delete from fatura f where f.mes = p_mes;  -- os itens saem junto (on delete cascade)
  v_subst := found;

  insert into fatura (mes, vencimento, fechamento, total, itens, arquivo_hash)
  values (p_mes, p_vencimento, p_fechamento, p_total, v_n, p_hash);

  insert into fatura_item (mes, data_compra, descricao, categoria, tipo, valor, cartao_final, titular, parcela)
  select p_mes, d.data, d.descricao,
    coalesce(v_cats ->> (d.data || '|' || d.descricao || '|' || d.valor || '|' || d.cartao), d.categoria),
    d.tipo, d.valor, d.cartao, d.titular, d.parcela
  from (
    select (i ->> 'data')::date as data,
      left(btrim(coalesce(i ->> 'descricao', '')), 180) as descricao,
      left(btrim(coalesce(i ->> 'categoria', 'Outros')), 40) as categoria,
      i ->> 'tipo' as tipo,
      (i ->> 'valor')::bigint as valor,
      i ->> 'cartao' as cartao,
      left(btrim(coalesce(i ->> 'titular', '')), 60) as titular,
      nullif(btrim(coalesce(i ->> 'parcela', '')), '') as parcela
    from jsonb_array_elements(p_itens) i
  ) d;

  return query select v_n, v_subst;
end $$;
revoke execute on function salvar_fatura from public, anon;
grant execute on function salvar_fatura to authenticated;

notify pgrst, 'reload schema';
