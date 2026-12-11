import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, getApiKey } from "./api";

export interface PromoLinkDto {
  id: number;
  key: string;
  label: string;
  url: string;
  category: string | null;
  category_name: string | null;
  active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface AdBannerDto {
  id: number;
  title: string;
  alt: string;
  slot: string;
  storage_key: string;
  image_url: string;
  target_url: string;
  mime: string;
  bytes: number;
  width: number;
  height: number;
  category: string | null;
  category_name: string | null;
  active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface UploadedBannerImageDto {
  storage_key: string;
  mime: string;
  bytes: number;
  width: number;
  height: number;
  image_url: string;
}

export function usePromoLinks(enabled = true) {
  return useQuery({
    queryKey: ["ads", "links"],
    queryFn: () => apiFetch<{ items: PromoLinkDto[] }>("/v1/admin/ads/links").then((r) => r.items),
    enabled,
  });
}

export function useCreatePromoLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      key: string;
      label: string;
      url: string;
      category_code?: string | null;
      active?: boolean;
      sort_order?: number;
    }) => apiFetch<PromoLinkDto>("/v1/admin/ads/links", { method: "POST", json: body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["ads", "links"] }),
  });
}

export function useUpdatePromoLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: number;
      key?: string;
      label?: string;
      url?: string;
      category_code?: string | null;
      active?: boolean;
      sort_order?: number;
    }) => apiFetch<PromoLinkDto>(`/v1/admin/ads/links/${id}`, { method: "PATCH", json: body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["ads", "links"] }),
  });
}

export function useDeletePromoLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => apiFetch<{ deleted: boolean }>(`/v1/admin/ads/links/${id}`, { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["ads", "links"] }),
  });
}

export function useAdBanners(enabled = true) {
  return useQuery({
    queryKey: ["ads", "banners"],
    queryFn: () => apiFetch<{ items: AdBannerDto[] }>("/v1/admin/ads/banners").then((r) => r.items),
    enabled,
  });
}

export function useUploadBannerImage() {
  return useMutation({
    mutationFn: async (file: File): Promise<UploadedBannerImageDto> => {
      const headers: Record<string, string> = {
        "Content-Type": file.type || "application/octet-stream",
      };
      const key = getApiKey();
      if (key) headers["X-API-Key"] = key;
      const res = await fetch("/v1/admin/ads/banners/upload", {
        method: "POST",
        credentials: "include",
        headers,
        body: file,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || `Upload failed (${res.status})`);
      return data as UploadedBannerImageDto;
    },
  });
}

export function useCreateAdBanner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      title: string;
      slot: string;
      storage_key: string;
      mime: string;
      bytes: number;
      width: number;
      height: number;
      target_url: string;
      category_code?: string | null;
      active?: boolean;
      sort_order?: number;
    }) => apiFetch<AdBannerDto>("/v1/admin/ads/banners", { method: "POST", json: body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["ads", "banners"] }),
  });
}

export function useUpdateAdBanner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: number;
      title?: string;
      slot?: string;
      storage_key?: string;
      mime?: string;
      bytes?: number;
      width?: number;
      height?: number;
      target_url?: string;
      category_code?: string | null;
      active?: boolean;
      sort_order?: number;
    }) => apiFetch<AdBannerDto>(`/v1/admin/ads/banners/${id}`, { method: "PATCH", json: body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["ads", "banners"] }),
  });
}

export function useDeleteAdBanner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => apiFetch<{ deleted: boolean }>(`/v1/admin/ads/banners/${id}`, { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["ads", "banners"] }),
  });
}
