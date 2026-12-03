import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "./i18n";
import "./index.css";
import App from "./App";
import { ToastProvider } from "./components/admin/toast";

// ธีมเริ่มต้น: อ่านจาก localStorage ก่อน render กันหน้ากระพริบ (สเปก §3)
const savedTheme = localStorage.getItem("admin.theme");
const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
if (savedTheme === "dark" || (!savedTheme && prefersDark)) {
  document.documentElement.classList.add("dark");
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, err) => {
        // ไม่ retry กับ 4xx (รวม 401/403/404) เพื่อไม่ให้ error ค้าง
        const status = (err as { status?: number }).status ?? 0;
        return status === 0 || status >= 500 ? count < 1 : false;
      },
      staleTime: 10_000,
      refetchOnWindowFocus: false,
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
