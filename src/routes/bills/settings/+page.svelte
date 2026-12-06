<script lang="ts">
	import type Decimal from 'decimal.js';
	import { enhance } from '$app/forms';
	import { PAYMENT_METHOD_KIND_LABELS, PAYMENT_METHOD_KIND_OPTIONS } from '#lib/bills/labels';
	import Money from '#lib/components/format/Money.svelte';
	import Percent from '#lib/components/format/Percent.svelte';
	import Callout from '#lib/components/ui/Callout.svelte';
	import HelpTooltip from '#lib/components/ui/HelpTooltip.svelte';
	import { HUNDRED } from '#lib/finance/decimal';
	import type { ActionData, PageData } from './$types';

	const { data, form }: { data: PageData; form: ActionData } = $props();

	let editingMemberId = $state<number | null>(null);
	let editingMethodId = $state<number | null>(null);

	const activeMembers = $derived(data.members.filter((member) => member.active));

	/**
	 * Format an optional Decimal as a plain decimal string for form input defaults.
	 */
	function formatDecimalInput(value: Decimal | null, decimals = 2): string {
		return value ? value.toDecimalPlaces(decimals).toFixed(decimals).replace('.', ',') : '';
	}

	/**
	 * Format a stored fractional cap (e.g. 0.30) as a percentage input string (e.g. "30").
	 */
	function formatCapInput(value: Decimal | null): string {
		if (!value) return '';
		return value.times(HUNDRED).toDecimalPlaces(2).toFixed().replace('.', ',');
	}
</script>

{#snippet kindHelpTooltip()}
	<HelpTooltip>
		<strong>Crédito:</strong> acumula gastos a quitar no Acerto Final — ex: cartão de crédito, conta
		ou caixinha compartilhada da casa, boletos.
		<br />
		<br />
		<strong>Débito:</strong> gasto pago na hora que gera abate direto no saldo do titular — ex: conta
		corrente/débito ativa, VR/VA, benefícios.
	</HelpTooltip>
{/snippet}

<section class="page-header">
	<h1>Cadastros — Contas</h1>
	<p class="muted">
		Configure os participantes do rateio e os meios de pagamento (cartões, VR/VA, contas).
	</p>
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
		{#if form?.memberSuccess}
			<Callout variant="success">{form.memberSuccess}</Callout>
		{/if}

		<form method="POST" action="?/addMember" use:enhance class="form-grid">
			<label class="field">
				<span>Nome</span>
				<input class="input input--lg" name="name" type="text" placeholder="Ex: Maria" required />
			</label>
			<label class="field">
				<span>Renda padrão (R$, opcional)</span>
				<input
					class="input num input--lg"
					name="defaultIncome"
					type="text"
					inputmode="decimal"
					placeholder="Ex: 5000,00"
				/>
			</label>
			<label class="field">
				<span>Teto de renda (%, opcional)</span>
				<input
					class="input num input--lg"
					name="incomeCapPercent"
					type="text"
					inputmode="decimal"
					placeholder="Ex: 30"
				/>
			</label>
			<label class="field">
				<span>Peso padrão</span>
				<input
					class="input num input--lg"
					name="defaultWeight"
					type="text"
					inputmode="decimal"
					value="1"
				/>
			</label>
			<label class="field">
				<span>Observações (opcional)</span>
				<input class="input input--lg" name="notes" type="text" placeholder="Ex: Titular" />
			</label>
			<div class="form-action">
				<button class="btn btn--filled btn--lg" type="submit">Adicionar membro</button>
			</div>
		</form>

		{#if data.members.length === 0}
			<p class="muted empty">Nenhum participante cadastrado ainda.</p>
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
										<form
											method="POST"
											action="?/updateMember"
											use:enhance={() =>
												async ({ result, update }) => {
													await update();
													if (result.type === 'success') {
														editingMemberId = null;
													}
												}}
											class="form-grid edit-grid"
										>
											<input type="hidden" name="id" value={member.id} />
											<label class="field">
												<span>Nome</span>
												<input
													class="input input--lg"
													name="name"
													type="text"
													value={member.name}
													required
												/>
											</label>
											<label class="field">
												<span>Renda padrão (R$)</span>
												<input
													class="input num input--lg"
													name="defaultIncome"
													type="text"
													inputmode="decimal"
													value={formatDecimalInput(member.defaultIncome)}
												/>
											</label>
											<label class="field">
												<span>Teto (%)</span>
												<input
													class="input num input--lg"
													name="incomeCapPercent"
													type="text"
													inputmode="decimal"
													value={formatCapInput(member.incomeCapPercent)}
												/>
											</label>
											<label class="field">
												<span>Peso</span>
												<input
													class="input num input--lg"
													name="defaultWeight"
													type="text"
													inputmode="decimal"
													value={member.defaultWeight.toFixed().replace('.', ',')}
												/>
											</label>
											<label class="field">
												<span>Observações</span>
												<input
													class="input input--lg"
													name="notes"
													type="text"
													value={member.notes ?? ''}
												/>
											</label>
											<div class="form-action">
												<button class="btn btn--filled btn--sm" type="submit">Salvar</button>
											</div>
										</form>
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
		{#if form?.paymentSuccess}
			<Callout variant="success">{form.paymentSuccess}</Callout>
		{/if}

		{#if activeMembers.length === 0}
			<p class="muted empty">
				Cadastre ao menos um participante ativo acima para criar meios de pagamento.
			</p>
		{:else}
			<form method="POST" action="?/addPaymentMethod" use:enhance class="form-grid">
				<label class="field">
					<span>Nome</span>
					<input
						class="input input--lg"
						name="name"
						type="text"
						placeholder="Ex: Cartão XP, Conta da Casa, VR Alelo"
						required
					/>
				</label>
				<label class="field">
					<span>
						Tipo
						{@render kindHelpTooltip()}
					</span>
					<select class="input input--lg" name="kind" required>
						{#each PAYMENT_METHOD_KIND_OPTIONS as option (option.value)}
							<option value={option.value}>{option.label}</option>
						{/each}
					</select>
				</label>
				<label class="field">
					<span>Titular</span>
					<select class="input input--lg" name="ownerMemberId" required>
						{#each activeMembers as member (member.id)}
							<option value={member.id}>{member.name}</option>
						{/each}
					</select>
				</label>
				<label class="field">
					<span>Dia fechamento (opcional)</span>
					<input
						class="input num input--lg"
						name="closingDay"
						type="number"
						min="1"
						max="31"
						placeholder="Ex: 10"
					/>
				</label>
				<label class="field">
					<span>Dia vencimento (opcional)</span>
					<input
						class="input num input--lg"
						name="dueDay"
						type="number"
						min="1"
						max="31"
						placeholder="Ex: 17"
					/>
				</label>
				<label class="field">
					<span>Observações (opcional)</span>
					<input
						class="input input--lg"
						name="notes"
						type="text"
						placeholder="Ex: Fatura compartilhada"
					/>
				</label>
				<div class="form-action">
					<button class="btn btn--filled btn--lg" type="submit">Adicionar meio</button>
				</div>
			</form>
		{/if}

		{#if data.paymentMethods.length === 0}
			<p class="muted empty">Nenhum meio de pagamento cadastrado ainda.</p>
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
										<form
											method="POST"
											action="?/updatePaymentMethod"
											use:enhance={() =>
												async ({ result, update }) => {
													await update();
													if (result.type === 'success') {
														editingMethodId = null;
													}
												}}
											class="form-grid edit-grid"
										>
											<input type="hidden" name="id" value={method.id} />
											<label class="field">
												<span>Nome</span>
												<input
													class="input input--lg"
													name="name"
													type="text"
													value={method.name}
													required
												/>
											</label>
											<label class="field">
												<span>
													Tipo
													{@render kindHelpTooltip()}
												</span>
												<select class="input input--lg" name="kind" value={method.kind} required>
													{#each PAYMENT_METHOD_KIND_OPTIONS as option (option.value)}
														<option value={option.value}>{option.label}</option>
													{/each}
												</select>
											</label>
											<label class="field">
												<span>Titular</span>
												<select
													class="input input--lg"
													name="ownerMemberId"
													value={method.ownerMemberId}
													required
												>
													{#each data.members as member (member.id)}
														<option value={member.id}>{member.name}</option>
													{/each}
												</select>
											</label>
											<label class="field">
												<span>Dia fechamento</span>
												<input
													class="input num input--lg"
													name="closingDay"
													type="number"
													min="1"
													max="31"
													value={method.closingDay ?? ''}
												/>
											</label>
											<label class="field">
												<span>Dia vencimento</span>
												<input
													class="input num input--lg"
													name="dueDay"
													type="number"
													min="1"
													max="31"
													value={method.dueDay ?? ''}
												/>
											</label>
											<label class="field">
												<span>Observações</span>
												<input
													class="input input--lg"
													name="notes"
													type="text"
													value={method.notes ?? ''}
												/>
											</label>
											<div class="form-action">
												<button class="btn btn--filled btn--sm" type="submit">Salvar</button>
											</div>
										</form>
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

	.page-header {
		margin-bottom: 1.25rem;
	}

	.page-header h1 {
		margin: 0 0 0.25rem;
		font-size: 1.45rem;
	}

	.page-header p {
		margin: 0;
	}

	h2 {
		margin: 0 0 0.25rem;
		font-size: 1.1rem;
	}

	section > p.muted {
		margin: 0 0 1rem;
		font-size: 0.92rem;
	}

	.form-action {
		display: flex;
		align-items: flex-end;
	}

	.row-actions {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		white-space: nowrap;
	}

	.edit-row {
		background: $surface-muted;
	}

	.edit-grid {
		margin-bottom: 0;
	}

	.empty {
		margin: 0.5rem 0 0;
		font-size: 0.92rem;
	}
</style>
