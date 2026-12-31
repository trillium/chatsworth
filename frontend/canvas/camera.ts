// Where the canvas is seen from. Plain numbers, with no page behind them.

export type Box = { x: number; y: number; w: number; h: number };
export type Size = { w: number; h: number };
/** The point of the canvas at the screen's corner, and how large it is drawn. */
export type Camera = { x: number; y: number; z: number };

export const ACROSS = 4;
const GAP = 70;
/** Room above each row for the names of the sections. */
const ABOVE = 210;

/** The place of a slide. It never changes, whatever the slide holds. */
export const placeOf = (i: number, slide: Size): Box => ({
  x: (i % ACROSS) * (slide.w + GAP),
  y: Math.floor(i / ACROSS) * (slide.h + ABOVE),
  ...slide,
});

/** All of it, with an edge around. */
export const everything = (count: number, slide: Size): Box => {
  const rows = Math.ceil(count / ACROSS);
  return {
    x: -50,
    y: 20 - ABOVE,
    w: ACROSS * slide.w + (ACROSS - 1) * GAP + 100,
    h: rows * (slide.h + ABOVE),
  };
};

/** Looks at a box, as large as the screen allows and in its middle. */
export function lookAt(box: Box, screen: Size, most = 9): Camera {
  const z = Math.min(screen.w / box.w, screen.h / box.h, most);
  return { x: box.x + box.w / 2 - screen.w / 2 / z, y: box.y + box.h / 2 - screen.h / 2 / z, z };
}

/** Zooms, and keeps what is under this point of the screen where it is. */
export function zoomAt(from: Camera, point: { x: number; y: number }, to: number): Camera {
  const z = Math.max(0.1, Math.min(3, to));
  return {
    x: from.x + point.x / from.z - point.x / z,
    y: from.y + point.y / from.z - point.y / z,
    z,
  };
}

/** The slide nearest to the middle of the screen. */
export function nearest(camera: Camera, screen: Size, count: number, slide: Size) {
  const x = camera.x + screen.w / 2 / camera.z;
  const y = camera.y + screen.h / 2 / camera.z;
  const far = (i: number) => {
    const place = placeOf(i, slide);
    return Math.hypot(place.x + place.w / 2 - x, place.y + place.h / 2 - y);
  };
  return Array.from({ length: count }, (_, i) => i).reduce((a, b) => (far(b) < far(a) ? b : a));
}

export const drawn = ({ x, y, z }: Camera) => `translate(${-x * z}px, ${-y * z}px) scale(${z})`;
