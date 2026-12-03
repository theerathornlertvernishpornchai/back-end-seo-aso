import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { CircleCheck, CircleX, X } from "lucide-react";
import { useTranslation } from "react-i18next";

type ToastTone = "success" | "error";
interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
  /** error อยู่จนกว่าจะปิด (สเปก §7) */
  sticky: boolean;
}

interface ToastApi {
  success: (message: string) => void;
  error: (message: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);
let seq = 0;

/** toast มุมขวาล่าง 4 วินาที, error อยู่จนผู้ใช้ปิด */
export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);

  const push = useCallback(
    (tone: ToastTone, message: string) => {
      const id = ++seq;
      setItems((xs) => [...xs, { id, tone, message, sticky: tone === "error" }]);
      if (tone === "success") setTimeout(() => dismiss(id), 4000);
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      success: (m) => push("success", m),
      error: (m) => push("error", m),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-[70] flex w-80 flex-col gap-2">
        {items.map((it) => {
          const Icon = it.tone === "success" ? CircleCheck : CircleX;
          return (
            <div
              key={it.id}
              role={it.tone === "error" ? "alert" : "status"}
              className="pointer-events-auto flex items-start gap-3 rounded-lg border border-border bg-surface p-3 shadow-pop"
            >
              <Icon className={it.tone === "success" ? "mt-0.5 size-4 text-success" : "mt-0.5 size-4 text-danger"} aria-hidden />
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-medium">{it.tone === "success" ? t("toast.success") : t("toast.error")}</p>
                <p className="text-muted break-words">{it.message}</p>
              </div>
              {it.sticky && (
                <button
                  type="button"
                  onClick={() => dismiss(it.id)}
                  aria-label={t("common.close")}
                  className="text-muted hover:text-text"
                >
                  <X className="size-4" aria-hidden />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside ToastProvider");
  return ctx;
}
