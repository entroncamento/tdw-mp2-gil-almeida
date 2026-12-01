import { describe, expect, it } from 'vitest';
import { physicalGesture } from '../features/albums/physicalGesture';

describe('physical record gestures', () => {
  it('activates the clicked case but ignores background taps', () => {
    expect(physicalGesture('case', 2, 1, false)).toBe('case');
    expect(physicalGesture(null, 0, 0, false)).toBe('none');
  });
  it('rotates on a case drag rather than toggling the lid', () => {
    expect(physicalGesture('case', 14, 0, false)).toBe('rotate');
    expect(physicalGesture(null, 10, 10, true)).toBe('rotate');
  });
  it('extracts or returns the disc and booklet with a deliberate gesture', () => {
    expect(physicalGesture('disc', 30, 0, true)).toBe('disc');
    expect(physicalGesture('booklet', 0, 25, true)).toBe('booklet');
    expect(physicalGesture('disc', 12, 0, true)).toBe('none');
  });
  it('does not interpret a closed case drag as extraction', () => {
    expect(physicalGesture('disc', 30, 0, false)).toBe('rotate');
  });
});
