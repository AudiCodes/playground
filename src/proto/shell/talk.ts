// "Talk this one through?" (research/round6/research/07-chat-beside-practice.md item 10): after a second miss on one
// idea, its source's chat opens holding the question, his answer and the passage, and the tutor answers. The message
// waits here when that chat is another whiteboard's, until that whiteboard's chat is up (Board.tsx).
let pending: {boardId: string; text: string} | null = null;
export const talkOnOpen = (boardId: string, text: string) => { pending = {boardId, text}; };
/** The message waiting for this whiteboard's chat, taken once. */
export const takeTalk = (boardId: string | undefined): string | null => {
  if (!pending || !boardId || pending.boardId !== boardId) return null;
  const t = pending.text; pending = null; return t;
};
