// Market POS - Utility Functions
const { ipcRenderer } = require('electron');

function debounce(func, timeout = 300) {
    let timer;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => { func.apply(this, args); }, timeout);
    };
}

function showToast(message, type = "success") {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    let icon = 'check_circle';
    if (type === 'error') icon = 'error';
    if (type === 'warning') icon = 'warning';
    if (type === 'info') icon = 'info';

    toast.innerHTML = `
        <span class="material-symbols-rounded">${icon}</span>
        <span>${message}</span>
    `;

    container.appendChild(toast);

    if (document.body.classList.contains('performance-mode')) {
        setTimeout(() => toast.remove(), 2500);
    } else {
        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateY(20px)';
            toast.style.transition = 'all 0.3s ease';
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }
}

function showCustomConfirm(title, message, onConfirm, confirmText = "Evet, Sil", cancelText = "Hayır", isDanger = true) {
    const confirmModal = document.getElementById('confirm-modal');
    const confirmTitle = document.getElementById('confirm-title');
    const confirmMessage = document.getElementById('confirm-message');
    const confirmBtn = document.getElementById('confirm-yes');
    const cancelBtn = document.getElementById('confirm-no');

    if (!confirmModal || !confirmTitle || !confirmMessage || !confirmBtn || !cancelBtn) {
        if (confirm(message)) onConfirm();
        return;
    }

    confirmTitle.textContent = title;
    confirmMessage.textContent = message;
    
    // Buton metinlerini güncelle
    confirmBtn.textContent = confirmText;
    cancelBtn.textContent = cancelText;

    // Buton stilini güncelle
    if (isDanger) {
        confirmBtn.style.backgroundColor = 'var(--danger)';
    } else {
        confirmBtn.style.backgroundColor = 'var(--primary-color)';
    }

    confirmModal.classList.add('active');

    confirmBtn.onclick = () => {
        confirmModal.classList.remove('active');
        onConfirm();
    };

    cancelBtn.onclick = () => {
        confirmModal.classList.remove('active');
    };
}

function playBeep(type = 'success') {
    try {
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const oscillator = audioCtx.createOscillator();
        const gainNode = audioCtx.createGain();
        
        oscillator.connect(gainNode);
        gainNode.connect(audioCtx.destination);
        
        if (type === 'error') {
            // Hata tonu: Sawtooth dalgası, 150 Hz, 0.3 saniye
            oscillator.type = 'sawtooth';
            oscillator.frequency.setValueAtTime(150, audioCtx.currentTime);
            gainNode.gain.setValueAtTime(0.12, audioCtx.currentTime);
            gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.3);
            oscillator.start(audioCtx.currentTime);
            oscillator.stop(audioCtx.currentTime + 0.3);
        } else if (type === 'success') {
            // Başarı tonu: Sine dalgası, 800 Hz, 0.08 saniye
            oscillator.type = 'sine';
            oscillator.frequency.setValueAtTime(800, audioCtx.currentTime);
            gainNode.gain.setValueAtTime(0.08, audioCtx.currentTime);
            gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.08);
            oscillator.start(audioCtx.currentTime);
            oscillator.stop(audioCtx.currentTime + 0.08);
        }
    } catch (e) {
        console.error("Ses çalma hatası:", e);
    }
}

function showCustomPrompt(title, message, defaultValue = "", onConfirm) {
    const promptModal = document.getElementById('prompt-modal');
    const promptTitle = document.getElementById('prompt-title');
    const promptMessage = document.getElementById('prompt-message');
    const promptInput = document.getElementById('prompt-input');
    const promptOkBtn = document.getElementById('prompt-ok-btn');
    const promptCancelBtn = document.getElementById('prompt-cancel-btn');

    if (!promptModal || !promptInput || !promptOkBtn || !promptCancelBtn) {
        return;
    }

    if (promptTitle) promptTitle.textContent = title || "Girdi";
    if (promptMessage) promptMessage.textContent = message || "Değer girin:";
    promptInput.value = defaultValue || "";

    promptModal.classList.add('active');
    setTimeout(() => {
        promptInput.focus();
        promptInput.select();
    }, 100);

    const handleConfirm = () => {
        const val = promptInput.value.trim();
        promptModal.classList.remove('active');
        if (val && typeof onConfirm === 'function') {
            onConfirm(val);
        }
    };

    promptOkBtn.onclick = handleConfirm;

    promptInput.onkeydown = (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            handleConfirm();
        } else if (e.key === 'Escape') {
            promptModal.classList.remove('active');
        }
    };

    promptCancelBtn.onclick = () => {
        promptModal.classList.remove('active');
    };
}

module.exports = { debounce, showToast, showCustomConfirm, showCustomPrompt, playBeep };
