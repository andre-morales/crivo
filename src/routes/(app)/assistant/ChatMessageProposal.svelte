<script lang="ts">
	import FixedIncomeImportReview from '#lib/components/portfolio/FixedIncomeImportReview.svelte';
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
		<FixedIncomeImportReview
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
