interface IPricedItem {
  price: number | null;
  isOnSale: boolean;
  salePrice: number | null;
}

/**
 * The price a buyer pays right now: the sale price while the sale is switched on,
 * otherwise the regular price. Shop pages and both checkouts (Stripe, PayPal) use
 * this one function so they can never disagree.
 */
export const getEffectivePrice = (item: IPricedItem): number | null => {
  if (item.isOnSale && item.salePrice !== null) {
    return item.salePrice;
  }
  return item.price;
};
