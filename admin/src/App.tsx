import { Navigate, Route, Routes } from "react-router-dom";
import { AdminLayout } from "./components/admin/AdminLayout";
import { DashboardPage } from "./pages/DashboardPage";
import { PendingPage } from "./pages/PendingPage";
import { LoginPage } from "./pages/LoginPage";
import { UsersPage } from "./pages/UsersPage";
import { FailedPage } from "./pages/FailedPage";
import { StoriesReviewPage } from "./pages/StoriesReviewPage";
import { StoriesPage } from "./pages/StoriesPage";
import { CategoriesPage } from "./pages/CategoriesPage";
import { WebhooksPage } from "./pages/WebhooksPage";
import { ConsumersPage } from "./pages/ConsumersPage";
import { ApiKeysPage } from "./pages/ApiKeysPage";
import { ApiDocsPage } from "./pages/ApiDocsPage";
import { HealthPage } from "./pages/HealthPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { RawItemsPage } from "./pages/RawItemsPage";
import { IngestionPage } from "./pages/IngestionPage";
import { SourcesPage } from "./pages/SourcesPage";
import { ImagesPage } from "./pages/ImagesPage";
import { AuditLogsPage } from "./pages/AuditLogsPage";
import { DeployPage } from "./pages/DeployPage";
import { GamesPage } from "./pages/GamesPage";
import { AdsPage } from "./pages/AdsPage";

/** 17 หน้าตาม IA (สเปก §4.2) — หน้าที่ยังไม่มี endpoint (settings) ใช้ PendingPage */
export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/admin" replace />} />
      <Route path="/admin/login" element={<LoginPage />} />
      <Route path="/admin" element={<AdminLayout />}>
        <Route index element={<DashboardPage />} />

        <Route path="raw-items" element={<RawItemsPage />} />
        <Route path="ingestion" element={<IngestionPage />} />
        <Route path="sources" element={<SourcesPage />} />
        <Route path="failed" element={<FailedPage />} />

        <Route path="stories/review" element={<StoriesReviewPage />} />
        <Route path="stories" element={<StoriesPage />} />
        <Route path="categories" element={<CategoriesPage />} />
        <Route path="images" element={<ImagesPage />} />

        <Route path="consumers" element={<ConsumersPage />} />
        <Route path="webhooks" element={<WebhooksPage />} />
        <Route path="api-docs" element={<ApiDocsPage />} />

        <Route path="api-keys" element={<ApiKeysPage />} />
        <Route path="settings" element={<PendingPage pageKey="settings" />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="audit-logs" element={<AuditLogsPage />} />
        <Route path="health" element={<HealthPage />} />
        <Route path="deploy" element={<DeployPage />} />
        <Route path="games" element={<GamesPage />} />
        <Route path="ads" element={<AdsPage />} />

        <Route path="*" element={<NotFoundPage />} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
