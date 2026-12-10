import { Suspense } from "react";
import { LoginButton } from "./login-button";

export default function LoginPage() {
  return (
    <div className="login">
      <div className="panel">
        <div className="brand">
          <div className="brand-icon" aria-hidden="true">F</div>
          <div>
            Meu financeiro<small>Planejar. Cuidar. Viver.</small>
          </div>
        </div>
        <Suspense>
          <LoginButton />
        </Suspense>
      </div>
    </div>
  );
}
