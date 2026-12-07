import {
	BILL_ENTRY_KINDS,
	BILL_SPLIT_SCOPES,
	type BillCycleStatus,
	type BillEntryKind,
	type BillEntryStatus,
	type BillSplitScope,
	PAYMENT_METHOD_KINDS,
	type PaymentMethodKind,
	RECURRING_AMOUNT_MODES,
	type RecurringAmountMode
} from './types';

export const DIRECT_PAYMENT_LABEL = 'Direto (Pix / Dinheiro)';

export const PAYMENT_METHOD_KIND_LABELS: Record<PaymentMethodKind, string> = {
	CREDIT: 'Crédito',
	DEBIT: 'Débito'
};

export const PAYMENT_METHOD_KIND_OPTIONS: ReadonlyArray<{
	value: PaymentMethodKind;
	label: string;
}> = PAYMENT_METHOD_KINDS.map((kind) => ({
	value: kind,
	label: PAYMENT_METHOD_KIND_LABELS[kind]
}));

export const BILL_ENTRY_KIND_LABELS: Record<BillEntryKind, string> = {
	EXPENSE: 'Despesa',
	CASH_INFLOW: 'Reembolso'
};

export const BILL_ENTRY_KIND_OPTIONS: ReadonlyArray<{
	value: BillEntryKind;
	label: string;
}> = BILL_ENTRY_KINDS.map((kind) => ({
	value: kind,
	label: BILL_ENTRY_KIND_LABELS[kind]
}));

export const BILL_SPLIT_SCOPE_LABELS: Record<BillSplitScope, string> = {
	SHARED: 'Compartilhada',
	PERSONAL: 'Pessoal'
};

export const BILL_SPLIT_SCOPE_OPTIONS: ReadonlyArray<{
	value: BillSplitScope;
	label: string;
}> = BILL_SPLIT_SCOPES.map((scope) => ({
	value: scope,
	label: BILL_SPLIT_SCOPE_LABELS[scope]
}));

export const BILL_CYCLE_STATUS_LABELS: Record<BillCycleStatus, string> = {
	OPEN: 'Aberto',
	CLOSED: 'Fechado'
};

export const BILL_ENTRY_STATUS_LABELS: Record<BillEntryStatus, string> = {
	CONFIRMED: 'Confirmado',
	PENDING: 'Pendente'
};

export const RECURRING_AMOUNT_MODE_LABELS: Record<RecurringAmountMode, string> = {
	FIXED: 'Valor fixo',
	VARIABLE: 'Valor variável'
};

export const RECURRING_AMOUNT_MODE_OPTIONS: ReadonlyArray<{
	value: RecurringAmountMode;
	label: string;
}> = RECURRING_AMOUNT_MODES.map((mode) => ({
	value: mode,
	label: RECURRING_AMOUNT_MODE_LABELS[mode]
}));
