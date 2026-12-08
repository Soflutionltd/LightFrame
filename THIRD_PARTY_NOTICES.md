# Third-party notices

LightFrame is distributed under the PolyForm Shield License 1.0.0 (`LICENSE`) with additional
permissions (`LICENSE-ADDITIONAL-PERMISSIONS.md`), except for the parts below, which keep their
own license.

## Under another license

| Path | License |
|---|---|
| `packages/lightframe-mcp/` | MIT (`packages/lightframe-mcp/LICENSE`) |

## Code adapted from other projects

### EmDash

- Source: https://github.com/emdash-cms/emdash
- Files: `src/lib/utils/revision-diff/lcs.ts`, `src/lib/utils/revision-diff/text-diff.ts`
  (adapted from `packages/admin/src/lib/revision-diff/`), and the AI training crawler list and
  `Content-Signal` directive in `src/lib/server/seo.ts`.

```
The MIT License

Copyright 2026 Cloudflare Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software
and associated documentation files (the "Software"), to deal in the Software without
restriction, including without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or
substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## Dependencies

npm dependencies are installed from the registry and are not copied into this repository;
each one stays under its own license (see `package.json`). GSAP is used under the Standard
"No Charge" GSAP License (https://gsap.com/standard-license), only for coded animations of
the published sites.

Lingojet (https://github.com/Soflutionltd/lingojet, npm package `lingojet`) is under the
Mozilla Public License 2.0. The build publishes its files unmodified, next to the application
(`_app/immutable/lingojet/<version>/`), and the Translations page loads them on demand. Its
translation models are Mozilla's (Firefox Translations, MPL 2.0): the administrator's browser
downloads them from Lingojet's mirror, they are not part of this repository or of a build.

## Fonts

The fonts offered in the site styles are installed from the Fontsource npm packages and served
with each site. They are licensed under the SIL Open Font License 1.1 (https://openfontlicense.org):
Inter and Inter Tight (The Inter Project Authors), Geist (Vercel), Instrument Serif (The
Instrument Serif Project Authors) and Playfair Display (The Playfair Project Authors).
