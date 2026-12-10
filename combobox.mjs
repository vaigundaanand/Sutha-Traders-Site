// A type-to-find list that follows the ARIA combobox pattern. Used for painter and paint search.
// getOptions(query) returns [{ id, label, detail?, disabled? }]; onPick(option, query) is called on choice.
let counter = 0;

export function createCombobox({ input, list, getOptions, onPick }) {
  const listId = list.id || `combo-list-${++counter}`;
  list.id = listId;
  list.setAttribute('role', 'listbox');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', listId);
  input.setAttribute('aria-expanded', 'false');
  input.autocomplete = 'off';

  let options = [];
  let active = -1;

  function choosable(index) {
    return index >= 0 && index < options.length && !options[index].disabled;
  }

  function highlight(index) {
    active = index;
    [...list.children].forEach((item, position) => item.setAttribute('aria-selected', String(position === index)));
    if (choosable(index)) {
      const item = list.children[index];
      input.setAttribute('aria-activedescendant', item.id);
      item.scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function open() {
    options = getOptions(input.value);
    list.replaceChildren(...options.map((option, index) => {
      const item = document.createElement('li');
      item.id = `${listId}-${index}`;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', 'false');
      if (option.disabled) item.setAttribute('aria-disabled', 'true');
      if (option.kind) item.dataset.kind = option.kind;
      const label = document.createElement('span');
      label.textContent = option.label;
      item.append(label);
      if (option.detail) {
        const detail = document.createElement('small');
        detail.textContent = option.detail;
        item.append(detail);
      }
      return item;
    }));
    list.hidden = options.length === 0;
    input.setAttribute('aria-expanded', String(!list.hidden));
    highlight(-1);
  }

  function close() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  }

  function pick(index) {
    if (!choosable(index)) return;
    const option = options[index];
    const query = input.value;
    close();
    onPick(option, query);
  }

  function step(direction) {
    if (list.hidden) open();
    if (!options.some((option) => !option.disabled)) return;
    let next = active;
    do {
      next = (next + direction + options.length) % options.length;
    } while (!choosable(next));
    highlight(next);
  }

  input.addEventListener('input', open);
  input.addEventListener('focus', open);
  input.addEventListener('click', () => { if (list.hidden) open(); });
  input.addEventListener('blur', close);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); step(1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); step(-1); }
    else if (event.key === 'Escape' && !list.hidden) { event.preventDefault(); close(); }
    else if (event.key === 'Enter') {
      // Enter chooses from the list and never submits the surrounding form.
      event.preventDefault();
      if (list.hidden) open();
      pick(choosable(active) ? active : options.findIndex((option) => !option.disabled));
    }
  });
  // Keep focus in the input while clicking an option, so blur does not close the list first.
  list.addEventListener('mousedown', (event) => event.preventDefault());
  list.addEventListener('click', (event) => {
    const item = event.target.closest('[role="option"]');
    if (item) pick([...list.children].indexOf(item));
  });

  return { open, close };
}
