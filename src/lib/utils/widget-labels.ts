/**
 * LIGHTFRAME - Libellés d'affichage du catalogue de widgets
 *
 * Le nom d'un widget (`Heading`, `BlogList`) est aussi son identifiant : il est
 * enregistré dans les pages et sert à la génération par IA. Il ne se traduit donc
 * pas. Ce module donne, à côté, le texte montré dans l'éditeur, dans la langue du
 * compte. Un widget, une propriété ou une option sans traduction (extension)
 * garde le texte de sa définition.
 */
import { m } from '#lib/paraglide/messages.js';
import type { PropOption, PropSchema, WidgetDefinition } from '#lib/types/index.js';

type Label = () => string;

const NAMES: Record<string, Label> = {
	section: m.w_section,
	container: m.w_container,
	spacer: m.w_spacer,
	divider: m.w_divider,
	heading: m.w_heading,
	text: m.w_text,
	button: m.w_button,
	image: m.w_image,
	hero: m.w_hero,
	bloglist: m.w_bloglist,
	sitesearch: m.w_sitesearch,
	blogpost: m.w_blogpost,
	collectiongrid: m.w_collectiongrid,
	grid: m.w_grid,
	gallery: m.w_gallery,
	artworkgrid: m.w_artworkgrid,
	artistindex: m.w_artistindex,
	marquee: m.w_marquee,
	exhibitiontimeline: m.w_exhibitiontimeline,
	presswall: m.w_presswall,
	figures: m.w_figures,
	splitfeature: m.w_splitfeature,
	inquiryform: m.w_inquiryform,
	heropremium: m.w_heropremium,
	catalogueartist: m.w_catalogueartist,
	catalogueartwork: m.w_catalogueartwork
};

const DESCRIPTIONS: Record<string, Label> = {
	section: m.wd_section,
	container: m.wd_container,
	spacer: m.wd_spacer,
	divider: m.wd_divider,
	heading: m.wd_heading,
	text: m.wd_text,
	button: m.wd_button,
	image: m.wd_image,
	hero: m.wd_hero,
	bloglist: m.wd_bloglist,
	sitesearch: m.wd_sitesearch,
	blogpost: m.wd_blogpost,
	collectiongrid: m.wd_collectiongrid,
	grid: m.wd_grid,
	gallery: m.wd_gallery,
	artworkgrid: m.wd_artworkgrid,
	artistindex: m.wd_artistindex,
	marquee: m.wd_marquee,
	exhibitiontimeline: m.wd_exhibitiontimeline,
	presswall: m.wd_presswall,
	figures: m.wd_figures,
	splitfeature: m.wd_splitfeature,
	inquiryform: m.wd_inquiryform,
	heropremium: m.wd_heropremium,
	catalogueartist: m.wd_catalogueartist,
	catalogueartwork: m.wd_catalogueartwork
};

/** Libellé d'une propriété quand il est le même dans tous les widgets qui la portent. */
const SHARED_PROPS: Record<string, Label> = {
	title: m.common_title,
	subtitle: m.wp_subtitle,
	columns: m.wp_columns,
	gap: m.wp_gap,
	backgroundImage: m.wp_background_image,
	ctaText: m.wp_button_text,
	ctaLink: m.wp_button_link,
	buttonText: m.wp_button_text,
	buttonLink: m.wp_button_link,
	image: m.wp_image,
	layout: m.wp_layout
};

/** Libellés propres à un widget, sous la forme `widget.propriété`. */
const WIDGET_PROPS: Record<string, Label> = {
	'container.maxWidth': m.wp_max_width,
	'spacer.height': m.wp_height,
	'heading.text': m.wp_text,
	'heading.level': m.wp_level,
	'text.content': m.common_content,
	'button.text': m.wp_text,
	'button.link': m.wp_link,
	'image.link': m.wp_link,
	'button.variant': m.wp_variant,
	'button.size': m.wp_size,
	'image.src': m.wp_image_url,
	'image.alt': m.wp_alt,
	'bloglist.count': m.wp_post_count,
	'bloglist.showExcerpt': m.wp_show_excerpt,
	'bloglist.showImage': m.wp_show_image,
	'sitesearch.placeholder': m.wp_search_placeholder,
	'blogpost.content': m.common_content,
	'blogpost.author': m.wp_author,
	'blogpost.date': m.common_date,
	'blogpost.featuredImage': m.wp_featured_image,
	'blogpost.category': m.common_category,
	'collectiongrid.collectionSlug': m.wp_collection_slug,
	'collectiongrid.limit': m.wp_limit,
	'collectiongrid.items': m.wp_items_json,
	'gallery.images': m.wp_images_json,
	'artworkgrid.artist': m.wp_artist_filter,
	'artworkgrid.selection': m.wp_selection,
	'artworkgrid.limit': m.wp_limit,
	'artworkgrid.moreText': m.wp_more_text,
	'artworkgrid.moreLink': m.wp_more_link,
	'artistindex.items': m.wp_artists_json,
	'marquee.items': m.wp_marquee_items,
	'marquee.variant': m.wp_type,
	'marquee.speed': m.wp_speed,
	'marquee.direction': m.wp_direction,
	'exhibitiontimeline.intro': m.wp_intro,
	'exhibitiontimeline.items': m.wp_exhibitions_json,
	'presswall.columns': m.wp_columns_wide,
	'presswall.items': m.wp_press_json,
	'figures.items': m.wp_figures_json,
	'splitfeature.label': m.wp_eyebrow,
	'splitfeature.content': m.wp_text,
	'splitfeature.imageAlt': m.wp_alt,
	'splitfeature.caption': m.wp_caption,
	'splitfeature.imagePosition': m.wp_image_position,
	'inquiryform.description': m.wp_intro,
	'inquiryform.submitLabel': m.wp_submit_label,
	'inquiryform.successMessage': m.wp_success_message,
	'inquiryform.messagePlaceholder': m.wp_message_placeholder,
	'inquiryform.showPhone': m.wp_show_phone,
	'inquiryform.consentText': m.wp_consent,
	'inquiryform.subjectType': m.wp_subject_type,
	'inquiryform.subjectLabel': m.wp_subject_label,
	'hero.overlayOpacity': m.wp_overlay_opacity,
	'hero.overlayCss': m.wp_overlay_css,
	'hero.showOverlay': m.wp_show_overlay_on_photo,
	'heropremium.label': m.wp_eyebrow,
	'heropremium.title': m.wp_title_multiline,
	'heropremium.align': m.wp_alignment,
	'heropremium.overlayGradient': m.wp_overlay_gradient_css,
	'heropremium.showOverlay': m.wp_show_overlay_on_photo,
	'catalogueartist.index': m.wp_roman_index,
	'catalogueartist.name': m.common_name,
	'catalogueartist.origin': m.wp_origin,
	'catalogueartist.bio': m.wp_bio,
	'catalogueartwork.year': m.wp_year,
	'catalogueartwork.technique': m.wp_technique,
	'catalogueartwork.support': m.wp_support,
	'catalogueartwork.dimensions': m.wp_dimensions,
	'catalogueartwork.price': m.wp_price,
	'catalogueartwork.leasing': m.wp_leasing,
	'catalogueartwork.reference': m.wp_catalogue_number,
	'catalogueartwork.artist': m.wp_artist_in_request,
	'catalogueartwork.layout': m.wp_layout,
	'catalogueartwork.imageSide': m.wp_image_side_notice,
	'catalogueartwork.askButton': m.wp_ask_button,
	'catalogueartwork.askPage': m.wp_ask_page
};

/** Options des listes, sous la forme `widget.propriété.valeur`. */
const OPTIONS: Record<string, Label> = {
	'button.variant.primary': m.wo_primary,
	'button.variant.secondary': m.wo_secondary,
	'button.variant.outline': m.wo_outline,
	'button.variant.ghost': m.wo_ghost,
	'button.size.sm': m.wo_small,
	'button.size.md': m.wo_medium,
	'button.size.lg': m.wo_large,
	'collectiongrid.layout.grid': m.wo_grid,
	'collectiongrid.layout.list': m.wo_list,
	'artworkgrid.layout.editorial': m.wo_editorial,
	'artworkgrid.layout.masonry': m.wo_masonry,
	'marquee.variant.text': m.wp_text,
	'marquee.variant.logos': m.wo_logos,
	'marquee.direction.left': m.wo_to_left,
	'marquee.direction.right': m.wo_to_right,
	'splitfeature.imagePosition.left': m.wo_on_left,
	'splitfeature.imagePosition.right': m.wo_on_right,
	'catalogueartwork.layout.card': m.wo_card,
	'catalogueartwork.layout.notice': m.wo_notice,
	'catalogueartwork.imageSide.left': m.wo_on_left,
	'catalogueartwork.imageSide.right': m.wo_on_right,
	'inquiryform.subjectType.contact': m.wo_contact,
	'inquiryform.subjectType.artwork': m.wo_artwork,
	'inquiryform.subjectType.artist': m.wo_artist,
	'inquiryform.subjectType.exhibition': m.wo_exhibition,
	'heropremium.align.left': m.pp_left,
	'heropremium.align.center': m.pp_center
};

/** Nom affiché d'un widget, à partir de son identifiant ou du nom de son composant. */
export function widgetName(component: string): string {
	return NAMES[component.toLowerCase()]?.() ?? component;
}

/** Description affichée d'un widget. */
export function widgetDescription(widget: Pick<WidgetDefinition, 'id' | 'description'>): string | undefined {
	return DESCRIPTIONS[widget.id]?.() ?? widget.description;
}

/** Libellé affiché d'une propriété de widget. */
export function propLabel(widgetId: string, schema: Pick<PropSchema, 'key' | 'label'>): string {
	const label = WIDGET_PROPS[`${widgetId}.${schema.key}`] ?? (NAMES[widgetId] ? SHARED_PROPS[schema.key] : undefined);
	return label?.() ?? schema.label;
}

/** Libellé affiché d'une option de liste. */
export function optionLabel(widgetId: string, propKey: string, option: PropOption): string {
	return OPTIONS[`${widgetId}.${propKey}.${option.value}`]?.() ?? option.label;
}
