/**
 * All money in this shop is US dollars. Amounts are stored as dollars with two decimals,
 * but every calculation and every call to Stripe or PayPal uses whole cents, so
 * floating point error can never change a total.
 */
export const CURRENCY = "USD";

/** Dollars to whole cents: 19.99 -> 1999 (never 1998.9999999999998). */
export const toCents = (dollars: number): number => Math.round((dollars + Number.EPSILON) * 100);

/** Whole cents to dollars with two decimals: 1999 -> 19.99. */
export const fromCents = (cents: number): number => Math.round(cents) / 100;

/** Rounds a dollar amount to two decimals. */
export const roundMoney = (dollars: number): number => fromCents(toCents(dollars));

/** Adds dollar amounts through cents. */
export const sumMoney = (amounts: number[]): number =>
  fromCents(amounts.reduce((total, amount) => total + toCents(amount), 0));

/** True when the amount has at most two decimals (so no cent is lost on the way). */
export const hasValidCents = (dollars: number): boolean =>
  Number.isFinite(dollars) && Math.abs(dollars * 100 - Math.round(dollars * 100)) < 1e-6;

export const MAX_PRICE = 99999.99;

/** "$1,299.00" */
export const formatUsd = (dollars: number): string =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: CURRENCY }).format(dollars);
