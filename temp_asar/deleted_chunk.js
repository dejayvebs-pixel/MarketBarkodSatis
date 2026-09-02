function renderCashiersList() {
    const container = document.getElementById('cashiers-list-container');
    const addBtn = document.getElementById('add-cashier-btn');
    if (!container) return;
    
    const isAdmin = isActiveCashierAdmin();
    
    // Yeni kasiyer ekleme butonunu yönetici durumuna göre göster/gizle
    if (addBtn) {
        addBtn.style.display = (cashiers.length === 0 || isAdmin) ? 'flex' : 'none';
    }
    
    if (cashiers.length === 0) {
        container.innerHTML = `<div id="cashiers-empty-msg" style="text-align:center; padding:15px; color:var(--text-muted); font-size:12px;">Henüz kasiyer eklenmemiş.</div>`;
        return;
    }
    
    container.innerHTML = cashiers.map((c, index) => {
        const isActive = c.name === activeCashierName;
        const roleLabel = c.role === 'admin' ? 'Yönetici' : 'Kasiyer';
        
        let actionButtons = '';
        
        // Şifre değiştirme butonu sadece aktif kasiyerin kendisinde gösterilir
        if (isActive) {
            actionButtons += `
                <button type="button" class="btn" onclick="window.openPinChangeModal()" style="padding:3px 8px; font-size:10px; height:24px; border-radius:6px; background-color:rgba(99,102,241,0.1); border:1px solid var(--accent-color); color:var(--accent-color); cursor:pointer; display:flex; align-items:center; gap:2px;">
                    <span class="material-symbols-rounded" style="font-size:12px;">lock_reset</span>Şifre Değiştir
                </button>
            `;
        }
        
        // Geçiş butonu aktif olmayan kasiyerlerde gösterilir
        if (!isActive) {
            actionButtons += `
                <button type="button" class="btn btn-primary" onclick="window.switchToCashier(${index})" style="padding:3px 8px; font-size:10px; height:24px; border-radius:6px; background-color:var(--primary-color); border:none; color:white; cursor:pointer; display:flex; align-items:center; gap:2px;">
                    <span class="material-symbols-rounded" style="font-size:12px;">swap_horiz</span>Geç
                </button>
            `;
        }
        
        // Düzenleme butonu: Yönetici veya kendisi ise ismi düzenleyebilir
        if (isAdmin || isActive) {
            actionButtons += `
                <button type="button" class="btn" onclick="window.editCashierName(${index})" style="padding:0; height:24px; width:24px; background:rgba(99,102,241,0.1); color:var(--accent-color); border:1px solid var(--accent-color); border-radius:6px; display:flex; align-items:center; justify-content:center; cursor:pointer;" title="İsim Düzenle">
                    <span class="material-symbols-rounded" style="font-size:14px;">edit</span>
                </button>
            `;
        }

        // Silme butonu sadece yöneticiye gösterilir ve yönetici kendisini silemez
        if (isAdmin && !isActive) {
            actionButtons += `
                <button type="button" class="btn" onclick="window.deleteCashier(${index})" style="padding:0; height:24px; width:24px; background:rgba(239,68,68,0.1); color:var(--danger); border:1px solid var(--danger); border-radius:6px; display:flex; align-items:center; justify-content:center; cursor:pointer;">
                    <span class="material-symbols-rounded" style="font-size:14px;">delete</span>
                </button>
            `;
        }
        
        return `
            <div class="cashier-row ${isActive ? 'active-cashier' : ''}">
                <div style="display:flex; align-items:center; gap:8px;">
                    <div style="width:28px; height:28px; background:${isActive ? 'var(--primary-color)' : 'var(--surface-light)'}; color:${isActive ? 'white' : 'var(--text-muted)'}; border-radius:50%; display:flex; align-items:center; justify-content:center;">
                        <span class="material-symbols-rounded" style="font-size:16px;">person</span>
                    </div>
                    <div>
                        <div style="font-weight:700; color:var(--text-main); display:flex; align-items:center; gap:4px;">
                            ${c.name}
                            <span style="font-size:9px; background:${c.role === 'admin' ? 'rgba(245, 158, 11, 0.15)' : 'rgba(255,255,255,0.05)'}; color:${c.role === 'admin' ? '#f59e0b' : 'var(--text-muted)'}; padding:1px 4px; border-radius:4px; font-weight:600;">${roleLabel}</span>
                            ${isActive ? '<span class="cashier-active-badge">AKTİF</span>' : ''}
                        </div>
                        <div style="font-size:10px; color:var(--text-muted);">PIN: ****</div>
                    </div>
                </div>
                <div style="display:flex; gap:4px; align-items:center;">
                    ${actionButtons}
                </div>
            </div>
        `;
    }).join('');
}

