export interface ICheckoutItemInput {
  catalogItemId: string;
  quantity: number;
}

export interface ICreateCheckoutSessionPayload {
  items: ICheckoutItemInput[];
  customerEmail: string;
  customerName?: string;
}

export interface ICheckoutSessionResponse {
  orderId: string;
  checkoutUrl: string;
}