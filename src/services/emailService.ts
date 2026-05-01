import { NotificationType } from '@/types'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type EmailTemplateType =
  | 'large_deposit'
  | 'performance_milestone'
  | 'significant_drawdown'
  | 'system_alert'
  | 'welcome'
  | 'report_delivery'

export interface EmailPayload {
  to: string
  subject: string
  htmlBody: string
  tag?: string
  metadata?: Record<string, string>
  attachments?: { name: string; content: string; contentType: string }[]
}

export interface ReportDeliveryData {
  reportTitle: string
  reportDate: string
  format: string
  senderWallet?: string
}

export interface SendEmailResult {
  success: boolean
  messageId?: string
  error?: string
}

export interface LargeDepositData {
  recipientName: string
  fundName: string
  depositAmount: number
  date: string
}

export interface PerformanceMilestoneData {
  recipientName: string
  fundName: string
  milestone: string
  currentReturn: number
  period: string
}

export interface SignificantDrawdownData {
  recipientName: string
  fundName: string
  drawdownPercentage: number
  currentNAV: number
  previousNAV: number
}

export interface SystemAlertData {
  recipientName: string
  alertTitle: string
  alertMessage: string
  severity: 'info' | 'warning' | 'critical'
}

export interface WelcomeEmailData {
  recipientName: string
  loginUrl: string
}

export type EmailTemplateData =
  | { type: 'large_deposit'; data: LargeDepositData }
  | { type: 'performance_milestone'; data: PerformanceMilestoneData }
  | { type: 'significant_drawdown'; data: SignificantDrawdownData }
  | { type: 'system_alert'; data: SystemAlertData }
  | { type: 'welcome'; data: WelcomeEmailData }
  | { type: 'report_delivery'; data: ReportDeliveryData }

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)
}

function formatPercentage(value: number, decimals = 2): string {
  return `${value.toFixed(decimals)}%`
}

// ---------------------------------------------------------------------------
// Base layout
// ---------------------------------------------------------------------------

function baseLayout(title: string, bodyContent: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${title}</title>
</head>
<body style="margin:0;padding:0;background-color:#F3F4F6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F3F4F6;">
  <tr>
    <td align="center" style="padding:24px 16px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background-color:#FFFFFF;border-radius:8px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.1);">
        <!-- Header -->
        <tr>
          <td style="background-color:#3B82F6;padding:24px 32px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td>
                  <h1 style="margin:0;color:#FFFFFF;font-size:20px;font-weight:600;letter-spacing:-0.025em;">GridAsset</h1>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <!-- Body -->
        <tr>
          <td style="padding:32px;">
            ${bodyContent}
          </td>
        </tr>
        <!-- Footer -->
        <tr>
          <td style="padding:24px 32px;background-color:#F9FAFB;border-top:1px solid #E5E7EB;">
            <p style="margin:0;color:#6B7280;font-size:12px;line-height:1.5;">
              This is an automated notification from GridAsset. Please do not reply to this email.
            </p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

function largeDepositTemplate(data: LargeDepositData): { subject: string; html: string } {
  const body = `
    <h2 style="margin:0 0 16px 0;color:#111827;font-size:18px;font-weight:600;">Large Deposit Received</h2>
    <p style="margin:0 0 16px 0;color:#374151;font-size:14px;line-height:1.6;">
      Hi ${data.recipientName},
    </p>
    <p style="margin:0 0 24px 0;color:#374151;font-size:14px;line-height:1.6;">
      A large deposit has been recorded in your fund.
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#EFF6FF;border-radius:8px;border:1px solid #BFDBFE;">
      <tr>
        <td style="padding:20px 24px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding:4px 0;">
                <span style="color:#6B7280;font-size:13px;">Fund</span><br />
                <span style="color:#111827;font-size:15px;font-weight:600;">${data.fundName}</span>
              </td>
            </tr>
            <tr>
              <td style="padding:4px 0;">
                <span style="color:#6B7280;font-size:13px;">Amount</span><br />
                <span style="color:#059669;font-size:20px;font-weight:700;">${formatCurrency(data.depositAmount)}</span>
              </td>
            </tr>
            <tr>
              <td style="padding:4px 0;">
                <span style="color:#6B7280;font-size:13px;">Date</span><br />
                <span style="color:#111827;font-size:15px;">${data.date}</span>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
    <p style="margin:24px 0 0 0;color:#374151;font-size:14px;line-height:1.6;">
      You can review the full transaction details in your dashboard.
    </p>
  `
  return {
    subject: `Large Deposit: ${formatCurrency(data.depositAmount)} received in ${data.fundName}`,
    html: baseLayout('Large Deposit Notification', body),
  }
}

function performanceMilestoneTemplate(data: PerformanceMilestoneData): { subject: string; html: string } {
  const returnColor = data.currentReturn >= 0 ? '#059669' : '#DC2626'
  const body = `
    <h2 style="margin:0 0 16px 0;color:#111827;font-size:18px;font-weight:600;">Performance Milestone Reached</h2>
    <p style="margin:0 0 16px 0;color:#374151;font-size:14px;line-height:1.6;">
      Hi ${data.recipientName},
    </p>
    <p style="margin:0 0 24px 0;color:#374151;font-size:14px;line-height:1.6;">
      Congratulations! Your fund has reached an important performance milestone.
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F0FDF4;border-radius:8px;border:1px solid #BBF7D0;">
      <tr>
        <td style="padding:20px 24px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding:4px 0;">
                <span style="color:#6B7280;font-size:13px;">Fund</span><br />
                <span style="color:#111827;font-size:15px;font-weight:600;">${data.fundName}</span>
              </td>
            </tr>
            <tr>
              <td style="padding:4px 0;">
                <span style="color:#6B7280;font-size:13px;">Milestone</span><br />
                <span style="color:#111827;font-size:15px;font-weight:600;">${data.milestone}</span>
              </td>
            </tr>
            <tr>
              <td style="padding:4px 0;">
                <span style="color:#6B7280;font-size:13px;">Current Return</span><br />
                <span style="color:${returnColor};font-size:20px;font-weight:700;">${formatPercentage(data.currentReturn)}</span>
              </td>
            </tr>
            <tr>
              <td style="padding:4px 0;">
                <span style="color:#6B7280;font-size:13px;">Period</span><br />
                <span style="color:#111827;font-size:15px;">${data.period}</span>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
    <p style="margin:24px 0 0 0;color:#374151;font-size:14px;line-height:1.6;">
      View detailed performance analytics in your dashboard.
    </p>
  `
  return {
    subject: `Milestone: ${data.fundName} reached ${data.milestone}`,
    html: baseLayout('Performance Milestone', body),
  }
}

function significantDrawdownTemplate(data: SignificantDrawdownData): { subject: string; html: string } {
  const body = `
    <h2 style="margin:0 0 16px 0;color:#111827;font-size:18px;font-weight:600;">Significant Drawdown Alert</h2>
    <p style="margin:0 0 16px 0;color:#374151;font-size:14px;line-height:1.6;">
      Hi ${data.recipientName},
    </p>
    <p style="margin:0 0 24px 0;color:#374151;font-size:14px;line-height:1.6;">
      A significant drawdown has been detected in one of your funds. Please review your portfolio.
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#FEF2F2;border-radius:8px;border:1px solid #FECACA;">
      <tr>
        <td style="padding:20px 24px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding:4px 0;">
                <span style="color:#6B7280;font-size:13px;">Fund</span><br />
                <span style="color:#111827;font-size:15px;font-weight:600;">${data.fundName}</span>
              </td>
            </tr>
            <tr>
              <td style="padding:4px 0;">
                <span style="color:#6B7280;font-size:13px;">Drawdown</span><br />
                <span style="color:#DC2626;font-size:20px;font-weight:700;">-${formatPercentage(data.drawdownPercentage)}</span>
              </td>
            </tr>
            <tr>
              <td style="padding:4px 0;">
                <span style="color:#6B7280;font-size:13px;">Current NAV</span><br />
                <span style="color:#111827;font-size:15px;font-weight:600;">${formatCurrency(data.currentNAV)}</span>
              </td>
            </tr>
            <tr>
              <td style="padding:4px 0;">
                <span style="color:#6B7280;font-size:13px;">Previous NAV</span><br />
                <span style="color:#111827;font-size:15px;">${formatCurrency(data.previousNAV)}</span>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
    <p style="margin:24px 0 0 0;color:#374151;font-size:14px;line-height:1.6;">
      We recommend reviewing your portfolio risk metrics and adjusting your positions if necessary.
    </p>
  `
  return {
    subject: `Alert: ${data.fundName} drawdown of ${formatPercentage(data.drawdownPercentage)}`,
    html: baseLayout('Drawdown Alert', body),
  }
}

function systemAlertTemplate(data: SystemAlertData): { subject: string; html: string } {
  const severityColors: Record<string, { bg: string; border: string; text: string }> = {
    info: { bg: '#EFF6FF', border: '#BFDBFE', text: '#1D4ED8' },
    warning: { bg: '#FFFBEB', border: '#FDE68A', text: '#B45309' },
    critical: { bg: '#FEF2F2', border: '#FECACA', text: '#DC2626' },
  }
  const colors = severityColors[data.severity] || severityColors.info
  const severityLabel = data.severity.charAt(0).toUpperCase() + data.severity.slice(1)

  const body = `
    <h2 style="margin:0 0 16px 0;color:#111827;font-size:18px;font-weight:600;">System Alert</h2>
    <p style="margin:0 0 16px 0;color:#374151;font-size:14px;line-height:1.6;">
      Hi ${data.recipientName},
    </p>
    <p style="margin:0 0 24px 0;color:#374151;font-size:14px;line-height:1.6;">
      The following system alert requires your attention.
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${colors.bg};border-radius:8px;border:1px solid ${colors.border};">
      <tr>
        <td style="padding:20px 24px;">
          <p style="margin:0 0 4px 0;color:${colors.text};font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;">${severityLabel}</p>
          <h3 style="margin:0 0 12px 0;color:#111827;font-size:16px;font-weight:600;">${data.alertTitle}</h3>
          <p style="margin:0;color:#374151;font-size:14px;line-height:1.6;">${data.alertMessage}</p>
        </td>
      </tr>
    </table>
    <p style="margin:24px 0 0 0;color:#374151;font-size:14px;line-height:1.6;">
      If this alert requires immediate action, please log in to your dashboard.
    </p>
  `
  return {
    subject: `[${severityLabel}] ${data.alertTitle}`,
    html: baseLayout('System Alert', body),
  }
}

function reportDeliveryTemplate(data: ReportDeliveryData): { subject: string; html: string } {
  const walletRow = data.senderWallet
    ? `<tr><td style="padding:4px 0;"><span style="color:#6B7280;font-size:13px;">Requested by</span><br /><span style="color:#111827;font-size:13px;font-family:monospace;">${data.senderWallet}</span></td></tr>`
    : ''
  const body = `
    <h2 style="margin:0 0 16px 0;color:#111827;font-size:18px;font-weight:600;">Your Report is Ready</h2>
    <p style="margin:0 0 24px 0;color:#374151;font-size:14px;line-height:1.6;">
      Your requested GridAsset report has been generated and is attached to this email.
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#EFF6FF;border-radius:8px;border:1px solid #BFDBFE;">
      <tr>
        <td style="padding:20px 24px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding:4px 0;">
                <span style="color:#6B7280;font-size:13px;">Report</span><br />
                <span style="color:#111827;font-size:15px;font-weight:600;">${data.reportTitle}</span>
              </td>
            </tr>
            <tr>
              <td style="padding:4px 0;">
                <span style="color:#6B7280;font-size:13px;">Format</span><br />
                <span style="color:#111827;font-size:15px;">${data.format}</span>
              </td>
            </tr>
            <tr>
              <td style="padding:4px 0;">
                <span style="color:#6B7280;font-size:13px;">Generated</span><br />
                <span style="color:#111827;font-size:15px;">${data.reportDate}</span>
              </td>
            </tr>
            ${walletRow}
          </table>
        </td>
      </tr>
    </table>
    <p style="margin:24px 0 0 0;color:#374151;font-size:14px;line-height:1.6;">
      Please find the attached ${data.format} file. This report is for informational purposes only and does not constitute investment advice.
    </p>
  `
  return {
    subject: `GridAsset Report: ${data.reportTitle}`,
    html: baseLayout(`${data.reportTitle} Report`, body),
  }
}

function welcomeTemplate(data: WelcomeEmailData): { subject: string; html: string } {
  const body = `
    <h2 style="margin:0 0 16px 0;color:#111827;font-size:18px;font-weight:600;">Welcome to GridAsset</h2>
    <p style="margin:0 0 16px 0;color:#374151;font-size:14px;line-height:1.6;">
      Hi ${data.recipientName},
    </p>
    <p style="margin:0 0 16px 0;color:#374151;font-size:14px;line-height:1.6;">
      Your account has been created and is ready to use. With GridAsset you can:
    </p>
    <ul style="margin:0 0 24px 0;padding-left:20px;color:#374151;font-size:14px;line-height:2;">
      <li>Monitor fund performance in real-time</li>
      <li>Track portfolio allocations and risk metrics</li>
      <li>Receive notifications on deposits, milestones, and drawdowns</li>
      <li>View on-chain transaction history</li>
    </ul>
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto;">
      <tr>
        <td style="border-radius:6px;background-color:#3B82F6;">
          <a href="${data.loginUrl}" target="_blank" style="display:inline-block;padding:12px 32px;color:#FFFFFF;font-size:14px;font-weight:600;text-decoration:none;border-radius:6px;">
            Go to Dashboard
          </a>
        </td>
      </tr>
    </table>
    <p style="margin:24px 0 0 0;color:#374151;font-size:14px;line-height:1.6;">
      If you have any questions, please reach out to our support team.
    </p>
  `
  return {
    subject: 'Welcome to GridAsset',
    html: baseLayout('Welcome', body),
  }
}

// ---------------------------------------------------------------------------
// Email Service
// ---------------------------------------------------------------------------

export class EmailService {
  private apiKey: string
  private fromEmail: string
  private baseUrl = 'https://api.postmarkapp.com'

  constructor() {
    this.apiKey = process.env.POSTMARK_API_KEY || ''
    this.fromEmail = process.env.POSTMARK_FROM_EMAIL || 'notifications@portfolio-mgmt.com'
  }

  /**
   * Test the Postmark connection by hitting the server info endpoint.
   */
  async testConnection(): Promise<{ success: boolean; serverName?: string; error?: string }> {
    try {
      if (!this.apiKey) {
        return { success: false, error: 'POSTMARK_API_KEY is not configured' }
      }

      const response = await fetch(`${this.baseUrl}/server`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'X-Postmark-Server-Token': this.apiKey,
        },
      })

      if (!response.ok) {
        const errorBody = await response.text()
        return { success: false, error: `Postmark API error (${response.status}): ${errorBody}` }
      }

      const data = await response.json()
      return { success: true, serverName: data.Name }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      console.error('[EmailService] testConnection failed:', message)
      return { success: false, error: message }
    }
  }

  /**
   * Send a raw email via Postmark.
   */
  async sendEmail(payload: EmailPayload): Promise<SendEmailResult> {
    try {
      if (!this.apiKey) {
        console.warn('[EmailService] POSTMARK_API_KEY not set, skipping email delivery')
        return { success: false, error: 'POSTMARK_API_KEY is not configured' }
      }

      const body: Record<string, unknown> = {
        From: this.fromEmail,
        To: payload.to,
        Subject: payload.subject,
        HtmlBody: payload.htmlBody,
        MessageStream: 'outbound',
      }

      if (payload.tag) {
        body.Tag = payload.tag
      }

      if (payload.metadata) {
        body.Metadata = payload.metadata
      }

      if (payload.attachments?.length) {
        body.Attachments = payload.attachments.map(a => ({
          Name: a.name,
          Content: a.content,
          ContentType: a.contentType,
        }))
      }

      const response = await fetch(`${this.baseUrl}/email`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'X-Postmark-Server-Token': this.apiKey,
        },
        body: JSON.stringify(body),
      })

      if (!response.ok) {
        const errorBody = await response.json().catch(() => ({}))
        const errorMessage = (errorBody as any).Message || `HTTP ${response.status}`
        console.error('[EmailService] Postmark API error:', errorMessage)
        return { success: false, error: errorMessage }
      }

      const result = await response.json()
      return { success: true, messageId: result.MessageID }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      console.error('[EmailService] sendEmail failed:', message)
      return { success: false, error: message }
    }
  }

  /**
   * Send a templated email based on the notification type.
   */
  async sendTemplatedEmail(
    to: string,
    template: EmailTemplateData
  ): Promise<SendEmailResult> {
    try {
      let subject: string
      let html: string

      switch (template.type) {
        case 'large_deposit': {
          const result = largeDepositTemplate(template.data)
          subject = result.subject
          html = result.html
          break
        }
        case 'performance_milestone': {
          const result = performanceMilestoneTemplate(template.data)
          subject = result.subject
          html = result.html
          break
        }
        case 'significant_drawdown': {
          const result = significantDrawdownTemplate(template.data)
          subject = result.subject
          html = result.html
          break
        }
        case 'system_alert': {
          const result = systemAlertTemplate(template.data)
          subject = result.subject
          html = result.html
          break
        }
        case 'welcome': {
          const result = welcomeTemplate(template.data)
          subject = result.subject
          html = result.html
          break
        }
        case 'report_delivery': {
          const result = reportDeliveryTemplate(template.data)
          subject = result.subject
          html = result.html
          break
        }
        default: {
          const _exhaustive: never = template
          return { success: false, error: `Unknown template type: ${(template as any).type}` }
        }
      }

      return this.sendEmail({
        to,
        subject,
        htmlBody: html,
        tag: template.type,
        metadata: { template_type: template.type },
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      console.error('[EmailService] sendTemplatedEmail failed:', message)
      return { success: false, error: message }
    }
  }

  /**
   * Send a report as an email with PDF attachment.
   */
  async sendReportEmail(options: {
    to: string
    reportTitle: string
    format: string
    fileContentBase64: string
    fileName: string
    senderWallet?: string
  }): Promise<SendEmailResult> {
    const { subject, html } = reportDeliveryTemplate({
      reportTitle: options.reportTitle,
      reportDate: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
      format: options.format,
      senderWallet: options.senderWallet
        ? `${options.senderWallet.slice(0, 8)}...${options.senderWallet.slice(-6)}`
        : undefined,
    })

    const contentType =
      options.format === 'PDF' ? 'application/pdf' :
      options.format === 'CSV' ? 'text/csv' :
      'application/vnd.ms-excel'

    return this.sendEmail({
      to: options.to,
      subject,
      htmlBody: html,
      tag: 'report_delivery',
      metadata: { report_title: options.reportTitle, format: options.format },
      attachments: [{ name: options.fileName, content: options.fileContentBase64, contentType }],
    })
  }

  /**
   * Map a NotificationType to an EmailTemplateType for convenience.
   */
  static notificationTypeToTemplate(type: NotificationType): EmailTemplateType | null {
    const mapping: Record<NotificationType, EmailTemplateType> = {
      deposit: 'large_deposit',
      milestone: 'performance_milestone',
      drawdown: 'significant_drawdown',
      system: 'system_alert',
      error: 'system_alert',
    }
    return mapping[type] || null
  }
}

export const emailService = new EmailService()
