// PartVault v3.1 - Inline Creatable & Manageable Combobox (Accessible + Tab-friendly)
// Mostra il codice leggibile [PAN] / [MON], icona eliminazione × sempre visibile e "+ Aggiungi" live.

class CreatableCombobox {
  constructor({
    inputEl,
    toggleEl,
    menuEl,
    allowEmpty = false,
    emptyLabel = 'Nessuno / Universale [UNI]',
    addPrefix = 'Aggiungi',
    nextCodeProvider = null,
    onSelect,
    onAdd,
    onDelete,
    onChange
  }) {
    this.inputEl = inputEl;
    this.toggleEl = toggleEl;
    this.menuEl = menuEl;
    this.allowEmpty = allowEmpty;
    this.emptyLabel = emptyLabel;
    this.addPrefix = addPrefix;
    this.nextCodeProvider = nextCodeProvider;
    this.onSelect = onSelect || (() => {});
    this.onAdd = onAdd || (() => {});
    this.onDelete = onDelete || null;
    this.onChange = onChange || (() => {});
    this.options = [];
    this.isOpen = false;
    this.activeIndex = -1;

    this.inputEl.setAttribute('role', 'combobox');
    this.inputEl.setAttribute('aria-autocomplete', 'list');
    this.inputEl.setAttribute('aria-expanded', 'false');
    this.menuEl.setAttribute('role', 'listbox');

    this._bind();
  }

  setOptions(list) {
    const map = new Map();
    for (const item of list || []) {
      const label = typeof item === 'string' ? item.trim() : String(item.label || '').trim();
      if (!label) continue;
      const key = label.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          label,
          code: typeof item === 'object' ? (item.code || '') : '',
          count: typeof item === 'object' ? (item.count || 0) : 0,
          removable: typeof item === 'object' ? item.removable !== false : true
        });
      }
    }
    this.options = Array.from(map.values()).sort((a, b) =>
      a.label.localeCompare(b.label, 'it', { sensitivity: 'base' })
    );
    if (this.isOpen) this.renderMenu();
  }

  setAddPrefix(prefix) {
    this.addPrefix = prefix;
    if (this.isOpen) this.renderMenu();
  }

  getValue() {
    return (this.inputEl.value || '').trim();
  }

  setValue(val) {
    this.inputEl.value = val || '';
  }

  open() {
    this.isOpen = true;
    this.activeIndex = -1;
    this.renderMenu();
    this.menuEl.classList.remove('hidden');
    this.inputEl.setAttribute('aria-expanded', 'true');
  }

  close() {
    this.isOpen = false;
    this.activeIndex = -1;
    this.menuEl.classList.add('hidden');
    this.inputEl.setAttribute('aria-expanded', 'false');
  }

  _bind() {
    this.inputEl.addEventListener('focus', () => this.open());
    this.inputEl.addEventListener('input', () => {
      this.open();
      this.onChange(this.getValue());
    });

    this.inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        if (this.isOpen) this.close();
        return;
      }
      if (!this.isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        this.open();
        e.preventDefault();
        return;
      }
      if (!this.isOpen) return;

      const items = Array.from(this.menuEl.querySelectorAll('.combo-row'));
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        this.activeIndex = Math.min(items.length - 1, this.activeIndex + 1);
        this._highlight(items);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        this.activeIndex = Math.max(0, this.activeIndex - 1);
        this._highlight(items);
      } else if (e.key === 'Enter') {
        if (this.activeIndex >= 0 && items[this.activeIndex]) {
          e.preventDefault();
          const primaryBtn = items[this.activeIndex].querySelector('.combo-select-btn') || items[this.activeIndex];
          primaryBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        } else {
          const addBtn = this.menuEl.querySelector('.combo-add-btn');
          if (addBtn) {
            e.preventDefault();
            addBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
          } else {
            this.close();
          }
        }
      } else if (e.key === 'Escape') {
        e.stopPropagation();
        this.close();
      }
    });

    if (this.toggleEl) {
      this.toggleEl.addEventListener('mousedown', (e) => {
        e.preventDefault();
        if (this.isOpen) this.close();
        else {
          this.inputEl.focus();
          this.open();
        }
      });
    }

    document.addEventListener('pointerdown', (e) => {
      if (!this.isOpen) return;
      const wrap = this.inputEl.closest('.combobox');
      if (wrap && !wrap.contains(e.target)) {
        this.close();
      }
    });
  }

  _highlight(items) {
    items.forEach((el, i) => {
      el.classList.toggle('active', i === this.activeIndex);
      if (i === this.activeIndex) el.scrollIntoView({ block: 'nearest' });
    });
  }

  renderMenu() {
    const query = this.getValue();
    const qLow = query.toLowerCase();
    const filtered = qLow
      ? this.options.filter(
          (opt) => opt.label.toLowerCase().includes(qLow) || (opt.code && opt.code.toLowerCase().includes(qLow))
        )
      : this.options.slice();

    const exactExists = this.options.some((opt) => opt.label.toLowerCase() === qLow);

    this.menuEl.innerHTML = '';

    if (this.allowEmpty && !query) {
      const row = document.createElement('div');
      row.className = 'combo-row combo-empty-row';
      row.setAttribute('role', 'option');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'combo-select-btn';
      btn.textContent = this.emptyLabel;
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        this.setValue('');
        this.close();
        this.onSelect('');
      });
      row.appendChild(btn);
      this.menuEl.appendChild(row);
    }

    for (const opt of filtered) {
      const row = document.createElement('div');
      row.className = 'combo-row';
      row.setAttribute('role', 'option');
      if (opt.label.toLowerCase() === qLow) {
        row.classList.add('selected');
        row.setAttribute('aria-selected', 'true');
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'combo-select-btn';

      const leftWrap = document.createElement('span');
      leftWrap.className = 'combo-left-wrap';

      if (opt.code) {
        const codeTag = document.createElement('span');
        codeTag.className = 'combo-code';
        codeTag.textContent = opt.code;
        leftWrap.appendChild(codeTag);
      }

      const lbl = document.createElement('span');
      lbl.className = 'combo-label';
      lbl.textContent = opt.label;
      leftWrap.appendChild(lbl);

      btn.appendChild(leftWrap);

      if (opt.count > 0) {
        const badge = document.createElement('span');
        badge.className = 'combo-count';
        badge.textContent = opt.count;
        btn.appendChild(badge);
      }

      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        this.setValue(opt.label);
        this.close();
        this.onSelect(opt.label);
      });
      row.appendChild(btn);

      if (this.onDelete && opt.removable) {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'combo-del-btn';
        delBtn.title = `Elimina "${opt.label}" dalla lista`;
        delBtn.setAttribute('aria-label', `Elimina ${opt.label}`);
        delBtn.textContent = '×';
        delBtn.addEventListener('mousedown', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          await this.onDelete(opt.label);
        });
        row.appendChild(delBtn);
      }

      this.menuEl.appendChild(row);
    }

    if (query && !exactExists) {
      const nextCode = this.nextCodeProvider ? this.nextCodeProvider(query) : '';
      const row = document.createElement('div');
      row.className = 'combo-row combo-add-row';
      row.setAttribute('role', 'option');
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'combo-select-btn combo-add-btn';
      addBtn.textContent = nextCode
        ? `+ ${this.addPrefix} "${query}" [${nextCode}]`
        : `+ ${this.addPrefix} "${query}"`;
      addBtn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        this.setValue(query);
        this.close();
        this.onAdd(query);
      });
      row.appendChild(addBtn);
      this.menuEl.appendChild(row);
    } else if (!query) {
      const hint = document.createElement('div');
      hint.className = 'combo-footer-hint';
      hint.textContent = 'Digita per aggiungere · clicca × per eliminare · Tab chiude';
      this.menuEl.appendChild(hint);
    }
  }
}
