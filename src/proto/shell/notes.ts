// a typed note on a sketch, in CSS px from the sketch's top-left corner, so it stays put beside the strokes
export type Note = {id: string; x: number; y: number; text: string; w?: number};  // w: the width it was stretched to (unset: as wide as its text, up to 360)

/** The notes worth storing: an emptied note, or one never typed in, is dropped. */
export const keptNotes = (notes: Note[]) => notes.filter(n => n.text.trim());
