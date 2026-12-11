/**
 * Shared domain-agnostic UI types for the reusable import-review shell components.
 */

/** Lifecycle status of an import proposal card inside the assistant feed. */
export type ImportReviewStatus = 'PENDING' | 'CONFIRMED' | 'DISMISSED';

/** Visual diff state applied to an `<ImportDiffField>` control wrapper. */
export type ImportFieldState = 'keep' | 'ai' | 'custom' | 'locked' | 'new';

/** Badge color tone for summary pills inside `<ImportReviewSummaryCard>`. */
export type ImportPillTone = 'default' | 'positive' | 'warning' | 'accent';

/** Compact status pill displayed in the chat summary card metadata strip. */
export interface ImportSummaryPill {
	label: string;
	tone?: ImportPillTone;
}

/** Single triage tab option passed to `<ImportReviewModal>`'s `SegmentedControl`. */
export interface ImportTriageTabOption<T extends string = string> {
	value: T;
	label: string;
}
