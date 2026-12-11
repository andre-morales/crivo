<script lang="ts">
	import type { WeightedParticipant } from '#lib/bills/types';
	import ToggleSwitch from '#lib/components/ui/ToggleSwitch.svelte';
	import type { BillMemberRow } from '#lib/server/bills/settings';
	import { formatDecimalInput, ONE } from '#lib/utils/decimal';

	interface Props {
		members: readonly BillMemberRow[];
		initialParticipants?: readonly WeightedParticipant[];
		title: string;
		resetKey?: number;
		onSelectAll?: () => void;
	}

	const { members, initialParticipants, title, resetKey = 0, onSelectAll }: Props = $props();

	/**
	 * Build the participant selection map (all members checked when no initial selection is provided).
	 */
	function buildInitialSelection(
		participants: readonly WeightedParticipant[] | undefined,
		memberList: readonly BillMemberRow[]
	): Record<number, boolean> {
		const map: Record<number, boolean> = {};
		if (participants) {
			const selectedIds = new Set(participants.map((p) => p.memberId));
			for (const member of memberList) {
				map[member.id] = selectedIds.has(member.id);
			}
			return map;
		}
		for (const member of memberList) {
			map[member.id] = true;
		}
		return map;
	}

	/**
	 * Build the participant weight map formatted for pt-BR text inputs.
	 */
	function buildInitialWeights(
		participants: readonly WeightedParticipant[] | undefined,
		memberList: readonly BillMemberRow[]
	): Record<number, string> {
		const map: Record<number, string> = {};
		const byId = new Map(participants?.map((p) => [p.memberId, p.weight]) ?? []);
		for (const member of memberList) {
			const weight = byId.get(member.id);
			map[member.id] = weight ? formatDecimalInput(weight) : '1';
		}
		return map;
	}

	let showCustomWeights = $state(false);
	let selectedMap = $state<Record<number, boolean>>({});
	let weightsMap = $state<Record<number, string>>({});

	let syncedParticipants: readonly WeightedParticipant[] | undefined;
	let syncedMembers: readonly BillMemberRow[] | undefined;
	let syncedResetKey = -1;

	// Depends on `initialParticipants`, `members`, and `resetKey`: resyncs draft selection and weight inputs when editing target, member roster, or reset counter changes.
	$effect(() => {
		if (
			initialParticipants === syncedParticipants &&
			members === syncedMembers &&
			resetKey === syncedResetKey
		) {
			return;
		}
		syncedParticipants = initialParticipants;
		syncedMembers = members;
		syncedResetKey = resetKey;
		showCustomWeights = initialParticipants
			? initialParticipants.some((p) => !p.weight.eq(ONE))
			: false;
		selectedMap = buildInitialSelection(initialParticipants, members);
		weightsMap = buildInitialWeights(initialParticipants, members);
	});

	const selectedCount = $derived(members.filter((member) => selectedMap[member.id]).length);

	const participantsJson = $derived(
		JSON.stringify(
			members
				.filter((member) => selectedMap[member.id])
				.map((member) => ({
					memberId: member.id,
					weight: showCustomWeights ? (weightsMap[member.id] ?? '1') : '1'
				}))
		)
	);

	/**
	 * Select all displayed members and notify the parent form if needed.
	 */
	function selectAllMembers(): void {
		const next: Record<number, boolean> = {};
		for (const member of members) {
			next[member.id] = true;
		}
		selectedMap = next;
		onSelectAll?.();
	}

	/**
	 * Invert the current participant selection.
	 */
	function invertSelection(): void {
		const next: Record<number, boolean> = {};
		for (const member of members) {
			next[member.id] = !selectedMap[member.id];
		}
		selectedMap = next;
	}

	/**
	 * Toggle a single participant in the selection map.
	 */
	function toggleParticipant(memberId: number): void {
		selectedMap = { ...selectedMap, [memberId]: !selectedMap[memberId] };
	}
</script>

<input type="hidden" name="participantsJson" value={participantsJson} />

<div class="participants">
	<div class="head">
		<span class="title">
			{title} <span class="muted">({selectedCount} selecionado(s))</span>
		</span>

		<div class="presets">
			<button type="button" class="btn btn--outlined btn--sm" onclick={selectAllMembers}>
				Todos
			</button>
			<button type="button" class="btn btn--outlined btn--sm" onclick={invertSelection}>
				Inverter
			</button>
			<ToggleSwitch
				checked={showCustomWeights}
				label="Pesos personalizados"
				onChange={(checked: boolean) => {
					showCustomWeights = checked;
				}}
			/>
		</div>
	</div>

	<div class="list">
		{#each members as member (member.id)}
			<div class="chip">
				<button
					type="button"
					class={['pill', { 'pill--active': selectedMap[member.id] }]}
					onclick={() => {
						toggleParticipant(member.id);
					}}
				>
					{member.name}
				</button>
				{#if showCustomWeights && selectedMap[member.id]}
					<input
						class="input num weight"
						type="text"
						inputmode="decimal"
						title="Peso de {member.name}"
						bind:value={weightsMap[member.id]}
					/>
				{/if}
			</div>
		{/each}
	</div>
</div>

<style lang="scss">
	@use 'tokens' as *;

	.participants {
		padding: 0.85rem;
		border: 1px solid $border;
		border-radius: 6px;
		background: $surface-muted;
		display: flex;
		flex-direction: column;
		gap: 0.65rem;
	}

	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1rem;
		flex-wrap: wrap;
	}

	.title {
		font-size: 0.88rem;
		font-weight: 600;
	}

	.presets {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.35rem 0.5rem;
	}

	.list {
		display: flex;
		flex-wrap: wrap;
		gap: 0.45rem;
		align-items: center;
	}

	.chip {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
	}

	.weight {
		width: 64px;
	}
</style>
