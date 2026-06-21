// Market POS - Notification Management
let notifications = JSON.parse(localStorage.getItem('notifications') || '[]');

function addNotification(message, type = 'info') {
    const notif = {
        id: Date.now(),
        message: message,
        time: new Date().toISOString(),
        type: type,
        read: false
    };

    notifications.unshift(notif);
    if (notifications.length > 50) notifications.pop();
    
    localStorage.setItem('notifications', JSON.stringify(notifications));
    updateNotificationBadge();
    renderNotifications();
}

function updateNotificationBadge() {
    const badge = document.getElementById('notif-badge');
    if (!badge) return;
    
    const unreadCount = notifications.filter(n => !n.read).length;
    if (unreadCount > 0) {
        badge.textContent = unreadCount > 9 ? '9+' : unreadCount;
        badge.style.display = 'flex';
    } else {
        badge.style.display = 'none';
    }
}

function renderNotifications() {
    const list = document.getElementById('notif-list');
    if (!list) return;

    if (notifications.length === 0) {
        list.innerHTML = '<div class="empty-notif">Bildirim yok</div>';
        return;
    }

    list.innerHTML = notifications.map(n => {
        let icon = 'info';
        let className = '';
        if (n.type === 'sale') { icon = 'shopping_cart'; className = 'sale'; }
        if (n.type === 'delete') { icon = 'delete'; className = 'delete'; }
        if (n.type === 'sync') { icon = 'sync'; className = 'sync'; }

        const time = new Date(n.time);
        const timeStr = time.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

        return `
            <div class="notif-item ${className} ${n.read ? 'read' : ''}" data-id="${n.id}">
                <div class="notif-icon">
                    <span class="material-symbols-rounded" style="font-size: 18px;">${icon}</span>
                </div>
                <div class="notif-content">
                    <div class="notif-message">${n.message}</div>
                    <div class="notif-time">${timeStr}</div>
                </div>
            </div>
        `;
    }).join('');
}

function clearAllNotifications() {
    notifications = [];
    localStorage.setItem('notifications', JSON.stringify(notifications));
    updateNotificationBadge();
    renderNotifications();
}

function markAllAsRead() {
    notifications.forEach(n => n.read = true);
    localStorage.setItem('notifications', JSON.stringify(notifications));
    updateNotificationBadge();
    renderNotifications();
}

module.exports = { 
    addNotification, 
    updateNotificationBadge, 
    renderNotifications, 
    clearAllNotifications, 
    markAllAsRead 
};
