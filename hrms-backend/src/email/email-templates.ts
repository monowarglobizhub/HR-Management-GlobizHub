/**
 * Seeded default email templates for the whole HRMS.
 *
 * - Platform templates (companyId = null) are global fallbacks seeded at boot.
 * - A company can override any template from Settings -> Email & Templates;
 *   the override is stored as an EmailTemplate row scoped to that company.
 *
 * Placeholders use {{variableName}} syntax and are substituted at send time.
 * Every template ships with sane branded defaults so nothing breaks when an
 * admin clears a template.
 */

export interface DefaultEmailTemplate {
  key: string;
  name: string;
  description: string;
  subject: string;
  bodyHtml: string;
  variables: string;
}

const BRAND_HEADER = (title: string, accent: string) => `
  <tr>
    <td style="background-color:#0f172a;padding:22px 32px;text-align:center;">
      <h1 style="margin:0;font-size:20px;font-weight:800;letter-spacing:-0.3px;color:#ffffff;">GlobizHR</h1>
      <p style="margin:6px 0 0 0;color:#94a3b8;font-size:13px;">${title}</p>
    </td>
  </tr>`;

const wrap = (header: string, body: string) => `
<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;color:#1e293b;">
  <table style="width:100%;border-collapse:collapse;">${header}
    <tr><td style="padding:28px 32px;">
      ${body}
    </td></tr>
    <tr><td style="background-color:#f8fafc;padding:14px 32px;border-top:1px solid #e2e8f0;text-align:center;font-size:12px;color:#94a3b8;">
      This is an automated notification from your organisation's HRMS workspace.
    </td></tr>
  </table>
</div>`;

const actionButton = (url: string, label: string, color = '#f97316') =>
  url && url !== '{{actionUrl}}'
    ? `<div style="text-align:center;margin:26px 0 8px 0;">
        <a href="${url}" style="background-color:${color};color:#ffffff;text-decoration:none;padding:12px 28px;border-radius:8px;font-size:14px;font-weight:700;display:inline-block;">${label}</a>
      </div>`
    : '';

const detailTable = (rows: [string, string][]) =>
  `<table style="width:100%;border-collapse:collapse;margin:18px 0;font-size:14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;">
    ${rows
      .map(
        ([k, v]) =>
          `<tr><td style="padding:10px 16px;color:#64748b;border-bottom:1px solid #e2e8f0;width:40%;">${k}</td><td style="padding:10px 16px;font-weight:600;border-bottom:1px solid #e2e8f0;">${v}</td></tr>`,
      )
      .join('')}
  </table>`;

export const DEFAULT_EMAIL_TEMPLATES: DefaultEmailTemplate[] = [
  {
    key: 'LEAVE_REQUEST_SUBMITTED',
    name: 'Leave request submitted (acknowledgement)',
    description: 'Sent to the employee when they submit a leave request.',
    subject: 'Leave request submitted - {{leaveType}} from {{startDate}} to {{endDate}}',
    variables: 'employeeName,companyName,leaveType,startDate,endDate,totalDays,reason,statusUrl',
    bodyHtml: wrap(
      BRAND_HEADER('Leave Request Received', '#f97316'),
      `<p style="font-size:15px;margin-top:0;">Hi <strong>{{employeeName}}</strong>,</p>
       <p style="font-size:14px;color:#475569;line-height:1.6;">Your leave request has been submitted successfully and is now awaiting approval from your reporting manager.</p>
       ${detailTable([
         ['Company', '{{companyName}}'],
         ['Leave type', '{{leaveType}}'],
         ['Duration', '{{startDate}} to {{endDate}}'],
         ['Total days', '{{totalDays}}'],
         ['Reason', '{{reason}}'],
       ])}
       ${actionButton('{{statusUrl}}', 'View Request Status')}
       <p style="font-size:12px;color:#94a3b8;">You will receive an email as soon as your manager takes an action.</p>`,
    ),
  },
  {
    key: 'LEAVE_REQUEST_APPROVER',
    name: 'Leave approval needed (to approver)',
    description: 'Sent to the reporting manager / HR when an employee submits a leave request.',
    subject: 'Approval needed: {{employeeName}} requested {{leaveType}} leave',
    variables: 'approverName,employeeName,companyName,leaveType,startDate,endDate,totalDays,reason,approvalUrl',
    bodyHtml: wrap(
      BRAND_HEADER('Leave Approval Needed', '#f97316'),
      `<p style="font-size:15px;margin-top:0;">Hi <strong>{{approverName}}</strong>,</p>
       <p style="font-size:14px;color:#475569;line-height:1.6;"><strong>{{employeeName}}</strong> has submitted a leave request and needs your approval.</p>
       ${detailTable([
         ['Leave type', '{{leaveType}}'],
         ['Duration', '{{startDate}} to {{endDate}}'],
         ['Total days', '{{totalDays}}'],
         ['Reason', '{{reason}}'],
       ])}
       ${actionButton('{{approvalUrl}}', 'Review & Approve')}`,
    ),
  },
  {
    key: 'LEAVE_REQUEST_APPROVED',
    name: 'Leave request approved',
    description: 'Sent to the employee when their leave request is approved.',
    subject: 'Approved: your {{leaveType}} leave from {{startDate}} to {{endDate}}',
    variables: 'employeeName,companyName,leaveType,startDate,endDate,totalDays,approverName,statusUrl',
    bodyHtml: wrap(
      BRAND_HEADER('Leave Request Approved', '#10b981'),
      `<p style="font-size:15px;margin-top:0;">Hi <strong>{{employeeName}}</strong>,</p>
       <p style="font-size:14px;color:#475569;line-height:1.6;">Good news! Your leave request has been <strong style="color:#059669;">approved</strong> by {{approverName}}.</p>
       ${detailTable([
         ['Leave type', '{{leaveType}}'],
         ['Duration', '{{startDate}} to {{endDate}}'],
         ['Total days', '{{totalDays}}'],
       ])}
       ${actionButton('{{statusUrl}}', 'View My Leave Requests', '#10b981')}
       <p style="font-size:12px;color:#94a3b8;">Please make sure your handovers are complete before you go on leave.</p>`,
    ),
  },
  {
    key: 'LEAVE_REQUEST_REJECTED',
    name: 'Leave request rejected',
    description: 'Sent to the employee when their leave request is rejected.',
    subject: 'Update: your {{leaveType}} leave request was not approved',
    variables: 'employeeName,companyName,leaveType,startDate,endDate,totalDays,approverName,rejectionReason,statusUrl',
    bodyHtml: wrap(
      BRAND_HEADER('Leave Request Update', '#ef4444'),
      `<p style="font-size:15px;margin-top:0;">Hi <strong>{{employeeName}}</strong>,</p>
       <p style="font-size:14px;color:#475569;line-height:1.6;">Your leave request was <strong style="color:#dc2626;">not approved</strong> by {{approverName}}.</p>
       ${detailTable([
         ['Leave type', '{{leaveType}}'],
         ['Duration', '{{startDate}} to {{endDate}}'],
         ['Reason given', '{{rejectionReason}}'],
       ])}
       ${actionButton('{{statusUrl}}', 'View Details', '#ef4444')}
       <p style="font-size:12px;color:#94a3b8;">If you have questions, please discuss with your reporting manager or HR.</p>`,
    ),
  },
  {
    key: 'TASK_ASSIGNED',
    name: 'Task assigned',
    description: 'Sent to the assignee when a task is assigned to them.',
    subject: 'New task assigned: {{taskTitle}}',
    variables: 'assigneeName,assignerName,companyName,taskTitle,dueDate,priority,taskUrl',
    bodyHtml: wrap(
      BRAND_HEADER('New Task Assigned', '#f97316'),
      `<p style="font-size:15px;margin-top:0;">Hi <strong>{{assigneeName}}</strong>,</p>
       <p style="font-size:14px;color:#475569;line-height:1.6;"><strong>{{assignerName}}</strong> has assigned you a new task.</p>
       ${detailTable([
         ['Task', '{{taskTitle}}'],
         ['Priority', '{{priority}}'],
         ['Due date', '{{dueDate}}'],
       ])}
       ${actionButton('{{taskUrl}}', 'Open Task')}`,
    ),
  },
  {
    key: 'ASSET_ASSIGNED',
    name: 'Asset assigned to employee',
    description: 'Sent when an asset is assigned to an employee.',
    subject: 'Asset assigned to you: {{assetName}} ({{assetTag}})',
    variables: 'employeeName,companyName,assetName,assetTag,category,assignedBy,dueReturnDate,assetsUrl',
    bodyHtml: wrap(
      BRAND_HEADER('Company Asset Assigned', '#f97316'),
      `<p style="font-size:15px;margin-top:0;">Hi <strong>{{employeeName}}</strong>,</p>
       <p style="font-size:14px;color:#475569;line-height:1.6;">The following company asset has been assigned to you by {{assignedBy}}. Please take care of it and return it on or before the due date.</p>
       ${detailTable([
         ['Asset', '{{assetName}}'],
         ['Asset tag', '{{assetTag}}'],
         ['Category', '{{category}}'],
         ['Return due date', '{{dueReturnDate}}'],
       ])}
       ${actionButton('{{assetsUrl}}', 'View My Assets')}`,
    ),
  },
  {
    key: 'ASSET_RETURNED',
    name: 'Asset returned',
    description: 'Sent to HR/admin when an asset is returned.',
    subject: 'Asset returned: {{assetName}} ({{assetTag}})',
    variables: 'adminName,employeeName,assetName,assetTag,condition,returnedAt,assetsUrl',
    bodyHtml: wrap(
      BRAND_HEADER('Asset Return Confirmation', '#10b981'),
      `<p style="font-size:15px;margin-top:0;">Hi <strong>{{adminName}}</strong>,</p>
       <p style="font-size:14px;color:#475569;line-height:1.6;"><strong>{{employeeName}}</strong> has returned a company asset.</p>
       ${detailTable([
         ['Asset', '{{assetName}} ({{assetTag}})'],
         ['Condition on return', '{{condition}}'],
         ['Returned at', '{{returnedAt}}'],
       ])}
       ${actionButton('{{assetsUrl}}', 'Open Asset Register', '#10b981')}`,
    ),
  },
  {
    key: 'APPRAISAL_REVIEW_REQUESTED',
    name: 'Appraisal review requested',
    description: 'Sent when an employee is asked to complete their self-assessment or a manager review.',
    subject: 'Performance review requested: {{cycleName}}',
    variables: 'employeeName,companyName,cycleName,reviewerName,role,dueDate,reviewUrl',
    bodyHtml: wrap(
      BRAND_HEADER('Performance Review Request', '#f97316'),
      `<p style="font-size:15px;margin-top:0;">Hi <strong>{{reviewerName}}</strong>,</p>
       <p style="font-size:14px;color:#475569;line-height:1.6;">You have been asked to complete a performance review for <strong>{{employeeName}}</strong> as part of the appraisal cycle <strong>{{cycleName}}</strong>.</p>
       ${detailTable([
         ['Appraisal cycle', '{{cycleName}}'],
         ['Your role', '{{role}}'],
         ['Due date', '{{dueDate}}'],
       ])}
       ${actionButton('{{reviewUrl}}', 'Complete Review')}`,
    ),
  },
  {
    key: 'APPRAISAL_COMPLETED',
    name: 'Appraisal result released',
    description: 'Sent to the employee when their appraisal result is released.',
    subject: 'Your appraisal result for {{cycleName}} is available',
    variables: 'employeeName,companyName,cycleName,overallRating,outcomeSummary,resultUrl',
    bodyHtml: wrap(
      BRAND_HEADER('Appraisal Result Released', '#10b981'),
      `<p style="font-size:15px;margin-top:0;">Hi <strong>{{employeeName}}</strong>,</p>
       <p style="font-size:14px;color:#475569;line-height:1.6;">Your performance review for the cycle <strong>{{cycleName}}</strong> is complete and the result has been released.</p>
       ${detailTable([
         ['Overall rating', '{{overallRating}}'],
         ['Outcome summary', '{{outcomeSummary}}'],
       ])}
       ${actionButton('{{resultUrl}}', 'View My Appraisal', '#10b981')}`,
    ),
  },
  {
    key: 'PAYSLIP_GENERATED',
    name: 'Payslip generated',
    description: 'Sent when a new payslip is generated for an employee.',
    subject: 'Your payslip for {{month}} {{year}} is ready',
    variables: 'employeeName,companyName,month,year,netSalary,payslipUrl',
    bodyHtml: wrap(
      BRAND_HEADER('Payslip Available', '#f97316'),
      `<p style="font-size:15px;margin-top:0;">Hi <strong>{{employeeName}}</strong>,</p>
       <p style="font-size:14px;color:#475569;line-height:1.6;">Your payslip for <strong>{{month}} {{year}}</strong> has been generated.</p>
       ${detailTable([
         ['Net salary', '₹{{netSalary}}'],
         ['Period', '{{month}} {{year}}'],
       ])}
       ${actionButton('{{payslipUrl}}', 'Download Payslip')}`,
    ),
  },
  {
    key: 'ANNOUNCEMENT_BROADCAST',
    name: 'Announcement broadcast',
    description: 'Sent to employees when HR/admin broadcasts an announcement.',
    subject: 'Announcement: {{title}}',
    variables: 'employeeName,companyName,title,message,senderName',
    bodyHtml: wrap(
      BRAND_HEADER('Company Announcement', '#f97316'),
      `<p style="font-size:15px;margin-top:0;">Hi <strong>{{employeeName}}</strong>,</p>
       <p style="font-size:14px;color:#475569;line-height:1.6;">A new announcement has been published by {{senderName}}:</p>
       <div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;padding:16px 20px;margin:16px 0;">
         <p style="font-size:15px;font-weight:700;margin:0 0 8px 0;color:#9a3412;">{{title}}</p>
         <p style="font-size:14px;margin:0;color:#475569;line-height:1.6;">{{message}}</p>
       </div>`,
    ),
  },
  {
    key: 'SHIFT_SWAP_REQUEST',
    name: 'Shift swap request',
    description: 'Sent when a colleague requests a shift swap with the recipient.',
    subject: 'Shift swap request from {{requesterName}}',
    variables: 'recipientName,requesterName,companyName,myShift,theirShift,swapUrl',
    bodyHtml: wrap(
      BRAND_HEADER('Shift Swap Request', '#f97316'),
      `<p style="font-size:15px;margin-top:0;">Hi <strong>{{recipientName}}</strong>,</p>
       <p style="font-size:14px;color:#475569;line-height:1.6;"><strong>{{requesterName}}</strong> would like to swap shifts with you.</p>
       ${detailTable([
         ['Their shift', '{{theirShift}}'],
         ['Your shift', '{{myShift}}'],
       ])}
       ${actionButton('{{swapUrl}}', 'Review Swap Request')}`,
    ),
  },
];

/** Template keys that are safe to expose to the settings UI. */
export const TEMPLATE_VARIABLE_HINTS: Record<string, string[]> = DEFAULT_EMAIL_TEMPLATES.reduce(
  (acc, t) => {
    acc[t.key] = t.variables.split(',').map((v) => v.trim());
    return acc;
  },
  {} as Record<string, string[]>,
);
