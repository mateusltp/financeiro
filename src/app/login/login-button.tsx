"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const ERRORS: Record<string, string> = {
  "nao-autorizado": "Esta conta não tem acesso ao app. Entre com a conta do Mateus ou da Nathalia.",
  "senha-invalida": "E-mail ou senha incorretos.",
  "falha-login": "Não foi possível concluir o login. Tente de novo.",
  "sem-codigo": "O Google não devolveu o código de login. Tente de novo.",
};

export function LoginButton() {
  const params = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const error = failure || ERRORS[params.get("erro") ?? ""] || "";

  async function signIn() {
    setBusy(true);
    setFailure("");
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        queryParams: { prompt: "select_account" },
      },
    });
    if (error) {
      setFailure("Não foi possível abrir o login do Google. Tente de novo.");
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="primary" onClick={signIn} disabled={busy}>
        {busy ? "Abrindo o Google..." : "Entrar com Google"}
      </button>
      <form action="/auth/entrar" method="post" className="login-senha">
        <p className="muted">ou entre com e-mail e senha</p>
        <label>
          E-mail
          <input name="email" type="email" autoComplete="username" required />
        </label>
        <label>
          Senha
          <input name="senha" type="password" autoComplete="current-password" required />
        </label>
        <button type="submit">Entrar</button>
      </form>
      {error && (
        <p className="notice" data-error="true" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
