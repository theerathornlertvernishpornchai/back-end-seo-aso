import { useState } from "react";
import { ExternalLink, Image as ImageIcon, Link2, Plus, Trash2, Upload } from "lucide-react";
import { PageHeader } from "../components/admin/PageHeader";
import { ProtectedImage } from "../components/admin/ProtectedImage";
import { EmptyState, ErrorState, NeedApiKey } from "../components/admin/states";
import { useToast } from "../components/admin/toast";
import { Button, Card, Dialog, Field, Input, Select, Skeleton } from "../components/ui";
import { ApiError } from "../lib/api";
import { can } from "../lib/admin/permissions";
import { useCurrentRole } from "../lib/admin/role";
import {
  useAdBanners,
  useCreateAdBanner,
  useCreatePromoLink,
  useDeleteAdBanner,
  useDeletePromoLink,
  usePromoLinks,
  useUpdateAdBanner,
  useUpdatePromoLink,
  useUploadBannerImage,
  type AdBannerDto,
  type PromoLinkDto,
  type UploadedBannerImageDto,
} from "../lib/ads";
import { useCategories, useHasAccess } from "../lib/queries";

const SLOT_PRESETS = [
  "728x90",
  "300x250",
  "320x100",
  "1200x300",
  "160x600",
  "970x250",
  "popup",
  "floating",
];

function errText(e: unknown): string {
  return e instanceof ApiError ? e.message : e instanceof Error ? e.message : String(e);
}

export function AdsPage() {
  const toast = useToast();
  const hasKey = useHasAccess();
  const role = useCurrentRole();
  const canEdit = can(role, "ads.edit");
  const canDelete = can(role, "ads.delete");

  const [tab, setTab] = useState<"banners" | "links">("banners");
  const bannersQuery = useAdBanners(hasKey);
  const linksQuery = usePromoLinks(hasKey);
  const catsQuery = useCategories();

  const createBanner = useCreateAdBanner();
  const updateBanner = useUpdateAdBanner();
  const deleteBanner = useDeleteAdBanner();
  const uploadImage = useUploadBannerImage();

  const createLink = useCreatePromoLink();
  const updateLink = useUpdatePromoLink();
  const deleteLink = useDeletePromoLink();

  // Banner modal state
  const [bannerModalOpen, setBannerModalOpen] = useState(false);
  const [editingBanner, setEditingBanner] = useState<AdBannerDto | null>(null);
  const [bTitle, setBTitle] = useState("");
  const [bSlot, setBSlot] = useState("728x90");
  const [bTargetUrl, setBTargetUrl] = useState("");
  const [bCategory, setBCategory] = useState("");
  const [bSort, setBSort] = useState("0");
  const [bActive, setBActive] = useState(true);
  const [bUploaded, setBUploaded] = useState<UploadedBannerImageDto | null>(null);

  // Link modal state
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [editingLink, setEditingLink] = useState<PromoLinkDto | null>(null);
  const [lKey, setLKey] = useState("");
  const [lLabel, setLLabel] = useState("");
  const [lUrl, setLUrl] = useState("");
  const [lCategory, setLCategory] = useState("");
  const [lSort, setLSort] = useState("0");
  const [lActive, setLActive] = useState(true);

  const openNewBanner = () => {
    setEditingBanner(null);
    setBTitle("");
    setBSlot("728x90");
    setBTargetUrl("");
    setBCategory("");
    setBSort("0");
    setBActive(true);
    setBUploaded(null);
    setBannerModalOpen(true);
  };

  const openEditBanner = (b: AdBannerDto) => {
    setEditingBanner(b);
    setBTitle(b.title);
    setBSlot(b.slot);
    setBTargetUrl(b.target_url);
    setBCategory(b.category ?? "");
    setBSort(String(b.sort_order));
    setBActive(b.active);
    setBUploaded({
      storage_key: b.storage_key,
      mime: b.mime,
      bytes: b.bytes,
      width: b.width,
      height: b.height,
      image_url: b.image_url,
    });
    setBannerModalOpen(true);
  };

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    try {
      const up = await uploadImage.mutateAsync(file);
      setBUploaded(up);
      toast.success(`อัปโหลดรูปแล้ว (${up.width}×${up.height})`);
    } catch (e) {
      toast.error(errText(e));
    }
  };

  const saveBanner = async () => {
    if (!bUploaded) {
      toast.error("กรุณาอัปโหลดรูปแบนเนอร์ก่อน");
      return;
    }
    try {
      if (editingBanner) {
        await updateBanner.mutateAsync({
          id: editingBanner.id,
          title: bTitle.trim(),
          slot: bSlot.trim(),
          target_url: bTargetUrl.trim(),
          category_code: bCategory || null,
          sort_order: Number(bSort) || 0,
          active: bActive,
          storage_key: bUploaded.storage_key,
          mime: bUploaded.mime,
          bytes: bUploaded.bytes,
          width: bUploaded.width,
          height: bUploaded.height,
        });
        toast.success("อัปเดตแบนเนอร์แล้ว");
      } else {
        await createBanner.mutateAsync({
          title: bTitle.trim(),
          slot: bSlot.trim(),
          target_url: bTargetUrl.trim(),
          category_code: bCategory || null,
          sort_order: Number(bSort) || 0,
          active: bActive,
          storage_key: bUploaded.storage_key,
          mime: bUploaded.mime,
          bytes: bUploaded.bytes,
          width: bUploaded.width,
          height: bUploaded.height,
        });
        toast.success("เพิ่มแบนเนอร์แล้ว");
      }
      setBannerModalOpen(false);
    } catch (e) {
      toast.error(errText(e));
    }
  };

  const openNewLink = () => {
    setEditingLink(null);
    setLKey("");
    setLLabel("");
    setLUrl("");
    setLCategory("");
    setLSort("0");
    setLActive(true);
    setLinkModalOpen(true);
  };

  const openEditLink = (l: PromoLinkDto) => {
    setEditingLink(l);
    setLKey(l.key);
    setLLabel(l.label);
    setLUrl(l.url);
    setLCategory(l.category ?? "");
    setLSort(String(l.sort_order));
    setLActive(l.active);
    setLinkModalOpen(true);
  };

  const saveLink = async () => {
    try {
      if (editingLink) {
        await updateLink.mutateAsync({
          id: editingLink.id,
          key: lKey.trim(),
          label: lLabel.trim(),
          url: lUrl.trim(),
          category_code: lCategory || null,
          sort_order: Number(lSort) || 0,
          active: lActive,
        });
        toast.success("อัปเดตลิงก์แล้ว");
      } else {
        await createLink.mutateAsync({
          key: lKey.trim(),
          label: lLabel.trim(),
          url: lUrl.trim(),
          category_code: lCategory || null,
          sort_order: Number(lSort) || 0,
          active: lActive,
        });
        toast.success("เพิ่มลิงก์แล้ว");
      }
      setLinkModalOpen(false);
    } catch (e) {
      toast.error(errText(e));
    }
  };

  return (
    <>
      <PageHeader
        title="แบนเนอร์และลิงก์ (Ads & URLs)"
        description="จัดการ URL ปลายทางและป้ายแบนเนอร์หลายขนาดพร้อมลิงก์คลิก — เว็บปลายทางดึงผ่าน GET /v1/ads"
        actions={
          canEdit ? (
            <div className="flex gap-2">
              <Button variant="secondary" onClick={openNewLink}>
                <Plus className="size-4" /> เพิ่มลิงก์ URL
              </Button>
              <Button variant="primary" onClick={openNewBanner}>
                <Plus className="size-4" /> เพิ่มแบนเนอร์
              </Button>
            </div>
          ) : null
        }
      />

      <Card className="mb-4 px-5 py-3 text-xs text-muted">
        <span className="font-semibold text-text">Consumer API:</span>{" "}
        <code className="rounded bg-surface-2 px-1.5 py-0.5 text-text">GET /v1/ads</code> (แนบ{" "}
        <code>X-API-Key</code>) · กรองได้ด้วย <code>?type=links|banners</code>, <code>?slot=728x90</code>,{" "}
        <code>?category=hauy-001</code>
      </Card>

      <Card>
        <div className="flex items-center gap-2 border-b border-border px-5 py-2.5">
          <button
            type="button"
            onClick={() => setTab("banners")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${
              tab === "banners" ? "bg-primary text-white" : "text-muted hover:bg-surface-2"
            }`}
          >
            <ImageIcon className="size-4" /> แบนเนอร์ ({bannersQuery.data?.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setTab("links")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${
              tab === "links" ? "bg-primary text-white" : "text-muted hover:bg-surface-2"
            }`}
          >
            <Link2 className="size-4" /> ลิงก์ URL ({linksQuery.data?.length ?? 0})
          </button>
        </div>

        {!hasKey ? (
          <NeedApiKey />
        ) : tab === "banners" ? (
          bannersQuery.isPending ? (
            <div className="flex flex-col gap-2 p-5">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : bannersQuery.isError ? (
            <ErrorState error={bannersQuery.error} onRetry={() => void bannersQuery.refetch()} />
          ) : bannersQuery.data.length === 0 ? (
            <EmptyState title="ยังไม่มีแบนเนอร์" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-2 text-left text-xs text-muted">
                  <tr>
                    <th className="px-5 py-2.5">รูป</th>
                    <th className="px-5 py-2.5">ชื่อ / ขนาด</th>
                    <th className="px-5 py-2.5">ลิงก์ปลายทาง</th>
                    <th className="px-5 py-2.5">หมวด</th>
                    <th className="px-5 py-2.5">สถานะ</th>
                    <th className="px-5 py-2.5">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {bannersQuery.data.map((b) => (
                    <tr key={b.id} className="hover:bg-surface-2">
                      <td className="px-5 py-3">
                        <ProtectedImage
                          src={`/storage/media/${b.storage_key}`}
                          alt={b.title}
                          className="h-12 max-w-[160px] rounded border border-border object-contain bg-surface-2"
                        />
                      </td>
                      <td className="px-5 py-3">
                        <div className="font-medium">{b.title}</div>
                        <div className="text-xs text-muted">
                          slot: <code>{b.slot}</code> · {b.width}×{b.height}px · ลำดับ {b.sort_order}
                        </div>
                      </td>
                      <td className="max-w-xs px-5 py-3">
                        <a
                          href={b.target_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 truncate text-xs text-primary hover:underline"
                        >
                          <ExternalLink className="size-3 shrink-0" />
                          <span className="truncate">{b.target_url}</span>
                        </a>
                      </td>
                      <td className="px-5 py-3 text-xs text-muted">{b.category ?? "ทุกหมวด (Global)"}</td>
                      <td className="px-5 py-3">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                            b.active ? "bg-emerald-100 text-emerald-800" : "bg-surface-2 text-muted"
                          }`}
                        >
                          {b.active ? "เปิดใช้งาน" : "ปิด"}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex gap-2">
                          {canEdit && (
                            <Button variant="secondary" className="h-8 px-2.5 text-xs" onClick={() => openEditBanner(b)}>
                              แก้ไข
                            </Button>
                          )}
                          {canDelete && (
                            <Button
                              variant="ghost"
                              className="h-8 px-2 text-xs text-danger"
                              onClick={() => {
                                if (confirm(`ลบแบนเนอร์ "${b.title}"?`)) {
                                  deleteBanner.mutate(b.id, {
                                    onSuccess: () => toast.success("ลบแบนเนอร์แล้ว"),
                                    onError: (e) => toast.error(errText(e)),
                                  });
                                }
                              }}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : linksQuery.isPending ? (
          <div className="flex flex-col gap-2 p-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : linksQuery.isError ? (
          <ErrorState error={linksQuery.error} onRetry={() => void linksQuery.refetch()} />
        ) : linksQuery.data.length === 0 ? (
          <EmptyState title="ยังไม่มีลิงก์ URL" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-left text-xs text-muted">
                <tr>
                  <th className="px-5 py-2.5">Key</th>
                  <th className="px-5 py-2.5">ชื่อ</th>
                  <th className="px-5 py-2.5">URL ปลายทาง</th>
                  <th className="px-5 py-2.5">หมวด</th>
                  <th className="px-5 py-2.5">สถานะ</th>
                  <th className="px-5 py-2.5">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {linksQuery.data.map((l) => (
                  <tr key={l.id} className="hover:bg-surface-2">
                    <td className="px-5 py-3 font-mono text-xs">{l.key}</td>
                    <td className="px-5 py-3 font-medium">{l.label}</td>
                    <td className="max-w-sm px-5 py-3">
                      <a
                        href={l.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 truncate text-xs text-primary hover:underline"
                      >
                        <ExternalLink className="size-3 shrink-0" />
                        <span className="truncate">{l.url}</span>
                      </a>
                    </td>
                    <td className="px-5 py-3 text-xs text-muted">{l.category ?? "ทุกหมวด (Global)"}</td>
                    <td className="px-5 py-3">
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                          l.active ? "bg-emerald-100 text-emerald-800" : "bg-surface-2 text-muted"
                        }`}
                      >
                        {l.active ? "เปิดใช้งาน" : "ปิด"}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex gap-2">
                        {canEdit && (
                          <Button variant="secondary" className="h-8 px-2.5 text-xs" onClick={() => openEditLink(l)}>
                            แก้ไข
                          </Button>
                        )}
                        {canDelete && (
                          <Button
                            variant="ghost"
                            className="h-8 px-2 text-xs text-danger"
                            onClick={() => {
                              if (confirm(`ลบลิงก์ "${l.label}"?`)) {
                                deleteLink.mutate(l.id, {
                                  onSuccess: () => toast.success("ลบลิงก์แล้ว"),
                                  onError: (e) => toast.error(errText(e)),
                                });
                              }
                            }}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Banner Dialog */}
      <Dialog
        open={bannerModalOpen}
        onClose={() => setBannerModalOpen(false)}
        title={editingBanner ? "แก้ไขแบนเนอร์" : "เพิ่มแบนเนอร์"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setBannerModalOpen(false)}>
              ยกเลิก
            </Button>
            <Button
              variant="primary"
              loading={createBanner.isPending || updateBanner.isPending}
              disabled={!bTitle.trim() || !bSlot.trim() || !bTargetUrl.trim() || !bUploaded}
              onClick={() => void saveBanner()}
            >
              บันทึก
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Field label="รูปแบนเนอร์ (PNG / JPG / WebP)" htmlFor="b-file">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border bg-surface-2 px-3 py-2 text-sm hover:bg-surface-2/80">
              <Upload className="size-4" />
              <span>{uploadImage.isPending ? "กำลังอัปโหลด..." : "เลือกไฟล์รูป"}</span>
              <input
                id="b-file"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
              />
            </label>
            {bUploaded && (
              <div className="mt-2 flex items-center gap-3">
                <ProtectedImage
                  src={`/storage/media/${bUploaded.storage_key}`}
                  alt="preview"
                  className="h-14 max-w-[200px] rounded border border-border object-contain"
                />
                <span className="text-xs text-muted">
                  {bUploaded.width}×{bUploaded.height}px · {Math.round(bUploaded.bytes / 1024)} KB
                </span>
              </div>
            )}
          </Field>

          <Field label="ชื่อแบนเนอร์ (ใช้เป็น alt ด้วย)" htmlFor="b-title">
            <Input id="b-title" value={bTitle} onChange={(e) => setBTitle(e.target.value)} placeholder="เช่น โปรสมาชิกใหม่ 728x90" />
          </Field>

          <Field label="ขนาด / ตำแหน่ง (slot)" htmlFor="b-slot">
            <Input
              id="b-slot"
              list="slot-presets"
              value={bSlot}
              onChange={(e) => setBSlot(e.target.value)}
              placeholder="728x90, 300x250, 320x100, popup..."
            />
            <datalist id="slot-presets">
              {SLOT_PRESETS.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>

          <Field label="ลิงก์ปลายทางเมื่อคลิก (target_url)" htmlFor="b-url">
            <Input
              id="b-url"
              type="url"
              value={bTargetUrl}
              onChange={(e) => setBTargetUrl(e.target.value)}
              placeholder="https://huaybee.store/"
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="หมวด (เว้นว่าง = ทุกหมวด)" htmlFor="b-cat">
              <Select id="b-cat" value={bCategory} onChange={(e) => setBCategory(e.target.value)}>
                <option value="">ทุกหมวด (Global)</option>
                {(catsQuery.data ?? []).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="ลำดับ (sort_order)" htmlFor="b-sort">
              <Input id="b-sort" type="number" value={bSort} onChange={(e) => setBSort(e.target.value)} />
            </Field>
          </div>

          <label className="inline-flex items-center gap-2 text-sm">
            <input type="checkbox" checked={bActive} onChange={(e) => setBActive(e.target.checked)} />
            เปิดใช้งาน (แสดงใน API)
          </label>
        </div>
      </Dialog>

      {/* Link Dialog */}
      <Dialog
        open={linkModalOpen}
        onClose={() => setLinkModalOpen(false)}
        title={editingLink ? "แก้ไขลิงก์ URL" : "เพิ่มลิงก์ URL"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setLinkModalOpen(false)}>
              ยกเลิก
            </Button>
            <Button
              variant="primary"
              loading={createLink.isPending || updateLink.isPending}
              disabled={!lKey.trim() || !lLabel.trim() || !lUrl.trim()}
              onClick={() => void saveLink()}
            >
              บันทึก
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Field label="Key (เช่น register, line, main_cta)" htmlFor="l-key">
            <Input id="l-key" value={lKey} onChange={(e) => setLKey(e.target.value)} placeholder="register" />
          </Field>
          <Field label="ชื่อแสดงผล" htmlFor="l-label">
            <Input id="l-label" value={lLabel} onChange={(e) => setLLabel(e.target.value)} placeholder="สมัครสมาชิก" />
          </Field>
          <Field label="URL ปลายทาง" htmlFor="l-url">
            <Input id="l-url" type="url" value={lUrl} onChange={(e) => setLUrl(e.target.value)} placeholder="https://huaybee.store/" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="หมวด (เว้นว่าง = ทุกหมวด)" htmlFor="l-cat">
              <Select id="l-cat" value={lCategory} onChange={(e) => setLCategory(e.target.value)}>
                <option value="">ทุกหมวด (Global)</option>
                {(catsQuery.data ?? []).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="ลำดับ (sort_order)" htmlFor="l-sort">
              <Input id="l-sort" type="number" value={lSort} onChange={(e) => setLSort(e.target.value)} />
            </Field>
          </div>
          <label className="inline-flex items-center gap-2 text-sm">
            <input type="checkbox" checked={lActive} onChange={(e) => setLActive(e.target.checked)} />
            เปิดใช้งาน (แสดงใน API)
          </label>
        </div>
      </Dialog>
    </>
  );
}
