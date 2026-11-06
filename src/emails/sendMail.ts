import emailSender from "../helpers/emailSender/emailSender";

interface IMailInput {
  to: string;
  subject: string;
  html: string;
}

export const sendMail = async ({ to, subject, html }: IMailInput) => {
  await emailSender(subject, to, html);
};