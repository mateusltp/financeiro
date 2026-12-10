# financeiro

App financeiro do Mateus e da Nathalia. Next.js (App Router) + Supabase, publicado na Vercel.
O app antigo em Google Apps Script está em [`legacy/`](legacy/) como referência do comportamento.

## Rodar localmente

No Command Prompt, a cada terminal novo:

```bat
set PATH=C:\Users\moes\Downloads\node-v26.15.0-win-x64\node-v26.15.0-win-x64;%PATH%
cd C:\Users\moes\workspace\financeiro
npm install
npm run dev
```

Abra http://localhost:3000.

Antes, copie `.env.example` para `.env.local` e preencha os valores (veja abaixo).

## Configuração única

### 1. Supabase
1. Crie um projeto em https://supabase.com (região São Paulo, `sa-east-1`).
2. Em **Project Settings > API**, copie a *Project URL* e a *Publishable key* para o `.env.local`.
3. Em **Authentication > Sign In / Providers > Google**, ative o Google. Ele pede *Client ID* e *Client Secret* (passo 2). Anote a *Callback URL* que ele mostra (`https://SEU-PROJETO.supabase.co/auth/v1/callback`).
4. Em **Authentication > URL Configuration**:
   - *Site URL*: o endereço da Vercel (por enquanto, `http://localhost:3000`).
   - *Redirect URLs*: `http://localhost:3000/auth/callback` e, depois do deploy, `https://SEU-APP.vercel.app/auth/callback`.

### 2. Google Cloud (login com Google)
1. Em https://console.cloud.google.com, crie um projeto (ou use um existente).
2. **APIs e serviços > Tela de consentimento OAuth**: tipo *Externo*; em *Usuários de teste*, adicione os e-mails do Mateus e da Nathalia.
3. **Credenciais > Criar credenciais > ID do cliente OAuth**, tipo *Aplicativo da Web*:
   - *Origens JavaScript autorizadas*: `http://localhost:3000` (e depois o endereço da Vercel).
   - *URIs de redirecionamento autorizados*: a *Callback URL* do Supabase (passo 1.3).
4. Copie o *Client ID* e o *Client Secret* para o provedor Google no Supabase.

### 3. Vercel
1. Em https://vercel.com, *Add New > Project* e importe o repositório `financeiro` do GitHub.
2. Em *Environment Variables*, cadastre as mesmas variáveis do `.env.local`, inclusive `GEMINI_API_KEY` (chat).
3. Depois do primeiro deploy, adicione o endereço da Vercel no Supabase (Site URL e Redirect URLs) e no Google (Origens autorizadas).

## Quem pode entrar
Só os e-mails listados em `ALLOWED_EMAILS`. Qualquer outra conta Google é desconectada logo após o login.
