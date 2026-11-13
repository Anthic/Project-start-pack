// Checks the mail settings in .env without starting the server.
//   node scripts/test-smtp.js                 -> only tests the login
//   node scripts/test-smtp.js you@example.com -> also sends a test email to that address
require("dotenv").config();
const nodemailer = require("nodemailer");

const clean = (v) => (v || "").trim().replace(/^["']|["']$/g, "").trim();
const user = clean(process.env.EMAIL);
const pass = clean(process.env.APP_PASS);
const host = clean(process.env.SMTP_HOST);
const port = Number(process.env.SMTP_PORT) || 465;
const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465;

console.log(`Server: ${host}:${port} (secure=${secure})`);
console.log(`Login : ${user}  (password length ${pass.length})`);

const hints = {
  EAUTH: "The mailbox rejected the login. The password in APP_PASS is wrong or was changed in cPanel.",
  ETIMEDOUT: "Could not reach the server. Port may be blocked by your network or firewall.",
  ECONNREFUSED: "The server refused the connection. Check SMTP_HOST and SMTP_PORT.",
  ESOCKET: "Secure connection failed. Check the port (465 = secure true) and the certificate.",
  ENOTFOUND: "The server name was not found. Check SMTP_HOST.",
  EDNS: "The server name was not found. Check SMTP_HOST and your internet.",
};

(async () => {
  const transport = nodemailer.createTransport({ host, port, secure, auth: { user, pass }, connectionTimeout: 15000 });
  try {
    await transport.verify();
    console.log("LOGIN OK - the mailbox accepted these settings.");
  } catch (e) {
    console.log(`LOGIN FAILED: ${e.code || ""} ${e.responseCode || ""} ${e.message}`);
    if (hints[e.code]) console.log("Meaning:", hints[e.code]);
    process.exit(1);
  }
  const to = process.argv[2];
  if (to) {
    try {
      const info = await transport.sendMail({ from: `"${process.env.APP_NAME || "Galexis"}" <${user}>`, to, subject: "Test email", text: "If you can read this, receipts will be delivered." });
      console.log("TEST EMAIL SENT:", info.response);
    } catch (e) {
      console.log(`SEND FAILED: ${e.code || ""} ${e.responseCode || ""} ${e.message}`);
      process.exit(1);
    }
  }
})();
