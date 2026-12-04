import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bingImages, braveImages, commonsImages, webImage} from './imageSearch';

test('a result needs https everywhere and a sane size', () => {
  const ok = {thumb: 'https://t.example/a.jpg', url: 'https://i.example/a.jpg', title: ' A <b>gripper</b> ', page: 'https://www.site.example/p'};
  assert.deepEqual(webImage({...ok, w: 800, h: 600}), {thumb: ok.thumb, url: ok.url, title: 'A gripper', page: ok.page, site: 'site.example', w: 800, h: 600});
  assert.equal(webImage({...ok, url: 'http://i.example/a.jpg'}), null);
  assert.equal(webImage({...ok, page: 'javascript:alert(1)'}), null);
  assert.equal(webImage({...ok, w: 64, h: 64}), null);
  assert.equal(webImage({...ok, w: 2000, h: 200}), null);
  assert.equal(webImage(ok)?.w, undefined);
});

test('bing tiles are read from their m attribute and the size link after it', () => {
  const m = JSON.stringify({purl: 'https://shadowrobot.com/', murl: 'https://www.shadowrobot.com/hand.png', turl: 'https://ts1.mm.bing.net/th?id=OIP.x&pid=15.1', t: 'Shadow Hand'}).replace(/"/g, '&quot;');
  const html = `<a class="iusc" m="${m}" href="#"></a><a href="/images/search?view=detailV2&amp;exph=666&amp;expw=900&amp;q=x">t</a><a class="iusc" m="{broken" ></a><a class="iusc" m="${JSON.stringify({purl: 'http://plain.example/', murl: 'http://plain.example/a.png', turl: 'http://x/y'}).replace(/"/g, '&quot;')}"></a>`;
  assert.deepEqual(bingImages(html), [{thumb: 'https://ts1.mm.bing.net/th?id=OIP.x&pid=15.1', url: 'https://www.shadowrobot.com/hand.png', title: 'Shadow Hand', page: 'https://shadowrobot.com/', site: 'shadowrobot.com', w: 900, h: 666}]);
});

test('brave results are read from the page script', () => {
  const html = 'results:[{title:"Inspire \\"RH56\\" Hand",url:"https://www.knoxlabs.com/hands",is_source_local:false,bo_debug:{},source:"knoxlabs.com",thumbnail:{src:"https://imgs.search.brave.com/t1",alt:null,height:500,width:500,original:w},properties:{url:w,resized:"https://imgs.search.brave.com/r1",height:1,width:1}}]';
  assert.deepEqual(braveImages(html), [{thumb: 'https://imgs.search.brave.com/t1', url: 'https://imgs.search.brave.com/r1', title: 'Inspire "RH56" Hand', page: 'https://www.knoxlabs.com/hands', site: 'knoxlabs.com'}]);
});

test('commons results come back best match first', () => {
  const json = {query: {pages: {
    2: {index: 2, title: 'File:Second_arm.jpg', imageinfo: [{thumburl: 'https://upload.wikimedia.org/t2.jpg', url: 'https://upload.wikimedia.org/2.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Second_arm.jpg', width: 1200, height: 900}]},
    1: {index: 1, title: 'File:First arm.png', imageinfo: [{thumburl: 'https://upload.wikimedia.org/t1.png', url: 'https://upload.wikimedia.org/1.png', descriptionurl: 'https://commons.wikimedia.org/wiki/File:First_arm.png', width: 800, height: 600}]},
    3: {index: 3, title: 'File:No info.png'},
  }}};
  assert.deepEqual(commonsImages(json).map(i => i.title), ['First arm', 'Second arm']);
  assert.deepEqual(commonsImages(null), []);
});
