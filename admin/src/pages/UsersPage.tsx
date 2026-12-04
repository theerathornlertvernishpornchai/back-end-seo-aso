import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { KeyRound, Plus, Power, PowerOff, UserRound } from "lucide-react";
import { PageHeader } from "../components/admin/PageHeader";
import { ConfirmDialog } from "../components/admin/ConfirmDialog";
import { useToast } from "../components/admin/toast";
import { ThaiTime } from "../components/admin/status";
import { EmptyState, ErrorState, NeedApiKey } from "../components/admin/states";
import { Badge, Button, Card, Dialog, Field, Input, Select, Skeleton } from "../components/ui";
import { can } from "../lib/admin/permissions";
import { useCurrentRole } from "../lib/admin/role";
import { useCreateUser, useHasAccess, useMe, useResetUserPassword, useUpdateUser, useUsers } from "../lib/queries";
import { ApiError } from "../lib/api";
import type { AdminUserDto } from "../lib/auth";
import type { Role } from "../lib/admin/nav";

const ROLES: Role[] = ["owner", "admin", "editor", "viewer"];
const MIN_PASSWORD = 12;

export function UsersPage() {
  const { t } = useTranslation();
  const hasAccess = useHasAccess();
  const role = useCurrentRole();
  const me = useMe();
  const users = useUsers();
  const update = useUpdateUser();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<AdminUserDto | null>(null);
  const [toggling, setToggling] = useState<AdminUserDto | null>(null);
  const [toggleError, setToggleError] = useState<string | null>(null);

  const canManage = can(role, "user.manage");
  const selfId = me.data?.id ?? null;

  const changeRole = (u: AdminUserDto, next: Role) => {
    if (next === u.role) return;
    update.mutate(
      { id: u.id, role: next },
      {
        onSuccess: () => toast.success(t("page.users.roleChanged")),
        onError: (err) => toast.error(err instanceof ApiError ? err.message : t("common.unknownError")),
      },
    );
  };

  return (
    <>
      <PageHeader
        title={t("page.users.title")}
        description={t("page.users.description")}
        actions={
          canManage ? (
            <Button variant="primary" onClick={() => setCreating(true)} disabled={!hasAccess}>
              <Plus className="size-4" aria-hidden />
              {t("page.users.add")}
            </Button>
          ) : (
            <Button variant="secondary" disabled title={t("action.requireRole", { role: "owner" })}>
              {t("page.users.add")}
            </Button>
          )
        }
      />
      {!canManage && role && <p className="mb-3 text-sm text-muted">{t("page.users.readOnlyHint")}</p>}
      <Card>
        {!hasAccess ? (
          <NeedApiKey />
        ) : users.isPending ? (
          <div className="flex flex-col gap-2 p-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : users.isError ? (
          <ErrorState error={users.error} onRetry={() => void users.refetch()} />
        ) : users.data.length === 0 ? (
          <EmptyState icon={UserRound} title={t("page.users.empty")} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-left text-xs text-muted">
                <tr>
                  <th className="px-5 py-2.5 font-medium">{t("page.users.columns.user")}</th>
                  <th className="px-5 py-2.5 font-medium">{t("page.users.columns.role")}</th>
                  <th className="px-5 py-2.5 font-medium">{t("page.users.columns.status")}</th>
                  <th className="px-5 py-2.5 font-medium">{t("page.users.columns.lastLogin")}</th>
                  <th className="px-5 py-2.5 text-right font-medium">
                    <span className="sr-only">{t("page.users.columns.actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {users.data.map((u) => {
                  const isSelf = u.id === selfId;
                  return (
                    <tr key={u.id} className="hover:bg-surface-2">
                      <td className="px-5 py-3">
                        <p className="font-medium">
                          {u.name}
                          {isSelf && <span className="ml-2 text-xs text-muted">({t("page.users.you")})</span>}
                        </p>
                        <p className="text-xs text-muted">{u.email}</p>
                        {!u.has_password && <p className="text-xs text-warning">{t("page.users.noPassword")}</p>}
                      </td>
                      <td className="px-5 py-3">
                        <Select
                          aria-label={t("page.users.columns.role")}
                          className="h-8 w-40 text-xs"
                          value={u.role}
                          disabled={!canManage || isSelf || update.isPending}
                          onChange={(e) => changeRole(u, e.target.value as Role)}
                        >
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {t(`auth.roles.${r}`)}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="px-5 py-3">
                        {u.disabled ? (
                          <Badge tone="muted">{t("page.users.status.disabled")}</Badge>
                        ) : (
                          <Badge tone="success">{t("page.users.status.active")}</Badge>
                        )}
                      </td>
                      <td className="px-5 py-3">{u.last_login_at ? <ThaiTime iso={u.last_login_at} /> : <span className="text-muted">{t("page.users.never")}</span>}</td>
                      <td className="px-5 py-3">
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="secondary"
                            className="h-8 px-3 text-xs"
                            disabled={!canManage || isSelf || !u.has_password}
                            title={isSelf ? t("page.users.selfHint") : undefined}
                            onClick={() => setResetting(u)}
                          >
                            <KeyRound className="size-3.5" aria-hidden />
                            {t("page.users.resetPassword")}
                          </Button>
                          <Button
                            variant="secondary"
                            className="h-8 px-3 text-xs"
                            disabled={!canManage || isSelf}
                            title={isSelf ? t("page.users.selfHint") : undefined}
                            onClick={() => {
                              setToggleError(null);
                              setToggling(u);
                            }}
                          >
                            {u.disabled ? <Power className="size-3.5" aria-hidden /> : <PowerOff className="size-3.5" aria-hidden />}
                            {u.disabled ? t("page.users.enable") : t("page.users.disable")}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="border-t border-border px-5 py-2 text-xs text-muted">{t("common.count", { count: users.data.length })}</p>
          </div>
        )}
      </Card>
      {creating && <CreateUserDialog onClose={() => setCreating(false)} />}
      {resetting && <ResetPasswordDialog user={resetting} onClose={() => setResetting(null)} />}
      {toggling && (
        <ConfirmDialog
          open
          title={toggling.disabled ? t("page.users.enableTitle") : t("page.users.disableTitle")}
          body={
            <>
              <p>{toggling.disabled ? t("page.users.enableBody", { name: toggling.name }) : t("page.users.disableBody", { name: toggling.name })}</p>
              {toggleError && (
                <p role="alert" className="mt-2 text-danger">
                  {toggleError}
                </p>
              )}
            </>
          }
          confirmLabel={toggling.disabled ? t("page.users.enable") : t("page.users.disable")}
          danger={!toggling.disabled}
          loading={update.isPending}
          onCancel={() => setToggling(null)}
          onConfirm={() =>
            update.mutate(
              { id: toggling.id, disabled: !toggling.disabled },
              {
                onSuccess: () => {
                  toast.success(t("page.users.toggled"));
                  setToggling(null);
                },
                onError: (err) => setToggleError(err instanceof ApiError ? err.message : t("common.unknownError")),
              },
            )
          }
        />
      )}
    </>
  );
}

function CreateUserDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const create = useCreateUser();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const [password, setPassword] = useState("");
  const [touched, setTouched] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const valid = name.trim().length > 0 && emailOk && password.length >= MIN_PASSWORD;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!valid) return;
    setServerError(null);
    create.mutate(
      { name: name.trim(), email: email.trim(), role, password },
      {
        onSuccess: () => {
          toast.success(t("page.users.created"));
          onClose();
        },
        onError: (err) => {
          if (err instanceof ApiError && err.code === "duplicate_email") setServerError(t("page.users.errors.duplicate"));
          else setServerError(err instanceof ApiError ? err.message : t("common.unknownError"));
        },
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("page.users.createTitle")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form="create-user" loading={create.isPending}>
            {t("action.create")}
          </Button>
        </>
      }
    >
      <form id="create-user" onSubmit={submit} className="flex flex-col gap-4">
        <Field label={t("page.users.fields.name")} htmlFor="u-name" error={touched && !name.trim() ? t("page.users.errors.name") : undefined}>
          <Input id="u-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t("page.users.fields.email")} htmlFor="u-email" error={touched && !emailOk ? t("page.users.errors.email") : undefined}>
          <Input id="u-email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label={t("page.users.fields.role")} htmlFor="u-role">
          <Select id="u-role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {t(`auth.roles.${r}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={t("page.users.fields.password")}
          htmlFor="u-password"
          hint={t("page.users.passwordHint", { count: MIN_PASSWORD })}
          error={touched && password.length < MIN_PASSWORD ? t("page.users.errors.password", { count: MIN_PASSWORD }) : undefined}
        >
          <Input id="u-password" type="text" autoComplete="off" spellCheck={false} value={password} onChange={(e) => setPassword(e.target.value)} />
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

function ResetPasswordDialog({ user, onClose }: { user: AdminUserDto; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const reset = useResetUserPassword();
  const [password, setPassword] = useState("");
  const [touched, setTouched] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const valid = password.length >= MIN_PASSWORD;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!valid) return;
    setServerError(null);
    reset.mutate(
      { id: user.id, password },
      {
        onSuccess: () => {
          toast.success(t("page.users.passwordReset"));
          onClose();
        },
        onError: (err) => setServerError(err instanceof ApiError ? err.message : t("common.unknownError")),
      },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`${t("page.users.resetPassword")} — ${user.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form="reset-user-password" loading={reset.isPending}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <form id="reset-user-password" onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm text-muted">{t("page.users.resetBody")}</p>
        <Field
          label={t("page.users.fields.newPassword")}
          htmlFor="reset-password"
          hint={t("page.users.passwordHint", { count: MIN_PASSWORD })}
          error={touched && !valid ? t("page.users.errors.password", { count: MIN_PASSWORD }) : undefined}
        >
          <Input id="reset-password" type="text" autoComplete="off" spellCheck={false} value={password} onChange={(e) => setPassword(e.target.value)} />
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
