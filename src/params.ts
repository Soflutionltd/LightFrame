import { defineParams } from '@sveltejs/kit/params';

export const params = defineParams({
	/** Clé IndexNow générée par LightFrame : 32 caractères hexadécimaux. */
	indexnowkey: (param) => (/^[a-f0-9]{32}$/.test(param) ? param : undefined)
});
