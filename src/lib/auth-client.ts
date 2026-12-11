/**
 * LIGHTFRAME - Better Auth Client
 * Client-side auth utilities for Svelte components
 */

import { createAuthClient } from 'better-auth/svelte';
import { emailOTPClient, twoFactorClient, usernameClient } from 'better-auth/client/plugins';
import { oauthProviderClient } from '@better-auth/oauth-provider/client';

export const authClient = createAuthClient({
  plugins: [
    twoFactorClient({
      onTwoFactorRedirect() {
        // La demande d'un assistant IA en attente (voir `oauthPending`) suit jusqu'à la vérification.
        window.location.href = `/admin/verify${window.location.search}`;
      }
    }),
    usernameClient(),
    emailOTPClient(),
    // Joint aux requêtes la demande signée d'un assistant : la connexion réussie reprend le parcours.
    oauthProviderClient()
  ]
});

export const { signIn, signUp, signOut, useSession, twoFactor, emailOtp } = authClient;

/**
 * Vrai quand la page a été ouverte par un assistant IA qui attend une autorisation : après la
 * connexion, Better Auth renvoie lui-même vers la suite du parcours, la page ne doit pas naviguer.
 */
export function oauthPending(params: { has(name: string): boolean }): boolean {
  return params.has('client_id') && params.has('sig');
}
