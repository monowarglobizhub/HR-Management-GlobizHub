"use client";

import Link from "next/link";
import Logo from "@/components/brand/Logo";
import ScrollReveal from "@/components/ui/ScrollReveal";
import { ArrowUp, Mail, MapPin, ExternalLink } from "lucide-react";
import { waMe, type FooterColumn, type SocialLink } from "@/lib/cms-types";

function scrollToTop() {
  window.scrollTo({ top: 0, behavior: "smooth" });
}

const SOCIAL_BRANDS: Record<string, { label: string; className: string; svg: React.ReactNode }> = {
  linkedin: {
    label: "LinkedIn",
    className: "bg-[#0A66C2] hover:shadow-[#0A66C2]/30",
    svg: (
      <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
        <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.46 10.9v8.37H9.2V10.9H6.46M7.83 6.22a1.65 1.65 0 0 0-1.66 1.65 1.66 1.66 0 0 0 1.66 1.66 1.66 1.66 0 0 0 1.66-1.66 1.65 1.65 0 0 0-1.66-1.65z" />
      </svg>
    ),
  },
  instagram: {
    label: "Instagram",
    className: "bg-gradient-to-tr from-[#f09433] via-[#dc2743] to-[#bc1888] hover:shadow-pink-500/30",
    svg: (
      <svg className="w-5 h-5 fill-none stroke-current stroke-[2] stroke-linecap-round stroke-linejoin-round" viewBox="0 0 24 24">
        <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
        <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
      </svg>
    ),
  },
  facebook: {
    label: "Facebook",
    className: "bg-[#1877F2] hover:shadow-[#1877F2]/30",
    svg: (
      <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
        <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
      </svg>
    ),
  },
  x: {
    label: "X (Twitter)",
    className: "bg-black border border-slate-700 hover:shadow-slate-500/30",
    svg: (
      <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
      </svg>
    ),
  },
  youtube: {
    label: "YouTube",
    className: "bg-[#FF0000] hover:shadow-[#FF0000]/30",
    svg: (
      <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
        <path d="M23.5 6.19a3.02 3.02 0 0 0-2.12-2.14C19.5 3.55 12 3.55 12 3.55s-7.5 0-9.38.5A3.02 3.02 0 0 0 .5 6.19C0 8.07 0 12 0 12s0 3.93.5 5.81a3.02 3.02 0 0 0 2.12 2.14c1.88.5 9.38.5 9.38.5s7.5 0 9.38-.5a3.02 3.02 0 0 0 2.12-2.14C24 15.93 24 12 24 12s0-3.93-.5-5.81zM9.55 15.57V8.43L15.82 12z" />
      </svg>
    ),
  },
};

interface LandingFooterProps {
  footer?: {
    tagline?: string;
    aboutText?: string;
    contact?: {
      addressLines?: string[];
      email?: string;
      whatsappNumber?: string;
      whatsappDemoMessage?: string;
      whatsappEnterpriseMessage?: string;
      complianceNote?: string;
    };
    columns?: FooterColumn[];
    social?: SocialLink[];
    copyright?: string;
    legalNote?: string;
    legalUrl?: string;
    showBackToTop?: boolean;
    backToTopLabel?: string;
  };
  brand?: {
    nameLight?: string;
    nameAccent?: string;
    companyLegalName?: string;
  };
}

export default function LandingFooter({ footer, brand }: LandingFooterProps) {
  const f = footer || {};
  const contact = f.contact || {};
  const columns = f.columns && f.columns.length > 0 ? f.columns : [];
  const socials = (f.social || []).filter((s) => s.visible && s.url);
  const copyright = (f.copyright || "© {year} GlobizHR. All rights reserved.").replace(
    "{year}",
    String(new Date().getFullYear())
  );

  const renderLink = (label: string, href: string, external?: boolean) => {
    const cls =
      "hover:text-primary transition-all duration-200 hover:translate-x-1 inline-block";
    if (external || href.startsWith("http")) {
      return (
        <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
          {label}
        </a>
      );
    }
    return (
      <Link href={href} className={cls}>
        {label}
      </Link>
    );
  };

  return (
    <footer className="relative bg-slate-950 text-slate-300 border-t border-slate-800 overflow-hidden">
      {/* Ambient Glow */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-5xl h-36 bg-gradient-to-b from-primary/10 via-primary/5 to-transparent blur-3xl pointer-events-none" />

      <div className="max-w-7xl mx-auto px-6 pt-16 pb-12 relative z-10">
        <ScrollReveal animation="fade-up">
          {/* Main Footer Links */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-8">
            {/* Brand Column */}
            <div className="sm:col-span-2 lg:col-span-2 space-y-5">
              <Link href="/" className="inline-flex items-center gap-3.5 group">
                <div className="p-2.5 bg-white rounded-2xl shadow-xl flex items-center justify-center group-hover:scale-105 transition-all duration-200 shrink-0">
                  <Logo variant="emblem" size="md" />
                </div>
                <div className="flex flex-col">
                  <div className="text-2xl font-black tracking-tight leading-none">
                    <span className="text-[#38BDF8]">{brand?.nameLight ?? "Globiz"}</span>
                    <span className="text-[#F7941D]">{brand?.nameAccent ?? "Hr"}</span>
                  </div>
                  <span className="text-xs text-slate-400 font-medium mt-1 tracking-tight">
                    {f.tagline || "A complete HR management solution"}
                  </span>
                </div>
              </Link>

              <p className="text-sm text-slate-400 max-w-sm leading-relaxed">
                {f.aboutText}
              </p>

              {/* Contact block: address / email / compliance (DB-driven) */}
              {contact.addressLines && contact.addressLines.length > 0 ? (
                <div className="space-y-1.5 text-xs text-slate-400">
                  <div className="flex items-start gap-2">
                    <MapPin className="w-3.5 h-3.5 mt-0.5 text-slate-500 shrink-0" />
                    <p className="leading-relaxed">
                      <span className="font-bold text-slate-300">Headquarters:</span>{" "}
                      {contact.addressLines.join(" ")}
                    </p>
                  </div>
                  {contact.email ? (
                    <div className="flex items-center gap-2">
                      <Mail className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <a href={`mailto:${contact.email}`} className="hover:text-white transition-colors">
                        {contact.email}
                      </a>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {contact.complianceNote ? (
                <p className="text-[11px] text-emerald-400/80 font-semibold">
                  {contact.complianceNote}
                </p>
              ) : null}

              {/* Social Icons (DB-driven) */}
              {socials.length > 0 ? (
                <div className="flex items-center gap-3 pt-1">
                  {socials.map((s) => {
                    const brandInfo = SOCIAL_BRANDS[s.platform] ?? {
                      label: s.platform,
                      className: "bg-slate-800 hover:shadow-slate-500/30",
                      svg: <ExternalLink className="w-5 h-5" />,
                    };
                    return (
                      <a
                        key={s.id}
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={brandInfo.label}
                        className={`w-10 h-10 rounded-2xl flex items-center justify-center text-white shadow-md hover:scale-110 active:scale-95 hover:shadow-lg transition-all duration-200 ${brandInfo.className}`}
                      >
                        {brandInfo.svg}
                      </a>
                    );
                  })}
                  {/* WhatsApp CTA */}
                  {contact.whatsappNumber ? (
                    <a
                      href={waMe(contact.whatsappNumber, contact.whatsappDemoMessage)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="WhatsApp"
                      className="w-10 h-10 rounded-2xl bg-[#25D366] flex items-center justify-center text-white shadow-md hover:scale-110 active:scale-95 hover:shadow-lg hover:shadow-[#25D366]/30 transition-all duration-200"
                    >
                      <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                        <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.347-.347.52-.52.174-.174.232-.298.347-.497.116-.199.058-.372-.015-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" />
                      </svg>
                    </a>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* Dynamic Link Columns (DB-driven) */}
            {columns.map((col) => (
              <div key={col.id}>
                <h5 className="text-[11px] font-bold text-slate-200 uppercase tracking-widest mb-4 inline-block">
                  {col.title}
                </h5>
                <ul className="space-y-3 text-sm text-slate-400">
                  {col.links.map((l) => (
                    <li key={l.id}>{renderLink(l.label, l.href, l.external)}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          {/* Bottom Bar */}
          <div className="mt-14 pt-8 border-t border-slate-900 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-400">
            <p>{copyright}</p>

            <div className="flex flex-wrap items-center gap-2">
              <p className="text-slate-400">{f.legalNote || "A product of"}</p>
              <a
                href={f.legalUrl || "https://globizhub.com/"}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-white transition-colors font-bold inline-flex items-center gap-1"
              >
                {brand?.companyLegalName || "GlobizHub India Pvt Ltd."}
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3 h-3 opacity-70">
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                  <polyline points="15 3 21 3 21 9" />
                  <line x1="10" y1="14" x2="21" y2="3" />
                </svg>
              </a>
            </div>

            {/* Back to top */}
            {f.showBackToTop !== false ? (
              <button
                onClick={scrollToTop}
                className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors cursor-pointer group"
                aria-label="Back to top"
              >
                <span>{f.backToTopLabel || "Back to top"}</span>
                <div className="w-5 h-5 rounded-full bg-slate-900 border border-slate-800 flex items-center justify-center group-hover:bg-primary group-hover:text-slate-950 group-hover:border-primary transition-colors">
                  <ArrowUp className="w-3 h-3" />
                </div>
              </button>
            ) : null}
          </div>
        </ScrollReveal>
      </div>
    </footer>
  );
}
