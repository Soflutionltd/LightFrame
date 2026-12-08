/**
 * LIGHTFRAME — Core public widget components (no extension-specific blocks).
 */
import type { Component } from 'svelte';
import Hero from '#lib/components/widgets/Hero.svelte';
import Text from '#lib/components/widgets/Text.svelte';
import Heading from '#lib/components/widgets/Heading.svelte';
import Button from '#lib/components/widgets/Button.svelte';
import Image from '#lib/components/widgets/Image.svelte';
import Section from '#lib/components/widgets/Section.svelte';
import Container from '#lib/components/widgets/Container.svelte';
import Spacer from '#lib/components/widgets/Spacer.svelte';
import Divider from '#lib/components/widgets/Divider.svelte';
import BlogList from '#lib/components/widgets/BlogList.svelte';
import BlogPost from '#lib/components/widgets/BlogPost.svelte';
import CollectionGrid from '#lib/components/widgets/CollectionGrid.svelte';
import Grid from '#lib/components/widgets/Grid.svelte';
import Gallery from '#lib/components/widgets/Gallery.svelte';
import HeroPremium from '#lib/components/widgets/HeroPremium.svelte';
import InquiryForm from '#lib/components/widgets/InquiryForm.svelte';
import Marquee from '#lib/components/widgets/Marquee.svelte';
import PressWall from '#lib/components/widgets/PressWall.svelte';
import Figures from '#lib/components/widgets/Figures.svelte';
import SplitFeature from '#lib/components/widgets/SplitFeature.svelte';
import SiteSearch from '#lib/components/widgets/SiteSearch.svelte';

export type CoreComponentName =
	| 'Hero'
	| 'Text'
	| 'Heading'
	| 'Button'
	| 'Image'
	| 'Section'
	| 'Container'
	| 'Spacer'
	| 'Divider'
	| 'BlogList'
	| 'BlogPost'
	| 'CollectionGrid'
	| 'Grid'
	| 'Gallery'
	| 'HeroPremium'
	| 'InquiryForm'
	| 'Marquee'
	| 'PressWall'
	| 'Figures'
	| 'SplitFeature'
	| 'SiteSearch';

export const coreComponents: Record<CoreComponentName, Component<Record<string, unknown>>> = {
	Hero,
	Text,
	Heading,
	Button,
	Image,
	Section,
	Container,
	Spacer,
	Divider,
	BlogList,
	BlogPost,
	CollectionGrid,
	Grid,
	Gallery,
	HeroPremium,
	InquiryForm,
	Marquee,
	PressWall,
	Figures,
	SplitFeature,
	SiteSearch
};