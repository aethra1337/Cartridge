/** Which rows of a fixed-height list to render, plus the spacer heights around them. */
export function visibleRange(scrollTop: number, viewHeight: number, rowHeight: number, count: number, overscan = 10) {
  const rows = Math.ceil(viewHeight / rowHeight) + overscan * 2
  // Clamp so a list that shrank under a deep scroll position still renders.
  const start = Math.max(0, Math.min(Math.floor(scrollTop / rowHeight) - overscan, count - rows))
  const end = Math.min(count, start + rows)
  return { start, end, padTop: start * rowHeight, padBottom: (count - end) * rowHeight }
}
