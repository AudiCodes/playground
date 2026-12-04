import Google from '@auth/core/providers/google';
import Resend from '@auth/core/providers/resend';
import {Password} from '@convex-dev/auth/providers/Password';
import {ConvexCredentials} from '@convex-dev/auth/providers/ConvexCredentials';
import {convexAuth} from '@convex-dev/auth/server';
import {query} from './_generated/server';
import {internal} from './_generated/api';
import {hashCode, localCodes, normalizeCode} from './localSignIn';

const google = !!process.env.AUTH_GOOGLE_ID;
const magicLink = !!process.env.AUTH_RESEND_KEY;
const localCode = localCodes();  // the owner's local backend only: see localSignIn.ts

export const {auth, signIn, signOut, store, isAuthenticated} = convexAuth({
  providers: [
    Password,
    ...(google ? [Google] : []),
    ...(magicLink ? [Resend({apiKey: process.env.AUTH_RESEND_KEY, from: process.env.AUTH_EMAIL_FROM ?? 'Playground <onboarding@resend.dev>'})] : []),
    // a one-time code made on this Mac signs in to an existing account, as a new session of its own
    ...(localCode ? [ConvexCredentials({id: 'local-code', authorize: async (creds, ctx) => {
      const code = normalizeCode(creds.code);
      if (!code || !localCodes()) return null;
      const userId = await ctx.runMutation(internal.localSignIn.redeem, {hash: await hashCode(code)});
      return userId ? {userId} : null;
    }})] : []),
  ],
});

// the sign-in page shows only the options this deployment has configured
export const providers = query({args: {}, handler: async () => ({google, magicLink, localCode})});
