const nodemailer = require('nodemailer');

const escapeHtml = (str = '') =>
    String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

const isMailerConfigured = () => Boolean(
    (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) ||
    (process.env.EMAIL_USER && process.env.EMAIL_PASS)
);

const createTransporter = () => {
    if (!isMailerConfigured()) return null;

    if (process.env.SMTP_HOST) {
        return nodemailer.createTransport({
            host: process.env.SMTP_HOST,
            port: Number(process.env.SMTP_PORT || 587),
            secure: process.env.SMTP_SECURE === 'true',
            auth: {
                user: process.env.SMTP_USER,
                pass: process.env.SMTP_PASS
            }
        });
    }

    return nodemailer.createTransport({
        service: process.env.EMAIL_SERVICE || 'gmail',
        auth: {
            user: process.env.EMAIL_USER,
            pass: process.env.EMAIL_PASS
        }
    });
};

const sendInviteEmail = async ({ toEmail, inviterName, projectName, inviteUrl }) => {
    const transporter = createTransporter();
    if (!transporter) {
        return { sent: false, mode: 'local-preview' };
    }

    const from = process.env.SMTP_FROM || process.env.SMTP_USER || process.env.EMAIL_USER;
    const safeInviter = escapeHtml(inviterName || 'A teammate');
    const safeProject = escapeHtml(projectName || 'DevSync Project');
    const safeUrl = escapeHtml(inviteUrl);

    await transporter.sendMail({
        from: `"DevSync" <${from}>`,
        to: toEmail,
        subject: `You're invited to collaborate on "${projectName}" in DevSync`,
        html: `
            <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background: #09090b; color: #fafafa; border-radius: 10px;">
                <h2 style="margin-top: 0; color: #10b981;">DevSync Team Invite</h2>
                <p><strong>${safeInviter}</strong> invited you to collaborate on <strong>${safeProject}</strong>.</p>
                <p style="margin: 24px 0;">
                    <a href="${safeUrl}" style="background: #10b981; color: #09090b; padding: 10px 18px; border-radius: 6px; text-decoration: none; font-weight: bold;">Accept Invitation</a>
                </p>
                <p style="font-size: 12px; color: #a1a1aa;">This one-time invite expires in 24 hours.</p>
            </div>
        `
    });

    return { sent: true, mode: 'smtp' };
};

const sendDigestEmail = async ({ toEmail, userName, summaryText }) => {
    const transporter = createTransporter();
    if (!transporter) {
        return { sent: false, mode: 'local-preview' };
    }

    const from = process.env.SMTP_FROM || process.env.SMTP_USER || process.env.EMAIL_USER;
    const safeUser = escapeHtml(userName || 'Developer');
    const safeSummary = escapeHtml(summaryText || 'You have new updates on DevSync.');

    await transporter.sendMail({
        from: `"DevSync Digest" <${from}>`,
        to: toEmail,
        subject: 'Your DevSync Daily Activity Digest',
        html: `
            <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background: #09090b; color: #fafafa; border-radius: 10px;">
                <h2 style="margin-top: 0; color: #10b981;">Daily Activity Summary</h2>
                <p>Hi ${safeUser},</p>
                <p>${safeSummary}</p>
            </div>
        `
    });

    return { sent: true, mode: 'smtp' };
};

module.exports = {
    isMailerConfigured,
    sendInviteEmail,
    sendDigestEmail
};
