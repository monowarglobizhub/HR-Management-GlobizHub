/**
 * Default public site configuration + seeded CMS pages.
 *
 * Content mirrors the live GlobizHR marketing site
 * (https://hr-management-globiz-hub-manas-projects-8179c84e.vercel.app):
 * contact details, WhatsApp demo numbers, social links, address and
 * compliance copy are all seeded here so the DB starts in sync with
 * production. Everything below is editable from the Super Admin console
 * (Platform Admin -> CMS).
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

export interface SiteSection {
  id: string;
  type:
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

export const DEFAULT_SITE_CONFIG: SiteConfig = {
  brand: {
    nameLight: 'Globiz',
    nameAccent: 'HR',
    tagline: 'A complete HR management solution',
    aboutText:
      'All-in-one HR software for Indian businesses: attendance, leave, shifts, EPF/ESI/PT/TDS payroll and automated payslips.',
    companyLegalName: 'GlobizHub India Pvt Ltd',
    companyUrl: 'https://globizhub.com/',
    complianceNote: '100% Indian Statutory Compliant • EPF, ESIC, PT, TDS',
  },
  seo: {
    title: 'GlobizHR – HRMS, Payroll & Attendance Software for India',
    titleTemplate: '%s | GlobizHR',
    description:
      'Run HR, attendance and payroll from one simple system. Manage employee records, track time and overtime, approve leave, plan shifts and run payroll with automatic payslips. Built for Indian compliance.',
    keywords:
      'HRMS India, payroll software, attendance tracking, leave management, shift scheduling, EPF, ESIC, professional tax, TDS, payslips, HR software Bengaluru, GlobizHR',
    ogImage: '/globizhr-logo.png',
    canonicalUrl: '',
    robots: 'index, follow',
    twitterHandle: '',
    googleSiteVerification: '',
  },
  header: {
    menuItems: [
      { id: 'm-core-hr', label: 'Core HR', href: '#core-hr' },
      { id: 'm-attendance', label: 'Attendance & Leaves', href: '#attendance' },
      { id: 'm-payroll', label: 'Payroll Engine', href: '#payroll' },
      { id: 'm-shifts', label: 'Shifts & Hub', href: '#operations' },
      { id: 'm-pricing', label: 'Pricing', href: '#pricing' },
      { id: 'm-faq', label: 'FAQ', href: '#faq' },
      { id: 'm-contact', label: 'Contact Us', href: '/contact' },
    ],
    signInLabel: 'Sign In',
    signInHref: '/login',
    ctaLabel: 'Start Free',
    ctaHref: '/register/wizard',
  },
  hero: {
    badge: 'Modern Workforce Operating Platform',
    badgeBold: 'Payroll • Attendance • Shifts • Onboarding',
    titleLine1: 'HR, Payroll & Attendance for growing Indian teams',
    titleHighlight: 'Run HR, attendance and payroll from one simple system',
    subtitle:
      'Manage employee records, track time and overtime, approve leave, plan shifts and run payroll with automatic payslips. Built for Indian compliance.',
    primaryCtaLabel: 'Start Free',
    primaryCtaHref: '/register/wizard',
    secondaryCtaLabel: 'Book a Free Demo',
    secondaryCtaHref: '#',
    bullets: ['No credit card', 'Free for up to 5 users', 'Setup in minutes'],
    highlights: [
      { icon: 'clock', title: 'Accurate Attendance', text: 'Clock-in, breaks and overtime, recorded automatically' },
      { icon: 'banknote', title: '1-Click Payroll', text: 'Salary components and payslips, ready in seconds' },
      { icon: 'swap', title: 'Shift Management', text: 'Rosters and peer shift swaps, approved in one tap' },
      { icon: 'user-plus', title: 'Easy Onboarding', text: 'A 10-step wizard to set up your company' },
    ],
  },
  sections: [
    { id: 'sec-steps', type: 'steps', visible: true },
    { id: 'sec-core-hr', type: 'core-hr', visible: true },
    { id: 'sec-attendance', type: 'attendance', visible: true },
    { id: 'sec-payroll', type: 'payroll', visible: true },
    { id: 'sec-compliance', type: 'compliance', visible: true },
    { id: 'sec-operations', type: 'operations', visible: true },
    { id: 'sec-mobile', type: 'mobile', visible: true },
    { id: 'sec-stats', type: 'stats', visible: true },
    { id: 'sec-security', type: 'security', visible: true },
    { id: 'sec-pricing', type: 'pricing', visible: true },
    { id: 'sec-faq', type: 'faq', visible: true },
    { id: 'sec-cta', type: 'cta', visible: true },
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
      whatsappDemoMessage:
        'Hi GlobizHR team, I would like to request a demo of the platform.',
      whatsappEnterpriseMessage:
        'Hi GlobizHR team, I would like to inquire about enterprise pricing.',
      complianceNote: '100% Indian Statutory Compliant • EPF, ESIC, PT, TDS',
    },
    columns: [
      {
        id: 'col-core-modules',
        title: 'Core Modules',
        links: [
          { id: 'l1', label: 'Employee Directory', href: '#core-hr' },
          { id: 'l2', label: 'Time & Attendance', href: '#attendance' },
          { id: 'l3', label: 'Leave Management', href: '#attendance' },
          { id: 'l4', label: 'Shift Scheduling', href: '#operations' },
          { id: 'l5', label: 'Peer Shift Swaps', href: '#operations' },
        ],
      },
      {
        id: 'col-payroll-hub',
        title: 'Payroll & Hub',
        links: [
          { id: 'l1', label: '1-Click Payroll Run', href: '#payroll' },
          { id: 'l2', label: 'Payslip Downloads', href: '#payroll' },
          { id: 'l3', label: 'Task Management', href: '#operations' },
          { id: 'l4', label: 'Document Vault', href: '#operations' },
          { id: 'l5', label: 'Statutory EPF & ESI', href: '#compliance' },
        ],
      },
      {
        id: 'col-company',
        title: 'Company & Help',
        links: [
          { id: 'l1', label: 'Pricing', href: '#pricing' },
          { id: 'l2', label: 'Book a Demo', href: 'https://wa.me/918402010207?text=Hi%20GlobizHR%20team%2C%20I%20would%20like%20to%20request%20a%20demo%20of%20the%20platform.', external: true },
          { id: 'l3', label: 'WhatsApp', href: 'https://wa.me/918402010207', external: true },
          { id: 'l4', label: 'Security', href: '#security' },
          { id: 'l5', label: 'Contact Us', href: '/contact' },
          { id: 'l6', label: 'FAQ', href: '#faq' },
          { id: 'l7', label: 'Support & Help', href: '/support' },
          { id: 'l8', label: 'Employee Portal', href: '/login' },
        ],
      },
      {
        id: 'col-legal',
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
      { id: 's-linkedin', platform: 'linkedin', url: 'https://www.linkedin.com/company/globizhub-india', visible: true },
      { id: 's-instagram', platform: 'instagram', url: 'https://www.instagram.com/globizhub', visible: true },
      { id: 's-facebook', platform: 'facebook', url: 'https://www.facebook.com/globizhub', visible: true },
      { id: 's-x', platform: 'x', url: '', visible: false },
      { id: 's-youtube', platform: 'youtube', url: '', visible: false },
    ],
    copyright: '© {year} GlobizHR. All rights reserved.',
    legalNote: 'A product of GlobizHub India Pvt Ltd.',
    legalUrl: 'https://globizhub.com/',
    showBackToTop: true,
    backToTopLabel: 'Back to top',
  },
};

/** Seeded editable custom pages (markdown). Slugs map to real URLs. */
export const SEED_CMS_PAGES: {
  slug: string;
  title: string;
  content: string;
  status: string;
  showInFooter: boolean;
  sortOrder: number;
  seoTitle: string;
  seoDescription: string;
}[] = [
  {
    slug: 'privacy',
    title: 'Privacy Policy',
    status: 'PUBLISHED',
    showInFooter: true,
    sortOrder: 10,
    seoTitle: 'Privacy Policy | GlobizHR',
    seoDescription: 'Privacy Policy for GlobizHR - A product of Globizhub India Pvt Ltd',
    content: [
      '## 1. Information We Collect',
      'GlobizHR, operated by **Globizhub India Pvt Ltd**, collects and processes corporate and personal information necessary to deliver enterprise HRMS, payroll, attendance, leave, shift scheduling, and statutory compliance management services.',
      'This information includes employee demographic records, identity credentials, contact details, attendance timestamps, leave requests, compensation benchmarks, and bank details for payroll direct deposit.',
      '## 2. Data Security & Storage',
      'All tenant database records are strictly isolated using multi-tenant architecture and encrypted at rest using AES-256 and in transit via TLS 1.3. We do not sell, rent, or monetize employee records with external third-party data brokers.',
      '## 3. Contact & Inquiries',
      'If you have questions regarding this Privacy Policy or your personal data rights, please contact our Data Protection Officer:',
      '- **Globizhub India Pvt Ltd** — NO 594/4/2, First Floor, Opp. to BDS Nagar, RK Nagar 2, Kothanur Main Road, Bengaluru – 560077, Karnataka',
      '- Email: legal@globizhub.com | privacy@globizhr.com',
      '- Support: support@globizhr.com',
      '- WhatsApp: +91 84020 10207',
    ].join('\n\n'),
  },
  {
    slug: 'terms',
    title: 'Terms & Conditions',
    status: 'PUBLISHED',
    showInFooter: true,
    sortOrder: 20,
    seoTitle: 'Terms & Conditions | GlobizHR',
    seoDescription: 'Terms and Conditions for GlobizHR - A product of Globizhub India Pvt Ltd',
    content: [
      '## 1. Acceptance of Terms',
      'By registering for, accessing, or using the GlobizHR platform and related services provided by **Globizhub India Pvt Ltd**, you agree to be bound by these Terms and Conditions. If you are entering into this agreement on behalf of a company or other legal entity, you represent that you have the authority to bind such entity.',
      '## 2. Platform Licensing & Permitted Use',
      'Globizhub India Pvt Ltd grants the subscribing enterprise a non-exclusive, non-transferable right to access and utilize the cloud-based HRMS, payroll calculator, attendance geofencing, and employee directory modules in accordance with their purchased subscription tier.',
      '## 3. Account Responsibilities',
      'Subscribers are responsible for maintaining the confidentiality of their administrator and employee credentials, setting up role-based permissions, and ensuring lawful processing of workforce data.',
      '## 4. Subscription & Billing',
      'Paid plans are priced per active user per month on an annual contract, as published on the pricing page and controlled by the platform administrators. Freemium accounts are limited to the user count and duration configured by the platform. GST is levied as applicable on all invoices.',
    ].join('\n\n'),
  },
  {
    slug: 'refund-policy',
    title: 'Refund Policy',
    status: 'PUBLISHED',
    showInFooter: true,
    sortOrder: 30,
    seoTitle: 'Refund Policy | GlobizHR',
    seoDescription: 'Subscription and Refund Policy for GlobizHR - A product of Globizhub India Pvt Ltd',
    content: [
      '## 1. Free Plan & Evaluation',
      'GlobizHR offers a free plan (limited users and duration as configured by the platform administrators) allowing teams to test payroll, attendance, leave, and shift features without upfront financial commitment.',
      '## 2. Subscription Billing & Cancellations',
      'Paid subscriptions are billed in advance for the contracted term. You may cancel your organization subscription at any time from **Settings > Billing & Subscription**. Upon cancellation, your access remains active until the end of your prepaid billing period, with no subsequent charges.',
      '## 3. Refund Eligibility',
      'Refund requests submitted within 7 business days of an initial paid subscription renewal are eligible for review if platform service was materially interrupted or inaccessible. For refund inquiries, contact the billing desk:',
      '- **Globizhub India Pvt Ltd – Billing Desk**',
      '- Email: billing@globizhub.com | support@globizhr.com',
      '- WhatsApp: +91 84020 10207',
    ].join('\n\n'),
  },
  {
    slug: 'contact',
    title: 'Contact Us',
    status: 'PUBLISHED',
    showInFooter: true,
    sortOrder: 40,
    seoTitle: 'Contact Us | GlobizHR',
    seoDescription: 'Contact GlobizHR - sales, support and billing contact details, WhatsApp, address and office location.',
    content: [
      'Have a question about pricing, payroll compliance or a feature you need? The GlobizHR team is one message away.',
      '## Sales & Demo',
      'Book a guided demo on WhatsApp: **+91 84020 10207** — or use the "Book a Free Demo" button on the home page. We usually reply within one business day.',
      '## Support',
      '- Email: support@globizhr.com',
      '- In-app: raise a ticket from **Support & Help** inside the HRMS.',
      '## Billing',
      '- Email: billing@globizhub.com',
      '## Registered Office',
      '**Globizhub India Pvt Ltd**',
      'NO 594/4/2, First Floor, Opp. to BDS Nagar, RK Nagar 2,',
      'Kothanur Main Road, Bengaluru – 560077, Karnataka',
      '## Follow Us',
      '- [LinkedIn](https://www.linkedin.com/company/globizhub-india)',
      '- [Instagram](https://www.instagram.com/globizhub)',
      '- [Facebook](https://www.facebook.com/globizhub)',
    ].join('\n\n'),
  },
];
