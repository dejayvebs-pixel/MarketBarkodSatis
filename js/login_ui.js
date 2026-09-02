// Market POS - Login UI Controller

class LoginUIController {
    constructor() {
        this.ipcRenderer = null;
        this.utils = null;
        this.isAuthenticated = false;
        this.currentUser = null;
        this.currentRole = 'admin'; // default
    }

    async init(ipcRenderer, utils) {
        this.ipcRenderer = ipcRenderer;
        this.utils = utils;

        this.bindEvents();
        
        const urlParams = new URLSearchParams(window.location.search);
        const autoLoginUserId = urlParams.get('userId');
        
        if (autoLoginUserId) {
            try {
                const cashiers = await this.ipcRenderer.invoke('get-all-users');
                const user = cashiers.find(c => String(c.id) === String(autoLoginUserId));
                if (user) {
                    this.isAuthenticated = true;
                    this.currentUser = user;
                    window.currentUser = user;
                    
                    const sidebarName = document.getElementById('sidebar-user-name');
                    const sidebarRole = document.querySelector('.user-info .role');
                    if (sidebarName) sidebarName.textContent = user.name || user.username;
                    if (sidebarRole) sidebarRole.textContent = user.role === 'admin' ? 'Yönetici' : 'Personel';
                    
                    this.hideLoginModal();
                    document.dispatchEvent(new CustomEvent('user-logged-in', { detail: user }));
                    return;
                }
            } catch(e) {
                console.error("Auto login error:", e);
            }
        }
        
        // Başlangıçta giriş yapılmadığı için modalı göster
        this.showLoginModal();
    }

    bindEvents() {
        const loginForm = document.getElementById('login-form');
        const tabAdmin = document.getElementById('tab-login-admin');
        const tabCashier = document.getElementById('tab-login-cashier');
        
        if (tabAdmin) {
            tabAdmin.onclick = () => this.switchRole('admin');
        }
        
        if (tabCashier) {
            tabCashier.onclick = () => this.switchRole('cashier');
        }
        
        if (loginForm) {
            loginForm.onsubmit = (e) => {
                e.preventDefault();
                this.handleLogin();
            };
        }
    }
    
    switchRole(role) {
        this.currentRole = role;
        const tabAdmin = document.getElementById('tab-login-admin');
        const tabCashier = document.getElementById('tab-login-cashier');
        
        if (role === 'admin') {
            if (tabAdmin) {
                tabAdmin.style.background = 'var(--primary-color)';
                tabAdmin.style.color = 'white';
                tabAdmin.style.boxShadow = '0 4px 10px rgba(16, 185, 129, 0.3)';
            }
            if (tabCashier) {
                tabCashier.style.background = 'transparent';
                tabCashier.style.color = 'var(--text-muted)';
                tabCashier.style.boxShadow = 'none';
            }
        } else {
            if (tabCashier) {
                tabCashier.style.background = 'var(--primary-color)';
                tabCashier.style.color = 'white';
                tabCashier.style.boxShadow = '0 4px 10px rgba(16, 185, 129, 0.3)';
            }
            if (tabAdmin) {
                tabAdmin.style.background = 'transparent';
                tabAdmin.style.color = 'var(--text-muted)';
                tabAdmin.style.boxShadow = 'none';
            }
        }
    }

    async handleLogin() {
        const usernameInput = document.getElementById('login-username');
        const passwordInput = document.getElementById('login-password');
        const statusMsgEl = document.getElementById('login-status-msg');
        const rememberMeCb = document.getElementById('login-remember-me');
        
        const username = usernameInput?.value?.trim();
        const password = passwordInput?.value?.trim();

        if (!username || !password) {
            if (statusMsgEl) {
                statusMsgEl.textContent = "Lütfen kullanıcı adı ve şifrenizi girin.";
                statusMsgEl.style.display = "block";
            }
            return;
        }

        const res = await this.ipcRenderer.invoke('login-user', { username, password, role: this.currentRole });
        if (res && res.valid) {
            this.isAuthenticated = true;
            this.currentUser = res.user;
            window.currentUser = res.user; // Expose globally for permissions check
            
            // Beni Hatırla kontrolü ve kullanıcı adı kaydı
            const shouldRemember = rememberMeCb ? rememberMeCb.checked : false;
            if (shouldRemember) {
                localStorage.setItem('rememberMe', 'true');
                localStorage.setItem('rememberedUsername', username);
                localStorage.setItem('rememberedRole', this.currentRole);
            } else {
                localStorage.setItem('rememberMe', 'false');
                localStorage.removeItem('rememberedUsername');
                localStorage.removeItem('rememberedRole');
            }

            // Update Sidebar User Info
            const sidebarName = document.getElementById('sidebar-user-name');
            const sidebarRole = document.querySelector('.user-info .role');
            if (sidebarName) sidebarName.textContent = res.user.name || res.user.username;
            if (sidebarRole) sidebarRole.textContent = res.user.role === 'admin' ? 'Yönetici' : 'Personel';
            
            if (this.utils) this.utils.showToast("Giriş başarılı, hoş geldiniz!", "success");
            this.hideLoginModal();
            
            if (passwordInput) passwordInput.value = '';

            // Trigger an event so renderer can adjust UI based on permissions
            document.dispatchEvent(new CustomEvent('user-logged-in', { detail: res.user }));
        } else {
            if (statusMsgEl) {
                statusMsgEl.textContent = res ? res.message : "Kullanıcı adı veya şifre hatalı!";
                statusMsgEl.style.display = "block";
            }
            if (this.utils) this.utils.showToast("Kullanıcı adı veya şifre hatalı!", "error");
        }
    }

    showLoginModal() {
        const modal = document.getElementById('login-modal');
        if (modal) {
            modal.classList.add('active');
            
            const rememberMeCb = document.getElementById('login-remember-me');
            const usernameInput = document.getElementById('login-username');
            const passwordInput = document.getElementById('login-password');
            const statusMsgEl = document.getElementById('login-status-msg');

            if (statusMsgEl) statusMsgEl.style.display = 'none';

            const isRemembered = localStorage.getItem('rememberMe') !== 'false';
            const savedUsername = localStorage.getItem('rememberedUsername') || '';
            const savedRole = localStorage.getItem('rememberedRole') || 'admin';

            if (rememberMeCb) {
                rememberMeCb.checked = isRemembered;
            }

            if (isRemembered && savedUsername) {
                if (usernameInput) usernameInput.value = savedUsername;
                this.switchRole(savedRole);
                // Kullanıcı adı hazır olduğu için direkt şifre kutusuna odaklan
                setTimeout(() => {
                    if (passwordInput) {
                        passwordInput.value = '';
                        passwordInput.focus();
                    }
                }, 100);
            } else {
                setTimeout(() => {
                    if (usernameInput) usernameInput.focus();
                }, 100);
            }
        }
    }

    hideLoginModal() {
        const modal = document.getElementById('login-modal');
        if (modal) modal.classList.remove('active');
    }
}

const loginUIController = new LoginUIController();
module.exports = loginUIController;
