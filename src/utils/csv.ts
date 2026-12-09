/** One CSV cell, quoted. A leading = + - or @ would run as a formula in a spreadsheet, so it is defused. */
export const csvCell = (value: string) => {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
};
