import { libraryAlbum, LibraryError, privateRead, privateWrite } from "./libraryApi";
import { avatarPreset, type AvatarPreset } from "../profile/avatarPresets";
import { json } from "./libraryApi";
import type { Album } from "../../types/album";

export type Friendship = { id: number; publicProfileId?: number; avatar?: AvatarPreset | null; seen: boolean; name: string; status: "incoming" | "outgoing" | "accepted" };
export type Recommendation = { id: number; sender: string; recipient: string; senderAvatar?: AvatarPreset | null; recipientAvatar?: AvatarPreset | null; editionId?: string; seen: boolean; message: string | null; status: "pending" | "saved" | "dismissed" | "listened"; album: Album };
export type SocialPage<T> = { items: T[]; nextOffset: number | null };
const root = "/api/v1/social";
const malformed = () => new LibraryError(502, "Invalid social response.");
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw malformed();
  return value as Record<string, unknown>;
}
function text(value: unknown): string { if (typeof value !== "string") throw malformed(); return value; }
function numericId(value: unknown): number { if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) throw malformed(); return value; }
function page<T>(value: unknown, offset: number, decode: (row: unknown) => T): SocialPage<T> {
  const data = object(object(value).data);
  const next = data.next_offset;
  if (!Array.isArray(data.items) || data.items.length > 25 || (next !== null && (typeof next !== "number" || next !== offset + 25 || next > 10000))) throw malformed();
  return { items: data.items.map(decode), nextOffset: next as number | null };
}
export async function getFriendCode(user: number, signal?: AbortSignal): Promise<string | null> {
  const code = object(object(await privateRead(user, `${root}/code`, signal)).data).code;
  return code === null ? null : text(code);
}
export async function friends(user: number, offset: number, signal?: AbortSignal): Promise<SocialPage<Friendship>> {
  return page(await privateRead(user, `${root}/friends?offset=${offset}`, signal), offset, value => {
    const row = object(value); const status = row.status;
    if (status !== "incoming" && status !== "outgoing" && status !== "accepted") throw malformed();
    return { id: numericId(row.id), name: text(row.name), status, avatar: avatarPreset(row.avatar_preset), seen: row.seen === true, ...(row.public_profile_id == null ? {} : { publicProfileId: numericId(row.public_profile_id) }) };
  });
}
export async function recommendations(user: number, direction: "incoming" | "outgoing", offset: number, signal?: AbortSignal): Promise<SocialPage<Recommendation>> {
  return page(await privateRead(user, `${root}/recommendations?direction=${direction}&offset=${offset}`, signal), offset, value => {
    const row = object(value); const status = row.status;
    if (status !== "pending" && status !== "saved" && status !== "dismissed" && status !== "listened") throw malformed();
    return { id: numericId(row.id), sender: text(row.sender), recipient: text(row.recipient), seen: row.seen === true, senderAvatar: avatarPreset(row.sender_avatar), recipientAvatar: avatarPreset(row.recipient_avatar), editionId: typeof row.edition_mbid === 'string' ? row.edition_mbid : undefined, message: row.message === null ? null : text(row.message), status, album: libraryAlbum(row.album) };
  });
}
export const rotateFriendCode = (user: number) => privateWrite(user, `${root}/code`, "PUT");
export const inviteFriend = (user: number, code: string) => privateWrite(user, `${root}/friends`, "POST", { code });
export const acceptFriend = (user: number, id: number) => privateWrite(user, `${root}/friends/${numericId(id)}/accept`, "PUT");
export const removeFriend = (user: number, id: number) => privateWrite(user, `${root}/friends/${numericId(id)}`, "DELETE");
export const sendRecommendation = (user: number, id: number, mbid: string, message: string) => privateWrite(user, `${root}/recommendations`, "POST", { friendship_id: numericId(id), album_mbid: mbid, message });
export const respondRecommendation = (user: number, id: number, action: "save" | "dismiss" | "listen", key?: string) => privateWrite(user, `${root}/recommendations/${numericId(id)}/${action}`, action === "listen" ? "POST" : "PUT", undefined, undefined, key);

export async function suggestions(user: number, signal?: AbortSignal): Promise<{ album: Album; matchingGenres: number }[]> {
  const data = object(await privateRead(user, `${root}/suggestions`, signal)).data;
  if (!Array.isArray(data) || data.length > 20) throw malformed();
  return data.map(value => { const row = object(value); return { album: libraryAlbum(row.album), matchingGenres: numericId(row.matching_genres) }; });
}

export async function unreadSocial(user: number, signal?: AbortSignal) {
  return object(object(await privateRead(user, `${root}/unread`, signal)).data).unread === true;
}
export async function markSocialSeen(user: number, section: "friends" | "recommendations", ids: number[]) {
  return object(object(await json(await privateWrite(user, `${root}/seen`, "POST", { section, ids }))).data).unread === true;
}
export async function ownUsername(user: number, signal?: AbortSignal) {
  const value = object(object(await privateRead(user, `${root}/username`, signal)).data).username;
  return value == null ? null : text(value);
}
export const claimUsername = (user: number, username: string) => privateWrite(user, `${root}/username`, "PUT", { username });
export const addFriendByUsername = (user: number, username: string) => privateWrite(user, `${root}/friends`, "POST", { username });
export async function lookupFriend(user: number, username: string, signal?: AbortSignal) {
  const value = object(object(await privateRead(user, `${root}/lookup?${new URLSearchParams({ username })}`, signal)).data);
  return { username: text(value.username), name: text(value.name), avatar: avatarPreset(value.avatar_preset) };
}
