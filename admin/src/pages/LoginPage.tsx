import { useEffect, useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { KeyRound, LogIn } from "lucide-react";
import { Button, Card, Field, Input } from "../components/ui";
import { ApiKeyDialog } from "../components/admin/ApiKeyDialog";
import { login } from "../lib/auth";
import { ApiError } from "../lib/api";
import { useHasApiKey, useMe } from "../lib/queries";

/** หน้า login แอดมิน (อีเมล + รหัสผ่าน) — ยังเก็บทางเลือก API key ไว้ตามที่ตกลง */
export function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const me = useMe();
  const hasKey = useHasApiKey();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [keyDialog, setKeyDialog] = useState(false);

  const from = (location.state as { from?: string } | null)?.from ?? "/admin";

  // ตั้ง API key แล้ว (จาก dialog ในหน้านี้) ให้เข้าหน้าแอดมินเลย
  useEffect(() => {
    if (hasKey) navigate(from, { replace: true });
  }, [hasKey, from, navigate]);

  if (me.data) return <Navigate to={from} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setSubmitting(true);
    setError(null);
    try {
      const user = await login(email, password);
      qc.setQueryData(["me"], user);
      navigate(from, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === "invalid_credentials") setError(t("auth.login.invalid"));
      else if (err instanceof ApiError && err.status === 429) setError(err.message);
      else if (err instanceof ApiError && err.status === 0) setError(t("auth.login.network"));
      else setError(t("common.unknownError"));
      setPassword("");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg p-4">
      <Card as="div" className="w-full max-w-sm p-6">
        <h1 className="text-lg font-semibold">{t("auth.login.title")}</h1>
        <p className="mt-1 text-sm text-muted">{t("auth.login.description")}</p>

        <form onSubmit={submit} className="mt-5 flex flex-col gap-4" noValidate>
          <Field label={t("auth.login.email")} htmlFor="login-email">
            <Input
              id="login-email"
              type="email"
              autoComplete="username"
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label={t("auth.login.password")} htmlFor="login-password">
            <Input
              id="login-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <Button variant="primary" type="submit" loading={submitting} disabled={!email.trim() || !password}>
            <LogIn className="size-4" aria-hidden />
            {t("auth.login.submit")}
          </Button>
        </form>

        <div className="mt-5 border-t border-border pt-4">
          <Button variant="ghost" className="w-full" onClick={() => setKeyDialog(true)}>
            <KeyRound className="size-4" aria-hidden />
            {t("auth.login.useApiKey")}
          </Button>
        </div>
      </Card>
      <ApiKeyDialog open={keyDialog} onClose={() => setKeyDialog(false)} />
    </div>
  );
}
