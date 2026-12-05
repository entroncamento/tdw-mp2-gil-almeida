export type RecommendationStatus = "pending" | "saved" | "listened" | "dismissed";

const sections = [
  { status: "pending", label: "Just arrived", description: "Records waiting for your first listen." },
  { status: "saved", label: "On your list", description: "Records you saved for later." },
  { status: "listened", label: "Listened", description: "Records you've heard through your circle." },
  { status: "dismissed", label: "Dismissed", description: "Records you've chosen not to keep." },
] as const;

export function recommendationSections<T extends { status: RecommendationStatus }>(items: readonly T[]) {
  return sections.map(section => ({ ...section, items: items.filter(item => item.status === section.status) }))
    .filter(section => section.items.length > 0);
}

export function recommendationActions(status: RecommendationStatus) {
  return {
    save: status === "pending" || status === "saved",
    listen: status !== "dismissed",
    dismiss: status === "pending",
  };
}
