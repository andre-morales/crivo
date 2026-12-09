<script lang="ts">
	import { enhance } from '$app/forms';
	import type { BillCycleStatus } from '#lib/bills/types';
	import { formatYearMonth, type YearMonth } from '#lib/bills/year-month';
	import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';

	const {
		cycle,
		action = '?/deleteCycle',
		onClose
	}: {
		cycle: {
			cycleId?: number;
			referenceMonth: YearMonth;
			status: BillCycleStatus;
			entryCount: number;
		} | null;
		action?: string;
		onClose: () => void;
	} = $props();

	let formEl = $state<HTMLFormElement | null>(null);

	const isClosed = $derived(cycle?.status === 'CLOSED');
	const actionLabel = $derived(isClosed ? 'Excluir fechamento' : 'Excluir ciclo');
</script>

<form
	bind:this={formEl}
	method="POST"
	{action}
	use:enhance={() =>
		async ({ update }) => {
			onClose();
			await update();
		}}
>
	{#if cycle?.cycleId !== undefined}
		<input type="hidden" name="cycleId" value={cycle.cycleId} />
	{/if}
</form>

<ConfirmDialog
	open={cycle !== null}
	title={actionLabel}
	confirmLabel={actionLabel}
	danger={true}
	onCancel={onClose}
	onConfirm={() => {
		formEl?.requestSubmit();
	}}
>
	{#if cycle}
		Excluir permanentemente o {isClosed ? 'fechamento' : 'ciclo'} de
		<strong>{formatYearMonth(cycle.referenceMonth)}</strong>, os
		<strong>{cycle.entryCount}</strong> lançamentos desse mês{#if isClosed}
			<strong> e o relatório de fechamento salvo</strong>{/if}?
		<br />
		<br />
		{#if isClosed}
			Caso queira manter um comprovante, abra e salve o relatório em PDF antes de excluir.
			<br />
			<br />
		{/if}
		Contas fixas e parcelas ativas serão recriadas automaticamente caso este ciclo seja reaberto.
		<br />
		<br />
		Esta ação <strong>não pode ser desfeita</strong>.
	{/if}
</ConfirmDialog>

<style>
	form {
		display: none;
	}
</style>
