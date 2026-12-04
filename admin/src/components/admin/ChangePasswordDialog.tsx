import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button, Dialog, Field, Input } from "../ui";
import { useToast } from "./toast";
import { useChangeOwnPassword } from "../../lib/queries";
import { ApiError } from "../../lib/api";

const MIN_LENGTH = 12;

/** เปลี่ยนรหัสของตัวเอง — สำเร็จแล้วออกจากระบบเครื่องอื่นทั้งหมด (เครื่องนี้ยังคงอยู่) */
export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const change = useChangeOwnPassword();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [touched, setTouched] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const tooShort = next.length > 0 && next.length < MIN_LENGTH;
  const mismatch = confirm.length > 0 && confirm !== next;
  const valid = current.length > 0 && next.length >= MIN_LENGTH && next === confirm;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!valid) return;
    setServerError(null);
    change.mutate(
      { current, next },
      {
        onSuccess: () => {
          toast.success(t("auth.changePassword.success"));
          onClose();
        },
        onError: (err) => {
          if (err instanceof ApiError && err.code === "invalid_credentials") {
            setServerError(t("auth.changePassword.wrongCurrent"));
            return;
          }
          setServerError(err instanceof ApiError ? err.message : t("common.unknownError"));
        },
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("auth.changePassword.title")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form="change-own-password" loading={change.isPending} disabled={touched && !valid}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <form id="change-own-password" onSubmit={submit} className="flex flex-col gap-4">
        <Field label={t("auth.changePassword.current")} htmlFor="cp-current" error={touched && !current ? t("auth.changePassword.required") : undefined}>
          <Input id="cp-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </Field>
        <Field
          label={t("auth.changePassword.next")}
          htmlFor="cp-next"
          hint={t("auth.changePassword.minHint", { count: MIN_LENGTH })}
          error={tooShort ? t("auth.changePassword.tooShort", { count: MIN_LENGTH }) : undefined}
        >
          <Input id="cp-next" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        </Field>
        <Field label={t("auth.changePassword.confirm")} htmlFor="cp-confirm" error={mismatch ? t("auth.changePassword.mismatch") : undefined}>
          <Input id="cp-confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        {serverError && (
          <p role="alert" className="text-sm text-danger">
            {serverError}
          </p>
        )}
      </form>
    </Dialog>
  );
}
