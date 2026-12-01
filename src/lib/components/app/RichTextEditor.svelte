<!--
  LIGHTFRAME - Éditeur de texte riche (corps des articles)
  Tiptap côté admin seulement : le site public reçoit du HTML rendu par le serveur.
  Le document sort toujours nettoyé (src/lib/utils/rich-text) : mêmes règles qu'à l'enregistrement.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { Editor } from '@tiptap/core';
  import { StarterKit } from '@tiptap/starter-kit';
  import { Image as ImageNode } from '@tiptap/extension-image';
  import { Placeholder } from '@tiptap/extensions';
  import MediaPicker from './MediaPicker.svelte';
  import {
    Bold,
    Italic,
    Underline,
    Strikethrough,
    Code,
    CodeBlock,
    ListBullets,
    ListOrdered,
    Quote,
    Minus,
    Link,
    Unlink,
    Image,
    Undo2,
    Redo2
  } from '#lib/components/icons.js';
  import { getLocale } from '#lib/i18n.js';
  import { m } from '#lib/paraglide/messages.js';
  import {
    HEADING_LEVELS,
    cleanRichDoc,
    richTextStats,
    safeLinkHref,
    type HeadingLevel,
    type RichDoc
  } from '#lib/utils/rich-text.js';

  let {
    value,
    siteId,
    label,
    placeholder = '',
    onchange
  }: {
    /** Document de départ, lu une fois à l'ouverture. */
    value: RichDoc;
    siteId: string;
    /** Nom du champ pour les lecteurs d'écran. */
    label: string;
    placeholder?: string;
    onchange: (doc: RichDoc) => void;
  } = $props();

  let element = $state<HTMLDivElement>();
  let editor = $state.raw<Editor | null>(null);
  /** Change à chaque transaction : la barre d'outils relit l'état de l'éditeur. */
  let revision = $state(0);
  let doc = $state.raw<RichDoc>({ type: 'doc', content: [] });

  let panel = $state<'link' | 'alt' | null>(null);
  let linkHref = $state('');
  let linkInvalid = $state(false);
  let pickingImage = $state(false);
  let imageSrc = $state('');
  let imageAlt = $state('');

  let stats = $derived(richTextStats(doc, getLocale()));

  onMount(() => {
    const instance = new Editor({
      element,
      extensions: [
        StarterKit.configure({
          heading: { levels: [...HEADING_LEVELS] },
          link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: null, target: null } }
        }),
        ImageNode,
        Placeholder.configure({ placeholder })
      ],
      content: value,
      editorProps: {
        attributes: { class: 'rte-content', role: 'textbox', 'aria-multiline': 'true', 'aria-label': label }
      },
      onTransaction: () => {
        revision += 1;
      },
      onUpdate: ({ editor: current }) => {
        doc = cleanRichDoc(current.getJSON());
        onchange(doc);
      }
    });
    doc = cleanRichDoc(instance.getJSON());
    editor = instance;
    return () => instance.destroy();
  });

  function isActive(name: string, attrs?: Record<string, unknown>): boolean {
    void revision;
    return editor?.isActive(name, attrs) ?? false;
  }

  function can(check: (instance: Editor) => boolean): boolean {
    void revision;
    return editor ? check(editor) : false;
  }

  let blockStyle = $derived.by<'paragraph' | HeadingLevel>(() => {
    void revision;
    return HEADING_LEVELS.find((level) => editor?.isActive('heading', { level })) ?? 'paragraph';
  });

  function setBlockStyle(style: string) {
    if (!editor) return;
    const level = HEADING_LEVELS.find((allowed) => String(allowed) === style);
    if (level) editor.chain().focus().setHeading({ level }).run();
    else editor.chain().focus().setParagraph().run();
  }

  function openLink() {
    if (!editor) return;
    linkHref = String(editor.getAttributes('link').href ?? '');
    linkInvalid = false;
    panel = 'link';
  }

  function applyLink(event: SubmitEvent) {
    event.preventDefault();
    if (!editor) return;
    const typed = linkHref.trim();
    if (!typed) {
      removeLink();
      return;
    }
    // Une adresse sans protocole (« exemple.fr ») devient un lien web.
    const href = safeLinkHref(typed) ?? safeLinkHref(/^[\w-]+(\.[\w-]+)+/.test(typed) ? `https://${typed}` : '');
    if (!href) {
      linkInvalid = true;
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    panel = null;
  }

  function removeLink() {
    editor?.chain().focus().extendMarkRange('link').unsetLink().run();
    panel = null;
  }

  function pickImage(url: string) {
    imageSrc = url;
    imageAlt = '';
    panel = 'alt';
  }

  function insertImage(event: SubmitEvent) {
    event.preventDefault();
    editor?.chain().focus().setImage({ src: imageSrc, alt: imageAlt.trim() }).run();
    panel = null;
  }

  /** Le panneau s'ouvre à la demande : son champ est prêt à être rempli. */
  function focusNow(node: HTMLInputElement) {
    node.focus();
    node.select();
  }

  function closePanel() {
    panel = null;
    editor?.commands.focus();
  }
</script>

<div class="rte">
  <div class="rte-toolbar" role="toolbar" aria-label={m.rte_toolbar()}>
    <button
      type="button"
      class="rte-btn"
      title={m.rte_undo()}
      aria-label={m.rte_undo()}
      disabled={!can((e) => e.can().undo())}
      onclick={() => editor?.chain().focus().undo().run()}
    >
      <Undo2 size={16} />
    </button>
    <button
      type="button"
      class="rte-btn"
      title={m.rte_redo()}
      aria-label={m.rte_redo()}
      disabled={!can((e) => e.can().redo())}
      onclick={() => editor?.chain().focus().redo().run()}
    >
      <Redo2 size={16} />
    </button>

    <span class="rte-sep" aria-hidden="true"></span>

    <select
      class="rte-select"
      aria-label={m.rte_style()}
      value={String(blockStyle)}
      onchange={(event) => setBlockStyle(event.currentTarget.value)}
      disabled={!editor}
    >
      <option value="paragraph">{m.rte_paragraph()}</option>
      {#each HEADING_LEVELS as level (level)}
        <option value={String(level)}>{m.rte_heading({ level })}</option>
      {/each}
    </select>

    <span class="rte-sep" aria-hidden="true"></span>

    {#snippet toggle(name: string, title: string, run: (instance: Editor) => void, icon: typeof Bold)}
      {@const Icon = icon}
      <button
        type="button"
        class={['rte-btn', { active: isActive(name) }]}
        {title}
        aria-label={title}
        aria-pressed={isActive(name)}
        disabled={!editor}
        onclick={() => editor && run(editor)}
      >
        <Icon size={16} />
      </button>
    {/snippet}

    {@render toggle('bold', m.rte_bold(), (e) => e.chain().focus().toggleBold().run(), Bold)}
    {@render toggle('italic', m.rte_italic(), (e) => e.chain().focus().toggleItalic().run(), Italic)}
    {@render toggle('underline', m.rte_underline(), (e) => e.chain().focus().toggleUnderline().run(), Underline)}
    {@render toggle('strike', m.rte_strike(), (e) => e.chain().focus().toggleStrike().run(), Strikethrough)}
    {@render toggle('code', m.rte_code(), (e) => e.chain().focus().toggleCode().run(), Code)}

    <span class="rte-sep" aria-hidden="true"></span>

    {@render toggle('bulletList', m.rte_bullets(), (e) => e.chain().focus().toggleBulletList().run(), ListBullets)}
    {@render toggle('orderedList', m.rte_numbers(), (e) => e.chain().focus().toggleOrderedList().run(), ListOrdered)}
    {@render toggle('blockquote', m.rte_quote(), (e) => e.chain().focus().toggleBlockquote().run(), Quote)}
    {@render toggle('codeBlock', m.rte_code_block(), (e) => e.chain().focus().toggleCodeBlock().run(), CodeBlock)}

    <span class="rte-sep" aria-hidden="true"></span>

    <button
      type="button"
      class={['rte-btn', { active: isActive('link') }]}
      title={m.rte_link()}
      aria-label={m.rte_link()}
      aria-pressed={isActive('link')}
      aria-expanded={panel === 'link'}
      disabled={!editor}
      onclick={openLink}
    >
      <Link size={16} />
    </button>
    <button
      type="button"
      class="rte-btn"
      title={m.rte_image()}
      aria-label={m.rte_image()}
      disabled={!editor}
      onclick={() => (pickingImage = true)}
    >
      <Image size={16} />
    </button>
    <button
      type="button"
      class="rte-btn"
      title={m.rte_rule()}
      aria-label={m.rte_rule()}
      disabled={!editor}
      onclick={() => editor?.chain().focus().setHorizontalRule().run()}
    >
      <Minus size={16} />
    </button>
  </div>

  {#if panel === 'link'}
    <form class="rte-panel" onsubmit={applyLink}>
      <label class="rte-field">
        <span class="rte-label">{m.rte_link_label()}</span>
        <input
          type="text"
          inputmode="url"
          bind:value={linkHref}
          placeholder={m.rte_link_placeholder()}
          aria-invalid={linkInvalid}
          aria-describedby={linkInvalid ? 'rte-link-error' : undefined}
          use:focusNow
          onkeydown={(event) => event.key === 'Escape' && closePanel()}
        />
      </label>
      <div class="rte-actions">
        {#if isActive('link')}
          <button type="button" class="rte-text-btn" onclick={removeLink}><Unlink size={14} /> {m.rte_unlink()}</button>
        {/if}
        <button type="button" class="rte-text-btn" onclick={closePanel}>{m.common_cancel()}</button>
        <button type="submit" class="rte-text-btn primary">{m.rte_apply()}</button>
      </div>
      {#if linkInvalid}
        <p class="rte-error" id="rte-link-error" role="alert">{m.rte_link_invalid()}</p>
      {/if}
    </form>
  {:else if panel === 'alt'}
    <form class="rte-panel" onsubmit={insertImage}>
      <label class="rte-field">
        <span class="rte-label">{m.rte_alt_label()}</span>
        <input
          type="text"
          bind:value={imageAlt}
          maxlength="500"
          aria-describedby="rte-alt-help"
          use:focusNow
          onkeydown={(event) => event.key === 'Escape' && closePanel()}
        />
      </label>
      <div class="rte-actions">
        <button type="button" class="rte-text-btn" onclick={closePanel}>{m.common_cancel()}</button>
        <button type="submit" class="rte-text-btn primary">{m.rte_insert()}</button>
      </div>
      <p class="rte-help" id="rte-alt-help">{m.rte_alt_help()}</p>
    </form>
  {/if}

  <div class="rte-body" bind:this={element}></div>

  <p class="rte-stats" aria-live="off">
    <span>{m.rte_words({ count: stats.words })}</span>
    <span>{m.rte_characters({ count: stats.characters })}</span>
    {#if stats.minutes > 0}
      <span>{m.rte_reading({ count: stats.minutes })}</span>
    {/if}
  </p>
</div>

<MediaPicker open={pickingImage} {siteId} onpick={pickImage} onclose={() => (pickingImage = false)} />

<style>
  .rte {
    display: flex;
    flex-direction: column;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-bg-primary);
  }

  .rte:focus-within {
    border-color: var(--color-primary);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 8%, transparent);
  }

  .rte-toolbar {
    position: sticky;
    top: 0;
    z-index: 2;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px;
    padding: 8px;
    border-bottom: 1px solid var(--color-border);
    border-radius: var(--radius-lg) var(--radius-lg) 0 0;
    background: var(--color-bg-secondary);
  }

  .rte-select {
    height: 32px;
    padding: 0 8px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font-size: 13px;
  }

  .rte-btn {
    width: 30px;
    height: 32px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--color-text-secondary);
    cursor: pointer;
  }

  .rte-btn:hover:not(:disabled) {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .rte-btn.active {
    background: var(--color-primary);
    color: var(--color-on-primary);
  }

  .rte-btn:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .rte-btn:focus-visible,
  .rte-select:focus-visible,
  .rte-text-btn:focus-visible {
    outline: 2px solid var(--color-selection);
    outline-offset: 1px;
  }

  .rte-sep {
    width: 1px;
    height: 20px;
    margin: 0 3px;
    background: var(--color-border);
  }

  .rte-panel {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 8px 12px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--color-border);
    background: var(--color-bg-secondary);
  }

  .rte-field {
    flex: 1 1 260px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .rte-label {
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-secondary);
  }

  .rte-field input {
    height: 34px;
    padding: 0 10px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font-size: 14px;
  }

  .rte-field input:focus-visible {
    outline: 2px solid var(--color-selection);
    outline-offset: 1px;
  }

  .rte-field input[aria-invalid='true'] {
    border-color: var(--color-error);
  }

  .rte-actions {
    display: flex;
    gap: 6px;
  }

  .rte-text-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 34px;
    padding: 0 12px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .rte-text-btn.primary {
    border-color: var(--color-primary);
    background: var(--color-primary);
    color: var(--color-on-primary);
  }

  .rte-error,
  .rte-help {
    flex-basis: 100%;
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--color-text-muted);
  }

  .rte-error {
    color: var(--color-error);
  }

  .rte-body {
    min-height: 420px;
    cursor: text;
  }

  .rte-body :global(.rte-content) {
    min-height: 420px;
    padding: 20px 24px;
    outline: none;
    color: var(--color-text-primary);
    font-size: 16px;
    line-height: 1.7;
    word-break: break-word;
  }

  .rte-body :global(.rte-content > * + *) {
    margin-top: 0.9em;
  }

  .rte-body :global(.rte-content :where(h2, h3, h4)) {
    margin-top: 1.4em;
    font-weight: 700;
    line-height: 1.25;
  }

  .rte-body :global(.rte-content h2) {
    font-size: 1.5rem;
  }

  .rte-body :global(.rte-content h3) {
    font-size: 1.25rem;
  }

  .rte-body :global(.rte-content h4) {
    font-size: 1.05rem;
  }

  .rte-body :global(.rte-content :where(ul, ol)) {
    padding-left: 1.5em;
  }

  .rte-body :global(.rte-content ul) {
    list-style: disc;
  }

  .rte-body :global(.rte-content ol) {
    list-style: decimal;
  }

  .rte-body :global(.rte-content a) {
    color: var(--color-primary);
    text-decoration: underline;
    text-underline-offset: 0.15em;
  }

  .rte-body :global(.rte-content blockquote) {
    padding-left: 1em;
    border-left: 3px solid var(--color-border);
    color: var(--color-text-secondary);
    font-style: italic;
  }

  .rte-body :global(.rte-content code) {
    padding: 0.1em 0.35em;
    border-radius: 4px;
    background: var(--color-bg-tertiary);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.9em;
  }

  .rte-body :global(.rte-content pre) {
    padding: 14px 16px;
    overflow-x: auto;
    border-radius: var(--radius-md);
    background: var(--color-bg-tertiary);
    line-height: 1.6;
  }

  .rte-body :global(.rte-content pre code) {
    padding: 0;
    background: none;
  }

  .rte-body :global(.rte-content img) {
    display: block;
    max-width: 100%;
    height: auto;
    border-radius: var(--radius-md);
  }

  .rte-body :global(.rte-content img.ProseMirror-selectednode) {
    outline: 2px solid var(--color-selection);
    outline-offset: 2px;
  }

  .rte-body :global(.rte-content hr) {
    border: 0;
    border-top: 1px solid var(--color-border);
  }

  /* Texte d'invite de Tiptap, posé sur le premier paragraphe vide. */
  .rte-body :global(.rte-content p.is-editor-empty:first-child::before) {
    content: attr(data-placeholder);
    float: left;
    height: 0;
    color: var(--color-text-muted);
    pointer-events: none;
  }

  .rte-stats {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    margin: 0;
    padding: 8px 12px;
    border-top: 1px solid var(--color-border);
    color: var(--color-text-muted);
    font-size: 12px;
  }
</style>
