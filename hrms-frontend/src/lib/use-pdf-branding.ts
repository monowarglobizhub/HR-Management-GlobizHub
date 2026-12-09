"use client";

// src/lib/use-pdf-branding.ts
// v3.9.8: shared company branding for generated PDFs — logo (normalised to a
// PNG data URL), office address and the "Powered by GlobizHR" flag.
// The footer auto-hides on PAID plans and can be turned off in
// Settings → Branding (CompanySettings.showPoweredBy).

import { useQuery } from "@tanstack/react-query";
import api from "@/lib/api";
import { loadLogoDataUrl } from "@/lib/pdf";

export function usePdfBranding() {
  const settingsQ = useQuery<any>({
    queryKey: ["companyPdfBrandingSettings"],
    queryFn: async () => {
      try {
        const res = await api.get("/settings");
        return res.data ?? null;
      } catch {
        return null;
      }
    },
    staleTime: 10 * 60 * 1000,
    retry: false,
  });

  const logoUrl: string | null = settingsQ.data?.companyLogo ?? null;
  const logoQ = useQuery<string | null>({
    queryKey: ["companyLogoDataUrl", logoUrl],
    queryFn: () => loadLogoDataUrl(logoUrl),
    enabled: !!logoUrl,
    staleTime: Infinity,
  });

  // Paid-plan detection — /organization/subscription returns the active plan
  const subQ = useQuery<any>({
    queryKey: ["subscriptionOverviewPdfBranding"],
    queryFn: async () => {
      try {
        const res = await api.get("/organization/subscription");
        return res.data ?? null;
      } catch {
        return null;
      }
    },
    staleTime: 10 * 60 * 1000,
    retry: false,
  });

  const plan = subQ.data?.subscription?.plan;
  const planCode = String(plan?.code ?? plan?.name ?? "").toUpperCase();
  const isPaid =
    !!plan &&
    !planCode.includes("FREE") &&
    !planCode.includes("TRIAL") &&
    Number(plan?.monthlyPrice ?? 0) > 0;

  return {
    isLoading: settingsQ.isLoading,
    companyName: (settingsQ.data?.companyName ?? undefined) as string | undefined,
    address: (settingsQ.data?.officeAddress ?? undefined) as string | undefined,
    logoUrl,
    logoDataUrl: logoQ.data ?? null,
    /** true = render the "Powered by GlobizHR" footer */
    poweredBy: settingsQ.data?.showPoweredBy !== false && !isPaid,
    isPaid,
  };
}
