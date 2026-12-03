import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { EmptyState } from "../components/admin/states";

export function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <EmptyState
      title={t("state.notFound.title")}
      action={
        <Link to="/admin" className="text-sm font-medium text-primary hover:underline">
          {t("state.notFound.back")}
        </Link>
      }
    />
  );
}
