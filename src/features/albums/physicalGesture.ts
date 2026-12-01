export type ObjectPart = 'case' | 'disc' | 'booklet';
export const FRONT_ANGLE: [number, number] = [.17, -.37];

// Pointer gestures distinguish inspection, activation and extraction.
export function physicalGesture(part: ObjectPart | null, dx: number, dy: number, opened: boolean): 'none' | 'rotate' | 'case' | 'disc' | 'booklet' {
  const distance = Math.hypot(dx, dy);
  if (distance < 7) return part ?? 'none';
  if (opened && (part === 'disc' || part === 'booklet')) return distance >= 24 ? part : 'none';
  return 'rotate';
}
