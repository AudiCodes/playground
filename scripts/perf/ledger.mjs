// The offer card's ledger for one whiteboard, as the page reads it: node scripts/perf/ledger.mjs <api port> <email> <password> <whiteboard id>
import {ConvexHttpClient} from 'convex/browser';
import {api} from '../../convex/_generated/api.js';
const [port, email, password, boardId] = process.argv.slice(2);
const c = new ConvexHttpClient(`http://127.0.0.1:${port}`);
const r = await c.action(api.auth.signIn, {provider: 'password', params: {email, password, flow: 'signIn'}});
c.setAuth(r.tokens.token);
const l = await c.query(api.offers.ledger, {boardId});
console.log(JSON.stringify({offer: l?.offer, away: l?.away, ideas: l?.ideas.filter(i => process.env.ALL || i.misses || i.due || i.missed).map(i => ({name: i.name.slice(0, 50), misses: i.misses, missedAt: i.missedAt, due: i.due, missed: i.missed}))}, null, 1));
const shown = await c.query(api.offers.shown ?? api.offers.ledger, {boardId}).catch(e => e.message);
