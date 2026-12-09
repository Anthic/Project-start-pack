import emailSender from "../helpers/emailSender/emailSender";

interface IMailInput {
  to: string;
  subject: string;
  html: string;
  bcc?: string;
  text?: string;
  attachments?: { filename: string; path: string; cid: string }[];
}

export const sendMail = async ({ to, subject, html, bcc, text, attachments }: IMailInput) => {
  await emailSender(subject, to, html, { ...(bcc ? { bcc } : {}), ...(text ? { text } : {}), ...(attachments ? { attachments } : {}) });
};