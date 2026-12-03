import { useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";

/** รวม class แบบง่าย (ไม่พึ่ง lib เพิ่ม) */
export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

// ---------- Button ----------

type Variant = "primary" | "secondary" | "ghost" | "danger";

const VARIANT: Record<Variant, string> = {
  primary: "bg-primary text-primary-fg hover:brightness-110 disabled:opacity-50",
  secondary:
    "bg-surface text-text border border-border hover:bg-surface-2 disabled:opacity-50",
  ghost: "text-text hover:bg-surface-2 disabled:opacity-50",
  danger: "bg-danger text-white hover:brightness-110 disabled:opacity-50",
};

export function Button({
  variant = "secondary",
  loading,
  className,
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cx(
        "inline-flex h-10 items-center justify-center gap-2 rounded-md px-4 text-sm font-medium transition-[filter,background-color] duration-150 disabled:cursor-not-allowed",
        VARIANT[variant],
        className,
      )}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

// ---------- Badge (ข้อความ + สี ไม่พึ่งสีอย่างเดียว) ----------

export type Tone = "neutral" | "success" | "warning" | "danger" | "info" | "muted";

const TONE: Record<Tone, string> = {
  neutral: "text-text bg-surface-2",
  success: "text-success bg-[color-mix(in_srgb,var(--success)_12%,transparent)]",
  warning: "text-warning bg-[color-mix(in_srgb,var(--warning)_12%,transparent)]",
  danger: "text-danger bg-[color-mix(in_srgb,var(--danger)_12%,transparent)]",
  info: "text-info bg-[color-mix(in_srgb,var(--info)_12%,transparent)]",
  muted: "text-muted bg-surface-2",
};

export function Badge({ tone = "neutral", icon, children, className }: { tone?: Tone; icon?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap", TONE[tone], className)}>
      {icon}
      {children}
    </span>
  );
}

/** badge บน sidebar: สูง 20px ตัว 12/600, 99+ เมื่อเกิน (สเปก §4.4) */
export function CountPill({ value, tone }: { value: number; tone: "info" | "warning" | "danger" }) {
  if (value <= 0) return null;
  const label = value >= 100 ? "99+" : String(value);
  return (
    <span
      className={cx(
        "ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold tabular-nums text-white",
        tone === "info" && "bg-info",
        tone === "warning" && "bg-warning",
        tone === "danger" && "bg-danger",
      )}
    >
      {label}
    </span>
  );
}

// ---------- Card ----------

export function Card({ children, className, as: Tag = "section" }: { children: ReactNode; className?: string; as?: "section" | "div" | "article" }) {
  return <Tag className={cx("rounded-lg border border-border bg-surface shadow-card", className)}>{children}</Tag>;
}

export function CardHeader({ title, actions, description }: { title: ReactNode; actions?: ReactNode; description?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold leading-7">{title}</h2>
        {description && <p className="text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

// ---------- Form fields ----------

export function Field({ label, htmlFor, hint, error, children }: { label: ReactNode; htmlFor: string; hint?: ReactNode; error?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium text-text">
        {label}
      </label>
      {children}
      {hint && !error && <p className="text-xs text-muted">{hint}</p>}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

const fieldBase =
  "w-full rounded-md border border-border bg-surface px-3 text-sm text-text placeholder:text-muted focus:border-primary disabled:opacity-60";

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={cx(fieldBase, "h-10", className)} />;
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...rest} className={cx(fieldBase, "min-h-24 py-2 leading-6", className)} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...rest} className={cx(fieldBase, "h-10", className)}>
      {children}
    </select>
  );
}

// ---------- Dialog ----------

/**
 * Dialog แบบเบา: Esc และคลิก overlay ปิดได้เฉพาะเมื่อ dismissible (สเปก §6.5 — key reveal ปิดไม่ได้)
 * มี focus ไปที่ element แรกเมื่อเปิด และคืน focus เมื่อปิด
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  dismissible = true,
  width = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  dismissible?: boolean;
  width?: string;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  // เก็บ onClose ใน ref กัน effect รันซ้ำทุกครั้งที่ parent render (จะทำให้ focus กระโดด)
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const first = panelRef.current?.querySelector<HTMLElement>("input,textarea,select,button");
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dismissible) onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      prev?.focus?.();
    };
  }, [open, dismissible]);

  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/40"
        onClick={dismissible ? onClose : undefined}
        aria-hidden
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cx("relative w-full rounded-lg border border-border bg-surface shadow-pop", width)}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h3 id={titleId} className="text-base font-semibold">
            {title}
          </h3>
          {dismissible && (
            <button
              type="button"
              onClick={onClose}
              aria-label="ปิด"
              className="inline-flex size-9 items-center justify-center rounded-md text-muted hover:bg-surface-2"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ---------- Skeleton / Empty / Error ----------

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx("animate-pulse rounded-md bg-surface-2", className)} />;
}
