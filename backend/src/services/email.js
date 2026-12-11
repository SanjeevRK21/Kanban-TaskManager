const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT || '587'),
  secure: process.env.SMTP_SECURE === 'true',
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

const FROM = process.env.EMAIL_FROM || 'TaskFlow <noreply@taskflow.app>';
const APP_URL = process.env.CLIENT_URL || 'http://localhost:5173';

function baseTemplate(title, bodyHtml) {
  return `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:'Inter',system-ui,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;">
        <!-- Header -->
        <tr><td style="background:linear-gradient(135deg,#6366f1,#8b5cf6);border-radius:12px 12px 0 0;padding:24px 28px;">
          <span style="font-size:22px;">⚡</span>
          <span style="font-size:18px;font-weight:800;color:#fff;letter-spacing:-0.3px;vertical-align:middle;margin-left:6px;">TaskFlow</span>
        </td></tr>
        <!-- Body -->
        <tr><td style="background:#fff;padding:28px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 12px 12px;">
          <h2 style="margin:0 0 16px;font-size:20px;font-weight:800;color:#0f172a;">${title}</h2>
          ${bodyHtml}
          <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0;">
          <p style="margin:0;font-size:12px;color:#94a3b8;">You're receiving this because you're a member of a TaskFlow project. <a href="${APP_URL}" style="color:#6366f1;">Open TaskFlow</a></p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

async function sendAssignmentEmail({ to, assigneeName, assignerName, taskTitle, taskDescription, projectName, projectId }) {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER) return;
  try {
    const boardUrl = `${APP_URL}/project/${projectId}`;
    const body = `
      <p style="margin:0 0 12px;font-size:15px;color:#334155;">
        Hi <strong>${assigneeName}</strong>,
      </p>
      <p style="margin:0 0 20px;font-size:15px;color:#334155;">
        <strong>${assignerName}</strong> assigned you a task in <strong>${projectName}</strong>:
      </p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #6366f1;border-radius:8px;padding:16px 18px;margin-bottom:24px;">
        <p style="margin:0 0 6px;font-size:16px;font-weight:700;color:#0f172a;">${taskTitle}</p>
        ${taskDescription ? `<p style="margin:0;font-size:13px;color:#64748b;line-height:1.5;">${taskDescription}</p>` : ''}
      </div>
      <a href="${boardUrl}" style="display:inline-block;padding:11px 24px;background:linear-gradient(135deg,#6366f1,#8b5cf6);color:#fff;border-radius:8px;text-decoration:none;font-size:14px;font-weight:700;">
        View on Board →
      </a>`;
    await transporter.sendMail({
      from: FROM,
      to,
      subject: `You've been assigned: ${taskTitle}`,
      html: baseTemplate(`New task assigned to you`, body),
    });
  } catch (err) {
    console.error('[email] assignment failed:', err.message);
  }
}

async function sendCommentEmail({ to, assigneeName, commenterName, taskTitle, commentContent, projectName, projectId }) {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER) return;
  try {
    const boardUrl = `${APP_URL}/project/${projectId}`;
    const body = `
      <p style="margin:0 0 12px;font-size:15px;color:#334155;">
        Hi <strong>${assigneeName}</strong>,
      </p>
      <p style="margin:0 0 8px;font-size:15px;color:#334155;">
        <strong>${commenterName}</strong> commented on a task assigned to you in <strong>${projectName}</strong>:
      </p>
      <p style="margin:0 0 16px;font-size:13px;color:#64748b;font-style:italic;">${taskTitle}</p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #8b5cf6;border-radius:8px;padding:16px 18px;margin-bottom:24px;">
        <p style="margin:0;font-size:14px;color:#334155;line-height:1.6;">${commentContent}</p>
      </div>
      <a href="${boardUrl}" style="display:inline-block;padding:11px 24px;background:linear-gradient(135deg,#6366f1,#8b5cf6);color:#fff;border-radius:8px;text-decoration:none;font-size:14px;font-weight:700;">
        Reply on Board →
      </a>`;
    await transporter.sendMail({
      from: FROM,
      to,
      subject: `${commenterName} commented on: ${taskTitle}`,
      html: baseTemplate(`New comment on your task`, body),
    });
  } catch (err) {
    console.error('[email] comment notification failed:', err.message);
  }
}

async function sendDueDateReminderEmail({ to, assigneeName, taskTitle, projectName, projectId, dueDate }) {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER) return;
  try {
    const boardUrl = `${APP_URL}/project/${projectId}`;
    const body = `
      <p style="margin:0 0 12px;font-size:15px;color:#334155;">Hi <strong>${assigneeName}</strong>,</p>
      <p style="margin:0 0 20px;font-size:15px;color:#334155;">
        A task assigned to you in <strong>${projectName}</strong> is due tomorrow:
      </p>
      <div style="background:#fef3c7;border:1px solid #fde68a;border-left:4px solid #f59e0b;border-radius:8px;padding:16px 18px;margin-bottom:24px;">
        <p style="margin:0 0 6px;font-size:16px;font-weight:700;color:#0f172a;">${taskTitle}</p>
        <p style="margin:0;font-size:13px;color:#92400e;">Due: ${dueDate}</p>
      </div>
      <a href="${boardUrl}" style="display:inline-block;padding:11px 24px;background:linear-gradient(135deg,#f59e0b,#f97316);color:#fff;border-radius:8px;text-decoration:none;font-size:14px;font-weight:700;">
        View on Board →
      </a>`;
    await transporter.sendMail({
      from: FROM,
      to,
      subject: `⏰ Due tomorrow: ${taskTitle}`,
      html: baseTemplate('Task due tomorrow', body),
    });
  } catch (err) {
    console.error('[email] due date reminder failed:', err.message);
  }
}

module.exports = { sendAssignmentEmail, sendCommentEmail, sendDueDateReminderEmail };
