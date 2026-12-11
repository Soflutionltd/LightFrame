<!--
  LIGHTFRAME - Utilisateurs du site : membres, rôles, invitations et transfert du super administrateur.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { AppTopbar } from '#lib/components/app/index.js';
	import { Check, Copy, KeyRound, Loader2, ShieldCheck, Trash2, UserPlus } from '#lib/components/icons.js';
	import { getLocale } from '#lib/i18n.js';
	import { m } from '#lib/paraglide/messages.js';
	import { memberActivityLabel } from '#lib/utils/member-activity.js';
	import { SITE_ROLE_DESCRIPTIONS, SITE_ROLE_LABELS, SITE_ROLES, canManageRole } from '#lib/utils/site-roles.js';
	import type { ActionData, PageData, SubmitFunction } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let siteId = $derived(page.params.siteId ?? '');
	let inviting = $state(false);
	let copied = $state(false);
	let resultNotice = $state<HTMLElement | null>(null);

	const locale = getLocale();
	const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
	const dateTimeFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });

	/** Les dates SQLite (`2026-10-30 18:00:00`) sont en UTC sans le dire. */
	function parseDate(value: string): Date {
		return new Date(/^\d{4}-\d{2}-\d{2} \d{2}:/.test(value) ? `${value.replace(' ', 'T')}Z` : value);
	}

	function formatDate(value: string | null, withTime = false): string {
		if (!value) return m.users_never();
		return (withTime ? dateTimeFormat : dateFormat).format(parseDate(value));
	}

	const submitInvite: SubmitFunction = () => {
		inviting = true;
		copied = false;
		return async ({ update }) => {
			await update();
			inviting = false;
		};
	};

	async function copyLink(link: string) {
		await navigator.clipboard.writeText(link);
		copied = true;
	}

	/** Six chiffres, une espace tolérée (code recopié depuis l'e-mail). */
	const CODE_PATTERN = '[0-9 ]{6,7}';
	let transferConfirm = $state('');
	let transferring = $state(false);
	let canStart = $derived(transferConfirm.trim() === data.siteName.trim());
	/** Étape du transfert du super administrateur : lancer, saisir le code e-mail, attendre le remplaçant. */
	let transferStep = $derived(data.transfer?.status === 'owner_code' ? 'code' : data.transfer?.status === 'successor' ? 'pending' : 'start');

	const submitTransfer: SubmitFunction = () => {
		transferring = true;
		return async ({ update }) => {
			await update();
			transferring = false;
		};
	};

	function confirmRemove(name: string) {
		return confirmFirst(m.users_confirm_remove({ name }));
	}

	/** Demande confirmation avant d'envoyer le formulaire. */
	function confirmFirst(question: string) {
		return ({ cancel }: { cancel: () => void }) => {
			if (!confirm(question)) {
				cancel();
				return;
			}
			copied = false;
			return async ({ update }: { update: () => Promise<void> }) => {
				await update();
				// Le résultat s'affiche en haut de la page : on l'amène sous les yeux.
				const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
				resultNotice?.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
			};
		};
	}
</script>

<svelte:head>
	<title>{m.nav_users()} — Lightframe</title>
</svelte:head>

<AppTopbar title={m.nav_users()} description={m.users_description()} {siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<div class="wrap">
	{#if form && 'message' in form}
		<p class="notice" role="alert" bind:this={resultNotice}>{form.message}</p>
	{:else if form && 'done' in form}
		<p class="notice notice-success" role="status" bind:this={resultNotice}>{form.done}</p>
	{/if}

	{#if data.assignable.length}
		<section class="card" aria-labelledby="invite-title">
			<h2 class="card-title" id="invite-title">{m.users_invite_title()}</h2>
			<p class="card-text">{m.users_invite_text()}</p>

			<form class="invite" method="POST" action="?/invite" use:enhance={submitInvite}>
				<label class="field grow">
					<span class="field-label">{m.users_email()}</span>
					<input type="email" name="email" required autocomplete="off" placeholder={m.users_email_ph()} />
				</label>
				<label class="field">
					<span class="field-label">{m.users_role()}</span>
					<select name="role">
						{#each data.assignable as role (role)}
							<option value={role} selected={role === 'author'}>{SITE_ROLE_LABELS[role]}</option>
						{/each}
					</select>
				</label>
				<button type="submit" class="primary" disabled={inviting}>
					{#if inviting}
						<span class="spin"><Loader2 size={15} /></span>
					{:else}
						<UserPlus size={15} />
					{/if}
					{m.users_invite()}
				</button>
			</form>

			{#if !data.emailConfigured}
				<p class="help">{m.users_no_email_help()}</p>
			{/if}

			{#if form && 'added' in form && form.added}
				<p class="notice notice-success" role="status">{m.users_added({ email: form.added })}</p>
			{:else if form && 'invited' in form && form.invited}
				<div class={form.invited.emailError ? 'notice notice-warning' : 'notice notice-success'} role="status">
					<p>
						{#if form.invited.emailError}
							{m.users_send_link({ error: form.invited.emailError, email: form.invited.email })}
						{:else}
							{m.users_invite_sent({ email: form.invited.email })}
						{/if}
					</p>
					<div class="link-row">
						<code>{form.invited.link}</code>
						<button type="button" class="secondary" onclick={() => form && 'invited' in form && form.invited && copyLink(form.invited.link)}>
							{#if copied}<Check size={14} /> {m.common_copied()}{:else}<Copy size={14} /> {m.common_copy()}{/if}
						</button>
					</div>
				</div>
			{/if}
		</section>
	{/if}

	<section class="card" aria-labelledby="members-title">
		<h2 class="card-title" id="members-title">{m.users_members()} <span class="count">{data.members.length}</span></h2>
		<div class="table-wrap">
			<table class="members-table">
				<thead>
					<tr>
						<th scope="col">{m.users_col_person()}</th>
						<th scope="col">{m.users_role()}</th>
						<th scope="col" class="optional">{m.users_col_joined()}</th>
						<th scope="col" class="optional">{m.users_col_last()}</th>
					</tr>
				</thead>
				<tbody>
					{#each data.members as member (member.userId)}
						{@const manageable = member.userId !== data.currentUserId && canManageRole(data.role, member.role)}
						<tr>
							<td>
								<div class="person">
									<span class="avatar" aria-hidden="true">{member.name.charAt(0).toUpperCase()}</span>
									<div class="person-text">
										<span class="person-name">
											{member.name}
											{#if member.username}<span class="person-handle">@{member.username}</span>{/if}
											{#if member.userId === data.currentUserId}<span class="you">{m.users_you()}</span>{/if}
										</span>
										{#if member.name !== member.email}<span class="person-email">{member.email}</span>{/if}
										{#if member.userId === data.currentUserId || manageable}
											<div class="row-actions member-actions">
												{#if member.userId === data.currentUserId}
													{@const profileBase = data.monoSite ? '/admin' : `/app/sites/${siteId}`}
													<a class="ghost" href="{profileBase}/profile#password-title"><KeyRound size={14} /><span class="button-label">{m.member_account_my_password()}</span></a>
													<a class="ghost" href="{profileBase}/profile#twofa-title"><ShieldCheck size={14} /><span class="button-label">{m.member_account_my_2fa()}</span></a>
												{/if}
												{#if manageable}
													<form method="POST" action="?/remove" use:enhance={confirmRemove(member.name)}>
														<input type="hidden" name="userId" value={member.userId} />
														<button type="submit" class="ghost" aria-label={m.users_remove_name({ name: member.name })}><Trash2 size={14} /><span class="button-label">{m.common_remove()}</span></button>
													</form>
												{/if}
											</div>
										{/if}
									</div>
								</div>
							</td>
							<td>
								{#if manageable}
									<form method="POST" action="?/role" use:enhance>
										<input type="hidden" name="userId" value={member.userId} />
										<select
											name="role"
											aria-label={m.users_role_of({ name: member.name })}
											onchange={(event) => event.currentTarget.form?.requestSubmit()}
										>
											{#each data.assignable as role (role)}
												<option value={role} selected={role === member.role}>{SITE_ROLE_LABELS[role]}</option>
											{/each}
										</select>
									</form>
								{:else}
									<span class="role" data-role={member.role}>{SITE_ROLE_LABELS[member.role]}</span>
								{/if}
							</td>
							<td class="muted optional">{formatDate(member.joinedAt)}</td>
							<td class="muted optional">
								{#if member.lastActiveAt}
									<div class="activity">
										{#if member.lastActivityKind}
											<span class="activity-kind">{memberActivityLabel(member.lastActivityKind)}</span>
										{/if}
										<span class="activity-date">{formatDate(member.lastActiveAt, true)}</span>
									</div>
								{:else}
									{m.users_never()}
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>

	{#if data.role === 'owner'}
		<section class="card" aria-labelledby="transfer-title">
			<h2 class="card-title" id="transfer-title">{m.sa_title()}</h2>
			<p class="card-text">{m.sa_text()}</p>

			{#if transferStep === 'code' && data.transfer}
				<p class="notice notice-success" role="status">
					{form && 'saCodeSent' in form && form.saCodeSent
						? m.sa_code_sent({ email: form.saCodeSent, minutes: form.saCodeMinutes })
						: m.sa_pending_code({ email: data.transfer.toEmail })}
				</p>
				<form class="invite" method="POST" action="?/transferCode" use:enhance={submitTransfer}>
					<label class="field">
						<span class="field-label">{m.sa_code_label()}</span>
						<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern={CODE_PATTERN} maxlength="7" required />
					</label>
					<button type="submit" class="primary danger" disabled={transferring}>
						{#if transferring}<span class="spin"><Loader2 size={15} /></span>{/if}
						{m.sa_confirm_submit()}
					</button>
				</form>
			{:else if transferStep === 'pending' && data.transfer}
				<p class="notice notice-warning" role="status">
					{m.sa_pending({ email: data.transfer.toEmail, date: formatDate(data.transfer.expiresAt) })}
				</p>
				{#if form && 'saLink' in form && typeof form.saLink === 'string'}
					{@const saLink = form.saLink}
					<div class="notice notice-warning" role="status">
						<p>{m.sa_link_hint({ detail: 'saLinkError' in form && typeof form.saLinkError === 'string' ? form.saLinkError : '' })}</p>
						<div class="link-row">
							<code>{saLink}</code>
							<button type="button" class="secondary" onclick={() => copyLink(saLink)}>
								{#if copied}<Check size={14} /> {m.common_copied()}{:else}<Copy size={14} /> {m.common_copy()}{/if}
							</button>
						</div>
					</div>
				{/if}
			{:else}
				<form class="transfer" method="POST" action="?/transferStart" use:enhance={submitTransfer}>
					<label class="field">
						<span class="field-label">{m.sa_to()}</span>
						<input type="email" name="email" required autocomplete="off" placeholder={m.users_email_ph()} />
					</label>
					<label class="check">
						<input type="checkbox" name="keep" checked />
						<span>{m.sa_keep()}</span>
					</label>
					<label class="field">
						<span class="field-label">{m.sa_confirm_label({ name: data.siteName })}</span>
						<input name="confirm" type="text" autocomplete="off" spellcheck="false" bind:value={transferConfirm} required />
					</label>
					<div class="pair">
						<label class="field">
							<span class="field-label">{m.sa_password()}</span>
							<input name="password" type="password" autocomplete="current-password" maxlength="128" required />
						</label>
						<label class="field">
							<span class="field-label">{m.sa_totp()}</span>
							<input name="totp" inputmode="numeric" autocomplete="one-time-code" pattern={CODE_PATTERN} maxlength="7" required />
						</label>
					</div>
					<div>
						<button type="submit" class="primary danger" disabled={!canStart || transferring}>
							{#if transferring}<span class="spin"><Loader2 size={15} /></span>{/if}
							{m.sa_start()}
						</button>
					</div>
				</form>
			{/if}

			{#if transferStep !== 'start'}
				<form method="POST" action="?/transferCancel" use:enhance>
					<button type="submit" class="secondary">{m.sa_cancel()}</button>
				</form>
			{/if}
		</section>
	{/if}

	{#if data.invitations.length}
		<section class="card" aria-labelledby="pending-title">
			<h2 class="card-title" id="pending-title">{m.users_pending()} <span class="count">{data.invitations.length}</span></h2>
			<div class="table-wrap">
				<table>
					<thead>
						<tr>
							<th scope="col">{m.users_col_address()}</th>
							<th scope="col">{m.users_role()}</th>
							<th scope="col" class="optional">{m.users_col_expires()}</th>
							<th scope="col"><span class="visually-hidden">{m.common_actions()}</span></th>
						</tr>
					</thead>
					<tbody>
						{#each data.invitations as invitation (invitation.id)}
							<tr>
								<td>{invitation.email}</td>
								<td><span class="role" data-role={invitation.role}>{SITE_ROLE_LABELS[invitation.role]}</span></td>
								<td class="muted optional">{formatDate(invitation.expiresAt)}</td>
								<td class="actions">
									<form method="POST" action="?/cancel" use:enhance>
										<input type="hidden" name="id" value={invitation.id} />
										<button type="submit" class="ghost">{m.common_cancel()}</button>
									</form>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	{/if}

	<section class="card" aria-labelledby="roles-title">
		<h2 class="card-title" id="roles-title">{m.users_roles()}</h2>
		<dl class="roles">
			{#each [...SITE_ROLES].reverse() as role (role)}
				<div>
					<dt><span class="role" data-role={role}>{SITE_ROLE_LABELS[role]}</span></dt>
					<dd>{SITE_ROLE_DESCRIPTIONS[role]}</dd>
				</div>
			{/each}
		</dl>
		<p class="help">{m.users_roles_help()}</p>
	</section>
</div>

<style>
	.wrap {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 32px 40px 64px;
		max-width: 1080px;
	}

	.card {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 24px;
		min-width: 0;
		border-radius: 16px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.card-title {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0;
		font-size: 15px;
		font-weight: 650;
		letter-spacing: -0.01em;
		color: var(--color-text-primary);
	}

	.count {
		padding: 2px 8px;
		border-radius: 999px;
		background: var(--color-bg-tertiary);
		font-size: 12px;
		font-weight: 600;
		color: var(--color-text-secondary);
		font-variant-numeric: tabular-nums;
	}

	.card-text {
		margin: -8px 0 0;
		font-size: 13px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.invite {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 12px;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}

	.field.grow {
		flex: 1 1 260px;
	}

	.transfer {
		display: flex;
		flex-direction: column;
		gap: 14px;
		max-width: 560px;
	}

	.pair {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		gap: 12px;
	}

	.check {
		display: flex;
		align-items: center;
		gap: 10px;
		font-size: 13px;
		color: var(--color-text-primary);
		cursor: pointer;
	}

	.check input {
		width: 16px;
		height: 16px;
		margin: 0;
		accent-color: var(--color-text-primary);
	}

	.field-label {
		font-size: 12.5px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.help {
		margin: 0;
		font-size: 12.5px;
		line-height: 1.55;
		color: var(--color-text-secondary);
	}

	input,
	select {
		width: 100%;
		padding: 10px 12px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font: 400 14px/1.4 ui-sans-serif, system-ui, sans-serif;
	}

	td select {
		width: auto;
		padding: 6px 10px;
		font-size: 13px;
	}

	input:focus-visible,
	select:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 1px;
	}

	.table-wrap {
		overflow-x: auto;
		margin: 0 -8px;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 13.5px;
	}

	th {
		padding: 8px;
		text-align: left;
		font-size: 12px;
		font-weight: 600;
		color: var(--color-text-tertiary);
		border-bottom: 1px solid var(--color-border);
		white-space: nowrap;
	}

	td {
		padding: 12px 8px;
		border-bottom: 1px solid var(--color-border);
		color: var(--color-text-primary);
		vertical-align: middle;
	}

	tbody tr:last-child td {
		border-bottom: none;
	}

	.muted {
		color: var(--color-text-secondary);
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}

	.activity {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.activity-kind {
		color: var(--color-text-primary);
		font-weight: 500;
		font-size: 13px;
	}

	.activity-date {
		font-size: 12.5px;
		color: var(--color-text-secondary);
	}

	.actions {
		text-align: right;
		white-space: nowrap;
	}

	.row-actions {
		display: inline-flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 4px;
	}

	a.ghost {
		text-decoration: none;
	}

	/* Actions d'un membre : sous son nom et son adresse, alignées sur le texte. */
	.member-actions {
		display: flex;
		justify-content: flex-start;
		gap: 2px 4px;
		margin: 6px 0 0 -8px;
	}

	.member-actions .ghost {
		padding: 6px 8px;
		font-size: 12.5px;
	}

	.member-actions form {
		display: contents;
	}

	.person {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		min-width: 200px;
	}

	.avatar {
		display: grid;
		place-items: center;
		flex: none;
		width: 34px;
		height: 34px;
		border-radius: 999px;
		background: color-mix(in srgb, var(--color-primary) 12%, transparent);
		color: var(--color-primary);
		font-weight: 650;
		font-size: 13px;
	}

	.person-text {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.person-name {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		font-weight: 600;
	}

	.person-handle {
		font-size: 12.5px;
		font-weight: 500;
		color: var(--color-text-secondary);
	}

	.person-email {
		font-size: 12.5px;
		color: var(--color-text-secondary);
		overflow-wrap: anywhere;
	}

	.you {
		padding: 1px 7px;
		border-radius: 999px;
		background: var(--color-bg-tertiary);
		font-size: 11px;
		font-weight: 600;
		color: var(--color-text-secondary);
	}

	.role {
		display: inline-flex;
		padding: 3px 10px;
		border-radius: 999px;
		font-size: 12px;
		font-weight: 600;
		white-space: nowrap;
		background: var(--color-bg-tertiary);
		color: var(--color-text-secondary);
	}

	.role[data-role='owner'],
	.role[data-role='admin'] {
		background: color-mix(in srgb, var(--color-primary) 12%, transparent);
		color: var(--color-primary);
	}

	.roles {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 12px;
		margin: 0;
	}

	.roles div {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 12px 14px;
		border-radius: 12px;
		background: var(--color-bg-secondary);
	}

	.roles dt {
		margin: 0;
	}

	.roles dd {
		margin: 0;
		font-size: 13px;
		line-height: 1.5;
		color: var(--color-text-secondary);
	}

	.notice {
		display: flex;
		flex-direction: column;
		gap: 10px;
		margin: 0;
		padding: 10px 14px;
		border-radius: 12px;
		border: 1px solid rgba(180, 35, 24, 0.25);
		background: rgba(180, 35, 24, 0.06);
		color: var(--color-error);
		font-size: 13px;
		line-height: 1.5;
	}

	.notice p {
		margin: 0;
	}

	.notice-success {
		border-color: color-mix(in srgb, var(--color-success) 35%, transparent);
		background: color-mix(in srgb, var(--color-success) 8%, transparent);
		color: var(--color-text-primary);
	}

	.notice-warning {
		border-color: color-mix(in srgb, var(--color-warning) 35%, transparent);
		background: color-mix(in srgb, var(--color-warning) 8%, transparent);
		color: var(--color-text-primary);
	}

	.link-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
	}

	.link-row code {
		flex: 1 1 280px;
		min-width: 0;
		padding: 8px 10px;
		border-radius: 8px;
		background: var(--color-bg-primary);
		border: 1px solid var(--color-border);
		font-size: 12px;
		overflow-wrap: anywhere;
	}

	.primary,
	.secondary,
	.ghost {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		border-radius: 999px;
		font: 600 13px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		transition: opacity 180ms ease, transform 180ms ease, background 180ms ease;
	}

	.primary {
		padding: 12px 20px;
		border: none;
		background: var(--color-primary);
		color: var(--color-bg-primary);
	}

	.secondary {
		padding: 8px 14px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
	}

	.ghost {
		padding: 8px 10px;
		border: none;
		background: transparent;
		color: var(--color-text-secondary);
	}

	.primary.danger {
		background: var(--color-error);
		color: #fff;
	}

	.primary:hover:not(:disabled) {
		opacity: 0.9;
	}

	.secondary:hover,
	.ghost:hover {
		background: var(--color-bg-tertiary);
	}

	.primary:active:not(:disabled),
	.secondary:active,
	.ghost:active {
		transform: scale(0.98);
	}

	.primary:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.primary:focus-visible,
	.secondary:focus-visible,
	.ghost:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.spin {
		display: inline-flex;
		animation: spin 900ms linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}

	@media (max-width: 768px) {
		.wrap {
			padding: 20px 16px 48px;
		}

		.card {
			padding: 18px;
		}

		.optional,
		.button-label {
			display: none;
		}

		/* Un membre par carte : identité et actions sur toute la largeur, rôle dessous. */
		.members-table thead {
			display: none;
		}

		.members-table tr {
			display: flex;
			flex-direction: column;
			border-bottom: 1px solid var(--color-border);
		}

		.members-table tbody tr:last-child {
			border-bottom: none;
		}

		.members-table td {
			border-bottom: none;
			padding: 6px 0;
		}

		.members-table tr > td:first-child {
			padding-top: 14px;
		}

		.members-table tr > td:nth-child(2) {
			padding: 2px 0 14px 46px;
		}

		.member-actions {
			flex-wrap: wrap;
		}

		.member-actions .button-label {
			display: inline;
		}

		.person {
			min-width: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.spin {
			animation: none;
		}
	}
</style>
