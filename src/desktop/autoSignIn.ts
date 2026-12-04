// The page's half of local sign-in codes (convex/localSignIn.ts). Dev builds only.
// Inside the desktop app the window has a preload (desktop/app-preload.js) that can ask the shell for a one-time code,
// and a code for signing in on its own is taken from nowhere else: not a URL, not a message, not storage. The page
// cannot tell the shell whose app it is: the owner is set from the terminal only (npm run local:owner).

export type Got = {code?: string; none?: boolean; error?: string; retry?: boolean; wait?: boolean};
type Desk = {signinCode: () => Promise<Got>};

/** The desktop shell's channel, or null in a browser and in any production build. */
export function desk(w: unknown = typeof window === 'undefined' ? undefined : window, dev: boolean = import.meta.env?.DEV ?? false): Desk | null {
  if (!dev) return null;
  const d = (w as {pgDesktop?: Partial<Desk>} | undefined)?.pgDesktop;
  return d && typeof d.signinCode === 'function' ? (d as Desk) : null;
}

// a sign-out chosen in Settings holds until the app is next opened, or until "Sign back in"
const STAY = 'pg.desktop.stay-out';
export const stayOut = () => { if (desk()) sessionStorage.setItem(STAY, '1'); };
export const stayingOut = () => sessionStorage.getItem(STAY) === '1';
export const comeBack = () => sessionStorage.removeItem(STAY);

/** A typed code as the server takes it: ten letters and digits, any case, spaces and dashes ignored; null when it is not one. */
export function typedCode(raw: string): string | null {
  const s = raw.toUpperCase().replace(/[\s-]/g, '');
  return /^[ABCDEFGHJKMNPQRSTVWXYZ2-9]{10}$/.test(s) ? s : null;
}
