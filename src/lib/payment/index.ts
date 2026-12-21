// Phase 3.1 — payment domain engine (ADR-0028).
//
// Pure TypeScript: no React, no Supabase, no server functions. Every payment
// feature (public payment step, organizer settings, organizer verification and
// future gateways) consumes this module rather than reimplementing the rules.

export {
  DEFAULT_PAYMENT_CURRENCY,
  MAX_ENTRY_FEE,
  PaymentConfigError,
  type OrganizationPaymentMethodConfig,
  type PaymentMethod,
  type PaymentProofInput,
  type PaymentProviderId,
  type PaymentStatus,
  type PaymentVerificationMode,
  type TournamentPaymentSettings,
} from "./types";

export {
  PAYMENT_PROVIDER_IDS,
  PAYMENT_PROVIDERS,
  assertPaymentProviderAvailable,
  getPaymentProvider,
  isPaymentProviderAvailable,
  isPaymentProviderId,
  listAvailablePaymentProviders,
  listReservedPaymentProviders,
  providerMethod,
  type PaymentProviderCapabilities,
  type PaymentProviderEntry,
} from "./providers";

export {
  ALL_PAYMENT_TRANSITIONS,
  PAYMENT_NEEDS_REUPLOAD_LABEL,
  PAYMENT_STATUSES,
  PAYMENT_STATUS_LABELS,
  TERMINAL_PAYMENT_STATUSES,
  allowedPaymentTransitions,
  canTransitionPayment,
  evaluatePaymentTransition,
  initialPaymentStatus,
  isAwaitingVerification,
  isPaymentStatus,
  isReachableNow,
  isTerminalPaymentStatus,
  needsPaymentReupload,
  paymentStatusLabel,
  type PaymentReuploadState,
  type PaymentTransition,
  type PaymentTransitionReason,
  type PaymentTransitionResult,
} from "./status";

export {
  SANDBOX_GATED_PROVIDERS,
  isPaymentProviderSelectable,
  isSandboxGatedProvider,
  listSelectablePaymentProviders,
  type PaymentProviderSelectionContext,
} from "./selection";

export {
  formatPaymentAmount,
  isUpiId,
  normalizeUpiId,
  validateOrganizationPaymentMethod,
  validateTournamentPaymentSettings,
  type OrganizationPaymentMethodInput,
  type TournamentPaymentSettingsInput,
} from "./settings";

export {
  PENDING_RECOVERY,
  PENDING_RECOVERY_AFTER_MS,
  checkoutCtaLabel,
  resolveCheckoutState,
  resolvePendingCopy,
  type CheckoutPhase,
  type CheckoutState,
  type CheckoutStateInput,
} from "./checkout";

export {
  PAYMENT_MANUAL_NOT_ALLOWED,
  PAYMENT_MANUAL_NOT_ALLOWED_MESSAGE,
  isManualProofAllowed,
} from "./manualProof";

// Phase 7.2 — gateway payments are never decided by hand.
export {
  PAYMENT_GATEWAY_NOT_MANUAL,
  PAYMENT_GATEWAY_NOT_MANUAL_MESSAGE,
  allowsManualDecision,
  isGatewayPayment,
  organizerDecisionsFor,
  type OrganizerDecisionContext,
} from "./organizerDecision";

// Phase 7.4 — organizer-facing wording for gateway vs manual payments.
export {
  GATEWAY_TIMELINE_LABELS,
  gatewayTimelineLabel,
  gatewayVerificationNotice,
  isOrganizerGatewayPayment,
  manualNeedsReupload,
  organizerPaymentMethodLabel,
  organizerPaymentStatusLabel,
  paymentMethodLabel,
  paymentProviderLabel,
  showsManualProofUi,
  type GatewayTimelineInput,
  type OrganizerPaymentMethodFacts,
} from "./organizerWording";

// Phase 7.5 — organizer inbox buckets. Classification only: no new payment
// status, no transition, no database change. Rows and counts share this rule.
export {
  ORGANIZER_INBOX_BUCKETS,
  ORGANIZER_INBOX_VIEWS,
  ORGANIZER_INBOX_VIEW_LABELS,
  ORGANIZER_METHOD_FILTERS,
  ORGANIZER_METHOD_FILTER_LABELS,
  countOrganizerInboxBuckets,
  isOrganizerInboxGateway,
  isOrganizerInboxView,
  isOrganizerMethodFilter,
  organizerInboxViewIncludes,
  organizerInboxViewLabel,
  organizerMethodFilterIncludes,
  organizerPaymentInboxBucket,
  resolveOrganizerInboxScope,
  resolveOrganizerInboxView,
  type OrganizerInboxBucket,
  type OrganizerInboxFacts,
  type OrganizerInboxScope,
  type OrganizerInboxView,
  type OrganizerMethodFilter,
  type OrganizerMethodScope,
} from "./organizerInbox";

export { isReturningFromGateway, type GatewayReturnInput } from "./gatewayReturn";

export {
  GATEWAY_PAYMENT_STATUS_DESCRIPTIONS,
  GATEWAY_PAYMENT_STATUS_LABELS,
  gatewayPaymentStatusDescription,
  isGatewayPaymentMethod,
  participantPaymentStatusLabel,
  type ParticipantPaymentMethodFacts,
} from "./participantWording";

export {
  resolvePaymentRequirement,
  shouldCollectPayment,
  type PaymentRequirement,
  type PaymentRequirementInput,
} from "./requirement";

export {
  PROOF_ACCEPTED_TYPES,
  PROOF_MAX_BYTES,
  isUtr,
  normalizeUtr,
  proofExtension,
  proofObjectPath,
  validatePaymentProof,
  validatePaymentProofFile,
  type ProofFileMeta,
  type ProofFileValidation,
  type ProofValidation,
} from "./proof";

export {
  PROOF_RATE_LIMIT_MAX_ATTEMPTS,
  PROOF_RATE_LIMIT_WINDOW_MS,
  QR_MAX_ZOOM,
  QR_MIN_ZOOM,
  QR_ZOOM_STEP,
  buildUpiDeepLink,
  clampQrZoom,
  copyableAmount,
  describePaymentConfirmation,
  evaluateProofRateLimit,
  formatRetryAfter,
  normalizeUpiMobileNumber,
  parsePaymentInstructions,
  paymentAmountSummary,
  readUpiMobileNumber,
  stripPaymentDirectives,
  withUpiMobileNumber,
  type PaymentConfirmationCopy,
  type PublicPaymentInstructionCopy,
  type ProofRateLimitOptions,
  type ProofRateLimitResult,
  type UpiDeepLinkInput,
} from "./public";

// Player-facing summary derivation (live server state wins over resume snapshot).
export {
  PUBLIC_REGISTRATION_STATUS_LABELS,
  derivePublicRegistrationSummary,
  publicRegistrationStatusLabel,
  type LivePublicPaymentContextInput,
  type LivePublicPaymentState,
  type PublicPaymentSnapshotInput,
  type PublicPaymentSummaryView,
  type PublicRegistrationSummary,
  type PublicRegistrationSummaryInput,
} from "./publicSummary";

// Phase 3.5 — organizer verification workspace derivations (ADR-0028 §6).
// The state machine above stays the authority on transitions; this module only
// shapes tabs, queries, bulk plans and the timeline.
export {
  PAYMENT_DECISIONS,
  PAYMENT_DECISION_LABELS,
  PAYMENT_TIMELINE_LABELS,
  PROOF_MAX_ZOOM,
  PROOF_MIN_ZOOM,
  PROOF_ZOOM_STEP,
  VERIFICATION_MAX_PAGE_SIZE,
  VERIFICATION_PAGE_SIZE,
  VERIFICATION_SEARCH_COLUMNS,
  VERIFICATION_SORT_FIELDS,
  VERIFICATION_TABS,
  VERIFICATION_TAB_LABELS,
  VERIFICATION_TAB_STATUSES,
  availableDecisions,
  buildAuditEntry,
  buildPaymentTimeline,
  clampProofZoom,
  decisionTargetStatus,
  evaluatePaymentDecision,
  eventLabel,
  hasActiveVerificationFilters,
  isPaymentDecision,
  isPaymentTimelineEvent,
  isVerificationTab,
  nextRotation,
  normalizeVerificationQuery,
  planBulkDecision,
  tabForPaymentStatus,
  verificationSearchPattern,
  type BulkCandidate,
  type BulkPlan,
  type DecisionEvaluation,
  type NormalizedVerificationQuery,
  type PaymentAuditEntry,
  type PaymentDecision,
  type PaymentEventRow,
  type PaymentTimelineEventType,
  type PaymentTimelineItem,
  type ProofFit,
  type VerificationQueryInput,
  type VerificationSortField,
  type VerificationTab,
} from "./verification";

// Phase 3.6 — payment reporting and analytics (ADR-0028 §7). Derived on read
// from one SQL aggregate; the state machine above stays the authority, these
// modules only shape it into reports and widgets.
export {
  EMPTY_PAYMENT_AGGREGATE,
  EMPTY_TURNAROUND,
  PAYMENT_REPORT_IDS,
  PAYMENT_REPORT_LABELS,
  buildPaymentReport,
  buildPaymentSummaryReport,
  buildPaymentTrendReport,
  buildRevenueReport,
  buildTurnaroundReport,
  formatDuration,
  formatReportAmount,
  paymentReportToCsv,
  type PaymentAggregate,
  type PaymentReport,
  type PaymentReportId,
  type PaymentSummaryLine,
  type PaymentSummaryReport,
  type PaymentTrendPoint,
  type PaymentTrendReport,
  type PaymentTurnaround,
  type RevenueReport,
  type TurnaroundReport,
} from "./reports";

export {
  buildPaymentAnalytics,
  formatPaymentWidget,
  paymentApprovalRate,
  reuploadRate,
  type PaymentAnalytics,
  type PaymentWidget,
  type PaymentWidgetFormat,
} from "./analytics";

export {
  GATEWAY_OUTCOMES,
  GATEWAY_REFERENCE_MAX_LENGTH,
  buildGatewayIdempotencyKey,
  buildGatewayOrderId,
  gatewayOutcomeToPaymentStatus,
  getPaymentGatewayDriver,
  hasPaymentGatewayDriver,
  isGatewayOutcome,
  isGatewayReference,
  isPaymentGatewayEnabled,
  listPaymentGatewayDrivers,
  registerPaymentGatewayDriver,
  requirePaymentGatewayDriver,
  resetPaymentGatewayDrivers,
  type GatewayOrderRequest,
  type GatewayOrderResult,
  type GatewayOutcome,
  type GatewayPaymentSnapshot,
  type GatewayWebhookEvent,
  type GatewayWebhookVerification,
  type PaymentGatewayDriver,
} from "./gateway";

// Phase 8.3 — provider-neutral refund contract. Pure: no HTTP, no provider
// import. The organizer refund workflow (a later phase) talks to THIS, never to
// a Cashfree module.
export {
  TERMINAL_PROVIDER_REFUND_OUTCOMES,
  failedProviderRefund,
  isTerminalProviderRefundOutcome,
  providerRefundError,
  providerSupportsRefunds,
  supportsProviderRefunds,
  unknownProviderRefund,
  type ProviderRefundError,
  type ProviderRefundErrorCode,
  type ProviderRefundExecutor,
  type ProviderRefundOutcome,
  type ProviderRefundRequest,
  type ProviderRefundResult,
} from "./refundProvider";

// Phase 8.1 — refund domain model (Phase 8.0 discovery §3). Pure: no schema, no
// provider call, no UI. A refund never changes payment or registration status.
export {
  ALL_REFUND_TRANSITIONS,
  IN_FLIGHT_REFUND_STATUSES,
  REFUND_CATEGORY_LABELS,
  REFUND_IDEMPOTENCY_PREFIX,
  REFUND_REJECTION_MESSAGES,
  REFUND_STATUSES,
  REFUND_STATUS_LABELS,
  TERMINAL_REFUND_STATUSES,
  allowedRefundTransitions,
  buildRefundIdempotencyKey,
  canRequestRefund,
  canTransitionRefundStatus,
  currencyMatches,
  evaluateRefundRequest,
  evaluateRefundRetry,
  evaluateRefundTransition,
  isCashfreeRefundablePayment,
  isProviderRefundablePayment,
  isGatewayRefundablePayment,
  isInFlightRefundStatus,
  isManualPayment,
  isMinorUnitAmount,
  isRefundIdempotencyKey,
  isRefundStatus,
  isTerminalRefundStatus,
  nextRefundAttempt,
  normalizeCurrency,
  paymentStatusAfterRefund,
  refundChannelFor,
  registrationStatusAfterRefund,
  remainingRefundableAmount,
  summarizeRefunds,
  transitionRefundStatus,
  type PaymentRefund,
  type RefundCategory,
  type RefundChannel,
  type RefundRejectionCode,
  type RefundRequestDecision,
  type RefundRequestInput,
  type RefundRetryDecision,
  type RefundStatus,
  type RefundSummary,
  type RefundTransition,
  type RefundTransitionReason,
  type RefundTransitionResult,
  type RefundablePaymentFacts,
} from "./refund";

// Phase 8.4 — pure glue for the server refund workflow: money at the
// persistence boundary, provider outcome → refund status, and the stable error
// vocabulary shared by the SQL functions and the UI.
export {
  REFUND_WORKFLOW_ERROR_CODES,
  REFUND_WORKFLOW_ERROR_MESSAGES,
  isRefundWorkflowErrorCode,
  refundStatusForProviderOutcome,
  refundWorkflowCodeForProviderError,
  refundWorkflowErrorFrom,
  requiresReconciliation,
  toMajorUnits,
  toMinorUnits,
  type RefundWorkflowErrorCode,
} from "./refundWorkflow";

// Phase 8.5 — presentation helpers for the organizer refund UI. Pure: labels,
// amount formatting, minor-unit input parsing and a mirror of the domain's
// eligibility answer. No rule of its own.
export {
  ORGANIZER_REFUND_CATEGORY_LABELS,
  ORGANIZER_REFUND_STATUS_LABELS,
  REFUND_ACTION_MESSAGES,
  REFUND_AMOUNT_PARSE_MESSAGES,
  formatRefundAmount,
  organizerRefundCategoryLabel,
  organizerRefundStatusLabel,
  parseRefundAmountInput,
  refundActionView,
  refundAmountInputValue,
  refundTimelineLabel,
  validateRefundAmountInput,
  type RefundActionState,
  type RefundActionView,
  type RefundAmountParseCode,
  type RefundAmountParseResult,
  type RefundAmountValidation,
} from "./refundDisplay";
