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

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(20px)';
        toast.style.transition = 'all 0.3s ease';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

function showCustomConfirm(title, message, onConfirm) {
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
    confirmModal.classList.add('active');

    confirmBtn.onclick = () => {
        confirmModal.classList.remove('active');
        onConfirm();
    };

    cancelBtn.onclick = () => {
        confirmModal.classList.remove('active');
    };
}

module.exports = { debounce, showToast, showCustomConfirm };
