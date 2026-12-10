"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const ERRORS: Record<string, string> = {
  "nao-autorizado": "Esta conta Google não tem acesso ao app. Entre com a conta do Mateus ou da Nathalia.",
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
      {error && (
        <p className="notice" data-error="true" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
