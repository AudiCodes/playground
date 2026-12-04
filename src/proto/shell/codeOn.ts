declare const __PG_CODE__: boolean;  // vite.config.ts: true only under the dev server

/** The Code panel exists only on the local dev server. Kept apart from Code.tsx, so its editor and terminal load only with the panel. */
export const CODE_ON = typeof __PG_CODE__ === 'boolean' && __PG_CODE__;
