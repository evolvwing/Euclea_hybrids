'use strict';

const get = id => document.getElementById(id);
const order = ['F2', 'BC', 'F1', 'Inc', 'Del'];
const forewing = new URLSearchParams(location.search).get('trait') === 'forewing';
const photos = new Map();
const position = (index, total) => total < 2 ? '0%' : `${100 * index / (total - 1)}%`;
let rows = [];
let activePhoto;
const element = (tag, text, className) => {
  const item = document.createElement(tag);
  if (text) item.textContent = text;
  if (className) item.className = className;
  return item;
};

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
  result.append(button, meta);
  return result;
}

function render() {
  const cross = get('cross').value;
  const brood = get('brood').value;
  const query = get('search').value.trim().toLowerCase();
  const matches = rows.filter(row =>
    (!cross || row.cross === cross) &&
    (!brood || row.brood === brood) &&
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
for (const id of ['brood', 'search']) get(id).addEventListener('input', render);
if (forewing) {
  get('hindwingTab').classList.remove('active');
  get('forewingTab').classList.add('active');
  get('traitTitle').textContent = 'Forewing pattern';
  get('criterion').textContent = 'Browse the dorsal photographs. Forewing categories are awaiting definition.';
}
get(forewing ? 'forewingTab' : 'hindwingTab').setAttribute('aria-current', 'page');
get('stats').textContent = 'Loading adult photographs…';
fetch('adults.json?v=exclude-flash-1')
  .then(response => { if (!response.ok) throw new Error(); return response.json(); })
  .then(data => {
    rows = data.filter(row => !row.excluded).sort((a, b) => order.indexOf(a.cross) - order.indexOf(b.cross) ||
      a.brood.localeCompare(b.brood, undefined, {numeric:true}) ||
      (forewing ? 0 : (a.hindwing_order ?? Infinity) - (b.hindwing_order ?? Infinity)) ||
      a.filename.localeCompare(b.filename));
    get('cross').append(...order.map(cross => new Option(cross)));
    updateBroods();
    render();
  })
  .catch(() => { get('stats').textContent = 'Could not load the adult photographs. Reload to try again.'; });
