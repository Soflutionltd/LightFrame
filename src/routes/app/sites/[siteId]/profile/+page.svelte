<!--
  LIGHTFRAME — Profil du compte connecté : identité, rôle sur le site, langue de l'administration.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { AppTopbar } from '#lib/components/app/index.js';
	import LanguageForm from '#lib/components/app/LanguageForm.svelte';
	import MobileDevicesCard from '#lib/components/app/MobileDevicesCard.svelte';
	import PasswordForm from '#lib/components/app/PasswordForm.svelte';
	import TwoFactorSection from '#lib/components/app/TwoFactorSection.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { SITE_ROLE_LABELS } from '#lib/utils/site-roles.js';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let siteId = $derived(page.params.siteId ?? '');
</script>

<svelte:head>
	<title>{m.profile_title()} | Lightframe</title>
</svelte:head>

<AppTopbar title={m.profile_title()} description={m.profile_description()} {siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<div class="wrap">
	<section class="panel lf-glass" aria-labelledby="profile-account">
		<h2 id="profile-account" class="panel-title">{m.profile_account()}</h2>
		<dl class="meta">
			{#if data.username}
				<div class="meta-row">
					<dt>{m.profile_username()}</dt>
					<dd>{data.username}</dd>
				</div>
			{/if}
			{#if data.name}
				<div class="meta-row">
					<dt>{m.profile_name()}</dt>
					<dd>{data.name}</dd>
				</div>
			{/if}
			<div class="meta-row">
				<dt>{m.profile_email()}</dt>
				<dd>{data.email}</dd>
			</div>
			{#if data.siteRole}
				<div class="meta-row">
					<dt>{m.profile_role()}</dt>
					<dd>{SITE_ROLE_LABELS[data.siteRole]}</dd>
				</div>
			{/if}
		</dl>
	</section>

	<section class="panel lf-glass">
		<LanguageForm error={form?.localeError ?? null} />
	</section>

	<section class="panel lf-glass">
		<PasswordForm
			email={data.email}
			error={form && 'passwordError' in form ? form.passwordError : null}
			changed={Boolean(form && 'passwordChanged' in form && form.passwordChanged)}
		/>
	</section>

	<section class="panel lf-glass">
		<TwoFactorSection email={data.email} emailConfigured={data.emailConfigured} authenticators={data.authenticators} />
	</section>

	<section class="panel lf-glass">
		<MobileDevicesCard devices={data.mobileDevices} />
	</section>
</div>

<style>
	.wrap {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 32px 40px 64px;
		max-width: 860px;
	}

	.panel {
		border-radius: var(--radius-2xl);
		padding: 22px;
	}

	.panel-title {
		font-size: 17px;
		color: var(--color-text-primary);
		margin: 0 0 16px 0;
	}

	.meta {
		display: flex;
		flex-direction: column;
		gap: 12px;
		margin: 0;
	}

	.meta-row {
		display: grid;
		grid-template-columns: 160px 1fr;
		gap: 12px;
		font-size: 14px;
	}

	.meta-row dt {
		color: var(--color-text-secondary);
	}

	.meta-row dd {
		margin: 0;
		color: var(--color-text-primary);
		overflow-wrap: anywhere;
	}

	@media (max-width: 768px) {
		.wrap {
			padding: 20px 16px 48px;
		}

		.meta-row {
			grid-template-columns: 1fr;
			gap: 2px;
		}
	}
</style>
