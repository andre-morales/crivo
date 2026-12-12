<script lang="ts">
	/**
	 * Domain-agnostic dispatcher for `/assistant` message proposals: switches on `proposal.kind`
	 * so future proposal types (e.g., variable income, bills) plug in without coupling `ChatFeed`
	 * or `/assistant` to any single domain widget.
	 */
	import FixedIncomeImportCard from '#lib/components/portfolio/FixedIncomeImportCard.svelte';
	import type { AiChatMessage } from '#lib/server/ai/conversations';

	interface Props {
		message: AiChatMessage;
		onMessageUpdated: (updated: AiChatMessage) => void;
		onSubmittingChange?: (submitting: boolean) => void;
	}

	const { message, onMessageUpdated, onSubmittingChange }: Props = $props();
</script>

{#if message.proposal}
	{#if message.proposal.kind === 'fixed_income_import'}
		<FixedIncomeImportCard
			messageId={message.id}
			proposal={message.proposal.data}
			status={message.proposalStatus ?? 'PENDING'}
			resultSummary={message.proposalResult?.kind === 'fixed_income_import'
				? message.proposalResult.data
				: null}
			{onMessageUpdated}
			{onSubmittingChange}
		/>
	{/if}
{/if}
