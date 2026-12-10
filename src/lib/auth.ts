// Só Mateus e Nathalia entram. A lista fica na variável ALLOWED_EMAILS
// (e-mails separados por vírgula), em .env.local e na Vercel.
export function isAllowedEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const allowed = (process.env.ALLOWED_EMAILS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(email.trim().toLowerCase());
}
