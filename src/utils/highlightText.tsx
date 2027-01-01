import React from 'react';

/**
 * Safely wraps case-insensitive substring matches in a theme-matched <mark> element
 * using pure React nodes (no HTML string injection).
 */
export function renderHighlightedText(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q || !text) return text;
  const lowerText = text.toLowerCase();
  const lowerQ = q.toLowerCase();
  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  let matchIdx = lowerText.indexOf(lowerQ, cursor);
  let hitCount = 0;

  while (matchIdx !== -1 && hitCount < 20) {
    if (matchIdx > cursor) {
      nodes.push(text.slice(cursor, matchIdx));
    }
    nodes.push(
      <mark key={`${matchIdx}-${hitCount}`} className="vx-search-hit">
        {text.slice(matchIdx, matchIdx + q.length)}
      </mark>
    );
    cursor = matchIdx + q.length;
    matchIdx = lowerText.indexOf(lowerQ, cursor);
    hitCount += 1;
  }
  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }
  return nodes.length > 0 ? nodes : text;
}
