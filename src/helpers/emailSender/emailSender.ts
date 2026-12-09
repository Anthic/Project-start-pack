import nodemailer from "nodemailer";
import config from "../../config";
import ApiError from "../../errors/ApiErrors";

interface IEmailOptions {
  bcc?: string;
  /** Plain-text alternative of the HTML body (helps with spam filters). */
  text?: string;
  /** Pictures sent inside the mail itself (cid), so they show even when images are hosted nowhere. */
  attachments?: { filename: string; path: string; cid: string }[];
}

const emailSender = async (
  subject: string,
  email: string,
  html: string,
  options: IEmailOptions = {}
) => {
  const user = (config.emailSender.email || process.env.EMAIL || "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
  const pass = (config.emailSender.app_pass || process.env.APP_PASS || "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();

  if (!user || !pass) {
    // In production a silent skip would mark the receipt as sent when nothing was sent.
    if (process.env.NODE_ENV === "production") {
      throw new ApiError(500, "Email is not configured (EMAIL / APP_PASS missing)");
    }
    console.log(`\n📧 [DEV EMAIL SIMULATOR] (EMAIL or APP_PASS missing in .env)`);
    console.log(`To: ${email}`);
    console.log(`Subject: ${subject}`);
    if (options.bcc) console.log(`Bcc: ${options.bcc}`);
    return;
  }

  const smtpHost = (config.emailSender.smtp_host || "").trim();
  const transporter = nodemailer.createTransport(
    smtpHost
      ? {
          host: smtpHost,
          port: config.emailSender.smtp_port,
          secure: config.emailSender.smtp_secure,
          auth: { user, pass },
        }
      : { service: "gmail", auth: { user, pass } }
  );

  const fromName = config.emailSender.from_name || "Galexis";
  const mailOptions = {
    from: `"${fromName}" <${user}>`,
    to: email,
    ...(options.bcc ? { bcc: options.bcc } : {}),
    ...(config.emailSender.reply_to ? { replyTo: config.emailSender.reply_to } : {}),
    ...(options.text ? { text: options.text } : {}),
    ...(options.attachments?.length ? { attachments: options.attachments } : {}),
    subject,
    html,
  };

  // Send the email
  try {
    const info = await transporter.sendMail(mailOptions);
    console.log("Email sent successfully: " + info.response);
  } catch (error) {
    console.error("Error sending email:", error);
    // Keep the real reason (wrong password, blocked port, bad certificate...) so the
    // dashboard's Emails page can show it instead of a vague message.
    const e = error as { code?: string; responseCode?: number; message?: string };
    const reason = [e.code, e.responseCode, e.message].filter(Boolean).join(" ").slice(0, 300);
    throw new ApiError(500, `Error sending email${reason ? `: ${reason}` : ""}`);
  }
};

export default emailSender;
