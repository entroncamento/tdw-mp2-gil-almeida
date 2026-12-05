const perspective = 1300;

export function shelfPose(distance: number, mobile: boolean) {
  const depth = Math.abs(distance);
  const approach = Math.min(1, depth);
  const eased = approach * approach * (3 - 2 * approach);
  const turn = Math.sign(distance) * eased;
  return {
    z: -depth * 110 * (mobile ? .35 : 1),
    rx: (eased * 6 + Math.min(12, Math.max(0, depth - 1) * 6)) * (mobile ? .55 : 1),
    ry: Math.max(-28, Math.min(28, turn * 19 + Math.sign(distance) * Math.max(0, depth - 1) * 19 - 3)) * (mobile ? .65 : 1),
    rz: distance * -6 * (mobile ? .6 : 1),
    scale: Math.max(.48, 1 - eased * .24 - Math.max(0, depth - 1) * .17),
  };
}

export function shelfStride(caseWidth: number, mobile: boolean) {
  return Math.round(caseWidth * (mobile ? .79 : .83) + 10);
}

export function shelfTranslation(distance: number, mobile: boolean, stride: number) {
  const x = 235 * (mobile ? .48 : 1);
  const y = 132 * (mobile ? .58 : 1);
  const length = Math.hypot(x, y);
  const travel = distance * stride * (1 - shelfPose(distance, mobile).z / perspective);
  return { x: x / length * travel, y: y / length * travel };
}
