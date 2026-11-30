import type { Metadata } from "next";
import ScrollToTopButton from "@/components/landing/ScrollToTop";

import { getSitePayload, getSiteBaseUrl } from "@/lib/cms-server";
import LandingNavbar from "@/components/landing/LandingNavbar";
import HeroSection from "@/components/landing/HeroSection";
import StepsSection from "@/components/landing/StepsSection";
import CoreHRSection from "@/components/landing/CoreHRSection";
import AttendanceSection from "@/components/landing/AttendanceSection";
import PayrollSection from "@/components/landing/PayrollSection";
import ComplianceSection from "@/components/landing/ComplianceSection";
import OperationsSection from "@/components/landing/OperationsSection";
import MobileSection from "@/components/landing/MobileSection";
import StatsSection from "@/components/landing/StatsSection";
import SecurityBanner from "@/components/landing/SecurityBanner";
import FAQSection from "@/components/landing/FAQSection";
import PricingSection from "@/components/landing/PricingSection";
import CTASection from "@/components/landing/CTASection";
import CustomSection from "@/components/landing/CustomSection";
import LandingFooter from "@/components/landing/LandingFooter";
import { SectionType, SiteSection } from "@/lib/cms-types";

/**
 * Marketing landing page — fully DB-driven via the CMS module:
 * header menu, hero copy, section order/visibility/copy, footer columns,
 * social links, contact/WhatsApp details and SEO all come from
 * SiteContent (editable by the super admin in Platform Admin -> CMS).
 * Pricing figures come from SystemConfig (super-admin billing settings).
 */

export async function generateMetadata(): Promise<Metadata> {
  const { config } = await getSitePayload();
  const seo = config.seo;
  const title = seo.title || config.brand.nameLight + config.brand.nameAccent;
  const base = getSiteBaseUrl(seo.canonicalUrl);
  return {
    title: { default: title, template: seo.titleTemplate || "%s | GlobizHR" },
    description: seo.description,
    keywords: seo.keywords ? seo.keywords.split(",").map((k) => k.trim()) : undefined,
    robots: seo.robots || "index, follow",
    metadataBase: new URL(base),
    openGraph: {
      title,
      description: seo.description,
      images: seo.ogImage ? [seo.ogImage] : undefined,
      type: "website",
      siteName: config.brand.nameLight + config.brand.nameAccent,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description: seo.description,
      images: seo.ogImage ? [seo.ogImage] : undefined,
      ...(seo.twitterHandle ? { site: seo.twitterHandle } : {}),
    },
    ...(seo.googleSiteVerification
      ? { verification: { google: seo.googleSiteVerification } }
      : {}),
  };
}

function renderSection(section: SiteSection, key: string, pricing: any) {
  const data = section.data || {};
  switch (section.type as SectionType) {
    case "steps":
      return <StepsSection key={key} data={data} />;
    case "core-hr":
      return <CoreHRSection key={key} data={data} />;
    case "attendance":
      return <AttendanceSection key={key} data={data} />;
    case "payroll":
      return <PayrollSection key={key} data={data} />;
    case "compliance":
      return <ComplianceSection key={key} data={data} />;
    case "operations":
      return <OperationsSection key={key} data={data} />;
    case "mobile":
      return <MobileSection key={key} data={data} />;
    case "stats":
      return <StatsSection key={key} data={data} />;
    case "security":
      return <SecurityBanner key={key} data={data} />;
    case "pricing":
      return <PricingSection key={key} data={data} pricing={pricing} />;
    case "faq":
      return <FAQSection key={key} data={data} />;
    case "cta":
      return <CTASection key={key} data={data} />;
    case "custom":
      return <CustomSection key={key} data={data} />;
    default:
      return null;
  }
}

export default async function LandingPage() {
  const { config, pricing } = await getSitePayload();
  const sections = (config.sections || []).filter((s) => s.visible !== false);

  return (
    <main className="min-h-screen bg-background font-sans selection:bg-primary/30 selection:text-foreground text-foreground antialiased">
      <LandingNavbar header={config.header} />
      <HeroSection hero={config.hero} pricing={pricing} />
      {sections.map((s, idx) =>
        renderSection(s, `${s.id}-${idx}`, pricing)
      )}
      <LandingFooter footer={config.footer} brand={config.brand} />

      {/* Floating Scroll to Top Button */}
      <ScrollToTopButton />
    </main>
  );
}
