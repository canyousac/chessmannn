// Phase 2.2 — registration domain engine (ADR-0027).
//
// Pure TypeScript: no React, no Supabase, no server functions. Every future
// registration feature (builder, public form, organizer review, payments,
// check-in) consumes this module rather than reimplementing the rules.

export {
  RegistrationConfigError,
  RESERVED_FIELD_TYPES,
  SYSTEM_FIELD_KEYS,
  SYSTEM_FIELD_TYPES,
  isSystemFieldKey,
  type ConditionOperator,
  type FieldCondition,
  type FieldConditionClause,
  type FieldConditionGroup,
  type FieldConfig,
  type FieldOption,
  type FieldValue,
  type RegistrationFieldDescriptor,
  type RegistrationFieldType,
  type RegistrationJson,
  type ReservedFieldType,
  type SystemFieldKey,
} from "./fieldTypes";

export {
  COMMON_CONFIG_KEYS,
  evaluateCondition,
  isEmptyValue,
  normalizeFieldConfig,
  parseCondition,
} from "./fieldConfig";

export {
  FIELD_REGISTRY,
  FIELD_TYPES,
  defaultAnswers,
  fieldTypesWithCapability,
  getFieldEntry,
  isRegisteredFieldType,
  isReservedFieldType,
  normalizeField,
  normalizeFields,
  type FieldCapabilities,
  type FieldEditorMeta,
  type FieldRegistryEntry,
  type FieldRendererMeta,
  type NormalizedField,
} from "./fieldRegistry";

export {
  buildFieldValidator,
  buildRegistrationSchema,
  isFieldRequired,
  isFieldVisible,
  validateRegistrationAnswers,
  visibleFields,
  type RegistrationAnswers,
  type RegistrationSchema,
  type RegistrationSchemaOptions,
  type RegistrationValidationIssue,
  type RegistrationValidationResult,
} from "./validation";

export {
  ALL_TRANSITIONS,
  REGISTRATION_STATUSES,
  TERMINAL_STATUSES,
  allowedTargets,
  allowedTransitions,
  assertTransition,
  canTransition,
  evaluateTransition,
  illegalTargets,
  isRegistrationStatus,
  isTerminalStatus,
  transitionsForReason,
  type RegistrationStatus,
  type StatusTransition,
  type StatusTransitionResult,
  type TransitionReasonCode,
} from "./status";

export {
  DUPLICATE_SIGNAL_WEIGHTS,
  applyDuplicatePolicy,
  levenshtein,
  nameSimilarity,
  normalizeEmail,
  normalizeName,
  normalizePhone,
  scoreCandidate,
  scoreDuplicates,
  type DuplicateCandidate,
  type DuplicateConfidence,
  type DuplicateMatch,
  type DuplicateMatchedField,
  type DuplicatePolicyDecision,
  type DuplicateReport,
  type DuplicateScoringOptions,
  type DuplicateSignal,
  type DuplicateSubject,
} from "./duplicate-scoring";

export {
  promotableSeats,
  resolveCapacity,
  type CapacityDecision,
  type CapacityInput,
  type CapacityResult,
} from "./capacity";

export {
  resolveWaitlist,
  waitlistPosition,
  type WaitlistEntry,
  type WaitlistEntryInput,
  type WaitlistInput,
  type WaitlistResult,
} from "./waitlist";

export {
  PALETTE_GROUP_LABELS,
  PALETTE_GROUP_ORDER,
  addField,
  builderDefaultAnswers,
  canDeleteField,
  compileBuilderForm,
  createBuilderField,
  duplicateField,
  editableConfigKeys,
  fromDescriptors,
  isValidFieldKey,
  moveField,
  nextFieldId,
  paletteGroups,
  paletteItems,
  removeField,
  renameFieldKey,
  reorderFields,
  slugifyFieldKey,
  toDescriptors,
  uniqueFieldKey,
  updateField,
  updateFieldConfig,
  validateBuilderForm,
  type AddFieldResult,
  type BuilderField,
  type BuilderIssue,
  type BuilderValidation,
  type CompileResult,
  type FieldPatch,
  type PaletteGroup,
  type PaletteItem,
} from "./builder";

export {
  REGISTRATION_TEMPLATES,
  applyTemplate,
  getRegistrationTemplate,
  type RegistrationTemplate,
  type RegistrationTemplateId,
  type RegistrationTemplatePaymentHint,
  type RegistrationTemplateSettings,
} from "./templates";

export {
  buildReviewRows,
  hasRequiredSystemFields,
  projectRegistration,
  projectionPhoneKey,
  type RegistrationProjection,
  type ReviewRow,
} from "./submission";

export {
  SlidingWindowRateLimiter,
  type RateLimitResult,
  type SlidingWindowOptions,
} from "./rate-limit";

// Phase 2.6 — hardening & completion.

export {
  HEADER_ALIASES,
  IMPORT_ROW_STATUS_LABELS,
  MAX_IMPORT_ROWS,
  applyExistingMatches,
  coerceCell,
  importReportCsv,
  importRowSubject,
  mapHeaders,
  normalizeHeader,
  parseRegistrationImport,
  selectImportRows,
  toIsoDate,
  type CoercedCell,
  type ImportColumnMapping,
  type ImportOptions,
  type ImportPreview,
  type ImportRow,
  type ImportRowIssue,
  type ImportRowStatus,
  type ImportSummary,
  type MappingSource,
} from "./import-csv";

export {
  DUPLICATE_RESOLUTION_ACTIONS,
  duplicateMatchViews,
  duplicateResolutionOption,
  duplicateResolutionOptions,
  planDuplicateResolution,
  planMergeAnswers,
  type DuplicateMatchView,
  type DuplicateResolutionAction,
  type DuplicateResolutionInput,
  type DuplicateResolutionOption,
  type DuplicateResolutionPlan,
  type MergePlan,
} from "./duplicate-resolution";

export {
  DUPLICATE_CONFIDENCES,
  EMPTY_AGGREGATE,
  REGISTRATION_SOURCES,
  REPORT_LABELS,
  STATUS_LABELS,
  buildCapacityReport,
  buildDuplicateReport,
  buildRegistrationReport,
  buildSummaryReport,
  buildTrendReport,
  reportToCsv,
  type CapacityReport,
  type DuplicateSummaryReport,
  type RegistrationAggregate,
  type RegistrationReport,
  type RegistrationReportId,
  type RegistrationSourceName,
  type RegistrationSummaryReport,
  type SummaryLine,
  type TrendPoint,
  type TrendReport,
} from "./reports";

export {
  approvalRate,
  buildRegistrationAnalytics,
  formatWidget,
  type AnalyticsWidget,
  type RegistrationAnalytics,
  type SourceSlice,
  type WidgetFormat,
} from "./analytics";

export {
  SubmissionThrottle,
  THROTTLE_TIERS,
  challengeRequired,
  evaluateSubmissionGuard,
  isPlausiblePublicToken,
  registerChallengeVerifier,
  submissionFingerprint,
  verifyChallenge,
  type SpamChallenge,
  type SpamChallengeVerifier,
  type SpamRejectionCode,
  type SpamVerdict,
  type SubmissionGuardInput,
  type SubmissionIdentity,
  type ThrottleTier,
} from "./spam";

// Phase 4 — registration confirmation orchestration (ADR-0031). Derived on
// read from registration + payment facts; owns no state of its own.

export {
  CONFIRMATION_STATE_LABELS,
  READINESS_WEIGHTS_FREE,
  READINESS_WEIGHTS_PAID,
  REGISTRATION_NUMBER_PREFIX,
  formatRegistrationNumber,
  resolveConfirmation,
  type ConfirmationActionCode,
  type ConfirmationBlocker,
  type ConfirmationBlockerCode,
  type ConfirmationInput,
  type ConfirmationNextAction,
  type ConfirmationOwner,
  type ConfirmationPaymentFacts,
  type ConfirmationRegistrationFacts,
  type ConfirmationResult,
  type ConfirmationState,
} from "./confirmation";

export {
  allocateTournamentSequence,
  deriveRegistrationCode,
  formatTournamentRegistrationNumber,
  isValidRegistrationCode,
  normalizeRegistrationCode,
  parseRegistrationNumber,
  pickAvailableRegistrationCode,
  resolveCanonicalRegistrationNumber,
  type CanonicalRegistrationNumberInput,
  type ParsedRegistrationNumber,
} from "./numbering";

export {
  resolveStatusTimeline,
  type StatusStep,
  type StatusStepState,
  type StatusTimelineInput,
} from "./statusTimeline";

export {
  absolutePublicUrl,
  eventRegistrationPath,
  paymentUploadPath,
  publicEventPath,
  publicRegistrationPath,
  registrationStatusPath,
  resumePaymentPath,
  shareableRegistrationPath,
  tournamentRegistrationPath,
} from "./public-link";

export {
  isPublicRegistrationRejected,
  resolvePublicRegistrationOutcome,
  type PublicRegistrationOutcome,
  type PublicRegistrationOutcomeInput,
} from "./publicOutcome";
