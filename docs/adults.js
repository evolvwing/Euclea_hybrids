'use strict';

const get = id => document.getElementById(id);
const trait = new URLSearchParams(location.search).get('trait');
const fullAdults = trait === 'all_f2_bc_adults';
const forewingCrops = trait === 'FWs_cropped';
const hindwingCrops = trait === 'HWs_cropped';
const cropped = forewingCrops || hindwingCrops;
const tab = fullAdults ? 'fullAdultTab' : forewingCrops ? 'forewingTab' : hindwingCrops ? 'hindwingTab' : 'pinnedTab';
const order = fullAdults ? ['F2', 'BC'] :
  cropped ? ['F2', 'BC', 'F1', 'Inc', 'Del'] : ['Inc', 'Del', 'F1', 'F2', 'BC'];
const scoreField = hindwingCrops ? 'hindwing_melanism' : 'forewing_pattern';
const states = hindwingCrops ? ['Light', 'Dark-Intermediate'] :
  ['Inc-like', 'Palmate', 'Del-like', 'Ambiguous'];
const reviewKey = hindwingCrops ? 'euclea-hindwing-crops-v1' :
  forewingCrops ? 'euclea-forewing-crops-v1' : 'euclea-adult-forewing-v4';
const scoreLabel = hindwingCrops ? 'Hindwing melanism' : 'Forewing pattern';
const unit = cropped ? 'specimens' : 'adult photographs';
const photos = new Map();
let edits = {};
try {
  const saved = JSON.parse(localStorage.getItem(reviewKey) || '{}');
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) edits = saved;
} catch {}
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

function drawTile(canvas, image, tile) {
  canvas.width = tile.w;
  canvas.height = tile.h;
  canvas.getContext('2d').drawImage(image, tile.x * tile.w, tile.y * tile.h, tile.w, tile.h, 0, 0, tile.w, tile.h);
}

function tileBackground(element, tile) {
  element.style.backgroundImage = `url("${tile.sheet}")`;
  element.style.backgroundSize = `${100 * tile.cols}% ${100 * tile.rows}%`;
  element.style.backgroundPosition = `${position(tile.x, tile.cols)} ${position(tile.y, tile.rows)}`;
}

async function openPhoto(row) {
  const requestedPhoto = Symbol();
  activePhoto = requestedPhoto;
  const canvas = get('large');
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  get('viewName').textContent = row.image_id;
  get('viewer').showModal();
  try {
    const image = await loadSheet(row.sheet);
    if (activePhoto !== requestedPhoto) return;
    drawTile(canvas, image, row);
  } catch {
    if (activePhoto === requestedPhoto) get('viewName').textContent = `${row.image_id} — image unavailable`;
  }
}

function wingImages(row, thumbnail) {
  return row.wings.map(wing => {
    const side = wing.side ? wing.side[0].toUpperCase() + wing.side.slice(1) : 'Wing';
    const figure = element('span', '', 'wing-image');
    const image = element(thumbnail ? 'span' : 'canvas', '', 'wing-tile');
    image.setAttribute('role', 'img');
    image.setAttribute('aria-label', `${side} ${forewingCrops ? 'forewing' : 'hindwing'} of ${row.image_id}`);
    image.style.aspectRatio = `${wing.w} / ${wing.h}`;
    const caption = element('span', thumbnail ? side : `${side} · ${wing.filename}`, 'wing-side');
    if (thumbnail) {
      tileBackground(image, wing);
    } else {
      loadSheet(wing.sheet).then(sheet => drawTile(image, sheet, wing)).catch(() => {
        caption.textContent += ' · Image unavailable';
      });
    }
    figure.append(image, caption);
    return figure;
  });
}

function openCrops(row) {
  get('viewName').textContent = row.image_id;
  get('largeWings').replaceChildren(...wingImages(row, false));
  get('viewer').showModal();
}

function openFullAdult(row) {
  get('viewName').textContent = row.filename;
  const image = get('largeAdultPhoto');
  image.alt = `${row.brood} adults in ${row.filename}`;
  image.src = row.src;
  get('viewFullPhoto').href = row.src;
  get('viewer').showModal();
}

function reviewScore(row) {
  const score = edits[row.image_id]?.pattern ?? row[scoreField];
  if (hindwingCrops && (score === 'Dark' || score === 'Intermediate')) return 'Dark-Intermediate';
  return states.includes(score) ? score : '';
}

function scoreStatus(row) {
  if (hindwingCrops) return reviewScore(row) ? 'reviewed' : '';
  if (edits[row.image_id]?.pattern) return 'reviewed';
  if (row.forewing_provisional) return 'provisional_visual';
  if (forewingCrops && row.forewing_provisional === false) return 'reviewed';
  return '';
}

function reviewExcluded(row) {
  const baseline = hindwingCrops ? row.hindwing_excluded : row.forewing_excluded;
  return edits[row.image_id]?.excluded ?? (baseline === true);
}

function saveReview(row, changes) {
  edits[row.image_id] = { ...edits[row.image_id], ...changes };
  try {
    localStorage.setItem(reviewKey, JSON.stringify(edits));
    get('reviewSaveStatus').textContent = `Review saved in this browser for ${cropped ? row.image_id : row.filename}.`;
  } catch {
    get('reviewSaveStatus').textContent = 'Browser storage unavailable. Export your review to keep these changes.';
  }
}

function reviewControls(row) {
  const wrapper = element('div');
  const status = element('div', '', 'forewing-card-status');
  const controls = element('div', '', 'forewing-controls');
  controls.setAttribute('role', 'group');
  controls.setAttribute('aria-label', `${scoreLabel} for ${row.image_id}`);
  const buttons = states.map(state => {
    const button = element('button', state);
    button.type = 'button';
    button.addEventListener('click', () => {
      saveReview(row, { pattern: state });
      update();
    });
    return button;
  });
  const exclude = element('button', '', 'forewing-exclude');
  exclude.type = 'button';
  exclude.addEventListener('click', () => {
    saveReview(row, { excluded: !reviewExcluded(row) });
    render();
  });

  function update() {
    const score = reviewScore(row) || 'Unscored';
    const excluded = reviewExcluded(row);
    const provisional = scoreStatus(row) === 'provisional_visual' ? ' · Provisional' : '';
    status.textContent = `${excluded ? 'Excluded · ' : ''}${score}${provisional}`;
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(states[i] === score)));
    exclude.textContent = excluded ? 'Restore' : 'Exclude';
  }

  controls.append(...buttons, exclude);
  wrapper.append(status, controls);
  update();
  return wrapper;
}

function card(row) {
  const result = element('article', '', 'card');
  const button = element('button', '', cropped ? 'photo wing-photo' : 'photo adult-photo');
  button.type = 'button';
  button.setAttribute('aria-label', `Enlarge ${row.image_id}`);
  if (cropped) {
    const images = element('span', '', 'wing-images');
    images.append(...wingImages(row, true));
    button.append(images);
    button.addEventListener('click', () => openCrops(row));
  } else {
    tileBackground(button, row);
    if (fullAdults) button.classList.add('full-adult-photo');
    button.addEventListener('click', () => fullAdults ? openFullAdult(row) : openPhoto(row));
  }
  const meta = element('div', cropped ? row.image_id : row.filename, 'meta');
  if (!fullAdults) meta.append(reviewControls(row));
  result.append(button, meta);
  return result;
}

function cropFilenames(row) {
  return row.crop_filenames ?? row.wings?.map(wing => wing.filename) ?? [];
}

function render() {
  const cross = get('cross').value;
  const brood = get('brood').value;
  const query = get('search').value.trim().toLowerCase();
  const matches = rows.filter(row =>
    (!cross || row.cross === cross) &&
    (!brood || row.brood === brood) &&
    (fullAdults || get('showExcluded').checked || !reviewExcluded(row)) &&
    (!query || row.image_id.toLowerCase().includes(query) || row.filename.toLowerCase().includes(query) ||
      cropFilenames(row).some(filename => filename.toLowerCase().includes(query))));
  get('stats').textContent = `${matches.length} of ${rows.length} ${unit}`;
  const groups = new Map();
  for (const row of matches) {
    if (!groups.has(row.brood)) groups.set(row.brood, []);
    groups.get(row.brood).push(row);
  }
  const content = document.createDocumentFragment();
  for (const [name, items] of groups) {
    const section = element('section', '', 'group');
    const grid = element('div', '', cropped ? 'grid wing-grid' : 'grid adult-grid');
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

function exportReview() {
  if (!rows.length) return;
  const header = ['image_id', 'filename', 'cross', 'brood', scoreField, 'excluded'];
  if (cropped) header.push('crop_filenames', 'score_status');
  const records = rows.map(row => {
    const fields = [row.image_id, row.filename, row.cross, row.brood, reviewScore(row), reviewExcluded(row) ? 'yes' : ''];
    if (cropped) fields.push(cropFilenames(row).join('; '), scoreStatus(row));
    return fields;
  });
  const csv = [header, ...records].map(fields =>
    fields.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = element('a');
  link.href = url;
  link.download = cropped ? `${trait}_review.csv` : 'adult_forewing_pattern_review.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

if (fullAdults || cropped) {
  const pinned = get('pinnedTab');
  pinned.classList.remove('active');
  pinned.removeAttribute('aria-current');
  get(tab).classList.add('active');
  get(tab).setAttribute('aria-current', 'page');
  document.title = `${get(tab).textContent} | Euclea hybrids`;
  get('large').hidden = true;
}
if (fullAdults) {
  get('galleryDescription').textContent = 'Brightness-corrected full photographs of F2 and backcross adults by brood.';
  get('search').placeholder = 'Filename';
  get('fullAdultView').hidden = false;
  for (const id of ['excludedFilter', 'exportReview', 'reviewSaveStatus']) get(id).hidden = true;
}
if (cropped) {
  get('galleryDescription').textContent = hindwingCrops ?
    'Cropped hindwings by brood, from darkest to lightest.' :
    'Cropped forewings by brood, ordered Inc-like, Palmate, Del-like, Ambiguous.';
  get('searchLabel').textContent = 'Find specimen';
  get('search').placeholder = 'Specimen ID or filename';
  get('largeWings').hidden = false;
}
if (hindwingCrops) get('exportReview').textContent = 'Export hindwing review CSV';

get('close').addEventListener('click', () => get('viewer').close());
get('viewer').addEventListener('close', () => { activePhoto = undefined; });
get('cross').addEventListener('change', () => { updateBroods(); render(); });
for (const id of ['brood', 'search']) get(id).addEventListener('input', render);
get('showExcluded').addEventListener('change', render);
get('exportReview').addEventListener('click', exportReview);
get('stats').textContent = `Loading ${unit}…`;
const dataPath = fullAdults ? 'full-adults.json?v=1' :
  cropped ? 'wing-crops.json?v=wing-review-4' : 'adults.json?v=forewing-reviewed-4';
fetch(dataPath)
  .then(response => { if (!response.ok) throw new Error(); return response.json(); })
  .then(data => {
    const records = cropped ? data[hindwingCrops ? 'hindwing' : 'forewing'] : data;
    const scoreOrder = [...states, ''];
    rows = records.filter(row => !row.excluded).sort((a, b) =>
      order.indexOf(a.cross) - order.indexOf(b.cross) ||
      a.brood.localeCompare(b.brood, undefined, {numeric: true}) ||
      (fullAdults ? 0 : hindwingCrops
        ? (a.hindwing_order ?? Infinity) - (b.hindwing_order ?? Infinity)
        : scoreOrder.indexOf(reviewScore(a)) - scoreOrder.indexOf(reviewScore(b))) ||
      a.filename.localeCompare(b.filename) ||
      a.image_id.localeCompare(b.image_id, undefined, {numeric: true}));
    const crosses = new Set(rows.map(row => row.cross));
    get('cross').append(...order.filter(cross => !cropped || crosses.has(cross)).map(cross => new Option(cross)));
    updateBroods();
    render();
  })
  .catch(() => { get('stats').textContent = `Could not load the ${unit}. Reload to try again.`; });
