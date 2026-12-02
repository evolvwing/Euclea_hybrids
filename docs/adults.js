'use strict';

const get = id => document.getElementById(id);
const order = ['F2', 'BC', 'F1', 'Inc', 'Del'];
const forewing = new URLSearchParams(location.search).get('trait') === 'forewing';
const photos = new Map();
const forewingStates = ['Inc-like', 'Palmate', 'Del-like', 'Ambiguous'];
const forewingKey = 'euclea-adult-forewing-v3';
let forewingEdits = {};
if (forewing) {
  try {
    const saved = JSON.parse(localStorage.getItem(forewingKey) || '{}');
    if (saved && typeof saved === 'object') forewingEdits = saved;
  } catch {}
}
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

function forewingScore(row) {
  const pattern = forewingEdits[row.image_id]?.pattern;
  return forewingStates.includes(pattern) ? pattern : (row.forewing_pattern || '');
}

function forewingExcluded(row) {
  return forewingEdits[row.image_id]?.excluded ?? (row.forewing_excluded === true);
}

function saveForewing(row, changes) {
  forewingEdits[row.image_id] = { ...forewingEdits[row.image_id], ...changes };
  try {
    localStorage.setItem(forewingKey, JSON.stringify(forewingEdits));
    get('forewingSaveStatus').textContent = `Review saved in this browser for ${row.filename}.`;
  } catch {
    get('forewingSaveStatus').textContent = 'Browser storage unavailable. Export your review to keep these changes.';
  }
}

function forewingControls(row) {
  const wrapper = element('div');
  const status = element('div', '', 'forewing-card-status');
  const controls = element('div', '', 'forewing-controls');
  controls.setAttribute('role', 'group');
  controls.setAttribute('aria-label', `Forewing pattern for ${row.image_id}`);
  const buttons = forewingStates.map(state => {
    const button = element('button', state);
    button.type = 'button';
    button.addEventListener('click', () => {
      saveForewing(row, { pattern: state });
      update();
    });
    return button;
  });
  const exclude = element('button', '', 'forewing-exclude');
  exclude.type = 'button';
  exclude.addEventListener('click', () => {
    saveForewing(row, { excluded: !forewingExcluded(row) });
    render();
  });

  function update() {
    const pattern = forewingScore(row);
    const excluded = forewingExcluded(row);
    status.textContent = excluded ? `Excluded · ${pattern || 'Unscored'}` : (pattern || 'Unscored');
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(forewingStates[i] === pattern)));
    exclude.textContent = excluded ? 'Restore' : 'Exclude';
  }

  controls.append(...buttons, exclude);
  wrapper.append(status, controls);
  update();
  return wrapper;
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
  if (forewing) meta.append(forewingControls(row));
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
    (!forewing || get('showExcluded').checked || !forewingExcluded(row)) &&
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
  get('criterion').textContent = 'Within each brood, moths are sorted by forewing pattern. Review edits save in this browser and can be exported as CSV. Reload to apply the new sort order.';
  for (const id of ['forewingGuide', 'excludedFilter', 'forewingSaveStatus', 'exportForewing']) get(id).hidden = false;
  get('showExcluded').addEventListener('change', render);
  get('exportForewing').addEventListener('click', () => {
    if (!rows.length) return;
    const header = ['image_id', 'filename', 'cross', 'brood', 'forewing_pattern', 'excluded'];
    const csv = [header, ...rows.map(row => [
      row.image_id, row.filename, row.cross, row.brood, forewingScore(row), forewingExcluded(row) ? 'yes' : ''
    ])].map(fields => fields.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = element('a');
    link.href = url;
    link.download = 'adult_forewing_pattern_review.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}
get(forewing ? 'forewingTab' : 'hindwingTab').setAttribute('aria-current', 'page');
get('stats').textContent = 'Loading adult photographs…';
fetch('adults.json?v=forewing-reviewed-3')
  .then(response => { if (!response.ok) throw new Error(); return response.json(); })
  .then(data => {
    const patternOrder = [...forewingStates, ''];
    rows = data.filter(row => !row.excluded).sort((a, b) => order.indexOf(a.cross) - order.indexOf(b.cross) ||
      a.brood.localeCompare(b.brood, undefined, {numeric:true}) ||
      (forewing
        ? patternOrder.indexOf(forewingScore(a)) - patternOrder.indexOf(forewingScore(b))
        : (a.hindwing_order ?? Infinity) - (b.hindwing_order ?? Infinity)) ||
      a.filename.localeCompare(b.filename));
    get('cross').append(...order.map(cross => new Option(cross)));
    updateBroods();
    render();
  })
  .catch(() => { get('stats').textContent = 'Could not load the adult photographs. Reload to try again.'; });
