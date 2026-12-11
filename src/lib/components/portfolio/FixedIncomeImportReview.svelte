<script lang="ts">
	import { TriangleExclamationPoint } from '@lucide/svelte';
	import { isHttpError } from '@sveltejs/kit';
	import {
		buildInitialRowValues,
		type ComputedRowDiff,
		computeRowDiff,
		createInitialImportDraft,
		type FixedIncomeImportAssetOption,
		type ImportDraftState,
		type ImportFieldKey,
		type ImportRowDraft,
		isDraftDirty,
		NEW_TARGET_VALUE,
		parseEditableNumber,
		resolveTargetAsset,
		type RfTriageTab,
		syncRowsForStatementDateChange,
		validateAndBuildConfirmPayload
	} from '#lib/ai/fixed-income-import-diff';
	import type {
		FixedIncomeImportProposal,
		FixedIncomeImportSummary
	} from '#lib/ai/fixed-income-import-schema';
	import type { AiProposalStatus } from '#lib/ai/messages';
	import Money from '#lib/components/format/Money.svelte';
	import ImportReviewModal from '#lib/components/import-review/ImportReviewModal.svelte';
	import ImportReviewRowCard from '#lib/components/import-review/ImportReviewRowCard.svelte';
	import ImportReviewSummaryCard from '#lib/components/import-review/ImportReviewSummaryCard.svelte';
	import { createImportReviewSession } from '#lib/components/import-review/session.svelte';
	import type {
		ImportSummaryPill,
		ImportTriageTabOption
	} from '#lib/components/import-review/types';
	import type { ComboboxOption } from '#lib/components/ui/Combobox.svelte';
	import DateInput from '#lib/components/ui/DateInput.svelte';
	import HelpTooltip from '#lib/components/ui/HelpTooltip.svelte';
	import { getToastContext } from '#lib/components/ui/toast.svelte';
	import { RF_TYPE_LABELS } from '#lib/finance/labels';
	import type { AiChatMessage } from '#lib/server/ai/conversations';
	import { isIsoDate, isoToBrDate } from '#lib/utils/date';
	import { d, formatBRL } from '#lib/utils/decimal';
	import {
		confirmFixedIncomeImport,
		dismissFixedIncomeImport,
		getFixedIncomeImportContext
	} from './FixedIncomeImportReview.remote';
	import FixedIncomeImportRowFields from './FixedIncomeImportRowFields.svelte';

	interface Props {
		proposal: FixedIncomeImportProposal;
		status?: AiProposalStatus;
		resultSummary?: FixedIncomeImportSummary | null;
		messageId?: number | null;
		onMessageUpdated?: (updated: AiChatMessage) => void;
		onSubmittingChange?: (submitting: boolean) => void;
	}

	const {
		proposal,
		status = 'PENDING',
		resultSummary = null,
		messageId = null,
		onMessageUpdated,
		onSubmittingChange
	}: Props = $props();

	const toastController = getToastContext();
	const contextQuery = $derived(status === 'PENDING' ? getFixedIncomeImportContext() : null);
	const existingAssets = $derived(contextQuery?.ready ? contextQuery.current.existingAssets : []);
	const brokers = $derived(contextQuery?.ready ? contextQuery.current.brokers : []);
	const assetById = $derived(new Map(existingAssets.map((asset) => [asset.id, asset])));

	let modalOpen = $state(false);
	let submitting = $state(false);
	let submitError = $state<string | null>(null);
	let validationError = $state<string | null>(null);

	let syncedProposal: FixedIncomeImportProposal | null = null;
	let syncedWithContext = false;

	let draft = $state<ImportDraftState>({
		statementDate: '',
		selectedBrokerId: '',
		rows: []
	});
	let initialSnapshot = $state<ImportDraftState>({
		statementDate: '',
		selectedBrokerId: '',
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
			const diff = computeRowDiff(row, targetAsset, draft.statementDate, draft.selectedBrokerId);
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

	// Depends on `status`, `proposal`, `contextQuery?.ready`, and `assetById`: initializes the
	// mutable per-asset diff draft once portfolio context loads or a new proposal arrives.
	$effect(() => {
		if (status !== 'PENDING' || !contextQuery?.ready) return;
		if (proposal !== syncedProposal || !syncedWithContext) {
			syncedProposal = proposal;
			syncedWithContext = true;
			resetDraftToInitial();
		}
	});

	const dirty = $derived(isDraftDirty(draft, initialSnapshot, session.selectedCount));

	const selectedBrokerName = $derived.by(() => {
		if (!draft.selectedBrokerId) return null;
		const id = Number(draft.selectedBrokerId);
		return brokers.find((broker) => broker.id === id)?.name ?? null;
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

	const summarySubtitle = $derived.by(() => {
		const parts: string[] = [];
		const brokerLabel = selectedBrokerName ?? proposal.detectedBrokerName;
		if (brokerLabel) parts.push(brokerLabel);
		const dateIso = draft.statementDate || proposal.statementDate;
		if (isIsoDate(dateIso)) {
			const dateStr = isoToBrDate(dateIso);
			parts.push(
				proposal.statementDateEstimated
					? `Posição em ${dateStr} (estimada)`
					: `Posição em ${dateStr}`
			);
		}
		return parts.join(' · ') || null;
	});

	const summaryPills = $derived.by<ImportSummaryPill[]>(() => {
		if (draft.rows.length === 0) {
			return [{ label: 'Nenhuma posição de Renda Fixa encontrada', tone: 'default' }];
		}
		const pills: ImportSummaryPill[] = [
			{
				label: `${draft.rows.length} ${draft.rows.length === 1 ? 'posição' : 'posições'}`,
				tone: 'default'
			}
		];
		if (triageCounts.new > 0) {
			pills.push({
				label: `${triageCounts.new} ${triageCounts.new === 1 ? 'novo' : 'novos'}`,
				tone: 'accent'
			});
		}
		if (triageCounts.updates > 0) {
			pills.push({
				label: `${triageCounts.updates} com atualizações`,
				tone: 'warning'
			});
		}
		if (triageCounts.unchanged > 0) {
			pills.push({
				label: `${triageCounts.unchanged} sem atualizações`,
				tone: 'default'
			});
		}
		if (proposal.skippedNonRfCount > 0) {
			pills.push({
				label: `${proposal.skippedNonRfCount} não-RF ${proposal.skippedNonRfCount === 1 ? 'ignorada' : 'ignoradas'}`,
				tone: 'default'
			});
		}
		return pills;
	});

	const confirmedText = $derived.by(() => {
		if (!resultSummary) return null;
		const skippedPart = resultSummary.skipped > 0 ? `, ${resultSummary.skipped} ignorado(s)` : '';
		return `em ${isoToBrDate(resultSummary.valuationDate)} — ${resultSummary.created} criado(s), ${resultSummary.updated} atualizado(s)${skippedPart}`;
	});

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
		initialSnapshot = createInitialImportDraft(proposal, assetById);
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

	function handleConfirmSuccess(
		summary: FixedIncomeImportSummary,
		message: AiChatMessage | null
	): void {
		modalOpen = false;
		validationError = null;
		submitError = null;
		session.reset();
		if (message) {
			onMessageUpdated?.(message);
		}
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

	async function handleRetryContext(): Promise<void> {
		if (!contextQuery) return;
		await contextQuery.refresh();
	}

	function handleOpenReview(): void {
		validationError = null;
		submitError = null;
		modalOpen = true;
	}

	function handleCancelConfirmed(): void {
		modalOpen = false;
		resetDraftToInitial();
	}

	function handleStatementDateChange(nextIso: string): void {
		const prevDate = draft.statementDate;
		draft.statementDate = nextIso;
		if (isIsoDate(nextIso)) {
			syncRowsForStatementDateChange(draft.rows, assetById, prevDate, nextIso);
		}
		validationError = null;
	}

	function handleTargetChange(rowIndex: number, nextTargetValue: string): void {
		const row = draft.rows.at(rowIndex);
		if (!row || row.targetValue === nextTargetValue) return;
		row.targetValue = nextTargetValue;
		const nextAsset = resolveTargetAsset(nextTargetValue, assetById);
		row.values = buildInitialRowValues(row.source, nextAsset, draft.statementDate);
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
			handleConfirmSuccess(summary, message);
		} catch (err) {
			setSubmitError(extractRemoteErrorMessage(err, 'Não foi possível confirmar a importação.'));
		} finally {
			setSubmitting(false);
		}
	}

	async function handleDismissClick(): Promise<void> {
		if (messageId === null) return;

		setSubmitting(true);
		setSubmitError(null);

		try {
			const { message } = await dismissFixedIncomeImport({ messageId });
			onMessageUpdated?.(message);
			toastController.show({ variant: 'info', message: 'Proposta de importação descartada.' });
		} catch (err) {
			setSubmitError(extractRemoteErrorMessage(err, 'Não foi possível descartar a proposta.'));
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

	function resolveMatchBadge(item: EvaluatedRow): {
		label: string;
		tone: 'positive' | 'warning' | 'accent';
	} {
		if (!item.targetAsset) {
			return { label: 'Novo ativo', tone: 'accent' };
		}
		if (item.row.suggestedAssetId === item.targetAsset.id) {
			return item.row.confidence === 'HIGH'
				? { label: 'Correspondência alta', tone: 'positive' }
				: { label: 'Verificar sugestão', tone: 'warning' };
		}
		return { label: 'Manual', tone: 'accent' };
	}

	function formatUnchangedPreview(item: EvaluatedRow): string {
		const labels = item.diff.unchangedKeys.map((key) => item.diff.fields[key].label);
		return labels.join(', ');
	}
</script>

<ImportReviewSummaryCard
	{status}
	title="Importação de Renda Fixa"
	subtitle={summarySubtitle}
	pills={summaryPills}
	{confirmedText}
	confirmedLink={{ href: '/investments/assets', label: 'Ver ativos' }}
	warnings={resultSummary?.warnings ?? []}
	reviewDisabled={draft.rows.length === 0}
	busy={submitting}
	loading={status === 'PENDING' && !contextQuery?.ready}
	loadingLabel="Carregando ativos e corretoras para revisão..."
	loadErrorMessage={contextQuery?.error
		? 'Não foi possível carregar os ativos e corretoras para revisão.'
		: null}
	errorMessage={!modalOpen ? submitError : null}
	onOpenReview={handleOpenReview}
	onDismiss={messageId !== null ? handleDismissClick : undefined}
	onRetryLoad={handleRetryContext}
/>

{#if status === 'PENDING' && contextQuery?.ready}
	<ImportReviewModal
		open={modalOpen}
		title="Revisar importação · Renda Fixa"
		{session}
		tabs={triageTabs}
		isDirty={dirty}
		{submitting}
		confirmLabel="Confirmar"
		confirmDisabled={session.selectedCount === 0}
		emptyMessage="Nenhuma posição corresponde ao filtro selecionado."
		errorMessage={validationError ?? submitError}
		onConfirm={handleConfirmClick}
		onCancelConfirmed={handleCancelConfirmed}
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

		{#snippet headerControls()}
			<div class="header-controls">
				<label class="inline-control">
					<span>Corretora:</span>
					<select
						class="input input--sm broker-select"
						disabled={submitting}
						bind:value={draft.selectedBrokerId}
					>
						<option value="">Sem corretora</option>
						{#each brokers as broker (broker.id)}
							<option value={String(broker.id)}>{broker.name}</option>
						{/each}
					</select>
				</label>

				<span class="ctrl-sep">·</span>

				<label class="inline-control">
					<span>Data base:</span>
					<span class="date-wrap">
						<DateInput
							size="sm"
							value={draft.statementDate}
							disabled={submitting}
							onChange={(nextIso: string) => {
								handleStatementDateChange(nextIso);
							}}
						/>
					</span>
					{#if proposal.statementDateEstimated}
						<span class="badge badge--warning">Estimada</span>
						<HelpTooltip placement="bottom">
							A data de posição não constava no documento e foi preenchida com a data de hoje.
							Ajuste se necessário.
						</HelpTooltip>
					{/if}
				</label>
			</div>
		{/snippet}

		{#each visibleRows as item (item.row.index)}
			{const matchBadge = $derived(resolveMatchBadge(item))}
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
				showUnchanged={session.isShowingUnchanged(item.row.index)}
				footer={hasStatementPreview ? statementFooter : undefined}
				onToggleSelect={() => {
					session.toggleSelect(item.row.index);
				}}
				onToggleExpand={() => {
					session.toggleExpand(item.row.index);
				}}
				onToggleShowUnchanged={() => {
					session.toggleShowUnchanged(item.row.index);
				}}
			>
				{#snippet badges()}
					<span
						class={[
							'badge',
							{
								'badge--positive': matchBadge.tone === 'positive',
								'badge--warning': matchBadge.tone === 'warning',
								'badge--accent': matchBadge.tone === 'accent'
							}
						]}
					>
						{matchBadge.label}
					</span>

					{#if item.targetAsset === null && item.row.values.ratePercent.trim() === ''}
						<span class="badge badge--warning">Informar taxa</span>
					{:else if item.targetAsset !== null}
						{#if item.diff.activeUpdateCount > 0}
							<span class="badge badge--warning">
								{item.diff.activeUpdateCount}
								{item.diff.activeUpdateCount === 1 ? 'atualização' : 'atualizações'}
							</span>
						{:else if item.diff.detectedDiffCount > 0}
							<span class="badge">
								{item.diff.detectedDiffCount}
								{item.diff.detectedDiffCount === 1 ? 'dif. mantida' : 'difs. mantidas'}
							</span>
						{:else}
							<span class="badge">Sem atualizações</span>
						{/if}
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
					{selectedBrokerName}
					mode={item.targetAsset === null ? 'new' : 'changed'}
					disabled={submitting}
					onTargetChange={(nextValue: string) => {
						handleTargetChange(item.row.index, nextValue);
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
						{selectedBrokerName}
						mode="unchanged"
						disabled={submitting}
						onFieldChange={(key: ImportFieldKey, nextValue: string) => {
							handleFieldChange(item.row.index, key, nextValue);
						}}
					/>
				{/snippet}
			</ImportReviewRowCard>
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

	.header-controls {
		display: flex;
		align-items: center;
		gap: 0.5rem 0.65rem;
		flex-wrap: wrap;
		margin-top: 0.25rem;
	}

	.inline-control {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.82rem;
		font-weight: 500;
		color: $text-muted;
	}

	.broker-select {
		min-width: 155px;
	}

	.date-wrap {
		width: 145px;
		display: inline-flex;
	}

	.ctrl-sep {
		color: $tonal;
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
