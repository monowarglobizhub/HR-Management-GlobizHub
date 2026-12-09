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
    /** v3.8: super-admin branding assets — empty string = use built-in asset. */
    loginLogoUrl: string;
    sidebarLogoUrl: string;
    faviconUrl: string;
  };
  /**
   * v3.8: Mobile app download configuration. Shown in the landing "mobile"
   * section (badges + banner + CTA copy) and on the login page
   * (showOnLogin). Store URLs are maintained by the super admin — when a
   * URL is empty the corresponding badge is hidden instead of dead-linking.
   */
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
      { id: 'm-shifts', label: 'Shifts & Hub', href: '#shifts' },
      { id: 'm-pricing', label: 'Pricing', href: '#pricing' },
      { id: 'm-faq', label: 'FAQ', href: '#faq' },
    ],
    signInLabel: 'Sign In',
    signInHref: '/login',
    ctaLabel: 'Start Free',
    ctaHref: '/register',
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
    // Exact order of the original GlobizHR landing page (hrms-project-v1)
    { id: 'sec-steps', type: 'steps', visible: true },
    { id: 'sec-core-hr', type: 'core-hr', visible: true },
    { id: 'sec-attendance', type: 'attendance', visible: true },
    { id: 'sec-payroll', type: 'payroll', visible: true },
    { id: 'sec-compliance', type: 'compliance', visible: true },
    { id: 'sec-operations', type: 'operations', visible: true },
    { id: 'sec-mobile', type: 'mobile', visible: true },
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
          { id: 'l4', label: 'Shift Scheduling', href: '#shifts' },
          { id: 'l5', label: 'Peer Shift Swaps', href: '#shifts' },
        ],
      },
      {
        id: 'col-payroll-hub',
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
        id: 'col-company',
        title: 'Company & Help',
        links: [
          { id: 'l1', label: 'Pricing', href: '#pricing' },
          { id: 'l2', label: 'Book a Demo', href: 'https://wa.me/918402010207?text=Hi%20GlobizHR%20team%2C%20I%20would%20like%20to%20request%20a%20demo%20of%20the%20platform.', external: true },
          { id: 'l3', label: 'WhatsApp', href: 'https://wa.me/918402010207', external: true },
          { id: 'l9', label: 'About Us', href: '/about-us' },
          { id: 'l4', label: 'Security', href: '/security' },
          { id: 'l5', label: 'Contact Us', href: '/contact' },
          { id: 'l6', label: 'FAQ', href: '/faq' },
          { id: 'l7', label: 'Help Center', href: '/help-center' },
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

/**
 * Seeded editable custom pages (markdown) — EXACT copy of the original
 * GlobizHR legal pages (hrms-project-v1: /terms, /privacy, /refund-policy)
 * plus the contact page. Slugs map to real URLs rendered by /[slug] with
 * the legal-page design. All are fully editable from the Super Admin CMS.
 */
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
    slug: 'terms',
    title: 'Terms & Conditions',
    status: 'PUBLISHED',
    showInFooter: true,
    sortOrder: 10,
    seoTitle: 'Terms & Conditions | GlobizHR - GlobizHub India Pvt Ltd',
    seoDescription: 'Terms and Conditions for GlobizHR - A product of GlobizHub India Pvt Ltd',
    content: [
      'These terms are the agreement between you and **GlobizHub India Pvt Ltd** for using GlobizHR. By creating an account or using the platform, you agree to them. If you sign up for a company, you confirm you have the authority to accept these terms on its behalf.',
      '## 1. What you get',
      'We give your company a non-exclusive, non-transferable right to use GlobizHR (employee directory, attendance, leave, shifts, payroll, onboarding and the other modules in your plan) for your own internal business. You can\u2019t resell it, share your login with outsiders, or copy the software.',
      '## 2. Your account',
      'You are responsible for keeping admin and employee logins safe, setting the right permissions for your team, and making sure the data you enter is accurate and that you have the right to process it. Please tell us quickly if you think an account has been compromised.',
      '## 3. Your data stays yours',
      'Your company owns the data it puts into GlobizHR. We only use it to provide the service, as explained in our Privacy Policy. You can export it any time while your account is active and for 45 days after it ends.',
      '## 4. Fair use',
      'Please don\u2019t use GlobizHR to break the law, upload harmful files, try to get into other companies\u2019 data, or overload or disrupt the service.',
      '## 5. Plans and payment',
      'The Freemium plan is free for up to 5 users with verified business emails. The paid plan is ₹49 per user per month on the annual contract, invoiced for your active users, plus GST. Payments are handled by Razorpay. Prices may change with 30 days notice. See our Refund Policy for cancellations and refunds.',
      '## 6. Payroll is your responsibility',
      'GlobizHR calculates salaries, deductions and statutory items based on the settings and data you provide. Please review every payroll run before you approve it. You remain responsible for the final payments and for filing returns with the authorities.',
      '## 7. Availability and support',
      'We work hard to keep GlobizHR running smoothly, but we can\u2019t promise it will be uninterrupted or error-free. We will tell you in advance about planned maintenance where we can.',
      '## 8. Ending your subscription',
      'You can cancel any time. We may suspend or end an account for non-payment or serious breach of these terms, and we will give notice first unless there is a security risk.',
      '## 9. Limits on our liability',
      'To the extent the law allows, we are not liable for indirect or consequential losses, such as lost profits. Our total liability for any claim is limited to the fees you paid us in the 12 months before the claim.',
      '## 10. Governing law',
      'These terms are governed by the laws of India. Disputes will be handled in the courts of Bangalore, Karnataka.',
      '## 11. Changes and contact',
      'We may update these terms and will notify account owners of important changes. Questions? Write to [admin@globizhub.com](mailto:admin@globizhub.com).',
    ].join('\n\n'),
  },
  {
    slug: 'privacy',
    title: 'Privacy Policy',
    status: 'PUBLISHED',
    showInFooter: true,
    sortOrder: 20,
    seoTitle: 'Privacy Policy | GlobizHR - GlobizHub India Pvt Ltd',
    seoDescription: 'Privacy Policy for GlobizHR - A product of GlobizHub India Pvt Ltd',
    content: [
      'GlobizHR is built and run by **GlobizHub India Pvt Ltd** ("we", "us"). This page explains, in plain words, what information we handle, why, and what you can do about it.',
      '## Who is who',
      'In most cases, your company (the one that signed up for GlobizHR) decides what employee information goes into the platform. We store and process it on the company\u2019s behalf to run HR, attendance, leave, shifts and payroll. For information about people who visit our website or sign up for an account, we decide how it is used.',
      '## What we collect',
      '- **Account details:** name, work email, phone number, company name.',
      '- **Employee records your company adds:** contact details, ID details, job role, department, emergency contacts.',
      '- **Work records:** clock-in and clock-out times, breaks, overtime, leave requests, location data captured at clock-in, shift rosters and swaps.',
      '- **Payroll details:** salary structure, deductions, payslips and bank account details used to run payroll.',
      '- **Documents:** files and IDs uploaded to the document vault.',
      '- **Technical data:** device, browser, IP address and activity logs, used for security and to keep the service running.',
      '## Why we use it',
      'To run the service you signed up for, to process payroll and statutory compliance (EPF, ESI, PT, TDS), to keep accounts secure, to send billing and support messages, and to improve the product. That\u2019s it.',
      '## What we never do',
      'We do not sell or rent employee data, and we do not share it with data brokers.',
      '## Who we share it with',
      'Only with trusted providers who help us run GlobizHR, for example payment processing (Razorpay) and cloud hosting provided by Hostinger, and with authorities when the law requires it. These providers can use the data only to do their job for us.',
      '## How we protect it',
      'Each company\u2019s data is kept separate from every other company\u2019s. Data is encrypted when stored (AES-256) and while it travels (TLS). Access inside the platform is controlled by roles (Admin, HR Manager, Staff), and administrative actions are recorded in audit logs. No system is perfectly safe, but we take this seriously. If a breach affects your data, we will tell the affected company and the authorities as required by law.',
      '## How long we keep it',
      'While your account is active, and after that for 45 days so you can export your data. Some records, such as invoices and payroll data, may be kept longer where Indian law requires it. After that, we delete or anonymise it.',
      '## Your rights',
      'You can ask to see, correct, download or delete your personal data, and to withdraw consent where we rely on it. If you are an employee, please first contact your company\u2019s HR admin, since they control your records. You can also write to us and we will help. We will reply within 7 days.',
      'We use only the cookies needed to keep you signed in and the site working.',
      'GlobizHR is for workplaces and is not meant for anyone under 18.',
      '## Changes',
      'If we change this policy in a meaningful way, we will update the date above and notify account owners by email.',
      '## Contact & Grievances',
      '**GlobizHub India Pvt Ltd**',
      'No. 42, 3rd Floor, 100 Feet Road, Indiranagar',
      'Bengaluru, Karnataka \u2013 560038, India',
      '**Privacy and grievance contact:** [admin@globizhub.com](mailto:admin@globizhub.com)',
    ].join('\n\n'),
  },
  {
    slug: 'refund-policy',
    title: 'Refund Policy',
    status: 'PUBLISHED',
    showInFooter: true,
    sortOrder: 30,
    seoTitle: 'Refund Policy | GlobizHR - GlobizHub India Pvt Ltd',
    seoDescription: 'Subscription and Refund Policy for GlobizHR - A product of GlobizHub India Pvt Ltd',
    content: [
      'We want you to be sure before you pay, and fairly treated if something goes wrong.',
      '## Try before you pay',
      'Start with the free plan, or try the paid plan free for 7 days. No credit card is needed to start.',
      '## Billing',
      'Paid plans are billed annually in advance for active users. You can cancel any time from **Settings > Billing & Subscription**. After you cancel, you keep access until the end of the period you\u2019ve already paid for, and you won\u2019t be charged again.',
      '## When we\u2019ll refund',
      'If the platform was seriously unavailable or unusable during a paid period, you can ask for a refund within 7 business days of being charged (including renewals). We\u2019ll look at each request fairly and reply within 7 business days.',
      '## What isn\u2019t refunded',
      'Partial months after cancellation, and unused user seats, unless required by law.',
      '## How refunds are paid',
      'Approved refunds go back to the original payment method through Razorpay and usually reach you in 5\u201310 business days.',
      '## How to ask',
      'Email our billing desk at [admin@globizhub.com](mailto:admin@globizhub.com) with your company name, the invoice number and a short note on what went wrong.',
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
      'Kothanur Main Road, Bengaluru \u2013 560077, Karnataka',
      '## Follow Us',
      '- [LinkedIn](https://www.linkedin.com/company/globizhub-india)',
      '- [Instagram](https://www.instagram.com/globizhub)',
      '- [Facebook](https://www.facebook.com/globizhub)',
    ].join('\n\n'),
  },
  // ---- v3.10.0: full one-shot CMS seed — the four pages above plus the
  // company / help / faq / security pages below are all created in a single
  // seeding pass by platform-cms.service.ts on first load. ----
  {
    slug: 'about-us',
    title: 'About Us',
    status: 'PUBLISHED',
    showInFooter: true,
    sortOrder: 50,
    seoTitle: 'About Us | GlobizHR - GlobizHub India Pvt Ltd',
    seoDescription: 'About GlobizHR and GlobizHub India Pvt Ltd - why we build simple, affordable HR software for Indian businesses.',
    content: [
      '**GlobizHR** is a product of **GlobizHub India Pvt Ltd**, built in Bengaluru for Indian businesses that want HR, attendance and payroll done properly — without enterprise price tags or six-month implementations.',
      '## Why we exist',
      'Most small and mid-sized companies in India still run HR on spreadsheets and WhatsApp. Salaries are calculated by hand, EPF and ESIC filings are rushed at the last minute, and employees have no idea how many leaves they have left. We built GlobizHR to fix exactly that: one system where clock-ins, leaves, shifts, documents and payroll simply work together.',
      '## What we believe',
      '- **Simple beats powerful-but-complicated.** If an HR manager needs training to run payroll, the software has failed.',
      '- **Pricing should be honest.** Our paid plan is ₹49 per user per month on the annual contract — no setup fees, no per-payslip charges, no surprise add-ons.',
      '- **Compliance is not optional.** EPF, ESIC, professional tax and TDS are computed on every payroll run, with filing-ready ECR files and challans.',
      '- **Your data is yours.** Everything your company puts in stays yours, exportable any time, never sold or shared.',
      '## What we offer',
      'A complete HRMS: employee directory, biometric-friendly time and attendance, leave management, shift scheduling, document vault, task management, payroll with statutory compliance (EPF, ESI, PT, TDS), and a self-service employee portal on web and mobile.',
      '## Where we are',
      'Our registered office is in Bengaluru, Karnataka. We serve companies across India — hospitals and clinics, schools, factories, retail chains, IT services and field-staff organisations.',
      '## Talk to us',
      'Write to [admin@globizhub.com](mailto:admin@globizhub.com), message us on [WhatsApp](https://wa.me/918402010207), or book a free demo — we usually reply within one business day.',
    ].join('\n\n'),
  },
  {
    slug: 'help-center',
    title: 'Help Center',
    status: 'PUBLISHED',
    showInFooter: true,
    sortOrder: 60,
    seoTitle: 'Help Center & Support | GlobizHR',
    seoDescription: 'Support, guides and quick answers for GlobizHR - attendance, leave, payroll, EPF and ESIC filings, billing and account help.',
    content: [
      'Find quick answers below. If you are stuck, raise a ticket from **Support & Help** inside the HRMS or message us on WhatsApp at **+91 84020 10207** — support is free on every plan, including Freemium.',
      '## Getting started',
      '- **Set up your company:** the 10-step wizard runs on first login — company details, departments, branches, salary components, leave policies and employee invites.',
      '- **Invite employees:** add them one by one or bulk-import a spreadsheet; each employee gets a set-password link on their phone or email.',
      '- **Run your first payroll:** Payroll → Admin → New Run. The system computes salaries, deductions, EPF, ESIC and TDS automatically.',
      '## Attendance & leave',
      '- Employees clock in from the web portal or mobile app; geofence and device rules are set by your admin.',
      '- Leave balances update automatically as approvals happen; annual allocation follows the policy you configure.',
      '- Shift swaps go to a manager for approval — no more WhatsApp chaos.',
      '## Payroll & statutory filings',
      '- **PF & ESIC:** after each payroll run, open **Payroll → Statutory Compliance**. "Calculate Snapshot" stores the month\u2019s contributions, the **Challans & Calc** tab gives you the A/c-wise EPFO challan (A/c 1, 2, 10, 21, 22) and ESIC contribution summary ready to key into the portals, and the official **EPFO ECR (.txt)** and **ESIC (.csv)** files download one click each.',
      '- **Due dates:** contributions for a month are due by the **15th of the following month** on both portals.',
      '- **Payslips:** employees download their own payslips from the portal; admins can email them in bulk.',
      '## Billing & subscription',
      '- Manage your plan, seats and invoices under **Settings → Billing**.',
      '- Refunds and cancellations follow our [Refund Policy](/refund-policy).',
      '## Contact',
      '- Support: support@globizhr.com · Billing: billing@globizhub.com',
      '- Sales & demos: [WhatsApp +91 84020 10207](https://wa.me/918402010207)',
    ].join('\n\n'),
  },
  {
    slug: 'faq',
    title: 'FAQ',
    status: 'PUBLISHED',
    showInFooter: true,
    sortOrder: 70,
    seoTitle: 'Frequently Asked Questions | GlobizHR',
    seoDescription: 'Answers to common questions about GlobizHR pricing, data security, payroll, EPF/ESIC filings, attendance and employee portal.',
    content: [
      '## Pricing & plans',
      '**Is there a free plan?** Yes — Freemium is free for up to 5 users with verified business emails, with core HR and attendance included.',
      '**How much does the paid plan cost?** ₹49 per user per month on the annual contract, billed annually for active users, plus GST. No setup or implementation fees.',
      '**Can I change my plan later?** Yes, upgrades and downgrades happen from Settings → Billing and are prorated.',
      '## Payroll & compliance',
      '**Does GlobizHR calculate EPF and ESIC?** Yes. PF is computed at 12% employee share on wages capped at the statutory ₹25,000 ceiling, with the 8.33% EPS employer share capped at ₹2,083, EDLI and admin charges per current rules. ESIC applies 0.75% employee and 3.25% employer shares on gross wages up to ₹21,000 (₹25,000 for employees with disability), with the ₹176 daily-wage employee-share exemption.',
      '**Can I file directly from the system?** You download the official EPFO ECR (.txt) and ESIC (.csv) files and the A/c-wise challan breakup, upload/pay on the government portals, then record the TRRN and payment reference back in GlobizHR so everything stays audited.',
      '**What about professional tax and TDS?** PT is configured per state; TDS under Section 192 is computed on the salary structure, and Form 16 / Form 24Q outputs are generated.',
      '## Data & security',
      '**Where is my data stored?** On encrypted cloud infrastructure (hosted with Hostinger), with per-company data isolation, TLS in transit and AES-256 at rest. See our [Security](/security) page.',
      '**Can we export our data?** Yes — export any time while your account is active, plus 45 days after it ends. Your data is never sold or shared.',
      '**Is sensitive data like UAN and bank accounts protected?** Yes — statutory IDs and bank details are encrypted in the database and only visible to roles you authorise.',
      '## Attendance & employees',
      '**Does it work for field staff?** Yes — mobile clock-in with optional geofence, and a field-staff mode that admins can enable.',
      '**Can employees see their own records?** Yes — the self-service portal shows attendance, leave balances, payslips, loans and documents; employees only ever see their own data.',
      '**How do employees clock in without email?** Admins can issue a username and password directly — email is optional for staff like security guards.',
      '## Still stuck?',
      'Write to [support@globizhr.com](mailto:support@globizhr.com) or see the [Help Center](/help-center).',
    ].join('\n\n'),
  },
  {
    slug: 'security',
    title: 'Security',
    status: 'PUBLISHED',
    showInFooter: true,
    sortOrder: 80,
    seoTitle: 'Security | GlobizHR',
    seoDescription: 'How GlobizHR protects your HR and payroll data - encryption, access control, audit logs, backups and responsible disclosure.',
    content: [
      'HR data is some of the most sensitive information a company holds — salaries, Aadhaar and PAN numbers, bank accounts, health records. Here is exactly how we protect it.',
      '## Encryption everywhere',
      '- **In transit:** every connection to GlobizHR runs over TLS (HTTPS). Plain-HTTP traffic is rejected.',
      '- **At rest:** the database and document storage are encrypted with AES-256.',
      '- **Sensitive fields:** statutory IDs (UAN, ESIC IP), bank account numbers and Aadhaar/PAN values are additionally encrypted inside the database, so a database dump alone never exposes them.',
      '## Access control',
      '- Every company\u2019s data is logically isolated from every other company\u2019s.',
      '- Role-based permissions (Owner, HR Head, Manager, Employee) decide who sees what, down to individual modules and branches.',
      '- Session tokens expire; password resets use single-use, time-limited tokens.',
      '## Audit trails',
      'Administrative actions — salary changes, employee edits, payroll approvals, permission changes — are recorded in audit logs with who, what and when, visible to admins under Settings → Audit Logs.',
      '## Infrastructure',
      'GlobizHR is hosted on managed cloud infrastructure (Hostinger) with automated backups, firewall rules and DDoS protection. Payroll computations are immutable once approved: corrections create a new version, the old numbers stay auditable.',
      '## Payments',
      'Card and net-banking payments are processed by **Razorpay** (PCI-DSS compliant). GlobizHR never stores your card details.',
      '## Reporting a vulnerability',
      'Found something? Email [admin@globizhub.com](mailto:admin@globizhub.com) with details. We take every report seriously and respond within 2 business days. We ask you to give us a reasonable window to fix issues before public disclosure.',
      '## Compliance questions',
      'For DPDP Act or contractual security questionnaires, write to [admin@globizhub.com](mailto:admin@globizhub.com) — see also our [Privacy Policy](/privacy).',
    ].join('\n\n'),
  },
];

