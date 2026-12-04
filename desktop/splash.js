// The start window: what each local service is doing while the app comes up.
const $ = id => document.getElementById(id);
const WORDS = {running: 'Already running', starting: 'Starting…', started: 'Started', failed: 'Did not start', blocked: 'Port in use'};
const rows = new Map();
let failed = [];

function show(mode) {
  $('retry').hidden = mode !== 'error';
  if (mode === 'error') {
    $('services-sub').textContent = 'Something did not start.';
    $('services-note').className = 'note bad';
    const held = failed.filter(f => f.note).map(f => f.note), logs = failed.filter(f => f.log).map(f => f.log);
    $('services-note').textContent = [...held, logs.length ? `See ${logs.join(', ')}` : held.length ? '' : 'See the logs in ~/.playground-local'].filter(Boolean).join(' ');
    $('retry').focus();
  }
}

window.desktop.on('service', s => {
  let li = rows.get(s.id);
  if (!li) {
    li = document.createElement('li');
    li.innerHTML = '<span class="dot" aria-hidden="true"></span><span class="name"></span><span class="what"></span>';
    li.querySelector('.name').textContent = s.label;
    rows.set(s.id, li);
    $('list').append(li);
  }
  li.dataset.status = s.status;
  li.querySelector('.what').textContent = WORDS[s.status] || s.status;
  failed = failed.filter(f => f.id !== s.id);
  if (s.status === 'failed' || s.status === 'blocked') failed.push(s);
  if (s.status === 'starting') $('services-sub').textContent = 'Starting what is not running yet. The first start can take a minute.';
});
window.desktop.on('mode', m => show(m.mode));

$('retry').addEventListener('click', () => { $('services-note').textContent = ''; $('services-note').className = 'note'; $('services-sub').textContent = 'Checking again.'; show('services'); window.desktop.send('retry'); });

show('services');
