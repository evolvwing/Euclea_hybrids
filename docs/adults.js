'use strict';

const get = id => document.getElementById(id);
const states = ['Dark', 'Intermediate', 'Light', 'Unclear'];
const order = ['F2', 'BC', 'F1', 'Inc', 'Del'];
const forewing = new URLSearchParams(location.search).get('trait') === 'forewing';
const storageKey = 'euclea-adult-hindwing-v1';
const photos = new Map();
const position = (index, total) => total < 2 ? '0%' : `${100 * index / (total - 1)}%`;
let rows = [];
const edits = new Map();
let activePhoto;
try {
  for (const [key, value] of Object.entries(JSON.parse(localStorage.getItem(storageKey) || '{}'))) {
    if (states.includes(value)) edits.set(key, value);
  }
} catch {}

const score = row => edits.get(row.image_id) || row.hindwing_melanism;
const element = (tag, text, className) => {
  const item = document.createElement(tag);
  if (text) item.textContent = text;
  if (className) item.className = className;
  return item;
};

function choose(row, state) {
  edits.set(row.image_id, state);
  try {
    localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(edits)));
    get('autosave').textContent = `${row.image_id}: ${state} saved in this browser.`;
  } catch {
    get('autosave').textContent = 'Browser storage unavailable. Export the scores to retain this edit.';
  }
  document.querySelectorAll('[data-score-id]').forEach(group => {
    if (group.dataset.scoreId !== row.image_id) return;
    for (const button of group.children) button.setAttribute('aria-pressed', String(button.textContent === state));
  });
}

function controls(row) {
  const group = element('div', '', 'adult-controls');
  group.dataset.scoreId = row.image_id;
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', `Hindwing melanism for ${row.image_id}`);
  for (const state of states) {
    const button = element('button', state);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(score(row) === state));
    button.addEventListener('click', () => choose(row, state));
    group.append(button);
  }
  return group;
}

function loadSheet(path) {
  if (!photos.has(path)) {
    photos.set(path, new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => { photos.delete(path); reject(new Error('Could not load photograph')); };
      image.src = path;
    }));
  }
  return photos.get(path);
}

async function openPhoto(row) {
  activePhoto = row.image_id;
  const canvas = get('large');
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  get('viewName').textContent = row.image_id;
  get('viewScore').replaceChildren(...(forewing ? [] : [controls(row)]));
  get('viewer').showModal();
  try {
    const image = await loadSheet(row.sheet);
    if (activePhoto !== row.image_id) return;
    canvas.width = row.w;
    canvas.height = row.h;
    canvas.getContext('2d').drawImage(image, row.x * row.w, row.y * row.h, row.w, row.h, 0, 0, row.w, row.h);
  } catch {
    get('viewName').textContent = `${row.image_id} — image unavailable`;
  }
}

function card(row) {
  const result = element('article', '', 'card');
  const button = element('button', '', 'photo adult-photo');
  button.type = 'button';
  button.setAttribute('aria-label', `Enlarge ${row.image_id}`);
  button.style.backgroundImage = `url("${row.sheet}")`;
  button.style.backgroundSize = `${100 * row.cols}% ${100 * row.rows}%`;
  button.style.backgroundPosition = `${position(row.x, row.cols)} ${position(row.y, row.rows)}`;
  button.addEventListener('click', () => openPhoto(row));
  const meta = element('div', row.filename, 'meta');
  if (!forewing) meta.append(controls(row));
  result.append(button, meta);
  return result;
}

function render() {
  const cross = get('cross').value;
  const brood = get('brood').value;
  const state = get('state').value;
  const query = get('search').value.trim().toLowerCase();
  const matches = rows.filter(row =>
    (!cross || row.cross === cross) &&
    (!brood || row.brood === brood) &&
    (forewing || !state || score(row) === state) &&
    (!query || row.image_id.toLowerCase().includes(query)));
  get('stats').textContent = `${matches.length} of ${rows.length} adult photographs`;
  const groups = new Map();
  for (const row of matches) {
    if (!groups.has(row.brood)) groups.set(row.brood, []);
    groups.get(row.brood).push(row);
  }
  const content = document.createDocumentFragment();
  for (const [name, items] of groups) {
    const section = element('section', '', 'group');
    const grid = element('div', '', 'grid adult-grid');
    for (const row of items) grid.append(card(row));
    section.append(element('h2', `${name} (${items.length})`), grid);
    content.append(section);
  }
  get('gallery').replaceChildren(content);
}

function updateBroods() {
  const cross = get('cross').value;
  const broods = [...new Set(rows.filter(row => !cross || row.cross === cross).map(row => row.brood))];
  get('brood').replaceChildren(new Option('All broods', ''), ...broods.map(brood => new Option(brood)));
}

get('close').addEventListener('click', () => get('viewer').close());
get('viewer').addEventListener('close', () => { activePhoto = undefined; });
get('cross').addEventListener('change', () => { updateBroods(); render(); });
for (const id of ['brood', 'state', 'search']) get(id).addEventListener('input', render);
get('export').addEventListener('click', () => {
  if (!rows.length) return;
  const quote = value => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const fields = ['image_id', 'filename', 'cross', 'brood', 'hindwing_melanism', 'score_status'];
  const records = rows.map(row => fields.map(field => quote(
    field === 'hindwing_melanism' ? score(row) :
    field === 'score_status' ? (edits.has(row.image_id) ? 'user_reviewed' : row.score_status) :
    row[field])).join(','));
  const url = URL.createObjectURL(new Blob([[fields.join(','), ...records].join('\r\n')], {type:'text/csv;charset=utf-8'}));
  const link = element('a');
  link.href = url;
  link.download = 'adult_hindwing_melanism_review.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

if (forewing) {
  get('hindwingTab').classList.remove('active');
  get('forewingTab').classList.add('active');
  get('traitTitle').textContent = 'Forewing pattern';
  get('criterion').textContent = 'Browse the dorsal photographs. Forewing categories are awaiting definition.';
  for (const id of ['reviewHint', 'stateFilter', 'export']) get(id).hidden = true;
} else {
  get('state').append(...states.map(state => new Option(state)));
}
get(forewing ? 'forewingTab' : 'hindwingTab').setAttribute('aria-current', 'page');
get('stats').textContent = 'Loading adult photographs…';
fetch('adults.json')
  .then(response => { if (!response.ok) throw new Error(); return response.json(); })
  .then(data => {
    rows = data.sort((a, b) => order.indexOf(a.cross) - order.indexOf(b.cross) ||
      a.brood.localeCompare(b.brood, undefined, {numeric:true}) || a.filename.localeCompare(b.filename));
    get('cross').append(...order.map(cross => new Option(cross)));
    updateBroods();
    render();
  })
  .catch(() => { get('stats').textContent = 'Could not load the adult photographs. Reload to try again.'; });
