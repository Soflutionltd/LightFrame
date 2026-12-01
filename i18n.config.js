/**
 * Options de Paraglide, communes au build (vite.config.ts) et à la compilation seule
 * (scripts/i18n-compile.mjs, avant svelte-check et les tests).
 *
 * Langue retenue, dans l'ordre : celle enregistrée sur le compte, le cookie,
 * la langue du navigateur, puis l'anglais.
 *
 * @type {import('@inlang/paraglide-js').CompilerOptions}
 */
export const paraglideOptions = {
	project: './project.inlang',
	outdir: './src/lib/paraglide',
	strategy: ['custom-account', 'cookie', 'preferredLanguage', 'baseLocale'],
	cookieName: 'lf_locale',
	emitTsDeclarations: true
};
