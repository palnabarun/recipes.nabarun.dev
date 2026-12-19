const $ = (selector) => document.querySelector(selector)
const paths = {
  book: 'M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15',
  bookmark: 'M5 5q0-2 2-2h10q2 0 2 2v16l-7-4-7 4Z',
  plus: 'M12 4v16M4 12h16',
  close: 'M5 5l14 14M5 19 19 5',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
  sort: 'M4 6h16M4 12h11M4 18h6',
  down: 'M6 9l6 6 6-6',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 6v6l4 2',
  people: 'M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM2 21v-2q0-5 8-5t8 5v2M17 5q6 3 0 6m2 4q4 1 3 6',
  All: 'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
  Breakfast: 'M3 19h18M1 15h22M6 15a6 6 0 1 1 12 0M12 2v3M3 6l2 2m14 0 2-2',
  Lunch: 'M2 12h20q-1 7-8 8h-4q-7-1-8-8ZM4 12Q1 7 7 7q1-7 6-3 4-1 4 4M10 12q-1-6 4-5l3 5m-1-4q7-3 4 4',
  Dinner: 'M2 18h20M4 15a8 8 0 0 1 16 0ZM12 7V4m-2 0h4',
  Dessert: 'M3 10l11-6q6 2 7 6v10H3ZM3 10h18M3 15q2 3 5 0t5 0 5 0l3-1M14 4l1-2',
  Drinks: 'M3 8h14v7q0 5-7 5t-7-5ZM17 9q9-1 4 5l-4 1M6 2v3m4-3v3m4-3v3',
  external: 'M7 17 20 4M9 4h11v11M5 6H3v15h15v-2',
  back: 'M20 12H4m7-7-7 7 7 7',
}
const categories = ['All', 'Breakfast', 'Lunch', 'Dinner', 'Dessert', 'Drinks']
const icon = (name) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
document.querySelectorAll('[data-icon]').forEach((el) => (el.outerHTML = icon(el.dataset.icon)))

function escapeText(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function webURL(value) {
  if (!URL.canParse(value)) return ''
  const url = new URL(value)
  return ['https:', 'http:'].includes(url.protocol) ? url.href : ''
}

const local = JSON.parse(localStorage.getItem('kitchen') || '{"items":[],"pins":[],"hidden":[]}')
const persist = () => localStorage.setItem('kitchen', JSON.stringify(local))
let shared = []
let category = 'All'
let bookmarks = false
const items = () => [...local.items, ...shared].filter((item) => !local.hidden.includes(item.id))
const pinned = (item) => item.bookmark || local.pins.includes(item.id)
const search = $('#search')
const sort = $('#sort')

function metadata(item) {
  const { minutes, servings, category } = item
  const time =
    minutes >= 60
      ? `${Math.floor(minutes / 60)} hr${minutes % 60 ? ` ${minutes % 60} min` : ''}`
      : `${minutes} min`
  const count = /^\d+$/.test(servings) ? `${servings} serving${+servings === 1 ? '' : 's'}` : servings
  return `<div class="meta">
    ${minutes ? `<span>${icon('clock')}${escapeText(time)}</span>` : ''}
    ${servings ? `<span>${icon('people')}${escapeText(count)}</span>` : ''}
    ${category ? `<b class="tag ${escapeText(category)}">${escapeText(category)}</b>` : ''}
    ${item.bookmark ? `<span>${icon('external')}${escapeText(new URL(item.source).hostname)}</span>` : ''}
  </div>`
}

function photo(item) {
  const src = /^assets\/[\w-]+\.webp$/.test(item.image) ? item.image : webURL(item.image)
  return `<div class="photo"><img ${src ? `src="${escapeText(src)}"` : 'class="fallback" src="assets/tomato.svg"'} alt="" loading="lazy" referrerpolicy="no-referrer"></div>`
}
document.addEventListener(
  'error',
  (event) => {
    const img = event.target
    if (img.matches?.('.photo img:not(.fallback)')) {
      img.className = 'fallback'
      img.src = 'assets/tomato.svg'
    }
  },
  true,
)

function toggle(item) {
  if (item.bookmark) {
    if (!confirm(`Remove “${item.title}” from bookmarks on this browser?`)) return
    if (local.items.includes(item)) local.items.splice(local.items.indexOf(item), 1)
    else local.hidden.push(item.id)
  } else {
    local.pins = pinned(item) ? local.pins.filter((id) => id !== item.id) : [...local.pins, item.id]
  }
  persist()
  render()
}

function showCards() {
  $('#filters').innerHTML = categories
    .map(
      (name) =>
        `<button class="${category === name ? 'active' : ''}" aria-pressed="${category === name}">${icon(name)}${name}</button>`,
    )
    .join('')
  const query = search.value.trim().toLowerCase()
  const results = items().filter(
    (item) =>
      (bookmarks ? pinned(item) : !item.bookmark) &&
      (category === 'All' || item.category === category) &&
      [item.title, item.category, item.source, ...(item.ingredients || [])]
        .join(' ')
        .toLowerCase()
        .includes(query),
  )
  const comparators = [
    (a, b) => b.date.localeCompare(a.date),
    (a, b) => a.date.localeCompare(b.date),
    (a, b) => a.title.localeCompare(b.title),
    (a, b) => (a.minutes || Infinity) - (b.minutes || Infinity),
  ]
  results.sort(comparators[sort.selectedIndex])
  $('#order').textContent = sort.value
  const grid = $('#grid')
  grid.replaceChildren()
  for (const item of results) {
    const card = document.createElement('div')
    card.className = 'card'
    const link = item.bookmark
      ? `href="${escapeText(webURL(item.source))}" target="_blank" rel="noopener noreferrer"`
      : `href="#recipe/${encodeURIComponent(item.id)}"`
    card.innerHTML = `<a ${link}>${photo(item)}<h2>${escapeText(item.title)}</h2>${metadata(item)}</a>
      <button class="pin" aria-pressed="${!!pinned(item)}" aria-label="${pinned(item) ? 'Remove bookmark for' : 'Bookmark'} ${escapeText(item.title)}">${icon('bookmark')}</button>`
    card.querySelector('button').onclick = () => toggle(item)
    grid.append(card)
  }
  if (!results.length) {
    const empty = document.createElement('div')
    empty.className = 'empty'
    empty.textContent =
      query || category !== 'All'
        ? 'No matches. Try a different search or category.'
        : bookmarks
          ? 'Bookmark a recipe or add a link to save it here.'
          : 'Add your first recipe.'
    grid.append(empty)
  }
}

function showDetail(item) {
  const list = (lines) => lines.map((line) => `<li>${escapeText(line)}</li>`).join('')
  const mine = local.items.includes(item)
  $('#detail').innerHTML = `
    <a href="${bookmarks ? '#bookmarks' : '#recipes'}">${icon('back')}Back to ${bookmarks ? 'bookmarks' : 'recipes'}</a>
    <div class="intro">${photo(item)}<div>
      <h1>${escapeText(item.title)}</h1>${metadata(item)}
      ${item.source ? `<p><a class="source" href="${escapeText(webURL(item.source))}" target="_blank" rel="noreferrer">Original recipe ${icon('external')}</a></p>` : ''}
      <div class="actions">
        <button id="pin">${icon('bookmark')}${pinned(item) ? 'Remove bookmark' : 'Bookmark'}</button>
        ${mine ? '<button id="edit">Edit</button><button id="delete">Delete</button><button id="publish">Publish via GitHub</button>' : ''}
      </div>
    </div></div>
    <div class="method"><section><h2>Ingredients</h2><ul>${list(item.ingredients)}</ul></section>
    <section><h2>Instructions</h2><ol>${list(item.steps)}</ol></section></div>`
  $('#pin').onclick = () => toggle(item)
  if (mine) {
    $('#edit').onclick = () => openEditor(item)
    $('#publish').onclick = () => propose(JSON.stringify(item, null, 2), 'json')
    $('#delete').onclick = () => {
      if (!confirm(`Delete “${item.title}” from this browser?`)) return
      local.items.splice(local.items.indexOf(item), 1)
      local.pins = local.pins.filter((id) => id !== item.id)
      persist()
      location.hash = 'recipes'
    }
  }
}

function render() {
  const detail = location.hash.startsWith('#recipe/')
  const item = items().find(
    (row) => !row.bookmark && `#recipe/${encodeURIComponent(row.id)}` === location.hash,
  )
  if (!detail) bookmarks = location.hash === '#bookmarks'
  $('#library').hidden = detail
  $('#detail').hidden = !detail
  $('nav a:first-child').classList.toggle('active', !bookmarks)
  $('nav a:last-child').classList.toggle('active', bookmarks)
  $('#heading').textContent = bookmarks ? 'Bookmarks' : 'My recipes'
  search.placeholder = bookmarks ? 'Search bookmarks...' : 'Search recipes...'
  document.title = `${item?.title || $('#heading').textContent} | Nabarun’s Kitchen`
  if (item) showDetail(item)
  else if (detail)
    $('#detail').innerHTML = '<p>Recipe not found in this browser.</p><a href="#recipes">All recipes</a>'
  else showCards()
}

$('#filters').onclick = (event) => {
  const button = event.target.closest('button')
  if (!button) return
  category = button.textContent
  showCards()
}
search.oninput = sort.onchange = showCards
window.onhashchange = () => {
  category = 'All'
  search.value = ''
  render()
  window.scrollTo(0, 0)
}

const dialog = $('dialog')
const form = $('#editor')
const fields = form.elements
let mode, editing
fields.category.innerHTML = categories
  .slice(1)
  .concat('Other')
  .map((name) => `<option>${name}</option>`)
  .join('')
function setMode(next) {
  mode = next
  document
    .querySelectorAll('[data-mode]')
    .forEach((button) => button.classList.toggle('active', button.dataset.mode === mode))
  for (const name of ['source', 'title', 'image']) {
    const hide = name === 'source' ? mode === 'write' : mode === 'import'
    fields[name].disabled = fields[name].parentElement.hidden = hide
  }
  $('fieldset').disabled = $('fieldset').hidden = mode !== 'write'
  fields.title.required = mode === 'write'
  fields.title.placeholder = mode === 'bookmark' ? 'Optional, defaults to the website name' : ''
  const importing = mode === 'import'
  $('#hint').textContent = importing
    ? 'On GitHub, commit the prefilled link to a new branch and open a pull request. Actions imports the recipe for review before you merge.'
    : 'Saved on this browser.' + (mode === 'write' ? ' You can publish it from the recipe page.' : '')
  $('#save').textContent = importing
    ? 'Continue to GitHub'
    : mode === 'bookmark'
      ? 'Save bookmark'
      : 'Save recipe'
}
function openEditor(item) {
  editing = item
  form.reset()
  $('#modal-title').textContent = item ? 'Edit recipe' : 'Add recipe'
  $('.tabs').hidden = !!item
  setMode(!item && bookmarks ? 'bookmark' : 'write')
  if (item) {
    for (const key of ['title', 'category', 'minutes', 'servings', 'ingredients', 'steps', 'image']) {
      fields[key].value = Array.isArray(item[key]) ? item[key].join('\n') : item[key] || ''
    }
  }
  dialog.showModal()
}
$('#add').onclick = () => openEditor()
$('#close').onclick = () => dialog.close()
document
  .querySelectorAll('[data-mode]')
  .forEach((button) => (button.onclick = () => setMode(button.dataset.mode)))

function propose(value, extension) {
  const params = new URLSearchParams({ filename: `imports/${Date.now()}.${extension}`, value })
  window.open(
    `https://github.com/palnabarun/recipes.nabarun.dev/new/main?${params}`,
    '_blank',
    'noopener',
  )
}
form.onsubmit = (event) => {
  event.preventDefault()
  for (const input of form.querySelectorAll('input:enabled,textarea:enabled'))
    input.value = input.value.trim()
  if (!form.reportValidity()) return
  if (mode !== 'write' && !webURL(fields.source.value)) {
    fields.source.setCustomValidity('Enter a valid HTTP or HTTPS URL.')
    fields.source.reportValidity()
    fields.source.oninput = () => fields.source.setCustomValidity('')
    return
  }
  if (mode === 'import') return propose(fields.source.value, 'txt')
  const item = {
    id: editing?.id || crypto.randomUUID(),
    date: editing?.date || new Date().toISOString(),
    title: fields.title.value || new URL(fields.source.value).hostname,
    image: fields.image.value,
  }
  if (mode === 'bookmark') {
    item.bookmark = true
    item.source = fields.source.value
  } else {
    item.category = fields.category.value
    item.minutes = Number(fields.minutes.value)
    item.servings = fields.servings.value
    const lines = (text) =>
      text
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
    item.ingredients = lines(fields.ingredients.value)
    item.steps = lines(fields.steps.value)
  }
  if (editing) Object.assign(editing, item)
  else local.items.push(item)
  persist()
  dialog.close()
  category = 'All'
  search.value = ''
  location.hash = item.bookmark ? 'bookmarks' : `recipe/${item.id}`
  render()
}

fetch('recipes.json')
  .then((response) => response.json())
  .then((data) => {
    shared = data.filter((item) => !local.items.some((localItem) => localItem.id === item.id))
    render()
  })
  .catch((error) => {
    console.error(error)
    $('#grid').textContent = 'Could not load the recipe book. Please reload.'
  })
