<script lang="ts">
	/**
	 * `/assistant` chat-inline summary card for persisted `fixed_income_import` proposals:
	 * renders `PENDING`/`CONFIRMED`/`DISMISSED` state via `ImportReviewSummaryCard`, handles
	 * dismissal, and opens the shared `FixedIncomeImportModal` for row-by-row review.
	 */
	import { isHttpError } from '@sveltejs/kit';
	import {
		computeRowDiff,
		createInitialImportDraft,
		resolveTargetAsset
	} from '#lib/ai/fixed-income-import-diff';
	import type {
		FixedIncomeImportProposal,
		FixedIncomeImportSummary
	} from '#lib/ai/fixed-income-import-schema';
	import type { AiProposalStatus } from '#lib/ai/messages';
	import ImportReviewSummaryCard from '#lib/components/import-review/ImportReviewSummaryCard.svelte';
	import type { ImportSummaryPill } from '#lib/components/import-review/types';
	import { getToastContext } from '#lib/components/ui/toast.svelte';
	import type { AiChatMessage } from '#lib/server/ai/conversations';
	import { isIsoDate, isoToBrDate } from '#lib/utils/date';
	import {
		dismissFixedIncomeImport,
		getFixedIncomeImportContext
	} from './fixed-income-import.remote';
	import FixedIncomeImportModal from './FixedIncomeImportModal.svelte';

	interface Props {
		proposal: FixedIncomeImportProposal;
		status?: AiProposalStatus;
		resultSummary?: FixedIncomeImportSummary | null;
		messageId: number;
		onMessageUpdated?: (updated: AiChatMessage) => void;
		onSubmittingChange?: (submitting: boolean) => void;
	}

	const {
		proposal,
		status = 'PENDING',
		resultSummary = null,
		messageId,
		onMessageUpdated,
		onSubmittingChange
	}: Props = $props();

	const toastController = getToastContext();
	const contextQuery = $derived(status === 'PENDING' ? getFixedIncomeImportContext() : null);
	const existingAssets = $derived(contextQuery?.ready ? contextQuery.current.existingAssets : []);
	const brokers = $derived(contextQuery?.ready ? contextQuery.current.brokers : []);
	const assetById = $derived(new Map(existingAssets.map((asset) => [asset.id, asset])));
	const brokerNameById = $derived(new Map(brokers.map((broker) => [broker.id, broker.name])));

	let modalOpen = $state(false);
	let dismissing = $state(false);
	let modalSubmitting = $state(false);
	let dismissError = $state<string | null>(null);

	const busy = $derived(dismissing || modalSubmitting);

	const summaryCounts = $derived.by(() => {
		if (status !== 'PENDING' || !contextQuery?.ready) {
			return { newCount: 0, updatesCount: 0 };
		}
		const initialDraft = createInitialImportDraft(proposal, assetById);
		let newCount = 0;
		let updatesCount = 0;
		for (const row of initialDraft.rows) {
			const targetAsset = resolveTargetAsset(row.targetValue, assetById);
			const diff = computeRowDiff(row, targetAsset, brokerNameById);
			if (diff.classification === 'new') newCount += 1;
			else if (diff.classification === 'updates') updatesCount += 1;
		}
		return { newCount, updatesCount };
	});

	const summarySubtitle = $derived.by(() => {
		const parts: string[] = [];

		const brokerNames: string[] = [];
		for (const row of proposal.rows) {
			const resolved =
				row.suggestedBrokerId !== null ? (brokerNameById.get(row.suggestedBrokerId) ?? null) : null;
			const label = resolved ?? row.detectedBrokerName;
			if (label && !brokerNames.includes(label)) brokerNames.push(label);
		}
		if (brokerNames.length > 0) {
			parts.push(brokerNames.sort((a, b) => a.localeCompare(b, 'pt-BR')).join(', '));
		}

		const uniqueDates = [
			...new Set(proposal.rows.map((row) => row.statementDate).filter((value) => isIsoDate(value)))
		].sort((a, b) => a.localeCompare(b));
		const firstDate = uniqueDates.at(0);
		const lastDate = uniqueDates.at(-1);
		if (firstDate && lastDate) {
			if (firstDate === lastDate) {
				const allEstimated =
					proposal.rows.length > 0 && proposal.rows.every((row) => row.statementDateEstimated);
				const formatted = isoToBrDate(firstDate);
				parts.push(allEstimated ? `${formatted} (estimada)` : formatted);
			} else {
				parts.push(`${isoToBrDate(firstDate)} – ${isoToBrDate(lastDate)}`);
			}
		}

		return parts.join(' · ') || null;
	});

	const summaryPills = $derived.by<ImportSummaryPill[]>(() => {
		if (proposal.rows.length === 0) {
			return [{ label: 'Nenhuma posição de Renda Fixa encontrada', tone: 'default' }];
		}
		const pills: ImportSummaryPill[] = [];
		if (summaryCounts.newCount > 0) {
			pills.push({
				label: `${summaryCounts.newCount} ${summaryCounts.newCount === 1 ? 'novo' : 'novos'}`,
				tone: 'accent'
			});
		}
		if (summaryCounts.updatesCount > 0) {
			pills.push({
				label: `${summaryCounts.updatesCount} atualizações`,
				tone: 'warning'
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
		const firstDate = resultSummary.valuationDates.at(0);
		const lastDate = resultSummary.valuationDates.at(-1);
		let datePrefix = '';
		if (firstDate && lastDate) {
			datePrefix =
				firstDate === lastDate
					? `em ${isoToBrDate(firstDate)} — `
					: `em ${isoToBrDate(firstDate)} – ${isoToBrDate(lastDate)} — `;
		}
		return `${datePrefix}${resultSummary.created} criado(s), ${resultSummary.updated} atualizado(s)${skippedPart}`;
	});

	function setDismissing(next: boolean): void {
		if (dismissing === next) return;
		dismissing = next;
		onSubmittingChange?.(next);
	}

	function setDismissError(next: string | null): void {
		dismissError = next;
	}

	async function handleDismissClick(): Promise<void> {
		setDismissing(true);
		setDismissError(null);

		try {
			const { message } = await dismissFixedIncomeImport({ messageId });
			onMessageUpdated?.(message);
			toastController.show({ variant: 'info', message: 'Proposta de importação descartada.' });
		} catch (err) {
			const msg =
				isHttpError(err) && err.body.message
					? err.body.message
					: 'Não foi possível descartar a proposta.';
			setDismissError(msg);
		} finally {
			setDismissing(false);
		}
	}

	function handleModalConfirmed(
		_summary: FixedIncomeImportSummary,
		message: AiChatMessage | null
	): void {
		modalOpen = false;
		if (message) {
			onMessageUpdated?.(message);
		}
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
	reviewDisabled={proposal.rows.length === 0}
	{busy}
	loading={status === 'PENDING' && !contextQuery?.ready}
	loadingLabel="Carregando ativos e corretoras para revisão..."
	loadErrorMessage={contextQuery?.error
		? 'Não foi possível carregar os ativos e corretoras para revisão.'
		: null}
	errorMessage={!modalOpen ? dismissError : null}
	onOpenReview={() => {
		dismissError = null;
		modalOpen = true;
	}}
	onDismiss={handleDismissClick}
/>

{#if status === 'PENDING'}
	<FixedIncomeImportModal
		open={modalOpen}
		{proposal}
		{messageId}
		onClose={() => {
			modalOpen = false;
		}}
		onConfirmed={handleModalConfirmed}
		onSubmittingChange={(next: boolean) => {
			modalSubmitting = next;
			onSubmittingChange?.(next);
		}}
	/>
{/if}
