#!/usr/bin/env node
/** Compile les traductions (messages/*.json) vers src/lib/paraglide, sans lancer Vite. */
import { compile } from '@inlang/paraglide-js';
import { paraglideOptions } from '../i18n.config.js';

await compile(paraglideOptions);
