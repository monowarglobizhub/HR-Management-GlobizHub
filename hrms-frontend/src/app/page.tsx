import type { Metadata } from "next";

import { getSitePayload, getSiteBaseUrl } from "@/lib/cms-server";
import { SiteSection, SiteConfig } from "@/lib/cms-types";

/**
 * Marketing landing page — EXACT copy of the original GlobizHR landing
 * (hrms-project-v1) rendering pipeline, now fully driven by the super-admin
 * CMS: header menu, hero copy, section order/visibility/copy, footer columns,
 * social links, contact/WhatsApp details, SEO and pricing (₹49 per user per
 * month, billed annually; free plan months/users) all come from the database
 * (SiteContent + SystemConfig) editable in Platform Admin -> CMS.
 *
 * Components live in src/components/landing-v1/ (verbatim port of the v1
 * marketing components) and accept optional data overrides from the CMS.
 */
import LandingNavbar from "@/components/landing-v1/LandingNavbar";
import LandingHero from "@/components/landing-v1/LandingHero";
import LandingModules from "@/components/landing-v1/LandingModules";
import LandingHowItWorks from "@/components/landing-v1/LandingHowItWorks";
import LandingCoreHR from "@/components/landing-v1/LandingCoreHR";
import LandingAttendance from "@/components/landing-v1/LandingAttendance";
import LandingPayroll from "@/components/landing-v1/LandingPayroll";
import LandingBuiltForIndia from "@/components/landing-v1/LandingBuiltForIndia";
import LandingOperations from "@/components/landing-v1/LandingOperations";
import LandingMobileApp from "@/components/landing-v1/LandingMobileApp";
import LandingSecurity from "@/components/landing-v1/LandingSecurity";
import LandingPricing from "@/components/landing-v1/LandingPricing";
import LandingFaq from "@/components/landing-v1/LandingFaq";
import LandingCta from "@/components/landing-v1/LandingCta";
import LandingFooter from "@/components/landing-v1/LandingFooter";
import ScrollToTopButton from "@/components/landing/ScrollToTop";
import StatsSection from "@/components/landing/StatsSection";
import CustomSection from "@/components/landing/CustomSection";

// The landing page is fully CMS-driven — always render fresh from the DB
// so super-admin edits appear immediately (no build-time caching).
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { config } = await getSitePayload();
  const seo = (config as any).seo;
  const title = seo?.title || `${config.brand?.nameLight ?? "Globiz"}${config.brand?.nameAccent ?? "HR"}`;
  const base = getSiteBaseUrl(seo?.canonicalUrl);
  return {
    title: { default: title, template: seo?.titleTemplate || "%s | GlobizHR" },
    description: seo?.description,
    keywords: seo?.keywords ? seo.keywords.split(",").map((k) => k.trim()) : undefined,
    robots: seo?.robots || "index, follow",
    metadataBase: new URL(base),
    openGraph: {
      title,
      description: seo?.description,
      images: seo?.ogImage ? [seo.ogImage] : undefined,
      type: "website",
      siteName: `${config.brand?.nameLight ?? "Globiz"}${config.brand?.nameAccent ?? "HR"}`,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description: seo?.description,
      images: seo?.ogImage ? [seo.ogImage] : undefined,
      ...(seo?.twitterHandle ? { site: seo.twitterHandle } : {}),
    },
    ...(seo?.googleSiteVerification
      ? { verification: { google: seo.googleSiteVerification } }
      : {}),
  };
}

function renderSection(section: SiteSection, key: string, pricing: any, app: any) {
  const data = section.data || {};
  switch (section.type) {
    case "steps":
      return <LandingHowItWorks key={key} data={data} />;
    case "core-hr":
      return <LandingCoreHR key={key} data={data} />;
    case "attendance":
      return <LandingAttendance key={key} data={data} />;
    case "payroll":
      return <LandingPayroll key={key} data={data} />;
    case "compliance":
      return <LandingBuiltForIndia key={key} data={data} />;
    case "operations":
      return <LandingOperations key={key} data={data} />;
    case "mobile":
      return <LandingMobileApp key={key} data={data} app={app} />;
    case "stats":
      return <StatsSection key={key} data={data} />;
    case "security":
      return <LandingSecurity key={key} data={data} />;
    case "pricing":
      return <LandingPricing key={key} data={data} pricing={pricing} />;
    case "faq":
      return <LandingFaq key={key} data={data} />;
    case "cta":
      return <LandingCta key={key} data={data} />;
    case "custom":
      return <CustomSection key={key} data={data} />;
    default:
      return null;
  }
}

export default async function LandingPage() {
  const { config, pricing } = await getSitePayload();
  const cfg = config as any;
  const sections = (cfg.sections || []).filter((s: SiteSection) => s.visible !== false);

  // Map the CMS hero config onto the v1 hero component props.
  const hero = {
    ...(cfg.hero || {}),
    badge: cfg.hero?.badge || "HR, Payroll & Attendance for growing Indian teams",
    titleMain: cfg.hero?.titleLine1 || "Run HR, attendance and payroll from one",
    titleHighlight: cfg.hero?.titleHighlight || "simple system",
  };

  // Map the CMS footer config onto the v1 footer component props.
  const footerConfig = {
    aboutText: cfg.footer?.aboutText,
    addressLines: cfg.footer?.contact?.addressLines,
    complianceNote: cfg.footer?.contact?.complianceNote,
    whatsappNumber: cfg.footer?.contact?.whatsappNumber,
    social: cfg.footer?.social,
    columns: cfg.footer?.columns,
    companyLegalName: cfg.brand?.companyLegalName,
    companyUrl: cfg.brand?.companyUrl,
    showBackToTop: cfg.footer?.showBackToTop,
    copyright: cfg.footer?.copyright,
  };

  // Map the CMS header config onto the v1 navbar props.
  const navbarData = {
    menuItems: cfg.header?.menuItems,
    signInLabel: cfg.header?.signInLabel,
    signInHref: cfg.header?.signInHref,
    ctaLabel: cfg.header?.ctaLabel,
    ctaHref: cfg.header?.ctaHref,
    tagline: cfg.brand?.tagline,
  };

  return (
    <main className="min-h-screen bg-white font-sans text-slate-900 antialiased selection:bg-orange-500/20 selection:text-orange-900">
      {/* 1. Header & Navigation */}
      <LandingNavbar data={navbarData} />

      {/* 2. Hero Section + Interactive Window Mockup + 5 Feature Tiles */}
      <LandingHero data={hero} />

      {/* 2b. All modules in one place (12-module grid + Intelligence Suite).
          Rendered unconditionally (like hero/footer) so it shows on every
          instance regardless of the CMS section list stored in the DB. */}
      <LandingModules />

      {/* Ordered, editable sections (exact v1 order in the seeded default) */}
      {sections.map((s: SiteSection, idx: number) =>
        renderSection(s, `${s.id}-${idx}`, pricing, cfg.app),
      )}

      {/* 14. Official GlobizHR Footer by GlobizHub India Pvt Ltd */}
      <LandingFooter config={footerConfig} />

      {/* Floating Scroll to Top Button */}
      <ScrollToTopButton />
    </main>
  );
}
