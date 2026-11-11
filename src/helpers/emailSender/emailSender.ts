import nodemailer from "nodemailer";
import config from "../../config";
import ApiError from "../../errors/ApiErrors";

interface IEmailOptions {
  bcc?: string;
  /** Plain-text alternative of the HTML body (helps with spam filters). */
  text?: string;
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
    ...(options.text ? { text: options.text } : {}),
    subject,
    html,
  };

  // Send the email
  try {
    const info = await transporter.sendMail(mailOptions);
    console.log("Email sent successfully: " + info.response);
  } catch (error) {
    console.error("Error sending email:", error);
    throw new ApiError(500, "Error sending email");
  }
};

export default emailSender;
