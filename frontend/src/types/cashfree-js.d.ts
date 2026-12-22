// @cashfreepayments/cashfree-js ships no types; the page describes the part it uses.
declare module '@cashfreepayments/cashfree-js' {
  export function load(options: { mode: 'sandbox' | 'production' }): Promise<unknown>;
}
