<script lang="ts">
	/**
	 * Self-contained Renda Fixa import review modal shared by `/assistant` (`FixedIncomeImportCard`)
	 * and `/investments/assets` (`AssetImportModal`). Loads portfolio context via remote RPC,
	 * runs the Renda Fixa diff/grouping engine inside the generic `ImportReviewModal` shell, and
	 * submits confirmed rows through `confirmFixedIncomeImport`.
	 */
	import { TriangleExclamationPoint } from '@lucide/svelte';
	import { isHttpError } from '@sveltejs/kit';
	import {
		buildInitialRowValues,
		type ComputedRowDiff,
		computeRowDiff,
		createInitialImportDraft,
		type FixedIncomeImportAssetOption,
		groupRowsByBroker,
		type ImportDraftState,
		type ImportFieldKey,
		type ImportRowDraft,
		NEW_TARGET_VALUE,
		parseEditableNumber,
		resolveTargetAsset,
		type RfTriageTab,
		syncRowForStatementDateChange,
		validateAndBuildConfirmPayload
	} from '#lib/ai/fixed-income-import-diff';
	import type {
		FixedIncomeImportProposal,
		FixedIncomeImportSummary
	} from '#lib/ai/fixed-income-import-schema';
	import Money from '#lib/components/format/Money.svelte';
	import ImportReviewModal from '#lib/components/import-review/ImportReviewModal.svelte';
	import ImportReviewRowCard from '#lib/components/import-review/ImportReviewRowCard.svelte';
	import { createImportReviewSession } from '#lib/components/import-review/session.svelte';
	import type { ImportTriageTabOption } from '#lib/components/import-review/types';
	import type { ComboboxOption } from '#lib/components/ui/Combobox.svelte';
	import { getToastContext } from '#lib/components/ui/toast.svelte';
	import { RF_TYPE_LABELS } from '#lib/finance/labels';
	import type { AiChatMessage } from '#lib/server/ai/conversations';
	import { isIsoDate } from '#lib/utils/date';
	import { d, formatBRL } from '#lib/utils/decimal';
	import {
		confirmFixedIncomeImport,
		getFixedIncomeImportContext
	} from './fixed-income-import.remote';
	import FixedIncomeImportRowFields from './FixedIncomeImportRowFields.svelte';

	interface Props {
		open: boolean;
		proposal: FixedIncomeImportProposal;
		messageId?: number | null;
		onClose: () => void;
		onLoadError?: () => void;
		onConfirmed?: (
			summary: FixedIncomeImportSummary,
			message: AiChatMessage | null
		) => Promise<void> | void;
		onSubmittingChange?: (submitting: boolean) => void;
	}

	const {
		open,
		proposal,
		messageId = null,
		onClose,
		onLoadError,
		onConfirmed,
		onSubmittingChange
	}: Props = $props();

	const toastController = getToastContext();
	const contextQuery = $derived(open ? getFixedIncomeImportContext() : null);
	const existingAssets = $derived(contextQuery?.ready ? contextQuery.current.existingAssets : []);
	const brokers = $derived(contextQuery?.ready ? contextQuery.current.brokers : []);
	const assetById = $derived(new Map(existingAssets.map((asset) => [asset.id, asset])));
	const brokerNameById = $derived(new Map(brokers.map((broker) => [broker.id, broker.name])));

	let submitting = $state(false);
	let submitError = $state<string | null>(null);
	let validationError = $state<string | null>(null);

	let syncedProposal: FixedIncomeImportProposal | null = null;
	let syncedWithContext = false;

	let draft = $state<ImportDraftState>({
		rows: []
	});

	interface EvaluatedRow {
		row: ImportRowDraft;
		targetAsset: FixedIncomeImportAssetOption | null;
		diff: ComputedRowDiff;
	}

	const evaluatedRows = $derived<EvaluatedRow[]>(
		draft.rows.map((row) => {
			const targetAsset = resolveTargetAsset(row.targetValue, assetById);
			const diff = computeRowDiff(row, targetAsset, brokerNameById);
			return { row, targetAsset, diff };
		})
	);

	const triageCounts = $derived.by(() => {
		let newCount = 0;
		let updatesCount = 0;
		let unchangedCount = 0;
		for (const item of evaluatedRows) {
			if (item.diff.classification === 'new') newCount += 1;
			else if (item.diff.classification === 'updates') updatesCount += 1;
			else unchangedCount += 1;
		}
		return {
			all: evaluatedRows.length,
			new: newCount,
			updates: updatesCount,
			unchanged: unchangedCount
		};
	});

	const session = createImportReviewSession<RfTriageTab>('all', (activeTab) =>
		evaluatedRows
			.filter((item) => activeTab === 'all' || item.diff.classification === activeTab)
			.map((item) => item.row.index)
	);

	const visibleRows = $derived(
		evaluatedRows.filter(
			(item) => session.activeTab === 'all' || item.diff.classification === session.activeTab
		)
	);

	const groupedVisibleRows = $derived(groupRowsByBroker(visibleRows, brokers));

	const triageTabs = $derived.by<Array<ImportTriageTabOption<RfTriageTab>>>(() => {
		const tabs: Array<ImportTriageTabOption<RfTriageTab>> = [
			{ value: 'all', label: `Todos (${triageCounts.all})` }
		];
		if (triageCounts.new > 0) {
			tabs.push({ value: 'new', label: `Novos (${triageCounts.new})` });
		}
		tabs.push(
			{ value: 'updates', label: `Com atualizações (${triageCounts.updates})` },
			{ value: 'unchanged', label: `Sem atualizações (${triageCounts.unchanged})` }
		);
		return tabs;
	});

	// Depends on `open` and `contextQuery?.error`: if loading portfolio context fails while opening,
	// notify via toast and close cleanly rather than rendering a dead modal.
	$effect(() => {
		if (!open || !contextQuery?.error) return;
		toastController.show({
			variant: 'error',
			message: 'Não foi possível carregar os ativos e corretoras para revisão.'
		});
		(onLoadError ?? onClose)();
	});

	// Depends on `open`, `proposal`, `contextQuery?.ready`, and `assetById`: initializes the
	// mutable per-asset diff draft once portfolio context loads or a new proposal arrives.
	$effect(() => {
		if (!open || !contextQuery?.ready) return;
		if (proposal !== syncedProposal || !syncedWithContext) {
			syncedProposal = proposal;
			syncedWithContext = true;
			resetDraftToInitial();
		}
	});

	const targetOptions = $derived<ComboboxOption[]>([
		{
			value: NEW_TARGET_VALUE,
			label: '+ Novo ativo',
			description: 'Criar novo título de Renda Fixa e lançamento de compra'
		},
		...existingAssets.map((asset) => ({
			value: String(asset.id),
			label: asset.name,
			description: [asset.ticker, asset.issuer].filter(Boolean).join(' · ') || 'Renda Fixa'
		}))
	]);

	const selectedSummaryCounts = $derived.by(() => {
		let newSelected = 0;
		let existingSelected = 0;
		for (const item of evaluatedRows) {
			if (!session.isSelected(item.row.index)) continue;
			if (item.targetAsset === null) newSelected += 1;
			else existingSelected += 1;
		}
		return { newSelected, existingSelected };
	});

	function resetDraftToInitial(): void {
		draft = createInitialImportDraft(proposal, assetById);
		validationError = null;
		submitError = null;
		session.reset();
	}

	function setSubmitting(next: boolean): void {
		if (submitting === next) return;
		submitting = next;
		onSubmittingChange?.(next);
	}

	function setSubmitError(next: string | null): void {
		submitError = next;
	}

	function handleConfirmSuccess(summary: FixedIncomeImportSummary): void {
		validationError = null;
		submitError = null;
		session.reset();
		const { created, updated, warnings } = summary;
		toastController.show({
			variant: warnings.length > 0 ? 'warning' : 'success',
			message: `Importação concluída: ${created} criado(s), ${updated} atualizado(s).`
		});
	}

	function extractRemoteErrorMessage(err: unknown, fallback: string): string {
		if (isHttpError(err) && err.body.message) {
			return err.body.message;
		}
		return fallback;
	}

	function handleRowStatementDateChange(rowIndex: number, nextIso: string): void {
		const row = draft.rows.at(rowIndex);
		if (!row) return;
		const prevDate = row.statementDate;
		row.statementDate = nextIso;
		if (isIsoDate(nextIso)) {
			const targetAsset = resolveTargetAsset(row.targetValue, assetById);
			syncRowForStatementDateChange(row, targetAsset, prevDate, nextIso);
		}
		validationError = null;
	}

	function handleTargetChange(rowIndex: number, nextTargetValue: string): void {
		const row = draft.rows.at(rowIndex);
		if (!row || row.targetValue === nextTargetValue) return;
		row.targetValue = nextTargetValue;
		const nextAsset = resolveTargetAsset(nextTargetValue, assetById);
		row.values = buildInitialRowValues(row.source, nextAsset, row.statementDate);
		validationError = null;
	}

	function handleFieldChange(rowIndex: number, key: ImportFieldKey, nextValue: string): void {
		const row = draft.rows.at(rowIndex);
		if (!row) return;
		row.values[key] = nextValue;
		validationError = null;
	}

	async function handleConfirmClick(): Promise<void> {
		const result = validateAndBuildConfirmPayload(draft, session.selectedIds, assetById);
		if (!result.ok) {
			validationError = result.error;
			if (result.focusRowIndex !== null) {
				const targetVisible = visibleRows.some((item) => item.row.index === result.focusRowIndex);
				if (!targetVisible) {
					session.setTab('all');
				}
				session.expandRow(result.focusRowIndex);
			}
			return;
		}

		validationError = null;
		setSubmitting(true);
		setSubmitError(null);

		try {
			const { summary, message } = await confirmFixedIncomeImport({
				messageId,
				proposal: result.payload
			});
			handleConfirmSuccess(summary);
			await onConfirmed?.(summary, message);
		} catch (err) {
			setSubmitError(extractRemoteErrorMessage(err, 'Não foi possível confirmar a importação.'));
		} finally {
			setSubmitting(false);
		}
	}

	function resolveRowTitle(item: EvaluatedRow): string {
		if (item.targetAsset) {
			return item.row.values.name.trim() || item.targetAsset.name;
		}
		return item.row.values.name.trim() || item.row.source.name;
	}

	function resolveRowSubtitle(item: EvaluatedRow): string {
		const rfType = item.targetAsset?.rfType ?? item.row.source.rfType;
		const ticker =
			item.row.values.ticker.trim() || (item.targetAsset?.ticker ?? item.row.source.ticker);
		return [RF_TYPE_LABELS[rfType], ticker].filter(Boolean).join(' · ');
	}

	function resolveMatchBadge(item: EvaluatedRow): string | null {
		if (!item.targetAsset) {
			return 'Novo ativo';
		}
		if (item.row.suggestedAssetId === item.targetAsset.id && item.row.confidence !== 'HIGH') {
			return 'Verificar sugestão';
		}
		return null;
	}

	function resolveUpdatesStatus(item: EvaluatedRow): {
		label: string;
		warning: boolean;
	} | null {
		if (item.targetAsset === null) {
			return item.row.values.ratePercent.trim() === ''
				? { label: 'Informar taxa', warning: true }
				: null;
		}
		const { activeUpdateCount, totalUpdateCount } = item.diff;
		if (totalUpdateCount === 0) {
			return { label: 'Sem atualizações', warning: false };
		}
		const noun = totalUpdateCount === 1 ? 'atualização aplicada' : 'atualizações aplicadas';
		return {
			label: `${activeUpdateCount}/${totalUpdateCount} ${noun}`,
			warning: activeUpdateCount > 0
		};
	}

	function formatUnchangedPreview(item: EvaluatedRow): string {
		const labels = item.diff.unchangedKeys.map((key) => item.diff.fields[key].label);
		return labels.join(', ');
	}
</script>

{#if contextQuery?.ready}
	<ImportReviewModal
		{open}
		title="Revisar importação · Renda Fixa"
		{session}
		tabs={triageTabs}
		{submitting}
		confirmLabel="Confirmar"
		confirmDisabled={session.selectedCount === 0}
		emptyMessage="Nenhuma posição corresponde ao filtro selecionado."
		errorMessage={validationError ?? submitError}
		onConfirm={handleConfirmClick}
		{onClose}
	>
		{#snippet headerBadge()}
			{#if proposal.skippedNonRfCount > 0}
				<span class="badge">
					{proposal.skippedNonRfCount}
					{proposal.skippedNonRfCount === 1
						? 'posição não-RF ignorada'
						: 'posições não-RF ignoradas'}
				</span>
			{/if}
		{/snippet}

		{#each groupedVisibleRows as group (group.key)}
			<div class="broker-divider">
				<span class="broker-divider-label">{group.brokerName}</span>
			</div>

			{#each group.items as item (item.row.index)}
				{const matchBadge = $derived(resolveMatchBadge(item))}
				{const updatesStatus = $derived(resolveUpdatesStatus(item))}
				{const marketParsed = $derived(parseEditableNumber(item.row.values.marketValue))}
				{const prevMarket = $derived(item.diff.dbValuation.marketValue)}
				{const hasStatementPreview = $derived(
					item.row.source.grossValue !== null ||
						item.row.source.irAmount !== null ||
						item.row.source.netValue !== null ||
						item.row.source.taxWarning !== null
				)}

				{#snippet statementFooter()}
					{#if item.row.source.grossValue !== null || item.row.source.irAmount !== null || item.row.source.netValue !== null}
						<span class="statement-strip muted num">
							Extrato:
							{#if item.row.source.grossValue !== null}
								Bruto <Money value={d(item.row.source.grossValue)} />
							{/if}
							{#if item.row.source.irAmount !== null}
								· IR <Money value={d(item.row.source.irAmount)} />
							{/if}
							{#if item.row.source.netValue !== null}
								· Líq. <Money value={d(item.row.source.netValue)} />
							{/if}
						</span>
					{/if}

					{#if item.row.source.taxWarning}
						<span class="tax-warn">
							<TriangleExclamationPoint size={13} />
							{item.row.source.taxWarning}
						</span>
					{/if}
				{/snippet}

				<ImportReviewRowCard
					index={item.row.index}
					title={resolveRowTitle(item)}
					subtitle={resolveRowSubtitle(item)}
					selected={session.isSelected(item.row.index)}
					expanded={session.isExpanded(item.row.index)}
					disabled={submitting}
					unchangedCount={item.targetAsset ? item.diff.unchangedKeys.length : 0}
					unchangedPreview={item.targetAsset ? formatUnchangedPreview(item) : ''}
					footer={hasStatementPreview ? statementFooter : undefined}
					onToggleSelect={() => {
						session.toggleSelect(item.row.index);
					}}
					onToggleExpand={() => {
						session.toggleExpand(item.row.index);
					}}
				>
					{#snippet badges()}
						{#if matchBadge}
							<span class="badge badge--warning">{matchBadge}</span>
						{/if}

						{#if updatesStatus}
							<span class={['updates-status', 'num', { warning: updatesStatus.warning }]}>
								{updatesStatus.label}
							</span>
						{/if}
					{/snippet}

					{#snippet metric()}
						<span class="metric-label muted">
							{item.targetAsset === null && marketParsed === null ? 'Aplicado' : 'Mercado'}
						</span>
						<span class="metric-values num">
							{#if item.targetAsset === null}
								<strong>
									{formatBRL(d(marketParsed ?? item.row.source.investedAmount))}
								</strong>
							{:else if item.diff.fields.marketValue.isUpdating && marketParsed !== null}
								<span class="old-val muted">
									{prevMarket !== null ? formatBRL(d(prevMarket)) : 'Curva'}
								</span>
								<span class="arrow muted">→</span>
								<strong>{formatBRL(d(marketParsed))}</strong>
							{:else if prevMarket !== null}
								<strong>{formatBRL(d(prevMarket))}</strong>
							{:else}
								<span class="muted">Curva</span>
							{/if}
						</span>
					{/snippet}

					<FixedIncomeImportRowFields
						row={item.row}
						diff={item.diff}
						targetAsset={item.targetAsset}
						{targetOptions}
						{brokers}
						mode={item.targetAsset === null ? 'new' : 'changed'}
						disabled={submitting}
						onTargetChange={(nextValue: string) => {
							handleTargetChange(item.row.index, nextValue);
						}}
						onStatementDateChange={(nextIso: string) => {
							handleRowStatementDateChange(item.row.index, nextIso);
						}}
						onFieldChange={(key: ImportFieldKey, nextValue: string) => {
							handleFieldChange(item.row.index, key, nextValue);
						}}
					/>

					{#snippet unchangedContent()}
						<FixedIncomeImportRowFields
							row={item.row}
							diff={item.diff}
							targetAsset={item.targetAsset}
							{targetOptions}
							{brokers}
							mode="unchanged"
							disabled={submitting}
							onFieldChange={(key: ImportFieldKey, nextValue: string) => {
								handleFieldChange(item.row.index, key, nextValue);
							}}
						/>
					{/snippet}
				</ImportReviewRowCard>
			{/each}
		{/each}

		{#snippet footerSummary()}
			<strong>{session.selectedCount}</strong> de {draft.rows.length}
			{draft.rows.length === 1 ? 'posição selecionada' : 'posições selecionadas'}
			{#if session.selectedCount > 0}
				<span class="selection-breakdown">
					({selectedSummaryCounts.newSelected} novo(s), {selectedSummaryCounts.existingSelected} existente(s))
				</span>
			{/if}
		{/snippet}
	</ImportReviewModal>
{/if}

<style lang="scss">
	@use 'tokens' as *;

	.broker-divider {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		margin-top: 0.35rem;
		color: $text-muted;
		font-size: 0.78rem;
		font-weight: 600;
		letter-spacing: 0.02em;

		&:first-child {
			margin-top: 0;
		}

		&::before,
		&::after {
			content: '';
			flex: 1;
			height: 1px;
			background: $border;
		}
	}

	.broker-divider-label {
		white-space: nowrap;
	}

	.updates-status {
		font-size: 0.78rem;
		font-weight: 500;
		line-height: 1.2;
		color: $text-muted;
		white-space: nowrap;

		&.warning {
			color: $warning;
		}
	}

	.metric-label {
		font-size: 0.72rem;
		line-height: 1.1;
	}

	.metric-values {
		display: inline-flex;
		align-items: baseline;
		gap: 0.35rem;
		font-size: 0.86rem;
		white-space: nowrap;
	}

	.old-val {
		text-decoration: line-through;
		font-size: 0.8rem;
	}

	.arrow {
		font-size: 0.78rem;
	}

	.statement-strip {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		flex-wrap: wrap;
	}

	.tax-warn {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		color: $warning;
		font-weight: 600;
	}

	.selection-breakdown {
		margin-left: 0.2rem;
	}
</style>
