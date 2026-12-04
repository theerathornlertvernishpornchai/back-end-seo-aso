import { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Sidebar, useSidebarCollapsed } from "./Sidebar";
import { Topbar } from "./Topbar";
import { useHasApiKey, useMe } from "../../lib/queries";
import { Skeleton } from "../ui";
import { ErrorState } from "./states";

/** App shell (สเปก §3): sidebar ซ้าย + topbar sticky + content max-w 1440 */
export function AdminLayout() {
  const { t } = useTranslation();
  const location = useLocation();
  const [collapsed, setCollapsed] = useSidebarCollapsed();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const me = useMe();
  const hasKey = useHasApiKey();
  const qc = useQueryClient();

  // session หมดอายุระหว่างใช้งาน → ล้างสถานะผู้ใช้ ให้ gate ด้านล่างพาไปหน้า login
  useEffect(() => {
    const onUnauthorized = () => qc.setQueryData(["me"], null);
    window.addEventListener("admin:unauthorized", onUnauthorized);
    return () => window.removeEventListener("admin:unauthorized", onUnauthorized);
  }, [qc]);

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawerOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [drawerOpen]);

  // ยังไม่ login และไม่มี API key → ไปหน้า login (ยอมให้ API key ใช้ได้เหมือนเดิม)
  if (!hasKey && me.isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <Skeleton className="h-10 w-48" />
      </div>
    );
  }
  if (!hasKey && me.isError) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <ErrorState error={me.error} onRetry={() => void me.refetch()} />
      </div>
    );
  }
  if (!hasKey && !me.data) {
    return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />;
  }

  return (
    <div className="grid min-h-screen grid-cols-1 bg-bg lg:grid-cols-[auto_minmax(0,1fr)]">
      <a
        href="#main-content"
        className="sr-only z-[80] rounded-md bg-surface px-4 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        {t("app.skipToContent")}
      </a>

      <div className="hidden lg:block">
        <Sidebar collapsed={collapsed} onToggleCollapsed={() => setCollapsed((c) => !c)} />
      </div>

      {drawerOpen && (
        <div className="fixed inset-0 z-[45] lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setDrawerOpen(false)} aria-hidden />
          <div className="absolute top-0 left-0 h-full transition-transform duration-200">
            <Sidebar mobile collapsed={false} onToggleCollapsed={() => undefined} onClose={() => setDrawerOpen(false)} />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-col">
        <Topbar onOpenMenu={() => setDrawerOpen(true)} />
        <main id="main-content" className="mx-auto w-full max-w-[1440px] flex-1 p-4 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
