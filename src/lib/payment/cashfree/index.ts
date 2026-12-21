// Cashfree Phase 2 — sandbox provider barrel.
//
// IMPORTANT: importing this module does NOT enable Cashfree. The provider
// registry entry (`src/lib/payment/providers.ts`) still says `available: false`,
// so `isPaymentGatewayEnabled("cashfree")` stays false even when a driver is
// registered, and participants keep using the manual `qr_upi` flow.

export {
  CASHFREE_DEFAULT_API_VERSION,
  CASHFREE_DEFAULT_TIMEOUT_MS,
  CASHFREE_PRODUCTION_BASE_URL,
  CASHFREE_REQUIRED_ENV_VARS,
  CASHFREE_SANDBOX_BASE_URL,
  CASHFREE_SENSITIVE_HEADERS,
  cashfreeAuthHeaders,
  cashfreeBaseUrlFor,
  cashfreeOrderEndpoint,
  cashfreeOrderPaymentsEndpoint,
  cashfreeOrdersEndpoint,
  resolveCashfreeConfig,
  resolveCashfreeEnvironment,
  type CashfreeConfig,
  type CashfreeConfigResult,
  type CashfreeEnv,
  type CashfreeEnvironment,
} from "./config";

export {
  CASHFREE_SANDBOX_CHECKOUT_ENV,
  isCashfreeCheckoutEnabled,
  resolveCashfreeCheckoutGate,
  type CashfreeCheckoutGate,
} from "./enablement";

export {
  CASHFREE_CLIENT_ERROR_CODES,
  CashfreeError,
  redactPayload,
  redactSensitive,
  type CashfreeErrorCode,
} from "./errors";

export {
  CASHFREE_PAYMENT_STATUS_MAP,
  isKnownCashfreeStatus,
  normalizeCashfreeStatus,
} from "./status";

export {
  buildCashfreeCustomerDetails,
  normalizeCashfreeEmail,
  normalizeCashfreeName,
  normalizeCashfreePhone,
  type CashfreeCustomerDetails,
  type GatewayCustomerInput,
} from "./customer";

export {
  CashfreeGatewayDriver,
  createCashfreeGatewayDriver,
  type CashfreeDriverOptions,
  type CashfreeFetch,
  type CashfreeOrderContext,
} from "./driver";

export {
  CASHFREE_WEBHOOK_MAX_AGE_SECONDS,
  CASHFREE_WEBHOOK_MAX_BODY_BYTES,
  CASHFREE_WEBHOOK_PATH,
  CASHFREE_WEBHOOK_SECRET_ENV,
  CASHFREE_WEBHOOK_SIGNATURE_HEADER,
  CASHFREE_WEBHOOK_TIMESTAMP_HEADER,
  CASHFREE_WEBHOOK_VERSION_HEADER,
  buildCashfreeEventId,
  computeCashfreeSignature,
  parseCashfreeWebhookPayload,
  resolveCashfreeWebhookSecret,
  verifyCashfreeWebhook,
  verifyCashfreeWebhookSignature,
  type CashfreeWebhookFailure,
  type CashfreeWebhookPayload,
  type CashfreeWebhookVerificationResult,
} from "./webhook";
