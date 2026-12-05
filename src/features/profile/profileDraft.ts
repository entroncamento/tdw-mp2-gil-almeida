import type { Album } from "../../types/album";
import { avatarPreset, type AvatarPreset } from "./avatarPresets";

export type ProfileEditorMode = "profile" | "favourites";
export type AlbumList = "featured" | "liked";

export type ProfileDraft = {
  editor?: ProfileEditorMode;
  bio: string;
  avatar: AvatarPreset | null;
  featured: Album[];
  liked?: Album[];
  likedPublic?: boolean;
  pickerList?: AlbumList;
  choosing: boolean;
  query: string;
  searchText: string;
  page: number;
};

const draftKey = (user: number) => `spine:profile-draft:${user}`;

export function readProfileDraft(user: number): ProfileDraft | null {
  try {
    const draft: Partial<ProfileDraft> | null = JSON.parse(sessionStorage.getItem(draftKey(user)) ?? "null");
    if (!draft || typeof draft.bio !== "string" || !Array.isArray(draft.featured) ||
        typeof draft.choosing !== "boolean" || typeof draft.query !== "string" ||
        typeof draft.searchText !== "string" || typeof draft.page !== "number" ||
        !Number.isInteger(draft.page) || draft.page < 1) return null;
    const validAlbum = (album: Album) => album && typeof album.id === "string" &&
      typeof album.title === "string" && typeof album.artist === "string";
    const featured = draft.featured.filter(validAlbum).slice(0, 4);
    if (Array.isArray(draft.liked)) draft.liked = draft.liked.filter(validAlbum).slice(0, 100);
    if (draft.editor !== "favourites") delete draft.editor;
    if (typeof draft.likedPublic !== "boolean") delete draft.likedPublic;
    if (draft.pickerList !== "liked") delete draft.pickerList;
    return { ...draft, bio: draft.bio, featured, avatar: avatarPreset(draft.avatar),
      choosing: draft.choosing, query: draft.query, searchText: draft.searchText, page: draft.page };
  } catch {
    return null;
  }
}

export function storeProfileDraft(user: number, draft: ProfileDraft | null) {
  try {
    if (draft) sessionStorage.setItem(draftKey(user), JSON.stringify(draft));
    else sessionStorage.removeItem(draftKey(user));
  } catch {
    // The editor still works when browser storage is disabled.
  }
}
