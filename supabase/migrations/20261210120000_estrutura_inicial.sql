-- Estrutura inicial do banco do app Financeiro.
-- Dinheiro sempre em centavos inteiros (bigint). Mês sempre como texto 'AAAA-MM'.
-- Rode uma vez no Supabase: SQL Editor > New query > colar > Run.

create domain competencia as text
  check (value ~ '^20\d{2}-(0[1-9]|1[0-2])$');

-- ===== Quem usa o app =====
create table membro (
  email  text primary key check (email = lower(email)),
  nome   text not null,
  papel  text not null check (papel in ('mateus', 'nathalia'))
);

create function eh_membro() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from membro where email = lower(auth.jwt() ->> 'email'));
$$;

create function eh_mateus() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from membro where email = lower(auth.jwt() ->> 'email') and papel = 'mateus');
$$;

-- ===== Dados que vêm da planilha (o upload atualiza; a planilha manda) =====

-- Aba Casa: um bloco por mês.
create table casa_mes (
  mes              competencia primary key,
  renda_mateus     bigint,
  renda_nathalia   bigint,
  custo_total      bigint,          -- linha "Custo total", coluna B
  parte_mateus     bigint,          -- linha "Como deveria ser", coluna C
  parte_nathalia   bigint,          -- linha "Como deveria ser", coluna D
  linha_planilha   int,
  atualizado_em    timestamptz not null default now()
);

-- Aba Casa: despesas do bloco (Aluguel, Cond, Luz, Mercado...), coluna A/B.
create table casa_despesa (
  mes        competencia not null references casa_mes on delete cascade,
  ordem      int not null,
  descricao  text not null,
  valor      bigint not null,
  primary key (mes, ordem)
);

-- Aba Casa: detalhe das compras de mercado do bloco, colunas H/I/J.
create table casa_mercado (
  mes     competencia not null references casa_mes on delete cascade,
  ordem   int not null,
  data    date,
  valor   bigint not null,
  local   text,
  primary key (mes, ordem)
);

-- Aba Casa: consolidado do que a Nathalia paga, colunas L/M (identificado pela posição).
create table casa_consolidado (
  mes       competencia not null references casa_mes on delete cascade,
  posicao   int not null,             -- linha relativa ao cabeçalho do bloco
  chave     text not null check (chave in ('casa', 'cartao', 'extra', 'pix')),
  rotulo    text not null,
  valor     bigint not null,
  primary key (mes, posicao)
);

-- Abas Gastos AAAA: um registro por mês com o total da planilha, para conferência.
create table gastos_casal_mes (
  mes             competencia primary key,
  aba             text not null,
  formato         text not null check (formato in ('secoes', 'antigo')),
  total_planilha  bigint
);

-- Abas Gastos AAAA: itens de cada seção.
--   compras          = compras divididas por 2
--   cartao_mateus    = gastos da Nathalia no cartão do Mateus (ela paga 100%)
--   cartao_nathalia  = gastos no cartão da Nathalia (subtrai-se a metade)
--   extra            = formato antigo (2026): positivo = 100% dela, negativo = já dividido
create table gastos_casal_item (
  mes        competencia not null references gastos_casal_mes on delete cascade,
  secao      text not null check (secao in ('compras', 'cartao_mateus', 'cartao_nathalia', 'extra')),
  ordem      int not null,
  descricao  text not null,
  valor      bigint not null,
  primary key (mes, secao, ordem)
);

-- Aba Resumo da base do app: valores do mês.
create table resumo_mes (
  mes            competencia primary key,
  salario        bigint,
  guardado       bigint,
  fatura_atual   bigint,
  despesas_casa  bigint,
  atualizado_em  timestamptz not null default now()
);

-- ===== Dados que nascem no app (o upload nunca apaga) =====

-- "Adicionar gasto no cartão" e chat Gemini.
create table gasto_cartao (
  id         uuid primary key default gen_random_uuid(),
  mes        competencia not null,
  data       date not null,
  descricao  text not null check (char_length(descricao) between 1 and 80),
  total      bigint not null check (total > 0),
  parcelas   int not null check (parcelas between 1 and 48),
  parcela    bigint not null check (parcela > 0),   -- o que entra nesta fatura
  desconto   text not null check (desconto in ('semana', 'dividir')),
  origem     text not null default 'formulario' check (origem in ('formulario', 'chat', 'legado')),
  criado_em  timestamptz not null default now(),
  criado_por text default lower(auth.jwt() ->> 'email')
);
create index on gasto_cartao (mes);

-- Toda mudança da fatura atual: anterior, novo e diferença.
create table fatura_atual_historico (
  id              bigint generated always as identity primary key,
  mes             competencia not null,
  data            date not null,
  valor_anterior  bigint,
  valor_novo      bigint not null,
  diferenca       bigint generated always as (valor_novo - coalesce(valor_anterior, valor_novo)) stored,
  gasto           bigint not null default 0,   -- parte da diferença que veio de gasto lançado no app
  origem          text not null check (origem in ('planilha', 'manual', 'gasto', 'chat', 'legado')),
  gasto_id        uuid references gasto_cartao on delete set null,
  criado_em       timestamptz not null default now(),
  criado_por      text default lower(auth.jwt() ->> 'email')
);
create index on fatura_atual_historico (mes, id);

-- Faturas importadas do PDF.
create table fatura (
  mes           competencia primary key,     -- mês do vencimento
  vencimento    date not null,
  fechamento    date not null,
  total         bigint not null,
  itens         int not null,
  arquivo_hash  text unique,                 -- impede importar o mesmo PDF duas vezes
  importado_em  timestamptz not null default now()
);

create table fatura_item (
  id            bigint generated always as identity primary key,
  mes           competencia not null references fatura on delete cascade,
  data_compra   date not null,
  descricao     text not null,
  categoria     text not null,
  tipo          text not null check (tipo in ('compra', 'estorno', 'pagamento', 'encargo')),
  valor         bigint not null,
  cartao_final  text not null check (cartao_final ~ '^\d{4}$'),
  titular       text not null,
  parcela       text check (parcela is null or parcela ~ '^\d{1,2}/\d{1,2}$')
);
create index on fatura_item (mes);

-- Registro de cada upload (planilha ou PDF), para auditoria.
create table importacao (
  id          bigint generated always as identity primary key,
  tipo        text not null check (tipo in ('planilha_casa', 'planilha_base', 'fatura_pdf')),
  arquivo     text not null,
  hash        text not null,
  resumo      jsonb not null default '{}',
  criado_em   timestamptz not null default now(),
  criado_por  text default lower(auth.jwt() ->> 'email')
);

-- ===== Segurança (RLS): só membros veem; só o Mateus grava o que vem da planilha =====
alter table membro                 enable row level security;
alter table casa_mes               enable row level security;
alter table casa_despesa           enable row level security;
alter table casa_mercado           enable row level security;
alter table casa_consolidado       enable row level security;
alter table gastos_casal_mes       enable row level security;
alter table gastos_casal_item      enable row level security;
alter table resumo_mes             enable row level security;
alter table gasto_cartao           enable row level security;
alter table fatura_atual_historico enable row level security;
alter table fatura                 enable row level security;
alter table fatura_item            enable row level security;
alter table importacao             enable row level security;

create policy "membros leem" on membro for select to authenticated using (eh_membro());

do $$
declare t text;
begin
  -- Leitura para os dois.
  foreach t in array array['casa_mes','casa_despesa','casa_mercado','casa_consolidado',
    'gastos_casal_mes','gastos_casal_item','resumo_mes','gasto_cartao',
    'fatura_atual_historico','fatura','fatura_item','importacao'] loop
    execute format('create policy "membros leem" on %I for select to authenticated using (eh_membro())', t);
  end loop;
  -- Escrita só do Mateus (dados da planilha e uploads).
  foreach t in array array['casa_mes','casa_despesa','casa_mercado','casa_consolidado',
    'gastos_casal_mes','gastos_casal_item','importacao'] loop
    execute format('create policy "mateus grava" on %I for all to authenticated using (eh_mateus()) with check (eh_mateus())', t);
  end loop;
  -- Escrita dos dois (o que nasce no app).
  foreach t in array array['gasto_cartao','fatura_atual_historico','fatura','fatura_item'] loop
    execute format('create policy "membros gravam" on %I for all to authenticated using (eh_membro()) with check (eh_membro())', t);
  end loop;
end $$;

-- Resumo: o Mateus cria e apaga meses; os dois atualizam (a Nathalia mexe na fatura atual).
create policy "mateus cria" on resumo_mes for insert to authenticated with check (eh_mateus());
create policy "mateus apaga" on resumo_mes for delete to authenticated using (eh_mateus());
create policy "membros atualizam" on resumo_mes for update to authenticated using (eh_membro()) with check (eh_membro());

-- Ninguém sem login acessa nada.
revoke all on all tables in schema public from anon;

-- ===== Membros =====
insert into membro (email, nome, papel) values
  ('mateusltp@gmail.com', 'Mateus', 'mateus');
-- Troque pelo e-mail da Nathalia e rode também esta linha:
-- insert into membro (email, nome, papel) values ('EMAIL-DA-NATHALIA', 'Nathalia', 'nathalia');
