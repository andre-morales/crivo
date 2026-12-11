<script lang="ts">
	import { enhance } from '$app/forms';
	import { PAYMENT_METHOD_KIND_LABELS } from '#lib/bills/labels';
	import Money from '#lib/components/format/Money.svelte';
	import Percent from '#lib/components/format/Percent.svelte';
	import Callout from '#lib/components/ui/Callout.svelte';
	import HelpTooltip from '#lib/components/ui/HelpTooltip.svelte';
	import type { ActionData, PageData } from './$types';
	import SettingsForm from './SettingsForm.svelte';

	const { data, form }: { data: PageData; form: ActionData } = $props();

	let editingMemberId = $state<number | null>(null);
	let editingMethodId = $state<number | null>(null);

	const activeMembers = $derived(data.members.filter((member) => member.active));
</script>

<section class="page-head">
	<div>
		<h1>Cadastros</h1>
		<p class="muted">Configure os participantes do rateio e os meios de pagamento.</p>
	</div>
</section>

<div class="stack">
	<!-- Family Members -->
	<section class="card">
		<h2>Participantes da Família</h2>
		<p class="muted">
			Defina renda padrão, teto máximo da renda comprometido com despesas compartilhadas e peso no
			rateio.
		</p>

		{#if form?.memberError}
			<Callout variant="error">{form.memberError}</Callout>
		{/if}

		<SettingsForm entity="member" action="?/addMember" submitLabel="Adicionar membro" />

		{#if data.members.length === 0}
			<p class="muted empty empty--spaced">Nenhum participante cadastrado ainda.</p>
		{:else}
			<div class="table-wrap">
				<table class="table">
					<thead>
						<tr>
							<th>Nome</th>
							<th class="num-right">Renda padrão</th>
							<th class="num-right">Teto</th>
							<th class="num-right">Peso</th>
							<th>Observações</th>
							<th class="col-actions"></th>
						</tr>
					</thead>
					<tbody>
						{#each data.members as member (member.id)}
							<tr>
								<td>
									<strong>{member.name}</strong>
									{#if !member.active}
										<span class="badge">Inativo</span>
									{/if}
								</td>
								<td class="num num-right">
									{#if member.defaultIncome !== null}
										<Money value={member.defaultIncome} />
									{:else}
										<span class="muted">—</span>
									{/if}
								</td>
								<td class="num num-right">
									{#if member.incomeCapPercent !== null}
										<Percent value={member.incomeCapPercent} />
									{:else}
										<span class="muted">—</span>
									{/if}
								</td>
								<td class="num num-right">{member.defaultWeight.toFixed()}</td>
								<td class="muted">{member.notes ?? '—'}</td>
								<td>
									<div class="row-actions">
										<button
											type="button"
											class="btn btn--text btn--sm"
											onclick={() =>
												(editingMemberId = editingMemberId === member.id ? null : member.id)}
										>
											{editingMemberId === member.id ? 'Cancelar' : 'Editar'}
										</button>
										<form method="POST" action="?/toggleMember" use:enhance>
											<input type="hidden" name="id" value={member.id} />
											<input type="hidden" name="active" value={member.active ? 'false' : 'true'} />
											<button class="btn btn--text btn--sm" type="submit">
												{member.active ? 'Desativar' : 'Reativar'}
											</button>
										</form>
										<form method="POST" action="?/deleteMember" use:enhance>
											<input type="hidden" name="id" value={member.id} />
											<button class="btn btn--text btn--danger btn--sm" type="submit">
												Remover
											</button>
										</form>
									</div>
								</td>
							</tr>
							{#if editingMemberId === member.id}
								<tr class="edit-row">
									<td colspan="6">
										<SettingsForm
											entity="member"
											action="?/updateMember"
											submitLabel="Salvar"
											initial={member}
											onSuccess={() => {
												editingMemberId = null;
											}}
										/>
									</td>
								</tr>
							{/if}
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</section>

	<!-- Payment Methods -->
	<section class="card">
		<h2>
			Meios de Pagamento
			<HelpTooltip>
				Meios de <strong>Crédito</strong> acumulam gastos a quitar no Acerto Final (tendo o Titular
				como responsável). Meios de <strong>Débito</strong> representam gastos já pagos que geram abate
				direto no saldo do titular. Para Pix ou dinheiro avulso de um membro, não precisa criar meio aqui.
			</HelpTooltip>
		</h2>
		<p class="muted">
			Cadastre cartões, contas ou benefícios no modelo Crédito ou Débito e associe ao titular
			responsável.
		</p>

		{#if form?.paymentError}
			<Callout variant="error">{form.paymentError}</Callout>
		{/if}

		{#if activeMembers.length === 0}
			<p class="muted empty empty--spaced">
				Cadastre ao menos um participante ativo acima para criar meios de pagamento.
			</p>
		{:else}
			<SettingsForm
				entity="paymentMethod"
				action="?/addPaymentMethod"
				submitLabel="Adicionar meio"
				members={activeMembers}
			/>
		{/if}

		{#if data.paymentMethods.length === 0}
			<p class="muted empty empty--spaced">Nenhum meio de pagamento cadastrado ainda.</p>
		{:else}
			<div class="table-wrap">
				<table class="table">
					<thead>
						<tr>
							<th>Nome</th>
							<th>Tipo</th>
							<th>Titular</th>
							<th class="num-right">Fechamento</th>
							<th class="num-right">Vencimento</th>
							<th>Observações</th>
							<th class="col-actions"></th>
						</tr>
					</thead>
					<tbody>
						{#each data.paymentMethods as method (method.id)}
							<tr>
								<td>
									<strong>{method.name}</strong>
									{#if !method.active}
										<span class="badge">Inativo</span>
									{/if}
								</td>
								<td>
									<span class="badge badge--accent">{PAYMENT_METHOD_KIND_LABELS[method.kind]}</span>
								</td>
								<td>{method.ownerMemberName}</td>
								<td class="num num-right">
									{method.closingDay ? `Dia ${method.closingDay}` : '—'}
								</td>
								<td class="num num-right">
									{method.dueDay ? `Dia ${method.dueDay}` : '—'}
								</td>
								<td class="muted">{method.notes ?? '—'}</td>
								<td>
									<div class="row-actions">
										<button
											type="button"
											class="btn btn--text btn--sm"
											onclick={() =>
												(editingMethodId = editingMethodId === method.id ? null : method.id)}
										>
											{editingMethodId === method.id ? 'Cancelar' : 'Editar'}
										</button>
										<form method="POST" action="?/togglePaymentMethod" use:enhance>
											<input type="hidden" name="id" value={method.id} />
											<input type="hidden" name="active" value={method.active ? 'false' : 'true'} />
											<button class="btn btn--text btn--sm" type="submit">
												{method.active ? 'Desativar' : 'Reativar'}
											</button>
										</form>
										<form method="POST" action="?/deletePaymentMethod" use:enhance>
											<input type="hidden" name="id" value={method.id} />
											<button class="btn btn--text btn--danger btn--sm" type="submit">
												Remover
											</button>
										</form>
									</div>
								</td>
							</tr>
							{#if editingMethodId === method.id}
								<tr class="edit-row">
									<td colspan="7">
										<SettingsForm
											entity="paymentMethod"
											action="?/updatePaymentMethod"
											submitLabel="Salvar"
											members={data.members}
											initial={method}
											onSuccess={() => {
												editingMethodId = null;
											}}
										/>
									</td>
								</tr>
							{/if}
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</section>
</div>

<style lang="scss">
	@use 'tokens' as *;

	h2 {
		margin: 0 0 0.25rem;
		font-size: 1.1rem;
	}

	section > p.muted {
		margin: 0 0 1rem;
		font-size: 0.92rem;
	}

	.edit-row {
		background: $surface-muted;
	}
</style>
