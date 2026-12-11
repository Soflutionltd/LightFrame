<!--
  LIGHTFRAME - Page Builder / Editor
  Main page builder interface
-->
<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { editor, history, ui } from '#lib/stores/index.js';
  import { sync, peersByBlock, holdsWithin, SyncConflict, SyncOffline } from '#lib/collab/sync.svelte.js';
  import { peerHex } from '#lib/collab/presence.js';
  import { m } from '#lib/paraglide/messages.js';
  import { widgetDefinitions, createBlockFromWidget } from '#lib/utils/widgets.js';
  import { instantiatePattern } from '#lib/utils/section-patterns.js';
  import { resolveSiteSettings } from '#lib/utils/site-settings.js';
  import { widgetName } from '#lib/utils/widget-labels.js';
  import { isComponentAvailable } from '#lib/extensions/index.js';
  import {
    Canvas,
    WidgetPanel,
    LayersPanel,
    PropertiesPanel,
    PageSettingsPanel,
    PageSwitcher,
    Toolbar,
    BuilderAIChat,
    PreviewFrame,
    HistoryPanel,
    PendingPanel,
    CommentsPanel,
    PresenceAvatars,
    PublishConfirm
  } from '#lib/components/builder/index.js';
  import { PresenceDock } from '#lib/components/app/index.js';
  import { Globe, Layout, Layers, Box, Link, Loader2, History, Upload, Settings, Eye, PenSquare, Plus, MessageSquare, ChevronRight } from '#lib/components/icons.js';
  import { findBlockById } from '#lib/stores/editor.svelte.js';
  import { roleAtLeast } from '#lib/utils/site-roles.js';
  import { trackUnsavedWork } from '#lib/utils/unsaved-work.svelte.js';
  import type { BlockAction, DropPosition, PeerMark } from '#lib/utils/preview-protocol.js';
  import type { WidgetDefinition, Block, Page, PageContent, PageStatus, PageSEO, TemplatePartArea } from '#lib/types/index.js';
  import type { EditorSwitchTarget } from '#lib/components/builder/PageSwitcher.svelte';
  import type { PageEditor } from '#lib/types/page.js';

  // Page data from server
  let { data } = $props();
  let partArea = $derived<TemplatePartArea | null>(data.partArea ?? null);
  let availableWidgets = $derived(widgetDefinitions.filter((widget) => isComponentAvailable(widget.name, data.extensions)));
  let partLabel = $derived(
    partArea === 'header'
      ? m.tp_area_header()
      : partArea === 'footer'
        ? m.tp_area_footer()
        : partArea === 'overlay'
          ? m.tp_area_overlay()
          : ''
  );
  let toolbarTitle = $derived(
    partArea
      ? editor.page?.title && editor.page.title !== partArea
        ? editor.page.title
        : partLabel
      : editor.page?.title || 'Page'
  );

  let viewSiteHref = $derived.by(() => {
    const activePage = editor.page ?? data.page;
    const isPublishedPage = !partArea && activePage?.status === 'published';
    if (data.framePath && isPublishedPage) return data.framePath;
    if (data.monoSite) return '/';
    const slug = data.site?.slug;
    if (!slug) return null;
    const base = `/sites/${encodeURIComponent(slug)}`;
    if (isPublishedPage && activePage && !activePage.is_homepage && activePage.slug && !activePage.slug.startsWith('_')) {
      const pagePath = activePage.slug
        .replace(/^\/+/, '')
        .split('/')
        .map(encodeURIComponent)
        .join('/');
      return pagePath ? `${base}/${pagePath}` : base;
    }
    return base;
  });

  let rightTab = $state<'page' | 'block' | 'history' | 'pending' | 'comments'>('page');
  let leftPanelMode = $state<'blocks' | 'patterns' | 'ai'>('blocks');
  let focusThreadId = $derived(page.url.searchParams.get('thread'));
  /** Change après une restauration, pour relire la liste des versions. */
  let historyKey = $state(0);
  let canRestore = $derived(data.siteRole !== null && roleAtLeast(data.siteRole, 'editor'));
  /** Aperçu réel (page publique dans un cadre) ou ancien canevas, gardé en secours. */
  let useFrame = $derived(Boolean(data.framePath));
  let isSharing = $state(false);
  let switchingPage = $state(false);
  let targetKey = $derived(`${data.partArea ?? 'page'}:${data.page?.id ?? 'demo'}`);
  let loadedTargetKey = $state<string | null>(null);

  /** Confirmation de publication : ouverte une fois le brouillon arrivé au serveur. */
  let publishOpen = $state(false);
  let publishEditors = $state<PageEditor[]>([]);
  let isResolving = $state(false);

  /** Blocs sélectionnés par les autres personnes, à entourer à leur couleur. */
  let peerMarks = $derived<PeerMark[]>(
    [...peersByBlock(sync.peers, editor.blocks)].map(([blockId, peer]) => ({
      blockId,
      name: peer.name,
      color: peerHex(peer)
    }))
  );
  /** Quelqu'un d'autre a la main sur le bloc sélectionné : ses réglages sont en lecture seule ici. */
  let lockHolder = $derived(sync.holderOf(editor.selectedBlockId));
  /** Quelqu'un a la main sur le bloc sélectionné ou sur un bloc qu'il contient : il ne se supprime pas d'ici. */
  let deleteBlockedBy = $derived(
    sync.mode === 'room' && editor.selectedBlockId ? holdsWithin(sync.peers, editor.blocks, editor.selectedBlockId) : null
  );

  /** Le serveur n'a pas encore tout le brouillon affiché. */
  let notOnServer = $derived(partArea ? editor.hasUnsavedChanges : sync.active ? sync.state !== 'saved' : editor.hasUnsavedChanges);
  let canPublish = $derived(partArea ? data.writable : !sync.active || sync.state === 'saved' || sync.state === 'saving');

  // Chaque changement de la page (saisie, Annuler, Rétablir) part vers le serveur.
  $effect(() => {
    const page = editor.page;
    if (page && !partArea) untrack(() => sync.observe(page));
  });

  $effect(() => {
    sync.setSelection(editor.selectedBlockId);
  });

  $effect(() => {
    const notice = sync.notice;
    if (!notice) return;
    untrack(() => {
      if (notice.kind === 'published') ui.info(m.collab_notice_published({ name: notice.by }));
      else if (notice.kind === 'save_failed') ui.warning(m.collab_notice_save_failed());
      else if (notice.kind === 'locked') ui.warning(m.collab_notice_locked({ name: notice.by }));
      else if (notice.kind === 'rejected') {
        ui.error(notice.reason === 'too_large' ? m.collab_notice_rejected_large() : m.collab_notice_rejected_invalid());
      } else if (notice.reason === 'session') ui.error(m.collab_notice_session());
      else if (notice.reason === 'forbidden') ui.error(m.collab_notice_forbidden());
      else ui.error(m.collab_notice_gone());
      if (notice.kind === 'published') historyKey++;
      sync.clearNotice();
    });
  });

  /** Message à afficher quand une action attend que le brouillon soit arrivé au serveur. */
  function syncFailure(err: unknown, fallback: string): string {
    if (err instanceof SyncOffline) return m.ed_err_offline();
    if (err instanceof SyncConflict) return m.ed_err_conflict_first();
    return err instanceof Error && err.message ? err.message : fallback;
  }

  let insertTargetLabel = $derived.by(() => {
    const selected = editor.selectedBlock;
    if (selected && editor.isContainer(selected)) {
      return m.ed_insert_inside({ block: widgetName(selected.component) });
    }
    if (selected) {
      return m.ed_insert_after({ block: widgetName(selected.component) });
    }
    return m.ed_insert_root();
  });

  function handleAIChatBlocks(blocks: Block[], touchedBlockId: string | null, editsCount: number) {
    history.save();
    editor.replaceBlocks(blocks, touchedBlockId);
    ui.success(m.aichat_edits_applied({ count: editsCount }));
  }

  // Demo page for development
  const demoPage: Page = {
    id: 'demo-page',
    site_id: 'demo-site',
    title: 'Home',
    slug: '/',
    content: {
      blocks: [
        {
          id: 'block-1',
          component: 'Hero',
          props: {
            title: 'Welcome to Lightframe',
            subtitle: 'Build beautiful websites without code. The modern page builder for everyone.',
            buttonText: 'Get Started Free',
            buttonLink: '#'
          },
          styles: {
            padding: '120px 40px',
            textAlign: 'center',
            backgroundColor: '#6366f1'
          }
        },
        {
          id: 'block-2',
          component: 'Section',
          props: {},
          styles: {
            padding: '80px 40px',
            backgroundColor: '#ffffff'
          },
          children: [
            {
              id: 'block-3',
              component: 'Container',
              props: { maxWidth: '800px' },
              styles: {},
              children: [
                {
                  id: 'block-4',
                  component: 'Heading',
                  props: {
                    text: 'Why Choose Lightframe?',
                    level: 'h2'
                  },
                  styles: {
                    textAlign: 'center',
                    color: '#1f2937',
                    marginBottom: '24px'
                  }
                },
                {
                  id: 'block-5',
                  component: 'Text',
                  props: {
                    content:
                      'Lightframe is the first page builder built 100% with Svelte. It generates clean, semantic HTML and CSS that scores 100 on PageSpeed.'
                  },
                  styles: {
                    textAlign: 'center',
                    color: '#4b5563',
                    fontSize: '18px',
                    lineHeight: '1.8'
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    seo: {
      title: 'Home - Lightframe',
      description: 'Build beautiful websites without code'
    },
    is_homepage: true,
    status: 'draft',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  /** Langue principale du site : les textes d'exemple d'un widget inséré y sont écrits. */
  let siteLanguage = $derived(resolveSiteSettings(data.site?.settings).language);

  // Insert widget at Gutenberg-style target (container / after selection / root)
  function handleAddWidget(widget: WidgetDefinition) {
    mobileSheet = null;
    const block = createBlockFromWidget(widget.id, siteLanguage);
    if (!block) return;
    history.save();
    editor.addBlock(block);
  }

  let reusableComponents = $state<Array<{ id: string; slug: string; name: string }>>([]);
  $effect(() => {
    reusableComponents = data.reusableComponents ?? [];
  });

  function handleAddPattern(patternId: string) {
    mobileSheet = null;
    const block = instantiatePattern(patternId);
    if (!block) return;
    history.save();
    editor.addBlock(block);
  }

  function handleAddReusable(component: { slug: string; name: string }) {
    mobileSheet = null;
    history.save();
    editor.addBlock({
      id: crypto.randomUUID(),
      component: 'SyncedPart',
      props: { componentSlug: component.slug, label: component.name },
      styles: {}
    });
  }

  async function handleSaveReusable(name: string) {
    const selected = editor.selectedBlock;
    if (!selected || !data.siteId) return;
    const res = await fetch(`/api/sites/${encodeURIComponent(data.siteId)}/components`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, blocks: [selected] })
    });
    if (!res.ok) return;
    const body = (await res.json()) as { item?: { id: string; slug: string; name: string } };
    if (body.item) {
      const saved = body.item;
      reusableComponents = [
        ...reusableComponents.filter((c) => c.id !== saved.id && c.slug !== saved.slug),
        saved
      ].sort((a, b) => a.name.localeCompare(b.name));
    }
  }

  function handleInsertBlock(block: Block, parentId: string | null, index: number) {
    history.save();
    editor.insertBlock(block, parentId, index);
  }

  function handleMoveBlockTo(blockId: string, parentId: string | null, index: number) {
    history.save();
    editor.moveBlockTo(blockId, parentId, index);
  }

  function handleFrameAction(action: BlockAction, id: string) {
    history.save();
    if (action === 'moveUp') editor.moveBlockUp(id);
    else if (action === 'moveDown') editor.moveBlockDown(id);
    else if (action === 'duplicate') editor.duplicateBlock(id);
    else editor.deleteBlock(id);
  }

  /** Dépôt dans le cadre : widget du panneau ou bloc déplacé, avant / après / dans la cible. */
  function handleFrameDrop(payload: string, targetId: string | null, position: DropPosition) {
    let dragged: { blockId?: string; id?: string };
    try {
      dragged = JSON.parse(payload);
    } catch {
      return;
    }

    let parentId: string | null = null;
    let index = editor.blocks.length;
    if (targetId && position === 'inside') {
      parentId = targetId;
      index = findBlockById(editor.blocks, targetId)?.children?.length ?? 0;
    } else if (targetId) {
      const loc = editor.getBlockLocation(targetId);
      if (!loc) return;
      parentId = loc.parentId;
      index = position === 'before' ? loc.index : loc.index + 1;
    }

    if (dragged.blockId) {
      if (dragged.blockId !== targetId) handleMoveBlockTo(dragged.blockId, parentId, index);
      return;
    }
    const block = dragged.id ? createBlockFromWidget(dragged.id, siteLanguage) : null;
    if (block) handleInsertBlock(block, parentId, index);
  }

  /** Lien signé vers les brouillons enregistrés, valable 7 jours, copié dans le presse-papiers. */
  async function handleSharePreview() {
    isSharing = true;
    try {
      const res = await fetch(`/api/sites/${data.siteId}/preview-link`, { method: 'POST' });
      const body = (await res.json().catch(() => null)) as { url?: string; message?: string } | null;
      if (!res.ok || !body?.url) throw new Error(body?.message ?? m.ed_preview_link_failed());
      await navigator.clipboard.writeText(body.url);
      ui.success(
        notOnServer
          ? m.ed_preview_link_copied_unsaved()
          : m.ed_preview_link_copied()
      );
    } catch (e) {
      ui.error(e instanceof Error ? e.message : m.ed_preview_link_failed());
    } finally {
      isSharing = false;
    }
  }

  function handleRequestInserter(parentId: string | null) {
    if (parentId) {
      editor.selectBlock(parentId);
      rightTab = 'block';
    }
    editor.setLeftTab('widgets');
    editor.leftPanelOpen = true;
  }

  // Select a block + jump to the Bloc tab (WordPress-like behaviour)
  function handleSelectBlock(id: string | null) {
    editor.selectBlock(id);
    // Dans l'onglet Commentaires, cliquer un bloc le désigne pour la remarque : l'onglet reste.
    if (id && rightTab !== 'comments') rightTab = 'block';
  }

  // Page-level settings (right panel "Page" tab)
  function handleUpdateTitle(title: string) {
    editor.updatePageTitle(title);
  }

  function handleUpdateSlug(slug: string) {
    editor.updatePageSlug(slug);
  }

  function handleUpdateStatus(status: PageStatus) {
    editor.updateStatus(status);
  }

  function handleUpdateHomepage(isHomepage: boolean) {
    editor.updateIsHomepage(isHomepage);
  }

  function handleUpdateSeo(seo: Partial<PageSEO>) {
    editor.updateSeo(seo);
  }

  // Handle prop updates
  function handleUpdateProps(props: Record<string, unknown>) {
    if (editor.selectedBlockId) {
      history.save();
      editor.updateBlockProps(editor.selectedBlockId, props);
    }
  }

  /**
   * Texte modifié sur place dans l'aperçu. L'état d'avant n'entre dans l'historique qu'à la
   * première frappe : une édition ouverte puis fermée sans changement n'y laisse rien, et
   * Ctrl+Z annule ensuite toute l'édition d'un coup.
   */
  let inlineTextUnsaved: string | null = null;
  function handleFrameText(
    event: { phase: 'start' | 'end'; id: string } | { phase: 'change'; id: string; props: Record<string, unknown> }
  ) {
    if (event.phase === 'change') {
      if (inlineTextUnsaved === event.id) {
        history.save();
        inlineTextUnsaved = null;
      }
      editor.updateBlockProps(event.id, event.props);
    } else inlineTextUnsaved = event.phase === 'start' ? event.id : null;
  }

  // Handle style updates
  function handleUpdateStyles(styles: Record<string, string>) {
    if (editor.selectedBlockId) {
      history.save();
      editor.updateBlockStyles(editor.selectedBlockId, styles);
    }
  }

  // Handle delete
  function handleDelete() {
    if (deleteBlockedBy) {
      ui.warning(m.collab_notice_locked({ name: deleteBlockedBy.name }));
      return;
    }
    if (editor.selectedBlockId) {
      history.save();
      editor.deleteBlock(editor.selectedBlockId);
    }
  }

  // Handle duplicate
  function handleDuplicate() {
    if (editor.selectedBlockId) {
      history.save();
      editor.duplicateBlock(editor.selectedBlockId);
    }
  }

  function handleMoveUp(id: string) {
    history.save();
    editor.moveBlockUp(id);
  }

  function handleMoveDown(id: string) {
    history.save();
    editor.moveBlockDown(id);
  }

  /** Enregistrement demandé : le brouillon, déjà enregistré en continu, entre aussi dans l'historique. */
  async function handleSave() {
    if (partArea && editor.page && data.writable) {
      editor.setSaving(true);
      try {
        const res = await fetch(`/api/sites/${data.siteId}/template-parts/${partArea}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ title: editor.page.title, content: editor.page.content })
        });
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        if (!res.ok) throw new Error(body?.message || m.ed_save_failed());
        editor.markSaved();
        ui.success(m.tp_saved());
      } catch (e) {
        ui.error(e instanceof Error ? e.message : m.ed_save_failed());
      } finally {
        editor.setSaving(false);
      }
      return;
    }
    if (!editor.page || !sync.active) {
      ui.error(m.ed_no_backend_save());
      return;
    }
    editor.setSaving(true);
    try {
      const kept = await sync.saveVersion();
      editor.markSaved();
      historyKey++;
      ui.success(kept ? m.ed_saved_version() : m.ed_saved_same());
    } catch (e) {
      ui.error(syncFailure(e, m.ed_save_failed()));
    } finally {
      editor.setSaving(false);
    }
  }

  /** Avant de publier : tout le monde est enregistré, puis la confirmation nomme les auteurs. */
  async function handlePublish() {
    if (partArea && editor.page && data.writable) {
      editor.setSaving(true);
      try {
        const res = await fetch(`/api/sites/${data.siteId}/template-parts/${partArea}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ title: editor.page.title, content: editor.page.content, publish: true })
        });
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        if (!res.ok) throw new Error(body?.message || m.ed_publish_failed());
        editor.page = { ...editor.page, status: 'published', published_content: editor.page.content };
        editor.markSaved();
        ui.success(m.tp_published());
      } catch (e) {
        ui.error(e instanceof Error ? e.message : m.ed_publish_failed());
      } finally {
        editor.setSaving(false);
      }
      return;
    }
    if (!editor.page || !sync.active) {
      ui.error(m.ed_no_backend_publish());
      return;
    }
    editor.setSaving(true);
    try {
      await sync.settle();
      const res = await fetch(`/api/pages/${editor.page.id}/editors`);
      const body = (await res.json().catch(() => null)) as { editors?: PageEditor[]; message?: string } | null;
      if (!res.ok) throw new Error(body?.message || m.ed_publish_failed());
      publishEditors = body?.editors ?? [];
      publishOpen = true;
    } catch (e) {
      ui.error(syncFailure(e, m.ed_publish_failed()));
    } finally {
      editor.setSaving(false);
    }
  }

  // Publish : le brouillon enregistré devient la version en ligne (+ versioning)
  async function confirmPublish(): Promise<boolean> {
    if (!editor.page) return false;
    editor.setSaving(true);
    try {
      await sync.settle();
      const res = await fetch(`/api/pages/${editor.page.id}/publish`, { method: 'POST' });
      const body = (await res.json().catch(() => ({}))) as { message?: string; page?: Page };
      if (!res.ok) throw new Error(body.message || m.ed_publish_failed());
      if (body.page && editor.page) {
        editor.page = { ...editor.page, status: 'published', published_content: body.page.published_content, publish_at: null };
      }
      editor.markSaved();
      historyKey++;
      publishOpen = false;
      ui.success(m.ed_published());
      return true;
    } catch (e) {
      ui.error(syncFailure(e, m.ed_publish_failed()));
      return false;
    } finally {
      editor.setSaving(false);
    }
  }

  /**
   * Sur téléphone, les panneaux deviennent des tiroirs ouverts depuis la barre du bas ; un seul à
   * la fois, la page reste en plein écran. Sans effet sur ordinateur.
   */
  let mobileSheet = $state<'widgets' | 'layers' | 'settings' | null>(null);
  function openSheet(sheet: 'widgets' | 'layers' | 'settings') {
    if (mobileSheet === sheet) {
      mobileSheet = null;
      return;
    }
    if (sheet === 'widgets' || sheet === 'layers') {
      editor.leftPanelOpen = true;
      editor.setLeftTab(sheet);
    } else {
      editor.rightPanelOpen = true;
      if (!editor.selectedBlock && rightTab === 'block') rightTab = 'page';
    }
    mobileSheet = sheet;
  }
  let selectedLabel = $derived(editor.selectedBlock ? widgetName(editor.selectedBlock.component) : '');

  /** Programme (ou, avec null, déprogramme) la mise en ligne du brouillon. */
  async function setSchedule(at: string | null) {
    if (!editor.page) return;
    editor.setSaving(true);
    try {
      if (at) await sync.settle();
      const res = await fetch(`/api/pages/${editor.page.id}/schedule`, {
        method: at ? 'PUT' : 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: at ? JSON.stringify({ at }) : undefined
      });
      const body = (await res.json().catch(() => ({}))) as { message?: string; publish_at?: string | null };
      if (!res.ok) throw new Error(body.message || m.ed_schedule_failed());
      if (editor.page) editor.page = { ...editor.page, publish_at: body.publish_at ?? null };
      publishOpen = false;
      ui.success(at ? m.ed_scheduled() : m.ed_unscheduled());
    } catch (e) {
      ui.error(syncFailure(e, m.ed_schedule_failed()));
    } finally {
      editor.setSaving(false);
    }
  }

  /** Après un refus d'enregistrement : garder l'une des deux versions, l'autre reste dans l'historique. */
  async function resolveConflict(keep: 'mine' | 'theirs') {
    isResolving = true;
    try {
      if (keep === 'mine') await sync.keepMine();
      else await sync.takeTheirs();
      historyKey++;
    } catch (e) {
      ui.error(syncFailure(e, m.ed_save_failed()));
    } finally {
      isResolving = false;
    }
  }

  /** Reprend une version enregistrée : le brouillon remplacé reste dans l'historique. */
  async function handleRestoreVersion(versionId: string) {
    if (!editor.page || !data.writable) return;
    editor.setSaving(true);
    try {
      await sync.settle();
      const res = await fetch(`/api/pages/${editor.page.id}/revert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ versionId })
      });
      const body = (await res.json().catch(() => ({}))) as { message?: string; page?: Page };
      if (!res.ok || !body.page) throw new Error(body.message || m.ed_restore_failed());
      // À plusieurs, le contenu repris arrive par la salle, comme pour tout le monde.
      if (sync.mode !== 'room') {
        history.save();
        editor.loadPage(body.page);
      }
      sync.adopt(body.page);
      historyKey++;
      ui.success(m.ed_restored());
    } catch (e) {
      ui.error(syncFailure(e, m.ed_restore_failed()));
    } finally {
      editor.setSaving(false);
    }
  }

  /** Revient au contenu en ligne, sans rien enregistrer : Annuler reste possible. */
  function handleRestoreLive(content: PageContent) {
    history.save();
    editor.replaceContent(content);
    ui.info(m.ed_live_taken());
  }

  // Keyboard shortcuts
  function handleKeydown(e: KeyboardEvent) {
    const isCmd = e.metaKey || e.ctrlKey;

    // Undo: Cmd+Z
    if (isCmd && e.key === 'z' && !e.shiftKey) {
      e.preventDefault();
      history.undo();
    }

    // Redo: Cmd+Shift+Z
    if (isCmd && e.key === 'z' && e.shiftKey) {
      e.preventDefault();
      history.redo();
    }

    // Save: Cmd+S
    if (isCmd && e.key === 's') {
      e.preventDefault();
      handleSave();
    }

    // Toggle right properties panel: Cmd+. / Ctrl+.
    if (isCmd && e.key === '.' && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      editor.toggleRightPanel();
    }

    // Copy: Cmd+C
    if (isCmd && e.key === 'c' && editor.selectedBlockId) {
      e.preventDefault();
      editor.copyBlock(editor.selectedBlockId);
      ui.info(m.ed_block_copied());
    }

    // Paste: Cmd+V
    if (isCmd && e.key === 'v' && editor.clipboard) {
      e.preventDefault();
      history.save();
      editor.pasteBlock();
    }

    // Duplicate: Cmd+D
    if (isCmd && e.key === 'd' && editor.selectedBlockId) {
      e.preventDefault();
      handleDuplicate();
    }

    // Delete: Backspace or Delete
    if ((e.key === 'Backspace' || e.key === 'Delete') && editor.selectedBlockId) {
      const isInputFocused = 
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement ||
        document.activeElement?.getAttribute('contenteditable') === 'true';
      
      if (!isInputFocused) {
        e.preventDefault();
        handleDelete();
      }
    }

    // Escape: Deselect
    if (e.key === 'Escape') {
      editor.clearSelection();
    }

    // Preview: Cmd+P
    if (isCmd && e.key === 'p') {
      e.preventDefault();
      editor.togglePreview();
    }
  }

  async function handleSwitchTarget(target: EditorSwitchTarget) {
    if (switchingPage) return;
    if (target.kind === 'page' && !partArea && data.page?.id === target.id) return;
    if (target.kind === 'part' && partArea === target.area) return;

    switchingPage = true;
    try {
      if (!partArea && sync.active) {
        try {
          await sync.settle();
        } catch (err) {
          ui.error(syncFailure(err, m.ed_save_failed()));
          return;
        }
      } else if (partArea && editor.hasUnsavedChanges && data.writable) {
        await handleSave();
        if (editor.hasUnsavedChanges) return;
      }

      const editorBase = data.monoSite ? '/admin/editor' : `/app/sites/${data.siteId}/editor`;
      const href =
        target.kind === 'page'
          ? `${editorBase}?page=${encodeURIComponent(target.id)}`
          : `${editorBase}?part=${encodeURIComponent(target.area)}`;
      await goto(href);
    } finally {
      switchingPage = false;
    }
  }

  $effect(() => {
    const key = targetKey;
    if (loadedTargetKey === null || loadedTargetKey === key) return;
    untrack(() => {
      sync.stop();
      editor.loadPage(data?.page || demoPage);
      history.initialize();
      rightTab = focusThreadId && data.writable && !data.partArea ? 'comments' : 'page';
      historyKey++;
      if (data.page && data.writable && !data.partArea) sync.start(data.page, { room: data.collab });
      loadedTargetKey = key;
    });
  });

  onMount(() => {
    editor.restorePanelPreferences();
    // Load demo page
    editor.loadPage(data?.page || demoPage);
    history.initialize();
    // Sur téléphone, la page s'affiche à la largeur d'un téléphone : lisible, et c'est ce que verront les visiteurs.
    if (window.matchMedia('(max-width: 767px)').matches) editor.setDevice('mobile');
    
    if (data.page && data.writable && !data.partArea) sync.start(data.page, { room: data.collab });
    if (focusThreadId && data.writable && !data.partArea) {
      rightTab = 'comments';
      editor.setRightPanelOpen(true);
    }
    loadedTargetKey = targetKey;

    // Travail pas encore arrivé au serveur : fermer l'onglet demande confirmation, et le
    // rechargement vers une nouvelle version attend la fin de l'enregistrement.
    const stopTracking = trackUnsavedWork(() => sync.hasUnsentWork);

    // Add keyboard listeners
    window.addEventListener('keydown', handleKeydown);
    document.body.classList.add('editor-mode');

    return () => {
      window.removeEventListener('keydown', handleKeydown);
      stopTracking();
      document.body.classList.remove('editor-mode');
      sync.stop();
      editor.reset();
      history.clear();
    };
  });
</script>

<svelte:head>
  <title>{m.ed_doc_title({ title: editor.page?.title || m.common_untitled() })}</title>
</svelte:head>

<div class="editor-layout">
  <!-- Toolbar -->
  <Toolbar
    siteName={data.site?.name || m.ed_default_site()}
    pageTitle={toolbarTitle}
    backHref={partArea
      ? data.monoSite
        ? '/admin/appearance'
        : `/app/sites/${data.site?.id ?? ''}/appearance`
      : data.monoSite
        ? '/admin'
        : `/app/sites/${data.site?.id ?? ''}`}
    viewSiteHref={viewSiteHref}
    leftPanelOpen={editor.leftPanelOpen}
    rightPanelOpen={editor.rightPanelOpen}
    ontoggleLeft={() => editor.toggleLeftPanel()}
    ontoggleRight={() => editor.toggleRightPanel()}
    isSaving={editor.isSaving}
    hasUnsavedChanges={editor.hasUnsavedChanges}
    saveState={!partArea && sync.active ? sync.state : null}
    canSave={partArea ? data.writable : sync.active}
    {canPublish}
    device={editor.device}
    isPreviewing={editor.isPreviewing}
    canUndo={history.canUndo}
    canRedo={history.canRedo}
    onsave={handleSave}
    onundo={() => history.undo()}
    onredo={() => history.redo()}
    ondeviceChange={(device) => editor.setDevice(device)}
    onpreview={() => editor.togglePreview()}
    onpublish={handlePublish}
    onsettings={() => {
      editor.rightPanelOpen = true;
      rightTab = 'page';
    }}
  >
    {#snippet pageSwitcher()}
      {#if data.writable && data.sitePages.length > 0}
        <PageSwitcher
          currentLabel={toolbarTitle}
          currentPageId={data.page?.id ?? null}
          currentPartArea={partArea}
          pages={data.sitePages}
          menus={data.siteMenus}
          switching={switchingPage}
          onselect={handleSwitchTarget}
        />
      {:else}
        <span class="page-name">{toolbarTitle}</span>
      {/if}
    {/snippet}
    {#snippet presence()}
      <PresenceAvatars
        peers={sync.peers}
        blockName={(id) => {
          const component = findBlockById(editor.blocks, id)?.component;
          return component ? widgetName(component) : null;
        }}
        onlocate={(id) => handleSelectBlock(id)}
      />
      {#if data.site?.id}
        <PresenceDock
          siteId={data.site.id}
          basePath={data.monoSite ? '/admin' : `/app/sites/${data.site.id}`}
          siteRole={data.siteRole}
          linkedPaths={data.linkedScreens.map((screen) => screen.path)}
          placement="toolbar"
        />
      {/if}
    {/snippet}
  </Toolbar>

  {#if sync.conflict}
    <div class="sync-banner conflict" role="alert">
      <div class="sync-text">
        <strong>{m.ed_conflict_title()}</strong>
        <span>{m.ed_conflict_body()}</span>
      </div>
      <div class="sync-actions">
        <button type="button" onclick={() => resolveConflict('theirs')} disabled={isResolving}>
          {m.ed_conflict_take_theirs()}
        </button>
        <button type="button" class="primary" onclick={() => resolveConflict('mine')} disabled={isResolving}>
          {m.ed_conflict_keep_mine()}
        </button>
      </div>
    </div>
  {:else if sync.active && sync.state === 'offline'}
    <div class="sync-banner" role="status">
      <div class="sync-text">
        <strong>{m.ed_state_offline()}</strong>
        <span>{m.ed_offline_help()}</span>
      </div>
    </div>
  {/if}

  <div class="editor-main">
    {#if editor.leftPanelOpen && !editor.isPreviewing}
      <div
        class="editor-left"
        class:ai-wide={editor.leftTab === 'widgets' && leftPanelMode === 'ai'}
        class:sheet-open={mobileSheet === 'widgets' || mobileSheet === 'layers'}
      >
        <div class="left-tabs">
          <button
            type="button"
            class="left-tab"
            class:active={editor.leftTab === 'widgets'}
            onclick={() => editor.setLeftTab('widgets')}
          >
            <Box size={14} /> {m.ed_widgets()}
          </button>
          <button
            type="button"
            class="left-tab"
            class:active={editor.leftTab === 'layers'}
            onclick={() => editor.setLeftTab('layers')}
          >
            <Layers size={14} /> {m.ed_layers()}
          </button>
        </div>
        {#if editor.leftTab === 'widgets'}
          <WidgetPanel
            widgets={availableWidgets}
            insertTargetLabel={insertTargetLabel}
            {reusableComponents}
            bind:panelMode={leftPanelMode}
            onaddWidget={handleAddWidget}
            onaddPattern={handleAddPattern}
            onaddReusable={handleAddReusable}
          >
            {#snippet aiPanel()}
              {#if editor.page}
                <BuilderAIChat
                  siteId={data.siteId}
                  pageId={editor.page.id}
                  pageTitle={editor.page.title}
                  pageSlug={editor.page.slug}
                  blocks={editor.blocks}
                  extensions={data.extensions}
                  selectedBlockId={editor.selectedBlockId}
                  canUndo={history.canUndo}
                  onapplyBlocks={handleAIChatBlocks}
                  onundo={() => history.undo()}
                />
              {/if}
            {/snippet}
          </WidgetPanel>
        {:else}
          <LayersPanel
            blocks={editor.blocks}
            selectedBlockId={editor.selectedBlockId}
            onselect={(id) => handleSelectBlock(id)}
            ondelete={(id) => {
              history.save();
              editor.deleteBlock(id);
            }}
            onmoveUp={handleMoveUp}
            onmoveDown={handleMoveDown}
          />
        {/if}
      </div>
    {/if}

    <!-- Canvas (Center) -->
    <div class="canvas-wrapper">
      {#if data.framePath}
        <div class="canvas-bar">
          <button type="button" class="share-btn" onclick={handleSharePreview} disabled={isSharing}>
            {#if isSharing}
              <Loader2 size={14} class="spin" />
            {:else}
              <Link size={14} />
            {/if}
            {m.ed_share_preview()}
          </button>
        </div>
      {/if}

      <div class="canvas-stage">
        {#if useFrame && data.framePath}
          {#key targetKey}
            <PreviewFrame
              path={data.framePath}
              blocks={editor.blocks}
              selectedBlockId={editor.selectedBlockId}
              hoveredBlockId={editor.hoveredBlockId}
              {peerMarks}
              device={editor.device}
              isPreviewing={editor.isPreviewing}
              onselectBlock={(id) => handleSelectBlock(id)}
              onhoverBlock={(id) => editor.hoverBlock(id)}
              onaction={handleFrameAction}
              ondrop={handleFrameDrop}
              ontext={handleFrameText}
            />
          {/key}
        {:else}
          <Canvas
            lang={siteLanguage}
            extensions={data.extensions}
            blocks={editor.blocks}
            selectedBlockId={editor.selectedBlockId}
            hoveredBlockId={editor.hoveredBlockId}
            {peerMarks}
            device={editor.device}
            isPreviewing={editor.isPreviewing}
            canMoveUp={(id) => editor.canMoveUp(id)}
            canMoveDown={(id) => editor.canMoveDown(id)}
            onselectBlock={(id) => handleSelectBlock(id)}
            onhoverBlock={(id) => editor.hoverBlock(id)}
            ondeleteBlock={(id) => {
              history.save();
              editor.deleteBlock(id);
            }}
            onduplicateBlock={(id) => {
              history.save();
              editor.duplicateBlock(id);
            }}
            onmoveUp={handleMoveUp}
            onmoveDown={handleMoveDown}
            onmoveBlockTo={handleMoveBlockTo}
            oninsertBlock={handleInsertBlock}
            onrequestInserter={handleRequestInserter}
          />
        {/if}
      </div>
    </div>

    <!-- Right Panel: Page | Bloc (WordPress-like) -->
    {#if editor.rightPanelOpen && !editor.isPreviewing}
      <aside class="editor-right" class:sheet-open={mobileSheet === 'settings'}>
        <div class="right-tabs">
          <button
            type="button"
            class="right-tab"
            class:active={rightTab === 'page'}
            onclick={() => (rightTab = 'page')}
          >
            <Globe size={14} /> {m.ed_tab_page()}
          </button>
          <button
            type="button"
            class="right-tab"
            class:active={rightTab === 'block'}
            onclick={() => (rightTab = 'block')}
          >
            <Layout size={14} /> {m.ed_tab_block()}
          </button>
          {#if data.writable && editor.page && data.page}
            <button
              type="button"
              class="right-tab right-tab-icon"
              class:active={rightTab === 'history'}
              onclick={() => (rightTab = 'history')}
              title={m.ed_tab_history()}
              aria-label={m.ed_tab_history()}
            >
              <History size={16} />
            </button>
            <button
              type="button"
              class="right-tab right-tab-icon"
              class:active={rightTab === 'pending'}
              onclick={() => (rightTab = 'pending')}
              title={m.ed_tab_pending()}
              aria-label={m.ed_tab_pending()}
            >
              <Upload size={16} />
            </button>
            <button
              type="button"
              class="right-tab right-tab-icon"
              class:active={rightTab === 'comments'}
              onclick={() => (rightTab = 'comments')}
              title={m.ed_tab_comments()}
              aria-label={m.ed_tab_comments()}
            >
              <MessageSquare size={16} />
            </button>
          {/if}
          <button
            type="button"
            class="right-tab right-tab-icon right-tab-collapse"
            onclick={() => editor.setRightPanelOpen(false)}
            title={m.ed_hide_right_panel()}
            aria-label={m.ed_hide_right_panel()}
          >
            <ChevronRight size={15} />
          </button>
        </div>

        {#if rightTab === 'history' && editor.page}
          {#key historyKey}
            <HistoryPanel
              pageId={editor.page.id}
              currentBlocks={editor.blocks}
              publishedContent={editor.page.published_content ?? null}
              {canRestore}
              onrestoreVersion={handleRestoreVersion}
              onrestoreLive={handleRestoreLive}
            />
          {/key}
        {:else if rightTab === 'pending' && editor.page}
          <PendingPanel
            siteId={editor.page.site_id}
            currentPageId={editor.page.id}
            canPublish={canRestore}
            settle={() => sync.settle()}
            onpublishCurrent={confirmPublish}
          />
        {:else if rightTab === 'comments' && editor.page}
          <!-- Une autre page repart d'un panneau neuf : ni fils ni brouillon de la précédente. -->
          {#key editor.page.id}
            <CommentsPanel
              pageId={editor.page.id}
              blocks={editor.blocks}
              selectedBlockId={editor.selectedBlockId}
              canDelete={canRestore}
              version={sync.commentsVersion}
              {focusThreadId}
              onselectBlock={(id) => editor.selectBlock(id)}
            />
          {/key}
        {:else if rightTab === 'page' && editor.page}
          <PageSettingsPanel
            page={editor.page}
            onupdateTitle={handleUpdateTitle}
            onupdateSlug={handleUpdateSlug}
            onupdateStatus={handleUpdateStatus}
            onupdateHomepage={handleUpdateHomepage}
            onupdateSeo={handleUpdateSeo}
            site={data.site}
            checkPath={data.framePath}
            parent={data.parent}
            revision={(sync.lastSavedAt ?? editor.lastSavedAt)?.getTime() ?? 0}
            unsaved={notOnServer}
          />
        {:else if editor.selectedBlock}
          <PropertiesPanel
            block={editor.selectedBlock}
            siteId={data.siteId}
            sitePages={data.sitePages}
            globalStyles={data.site?.global_styles}
            activeDevice={editor.device}
            onDeviceChange={(device) => editor.setDevice(device)}
            lockedBy={lockHolder?.name ?? null}
            deleteLocked={Boolean(deleteBlockedBy)}
            ontakeover={() => editor.selectedBlockId && sync.takeOver(editor.selectedBlockId)}
            onupdateProps={handleUpdateProps}
            onupdateStyles={handleUpdateStyles}
            onupdateBlock={(updates) => {
              if (editor.selectedBlockId) {
                history.save();
                editor.updateBlock(editor.selectedBlockId, updates);
              }
            }}
            onsaveReusable={data.writable ? handleSaveReusable : undefined}
            ondelete={handleDelete}
            onduplicate={handleDuplicate}
          />
        {:else}
          <div class="right-empty">
            <Layout size={22} />
            <p>{m.ed_select_hint()}</p>
          </div>
        {/if}
      </aside>
    {/if}
  </div>

  {#if mobileSheet}
    <button type="button" class="sheet-backdrop" aria-label={m.common_close()} onclick={() => (mobileSheet = null)}></button>
  {/if}

  <!-- Téléphone : barre d'outils du bas (masquée sur ordinateur). -->
  <nav class="mobile-bar" aria-label={m.ed_mobile_tools()}>
    {#if editor.isPreviewing}
      <button type="button" class="mobile-tool" onclick={() => editor.togglePreview()}>
        <PenSquare size={18} /><span>{m.ed_mobile_back_to_edit()}</span>
      </button>
    {:else}
      <button type="button" class="mobile-tool" class:active={mobileSheet === 'widgets'} aria-pressed={mobileSheet === 'widgets'} onclick={() => openSheet('widgets')}>
        <Plus size={18} /><span>{m.ed_mobile_add()}</span>
      </button>
      <button type="button" class="mobile-tool" class:active={mobileSheet === 'layers'} aria-pressed={mobileSheet === 'layers'} onclick={() => openSheet('layers')}>
        <Layers size={18} /><span>{m.ed_layers()}</span>
      </button>
      <button type="button" class="mobile-tool" class:active={mobileSheet === 'settings'} aria-pressed={mobileSheet === 'settings'} onclick={() => openSheet('settings')}>
        <Settings size={18} /><span class="mobile-tool-label">{selectedLabel || m.ed_mobile_settings()}</span>
      </button>
      <button type="button" class="mobile-tool" onclick={() => ((mobileSheet = null), editor.togglePreview())}>
        <Eye size={18} /><span>{m.ed_mobile_preview()}</span>
      </button>
    {/if}
  </nav>
</div>

<PublishConfirm
  open={publishOpen}
  editors={publishEditors}
  busy={editor.isSaving}
  scheduledAt={editor.page?.publish_at ?? null}
  onconfirm={confirmPublish}
  onschedule={(at) => setSchedule(at)}
  onunschedule={() => setSchedule(null)}
  oncancel={() => (publishOpen = false)}
/>

<style>
  .sync-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 10px 16px;
    background: var(--color-warning-bg);
    border-bottom: 1px solid var(--panel-border);
    color: var(--color-text-primary);
    font-size: 13px;
  }

  .sync-banner.conflict {
    background: var(--color-error-bg);
  }

  .sync-text {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    min-width: 0;
  }

  .sync-text span {
    color: var(--color-text-secondary);
  }

  .sync-actions {
    display: flex;
    flex-shrink: 0;
    gap: 8px;
  }

  .sync-actions button {
    min-height: 32px;
    padding: 6px 12px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .sync-actions button.primary {
    border-color: var(--color-primary);
    background: var(--color-primary);
    color: var(--color-on-primary);
  }

  .sync-actions button:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .editor-layout {
    height: 100vh;
    display: flex;
    flex-direction: column;
    background: var(--color-bg-primary);
    overflow: hidden;
  }

  .editor-main {
    flex: 1;
    display: flex;
    overflow: hidden;
  }

  .editor-left {
    width: 280px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    background: var(--panel-bg);
    backdrop-filter: blur(var(--glass-blur));
    border-right: 1px solid var(--panel-border);
    overflow: hidden;
    transition: width 180ms ease;
  }

  .editor-left.ai-wide {
    width: 360px;
  }

  .left-tabs {
    display: flex;
    flex-shrink: 0;
    padding: 0 10px;
    border-bottom: 1px solid var(--color-border);
  }

  .left-tab {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1;
    justify-content: center;
    padding: 12px 10px;
    background: none;
    border: none;
    border-bottom: 2px solid transparent;
    color: var(--color-text-muted);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .left-tab:hover {
    color: var(--color-text-secondary);
  }

  .left-tab.active {
    color: var(--color-primary);
    border-bottom-color: var(--color-primary);
  }

  .editor-left :global(.widget-panel),
  .editor-left :global(.layers-panel) {
    width: 100%;
    border-right: none;
    flex: 1;
    min-height: 0;
  }

  .canvas-wrapper {
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .canvas-stage {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .canvas-stage > :global(*) {
    flex: 1;
    min-height: 0;
  }

  .canvas-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 12px;
    padding: 10px 16px;
    background: var(--color-bg-secondary);
    border-bottom: 1px solid var(--color-border);
  }

  .share-btn {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 8px 14px;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: 12px;
    color: var(--color-text-secondary);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .share-btn:hover:not(:disabled) {
    border-color: var(--color-border-hover);
    color: var(--color-text-primary);
    transform: translateY(-1px);
  }

  .share-btn:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .share-btn :global(.spin) {
    animation: share-spin 0.9s linear infinite;
  }

  @keyframes share-spin {
    to {
      transform: rotate(360deg);
    }
  }

  .editor-right {
    width: 320px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    background: var(--panel-bg);
    backdrop-filter: blur(var(--glass-blur));
    border-left: 1px solid var(--panel-border);
    overflow: hidden;
  }

  .right-tabs {
    display: flex;
    flex-shrink: 0;
    padding: 0 12px;
    border-bottom: 1px solid var(--color-border);
  }

  .right-tab {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1;
    justify-content: center;
    padding: 13px 12px;
    background: none;
    border: none;
    border-bottom: 2px solid transparent;
    color: var(--color-text-muted);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .right-tab:hover {
    color: var(--color-text-secondary);
  }

  /* Onglets réduits à leur icône : cinq libellés ne tiennent pas dans la largeur du panneau, dans aucune langue. */
  .right-tab-icon {
    flex: 0 0 auto;
    padding: 13px 12px;
  }

  .right-tab-collapse {
    border-left: 1px solid var(--color-border-light);
    color: var(--color-text-muted);
  }

  .right-tab-collapse:hover {
    color: var(--color-text-primary);
  }

  .right-tab.active {
    color: var(--color-primary);
    border-bottom-color: var(--color-primary);
  }

  .right-empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    padding: 40px 24px;
    text-align: center;
    color: var(--color-text-muted);
  }

  .right-empty p {
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
  }

  .mobile-bar,
  .sheet-backdrop {
    display: none;
  }

  /* Téléphone : la page en plein écran, les panneaux en tiroirs, les outils en bas. */
  @media (max-width: 767px) {
    .editor-layout {
      height: 100dvh;
    }

    .editor-main {
      padding-bottom: calc(60px + env(safe-area-inset-bottom));
    }

    .editor-left,
    .editor-right {
      position: fixed;
      left: 0;
      right: 0;
      bottom: calc(60px + env(safe-area-inset-bottom));
      z-index: 90;
      width: auto;
      height: min(72dvh, 640px);
      border: 1px solid var(--color-border-hover);
      border-bottom: 0;
      border-radius: 18px 18px 0 0;
      background: var(--color-bg-solid, #ffffff);
      box-shadow: 0 -12px 40px rgba(0, 0, 0, 0.18);
      transform: translateY(calc(100% + 80px));
      visibility: hidden;
      transition:
        transform 260ms cubic-bezier(0.32, 0.72, 0, 1),
        visibility 0s linear 260ms;
    }

    .editor-left.sheet-open,
    .editor-right.sheet-open {
      transform: none;
      visibility: visible;
      transition: transform 260ms cubic-bezier(0.32, 0.72, 0, 1);
    }

    .sheet-backdrop {
      display: block;
      position: fixed;
      inset: 0;
      z-index: 85;
      border: 0;
      background: rgba(10, 12, 16, 0.28);
    }

    .mobile-bar {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 95;
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      height: calc(60px + env(safe-area-inset-bottom));
      padding-bottom: env(safe-area-inset-bottom);
      border-top: 1px solid var(--color-border-hover);
      background: var(--color-bg-solid, #ffffff);
    }

    .mobile-bar:has(.mobile-tool:only-child) {
      grid-template-columns: 1fr;
    }

    .mobile-tool {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 3px;
      min-width: 0;
      padding: 6px 4px;
      border: 0;
      background: none;
      color: var(--color-text-secondary);
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
      touch-action: manipulation;
    }

    .mobile-tool.active {
      color: var(--color-primary);
    }

    .mobile-tool-label {
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  @media (max-width: 767px) and (prefers-reduced-motion: reduce) {
    .editor-left,
    .editor-right,
    .editor-left.sheet-open,
    .editor-right.sheet-open {
      transition: none;
    }
  }
</style>
