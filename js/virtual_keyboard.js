// Market POS - On-Screen Virtual Keyboard Manager (Sanal Dokunmatik Klavye)

class VirtualKeyboardManager {
    constructor() {
        this.activeInput = null;
        this.isVisible = false;
        this.isShift = false;
        this.isCaps = false;
        this.layoutMode = 'abc'; // 'abc' | '123'
        this.autoOpenOnFocus = false;
        this.utils = null;

        // Türkçe QWERTY Tuş Dizilimleri
        this.layouts = {
            abc_lower: [
                ['q', 'w', 'e', 'r', 't', 'y', 'u', 'ı', 'o', 'p', 'ğ', 'ü'],
                ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'ş', 'i'],
                ['shift', 'z', 'x', 'c', 'v', 'b', 'n', 'm', 'ö', 'ç', 'backspace'],
                ['mode_123', 'space', 'clear', 'enter', 'close']
            ],
            abc_upper: [
                ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', 'Ğ', 'Ü'],
                ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', 'Ş', 'İ'],
                ['shift', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', 'Ö', 'Ç', 'backspace'],
                ['mode_123', 'space', 'clear', 'enter', 'close']
            ],
            num_symbols: [
                ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
                ['+', '-', '*', '/', '=', '%', '₺', '@', '#', '!', '?'],
                ['(', ')', '.', ',', ':', ';', '_', '"', "'", 'backspace'],
                ['mode_abc', 'space', 'clear', 'enter', 'close']
            ]
        };
    }

    init(utils) {
        this.utils = utils;
        this.autoOpenOnFocus = localStorage.getItem('vkAutoOpen') === 'true';
        this.renderKeyboardDOM();
        this.bindGlobalFocusTracker();
        this.bindHeaderButton();
        this.makeDraggable();
    }

    renderKeyboardDOM() {
        let panel = document.getElementById('virtual-keyboard-panel');
        if (!panel) {
            panel = document.createElement('div');
            panel.id = 'virtual-keyboard-panel';
            panel.className = 'virtual-keyboard-panel';
            document.body.appendChild(panel);
        }

        this.updateKeyboardKeys();
    }

    makeDraggable() {
        const panel = document.getElementById('virtual-keyboard-panel');
        if (!panel) return;
        
        let isDragging = false;
        let startX, startY, startLeft, startTop;

        const dragStart = (e) => {
            const header = e.target.closest('.vk-header');
            if (!header) return; // Only drag if clicking on header
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'BUTTON' || e.target.closest('.vk-auto-toggle') || e.target.closest('button')) return;
            
            isDragging = true;
            header.style.cursor = 'grabbing';
            const clientX = e.type === 'touchstart' ? e.touches[0].clientX : e.clientX;
            const clientY = e.type === 'touchstart' ? e.touches[0].clientY : e.clientY;
            
            // Switch from transform-based centering to absolute left/top for dragging
            if (panel.style.transform !== 'none') {
                const rect = panel.getBoundingClientRect();
                panel.style.transform = 'none';
                panel.style.left = rect.left + 'px';
                panel.style.top = rect.top + 'px';
                panel.style.bottom = 'auto';
            }
            
            const rect = panel.getBoundingClientRect();
            startLeft = rect.left;
            startTop = rect.top;
            startX = clientX;
            startY = clientY;
        };

        const drag = (e) => {
            if (!isDragging) return;
            e.preventDefault();
            const clientX = e.type === 'touchmove' ? e.touches[0].clientX : e.clientX;
            const clientY = e.type === 'touchmove' ? e.touches[0].clientY : e.clientY;
            
            const dx = clientX - startX;
            const dy = clientY - startY;
            
            panel.style.left = (startLeft + dx) + 'px';
            panel.style.top = (startTop + dy) + 'px';
        };

        const dragEnd = () => {
            isDragging = false;
            const header = panel.querySelector('.vk-header');
            if (header) header.style.cursor = 'grab';
        };

        // Attach event listeners directly to panel and document (once)
        panel.addEventListener('mousedown', dragStart);
        document.addEventListener('mouseup', dragEnd);
        document.addEventListener('mousemove', drag);
        
        panel.addEventListener('touchstart', dragStart, {passive: false});
        document.addEventListener('touchend', dragEnd);
        document.addEventListener('touchmove', drag, {passive: false});
    }

    updateKeyboardKeys() {
        const panel = document.getElementById('virtual-keyboard-panel');
        if (!panel) return;

        let currentLayout = this.layouts.abc_lower;
        if (this.layoutMode === '123') {
            currentLayout = this.layouts.num_symbols;
        } else if (this.isShift || this.isCaps) {
            currentLayout = this.layouts.abc_upper;
        }

        panel.innerHTML = `
            <div class="vk-header">
                <div class="vk-title">
                    <span class="material-symbols-rounded" style="font-size:16px; color:var(--primary-color);">keyboard</span>
                    <span id="vk-target-label" style="font-size:12px; font-weight:700; color:var(--text-main);">Sanal Dokunmatik Klavye</span>
                </div>
                <div style="display:flex; gap:6px; align-items:center;">
                    <label class="vk-auto-toggle" title="Metin alanlarına tıklanınca klavyeyi otomatik aç">
                        <input type="checkbox" id="vk-auto-open-cb" ${this.autoOpenOnFocus ? 'checked' : ''}>
                        <span>Otomatik Aç</span>
                    </label>
                    <button type="button" class="vk-btn-close-header" id="vk-btn-header-close" title="Klavyeyi Kapat">
                        <span class="material-symbols-rounded" style="font-size:18px;">close</span>
                    </button>
                </div>
            </div>
            <div class="vk-body">
                ${currentLayout.map(row => `
                    <div class="vk-row">
                        ${row.map(key => this.renderKeyButton(key)).join('')}
                    </div>
                `).join('')}
            </div>
        `;

        this.bindKeyEvents();
    }

    renderKeyButton(key) {
        switch (key) {
            case 'shift':
                const shiftActive = this.isShift || this.isCaps ? 'active' : '';
                return `<button type="button" class="vk-btn vk-btn-shift ${shiftActive}" data-action="shift" title="Büyük/Küçük Harf">
                    <span class="material-symbols-rounded">arrow_upward</span> Shift
                </button>`;
            case 'backspace':
                return `<button type="button" class="vk-btn vk-btn-backspace" data-action="backspace" title="Sil">
                    <span class="material-symbols-rounded">backspace</span> Sil
                </button>`;
            case 'space':
                return `<button type="button" class="vk-btn vk-btn-space" data-action="space" title="Boşluk">Boşluk</button>`;
            case 'clear':
                return `<button type="button" class="vk-btn vk-btn-clear" data-action="clear" title="Temizle">Temizle</button>`;
            case 'enter':
                return `<button type="button" class="vk-btn vk-btn-enter" data-action="enter" title="Tamam / Enter">
                    <span class="material-symbols-rounded">subdirectory_arrow_left</span> Tamam
                </button>`;
            case 'close':
                return `<button type="button" class="vk-btn vk-btn-close" data-action="close" title="Kapat">
                    <span class="material-symbols-rounded">keyboard_hide</span>
                </button>`;
            case 'mode_123':
                return `<button type="button" class="vk-btn vk-btn-mode" data-action="mode_123">123 #+=</button>`;
            case 'mode_abc':
                return `<button type="button" class="vk-btn vk-btn-mode" data-action="mode_abc">ABC</button>`;
            default:
                return `<button type="button" class="vk-btn vk-btn-char" data-char="${key}">${key}</button>`;
        }
    }

    bindKeyEvents() {
        const panel = document.getElementById('virtual-keyboard-panel');
        if (!panel) return;

        // Klavyeye basılırken hedef metin kutusunun odaklanmasını (focus) kaybetmesini engelle
        const preventFocusLoss = (e) => {
            const tag = e.target.tagName;
            if (tag !== 'INPUT' && tag !== 'LABEL') {
                e.preventDefault();
            }
        };

        panel.onmousedown = preventFocusLoss;
        panel.ontouchstart = preventFocusLoss;

        // Harf / Rakam Butonları
        panel.querySelectorAll('.vk-btn-char').forEach(btn => {
            btn.onclick = (e) => {
                e.preventDefault();
                const char = btn.getAttribute('data-char');
                this.insertChar(char);
                if (this.isShift && !this.isCaps) {
                    this.isShift = false;
                    this.updateKeyboardKeys();
                }
            };
        });

        // Aksiyon Butonları
        panel.querySelectorAll('.vk-btn').forEach(btn => {
            const action = btn.getAttribute('data-action');
            if (!action) return;

            btn.onclick = (e) => {
                e.preventDefault();
                switch (action) {
                    case 'shift':
                        if (this.isShift) {
                            this.isCaps = !this.isCaps;
                            this.isShift = false;
                        } else {
                            this.isShift = true;
                        }
                        this.updateKeyboardKeys();
                        break;
                    case 'backspace':
                        this.handleBackspace();
                        break;
                    case 'space':
                        this.insertChar(' ');
                        break;
                    case 'clear':
                        this.handleClear();
                        break;
                    case 'enter':
                        this.handleEnter();
                        break;
                    case 'close':
                        this.hide();
                        break;
                    case 'mode_123':
                        this.layoutMode = '123';
                        this.updateKeyboardKeys();
                        break;
                    case 'mode_abc':
                        this.layoutMode = 'abc';
                        this.updateKeyboardKeys();
                        break;
                }
            };
        });

        // Otomatik açılma checkbox
        const autoCb = document.getElementById('vk-auto-open-cb');
        if (autoCb) {
            autoCb.onchange = (e) => {
                this.autoOpenOnFocus = e.target.checked;
                localStorage.setItem('vkAutoOpen', this.autoOpenOnFocus ? 'true' : 'false');
            };
        }

        // Kapatma butonu (header)
        const headerCloseBtn = document.getElementById('vk-btn-header-close');
        if (headerCloseBtn) {
            headerCloseBtn.onclick = () => this.hide();
        }
    }

    bindGlobalFocusTracker() {
        document.addEventListener('focusin', (e) => {
            const target = e.target;
            if (!target) return;

            const isInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA';
            const isReadonly = target.readOnly || target.disabled;
            const isButton = target.type === 'button' || target.type === 'submit' || target.type === 'checkbox';

            if (isInput && !isReadonly && !isButton) {
                this.activeInput = target;
                this.updateTargetLabel();

                if (this.autoOpenOnFocus && !this.isVisible) {
                    this.show();
                }
            }
        });
    }

    bindHeaderButton() {
        const toggleBtn = document.getElementById('btn-toggle-virtual-keyboard');
        if (toggleBtn) {
            toggleBtn.onclick = () => {
                this.toggle();
            };
        }
    }

    updateTargetLabel() {
        const labelEl = document.getElementById('vk-target-label');
        if (!labelEl) return;

        if (this.activeInput && document.body.contains(this.activeInput)) {
            const placeholder = this.activeInput.placeholder || this.activeInput.id || 'Metin Kutusu';
            labelEl.textContent = `Yazılıyor: ${placeholder}`;
        } else {
            labelEl.textContent = 'Sanal Dokunmatik Klavye';
        }
    }

    ensureActiveInput() {
        if (this.activeInput && document.body.contains(this.activeInput) && !this.activeInput.disabled && !this.activeInput.readOnly) {
            if (document.activeElement !== this.activeInput) {
                try { this.activeInput.focus(); } catch (e) {}
            }
            return true;
        }

        // Aktif input yoksa varsayılan olarak barkod/ürün arama kutusuna odaklan
        const defaultInput = document.getElementById('barcode-input') || document.querySelector('input[type="text"]:not([readonly])');
        if (defaultInput) {
            this.activeInput = defaultInput;
            if (document.activeElement !== this.activeInput) {
                try { this.activeInput.focus(); } catch (e) {}
            }
            this.updateTargetLabel();
            return true;
        }
        return false;
    }

    insertChar(char) {
        if (!this.ensureActiveInput()) return;

        const input = this.activeInput;
        let start = input.value.length;
        let end = input.value.length;

        try {
            if (typeof input.selectionStart === 'number') {
                start = input.selectionStart;
                end = input.selectionEnd;
            }
        } catch (e) {}

        const val = input.value || '';
        const newVal = val.substring(0, start) + char + val.substring(end);
        input.value = newVal;

        try {
            input.setSelectionRange(start + char.length, start + char.length);
        } catch (e) {}

        this.dispatchInputEvents(input);
    }

    handleBackspace() {
        if (!this.ensureActiveInput()) return;

        const input = this.activeInput;
        let start = input.value.length;
        let end = input.value.length;

        try {
            if (typeof input.selectionStart === 'number') {
                start = input.selectionStart;
                end = input.selectionEnd;
            }
        } catch (e) {}

        const val = input.value || '';
        if (start === end) {
            if (start > 0) {
                input.value = val.substring(0, start - 1) + val.substring(start);
                try { input.setSelectionRange(start - 1, start - 1); } catch (e) {}
            }
        } else {
            input.value = val.substring(0, start) + val.substring(end);
            try { input.setSelectionRange(start, start); } catch (e) {}
        }

        this.dispatchInputEvents(input);
    }

    handleClear() {
        if (!this.ensureActiveInput()) return;
        this.activeInput.value = '';
        this.dispatchInputEvents(this.activeInput);
    }

    handleEnter() {
        if (!this.ensureActiveInput()) return;
        const input = this.activeInput;

        // Keydown & Keypress Enter olaylarını simüle et
        const keydownEvent = new KeyboardEvent('keydown', {
            key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true
        });
        const keypressEvent = new KeyboardEvent('keypress', {
            key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true
        });

        input.dispatchEvent(keydownEvent);
        input.dispatchEvent(keypressEvent);

        this.dispatchInputEvents(input);

        // Arama veya miktar alanlarında klavyeyi açık tut
        if (input.id !== 'barcode-input' && input.id !== 'manual-weight-input') {
            this.hide();
        }
    }

    dispatchInputEvents(input) {
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    show() {
        const panel = document.getElementById('virtual-keyboard-panel');
        if (panel) {
            panel.classList.add('active');
            this.isVisible = true;
            document.body.classList.add('vk-active');

            this.ensureActiveInput();
        }
    }

    hide() {
        const panel = document.getElementById('virtual-keyboard-panel');
        if (panel) {
            panel.classList.remove('active');
            this.isVisible = false;
            document.body.classList.remove('vk-active');
        }
    }

    toggle() {
        if (this.isVisible) {
            this.hide();
        } else {
            this.show();
        }
    }
}

const virtualKeyboardManager = new VirtualKeyboardManager();
module.exports = virtualKeyboardManager;
