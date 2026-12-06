<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { BillMemberRow, PaymentMethodRow } from '#lib/server/bills/settings';

	interface Props {
		members: BillMemberRow[];
		paymentMethods: PaymentMethodRow[];
		value: string;
		onChange: (next: string) => void;
		label?: string;
		tooltip?: Snippet;
		size?: 'lg' | 'md' | 'sm';
	}

	const {
		members,
		paymentMethods,
		value,
		onChange,
		label = 'Pago via',
		tooltip,
		size = 'md'
	}: Props = $props();
</script>

<label class="field">
	<span>
		{label}
		{#if tooltip}
			{@render tooltip()}
		{/if}
	</span>
	<select
		class="input"
		class:input--lg={size === 'lg'}
		class:input--sm={size === 'sm'}
		{value}
		onchange={(event) => {
			onChange(event.currentTarget.value);
		}}
		required
	>
		{#if paymentMethods.length > 0}
			<optgroup label="Meios">
				{#each paymentMethods as method (method.id)}
					<option value="method:{method.id}">
						{method.name} ({method.ownerMemberName} · {method.kind === 'DEBIT'
							? 'Débito'
							: 'Crédito'})&nbsp;
					</option>
				{/each}
			</optgroup>
		{/if}
		<optgroup label="Participante">
			{#each members as member (member.id)}
				<option value="member:{member.id}">{member.name}</option>
			{/each}
		</optgroup>
	</select>
</label>
