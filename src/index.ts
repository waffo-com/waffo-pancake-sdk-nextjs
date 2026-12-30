import { Webhook as WebhookFactory } from "./webhook.js";

export { WaffoPancakeProvider } from "./provider.js";
export { CheckoutButton } from "./checkout-button.js";
export { useCheckout } from "./use-checkout.js";
export { useCustomer, useBuyer } from "./use-customer.js";
export {
  useCustomerOrders,
  useCustomerPayments,
  useCustomerRefundTickets,
  useBuyerOrders,
  useBuyerPayments,
  useBuyerRefundTickets,
} from "./use-customer-data.js";
export { useMerchantOrders, useMerchantSales, useMerchantSubscriptions } from "./use-merchant-data.js";

/**
 * Create a Next.js POST route handler for Waffo Pancake webhooks.
 *
 * @deprecated Import `Webhook` from `@waffo/pancake-nextjs/server` instead. App Router route
 * handlers must use `/server`: this entry is a client module (`"use client"`), so calling its
 * `Webhook` from `route.ts` fails `next build`. It only works outside the App Router (Pages
 * Router API routes, plain Node).
 */
export const Webhook = WebhookFactory;

// Re-export types commonly used in client components
export { WaffoPancakeError, ChangeTiming, TaxCategory, WebhookEventType } from "@waffo/pancake-ts";

export type {
  PriceInfo,
  PriceSnapshot,
  BillingDetail,
  RequestedAmount,
  RefundTicketVersionData,
  WebhookEvent,
  WebhookEventData,
  WebhookCheckoutSessionData,
  CashierLanguage,
  PaymentMethod,
  RequestOptions,
} from "@waffo/pancake-ts";

// Local types
export type {
  CheckoutMode,
  CheckoutBaseOptions,
  LinkCheckoutProps,
  AnonymousCheckoutProps,
  AuthenticatedCheckoutProps,
  CheckoutProps,
  UseCheckoutReturn,
  GraphQLMoney,
} from "./types.js";

export type { CustomerConfig, BuyerConfig, WaffoPancakeProviderProps } from "./provider.js";

export type {
  CheckoutButtonProps,
  LinkCheckoutButtonProps,
  AnonymousCheckoutButtonProps,
  AuthenticatedCheckoutButtonProps,
} from "./checkout-button.js";

export type { CustomerActionState, UseCustomerReturn, BuyerActionState, UseBuyerReturn } from "./use-customer.js";

export type { QueryState } from "./use-query.js";

export type {
  CustomerOnetimeOrder,
  CustomerSubscriptionOrder,
  CustomerPayment,
  CustomerRefundTicket,
  CustomerOrderPayment,
  CustomerOrdersOptions,
  CustomerPaymentsOptions,
  BuyerOnetimeOrder,
  BuyerSubscriptionOrder,
  BuyerPayment,
  BuyerRefundTicket,
} from "./use-customer-data.js";

export type {
  MerchantOrder,
  MerchantSubscription,
  SalesOverview,
  SubscriptionOverview,
  MerchantOrdersOptions,
  MerchantSalesOptions,
  MerchantSalesGranularity,
} from "./use-merchant-data.js";

export type { WebhookConfig } from "./webhook.js";

// Server action types (for typing the action prop)
export type {
  CheckoutAction,
  CheckoutActionParams,
  CheckoutActionResult,
  CustomerTokenAction,
  CustomerSessionAction,
  BuyerTokenAction,
  BuyerSessionAction,
  MerchantQueryAction,
} from "./server.js";
