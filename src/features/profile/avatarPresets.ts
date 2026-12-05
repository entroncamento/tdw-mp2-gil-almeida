export const avatarPresets = [
  { id: "vinyl", label: "Vinyl" },
  { id: "cassette", label: "Cassette" },
  { id: "headphones", label: "Headphones" },
  { id: "waveform", label: "Waveform" },
  { id: "disc", label: "Compact disc" },
  { id: "equalizer", label: "Equalizer" },
] as const;

export type AvatarPreset = typeof avatarPresets[number]["id"];

export function avatarPreset(value: unknown): AvatarPreset | null {
  return avatarPresets.find(preset => preset.id === value)?.id ?? null;
}

export function avatarPresetUrl(preset: AvatarPreset): string {
  return `${import.meta.env.BASE_URL}avatars/${preset}.png`;
}
