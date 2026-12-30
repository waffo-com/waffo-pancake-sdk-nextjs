# Changelog

All notable changes to `@waffo/pancake-nextjs` will be documented in this file.

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versioning follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- **`Webhook` works in App Router route handlers when imported from `@waffo/pancake-nextjs/server`.** The README told you to import it from `@waffo/pancake-nextjs`, a client entry (`"use client"`), so `next build` failed while collecting page data for the route. `Webhook` and the `WebhookConfig` type are now exported from `/server`: change the import in your `route.ts`. The `Webhook` export of the main entry is deprecated; it stays for code outside the App Router (Pages Router API routes, plain Node) and still fails in App Router route handlers.

## [0.11.0] - 2026-12-03

Webhook handlers for the session events of the one-page checkout: `onCheckoutCompleted` / `onCheckoutExpired`, typed with `WebhookCheckoutSessionData` from `@waffo/pancake-ts` 0.29.0.

### Added

- **`onCheckoutCompleted`** (`checkout.completed`) and **`onCheckoutExpired`** (`checkout.expired`) — how a one-page checkout session ended: completed (the one-time order was paid or the subscription was activated, alongside `onOrderCompleted` / `onSubscriptionActivated`) or expired without completing. `event.eventId` is the checkout session ID (`cs_…`). Sessions moved back to the legacy checkout, and legacy checkout sessions, send neither event. Both handlers receive `WebhookEvent<WebhookCheckoutSessionData>` (`sessionId`, `status`, `orderId` — `null` when the session expired before an order was created). A session produces at most one checkout event, but the same event can be delivered more than once (retried on a timeout or a non-2xx response, or resent manually); `event.eventId` stays the same on every redelivery — deduplicate on it atomically, in the same transaction as the change it triggers (the README example shows how).
- **`WebhookCheckoutSessionData`** re-exported from `@waffo/pancake-ts`.

### Changed

- **Depends on `@waffo/pancake-ts` `^0.29.0`** (was `^0.27.0`) — the version that adds `WebhookCheckoutSessionData`.

## [0.10.0] - 2026-10-27

Customers can use coupon codes and promotion codes at checkout for one-time products, new subscriptions and plan changes. The built-in data hooks work against the current GraphQL schema — their return types change, see the BREAKING entries under Changed.

### Added

- **`LinkCheckoutProps.discountCode` (optional `string`)** — link checkout sends it to the product page as `discount_code`. The code is applied and locked: the customer sees the discount but no code entry field. Without it the product page shows a code entry field only when the store has a coupon or promotion code that can be used on the product (see [Code Entry Field](https://docs.waffo.ai/guides/discounts#code-entry-field)). Works for one-time and subscription products; on a subscription the coupon's duration decides how many billing periods are discounted (a free trial uses no discount, and it starts with the first paid period).
- **`allowPromotionCodes` passes through `createCheckoutAction`** for anonymous and authenticated checkout, showing a code entry field on the checkout page. The typed prop comes with `@waffo/pancake-ts` 0.27.0, the release that adds `couponId` / `allowPromotionCodes` to `CreateCheckoutSessionParams`.
- **`allowPromotionCodes` passes through `createCheckoutAction` on plan changes** (`planChange` / `authenticatedPlanChange`), showing a code entry field on the change confirmation page. A code the customer enters replaces the subscription's current discount; without one, the current discount carries over to the new plan while it still applies — see [Discounts](https://docs.waffo.ai/guides/discounts#plan-changes). Typed with `@waffo/pancake-ts` 0.27.0, like the new-purchase prop.
- **`listTotal` / `discountAmount` on webhook amount blocks** — `event.data.listPrice` (payment events) and `event.data.originalPayment` (refund events) in `Webhook()` handlers are typed with the price before the discount and the tax-inclusive discount, read as `listTotal - discountAmount = total`. No code change in this package: the fields come with the `WebhookEventData` re-exported from `@waffo/pancake-ts` 0.27.0.
- **`CustomerOrdersOptions`, `CustomerPaymentsOptions`, `CustomerOrderPayment`, `MerchantSalesOptions`, `MerchantSalesGranularity`, `GraphQLMoney`** types.
- **`MerchantOnlyCheckoutField` and `WithoutMerchantOnlyFields<T>`** types in `@waffo/pancake-nextjs/server` — the fields the checkout server action strips, and the helper that types them `never`.

### Changed

- **Depends on `@waffo/pancake-ts` `^0.27.0`** (was `^0.26.0`).

The built-in data hooks queried fields the GraphQL schema does not have, so every call to `useCustomerOrders`, `useCustomerPayments`, `useMerchantOrders`, `useMerchantSales` and `useMerchantSubscriptions` failed. Their queries now follow the schema, which changes the returned shapes:

- **BREAKING: `product` → `productVersion` on orders and subscriptions.** `CustomerOnetimeOrder`, `CustomerSubscriptionOrder`, `MerchantOrder` and `MerchantSubscription` carry `productVersion: { productId, versionNumber, name } | null` (subscriptions add `billingPeriod`) — the product version the order was placed for. Migrate `order.product?.name` → `order.productVersion?.name` and `order.product?.id` → `order.productVersion?.productId`.
- **BREAKING: payment amounts are `amount: { amount, currency, display }`.** `CustomerPayment` and the `payments` on customer and merchant orders replace `snapshotDisplayAmount` / `snapshotDisplayCurrency` with `amount` (`GraphQLMoney`: minor-unit integer string, ISO 4217 currency, major-unit display string), the total charged to the buyer. Migrate `p.snapshotDisplayAmount` → `p.amount.display` and `p.snapshotDisplayCurrency` → `p.amount.currency`.
- **BREAKING: `cancelAt` → `canceledAt`** on `CustomerSubscriptionOrder` and `MerchantSubscription`.
- **BREAKING: `useMerchantSales(query, storeId)` → `useMerchantSales(query, { storeId, startDate, endDate, currency, granularity? })`.** Store statistics need a time range (`startDate` inclusive, `endDate` exclusive, ISO 8601), and revenue is reported in one `currency`. `SalesOverview` keeps its fields: `totalRevenue` and `revenueByPeriod` are the succeeded-payment revenue in `currency` at the expected amount after discounts — the total priced at checkout, not the amount the payment channel actually collected (`"0"` / `[]` when there is none), `totalCustomers` counts distinct buyers in the range, and `granularity` (`"DAY"` default, `"WEEK"`, `"MONTH"`, `"QUARTER"`, `"YEAR"`, `"ALL_TIME"`) sets the `revenueByPeriod` buckets.
- **BREAKING: `createCheckoutAction` drops `priceSnapshot`, `withTrial`, `changeAmount` and `changeCreditAmount` on every flow** — anonymous, authenticated, `planChange` and `authenticatedPlanChange` — and `CheckoutActionParams`, `AnonymousCheckoutProps` and `AuthenticatedCheckoutProps` type them (and `couponId` / `promotionCode`) as `never`, so passing one is a compile error. A Server Action is callable from the browser with any arguments and this one signs with your API Key: a forwarded `priceSnapshot` let a customer choose their own price, `withTrial` overrode your trial rules, and `changeAmount` / `changeCreditAmount` set the charge or credit of a plan change. Migration: remove these props from `<CheckoutButton>` / `useCheckout()` and these fields from `checkout({ ... })` calls; where you need them, call `@waffo/pancake-ts` from your own server code after your own checks — `client.checkout.anonymous.create({ ..., priceSnapshot, withTrial })`, `client.checkout.authenticated.create({ ... })`, `client.checkout.createPlanChangeSession({ ..., changeCreditAmount })` or `client.checkout.authenticated.createPlanChange({ ... })` — and redirect to the returned `checkoutUrl`. See [Custom Price and Trial](./README.md#custom-price-and-trial) and [Plan Change Links](./README.md#plan-change-links).
- **`useCustomerOrders(options?)` takes `{ storeId?, storeSlug? }`, `useCustomerPayments(options?)` takes `{ storeId? }`.** The order lists only return orders of the store you name: call `useCustomerOrders({ storeId })` or `useCustomerOrders({ storeSlug })` — without either, both lists are empty. `useCustomerPayments` without `storeId` returns every payment the customer session can read.

### Fixed

- **Data hooks surface GraphQL errors.** Customer hooks returned `result.data` and dropped the response's `errors`; merchant hooks read fields of `data` even when it was `null` (`Cannot read properties of null`). All six data hooks now put the GraphQL error messages, verbatim and joined with `"; "`, into `error`, and leave `data` at `null` when the server sends none.
- **Data hooks clear `data` on a failed request and ignore stale responses.** A failed fetch or `refetch()` sets `data` to `null` next to `error` instead of keeping the previous result, and when the options change (another store, time range or currency) while a request is in flight, only the latest request's response or error is applied — an earlier one arriving late is discarded.
- **Merchant hooks declare `$storeId` as `String!`**, the type the `storeId` arguments take; `ID!` was rejected by the server.

### Security

Every earlier version (0.9.0 and before) forwards all checkout fields from the browser as is. If you expose `createCheckoutAction` to the browser — the documented setup — upgrade, or wrap it so that only the fields you allow reach it.

- **`createCheckoutAction` strips `couponId` and `promotionCode` on every flow, plan changes included.** A Server Action is callable from the browser with any arguments and this one signs with your API Key, the credential allowed to apply a coupon or prefill a promotion code — forwarding them would let a customer apply any of your coupons, or prefill any promotion code as if you had chosen it, on their own purchase or plan change. Both are also left off `AnonymousCheckoutProps`, `AuthenticatedCheckoutProps` and every shape of `CheckoutActionParams`. To apply a coupon or prefill a code, call `@waffo/pancake-ts` from your own server code after checking that the customer is entitled to it.
- **`createCheckoutAction` strips `priceSnapshot`, `withTrial`, `changeAmount` and `changeCreditAmount` on every flow** for the same reason — see the BREAKING entry under Changed for the migration.

## [0.9.0] - 2026-10-10

Customers signed in to a merchant's app can enter the store's customer portal without email verification.

### Added

- **`createCustomerPortalRedirect(config, { resolveAuthenticatedCustomer, loginUrl?, onError? })`** in `@waffo/pancake-nextjs/server` — returns a GET Route Handler. It asks your `resolveAuthenticatedCustomer(request)` for `{ storeId, buyerIdentity }` from your own authenticated session, calls `client.auth.createCustomerPortalLink()` and answers `302` to the tokenized portal URL. A `null` resolver result answers `302` to `loginUrl`, or `401` when it is not set; a failed link creation goes to `onError`, or a generic `502`. Every response the handler builds sets `Cache-Control: no-store` and `Referrer-Policy: no-referrer`. The SDK reads no identity from the request itself.
- **Default error logging in `createCustomerPortalRedirect`.** Without `onError`, a failed link creation writes one `console.error` line — `[waffo-pancake] createCustomerPortalRedirect failed: <error message>` — before the generic `502`. Only the message is logged, never the error object; a `#token=` fragment is redacted. With `onError` nothing is logged: that is where your own logging goes.
- **`AuthenticatedPortalCustomer`, `CustomerPortalRedirectOptions`, `CustomerPortalRouteHandler`** types.

### Changed

- **`createCustomerTokenAction` documentation** states that it is a generic token primitive and must not be used as an unauthenticated portal entry. Its behavior is unchanged.
- **`@waffo/pancake-ts` dependency raised to `^0.26.0`** — the version that adds `auth.createCustomerPortalLink()`. The range also picks up 0.24.0 (webhook amount fields; the six generic amount fields are deprecated, not removed) and 0.25.0 (refund payloads carry what the refunded payment collected); neither is breaking.

## [0.8.0] - 2026-09-20

Picks up plan change links from `@waffo/pancake-ts` 0.23.0, **and its idempotency change** — see the BREAKING entries under Changed before upgrading.

### Added

- **`CheckoutActionParams` accepts two plan change shapes.** `type: "planChange"` issues a link that changes an existing subscription to another plan (`originOrderId` required, delegates to `checkout.createPlanChangeSession()`); `type: "authenticatedPlanChange"` does the same with a customer identity, appending the issued session token to the URL (`checkout.authenticated.createPlanChange()`). The returned `checkoutUrl` points at the change confirmation page (`…/store/{slug}/change/{sessionId}`), so redirect the customer there rather than to the cashier. There is no anonymous plan change — a Store Slug session has no subscription to attribute the change to.

- **`CustomerSessionActionType` gains `createPlanChangeSession`** — the customer-driven half of a plan change, delegating to the customer session method of the same name. This is the path `selfServicePlanChange` gates: the platform requires the subscription to belong to that customer, the target plan to be in the same product group, and that group's switch to be on, answering 403 otherwise. Its params carry none of the merchant-only pricing fields, and — like every customer session call — the request has no idempotency key.

### Changed

- **BREAKING: no idempotency key is sent any more unless you pass one.** `@waffo/pancake-ts` 0.23.0 stopped deriving keys, so every write that goes through a server action here is no longer deduplicated by the gateway: a call retried after a timeout executes twice. To keep retry safety, pass a key as the new optional last argument — `checkout(params, { idempotencyKey })`, `issueCustomerToken(params, { idempotencyKey })`, `customerAction(token, type, params, { idempotencyKey })`. Uniqueness is yours to guarantee (≤256 chars of letters, numbers, `-`, `_`). No compensating behavior was added: no automatic retry, no local dedup, no fallback key.
- **`CheckoutAction`, `CustomerTokenAction` and `CustomerSessionAction` gained an optional trailing `RequestOptions`** and re-export that type. Existing call sites are unaffected — the argument is optional. `MerchantQueryAction` is unchanged: GraphQL queries are reads and take no key.
- **`@waffo/pancake-ts` dependency raised to `^0.23.0`** — the version that introduces the plan change methods and `GroupRules.selfServicePlanChange`.

## [0.7.0] - 2026-09-02

Picks up the narrowed webhook contract from `@waffo/pancake-ts` 0.20.0.

### Removed

- **`onSubscriptionUpdated`** — the platform has no publisher for `subscription.updated`. Plan changes dispatch to `onSubscriptionPlanChanged`.

### Added

- **`onSubscriptionRenewed`** (`subscription.renewed`) — the current billing period rolled forward. Carries the new period; use it where you previously read the period off `subscription.payment_succeeded`.
- **`onSubscriptionRecovered`** (`subscription.recovered`) — a retried charge brought a past-due subscription back to active.
- **`onSubscriptionPlanChanged`**, **`onSubscriptionPlanChangeScheduled`**, **`onSubscriptionPlanChangeFailed`** — the three plan-change events.

### Changed

- `@waffo/pancake-ts` dependency range raised to `^0.20.0`. `subscription.payment_succeeded` no longer carries `billingPeriod`, `currentPeriodStart`, `currentPeriodEnd`, `canceledAt` or `orderStatus` — see that package's webhook guide for the migration path.

---

## [0.6.0] - 2026-08-18

Picks up the trial period price types from `@waffo/pancake-ts` 0.19.0.

### Added

- **`PriceSnapshot`** re-exported from `@waffo/pancake-ts` — the type the `priceSnapshot` prop accepts on `CheckoutButton` and on the params of `createCheckoutAction`. `PriceInfo` continues to carry `trialAmount` for product-level pricing.

### Changed

- `@waffo/pancake-ts` dependency range raised to `^0.19.0`.

---

## [0.5.0] - 2026-08-08

Picks up the `@waffo/pancake-ts` fix that makes customer sessions reach the API at all.

### Fixed

- **`createCustomerSessionAction` reached the gateway but never the API.** Every action it dispatched — `cancelSubscription`, `cancelOnetimeOrder`, `reactivateSubscription`, `createRefundTicket`, `resubmitRefundTicket`, `query` — was rejected with HTTP 400 `Incomplete JWT authentication headers`, because the underlying session client omitted `X-Environment`. Fixed in `@waffo/pancake-ts` 0.18.0; no code change here beyond the dependency.
- **`createWebhookHandler` no longer rejects legitimate delivery retries.** The signature timestamp is stamped before the first attempt and retries reuse it, so late retries arrived outside the old 5-minute replay window. The default is now 45 minutes past / 1 minute future, inherited from `@waffo/pancake-ts` 0.18.0. `verifyOptions` passes through unchanged, including the new `futureToleranceMs`.

### Changed

- **`createCustomerSessionAction(config)` requires `config.environment`** (`"test"` or `"prod"`), forwarded to the customer session. Without it the action throws `WaffoPancakeError` (400, `layer: "sdk"`) on the first call. `createCustomerTokenAction` is unaffected — token issuance authenticates with the API Key, whose environment the gateway derives from the key itself.
- `@waffo/pancake-ts` dependency range raised to `^0.18.0`.

---

## [0.4.0] - 2026-07-28

Adds per-transaction payment method selection to checkout.

### Added

- **`PaymentMethod`** — re-exported from `@waffo/pancake-ts`; the union of payment methods offered on the checkout page (`"card"` / `"applepay"` / `"googlepay"` / `"wechat"`).
- **`includePaymentMethods` / `excludePaymentMethods` on checkout** — anonymous/authenticated checkout props and `<CheckoutButton>` now accept an optional whitelist or blacklist (typed `PaymentMethod[]`), forwarded to the checkout session to select the methods offered. The two are mutually exclusive. Inherited from `@waffo/pancake-ts` checkout params; requires `@waffo/pancake-ts` >= 0.16.0.

### Changed

- `@waffo/pancake-ts` dependency range raised to `^0.16.0`.

---

## [0.3.0] - 2026-07-17

Adds cashier language selection to checkout.

### Added

- **`CashierLanguage`** — re-exported from `@waffo/pancake-ts`; the union of supported checkout cashier languages (IETF BCP 47, e.g. `"en"`, `"pt-BR"`).
- **`language` on checkout** — anonymous/authenticated checkout props and `<CheckoutButton>` now accept an optional `language` (typed `CashierLanguage`), forwarded to the checkout session as the hosted page's default language. Inherited from `@waffo/pancake-ts` checkout params; requires `@waffo/pancake-ts` >= 0.13.0.

## [0.2.0] - 2026-07-14

### Changed

- **Public API renamed from "buyer" to "customer"** — the merchant's end consumer is called a customer across the SDK (matching the session-token JWT role). New primary names:
  - Hooks: `useBuyer` → `useCustomer` · `useBuyerOrders` → `useCustomerOrders` · `useBuyerPayments` → `useCustomerPayments` · `useBuyerRefundTickets` → `useCustomerRefundTickets`
  - Server action factories (`@waffo/pancake-nextjs/server`): `createBuyerTokenAction` → `createCustomerTokenAction` · `createBuyerSessionAction` → `createCustomerSessionAction`
  - Types: `BuyerConfig` → `CustomerConfig` · `BuyerActionState` → `CustomerActionState` · `UseBuyerReturn` → `UseCustomerReturn` · `BuyerOnetimeOrder` → `CustomerOnetimeOrder` · `BuyerSubscriptionOrder` → `CustomerSubscriptionOrder` · `BuyerPayment` → `CustomerPayment` · `BuyerRefundTicket` → `CustomerRefundTicket` · `BuyerTokenAction` → `CustomerTokenAction` · `BuyerSessionAction` → `CustomerSessionAction` · `BuyerSessionActionType` → `CustomerSessionActionType`
  - `<WaffoPancakeProvider>`: the config prop is now `customer` (the `buyer` prop is still accepted; `customer` wins when both are set)
- **Wire contract unchanged** — request/payload field names stay as-is: `buyerIdentity` (checkout params, `issueSessionToken` params), `buyerEmail` (webhook event data, GraphQL fields), HTTP paths, and header names. No server-side changes required.

### Deprecated

- All previous "buyer" names remain exported as working aliases of the new "customer" names (marked `@deprecated`) and will be removed in the next release: `useBuyer`, `useBuyerOrders`, `useBuyerPayments`, `useBuyerRefundTickets`, `createBuyerTokenAction`, `createBuyerSessionAction`, the `Buyer*` types listed above, and the `buyer` prop on `<WaffoPancakeProvider>`.

## [0.1.9] - 2026-06-05

### Changed

- **Bumped peer `@waffo/pancake-ts` to `^0.11.0`** to pick up nullable `description` / `successUrl` on Create/Update Product params, aligning with backend product-service v2026.6.4 which accepts `null` (or `""`) to clear these fields and enforces `name ≤ 64 chars` to match the PSP `goodsName` cap. The wrapper passes through transparently — `useMerchant()` product mutations and any direct `client.onetimeProducts` / `client.subscriptionProducts` calls now accept `null` for these two fields. See [`@waffo/pancake-ts@0.11.0` CHANGELOG](https://github.com/waffo-com/waffo-pancake-sdk-ts/blob/main/CHANGELOG.md#0110---2026-06-05) for the migration diff.

## [0.1.8] - 2026-06-01

### Changed

- **Bumped peer `@waffo/pancake-ts` to `^0.10.0`** to pick up the full 19-field `NotificationSettings` schema and the merchant-writable type narrowing. The wrapper surfaces this transparently — any consumer reading `notificationSettings` via the wrapped client now gets the 11 newly added boolean toggles (`emailTrialStarted/Ending` + 9 `notify*` for subscription/chargeback/payout). Direct callers of `client.stores.update({ notificationSettings: ... })` benefit from the new TS narrowing that rejects platform-managed `email*` keys at compile time. See [`@waffo/pancake-ts@0.10.0` CHANGELOG](https://github.com/waffo-com/waffo-pancake-sdk-ts/blob/main/CHANGELOG.md#0100---2026-06-01) for the full surface and migration guide.

## [0.1.7] - 2026-05-21

### Changed

- **Bumped peer `@waffo/pancake-ts` to `^0.9.0`** to pick up the new flat dual-key external-id fields. The wrapper surfaces these transparently — `CheckoutButton` / `useCheckout` now accept `orderMerchantExternalId`; `useBuyer().createRefundTicket` accepts `refundTicketMerchantExternalId`. See [`@waffo/pancake-ts@0.9.0` CHANGELOG](https://github.com/waffo-com/waffo-pancake-sdk-ts/blob/main/CHANGELOG.md#090---2026-05-21) for the full additive surface.

## [0.1.6] - 2026-05-17

### Changed

- **Bumped peer `@waffo/pancake-ts` to `^0.8.0`** to pick up the envelope-unification fixes:
  - GraphQL queries now actually return data (prior `@waffo/pancake-ts` versions stripped one envelope layer too many, leaving `result.data` undefined). `use-merchant-data.ts` and `use-buyer-data.ts` hooks transitively benefit.
  - GraphQL queries no longer carry `X-Idempotency-Key`, so subsequent identical queries hit the live DB instead of the gateway's 24h cache.
  - REST `warnings` (with `aiHint` migration notices) are no longer dropped on the way back through the SDK.

No source changes in this package; behavior changes flow through `@waffo/pancake-ts`. See [`@waffo/pancake-ts` 0.8.0 release notes](../waffo-pancake-sdk-ts/CHANGELOG.md#080---2026-05-17) for full details and caller migration guidance.

## [0.1.5] - 2026-04-22

### Added

- **MIT LICENSE file** — repository now includes the full MIT license text. `LICENSE` is also included in the npm package via the `files` field.

## [0.1.3] - 2026-04-18

### Changed

- **Dependency `@waffo/pancake-ts` bumped to `^0.5.0`** — picks up enriched `WebhookEventData` with full transaction chain fields (order status, payment details, subscription info, refund data, metadata). Webhook handlers automatically receive the new fields via the existing `EventHandler<WebhookEventData>` generic type.

## [0.1.2] - 2026-04-15

### Fixed

- **`useBuyerRefundTickets`** — the underlying GraphQL query was selecting non-existent top-level fields (`reason`, `requestedAmount`, `requestedCurrency`); these live under `versionData` because each ticket can have multiple submissions. Query now selects `versionData { reason, requestedAmount { amount, currency } }` and `versionNumber`. The `BuyerRefundTicket` interface is updated accordingly. **Breaking shape change for any consumer that read these fields**: replace `ticket.reason` → `ticket.versionData?.reason`, and `ticket.requestedAmount` → `ticket.versionData?.requestedAmount?.amount` (now display-formatted, e.g. `"29.00"`, paired with `requestedAmount.currency`).

### Compatibility

- **`useMerchantSales`** — `SalesOverview.totalRevenue` and `SalesOverview.revenueByPeriod[].amount` are now display-formatted strings (e.g. `"9.99"`) instead of minor-currency-unit strings. The TypeScript type is unchanged (`string`), but consumers must drop any `parseInt() / 100` or similar conversion. JSDoc updated to reflect the semantic. Aligns with `waffo-pancake-graphql-service` v2026.04.15.1.

### Changed

- **Dependency `@waffo/pancake-ts` bumped to `^0.4.1`** — to pick up the new `RefundTicketVersionData` type. `BuyerRefundTicket.versionData` now uses that shared type instead of a locally redefined one.

### Added

- **Re-exports from `@waffo/pancake-ts`** — `RequestedAmount` and `RefundTicketVersionData` are now re-exported from this package for direct use in client components.

## [0.1.1] - 2026-04-15

### Documentation

- **`<CheckoutButton type="authenticated">` examples** — README and JSDoc updated to show `buyerIdentity` and `buyerEmail` as independent inputs. `buyerIdentity` is for order attribution and trial tracking only and is not rendered on the checkout page; pass `buyerEmail` explicitly to pre-fill the email input. Examples now use `buyerIdentity={user.id}` to demonstrate that identity can be any merchant-controlled identifier.
- **`<WaffoPancakeProvider>` JSDoc** — `buyer.identity` example switched to `user.id` with a note clarifying the value must match the `buyerIdentity` used at checkout time, since buyer-portal lookups are keyed by `merchant_provided_buyer_identity`.

Reflects the upstream behavior change in `@waffo/pancake-ts@0.4.0`.

## [0.1.0] - 2026-04-10

### Added

- **`<WaffoPancakeProvider>`** — Context provider that manages the Waffo Pancake client and buyer token lifecycle. Auto-issues session tokens, caches in memory, refreshes 30s before expiry. All buyer hooks read from context — no manual token management.
- **`<CheckoutButton>`** — React component for one-click checkout. Three modes: `type="link"` (instant redirect, no API call), anonymous (API session), `type="authenticated"` (API session + token). All props flattened directly on the component. Popup blocker avoidance via synchronous `window.open`.
- **`useCheckout()`** — React hook for programmatic checkout flow. Same three modes as `CheckoutButton`. Returns `{ checkout, isLoading, error }`.
- **`Webhook()`** — Next.js route handler factory for webhook signature verification. Auto-dispatches to 10 event-specific handlers (`onOrderCompleted`, `onSubscriptionActivated`, `onRefundSucceeded`, etc.). Supports catch-all `onPayload` handler.
- **`useBuyer()`** — React hook for buyer self-service actions. Works with Provider (no args) or standalone (client + token). Actions: `cancelSubscription`, `cancelOnetimeOrder`, `reactivateSubscription`, `createRefundTicket`, `resubmitRefundTicket`, `query`.
- **`useBuyerOrders()`** — Fetch buyer's order history (one-time + subscription) with product info, payments, and billing cycle.
- **`useBuyerPayments()`** — Fetch buyer's payment records with amounts, status, and failure reasons.
- **`useBuyerRefundTickets()`** — Fetch buyer's refund tickets with status and requested amounts.
- **`useMerchantOrders(client, { storeId })`** — Fetch recent orders for a store.
- **`useMerchantSales(client, storeId)`** — Fetch sales overview: revenue, order count, customer count, status breakdown, revenue trend.
- **`useMerchantSubscriptions(client, storeId)`** — Fetch subscription overview: active/canceling/pastDue counts + full list.
- **Re-exports from `@waffo/pancake-ts`** — `WaffoPancake`, `WaffoPancakeError`, `TaxCategory`, `WebhookEventType`, `PriceInfo`, `BillingDetail`, `WebhookEvent`, `WaffoPancakeConfig`. One package, all imports.
