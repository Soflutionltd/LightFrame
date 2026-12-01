/**
 * LIGHTFRAME - Supabase Index
 */

export { supabase, isSupabaseConfigured } from './client';
export type { SupabaseClient } from './client';

// Auth
export {
  signUp, signIn, signOut,
  getSession, getUser, getProfile,
  onAuthStateChange, resetPassword
} from './auth';
export type { AuthUser } from './auth';

// Sites
export {
  getUserSites, getSite, createSite,
  updateSite, deleteSite, isSlugAvailable
} from './sites';

// Pages
export {
  getSitePages, getPage, getHomepage, getPageBySlug,
  createPage, updatePage, savePageContent,
  publishPage, unpublishPage, deletePage, duplicatePage
} from './pages';

// Posts
export {
  getSitePosts, getPost, createPost,
  updatePost, deletePost
} from './posts';
export type { Post, CreatePostPayload } from './posts';

// Media
export {
  uploadFile, getSiteMedia,
  deleteMedia, updateMediaAlt
} from './media';

// Artworks (Œuvres)
export {
  getSiteArtworks, getArtwork, createArtwork,
  updateArtwork, deleteArtwork, reorderArtworks
} from './artworks';
export type { Artwork, CreateArtworkPayload, ArtworkStatus } from './artworks';
