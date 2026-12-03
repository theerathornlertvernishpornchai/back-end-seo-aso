import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Dialog, Field, Input } from "../ui";
import { getApiKey, setApiKey } from "../../lib/api";

const OPEN_EVENT = "admin:open-api-key";

/** เปิด dialog ตั้ง API key จากที่ไหนก็ได้ (เช่นปุ่มใน NeedApiKey) */
export function requestApiKeyDialog(): void {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

export function useApiKeyDialogEvent(onOpen: () => void) {
  useEffect(() => {
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, [onOpen]);
}

/** ตั้ง admin API key ของแท็บนี้ (sessionStorage) — ใช้ header X-API-Key */
export function ApiKeyDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const [value, setValue] = useState("");

  useEffect(() => {
    if (open) setValue(getApiKey() ?? "");
  }, [open]);

  const save = () => {
    setApiKey(value);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("apiKeyDialog.title")}
      footer={
        <>
          <Button variant="ghost" onClick={() => { setApiKey(null); setValue(""); onClose(); }}>
            {t("apiKeyDialog.clear")}
          </Button>
          <Button variant="primary" onClick={save} disabled={!value.trim()}>
            {t("apiKeyDialog.save")}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) save();
        }}
        className="flex flex-col gap-3"
      >
        <p className="text-sm text-muted">{t("apiKeyDialog.description")}</p>
        <Field label={t("apiKeyDialog.label")} htmlFor="admin-api-key">
          <Input
            id="admin-api-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={t("apiKeyDialog.placeholder")}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </Field>
      </form>
    </Dialog>
  );
}
