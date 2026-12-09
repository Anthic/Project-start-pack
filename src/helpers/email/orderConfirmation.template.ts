import { roundMoney } from "../../utils/money";
export interface IOrderConfirmationItem {
  title: string;
  itemNumber?: string | null;
  quantity: number;
  unitPrice?: number;
}

export interface IOrderConfirmationData {
  orderId: string;
  orderNumber?: number | string | null;
  customerName?: string | null;
  totalAmount: number;
  currency: string;
  items: IOrderConfirmationItem[];
  /** Public website address. Only used by the text fallback of the header. */
  siteUrl?: string | null;
  /** True when the header picture is attached to the mail under HEADER_CID. */
  hasHeaderImage?: boolean;
}

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

// Light palette taken from the website: soft lilac page, white card, purple accent.
// The banner is the only dark-toned part, as on the website pages.
const COLOR = {
  page: "#F6F0FC",
  card: "#ffffff",
  panel: "#F8F1FF",
  border: "#E9DDF5",
  accent: "#7B3FC0",
  badge: "#EFE2FB",
  text: "#2A1B3D",
  muted: "#6F6082",
  bannerFallback: "#6D35B0",
};
const HEADING_FONT = "'Cooper Black','Cooper','Fraunces',Georgia,serif";
const BODY_FONT = "'DM Sans',Arial,Helvetica,sans-serif";

const SETMORE_URL = "https://danielthehealer.setmore.com";
const CONTACT_EMAIL = "daniel@danielthehealer.com";

const formatOrderNumber = (data: IOrderConfirmationData) =>
  // Never invent a number: fall back to the order id if the number is missing.
  data.orderNumber
    ? Number(data.orderNumber).toLocaleString("en-US")
    : data.orderId;

const lineTotal = (item: IOrderConfirmationItem, data: IOrderConfirmationData) =>
  roundMoney(item.unitPrice ? item.unitPrice * item.quantity : data.totalAmount).toFixed(2);

const logoBlock = (siteUrl?: string | null) => {
  const base = siteUrl && /^https?:\/\//i.test(siteUrl) ? siteUrl.replace(/\/+$/, "") : null;
  if (base) {
    return `<img src="${escapeHtml(base)}/images/mainLogo.png" alt="Galexis" width="150" style="display:block;margin:0 auto;border:0;outline:none;height:auto;max-width:150px;" />`;
  }
  return `<span style="font-family:${HEADING_FONT};font-size:30px;color:#ffffff;letter-spacing:1px;">Galexis</span>`;
};

export const HEADER_CID = "galexis-header";

export const orderConfirmationTemplate = (data: IOrderConfirmationData) => {
  const orderNumber = formatOrderNumber(data);

  const itemRows = data.items
    .map((item) => {
      const number = item.itemNumber
        ? `<span style="display:inline-block;margin-right:8px;padding:2px 8px;border-radius:10px;background:${COLOR.badge};color:${COLOR.accent};font-size:12px;font-weight:bold;">${escapeHtml(
            item.itemNumber
          )}</span>`
        : "";
      const qty = item.quantity > 1 ? ` <span style="color:${COLOR.muted};">x ${item.quantity}</span>` : "";

      return `<tr>
        <td style="padding:14px 0;border-bottom:1px solid ${COLOR.border};font-family:${BODY_FONT};font-size:15px;line-height:1.5;color:${COLOR.text};">${number}${escapeHtml(
          item.title
        )}${qty}</td>
        <td align="right" style="padding:14px 0 14px 16px;border-bottom:1px solid ${COLOR.border};font-family:${BODY_FONT};font-size:15px;color:${COLOR.accent};white-space:nowrap;">${escapeHtml(
          data.currency
        )} ${lineTotal(item, data)}</td>
      </tr>`;
    })
    .join("\n");

  const greeting = data.customerName
    ? `<p style="margin:0 0 16px 0;font-family:${BODY_FONT};font-size:15px;color:${COLOR.muted};">Hi ${escapeHtml(
        data.customerName
      )},</p>`
    : "";

  const link = (href: string, label: string) =>
    `<a href="${href}" style="color:${COLOR.accent};text-decoration:underline;">${label}</a>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light" />
  <title>Purchase receipt - Galexis</title>
</head>
<body style="margin:0;padding:0;background:${COLOR.page};" bgcolor="${COLOR.page}">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR.page}" style="background:${COLOR.page};">
    <tr>
      <td align="center" style="padding:28px 12px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
          <tr>
            ${
              data.hasHeaderImage
                ? `<td bgcolor="${COLOR.bannerFallback}" style="background:${COLOR.bannerFallback};border-radius:16px 16px 0 0;font-size:0;line-height:0;">
              <img src="cid:${HEADER_CID}" alt="Thank you for your purchase" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:16px 16px 0 0;font-family:${HEADING_FONT};font-size:26px;line-height:1.3;color:#ffffff;text-align:center;" />
            </td>`
                : `<td align="center" valign="middle" bgcolor="${COLOR.bannerFallback}" style="background:${COLOR.bannerFallback};border-radius:16px 16px 0 0;padding:34px 24px 38px 24px;">
              <div style="margin:0 0 18px 0;">${logoBlock(data.siteUrl)}</div>
              <h1 style="margin:0;font-family:${HEADING_FONT};font-size:30px;line-height:1.25;font-weight:bold;letter-spacing:0.5px;color:#ffffff;">Thank you for your purchase</h1>
            </td>`
            }
          </tr>
          <tr>
            <td bgcolor="${COLOR.card}" style="background:${COLOR.card};border:1px solid ${COLOR.border};border-top:0;border-radius:0 0 16px 16px;padding:30px 28px;">
              ${greeting}
              <p style="margin:0 0 4px 0;font-family:${BODY_FONT};font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:${COLOR.accent};">Receipt for order</p>
              <p style="margin:0 0 20px 0;font-family:${HEADING_FONT};font-size:26px;color:${COLOR.text};"><strong style="font-weight:normal;">${escapeHtml(
                orderNumber
              )}</strong></p>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${COLOR.border};">
                ${itemRows}
                <tr>
                  <td style="padding:18px 0 0 0;font-family:${BODY_FONT};font-size:16px;font-weight:bold;color:${COLOR.text};">Total</td>
                  <td align="right" style="padding:18px 0 0 16px;font-family:${BODY_FONT};font-size:18px;font-weight:bold;color:${COLOR.accent};white-space:nowrap;">${escapeHtml(
                    data.currency
                  )} ${data.totalAmount.toFixed(2)}</td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:28px;">
                <tr>
                  <td bgcolor="${COLOR.panel}" style="background:${COLOR.panel};border:1px solid ${COLOR.border};border-radius:12px;padding:20px 22px;font-family:${BODY_FONT};font-size:15px;line-height:1.6;color:${COLOR.text};">
                    <p style="margin:0 0 14px 0;">To make an appointment please go to my online appointment book at ${link(
                      SETMORE_URL,
                      SETMORE_URL
                    )}, where you can select a time that is convenient for you.</p>
                    <p style="margin:0 0 14px 0;">I will then send you a Zoom link on the morning or our appointment day.</p>
                    <p style="margin:0;">If you have any questions or concerns, please email me at ${link(
                      `mailto:${CONTACT_EMAIL}`,
                      CONTACT_EMAIL
                    )}.</p>
                  </td>
                </tr>
              </table>

              <p style="margin:24px 0 0 0;font-family:${BODY_FONT};font-size:15px;color:${COLOR.text};">Thank you.</p>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:18px 0 0 0;font-family:${BODY_FONT};font-size:12px;color:${COLOR.muted};">Galexis</td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

/** Plain-text twin of the receipt. Mail without a text part is scored higher by spam filters. */
export const orderConfirmationText = (data: IOrderConfirmationData) => {
  const lines = data.items.map((item) => {
    const label = `${item.itemNumber ? `${item.itemNumber} ` : ""}${item.title}${
      item.quantity > 1 ? ` x ${item.quantity}` : ""
    }`;
    return `- ${label} - ${data.currency} ${lineTotal(item, data)}`;
  });

  return [
    "Thank you for your purchase",
    "",
    data.customerName ? `Hi ${data.customerName},` : "",
    `Receipt for order ${formatOrderNumber(data)}`,
    "",
    ...lines,
    "",
    `Total: ${data.currency} ${data.totalAmount.toFixed(2)}`,
    "",
    `To make an appointment please go to my online appointment book at ${SETMORE_URL}, where you can select a time that is convenient for you.`,
    "",
    "I will then send you a Zoom link on the morning or our appointment day.",
    "",
    `If you have any questions or concerns, please email me at ${CONTACT_EMAIL}.`,
    "",
    "Thank you.",
  ]
    .filter((line, i, all) => !(line === "" && (all[i - 1] === "" || i === 0)))
    .join("\n");
};
