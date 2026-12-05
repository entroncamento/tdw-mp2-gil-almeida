import { useState } from "react";
import { avatarPresetUrl, type AvatarPreset } from "./avatarPresets";
import "./avatar.css";

export function ProfileAvatar({ name, preset, className }: { name: string; preset?: AvatarPreset | null; className: string }) {
  const [failed, setFailed] = useState<AvatarPreset | null>(null);
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0)).join("").toUpperCase() || "S";

  return <span className={className} aria-hidden="true">
    {preset && preset !== failed
      ? <img className="profile-preset-image" src={avatarPresetUrl(preset)} alt="" onError={() => setFailed(preset)} />
      : initials}
  </span>;
}
