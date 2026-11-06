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
}

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export const orderConfirmationTemplate = (data: IOrderConfirmationData) => {
  // Format order number (e.g. 10,001, 10,002)
  let displayOrderNum = "";
  if (data.orderNumber) {
    displayOrderNum = Number(data.orderNumber).toLocaleString("en-US");
  } else {
    displayOrderNum = "10,001";
  }

  const itemsList = data.items
    .map((item) => {
      // Put session/item number before the title if present and not already at start of title
      let titleWithNumber = item.title;
      if (item.itemNumber && !item.title.startsWith(item.itemNumber)) {
        titleWithNumber = `${item.itemNumber} ${item.title}`;
      }

      const itemTotal = (
        item.unitPrice ? item.unitPrice * item.quantity : data.totalAmount
      ).toFixed(2);

      return `<li style="margin-bottom: 8px;">${escapeHtml(
        titleWithNumber
      )} x ${item.quantity} - ${escapeHtml(data.currency)} ${itemTotal}</li>`;
    })
    .join("\n");

  return `
  <div style="font-family: Arial, Helvetica, sans-serif; max-width: 650px; margin: 0; padding: 24px; color: #111111; line-height: 1.6;">
    <h2 style="font-size: 24px; font-weight: bold; margin: 0 0 20px 0; color: #000000;">
      Thank you for your purchase
    </h2>

    ${
      data.customerName
        ? `<p style="font-size: 15px; margin: 0 0 16px 0; color: #333333;">Hi ${escapeHtml(
            data.customerName
          )},</p>`
        : ""
    }

    <p style="font-size: 16px; margin: 0 0 16px 0; color: #111111;">
      Receipt for order <strong>${displayOrderNum}</strong>
    </p>

    <ul style="margin: 0 0 20px 0; padding-left: 20px; font-size: 15px; color: #222222;">
      ${itemsList}
    </ul>

    <p style="font-size: 16px; font-weight: bold; margin: 0 0 28px 0; color: #000000;">
      Total: ${escapeHtml(data.currency)} ${data.totalAmount.toFixed(2)}
    </p>

    <p style="font-size: 15px; margin: 0 0 14px 0; color: #111111;">
      To make an appointment please go to my online appointment book at <a href="https://danielthehealer.setmore.com" style="color: #0066cc; text-decoration: underline;">https://danielthehealer.setmore.com</a>, where you can select a time that is convenient for you.
    </p>

    <p style="font-size: 15px; margin: 0 0 14px 0; color: #111111;">
      I will then send you a Zoom link on the morning or our appointment day.
    </p>

    <p style="font-size: 15px; margin: 0 0 20px 0; color: #111111;">
      If you have any questions or concerns, please email me at <a href="mailto:daniel@danielthehealer.com" style="color: #0066cc; text-decoration: underline;">daniel@danielthehealer.com</a>.
    </p>

    <p style="font-size: 15px; margin: 0; color: #111111;">
      Thank you.
    </p>
  </div>`;
};
