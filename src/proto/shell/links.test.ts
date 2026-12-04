import {test} from 'node:test';
import assert from 'node:assert/strict';
import {awaitsBrief, handedIn, linkOf, opensUnasked, unopenedHandIn, severalLinks} from './links';

test('a YouTube address in any of its forms is a video, with its id', () => {
  for (const u of ['https://www.youtube.com/watch?v=RQWpF2Gb-gU', 'https://youtu.be/RQWpF2Gb-gU?t=22', 'https://www.youtube.com/shorts/RQWpF2Gb-gU', 'https://m.youtube.com/watch?app=desktop&v=RQWpF2Gb-gU&t=22s', 'http://youtube.com/live/RQWpF2Gb-gU'])
    assert.equal(linkOf(u)?.kind === 'video' && linkOf(u)?.id, 'RQWpF2Gb-gU', u);
  assert.deepEqual(linkOf('https://www.youtube.com/@3blue1brown'), {kind: 'page', url: 'https://www.youtube.com/@3blue1brown'});
});

test('an arXiv address is a paper named by its abstract page, and so is any PDF', () => {
  const want = {kind: 'paper', url: 'https://arxiv.org/abs/2408.08292', id: '2408.08292'};
  assert.deepEqual(linkOf('https://arxiv.org/abs/2408.08292'), want);
  assert.deepEqual(linkOf('https://arxiv.org/pdf/2408.08292'), want);
  assert.deepEqual(linkOf('https://www.arxiv.org/html/2408.08292'), want);
  assert.deepEqual(linkOf('https://arxiv.org/pdf/2408.08292v5.pdf'), {...want, url: 'https://arxiv.org/abs/2408.08292v5', id: '2408.08292v5'});
  assert.deepEqual(linkOf('https://example.org/papers/world-models.PDF?download=1'), {kind: 'paper', url: 'https://example.org/papers/world-models.PDF?download=1'});
});

test('a post on X is a post under either of the site\'s names, without its tracking', () => {
  const want = {kind: 'post', url: 'https://x.com/karpathy/status/1617979122625712128', id: '1617979122625712128', handle: 'karpathy'};
  assert.deepEqual(linkOf('https://x.com/karpathy/status/1617979122625712128?s=20&t=abc'), want);
  assert.deepEqual(linkOf('https://twitter.com/karpathy/status/1617979122625712128/photo/1'), want);
  assert.deepEqual(linkOf('https://mobile.twitter.com/karpathy/status/1617979122625712128'), want);
  assert.equal(linkOf('https://x.com/karpathy')?.kind, 'page');
  assert.equal(linkOf('https://x.com/i/articles/123')?.kind, 'page');
});

test('anything else public is a page, and an address that is not public is nothing', () => {
  assert.deepEqual(linkOf('https://sre.google/sre-book/monitoring/'), {kind: 'page', url: 'https://sre.google/sre-book/monitoring/'});
  for (const u of ['https://127.0.0.1/a', 'https://localhost/a', 'file:///etc/passwd', 'javascript:alert(1)', 'https://user:pw@example.org/', 'not a link', ''])
    assert.equal(linkOf(u), null, u);
});

test('a link by itself, or with a few words, hands in that source', () => {
  assert.deepEqual(handedIn('https://www.youtube.com/watch?v=spUNpyF58BY&t=22s'), {link: {kind: 'video', url: 'https://www.youtube.com/watch?v=spUNpyF58BY&t=22s', id: 'spUNpyF58BY'}, words: ''});
  assert.equal(handedIn('https://youtu.be/RQWpF2Gb-gU open this in the tutor with questions for me')?.words, 'open this in the tutor with questions for me');
  assert.equal(handedIn('is this legit? https://x.com/karpathy/status/1617979122625712128.')?.link.kind, 'post');
  assert.equal(handedIn('what is this saying (https://arxiv.org/abs/2408.08292)')?.link.id, '2408.08292');
  assert.equal(handedIn('youtu.be/RQWpF2Gb-gU')?.link.kind, 'video');
  assert.equal(handedIn('watched this instead www.youtube.com/shorts/D5ciXJehyOs')?.link.id, 'D5ciXJehyOs');
});

test('an arXiv id by itself, or after the word arXiv, hands in that paper', () => {
  const paper = {kind: 'paper', url: 'https://arxiv.org/abs/2408.08292', id: '2408.08292'};
  assert.deepEqual(handedIn('2408.08292'), {link: paper, words: ''});
  assert.deepEqual(handedIn('arXiv:2408.08292'), {link: paper, words: ''});
  assert.deepEqual(handedIn('open arxiv 2408.08292 for me'), {link: paper, words: 'open for me'});
  assert.equal(handedIn('the answer is 2408.08292 of them'), null);
});

test('a message that holds two links, or none, is not a hand-in', () => {
  assert.equal(handedIn('i plan to watch this https://www.youtube.com/watch?v=F_Riqjdh2oM then this https://www.youtube.com/watch?v=c30KrWjHaw4 then finish hoefler'), null);
  assert.equal(handedIn('what is a qubit'), null);
  assert.equal(handedIn('read main.py and me@example.com'), null);
  assert.equal(handedIn('open http://192.168.1.1/admin'), null);
});

test('one link with a long question still hands in the source, and the question rides with it', () => {
  const msg = 'https://youtu.be/ZcSBx3_jD6Y thats my profs lecture, its like 90 min. which parts actually matter for the exam';
  const h = handedIn(msg);
  assert.equal(h?.link.id, 'ZcSBx3_jD6Y');
  assert.equal(h?.words, 'thats my profs lecture, its like 90 min. which parts actually matter for the exam');
  assert.ok(handedIn(`https://arxiv.org/abs/2408.08292 ${Array(60).fill('word').join(' ')}`));
});

test('a stored hand-in whose source was never read is picked up again; one that was read, or any other message, is not', () => {
  const sent = {who: 'me', text: 'https://youtu.be/72Xj8k5WQX4'};
  assert.equal(unopenedHandIn(sent)?.kind, 'video');
  assert.equal(unopenedHandIn({...sent, handed: {kind: 'video'}}), null);
  assert.equal(unopenedHandIn({...sent, quiet: true}), null);
  // the address the app sends for a line of the map is not shown as the learner's, and is still a source to open
  assert.equal(unopenedHandIn({...sent, quiet: true, line: true})?.kind, 'video');
  assert.equal(unopenedHandIn({...sent, stopped: true}), null);
  assert.equal(unopenedHandIn({...sent, who: 'ai'}), null);
  assert.equal(unopenedHandIn({who: 'me', text: 'what is a world model?'}), null);
});

test('a line opened by a press opens its source and asks the tutor nothing, until the learner asks', () => {
  // (bug 11: one press on the sidebar's Next row made a channel and a billed brief before he had looked at anything)
  const line = {who: 'me', text: 'https://youtu.be/RQWpF2Gb-gU', quiet: true, line: true};
  assert.equal(opensUnasked([line]), true);
  assert.equal(opensUnasked([{who: 'me', text: 'https://youtu.be/RQWpF2Gb-gU'}]), false, 'a link he pasted himself is still briefed');
  assert.equal(opensUnasked([{who: 'ai', text: 'hello'}, line]), false);
  // the channel then rests with its source read and no answer, and offers the brief
  assert.equal(awaitsBrief([{...line, handed: {kind: 'video'}}]), true);
  assert.equal(awaitsBrief([line]), false, 'its source is not read yet');
  assert.equal(awaitsBrief([{...line, handed: {kind: 'video'}, stopped: true}]), false);
  assert.equal(awaitsBrief([{...line, handed: {kind: 'video'}}, {who: 'ai', text: 'The brief.'}]), false);
  assert.equal(awaitsBrief([]), false);
});

// R4 finding 11: four links pasted as one message opened nothing and offered no map; the tutor asked what they were for in plain text.
test('a message that is nothing but two or more links is those links, in order, each once', () => {
  assert.deepEqual(severalLinks('https://arxiv.org/abs/1706.03762 https://www.youtube.com/watch?v=kCc8FmEb1nY\nhttps://jalammar.github.io/illustrated-transformer/, https://arxiv.org/abs/1706.03762'),
    ['https://arxiv.org/abs/1706.03762', 'https://www.youtube.com/watch?v=kCc8FmEb1nY', 'https://jalammar.github.io/illustrated-transformer/']);
  assert.equal(severalLinks('https://arxiv.org/abs/1706.03762'), null, 'one link is handed in as before');
  assert.equal(severalLinks('which is better: https://a.example/x or https://b.example/y'), null, 'with words it is a question for the tutor');
  assert.equal(severalLinks('https://a.example/x http://localhost:3000/y'), null, 'an address that is not a public one');
  assert.equal(severalLinks('https://a.example/x https://a.example/x'), null, 'the same link twice is one link');
  assert.deepEqual(severalLinks('https://en.wikipedia.org/wiki/Attention_(machine_learning) (https://a.example/x)'), ['https://en.wikipedia.org/wiki/Attention_(machine_learning)', 'https://a.example/x'], 'a bracket that is part of the address stays');
});
