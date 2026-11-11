import emailSender from "../helpers/emailSender/emailSender";

interface IMailInput {
  to: string;
  subject: string;
  html: string;
  bcc?: string;
  text?: string;
}

export const sendMail = async ({ to, subject, html, bcc, text }: IMailInput) => {
  await emailSender(subject, to, html, { ...(bcc ? { bcc } : {}), ...(text ? { text } : {}) });
};