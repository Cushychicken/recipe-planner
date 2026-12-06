/* Per-week choices stay in this browser; printing always uses the visible plan. */
(function () {
  'use strict';

  function restoreChoices(saved, initial, catalog) {
    if (!Array.isArray(saved) || saved.length !== initial.length) return initial.map(x => ({...x}));
    const ids = new Set(catalog.map(r => r.id));
    return initial.map((fallback, i) => {
      const choice = saved[i];
      if (choice && choice.kind === 'leftovers') {
        return {kind: 'leftovers', recipe_id: ids.has(choice.recipe_id) ? choice.recipe_id : fallback.recipe_id};
      }
      if (choice && choice.kind === 'recipe' && ids.has(choice.recipe_id)) return {kind: 'recipe', recipe_id: choice.recipe_id};
      return {...fallback};
    });
  }

  function chooseRandom(catalog, choices, day, random = Math.random) {
    const current = choices[day].recipe_id;
    const available = catalog.filter(r => r.enabled && r.id !== current);
    const ready = available.filter(r => r.verified);
    const pool = ready.length ? ready : available;
    const used = new Set(choices.filter((c, i) => i !== day && c.kind === 'recipe').map(c => c.recipe_id));
    const fresh = pool.filter(r => !used.has(r.id));
    const candidates = fresh.length ? fresh : pool;
    return candidates.length ? {kind: 'recipe', recipe_id: candidates[Math.floor(random() * candidates.length)].id} : null;
  }

  function toggleLeftovers(choice, fallback) {
    return choice.kind === 'leftovers' ? {...fallback, kind: fallback.recipe_id ? 'recipe' : 'empty'} : {kind: 'leftovers', recipe_id: choice.recipe_id};
  }

  function dayContents(choice, catalog) {
    if (choice.kind === 'leftovers') return {name: 'Leftovers / takeout', verified: true, shopping: [], leftovers: true};
    return catalog.find(r => r.id === choice.recipe_id) || {name: '', verified: true, shopping: []};
  }

  // Moving a dinner onto another day swaps the two days, so nothing is lost.
  function moveChoice(choices, from, to) {
    const next = choices.map(c => ({...c}));
    if (from === to || from < 0 || to < 0 || from >= next.length || to >= next.length) return next;
    [next[from], next[to]] = [next[to], next[from]];
    return next;
  }

  const fold = text => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  // Every query word must appear in the name or book reference; name-prefix matches first, then ready recipes.
  function searchRecipes(catalog, query, limit = 12) {
    const words = fold(query).split(/[^a-z0-9]+/).filter(Boolean);
    const scored = catalog.filter(r => r.enabled).map(r => {
      const name = fold(r.name);
      const haystack = `${name} ${fold(r.reference || r.source)}`;
      if (!words.every(w => haystack.includes(w))) return null;
      const rank = (words.length && name.startsWith(words[0]) ? 0 : 2) + (r.verified ? 0 : 1);
      return {r, rank};
    }).filter(Boolean);
    scored.sort((a, b) => a.rank - b.rank || a.r.name.localeCompare(b.r.name));
    return scored.slice(0, limit).map(x => x.r);
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = {restoreChoices, chooseRandom, toggleLeftovers, dayContents, moveChoice, searchRecipes};
  if (typeof document === 'undefined') return;

  const data = JSON.parse(document.getElementById('planner-data').textContent);
  const key = `meal-planner:v1:${data.week}`;
  let saved;
  let storageAvailable = true;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch (_) { storageAvailable = false; }
  let choices = restoreChoices(saved, data.initial, data.catalog);
  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };

  function render() {
    let pending = 0;
    const sources = new Set();
    choices.forEach((choice, day) => {
      const recipe = dayContents(choice, data.catalog);
      const dinner = document.getElementById(`dinner-${day}`);
      const shopping = document.getElementById(`shopping-${day}`);
      dinner.replaceChildren();
      shopping.replaceChildren();
      const title = element('strong');
      if (recipe.url && /^https?:\/\//i.test(recipe.url)) {
        const link = element('a', recipe.name);
        link.href = recipe.url;
        title.append(link);
      } else title.textContent = recipe.name;
      if (choice.kind !== 'empty') dinner.append(dragHandle(day, recipe.name));
      dinner.append(title);
      if (recipe.reference) dinner.append(element('small', recipe.reference));
      if (recipe.source) sources.add(recipe.source);
      if (recipe.leftovers) shopping.append(element('p', 'No groceries needed.', 'pending'));
      else if (!recipe.verified) {
        pending++;
        shopping.append(element('p', 'Ingredients pending verification.', 'pending'));
      } else {
        recipe.shopping.forEach(row => {
          const pantry = row.category === 'Pantry check' ? ' (pantry)' : '';
          shopping.append(element('div', row.label || `${row.quantity} ${row.item}${pantry}`, 'ingredient'));
        });
      }
      document.querySelector(`[data-action="leftovers"][data-day="${day}"]`).setAttribute('aria-pressed', String(choice.kind === 'leftovers'));
    });
    const status = document.getElementById('plan-status');
    status.hidden = pending === 0;
    status.textContent = pending ? `Draft plan. Ingredient lists for ${pending} dinner${pending === 1 ? '' : 's'} still need verification.` : '';
    document.getElementById('source-legend').textContent = [...sources].sort().map(code => `${code}: ${data.sources[code]?.name || code}`).join(' · ');
    const modified = JSON.stringify(choices) !== JSON.stringify(data.initial);
    document.querySelectorAll('[data-original-download]').forEach(link => { link.hidden = modified; });
    document.getElementById('reset-plan').hidden = !modified;
    if (focusHandleDay !== null) {
      document.querySelector(`.drag-handle[data-day="${focusHandleDay}"]`)?.focus();
      focusHandleDay = null;
    }
    document.getElementById('save-status').textContent = storageAvailable ? 'Changes are saved in this browser. Print includes your selections.' : 'Changes could not be saved. Keep this tab open; Print includes your selections.';
  }

  function persist() {
    try { localStorage.setItem(key, JSON.stringify(choices)); storageAvailable = true; }
    catch (_) { storageAvailable = false; }
    render();
  }
  document.querySelectorAll('[data-action]').forEach(button => {
    button.addEventListener('click', () => {
      const day = Number(button.dataset.day);
      if (button.dataset.action === 'random') {
        const replacement = chooseRandom(data.catalog, choices, day);
        if (!replacement) return;
        choices[day] = replacement;
      } else {
        const previous = choices[day].recipe_id;
        choices[day] = choices[day].kind === 'leftovers' && !previous
          ? chooseRandom(data.catalog, choices, day) || data.initial[day]
          : toggleLeftovers(choices[day], previous ? {kind: 'recipe', recipe_id: previous} : data.initial[day]);
      }
      persist();
    });
  });
  // Drag a dinner by its handle onto any cell of another day (mouse, pen or touch).
  // Keyboard: focus the handle and press Left/Right to move one day.
  let focusHandleDay = null;
  function dragHandle(day, name) {
    const handle = element('button', '⠿', 'drag-handle');
    handle.type = 'button';
    handle.title = 'Drag to another day (or use Left/Right arrow keys)';
    handle.setAttribute('aria-label', `Move ${name} to another day`);
    handle.dataset.day = String(day);
    handle.addEventListener('keydown', event => {
      const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
      const to = day + step;
      if (!step || to < 0 || to >= choices.length) return;
      event.preventDefault();
      choices = moveChoice(choices, day, to);
      focusHandleDay = to;
      persist();
    });
    handle.addEventListener('pointerdown', event => startDrag(event, handle, day, name));
    return handle;
  }

  function dayAt(x, y) {
    const cell = document.elementFromPoint(x, y)?.closest('tr.dinners td, tr.groceries td, thead th:not(.row-label)');
    return cell ? cell.cellIndex - 1 : -1;
  }

  function highlight(day, className) {
    document.querySelectorAll(`.${className}`).forEach(n => n.classList.remove(className));
    if (day < 0) return;
    ['dinner', 'shopping'].forEach(prefix => document.getElementById(`${prefix}-${day}`)?.classList.add(className));
  }

  function startDrag(event, handle, from, name) {
    if (event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    const ghost = element('div', `Move: ${name}`, 'drag-ghost');
    document.body.append(ghost);
    highlight(from, 'drag-source');
    let target = -1;
    const follow = e => {
      ghost.style.left = `${e.clientX + 12}px`;
      ghost.style.top = `${e.clientY + 12}px`;
      ghost.hidden = true; // keep the ghost out of hit-testing
      const day = dayAt(e.clientX, e.clientY);
      ghost.hidden = false;
      target = day === from ? -1 : day;
      highlight(target, 'drag-target');
    };
    const finish = e => {
      handle.removeEventListener('pointermove', follow);
      handle.removeEventListener('pointerup', finish);
      handle.removeEventListener('pointercancel', finish);
      ghost.remove();
      highlight(-1, 'drag-source');
      highlight(-1, 'drag-target');
      if (e.type === 'pointerup' && target >= 0) {
        choices = moveChoice(choices, from, target);
        persist();
      }
    };
    follow(event);
    handle.addEventListener('pointermove', follow);
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
  }

  // A searchable recipe picker under each day's buttons.
  function recipeSearch(day) {
    const wrap = element('div', '', 'recipe-search' + (day >= 5 ? ' align-right' : ''));
    const input = element('input');
    const list = element('ul');
    const listId = `recipe-options-${day}`;
    input.type = 'search';
    input.placeholder = 'Search recipes…';
    input.autocomplete = 'off';
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-label', `Search recipes for day ${day + 1}`);
    input.setAttribute('aria-controls', listId);
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    list.id = listId;
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    let results = [];
    let active = 0;
    const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
    const choose = recipe => {
      choices[day] = {kind: 'recipe', recipe_id: recipe.id};
      input.value = '';
      close();
      input.blur();
      persist();
    };
    const show = () => {
      results = searchRecipes(data.catalog, input.value, 40);
      active = Math.min(active, Math.max(results.length - 1, 0));
      list.replaceChildren();
      if (!results.length) list.append(element('li', 'No matching recipes', 'empty'));
      results.forEach((recipe, i) => {
        const option = element('li');
        option.id = `${listId}-${i}`;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', String(i === active));
        option.append(element('span', recipe.name));
        option.append(element('small', recipe.reference + (recipe.verified ? '' : ' · no ingredient list')));
        option.addEventListener('mousedown', e => { e.preventDefault(); choose(recipe); });
        list.append(option);
      });
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      if (results.length) {
        input.setAttribute('aria-activedescendant', `${listId}-${active}`);
        document.getElementById(`${listId}-${active}`).scrollIntoView({block: 'nearest'});
      }
    };
    input.addEventListener('focus', () => { active = 0; show(); });
    input.addEventListener('input', () => { active = 0; show(); });
    input.addEventListener('blur', close);
    input.addEventListener('keydown', event => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (list.hidden) return show();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        active = (active + step + results.length) % Math.max(results.length, 1);
        show();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        if (results[active]) choose(results[active]);
      } else if (event.key === 'Escape') {
        input.value = '';
        close();
      }
    });
    wrap.append(input, list);
    return wrap;
  }
  choices.forEach((_, day) => {
    document.querySelector(`[data-action="random"][data-day="${day}"]`)?.parentElement.append(recipeSearch(day));
  });

  document.getElementById('reset-plan').addEventListener('click', () => { choices = data.initial.map(x => ({...x})); persist(); });
  document.getElementById('print-plan').addEventListener('click', () => window.print());
  // The print stylesheet uses the complete Letter sheet. Do not apply a
  // whole-page zoom here: it makes the ingredient list unreadably small.
  window.addEventListener('beforeprint', () => {
    const root = document.documentElement;
    root.style.setProperty('--print-scale','1');
  });
  window.addEventListener('afterprint', () => {
    document.documentElement.style.removeProperty('--shopping-font');
    document.documentElement.style.removeProperty('--print-scale');
  });
  render();
})();
