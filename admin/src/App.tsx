import { Navigate, Route, Routes } from "react-router-dom";
import { AdminLayout } from "./components/admin/AdminLayout";
import { DashboardPage } from "./pages/DashboardPage";
import { PendingPage } from "./pages/PendingPage";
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

/** 17 หน้าตาม IA (สเปก §4.2) */
export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/admin" replace />} />
      <Route path="/admin" element={<AdminLayout />}>
        <Route index element={<DashboardPage />} />

        <Route path="raw-items" element={<PendingPage pageKey="rawItems" />} />
        <Route path="ingestion" element={<PendingPage pageKey="ingestion" />} />
        <Route path="sources" element={<PendingPage pageKey="sources" />} />
        <Route path="failed" element={<FailedPage />} />

        <Route path="stories/review" element={<StoriesReviewPage />} />
        <Route path="stories" element={<StoriesPage />} />
        <Route path="categories" element={<CategoriesPage />} />
        <Route path="images" element={<PendingPage pageKey="images" />} />

        <Route path="consumers" element={<ConsumersPage />} />
        <Route path="webhooks" element={<WebhooksPage />} />
        <Route path="api-docs" element={<ApiDocsPage />} />

        <Route path="api-keys" element={<ApiKeysPage />} />
        <Route path="settings" element={<PendingPage pageKey="settings" />} />
        <Route path="users" element={<PendingPage pageKey="users" />} />
        <Route path="audit-logs" element={<PendingPage pageKey="auditLogs" />} />
        <Route path="health" element={<HealthPage />} />

        <Route path="*" element={<NotFoundPage />} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
