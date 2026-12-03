"use client";

import { useEffect, useState } from "react";
import { API_BASE_URL } from "@/lib/api";
import { FALLBACK_SITE_CONFIG, SiteConfig } from "@/lib/cms-types";

/**
 * v3.8: client-side access to the super-admin CMS site config (branding
 * assets + mobile-app links). The fetch happens once per browser session
 * (module-level cache shared by every consumer: Logo, Sidebar, login page,
 * favicon boot). Falls back to the built-in defaults when the backend is
 * unreachable so the UI never breaks.
 */
let siteConfigPromise: Promise<SiteConfig> | null = null;

function fetchSiteConfig(): Promise<SiteConfig> {
  if (!siteConfigPromise) {
    siteConfigPromise = fetch(`${API_BASE_URL}/cms/site`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data: any) => ({
        ...FALLBACK_SITE_CONFIG,
        ...(data?.config || {}),
        brand: { ...FALLBACK_SITE_CONFIG.brand, ...(data?.config?.brand || {}) },
        app: { ...FALLBACK_SITE_CONFIG.app, ...(data?.config?.app || {}) },
      }))
      .catch(() => FALLBACK_SITE_CONFIG);
  }
  return siteConfigPromise;
}

export interface Branding {
  config: SiteConfig | null;
  loginLogoUrl: string;
  sidebarLogoUrl: string;
  faviconUrl: string;
  app: SiteConfig["app"];
}

export function useBranding(): Branding {
  const [config, setConfig] = useState<SiteConfig | null>(null);

  useEffect(() => {
    let mounted = true;
    fetchSiteConfig().then((c) => {
      if (mounted) setConfig(c);
    });
    return () => {
      mounted = false;
    };
  }, []);

  return {
    config,
    loginLogoUrl: config?.brand?.loginLogoUrl || "",
    sidebarLogoUrl: config?.brand?.sidebarLogoUrl || "",
    faviconUrl: config?.brand?.faviconUrl || "",
    app: config?.app || FALLBACK_SITE_CONFIG.app,
  };
}

/**
 * Mounted once in Providers — swaps the browser-tab favicon for the
 * super-admin one when configured (keeps the static metadata untouched so
 * pages stay statically rendered).
 */
export function BrandingFaviconBoot() {
  const { faviconUrl } = useBranding();

  useEffect(() => {
    if (!faviconUrl) return;
    const apply = (selector: string) => {
      let el = document.querySelector<HTMLLinkElement>(selector);
      if (!el) {
        el = document.createElement("link");
        el.rel = "icon";
        document.head.appendChild(el);
      }
      el.href = faviconUrl;
    };
    apply("link[rel~='icon']");
    apply("link[rel='shortcut icon']");
    const apple = document.querySelector<HTMLLinkElement>("link[rel='apple-touch-icon']");
    if (apple) apple.href = faviconUrl;
  }, [faviconUrl]);

  return null;
}
