/**
 * GlobizHR — LEGAL PAGES SEED (scripts/seed-legal.ts)
 *
 * Seeds the platform legal documents surfaced at GET /legal (public, no auth)
 * and editable at /platform/legal (super-admin). Content is REAL, substantive
 * India-SaaS legal copy — but it is TEMPLATE copy prepared for the CEO to hand
 * to qualified counsel; each page carries a "TEMPLATE" banner and a
 * "Last updated: December 2026" line.
 *
 * IDEMPOTENT: upsert by slug. Re-runs are safe — if the stored content is
 * unchanged the page is skipped (version preserved); if the copy in this file
 * has been edited, the stored page is updated and its version auto-increments.
 *
 * Run:   bun scripts/seed-legal.ts        (from hrms-backend/)
 * Env:   reads hrms-backend/.env (DATABASE_URL) — same convention as
 *        scripts/seed.js / prisma/master-seed.ts. Requires `prisma generate`.
 */

import * as dotenv from 'dotenv';
import { resolve } from 'path';
dotenv.config({ override: true, path: resolve(__dirname, '../.env') });

import { PrismaClient } from '../generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const TEMPLATE_BANNER =
  'TEMPLATE — Starter legal copy shipped with GlobizHR v3.19.0. Have qualified legal counsel review and adapt this document before relying on it in production. Last updated: December 2026.';

export interface SeedPage {
  slug: string;
  title: string;
  content: string;
}

export const LEGAL_PAGES: SeedPage[] = [
  // ─────────────────────────────────────────────────────────────────────────
  {
    slug: 'terms-of-service',
    title: 'Terms of Service',
    content: `${TEMPLATE_BANNER}

These Terms of Service ("Terms") govern your access to and use of the GlobizHR human resource management platform (the "Service"), operated by GlobizHR ("we", "us", "our") from Chennai, Tamil Nadu, India. By creating an account, subscribing to a plan, or allowing your employees to use the Service, you ("Customer" or "Employer") agree to be bound by these Terms. If you are entering into these Terms on behalf of a company or other legal entity, you represent that you have the authority to bind that entity. This agreement is an electronic record under the Information Technology Act, 2000 and does not require any physical or digital signature; it is a binding contract under the Indian Contract Act, 1872.

SUBSCRIPTION TIERS AND ACCOUNTS. The Service is offered on the subscription tiers displayed at sign-up and in your billing console (for example, a free trial, a freemium tier, and paid PRO and ENTERPRISE tiers), each with its own limits on employee count, modules, and storage as described in your plan entitlements. Paid subscriptions run on the billing cycle you select (monthly or annual) and renew automatically at the end of each cycle unless cancelled before the renewal date, as further described in our Refund Policy. You are responsible for keeping your billing information current and for all applicable taxes, including GST. Each Customer may create administrator and employee accounts as permitted by its plan. Accounts are personal to the named user; sharing a single login between multiple people is prohibited under our Acceptable Use Policy. You must keep passwords confidential, use strong credentials, and notify us immediately of any unauthorised access. We may suspend accounts that we reasonably believe have been compromised or are being used in breach of these Terms.

EMPLOYER RESPONSIBILITY FOR EMPLOYEE DATA. As the Customer, your organisation decides what employee data is collected and how the Service is configured. For all personal data about your employees, trainees, and candidates that you or they place into the Service, you are the data fiduciary (controller) under the Digital Personal Data Protection Act, 2023 ("DPDP Act") and applicable labour and establishment laws, and we process that data solely on your documented instructions as a data processor. This means you are responsible for: (a) giving employees and candidates any notices and obtaining any consents required under Indian law before their data is uploaded; (b) the accuracy, lawfulness, and minimisation of the data you upload, including special-category or sensitive personal data used only for legitimate employment purposes such as payroll, statutory contributions, and leave administration; (c) configuring access controls within your organisation so data is visible only to authorised roles; and (d) responding to employee requests to access, correct, or erase their data, for which we provide you self-service tooling. We never sell employee data and we do not use your employee data to advertise to anyone. Our own processing of that data, our security practices, and your rights are described in our Privacy Policy and Security Practice documents, which form part of these Terms.

ACCEPTABLE USE. You agree to use the Service lawfully and only for genuine human-resource purposes, and to comply at all times with our Acceptable Use Policy. In particular, you must not process personal data without a lawful basis, upload special-category data beyond genuine employment needs, share accounts, attempt to access other tenants' data, probe or stress-test the platform without written permission, or use the Service to harass, defame, or discriminate against any person. We may investigate suspected violations and, where a violation is confirmed or reasonably suspected and unremedied, suspend or terminate the offending account.

SERVICE AVAILABILITY AND CHANGES. We aim for high availability of the Service but we do not promise uninterrupted or error-free operation. We may add, change, or retire features; material reductions to paid functionality will be communicated in advance where practicable. Maintenance windows, if required, will be scheduled to minimise business-hours impact. Planned downtime and incidents of which we become aware are communicated through the status channels in your admin console.

TERMINATION. You may stop using the Service and cancel your subscription at any time from your billing console; cancellation stops future renewals and your access continues to the end of the paid term. We may suspend or terminate your account for material breach of these Terms (including non-payment beyond any grace period, or a serious violation of the Acceptable Use Policy) after giving written notice and a reasonable opportunity to cure where the breach is curable. On termination by either party, we will make the Customer's tenant data available for export for a limited window (as described in the Privacy Policy), after which the data is deleted from production systems and expired from backups in the ordinary course.

INTELLECTUAL PROPERTY AND LIABILITY. We retain all rights in the Service, software, trademarks, and documentation. You retain all rights in your organisation's data. The Service is provided "as is" to the maximum extent permitted by law, and, except for the express obligations in these Terms, we exclude warranties of merchantability and fitness for a particular purpose. To the maximum extent permitted by applicable law, our aggregate liability arising out of or relating to the Service in any twelve-month period is limited to the subscription fees you paid us for that period, and neither party is liable for indirect, incidental, special, or consequential damages, or lost profits or data (save where such limitation is void under law).

GOVERNING LAW AND JURISDICTION. These Terms are governed by the laws of India. Subject to the arbitration note below, the courts of Chennai, Tamil Nadu have exclusive jurisdiction over any dispute arising out of or relating to these Terms or the Service. The parties will first attempt good-faith resolution for thirty days from a written notice of dispute; failing resolution, disputes may be referred to arbitration under the Arbitration and Conciliation Act, 1996, seated in Chennai, in English, before a sole arbitrator, and the arbitral award may be enforced in any court of competent jurisdiction.

CHANGES AND CONTACT. We may update these Terms from time to time; the version and last-updated line on this page show the current text, and material changes are announced to account administrators in advance of renewal. Continued use after the effective date of a change constitutes acceptance. Questions about these Terms can be sent to the contact address published on our website or raised through the support channel in your admin console.`,
  },

  // ─────────────────────────────────────────────────────────────────────────
  {
    slug: 'privacy-policy',
    title: 'Privacy Policy',
    content: `${TEMPLATE_BANNER}

This Privacy Policy explains how GlobizHR ("we", "us") handles personal data on the GlobizHR human resource management platform. It is written to be consistent with the Digital Personal Data Protection Act, 2023 ("DPDP Act") and, until repealed or superseded, the Information Technology Act, 2000 read with the SPDI Rules, 2011. Last updated: December 2026.

WHO IS RESPONSIBLE FOR WHAT. There are two distinct roles on the platform. First, for data about our own customers, administrators, and website visitors, GlobizHR is the data fiduciary (controller): we decide why and how that data is processed, and this Policy describes that processing. Second, for personal data that an employer organisation and its employees place into their own workspace — employee profiles, attendance, leave, payroll, documents and the like — the employer is the data fiduciary and GlobizHR processes that data only on the employer's instructions as a data processor. For employee data, the employer's own privacy notice governs the employees; this Policy explains the safeguards we apply as the processor and the boundaries we will not cross.

DATA WE COLLECT. Account and organisation data: when you register or subscribe we collect the employer's name, work email, phone, billing details (including GST information) and the configuration of your workspace. Employee and candidate data: your organisation and its authorised users upload or cause to be captured identity and contact details, employment records, attendance punches and location checks, leave and shift information, salary structures and statutory identifiers (such as PAN, UAN, or ESIC numbers where payroll requires them), documents, and messages. Sensitive identifiers used for payroll are encrypted before storage as described under Security. Usage and device data: we log sign-ins, device identifiers used for attendance validation, IP addresses, and product-interaction events needed to secure the service and diagnose faults. Payment data: subscription payments are handled by our payment gateway partner; we store the payment reference and billing history, never full card credentials. We do not collect or buy personal data from data brokers.

PURPOSES AND LEGAL BASIS. We process customer account data to provide, secure, and support the Service, to bill subscriptions, and to send administrative notices — these are the purposes you request when you sign up and the legitimate uses recognised by the DPDP Act for providing the requested service. We process employee data solely to operate the features your employer configures: running payroll, computing attendance and leave, issuing statutory forms, and administering approvals — never for our own marketing or profiling. Where consent is the appropriate basis (for example, a job candidate applying through a careers page, or optional communications), we or the employer seek that consent and you can withdraw it as described below. We do not sell personal data, and we do not share it with third parties for their own advertising.

RETENTION. Customer account and billing records are retained while the subscription is active and for a short wind-down period afterwards for accounting and dispute resolution, in line with statutory book-keeping obligations. Employee data belongs to the employer: the employer controls retention through its workspace settings and exports, and when an employer instructs deletion or terminates its subscription, production data is deleted within our published window and expires from encrypted backups in the ordinary cycle. Application and security logs are retained for a limited period for fraud and incident investigation. Where Indian labour or tax law requires an employer to retain registers or records, that obligation rests on the employer; we provide the tooling to export what the law requires.

SECURITY. We protect personal data with defence-in-depth: TLS 1.2+ for data in transit; authenticated AES-256-GCM encryption at rest for sensitive personal identifiers (with per-record random IVs and authentication tags so tampering is detected); role-based access control inside each workspace; separate authentication for platform staff; audit logs of sensitive actions; and encrypted, regularly restored backups. More detail is published on our Security Practice page. No system is perfectly secure, and we operate a documented incident-response process as described there.

YOUR RIGHTS AND GRIEVANCE OFFICER. Under the DPDP Act you have the right to access, correct, and complete your data, to erasure, and to nominate another person to exercise your rights. If you are an employee or candidate, please raise these requests with your employer's HR contact, who controls your workspace and can action them directly from the admin console; we support the employer in fulfilling them. If you are a customer account holder or website visitor, write to our Grievance Officer at the address published on our website or raise a ticket through the support channel; we acknowledge grievances promptly and resolve them within the timelines contemplated by the Act and the Rules. If you are unsatisfied with our response you may escalate as the Act provides.

SHARING AND TRANSFERS. We share personal data only with the sub-processors needed to run the Service — cloud hosting, email delivery, payment collection, and error monitoring — under contracts that restrict them to processing on our (or the employer's) instructions, and we maintain the internal list of such providers. Data is hosted in India. Any cross-border transfer will comply with the DPDP Act's transfer restrictions and government notifications applicable at the time. We may also disclose data where compelled by Indian law, with judicial or statutory authority.

CHANGES. If this Policy changes materially we will update this page and announce the change to account administrators. The "Last updated" line above reflects the current version. Contact details for our Grievance Officer are published on the site and kept current with each release.`,
  },

  // ─────────────────────────────────────────────────────────────────────────
  {
    slug: 'refund-policy',
    title: 'Refund Policy',
    content: `${TEMPLATE_BANNER}

This Refund Policy applies to subscription fees paid for the GlobizHR platform. It should be read together with the Terms of Service and the pricing page in force at the time of your purchase. Subscription fees are quoted exclusive of GST; GST and other applicable taxes are charged as required by Indian tax law. Last updated: December 2026.

MONTHLY PLANS. Monthly subscriptions are billed in advance on the same calendar day of each month as the original purchase. Every new monthly subscription carries a seven (7) day money-back window: if you cancel within seven days of your first monthly charge and ask us in writing, we refund that first month's fee in full. After the seven-day window, monthly fees are non-refundable for the month already underway — the plan remains active until the end of the paid month, and cancellation stops the next renewal rather than cutting off access you have paid for. Renewal charges are covered by the same rule: a renewal can be cancelled any time before its renewal date, and once a renewal has run, that cycle is non-refundable except where a service failure described under Service Credits applies.

ANNUAL PLANS. Annual subscriptions are billed once for the full term. If you cancel within thirty (30) days of the initial annual purchase or of an annual renewal charge, we refund the unused portion of the term on a pro-rata basis: the refund equals the fee multiplied by the number of whole remaining months in the term, less payment-gateway transaction charges that are not returned to us, and less any discount or coupon benefit that was conditional on the annual commitment (so that cancelling early does not leave us worse off than the monthly price). Requests must reach us within the thirty-day window in writing from the registered billing contact. After thirty days, an annual plan cannot be refunded in cash; you may instead choose not to renew, and the plan simply expires at the end of the paid term. Downgrades applied mid-term take effect at the next renewal and do not generate a credit for the remainder of the current term.

COUPONS AND DISCOUNTED OFFERS. Coupons and promotional codes are honoured on the terms stated with the offer: they apply to the plan and billing cycle named in the offer, are valid for the stated window, are limited to one redemption per organisation per offer unless the offer says otherwise, cannot be exchanged for cash or credit, and cannot be combined with another coupon on the same invoice unless expressly permitted. Where a coupon grants free or discounted months, early cancellation of the discounted term may adjust the refund calculation as described above. We may withdraw or modify a promotion before it is redeemed by you; offers already applied to a paid invoice are unaffected. Coupons are also void where obtained through misrepresentation (for example, duplicate accounts to re-earn a first-time discount).

CANCELLATION STOPS RENEWAL. Cancelling from your billing console (or by written request from the registered billing email) turns off auto-renewal immediately. You keep full access until the end of the current paid term, after which the workspace moves to read-only unless you re-subscribe. Deleting the organisation or terminating the account is separate from cancellation and follows the data-export and deletion windows described in the Privacy Policy. Non-payment does not cancel a subscription: if an automatic renewal charge fails, our billing system retries within the grace period shown in the admin console, after which the account may be suspended until settled.

PER-EMPLOYEE ADJUSTMENTS AND ADD-ONS. Plans priced per employee are adjusted when your employee count crosses a plan threshold; additions are prorated to the current cycle and charged on the next invoice. These prorated adjustments and any add-on purchases are non-refundable once the cycle they belong to has started, because the underlying entitlements (modules, storage, seats) have been provisioned for that period.

PROCESSING REFUNDS. Refund requests go to the billing contact address published on our website or the billing section of your admin console, quoting your organisation name and the invoice number. Approved refunds are returned to the original payment method through our payment gateway within ten (10) to fifteen (15) business days, and a GST credit note is issued where the original invoice included GST, as required by GST law. Where a refund is required by an order of a court or consumer forum, or under the payment network's dispute rules, we comply with that outcome.

SERVICE CREDITS. If the platform suffers a sustained outage attributable to us (excluding scheduled maintenance and force majeure) in a paid month, raise a ticket within fifteen days of the incident; after validation we credit the affected invoice or extend the term, as the support team will confirm. Service credits are our remedy for availability issues and are not cash refunds. Chargebacks filed with a bank before contacting us may result in suspension of the workspace until resolved; we would always rather fix the problem first, so please write to us before disputing a charge.`,
  },

  // ─────────────────────────────────────────────────────────────────────────
  {
    slug: 'acceptable-use-policy',
    title: 'Acceptable Use Policy',
    content: `${TEMPLATE_BANNER}

This Acceptable Use Policy ("AUP") sets the rules for using the GlobizHR platform. It supplements the Terms of Service and applies to every user of a workspace — owners, HR administrators, managers, employees, and anyone else accessing the Service through an organisation's account. Last updated: December 2026.

LAWFUL PROCESSING ONLY. The platform must not be used to process personal data unlawfully. Every organisation is responsible for having a lawful basis under the Digital Personal Data Protection Act, 2023 for the personal data it uploads — typically the employee's consent obtained at hire, or the legitimate employment uses the Act recognises — and for meeting its obligations under applicable labour, establishments, and welfare legislation such as the Minimum Wages Act, the Employees' Provident Funds and Miscellaneous Provisions Act, the Employees' State Insurance Act, the Contract Labour (Regulation and Abolition) Act where relevant, and the Shops and Establishments Act of the organisation's state. Do not use the Service to discriminate against or harass any person, to defame anyone, to send unsolicited bulk messages through the announcement, messaging, or email features, or for any purpose that is illegal under Indian law, including the Information Technology Act, 2000 and the rules under it.

SPECIAL-CATEGORY AND SENSITIVE DATA LIMITS. Upload special-category or sensitive personal data only where it is genuinely needed for employment administration, and no more than that. This means: health or disability information only where required for leave, insurance, or statutory benefits (for example ESI-related medical leave); biometric or precise location data only where used for the attendance features the organisation has configured and communicated to employees, and in compliance with applicable rules on biometric data; and no uploading of data that employment administration does not require — criminal-history records, political or religious beliefs or affiliations, caste or community details, sexual orientation, or genetic data — unless a specific legal obligation requires it and the organisation has documented that basis. Never attempt to re-identify anonymised data, to infer sensitive attributes about employees from the data available, or to use platform data to build profiles for purposes outside the employment relationship. Monitor and access employee data only as your role requires: managers must not read payslips or medical documents of employees who do not report to them, and administrators must not browse records without an operational reason.

ACCOUNT SHARING PROHIBITION. Each account belongs to one named person. Sharing logins between colleagues — including "the HR mailbox password" or a shared manager account — is prohibited because it destroys accountability and breaks the audit trail that protects everyone. Use the role and permission features instead of shared accounts; the platform supports multiple named users with fine-grained designation-based permissions. Do not transfer accounts between people when staffing changes; create the new user and deactivate the old one. You must not resell, sub-license, or provide the Service to third parties as if it were your own product, scrape the platform programmatically without written permission, or disclose benchmark results of the Service publicly without consent.

TECHNICAL ABUSE. Do not attempt to gain unauthorised access to the platform, other tenants' data, or platform staff tooling; do not probe, scan, or stress-test the infrastructure without a written authorisation from us; do not reverse-engineer the Service except as permitted by law; do not interfere with the attendance integrity features (for example, GPS or mock-location spoofing, device emulation, or punching in for a colleague), which constitute falsification of employment records and may also be dealt with under the employer's own disciplinary policy; and do not upload malware, exploit kits, or content that infringes anyone's intellectual property. Automated access is limited to the APIs and rate limits documented for your plan.

FAIR USE. Plan entitlements (employee counts, storage, message volumes, report exports) are measured per organisation. Sustained usage far outside the pattern of a plan of your size may be throttled, and we will contact you to upgrade rather than surprise-billing you. Storage of non-HR content (personal media backups, archives unrelated to employment) is not permitted.

ENFORCEMENT AND REPORTING. We may investigate suspected violations using the audit logs on the platform. Where a violation is confirmed we may warn, suspend the offending user or the whole workspace, remove unlawful content, and where necessary terminate the account under the Terms of Service; where the conduct may be unlawful we may preserve records and report to competent authorities. Report violations of this AUP — including by other users, by an employer, or by anyone abusing employee data — through the support channel or the abuse address published on our website; reports are handled confidentially. Security researchers: we welcome responsible disclosure of vulnerabilities through the same channel, ask that you avoid privacy violations and service degradation while testing, and we will not pursue good-faith research reported to us first.`,
  },

  // ─────────────────────────────────────────────────────────────────────────
  {
    slug: 'security-practice',
    title: 'Security Practice',
    content: `${TEMPLATE_BANNER}

This Security Practice describes, in plain terms, how the GlobizHR platform protects the data entrusted to it. It is a living document: controls evolve with the platform, and the "Last updated" line above reflects the current text. It supplements — and does not replace — the Privacy Policy and the Terms of Service. Last updated: December 2026.

ENCRYPTION. Data in transit is protected with TLS 1.2 or better on every endpoint, including employee mobile apps, with modern cipher suites and HSTS on web traffic. Sensitive personal identifiers stored by the platform — such as PAN, bank account details, UAN and ESIC numbers used for payroll — are encrypted at rest with authenticated AES-256-GCM: each record is encrypted with a fresh random 96-bit initialisation vector and carries a 128-bit authentication tag, so tampering or key mismatch is detected and decryption fails closed rather than returning corrupted data. Encryption keys are supplied from server-side environment configuration, are never stored in the database alongside the data they protect, and are rotatable independently of the data. Backups are encrypted, and older records encrypted with a predecessor algorithm are transparently re-secured through a documented backward-compatible path until fully migrated.

ACCESS CONTROL. Inside each organisation, access follows role-based access control: what a user can see and do is governed by their role and designation (for example, an employee sees their own payslips; a manager sees their team's attendance; HR sees the full workspace), and permissions are configurable per designation by the organisation's administrators. Platform staff are a strictly separate domain: staff sessions use dedicated platform credentials, carry an explicit platform flag, cannot be obtained with tenant credentials, and are denied tenant data access except through controlled support tooling. Sessions expire on a configurable timeout, devices can be bound so one employee equals one device for attendance where the employer enables it, mock-location detection is on by default, and all privileged actions run against a least-privilege database role. We practise least privilege internally as well — production access is limited to the engineers who need it and is logged.

AUDIT LOGS. The platform records audit trails for sensitive actions — logins, permission and payroll changes, document verification, exports, and administrative operations — with actor, timestamp, and request context. Organisations can turn audit logging on or off in settings, but we recommend keeping it enabled; for platform-side operations the equivalent internal logs are always on and cannot be disabled by tenants. Logs support the employer's internal investigations and, where required, statutory or disciplinary processes, and they are protected against casual tampering.

INFRASTRUCTURE AND APPLICATION HARDENING. The platform runs on a managed cloud environment in India, on patched operating systems and container images, behind firewall rules that expose only the application endpoints. Application hardening includes strict CORS (a locked-down allowed-origin list rather than wildcard), security headers via helmet, request throttling on authentication and sensitive endpoints, structured logging with PII redaction, dependency scanning and updates, and secrets management through environment configuration with no credentials in source code. New code goes through review; releases are deployed from built artifacts, not hand-edited servers.

BACKUPS AND RECOVERY. Databases are backed up automatically on a daily schedule with encrypted storage, retained for a rolling window (thirty days for point-in-time copies, longer for month-end archives), and restore procedures are tested on a routine basis — an untested backup is treated as no backup. Infrastructure is defined so that the service can be rebuilt onto fresh hosts from configuration and code. In a disaster, recovery targets are published in the service documentation and refined as the platform grows; the priority order is data integrity first, then availability.

INCIDENT NOTIFICATION. We run a documented incident-response process: detect, contain, eradicate, recover, and review. If a personal data breach affecting your organisation's data is confirmed, we notify the affected customer's designated administrator without undue delay and in any event targeting seventy-two hours from confirmation, with what happened, what data was involved, and what we have done; we then assist the employer — who, as the data fiduciary under the Digital Personal Data Protection Act, 2023, owns notification duties to the Data Protection Board and affected employees — with the facts, logs, and timelines needed to meet those obligations. Security issues can be reported at any time through the security contact published on our website; we ask researchers to follow the responsible-disclosure expectations in the Acceptable Use Policy.

SHARED RESPONSIBILITY. Security is a partnership: we secure the platform, and each organisation secures its own workspace — choosing sensible role permissions, deactivating leavers promptly, avoiding account sharing (prohibited outright), keeping billing and administrator contacts current, and ensuring employees are informed of how attendance and location data is used. No system, however well engineered, can promise absolute security; what we commit to is the layered controls above, honest and prompt communication when something goes wrong, and continuous improvement of the platform's defences.`,
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// SEED LOGIC (idempotent upsert by slug)
// ─────────────────────────────────────────────────────────────────────────────

function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

async function seedLegalPages(): Promise<void> {
  console.log('\n=== GlobizHR legal pages seed ===\n');
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL missing — copy .env.example to .env first.');
    process.exit(1);
  }

  let created = 0;
  let updated = 0;
  let unchanged = 0;

  for (const page of LEGAL_PAGES) {
    const words = countWords(page.content);
    if (words < 500) {
      console.error(
        `✗ ${page.slug}: seeded copy is only ${words} words (requirement: 500+). Fix the content before shipping.`,
      );
      process.exitCode = 1;
      return;
    }

    const existing = await prisma.legalPage.findUnique({
      where: { slug: page.slug },
      select: { id: true, version: true, content: true },
    });

    if (!existing) {
      await prisma.legalPage.create({
        data: {
          slug: page.slug,
          title: page.title,
          content: page.content,
          published: true,
          version: 1,
        },
      });
      created++;
      console.log(`  ✓ created  ${page.slug}  (v1, ${words} words)`);
    } else if (existing.content === page.content) {
      unchanged++;
      console.log(
        `  ✓ unchanged ${page.slug}  (v${existing.version}, ${words} words — content identical, version preserved)`,
      );
    } else {
      await prisma.legalPage.update({
        where: { id: existing.id },
        data: {
          title: page.title,
          content: page.content,
          version: existing.version + 1,
        },
      });
      updated++;
      console.log(
        `  ✓ updated  ${page.slug}  (v${existing.version} → v${existing.version + 1}, ${words} words)`,
      );
    }
  }

  console.log(
    `\n--- Legal pages: ${created} created, ${updated} updated, ${unchanged} unchanged (${LEGAL_PAGES.length} total) ---`,
  );
  console.log(
    'NOTE: All pages are TEMPLATE legal copy — the release notes ask the CEO to have counsel review before production use.\n',
  );
}

async function main() {
  await seedLegalPages();
}

// Only run when executed directly (`bun scripts/seed-legal.ts`); importing the
// file (e.g. to verify word counts) must not touch the database.
if (process.argv[1]?.endsWith('seed-legal.ts')) {
  main()
    .catch((e) => {
      console.error('Legal seed failed:', e.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}

