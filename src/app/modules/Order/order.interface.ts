export interface ICheckoutItemInput {
  catalogItemId: string;
  quantity: number;
}

export interface ICreateCheckoutSessionPayload {
  items: ICheckoutItemInput[];
  customerEmail: string;
  /** Kept for older callers; the checkout form sends firstName and lastName. */
  customerName?: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  country?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  comment?: string;
  mailingListOptIn?: boolean;
}

export interface ICheckoutSessionResponse {
  orderId: string;
  checkoutUrl: string;
}

export interface ICreatePayPalOrderResponse {
  orderId: string;
  paypalOrderId: string;
}

export interface ICapturePayPalOrderPayload {
  orderId: string;
  paypalOrderId: string;
}