export type ProfileBadge = { badge: "first_pressing" | "owner" | "inner_sleeve"; serial: number | null };

const labels = {
  first_pressing: ["First Pressing", "One of the first 100 listeners to join SPINE."],
  owner: ["Owner", "Creator of SPINE."],
  inner_sleeve: ["Inner Sleeve", "Personally invited into the owner's circle."],
};

export function ProfileBadges({ badges = [] }: { badges?: ProfileBadge[] }) {
  if (!badges.length) return null;
  return <div className="profile-badges" aria-label="Profile badges">
    {badges.map(({ badge, serial }) => <details key={badge}>
      <summary>{labels[badge][0]} {serial && <b>#{String(serial).padStart(3, "0")}/100</b>}</summary>
      <small>{labels[badge][1]}</small>
    </details>)}
  </div>;
}
