import { useTranslation } from "react-i18next";
import { PageHeader } from "../components/admin/PageHeader";
import { PendingApi } from "../components/admin/states";
import { Card } from "../components/ui";

/** หน้าที่ยังไม่มี endpoint ใน backend: ใช้ template Data table แต่ยังไม่มีข้อมูล (สเปก §7 empty state) */
export function PendingPage({ pageKey }: { pageKey: string }) {
  const { t } = useTranslation();
  return (
    <>
      <PageHeader title={t(`page.${pageKey}.title`)} description={t(`page.${pageKey}.description`)} />
      <Card>
        <PendingApi message={t(`page.${pageKey}.pending`)} />
      </Card>
    </>
  );
}
