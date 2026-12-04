// When a whiteboard is still blank: the one a New whiteboard or New test press goes back to instead of making another
// (data.ts blankOf). Pure, and run on both sides: the server answers it from the stored panels (convex/whiteboards.ts).

/** Blank: nothing was ever sent on it (its times never moved) and no panel on it holds anything. A whiteboard starts as
 *  one chat, so that chat alone is nothing; so is a panel that still asks what it should hold. Anything opened beside
 *  the chat (a video box, a sketch, a second chat) is something left on it, so the whiteboard is not blank. */
export function isBlank(b: {createdAt: number; updatedAt: number; purpose?: 'test'}, panelTypes: readonly string[]): boolean {
  if (b.createdAt !== b.updatedAt) return false;
  return panelTypes.every(t => t === 'empty') || (panelTypes.length === 1 && panelTypes[0] === 'chat');
}
