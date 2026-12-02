/**
 * Математика видового окна карты: экранная точка = (x, y) + scale × точка карты.
 * Чистые функции (tests/viewport.test.mjs).
 */

export function fitView(box, content) {
  const scale = Math.min(box.width / content.width, box.height / content.height);
  return {
    scale,
    x: (box.width - content.width * scale) / 2,
    y: (box.height - content.height * scale) / 2,
  };
}

function clampAxis(offset, boxSize, contentSize) {
  if (contentSize <= boxSize) return (boxSize - contentSize) / 2;
  return Math.min(0, Math.max(boxSize - contentSize, offset));
}

/** Масштаб в пределах [min, max]; карта не уезжает за край, а меньшая окна — по центру. */
export function clampView(view, box, content, { min, max }) {
  const scale = Math.min(max, Math.max(min, view.scale));
  return {
    scale,
    x: clampAxis(view.x, box.width, content.width * scale),
    y: clampAxis(view.y, box.height, content.height * scale),
  };
}

/** Масштабирование вокруг точки экрана: точка под пальцем/курсором остаётся на месте. */
export function zoomAt(view, factor, point) {
  return {
    scale: view.scale * factor,
    x: point.x - (point.x - view.x) * factor,
    y: point.y - (point.y - view.y) * factor,
  };
}

/** Центр обзора в долях карты (0…1) — чтобы при смене слоя смотреть в то же место. */
export function centerOf(view, box, content) {
  return {
    cx: (box.width / 2 - view.x) / (view.scale * content.width),
    cy: (box.height / 2 - view.y) / (view.scale * content.height),
  };
}

export function viewAtCenter({ cx, cy }, scale, box, content) {
  return {
    scale,
    x: box.width / 2 - cx * scale * content.width,
    y: box.height / 2 - cy * scale * content.height,
  };
}
