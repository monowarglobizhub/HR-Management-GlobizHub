/**
 * Shared CMS types + resilient fallback config (used when the backend is
 * unreachable so the marketing site always renders).
 */

export interface MenuItem {
  id: string;
  label: string;
  href: string;
}

export interface FooterLink {
  id: string;
  label: string;
  href: string;
  external?: boolean;
}

export interface FooterColumn {
  id: string;
  title: string;
  links: FooterLink[];
}

export interface SocialLink {
  id: string;
  platform: string;
  url: string;
  visible: boolean;
}

export type SectionType =
  | 'core-hr'
  | 'attendance'
  | 'payroll'
  | 'compliance'
  | 'operations'
  | 'mobile'
  | 'steps'
  | 'stats'
  | 'security'
  | 'pricing'
  | 'faq'
  | 'cta'
  | 'custom';

export interface SiteSection {
  id: string;
  type: SectionType;
  visible: boolean;
  data?: Record<string, any>;
}

export interface SiteConfig {
  brand: {
    nameLight: string;
    nameAccent: string;
    tagline: string;
    aboutText: string;
    companyLegalName: string;
    companyUrl: string;
    complianceNote: string;
    /** v3.8: super-admin branding assets — empty string = use built-in asset. */
    loginLogoUrl: string;
    sidebarLogoUrl: string;
    faviconUrl: string;
  };
  /** v3.8: mobile app download config (landing mobile section + login page). */
  app: {
    playStoreUrl: string;
    appStoreUrl: string;
    appBannerUrl: string;
    eyebrow: string;
    heading: string;
    downloadCtaText: string;
    downloadNote: string;
    showOnLogin: boolean;
  };
  seo: {
    title: string;
    titleTemplate: string;
    description: string;
    keywords: string;
    ogImage: string;
    canonicalUrl: string;
    robots: string;
    twitterHandle: string;
    googleSiteVerification: string;
  };
  header: {
    menuItems: MenuItem[];
    signInLabel: string;
    signInHref: string;
    ctaLabel: string;
    ctaHref: string;
  };
  hero: {
    badge: string;
    badgeBold: string;
    titleLine1: string;
    titleHighlight: string;
    subtitle: string;
    primaryCtaLabel: string;
    primaryCtaHref: string;
    secondaryCtaLabel: string;
    secondaryCtaHref: string;
    bullets: string[];
    highlights: { icon: string; title: string; text: string }[];
  };
  sections: SiteSection[];
  footer: {
    tagline: string;
    aboutText: string;
    contact: {
      addressLines: string[];
      email: string;
      whatsappNumber: string;
      whatsappDemoMessage: string;
      whatsappEnterpriseMessage: string;
      complianceNote: string;
    };
    columns: FooterColumn[];
    social: SocialLink[];
    copyright: string;
    legalNote: string;
    legalUrl: string;
    showBackToTop: boolean;
    backToTopLabel: string;
  };
}

/** Editable copy overrides accepted by every landing section component. */
export interface SectionData {
  badge?: string;
  title?: string;
  subtitle?: string;
  bullets?: string[];
  ctaLabel?: string;
  ctaHref?: string;
  [key: string]: any;
}

export interface PublicPricing {
  currency: string;
  pricePerUserPerMonth: number;
  freemiumMaxUsers: number;
  freemiumMonths: number;
  contractMonths: number;
  gstPercent: number;
  annualPerUser: number;
  annualPerUserWithGst: number;
}

/** Mirrors the backend seed — rendered only if the backend is unreachable. */
export const FALLBACK_SITE_CONFIG: SiteConfig = {
  brand: {
    nameLight: 'Globiz',
    nameAccent: 'HR',
    tagline: 'A complete HR management solution',
    aboutText:
      'All-in-one HR software for Indian businesses: attendance, leave, shifts, EPF/ESI/PT/TDS payroll and automated payslips.',
    companyLegalName: 'GlobizHub India Pvt Ltd',
    companyUrl: 'https://globizhub.com/',
    complianceNote: '100% Indian Statutory Compliant • EPF, ESIC, PT, TDS',
    loginLogoUrl: '',
    sidebarLogoUrl: '',
    faviconUrl: '',
  },
  app: {
    playStoreUrl: '',
    appStoreUrl: '',
    appBannerUrl: '',
    eyebrow: 'MOBILE APP',
    heading: 'GlobizHR goes wherever your people go',
    downloadCtaText:
      'Download the GlobizHR mobile app to clock in, apply for leave, check shifts and download payslips from anywhere. Same account, same data — on iOS and Android.',
    downloadNote: 'Free for every GlobizHR user — just sign in with your work account.',
    showOnLogin: true,
  },
  seo: {
    title: 'GlobizHR – HRMS, Payroll & Attendance Software for India',
    titleTemplate: '%s | GlobizHR',
    description:
      'Run HR, attendance and payroll from one simple system. Manage employee records, track time and overtime, approve leave, plan shifts and run payroll with automatic payslips. Built for Indian compliance.',
    keywords:
      'HRMS India, payroll software, attendance tracking, leave management, shift scheduling, EPF, ESIC, professional tax, TDS, payslips, GlobizHR',
    ogImage: '/globizhr-logo.png',
    canonicalUrl: '',
    robots: 'index, follow',
    twitterHandle: '',
    googleSiteVerification: '',
  },
  header: {
    menuItems: [
      { id: 'm1', label: 'Core HR', href: '#core-hr' },
      { id: 'm2', label: 'Attendance & Leaves', href: '#attendance' },
      { id: 'm3', label: 'Payroll Engine', href: '#payroll' },
      { id: 'm4', label: 'Shifts & Hub', href: '#operations' },
      { id: 'm5', label: 'Pricing', href: '#pricing' },
      { id: 'm6', label: 'FAQ', href: '#faq' },
      { id: 'm7', label: 'Contact Us', href: '/contact' },
    ],
    signInLabel: 'Sign In',
    signInHref: '/login',
    ctaLabel: 'Start Free',
    ctaHref: '/register/wizard',
  },
  hero: {
    badge: 'HR, Payroll & Attendance for growing Indian teams',
    badgeBold: 'Payroll • Attendance • Shifts • Onboarding',
    titleLine1: 'Run HR, attendance and payroll from one',
    titleHighlight: 'simple system',
    subtitle:
      'Manage employee records, track time and overtime, approve leave, plan shifts and run payroll with automatic payslips. Built for Indian compliance.',
    primaryCtaLabel: 'Start Free',
    primaryCtaHref: '/register',
    secondaryCtaLabel: 'Book a Free Demo',
    secondaryCtaHref:
      'https://wa.me/918402010207?text=Hi%20GlobizHR%20team%2C%20I%20would%20like%20to%20request%20a%20demo%20of%20the%20platform.',
    bullets: ['No credit card', 'Free for up to 5 users', 'Setup in minutes'],
    highlights: [
      { icon: 'clock', title: 'Accurate Attendance', text: 'Clock-in, breaks and overtime, recorded automatically' },
      { icon: 'banknote', title: '1-Click Payroll', text: 'Salary components and payslips, ready in seconds' },
      { icon: 'swap', title: 'Shift Management', text: 'Rosters and peer shift swaps, approved in one tap' },
      { icon: 'user-plus', title: 'Easy Onboarding', text: 'A 10-step wizard to set up your company' },
    ],
  },
  sections: [
    { id: 's1', type: 'steps', visible: true },
    { id: 's2', type: 'core-hr', visible: true },
    { id: 's3', type: 'attendance', visible: true },
    { id: 's4', type: 'payroll', visible: true },
    { id: 's5', type: 'compliance', visible: true },
    { id: 's6', type: 'operations', visible: true },
    { id: 's7', type: 'mobile', visible: true },
    { id: 's9', type: 'security', visible: true },
    { id: 's10', type: 'pricing', visible: true },
    { id: 's11', type: 'faq', visible: true },
    { id: 's12', type: 'cta', visible: true },
  ],
  footer: {
    tagline: 'A complete HR management solution',
    aboutText:
      'All-in-one HR software for Indian businesses: attendance, leave, shifts, EPF/ESI/PT/TDS payroll and automated payslips.',
    contact: {
      addressLines: [
        'NO 594/4/2, First Floor, Opp. to BDS Nagar, RK Nagar 2,',
        'Kothanur Main Road, Bengaluru – 560077, Karnataka',
      ],
      email: 'support@globizhr.com',
      whatsappNumber: '918402010207',
      whatsappDemoMessage: 'Hi GlobizHR team, I would like to request a demo of the platform.',
      whatsappEnterpriseMessage: 'Hi GlobizHR team, I would like to inquire about enterprise pricing.',
      complianceNote: '100% Indian Statutory Compliant • EPF, ESIC, PT, TDS',
    },
    columns: [
      {
        id: 'c1',
        title: 'Core Modules',
        links: [
          { id: 'l1', label: 'Employee Directory', href: '#core-hr' },
          { id: 'l2', label: 'Time & Attendance', href: '#attendance' },
          { id: 'l3', label: 'Leave Management', href: '#attendance' },
          { id: 'l4', label: 'Shift Scheduling', href: '#shifts' },
          { id: 'l5', label: 'Peer Shift Swaps', href: '#shifts' },
        ],
      },
      {
        id: 'c2',
        title: 'Payroll & Hub',
        links: [
          { id: 'l1', label: '1-Click Payroll Run', href: '#payroll' },
          { id: 'l2', label: 'Payslip Downloads', href: '#payroll' },
          { id: 'l3', label: 'Task Management', href: '#shifts' },
          { id: 'l4', label: 'Document Vault', href: '#shifts' },
          { id: 'l5', label: 'Statutory EPF & ESI', href: '#compliance' },
        ],
      },
      {
        id: 'c3',
        title: 'Company & Help',
        links: [
          { id: 'l1', label: 'Pricing', href: '#pricing' },
          { id: 'l2', label: 'Book a Demo', href: 'https://wa.me/918402010207', external: true },
          { id: 'l3', label: 'Contact Us', href: '/contact' },
          { id: 'l4', label: 'Security', href: '#security' },
          { id: 'l5', label: 'FAQ', href: '#faq' },
          { id: 'l6', label: 'Employee Portal', href: '/login' },
        ],
      },
      {
        id: 'c4',
        title: 'Legal',
        links: [
          { id: 'l1', label: 'Careers & Open Jobs', href: '/careers' },
          { id: 'l2', label: 'Privacy Policy', href: '/privacy' },
          { id: 'l3', label: 'Terms & Conditions', href: '/terms' },
          { id: 'l4', label: 'Refund Policy', href: '/refund-policy' },
        ],
      },
    ],
    social: [
      { id: 's1', platform: 'linkedin', url: 'https://www.linkedin.com/company/globizhub-india', visible: true },
      { id: 's2', platform: 'instagram', url: 'https://www.instagram.com/globizhub', visible: true },
      { id: 's3', platform: 'facebook', url: 'https://www.facebook.com/globizhub', visible: true },
    ],
    copyright: '© {year} GlobizHR. All rights reserved.',
    legalNote: 'A product of GlobizHub India Pvt Ltd.',
    legalUrl: 'https://globizhub.com/',
    showBackToTop: true,
    backToTopLabel: 'Back to top',
  },
};

export const FALLBACK_PRICING: PublicPricing = {
  currency: 'INR',
  pricePerUserPerMonth: 49,
  freemiumMaxUsers: 5,
  freemiumMonths: 3,
  contractMonths: 12,
  gstPercent: 18,
  annualPerUser: 588,
  annualPerUserWithGst: 693.84,
};

export function waMe(number: string, message?: string): string {
  const n = (number || '').replace(/[^0-9]/g, '');
  return message
    ? `https://wa.me/${n}?text=${encodeURIComponent(message)}`
    : `https://wa.me/${n}`;
}
