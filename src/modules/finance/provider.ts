/**
 * Online payment (Paymob) comes after go-live (docs/modules/09 "Client finance"). This is the seam it plugs into:
 * nothing on screen uses it yet, and the no-op provider never takes money.
 */
export interface CheckoutRequest {
  invoiceId: string;
  /** Decimal string, EGP (never a number). */
  amount: string;
  clientName: string;
  clientPhone: string | null;
  /** Where the provider sends the client back. */
  returnUrl: string;
}

export type CheckoutResult =
  { status: "UNAVAILABLE" } | { status: "REDIRECT"; url: string; /** ClientPayment.providerRef */ providerRef: string };

export interface PaymentProvider {
  readonly name: string;
  createCheckout(input: CheckoutRequest): Promise<CheckoutResult>;
}

export const noopPaymentProvider: PaymentProvider = {
  name: "none",
  createCheckout: async () => ({ status: "UNAVAILABLE" }),
};
