import nodemailer from "nodemailer";
import config from "../../config";
import ApiError from "../../errors/ApiErrors";

const emailSender = async (subject: string, email: string, html: string) => {
  const user = (config.emailSender.email || process.env.EMAIL || "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
  const pass = (config.emailSender.app_pass || process.env.APP_PASS || "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();

  if (!user || !pass) {
    console.log(`\n📧 [DEV EMAIL SIMULATOR] (EMAIL or APP_PASS missing in .env)`);
    console.log(`To: ${email}`);
    console.log(`Subject: ${subject}`);
    const downloadLinks = html.match(/href="([^"]*downloads\/[^"]*)"/g);
    if (downloadLinks) {
      console.log(`🔗 Found Download Link(s) in Email:`);
      downloadLinks.forEach((l) => console.log(`   👉 ${l.replace('href="', "").replace('"', "")}`));
    }
    return;
  }

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user,
      pass,
    },
  });

  const fromName = config.emailSender.from_name || "Galexis Spirit";
  const mailOptions = {
    from: `"${fromName}" <${user}>`,
    to: email,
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
