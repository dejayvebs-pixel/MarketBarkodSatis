// Market POS - Robust Unified Renderer
const { ipcRenderer } = require('electron');

if (!window.JsBarcode) {
    try {
        window.JsBarcode = require('./assets/js/JsBarcode.all.min.js');
    } catch (e) {
        console.error("Failed to require JsBarcode:", e);
    }
}

// 1. GLOBAL ERROR HANDLING
window.onerror = (msg, url, line) => {
    console.error(`Error: ${msg} at ${line}`);
    alert(`Bir hata oluştu: ${msg}\nSatır: ${line}`);
    return false;
};

window.addEventListener('unhandledrejection', (event) => {
    console.error('Unhandled rejection:', event.reason);
    alert(`Bir hata oluştu (Promise): ${event.reason}`);
});

// 2. MODULE IMPORTS
let utils, notifs, cartManager, invManager, uiManager, actions, scaleManager, virtualKeyboardManager, loginUIController;
try {
    utils = require('./js/utils');
    notifs = require('./js/notifications');
    cartManager = require('./js/cart');
    invManager = require('./js/inventory');
    uiManager = require('./js/ui');
    actions = require('./js/actions');
    scaleManager = require('./js/scale_manager');
    virtualKeyboardManager = require('./js/virtual_keyboard');
    loginUIController = require('./js/login_ui');
} catch (e) {
    alert("Modül yükleme hatası: " + e.message);
}

// 3. GLOBAL STATE
let dbProducts = [];
let quickGroups = { "Genel": [] };
let activeSettingsGroup = "Genel";
let currentKdvRate = 20;
let inventoryPage = 1;
let currentFilters = { query: '', stockStatus: 'all', category: 'all', dateRange: 'all', sortCol: 'createdAt', sortDir: 'desc', minPrice: '', maxPrice: '' };
let currentExtraBarcodes = [];
let touchQuantityMultiplier = 1;
let numpadBuffer = "";
let isRefundMode = false;
let suspendedCarts = [];
try {
    suspendedCarts = JSON.parse(localStorage.getItem('suspendedCarts')) || [];
} catch (e) {
    suspendedCarts = [];
}
let selectedProductsForLabel = new Set();
let cashiers = [];
let activeCashierName = '';
let dbInvoices = [];
let currentInvoiceFilters = { query: '' };
let invoiceItems = [];
let editingInvoiceId = null;

// ---------------------------------------------------------
// 4. EXPOSED FUNCTIONS (Attach to window for HTML access)
// ---------------------------------------------------------
let salesChartInstance = null;
window.drawSalesChart = (labels, values, counts, profitValues) => {
    const canvas = document.getElementById('salesChart');
    if (!canvas) return;

    if (salesChartInstance) {
        salesChartInstance.destroy();
    }

    if (labels.length === 0) {
        return;
    }

    salesChartInstance = new window.Chart(canvas, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [
                {
                    label: 'Ciro (₺)',
                    data: values,
                    backgroundColor: 'rgba(16, 185, 129, 0.7)',
                    borderColor: 'rgba(16, 185, 129, 1)',
                    borderWidth: 1,
                    borderRadius: 4
                },
                {
                    label: 'Kar (₺)',
                    data: profitValues,
                    backgroundColor: 'rgba(59, 130, 246, 0.7)',
                    borderColor: 'rgba(59, 130, 246, 1)',
                    borderWidth: 1,
                    borderRadius: 4
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: 'top', labels: { color: '#a0a0a0' } }
            },
            scales: {
                y: { 
                    beginAtZero: true, 
                    grid: { color: 'rgba(160, 160, 160, 0.1)' },
                    ticks: { color: '#a0a0a0' }
                },
                x: { 
                    grid: { display: false },
                    ticks: { color: '#a0a0a0' }
                }
            }
        }
    });
};

function formatLocalDateInput(d) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function parseLocalDateInput(str, isEnd = false) {
    if (!str) return null;
    const parts = str.split('-').map(Number);
    if (parts.length < 3) return null;
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    if (isEnd) {
        d.setHours(23, 59, 59, 999);
    } else {
        d.setHours(0, 0, 0, 0);
    }
    return d;
}

function getReportDateRange() {
    const preset = document.getElementById('report-period-filter')?.value || '7days';
    const startInput = document.getElementById('report-start-date');
    const endInput = document.getElementById('report-end-date');

    const now = new Date();
    let startDate = new Date();
    let endDate = new Date(now);

    if (preset === 'today') {
        startDate.setHours(0, 0, 0, 0);
        endDate.setHours(23, 59, 59, 999);
    } else if (preset === 'yesterday') {
        startDate.setDate(startDate.getDate() - 1);
        startDate.setHours(0, 0, 0, 0);
        endDate.setDate(endDate.getDate() - 1);
        endDate.setHours(23, 59, 59, 999);
    } else if (preset === '3days') {
        startDate.setDate(startDate.getDate() - 3);
        startDate.setHours(0, 0, 0, 0);
        endDate.setHours(23, 59, 59, 999);
    } else if (preset === '7days') {
        startDate.setDate(startDate.getDate() - 7);
        startDate.setHours(0, 0, 0, 0);
        endDate.setHours(23, 59, 59, 999);
    } else if (preset === 'month') {
        startDate = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
        endDate.setHours(23, 59, 59, 999);
    } else if (preset === 'all') {
        startDate = new Date(2000, 0, 1, 0, 0, 0, 0);
        endDate = new Date(2099, 11, 31, 23, 59, 59, 999);
    } else if (preset === 'custom') {
        if (startInput && startInput.value) {
            const s = parseLocalDateInput(startInput.value, false);
            if (s) startDate = s;
        } else {
            startDate.setHours(0, 0, 0, 0);
        }
        if (endInput && endInput.value) {
            const e = parseLocalDateInput(endInput.value, true);
            if (e) endDate = e;
        } else {
            endDate.setHours(23, 59, 59, 999);
        }
    }

    if (preset !== 'custom' && startInput && endInput) {
        startInput.value = formatLocalDateInput(startDate);
        endInput.value = formatLocalDateInput(endDate);
    }

    return { startDate, endDate, preset };
}

window.renderReports = async () => {
    try {
        const sales = await ipcRenderer.invoke('get-sales') || [];
        const { startDate, endDate, preset } = getReportDateRange();
        const cashierFilterVal = document.getElementById('report-cashier-filter')?.value || 'all';
        const paymentFilterVal = document.getElementById('report-payment-filter')?.value || 'all';
        
        // Dynamically populate report-cashier-filter options while preserving selection
        const cashierFilter = document.getElementById('report-cashier-filter');
        if (cashierFilter) {
            const currentSelected = cashierFilter.value || 'all';
            const salesCashiers = [...new Set(sales.map(s => s.cashier).filter(Boolean))];
            const registeredCashiers = cashiers.map(c => c.name);
            const allCashierNames = [...new Set(['Mobil Şube', ...registeredCashiers, ...salesCashiers])].sort();
            
            let optionsHtml = `<option value="all" ${currentSelected === 'all' ? 'selected' : ''}>Tümü</option>`;
            allCashierNames.forEach(name => {
                optionsHtml += `<option value="${name}" ${currentSelected === name ? 'selected' : ''}>${name}</option>`;
            });
            optionsHtml += `<option value="no_cashier" ${currentSelected === 'no_cashier' ? 'selected' : ''}>Kasiyersiz İşlemler</option>`;
            
            cashierFilter.innerHTML = optionsHtml;
        }

        let filteredSales = sales.filter(x => {
            if (!x.timestamp) return false;
            const d = new Date(x.timestamp);
            return d >= startDate && d <= endDate;
        });

        // Cashier filtering
        if (cashierFilterVal === 'no_cashier') {
            filteredSales = filteredSales.filter(x => !x.cashier);
        } else if (cashierFilterVal !== 'all') {
            filteredSales = filteredSales.filter(x => x.cashier === cashierFilterVal);
        }

        // Payment Method filtering
        if (paymentFilterVal !== 'all') {
            filteredSales = filteredSales.filter(x => {
                const method = x.paymentMethod || 'Nakit';
                if (paymentFilterVal === 'Nakit') {
                    return method === 'Nakit' || method === 'Nakit (İADE)';
                }
                if (paymentFilterVal === 'POS') {
                    return method === 'POS' || method === 'POS (İADE)';
                }
                if (paymentFilterVal === 'Nakit+POS') {
                    return method.includes('Nakit+POS');
                }
                if (paymentFilterVal === 'Veresiye') {
                    return method.includes('Veresiye');
                }
                return true;
            });
        }

        // Summary Calculations
        const totalSalesSum = filteredSales.reduce((sum, x) => sum + (x.total_amount || 0), 0);
        const totalSalesCount = filteredSales.length;
        const totalItemsCount = filteredSales.reduce((sum, x) => {
            const items = x.items || [];
            return sum + items.reduce((iSum, i) => iSum + (parseFloat(i.quantity) || 0), 0);
        }, 0);

        const totalKdvSum = filteredSales.reduce((sum, x) => {
            const items = x.items || [];
            const saleGross = items.reduce((iSum, i) => iSum + ((parseFloat(i.price) || 0) * (parseFloat(i.quantity) || 0)), 0);
            const saleKdvRaw = items.reduce((kSum, i) => {
                const itemTotal = (parseFloat(i.price) || 0) * (parseFloat(i.quantity) || 0);
                const kdvRate = i.kdv !== undefined ? i.kdv : currentKdvRate;
                const itemBase = itemTotal / (1 + kdvRate / 100);
                return kSum + (itemTotal - itemBase);
            }, 0);
            
            if (saleGross > 0 && x.discount > 0) {
                const discountRatio = (x.total_amount || 0) / saleGross;
                return sum + (saleKdvRaw * discountRatio);
            }
            return sum + saleKdvRaw;
        }, 0);

        const totalBuyCost = filteredSales.reduce((sum, x) => {
            const items = x.items || [];
            return sum + items.reduce((iSum, i) => iSum + (parseFloat(i.buyPrice) || 0) * (parseFloat(i.quantity) || 0), 0);
        }, 0);
        
        const totalProfitSum = totalSalesSum - totalBuyCost - totalKdvSum;

        // Payment Method Breakdown
        let nakitSum = 0;
        let kartSum = 0;
        let veresiyeSum = 0;

        filteredSales.forEach(x => {
            const amt = x.total_amount || 0;
            const method = x.paymentMethod || 'Nakit';

            if (method.includes('Nakit+POS')) {
                const match = method.match(/Nakit:\s*([\d.]+).*POS:\s*([\d.]+)/);
                if (match) {
                    nakitSum += parseFloat(match[1]) || 0;
                    kartSum += parseFloat(match[2]) || 0;
                } else {
                    nakitSum += amt / 2;
                    kartSum += amt / 2;
                }
            } else if (method.includes('POS') || method.includes('Kart') || method.includes('Kredi')) {
                kartSum += amt;
            } else if (method.includes('Veresiye')) {
                veresiyeSum += amt;
            } else {
                nakitSum += amt;
            }
        });

        // Update UI Cards
        const revEl = document.getElementById('report-total-sales');
        const profitEl = document.getElementById('report-total-profit');
        const kdvEl = document.getElementById('report-total-kdv');
        const cntEl = document.getElementById('report-total-count');
        const itemEl = document.getElementById('report-total-items');

        const nakitEl = document.getElementById('report-nakit-total');
        const kartEl = document.getElementById('report-kart-total');
        const veresiyeEl = document.getElementById('report-veresiye-total');

        const reportDateEl = document.getElementById('report-date');

        if (revEl) revEl.textContent = `${totalSalesSum.toFixed(2)} ₺`;
        if (profitEl) profitEl.textContent = `${totalProfitSum.toFixed(2)} ₺`;
        if (kdvEl) kdvEl.textContent = `${totalKdvSum.toFixed(2)} ₺`;
        if (cntEl) cntEl.textContent = totalSalesCount;
        if (itemEl) itemEl.textContent = totalItemsCount.toLocaleString('tr-TR', { maximumFractionDigits: 2 });

        if (nakitEl) nakitEl.textContent = `${nakitSum.toFixed(2)} ₺`;
        if (kartEl) kartEl.textContent = `${kartSum.toFixed(2)} ₺`;
        if (veresiyeEl) veresiyeEl.textContent = `${veresiyeSum.toFixed(2)} ₺`;
        
        if (reportDateEl) {
            const dateOpts = { day: 'numeric', month: 'short', year: 'numeric' };
            const sameDay = startDate.getFullYear() === endDate.getFullYear() &&
                            startDate.getMonth() === endDate.getMonth() &&
                            startDate.getDate() === endDate.getDate();
            if (sameDay) {
                reportDateEl.textContent = startDate.toLocaleDateString('tr-TR', dateOpts);
            } else {
                reportDateEl.textContent = `${startDate.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })} - ${endDate.toLocaleDateString('tr-TR', dateOpts)}`;
            }
        }

        // Generate Chart Data
        const grouped = {};
        const isSingleDay = (startDate.getFullYear() === endDate.getFullYear() &&
                             startDate.getMonth() === endDate.getMonth() &&
                             startDate.getDate() === endDate.getDate());

        if (isSingleDay) {
            // Group by hour (08:00 - 22:00)
            for (let h = 8; h <= 22; h++) {
                grouped[String(h).padStart(2, '0') + ':00'] = { total: 0, count: 0, profit: 0 };
            }
        } else {
            // Group by day
            const cur = new Date(startDate);
            while (cur <= endDate) {
                const dateStr = cur.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit' });
                grouped[dateStr] = { total: 0, count: 0, profit: 0 };
                cur.setDate(cur.getDate() + 1);
            }
        }

        const productSalesCount = {}; // Çok satanlar için

        filteredSales.forEach(sale => {
            const d = new Date(sale.timestamp);
            let key;
            if (isSingleDay) {
                key = String(d.getHours()).padStart(2, '0') + ':00';
            } else {
                key = d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit' });
            }
            
            const saleBuyCost = (sale.items || []).reduce((sum, i) => sum + (parseFloat(i.buyPrice) || 0) * (parseFloat(i.quantity) || 0), 0);
            const saleGross = (sale.items || []).reduce((iSum, i) => iSum + ((parseFloat(i.price) || 0) * (parseFloat(i.quantity) || 0)), 0);
            const saleKdvRaw = (sale.items || []).reduce((kSum, i) => {
                const itemTotal = (parseFloat(i.price) || 0) * (parseFloat(i.quantity) || 0);
                const kdvRate = i.kdv !== undefined ? i.kdv : currentKdvRate;
                const itemBase = itemTotal / (1 + kdvRate / 100);
                return kSum + (itemTotal - itemBase);
            }, 0);
            const saleKdv = (saleGross > 0 && sale.discount > 0) ? (saleKdvRaw * ((sale.total_amount || 0) / saleGross)) : saleKdvRaw;
            const saleProfit = (sale.total_amount || 0) - saleBuyCost - saleKdv;

            if (grouped[key] !== undefined) {
                grouped[key].total += (sale.total_amount || 0);
                grouped[key].profit += saleProfit;
                grouped[key].count += 1;
            } else {
                grouped[key] = { total: sale.total_amount || 0, profit: saleProfit, count: 1 };
            }
            
            // Çok satanlar hesabı
            (sale.items || []).forEach(item => {
                const b = item.barcode;
                if (!productSalesCount[b]) {
                    productSalesCount[b] = { name: item.name, quantity: 0 };
                }
                productSalesCount[b].quantity += (parseFloat(item.quantity) || 0);
            });
        });

        let sortedKeys = Object.keys(grouped);
        if (isSingleDay) {
            sortedKeys.sort((a, b) => parseInt(a) - parseInt(b));
        }

        const labels = sortedKeys;
        const values = sortedKeys.map(k => grouped[k].total);
        const counts = sortedKeys.map(k => grouped[k].count);
        const profitValues = sortedKeys.map(k => grouped[k].profit);

        window.drawSalesChart(labels, values, counts, profitValues);

        // Render Top Products List
        const topProductsEl = document.getElementById('report-top-products-list');
        if (topProductsEl) {
            const topProducts = Object.values(productSalesCount)
                .sort((a, b) => b.quantity - a.quantity)
                .slice(0, 10);
            
            if (topProducts.length === 0) {
                topProductsEl.innerHTML = '<tr><td colspan="2" style="text-align:center; padding:16px; color:var(--text-muted);">Veri yok.</td></tr>';
            } else {
                topProductsEl.innerHTML = topProducts.map(p => `
                    <tr>
                        <td style="font-size:12px; font-weight:500;">${p.name}</td>
                        <td style="font-size:13px; font-weight:700; text-align:right; color:var(--primary-color);">${p.quantity.toFixed(2)}</td>
                    </tr>
                `).join('');
            }
        }

        // Render Table List
        const list = document.getElementById('report-sales-list');
        if (list) {
            const sortedSales = [...filteredSales].reverse();
            if (sortedSales.length === 0) {
                list.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:16px; color:var(--text-muted);">Seçilen kriterlerde hiçbir satış bulunamadı.</td></tr>';
            } else {
                list.innerHTML = sortedSales.map(sale => {
                    const timeStr = sale.timestamp ? new Date(sale.timestamp).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '--:--';
                    const dateStr = sale.timestamp ? new Date(sale.timestamp).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
                    
                    const sBuyCost = (sale.items || []).reduce((sum, i) => sum + (parseFloat(i.buyPrice) || 0) * (parseFloat(i.quantity) || 0), 0);
                    const sGross = (sale.items || []).reduce((iSum, i) => iSum + ((parseFloat(i.price) || 0) * (parseFloat(i.quantity) || 0)), 0);
                    const sKdvRaw = (sale.items || []).reduce((kSum, i) => {
                        const itemTotal = (parseFloat(i.price) || 0) * (parseFloat(i.quantity) || 0);
                        const kdvRate = i.kdv !== undefined ? i.kdv : currentKdvRate;
                        const itemBase = itemTotal / (1 + kdvRate / 100);
                        return kSum + (itemTotal - itemBase);
                    }, 0);
                    const sKdv = (sGross > 0 && sale.discount > 0) ? (sKdvRaw * ((sale.total_amount || 0) / sGross)) : sKdvRaw;
                    const sProfit = (sale.total_amount || 0) - sBuyCost - sKdv;

                    return `
                        <tr>
                            <td>
                                <div style="font-weight:600; color:var(--text-main); font-size:13px;">${timeStr}</div>
                                <div style="font-size:10px; color:var(--text-muted);">${dateStr}</div>
                            </td>
                            <td style="font-family:monospace; font-weight:600; font-size:13px;">#${sale.id.toString().slice(-6)}</td>
                            <td style="font-size:12px; color:var(--text-main); font-weight:500;">
                                <div>${sale.cashier || 'Kasiyersiz'}</div>
                                <div style="font-size:10px; color:var(--text-muted); font-weight:600; text-transform:uppercase;">${sale.paymentMethod || 'Nakit'}</div>
                            </td>
                            <td style="font-weight:700; color:var(--primary-color); font-size:13px;">${(sale.total_amount || 0).toFixed(2)} ₺</td>
                            <td style="font-weight:600; color:#10b981; font-size:12px;">${sProfit.toFixed(2)} ₺</td>
                            <td>
                                <button onclick="window.viewSaleDetails(${sale.id})" class="btn-icon" title="Fişi Görüntüle" style="background:rgba(99, 102, 241, 0.1); color:var(--primary-color); width:28px; height:28px; border-radius:6px;">
                                    <span class="material-symbols-rounded" style="font-size:16px;">receipt</span>
                                </button>
                            </td>
                        </tr>
                    `;
                }).join('');
            }
        }
    } catch(e) {
        console.error("Report render error:", e);
    }
};

let currentViewedSale = null;
window.viewSaleDetails = async (saleId) => {
    try {
        const sales = await ipcRenderer.invoke('get-sales');
        const sale = sales.find(s => s.id === saleId);
        if (!sale) return;
        currentViewedSale = sale;
        
        document.getElementById('receipt-business-name').textContent = localStorage.getItem('businessName') || 'MARKET';
        
        const addressEl = document.getElementById('receipt-business-address');
        if (addressEl) {
            const businessAddress = localStorage.getItem('businessAddress') || '';
            if (businessAddress) {
                addressEl.textContent = businessAddress;
                addressEl.style.display = 'block';
            } else {
                addressEl.style.display = 'none';
            }
        }
        
        document.getElementById('receipt-date').textContent = new Date(sale.timestamp).toLocaleString('tr-TR');
        
        const cashierEl = document.getElementById('receipt-cashier');
        if (cashierEl) {
            cashierEl.textContent = `Kasiyer: ${sale.cashier || 'Kasiyersiz İşlem'}`;
        }
        
        const paymentEl = document.getElementById('receipt-payment-method');
        if (paymentEl) {
            paymentEl.textContent = `Ödeme: ${sale.paymentMethod || 'Nakit'}`;
        }
        
        let subtotal = 0;
        let kdvTotal = 0;
        sale.items.forEach(item => {
            const itemTotal = item.quantity * item.price;
            const kdvRate = item.kdv !== undefined ? item.kdv : 20;
            const itemBase = itemTotal / (1 + kdvRate / 100);
            const itemKdv = itemTotal - itemBase;
            subtotal += itemBase;
            kdvTotal += itemKdv;
        });

        const subtotalEl = document.getElementById('receipt-subtotal');
        if (subtotalEl) subtotalEl.textContent = `${subtotal.toFixed(2)} ₺`;

        const kdvTotalEl = document.getElementById('receipt-kdv-total');
        if (kdvTotalEl) kdvTotalEl.textContent = `${kdvTotal.toFixed(2)} ₺`;

        document.getElementById('receipt-total').textContent = `${sale.total_amount.toFixed(2)} ₺`;
        
        const list = document.getElementById('receipt-items-list');
        list.innerHTML = sale.items.map(item => `
            <div style="display: flex; justify-content: space-between; align-items: center; padding: 10px 0; border-bottom: 1px solid var(--border-color); font-size: 13px;">
                <div style="flex: 2; font-weight: 600; color: var(--text-main) !important; text-align: left;">
                    ${item.name}
                </div>
                <div style="flex: 1; text-align: center; color: var(--text-muted) !important; font-size: 12px; align-self: center;">${item.quantity} x ${item.price.toFixed(2)} ₺</div>
                <div style="flex: 1; text-align: right; font-weight: 700; color: var(--text-main) !important; align-self: center;">${(item.quantity * item.price).toFixed(2)} ₺</div>
            </div>
        `).join('');
        
        document.getElementById('sale-details-modal').classList.add('active');
    } catch(e) { console.error(e); }
};

window.addByBarcode = (bc) => handleBarcode(bc);
window.updateQty = (idx, d) => { cartManager.changeQty(idx, d); renderCart(); };
window.deleteFromCart = (idx) => { cartManager.removeFromCart(idx); renderCart(); };
window.setCartItemQty = (idx, val) => {
    const qty = parseFloat(val) || 0;
    cartManager.setQty(idx, qty);
    renderCart();
};
window.setCartItemQtyLive = (idx, val) => {
    const qty = parseFloat(val) || 0;
    const cart = cartManager.getCart();
    if (cart[idx]) {
        cart[idx].quantity = qty;
    }
    const totals = cartManager.calculateTotals(currentKdvRate);
    const cartItems = document.querySelectorAll('#cart-items-list .cart-item');
    if (cartItems[idx] && cart[idx]) {
        const totalPriceEl = cartItems[idx].querySelector('.total-price');
        if (totalPriceEl) {
            totalPriceEl.textContent = `${(cart[idx].price * qty).toFixed(2)} ₺`;
        }
    }
    const subtotalEl = document.getElementById('subtotal');
    const taxEl = document.getElementById('tax');
    const taxLabelEl = document.getElementById('tax-label');
    const totalEl = document.getElementById('total-amount');
    if (subtotalEl) subtotalEl.textContent = `${totals.subtotal.toFixed(2)} ₺`;
    if (taxEl) taxEl.textContent = `${totals.tax.toFixed(2)} ₺`;
    if (totalEl) totalEl.textContent = `${totals.total.toFixed(2)} ₺`;
    if (taxLabelEl) taxLabelEl.textContent = `KDV Toplamı`;

    // İndirim satırını güncelle
    const discountRow = document.getElementById('discount-row');
    const discountAmountDisplay = document.getElementById('discount-amount-display');
    if (discountRow && discountAmountDisplay) {
        if (totals.discountAmount > 0) {
            discountRow.style.display = 'flex';
            discountAmountDisplay.textContent = `-${totals.discountAmount.toFixed(2)} ₺`;
        } else {
            discountRow.style.display = 'none';
        }
    }
};

window.editProduct = (bc) => openProductModal(bc);
window.deleteProduct = async (bc) => { 
    if (!isActiveCashierAdmin()) {
        utils.showToast("Ürün silmek için yönetici yetkisi gerekiyor.", "warning");
        return;
    }
    if (await actions.deleteProduct(bc)) { 
        selectedProductsForLabel.delete(bc); 
        reloadData(); 
    } 
};
window.removeExtraBarcode = (i) => { currentExtraBarcodes.splice(i, 1); renderExtraBarcodes(); };

window.printReceipt = () => {
    if (currentViewedSale) {
        window.printThermalReceipt(currentViewedSale);
    } else {
        utils.showToast("Yazdırılacak satış seçilmedi.", "warning");
    }
};

window.printEndOfDayReport = async () => {
    try {
        const sales = await ipcRenderer.invoke('get-sales') || [];
        const { startDate, endDate, preset: filterVal } = getReportDateRange();
        const cashierFilterVal = document.getElementById('report-cashier-filter')?.value || 'all';
        
        let filteredSales = sales.filter(x => {
            if (!x.timestamp) return false;
            const d = new Date(x.timestamp);
            return d >= startDate && d <= endDate;
        });

        // Cashier filtering
        if (cashierFilterVal === 'no_cashier') {
            filteredSales = filteredSales.filter(x => !x.cashier);
        } else if (cashierFilterVal !== 'all') {
            filteredSales = filteredSales.filter(x => x.cashier === cashierFilterVal);
        }

        if (filteredSales.length === 0) {
            utils.showToast("Bu döneme ait yazdırılacak satış kaydı bulunamadı.", "warning");
            return;
        }

        // Aggregate statistics
        let totalSalesCount = 0;
        let totalRefundsCount = 0;
        
        let grossSales = 0;
        let totalRefunds = 0;

        let cashSales = 0;
        let posSales = 0;
        let mixedSales = 0;
        let mixedCashPart = 0;
        let mixedPosPart = 0;
        let veresiyeSales = 0;

        let cashRefunds = 0;
        let posRefunds = 0;

        let totalItemsCount = 0;

        filteredSales.forEach(sale => {
            const isRefund = sale.paymentMethod && sale.paymentMethod.includes("(İADE)");
            const amount = sale.total_amount || 0;
            const method = sale.paymentMethod || 'Nakit';

            // Items count
            const items = sale.items || [];
            const saleItemsQty = items.reduce((sum, i) => sum + (parseFloat(i.quantity) || 0), 0);
            totalItemsCount += saleItemsQty;

            if (isRefund) {
                totalRefundsCount++;
                const absAmount = Math.abs(amount);
                totalRefunds += absAmount;
                if (method.includes('Nakit')) {
                    cashRefunds += absAmount;
                } else if (method.includes('POS')) {
                    posRefunds += absAmount;
                } else {
                    cashRefunds += absAmount;
                }
            } else {
                totalSalesCount++;
                grossSales += amount;
                
                if (method.startsWith('Nakit+POS')) {
                    mixedSales += amount;
                    const cashMatch = method.match(/Nakit:\s*([\d.]+)/);
                    const posMatch = method.match(/POS:\s*([\d.]+)/);
                    const cashPart = cashMatch ? parseFloat(cashMatch[1]) : 0;
                    const posPart = posMatch ? parseFloat(posMatch[1]) : 0;
                    mixedCashPart += cashPart;
                    mixedPosPart += posPart;
                } else if (method.startsWith('POS')) {
                    posSales += amount;
                } else if (method.startsWith('Veresiye')) {
                    veresiyeSales += amount;
                } else {
                    cashSales += amount;
                }
            }
        });

        const netSales = grossSales - totalRefunds;
        const totalCashInflow = cashSales + mixedCashPart;
        const totalPosInflow = posSales + mixedPosPart;
        
        const netCash = totalCashInflow - cashRefunds;
        const netPos = totalPosInflow - posRefunds;

        const businessName = localStorage.getItem('businessName') || 'MARKET';
        const businessAddress = localStorage.getItem('businessAddress') || '';
        const printedBy = activeCashierName || localStorage.getItem('userName') || 'Kasiyer';

        const printLineStyle = localStorage.getItem('printLineStyle') || 'dashed';
        const printFontFamily = localStorage.getItem('printFontFamily') || 'sans-serif';
        const printFontSizeScale = parseInt(localStorage.getItem('printFontSizeScale') || '100');
        const printShowTitle = localStorage.getItem('printShowTitle') !== 'false';
        const printShowAddress = localStorage.getItem('printShowAddress') !== 'false';

        const printEodShowRefunds = localStorage.getItem('printEodShowRefunds') !== 'false';
        const printEodShowNet = localStorage.getItem('printEodShowNet') !== 'false';
        const printEodShowStats = localStorage.getItem('printEodShowStats') !== 'false';
        const printEodFooter = localStorage.getItem('printEodFooter') || 'DE-JA MARKET POS SİSTEMİ\nRapor Başarıyla Tamamlandı.';

        let dividerCss = 'border-top: 2px dashed #000000; margin: 8px 0;';
        let sectionBorder = 'border-bottom: 1px dashed #000000;';
        let rowBorder = 'border-top: 1px dashed #000000;';
        let doubleRowBorder = 'border-top: 2px dashed #000000;';

        if (printLineStyle === 'none') {
            dividerCss = 'border-top: none; margin: 8px 0;';
            sectionBorder = 'border-bottom: none;';
            rowBorder = 'border-top: none;';
            doubleRowBorder = 'border-top: none;';
        } else if (printLineStyle === 'solid') {
            dividerCss = 'border-top: 2px solid #000000; margin: 8px 0;';
            sectionBorder = 'border-bottom: 1px solid #000000;';
            rowBorder = 'border-top: 1px solid #000000;';
            doubleRowBorder = 'border-top: 2px solid #000000;';
        } else if (printLineStyle === 'double') {
            dividerCss = 'border-top: 3px double #000000; margin: 8px 0;';
            sectionBorder = 'border-bottom: 3px double #000000;';
            rowBorder = 'border-top: 1px solid #000000;';
            doubleRowBorder = 'border-top: 3px double #000000;';
        } else if (printLineStyle === 'dotted') {
            dividerCss = 'border-top: 2px dotted #000000; margin: 8px 0;';
            sectionBorder = 'border-bottom: 1px dotted #000000;';
            rowBorder = 'border-top: 1px dotted #000000;';
            doubleRowBorder = 'border-top: 2px dotted #000000;';
        }

        const fontFamilyCss = printFontFamily === 'monospace' ? 'Courier New, Courier, monospace' : 'Arial, Helvetica, sans-serif';
        const baseFontSize = 11 * (printFontSizeScale / 100);

        const printPrinter = localStorage.getItem('printPrinter') || '';
        const printSize = localStorage.getItem('printSize') || '80mm';

        const printMarginLeft = localStorage.getItem('printMarginLeft') || '0';
        const printMarginRight = localStorage.getItem('printMarginRight') || '0';
        const printMarginTop = localStorage.getItem('printMarginTop') || '0';
        const printMarginBottom = localStorage.getItem('printMarginBottom') || '0';

        const padLeft = parseInt(printMarginLeft) || 0;
        const padRight = parseInt(printMarginRight) || 0;
        const padTop = Math.max(0, parseInt(printMarginTop) || 0);
        const padBottom = Math.max(0, parseInt(printMarginBottom) || 0);

        const marginLeftCss = padLeft < 0 ? `margin-left: ${padLeft}px !important; padding-left: 0px !important;` : `padding-left: ${padLeft}px !important;`;
        const marginRightCss = padRight < 0 ? `margin-right: ${padRight}px !important; padding-right: 0px !important;` : `padding-right: ${padRight}px !important;`;

        // Generate the receipt HTML
        let html = `
        <!DOCTYPE html>
        <html lang="tr" style="color-scheme: light !important; background: #ffffff !important; color: #000000 !important;">
        <head>
            <meta charset="utf-8">
            <style>
                * {
                    color: #000000 !important;
                    background-color: transparent !important;
                    box-sizing: border-box;
                    -webkit-font-smoothing: none !important;
                    font-smoothing: none !important;
                    text-rendering: optimizeSpeed !important;
                }
                html, body {
                    position: absolute !important;
                    top: 0 !important;
                    left: 0 !important;
                    background: #ffffff !important;
                    color: #000000 !important;
                    margin: 0 !important;
                    padding-top: ${padTop}px !important;
                    padding-bottom: ${padBottom}px !important;
                    ${marginLeftCss}
                    ${marginRightCss}
                    width: ${printSize === '58mm' ? '210px' : (printSize === 'A4' ? '100%' : '290px')} !important;
                    max-width: ${printSize === '58mm' ? '210px' : (printSize === 'A4' ? '100%' : '290px')} !important;
                    font-family: ${fontFamilyCss};
                    font-size: ${baseFontSize}px;
                    font-weight: bold !important;
                    line-height: 1.4;
                    box-sizing: border-box !important;
                }
                @page {
                    size: ${printSize === 'A4' ? 'A4' : 'auto'};
                    margin: ${printSize === 'A4' ? '10mm' : '0'};
                }
                .text-center {
                    text-align: center;
                }
                .text-right {
                    text-align: right;
                }
                .bold {
                    font-weight: bold !important;
                }
                .title {
                    font-size: ${baseFontSize + 2}px;
                    font-weight: bold !important;
                    margin-bottom: 2px;
                    text-transform: uppercase;
                }
                .divider {
                    ${dividerCss}
                }
                .section-title {
                    font-size: ${baseFontSize}px;
                    text-align: center;
                    margin: 8px 0 4px 0;
                    ${sectionBorder}
                    padding-bottom: 2px;
                }
                .info-table {
                    width: 100%;
                    border-collapse: collapse;
                }
                .info-table td {
                    font-size: ${baseFontSize - 1}px;
                    padding: 3px 0;
                    font-weight: bold !important;
                }
                .footer {
                    font-size: ${baseFontSize - 1}px;
                    margin-top: 15px;
                    text-align: center;
                    font-weight: bold !important;
                    white-space: pre-wrap;
                }
            </style>
        </head>
        <body>
            <div class="text-center">
                ${printShowTitle ? `<div class="title">${businessName}</div>` : ''}
                ${printShowAddress && businessAddress ? `<div style="font-size: 8px; margin-top: 1px; margin-bottom: 3px; word-break: break-word; line-height: 1.2;">${businessAddress}</div>` : ''}
                <div style="font-size: 12px; text-transform: uppercase; margin-bottom: 2px;">GÜN SONU RAPORU</div>
            </div>
            
            <div class="divider"></div>
            
            <table class="info-table">
                <tr>
                    <td class="bold">Rapor Tarihi:</td>
                    <td class="text-right">${new Date().toLocaleString('tr-TR')}</td>
                </tr>
                <tr>
                    <td class="bold">Dönem:</td>
                    <td class="text-right" style="text-transform: capitalize;">${filterVal === 'today' ? 'Bugün' : filterVal === 'yesterday' ? 'Dün' : filterVal === '3days' ? 'Son 3 Gün' : 'Son 7 Gün'}</td>
                </tr>
                <tr>
                    <td class="bold">Kasiyer Filtresi:</td>
                    <td class="text-right">${cashierFilterVal === 'all' ? 'Tümü' : cashierFilterVal === 'no_cashier' ? 'Kasiyersiz' : cashierFilterVal}</td>
                </tr>
                <tr>
                    <td class="bold">Raporu Alan:</td>
                    <td class="text-right">${printedBy}</td>
                </tr>
            </table>
            
            <div class="section-title">SATIŞ DETAYLARI</div>
            <table class="info-table">
                <tr>
                    <td>Nakit Satış (Direkt):</td>
                    <td class="text-right">${cashSales.toFixed(2)} ₺</td>
                </tr>
                <tr>
                    <td>POS Satış (Direkt):</td>
                    <td class="text-right">${posSales.toFixed(2)} ₺</td>
                </tr>
                ${mixedSales > 0 ? `
                <tr>
                    <td>Nakit+POS (Bölünmüş):</td>
                    <td class="text-right">${mixedSales.toFixed(2)} ₺</td>
                </tr>
                <tr style="font-size: 9px; opacity: 0.85;">
                    <td style="padding-left: 10px;">• Nakit Kısmı:</td>
                    <td class="text-right">${mixedCashPart.toFixed(2)} ₺</td>
                </tr>
                <tr style="font-size: 9px; opacity: 0.85;">
                    <td style="padding-left: 10px;">• POS Kısmı:</td>
                    <td class="text-right">${mixedPosPart.toFixed(2)} ₺</td>
                </tr>
                ` : ''}
                <tr>
                    <td>Veresiye Satış:</td>
                    <td class="text-right">${veresiyeSales.toFixed(2)} ₺</td>
                </tr>
                <tr style="${rowBorder} font-size: 11px;">
                    <td class="bold">BRÜT CİRO:</td>
                    <td class="text-right bold">${grossSales.toFixed(2)} ₺</td>
                </tr>
            </table>

            ${printEodShowRefunds ? `
            <div class="section-title">İADE DETAYLARI</div>
            <table class="info-table">
                <tr>
                    <td>Nakit İade:</td>
                    <td class="text-right">${cashRefunds.toFixed(2)} ₺</td>
                </tr>
                <tr>
                    <td>POS İade:</td>
                    <td class="text-right">${posRefunds.toFixed(2)} ₺</td>
                </tr>
                <tr style="${rowBorder} font-size: 11px;">
                    <td class="bold">TOPLAM İADE:</td>
                    <td class="text-right bold">${totalRefunds.toFixed(2)} ₺</td>
                </tr>
            </table>
            ` : ''}

            ${printEodShowNet ? `
            <div class="section-title">NET HESAPLAR</div>
            <table class="info-table">
                <tr>
                    <td class="bold">Net Nakit Girişi:</td>
                    <td class="text-right bold">${netCash.toFixed(2)} ₺</td>
                </tr>
                <tr>
                    <td class="bold">Net POS Girişi:</td>
                    <td class="text-right bold">${netPos.toFixed(2)} ₺</td>
                </tr>
                <tr>
                    <td class="bold">Net Veresiye:</td>
                    <td class="text-right bold">${veresiyeSales.toFixed(2)} ₺</td>
                </tr>
                <tr style="${doubleRowBorder} font-size: 12px;">
                    <td class="bold">NET CİRO:</td>
                    <td class="text-right bold">${netSales.toFixed(2)} ₺</td>
                </tr>
            </table>
            ` : ''}

            ${printEodShowStats ? `
            <div class="section-title">İŞLEM İSTATİSTİKLERİ</div>
            <table class="info-table">
                <tr>
                    <td>Satış Fişi Adedi:</td>
                    <td class="text-right">${totalSalesCount}</td>
                </tr>
                <tr>
                    <td>İade Fişi Adedi:</td>
                    <td class="text-right">${totalRefundsCount}</td>
                </tr>
                <tr>
                    <td>Toplam Fiş Adedi:</td>
                    <td class="text-right">${(totalSalesCount + totalRefundsCount)}</td>
                </tr>
                <tr>
                    <td>Satılan Ürün Miktarı:</td>
                    <td class="text-right">${totalItemsCount.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}</td>
                </tr>
            </table>
            ` : ''}
            
            <div class="divider"></div>
            
            <div class="footer">
                ${printEodFooter}
            </div>
        </body>
        </html>
        `;

        utils.showToast("Gün sonu raporu yazdırılıyor...");
        await ipcRenderer.invoke('print-label-sheet', { html, silent: true, printerName: printPrinter, printSize: printSize });
    } catch (err) {
        console.error("End of day print error:", err);
        utils.showToast("Rapor yazdırılırken bir hata oluştu.", "error");
    }
};

window.printThermalReceipt = async (sale) => {
    try {
        const businessName = localStorage.getItem('businessName') || 'MARKET';
        const businessAddress = localStorage.getItem('businessAddress') || '';
        const cashierName = sale.cashier || localStorage.getItem('userName') || 'Kasiyer';
        const paymentMethod = sale.paymentMethod || 'Nakit';
        
        // Read Print preferences
        const printPrinter = localStorage.getItem('printPrinter') || '';
        const printSize = localStorage.getItem('printSize') || '80mm';
        const printShowLogo = localStorage.getItem('printShowLogo') !== 'false';
        const printShowTitle = localStorage.getItem('printShowTitle') !== 'false';
        const printShowAddress = localStorage.getItem('printShowAddress') !== 'false';
        const printShowDatetime = localStorage.getItem('printShowDatetime') !== 'false';
        const printShowCashier = localStorage.getItem('printShowCashier') !== 'false';
        const printShowKdv = localStorage.getItem('printShowKdv') !== 'false';
        const printShowBarcode = localStorage.getItem('printShowBarcode') !== 'false';
        const printShowTaxInfo = localStorage.getItem('printShowTaxInfo') !== 'false';
        const printShowRegisterNo = localStorage.getItem('printShowRegisterNo') !== 'false';
        const printMarginLeft = localStorage.getItem('printMarginLeft') || '0';
        const printMarginRight = localStorage.getItem('printMarginRight') || '0';
        const printMarginTop = localStorage.getItem('printMarginTop') || '0';
        const printMarginBottom = localStorage.getItem('printMarginBottom') || '0';

        const padLeft = parseInt(printMarginLeft) || 0;
        const padRight = parseInt(printMarginRight) || 0;
        const padTop = Math.max(0, parseInt(printMarginTop) || 0);
        const padBottom = Math.max(0, parseInt(printMarginBottom) || 0);

        const marginLeftCss = padLeft < 0 ? `margin-left: ${padLeft}px !important; padding-left: 0px !important;` : `padding-left: ${padLeft}px !important;`;
        const marginRightCss = padRight < 0 ? `margin-right: ${padRight}px !important; padding-right: 0px !important;` : `padding-right: ${padRight}px !important;`;

        const printFooter = localStorage.getItem('printFooter') || 'İyi günler dileriz. Yine bekleriz...';
        const printLineStyle = localStorage.getItem('printLineStyle') || 'dashed';
        const printFontFamily = localStorage.getItem('printFontFamily') || 'sans-serif';
        const printFontSizeScale = parseInt(localStorage.getItem('printFontSizeScale') || '100');

        let dividerCss = 'border-top: 2px dashed #000000; margin: 8px 0;';
        let tableHeaderBorder = 'border-bottom: 2px dashed #000000;';
        if (printLineStyle === 'none') {
            dividerCss = 'border-top: none; margin: 8px 0;';
            tableHeaderBorder = 'border-bottom: none;';
        } else if (printLineStyle === 'solid') {
            dividerCss = 'border-top: 2px solid #000000; margin: 8px 0;';
            tableHeaderBorder = 'border-bottom: 2px solid #000000;';
        } else if (printLineStyle === 'double') {
            dividerCss = 'border-top: 3px double #000000; margin: 8px 0;';
            tableHeaderBorder = 'border-bottom: 3px double #000000;';
        } else if (printLineStyle === 'dotted') {
            dividerCss = 'border-top: 2px dotted #000000; margin: 8px 0;';
            tableHeaderBorder = 'border-bottom: 2px dotted #000000;';
        }

        const fontFamilyCss = printFontFamily === 'monospace' ? 'Courier New, Courier, monospace' : 'Arial, Helvetica, sans-serif';
        const baseFontSize = (printSize === 'A4' ? 14 : 11) * (printFontSizeScale / 100);
        const titleFontSize = (printSize === 'A4' ? 18 : 13) * (printFontSizeScale / 100);

        const taxOffice = localStorage.getItem('taxOffice') || '';
        const taxNumber = localStorage.getItem('taxNumber') || '';
        const registerNo = localStorage.getItem('registerNo') || 'Kasa 1';

        // Ensure values are formatted safely and fallback correctly
        const totalAmount = typeof sale.total_amount === 'number' ? sale.total_amount : parseFloat(sale.total_amount || 0);
        const saleId = sale.id ? sale.id.toString() : '';
        
        let veresiyeInfoHtml = '';
        if (paymentMethod.startsWith('Veresiye')) {
            const nameMatch = paymentMethod.match(/Veresiye \(([^)]+)\)/);
            const customerName = nameMatch ? nameMatch[1] : '';
            if (customerName) {
                try {
                    const customersList = await ipcRenderer.invoke('get-customers') || [];
                    const customer = customersList.find(c => c.name === customerName);
                    if (customer) {
                        const currentBalance = customer.balance || 0;
                        const addedAmt = totalAmount;
                        const oldBalance = currentBalance - addedAmt;
                        veresiyeInfoHtml = `
                            <div style="${printLineStyle === 'none' ? '' : (printLineStyle === 'solid' ? 'border-top: 1px solid #000;' : (printLineStyle === 'double' ? 'border-top: 3px double #000;' : (printLineStyle === 'dotted' ? 'border-top: 1px dotted #000;' : 'border-top: 1px dashed #000;')))} padding-top: 6px; margin-top: 6px; font-size: 10px; font-weight: bold !important; line-height: 1.3;">
                                <div style="display: flex; justify-content: space-between;"><span>VERESİYE HESAP DETAYI</span><span></span></div>
                                <div style="display: flex; justify-content: space-between;"><span>Müşteri:</span><span>${customerName}</span></div>
                                <div style="display: flex; justify-content: space-between;"><span>Eski Borç:</span><span>${oldBalance.toFixed(2)} ₺</span></div>
                                <div style="display: flex; justify-content: space-between;"><span>Eklenen Borç:</span><span>${addedAmt.toFixed(2)} ₺</span></div>
                                <div style="display: flex; justify-content: space-between;"><span>Güncel Borç:</span><span>${currentBalance.toFixed(2)} ₺</span></div>
                            </div>
                        `;
                    }
                } catch(e) {
                    console.error("Failed to fetch customer for receipt:", e);
                }
            }
        }
        const items = sale.items || [];
        
        let subtotal = 0;
        let kdvTotal = 0;
        let kdvGroups = {};
        items.forEach(item => {
            const itemTotal = item.quantity * item.price;
            const kdvRate = item.kdv !== undefined ? item.kdv : 20;
            const itemBase = itemTotal / (1 + kdvRate / 100);
            const itemKdv = itemTotal - itemBase;
            subtotal += itemBase;
            kdvTotal += itemKdv;
            
            if(!kdvGroups[kdvRate]) kdvGroups[kdvRate] = { base: 0, tax: 0 };
            kdvGroups[kdvRate].base += itemBase;
            kdvGroups[kdvRate].tax += itemKdv;
        });

        // Logo base64 yükle (termal baskı için)
        let logoBase64 = null;
        try { logoBase64 = await ipcRenderer.invoke('get-business-logo'); } catch(e) {}

        const path = require('path');
        const localJsBarcodePath = 'file://' + path.join(__dirname, 'assets', 'js', 'JsBarcode.all.min.js').replace(/\\/g, '/');
        
        // Generate beautiful 100% responsive high-contrast thermal receipt HTML
        let html = `
        <!DOCTYPE html>
        <html lang="tr" style="color-scheme: light !important; background: #ffffff !important; color: #000000 !important;">
        <head>
            <meta charset="utf-8">
            <style>
                * {
                    color: #000000 !important;
                    background-color: transparent !important;
                    box-sizing: border-box;
                    -webkit-font-smoothing: none !important;
                    font-smoothing: none !important;
                    text-rendering: optimizeSpeed !important;
                }
                html, body {
                    position: absolute !important;
                    top: 0 !important;
                    left: 0 !important;
                    background: #ffffff !important;
                    color: #000000 !important;
                    margin: 0 !important;
                    padding-top: ${padTop}px !important;
                    padding-bottom: ${padBottom}px !important;
                    ${marginLeftCss}
                    ${marginRightCss}
                    width: ${printSize === '58mm' ? '210px' : (printSize === 'A4' ? '100%' : '290px')} !important;
                    max-width: ${printSize === '58mm' ? '210px' : (printSize === 'A4' ? '100%' : '290px')} !important;
                    font-family: ${fontFamilyCss};
                    font-size: ${baseFontSize}px;
                    font-weight: bold !important; /* Force bold for high print density */
                    line-height: 1.4;
                    box-sizing: border-box !important;
                }
                @page {
                    size: ${printSize === 'A4' ? 'A4' : 'auto'};
                    margin: ${printSize === 'A4' ? '10mm' : '0'};
                }
                .text-center {
                    text-align: center;
                }
                .text-right {
                    text-align: right;
                }
                .bold {
                    font-weight: bold !important;
                }
                .business-title {
                    font-size: ${titleFontSize}px;
                    font-weight: bold !important;
                    margin-bottom: 2px;
                    text-transform: uppercase;
                    color: #000000 !important;
                }
                .divider {
                    ${dividerCss}
                }
                .info-table, .items-table {
                    width: 100%;
                    border-collapse: collapse;
                }
                .info-table td {
                    font-size: ${printSize === 'A4' ? (baseFontSize - 2) : (baseFontSize - 1)}px;
                    padding: 2px 0;
                    color: #000000 !important;
                    font-weight: bold !important;
                }
                .items-table th {
                    ${tableHeaderBorder}
                    text-align: left;
                    font-size: ${printSize === 'A4' ? (baseFontSize - 3) : (baseFontSize - 2)}px;
                    padding-bottom: 4px;
                    color: #000000 !important;
                    font-weight: bold !important;
                }
                .items-table td {
                    padding: 4px 0;
                    vertical-align: top;
                    font-size: ${printSize === 'A4' ? '11px' : '9px'};
                    color: #000000 !important;
                    font-weight: bold !important;
                }
                .total-row {
                    font-size: ${printSize === 'A4' ? '15px' : '13px'};
                    font-weight: bold !important;
                    margin-top: 10px;
                    display: flex;
                    justify-content: space-between;
                    border-top: 2px dashed #000000;
                    padding-top: 8px;
                    color: #000000 !important;
                }
                .footer {
                    font-size: ${printSize === 'A4' ? '14px' : '12px'};
                    margin-top: 20px;
                    text-align: center;
                    color: #000000 !important;
                    font-weight: bold !important;
                }
            </style>
        </head>
        <body>
            <div class="text-center">
                ${printShowLogo ? (logoBase64
                    ? `<div style="margin-bottom: 6px;"><img src="${logoBase64}" alt="Logo" style="max-width: 120px; max-height: 60px; object-fit: contain; filter: grayscale(100%) contrast(150%); display: block; margin: 0 auto;"></div>`
                    : `<div style="font-size: 28px; margin-bottom: 4px;">&#x1F3EA;</div>`
                ) : ''}
                ${printShowTitle ? `<div class="business-title">${businessName}</div>` : ''}
                ${printShowAddress && businessAddress ? `<div style="font-size: 9px; color: #000000 !important; font-weight: bold !important; margin-top: 1px; margin-bottom: 3px; word-break: break-word; line-height: 1.2;">${businessAddress}</div>` : ''}
                ${printShowTaxInfo && (taxOffice || taxNumber) ? `<div style="font-size: 9px; color: #000000 !important; font-weight: bold !important; margin-bottom: 3px; line-height: 1.2;">V.D: ${taxOffice}<br>V.No: ${taxNumber}</div>` : ''}
                <div style="font-size: 11px; text-transform: uppercase; margin-bottom: 4px; color: #000000 !important; font-weight: bold !important;">Fiş / Satış Belgesi</div>
            </div>
            
            <div class="divider"></div>
            
            <table class="info-table">
                ${printShowDatetime ? `
                <tr>
                    <td class="bold">Tarih:</td>
                    <td class="text-right">${new Date(sale.timestamp).toLocaleString('tr-TR')}</td>
                </tr>
                ` : ''}
                <tr>
                    <td class="bold">Fiş No:</td>
                    <td class="text-right">#${saleId.slice(-6)}</td>
                </tr>
                ${printShowRegisterNo ? `
                <tr>
                    <td class="bold">Kasa No:</td>
                    <td class="text-right">${registerNo}</td>
                </tr>
                ` : ''}
                ${printShowCashier ? `
                <tr>
                    <td class="bold">Kasiyer:</td>
                    <td class="text-right">${cashierName}</td>
                </tr>
                ` : ''}
                <tr>
                    <td class="bold">Ödeme:</td>
                    <td class="text-right">${paymentMethod}</td>
                </tr>
            </table>
            
            <div class="divider"></div>
            
            <table class="items-table">
                <thead>
                    <tr>
                        <th style="width: 50%;">Ürün Adı</th>
                        <th style="width: 25%; text-align: center;">Miktar x Fiyat</th>
                        <th style="width: 25%; text-align: right;">Tutar</th>
                    </tr>
                </thead>
                <tbody>
        `;
        
        items.forEach(item => {
            const itemTotal = item.quantity * item.price;
            html += `
                <tr>
                    <td style="font-weight: bold !important; font-size: 10px; word-break: break-all; color: #000000 !important;">
                        ${item.name} ${printShowKdv ? `<span style="font-size:8px;">(%${item.kdv !== undefined ? item.kdv : 20})</span>` : ''}
                    </td>
                    <td style="text-align: center; font-size: 9px; color: #000000 !important; font-weight: bold !important; vertical-align: middle;">${item.quantity}x${item.price.toFixed(2)}</td>
                    <td style="text-align: right; font-weight: bold !important; font-size: 10px; color: #000000 !important; vertical-align: middle;">${itemTotal.toFixed(2)} ₺</td>
                </tr>
            `;
        });
        
        html += `
                </tbody>
            </table>
            
            <div style="border-top: 2px dashed #000000; padding-top: 6px; margin-top: 8px;">
                ${printShowKdv ? `
                <div style="display: flex; justify-content: space-between; font-size: 10px; font-weight: bold !important; color: #000000 !important; margin-bottom: 2px;">
                    <span>ARA TOPLAM</span>
                    <span>${subtotal.toFixed(2)} ₺</span>
                </div>
                <div style="display: flex; justify-content: space-between; font-size: 10px; font-weight: bold !important; color: #000000 !important; margin-bottom: 4px;">
                    <span>KDV TOPLAMI</span>
                    <span>${kdvTotal.toFixed(2)} ₺</span>
                </div>
                ` : ''}
                ${(sale.discount && sale.discount > 0) ? `
                <div style="display: flex; justify-content: space-between; font-size: 10px; font-weight: bold !important; color: #000000 !important; margin-bottom: 4px; border-bottom: 1px dashed #000; padding-bottom: 4px;">
                    <span>İNDİRİM</span>
                    <span>-${(sale.discount).toFixed(2)} ₺</span>
                </div>
                ` : ''}
                <div style="display: flex; justify-content: space-between; font-size: 13px; font-weight: bold !important; border-top: 1px dashed #000000; padding-top: 6px; color: #000000 !important;">
                    <span>GENEL TOPLAM</span>
                    <span>${totalAmount.toFixed(2)} ₺</span>
                </div>
                ${printShowKdv ? `
                <div style="margin-top: 6px; border-top: 1px dashed #000000; padding-top: 4px;">
                    <table style="width: 100%; border-collapse: collapse;">
                        <tr>
                            <td style="font-size: 9px; font-weight: bold !important; border-bottom: 1px dashed #000000;">KDV Oranı</td>
                            <td style="font-size: 9px; font-weight: bold !important; border-bottom: 1px dashed #000000; text-align: right;">Matrah</td>
                            <td style="font-size: 9px; font-weight: bold !important; border-bottom: 1px dashed #000000; text-align: right;">KDV</td>
                        </tr>
                        ${Object.keys(kdvGroups).map(rate => `
                        <tr>
                            <td style="font-size: 9px; font-weight: bold !important;">%${rate}</td>
                            <td style="font-size: 9px; font-weight: bold !important; text-align: right;">${kdvGroups[rate].base.toFixed(2)}</td>
                            <td style="font-size: 9px; font-weight: bold !important; text-align: right;">${kdvGroups[rate].tax.toFixed(2)}</td>
                        </tr>
                        `).join('')}
                    </table>
                </div>
                ` : ''}
            </div>
            
            ${veresiyeInfoHtml}
            
            <div class="divider"></div>
            
            <div class="footer">
                ${printFooter ? `<div style="white-space: pre-wrap; line-height: 1.3;">${printFooter}</div>` : `<div class="bold">TEŞEKKÜR EDERİZ</div><div style="margin-top: 2px; font-weight: bold !important;">Yine Bekleriz!</div>`}
                <div style="font-size: 9px; font-weight: normal !important; text-align: center; margin-top: 8px; color: #000000 !important;">İadeler için fiş ibrazı gereklidir.</div>
            </div>

            ${printShowBarcode ? `
            <div style="text-align: center; margin-top: 12px; display: flex; justify-content: center;">
                <svg id="receipt-barcode-svg"></svg>
            </div>
            ` : ''}

            <script src="${localJsBarcodePath}"></script>
            <script>
                window.onload = () => {
                    try {
                        if (document.getElementById('receipt-barcode-svg')) {
                            JsBarcode("#receipt-barcode-svg", "${saleId}", {
                                format: "CODE128",
                                width: 1.2,
                                height: 35,
                                displayValue: true,
                                fontSize: 10,
                                margin: 0
                            });
                        }
                    } catch(e) {
                        console.error("Barcode print error:", e);
                    }
                };
            </script>
        </body>
        </html>
        `;
        
        // Write the HTML to a local file inside the workspace for immediate diagnostic analysis!
        const fs = require('fs');
        try {
            fs.writeFileSync(path.join(__dirname, 'receipt_debug.html'), html, 'utf8');
            console.log("Diagnostic receipt written successfully!");
        } catch (e) {
            console.error("Failed to write diagnostic receipt:", e);
        }

        utils.showToast("Yazdırılıyor...");
        await ipcRenderer.invoke('print-label-sheet', { html, silent: true, printerName: printPrinter, printSize: printSize });
    } catch (err) {
        console.error("Thermal receipt print error:", err);
        utils.showToast("Yazdırılırken bir hata oluştu.", "error");
    }
};

window.updateReceiptLivePreview = () => {
    const previewEl = document.getElementById('receipt-live-preview');
    if (!previewEl) return;

    const size = document.getElementById('settings-print-size')?.value || '80mm';
    const showLogo = document.getElementById('settings-print-show-logo')?.checked;
    const showTitle = document.getElementById('settings-print-show-title')?.checked;
    const showAddress = document.getElementById('settings-print-show-address')?.checked;
    const showDatetime = document.getElementById('settings-print-show-datetime')?.checked;
    const showCashier = document.getElementById('settings-print-show-cashier')?.checked;
    const showKdv = document.getElementById('settings-print-show-kdv')?.checked;
    const showBarcode = document.getElementById('settings-print-show-barcode')?.checked;
    const showTaxInfo = document.getElementById('settings-print-show-tax-info')?.checked;
    const showRegisterNo = document.getElementById('settings-print-show-register-no')?.checked;
    const marginLeft = document.getElementById('settings-print-margin-left')?.value || '0';
    const marginRight = document.getElementById('settings-print-margin-right')?.value || '0';
    const marginTop = document.getElementById('settings-print-margin-top')?.value || '0';
    const marginBottom = document.getElementById('settings-print-margin-bottom')?.value || '0';
    const footerText = document.getElementById('settings-print-footer')?.value || '';

    const lineStyle = document.getElementById('settings-print-line-style')?.value || 'dashed';
    const fontFamily = document.getElementById('settings-print-font-family')?.value || 'sans-serif';
    const fontSizeScale = parseInt(document.getElementById('settings-print-font-size')?.value || '100');

    const eodShowRefunds = document.getElementById('settings-print-eod-show-refunds')?.checked !== false;
    const eodShowNet = document.getElementById('settings-print-eod-show-net')?.checked !== false;
    const eodShowStats = document.getElementById('settings-print-eod-show-stats')?.checked !== false;
    const eodFooterText = document.getElementById('settings-print-eod-footer')?.value || 'DE-JA MARKET POS SİSTEMİ\nRapor Başarıyla Tamamlandı.';

    const padLeft = parseInt(marginLeft) || 0;
    const padRight = parseInt(marginRight) || 0;
    const padTop = Math.max(0, parseInt(marginTop) || 0);
    const padBottom = Math.max(0, parseInt(marginBottom) || 0);

    const marginLeftCss = padLeft < 0 ? `margin-left: ${padLeft}px; padding-left: 0px;` : `padding-left: ${padLeft}px;`;
    const marginRightCss = padRight < 0 ? `margin-right: ${padRight}px; padding-right: 0px;` : `padding-right: ${padRight}px;`;

    const getDivider = (style) => {
        if (style === 'none') return '<div style="margin: 6px 0;"></div>';
        if (style === 'solid') return '<div style="border-top: 1.5px solid #cbd5e1; margin: 6px 0;"></div>';
        if (style === 'double') return '<div style="border-top: 3px double #cbd5e1; margin: 6px 0;"></div>';
        if (style === 'dotted') return '<div style="border-top: 1.5px dotted #cbd5e1; margin: 6px 0;"></div>';
        return '<div style="border-top: 1.5px dashed #cbd5e1; margin: 6px 0;"></div>';
    };

    const getHeaderBorder = (style) => {
        if (style === 'none') return 'border-bottom: none;';
        if (style === 'solid') return 'border-bottom: 1.5px solid #cbd5e1;';
        if (style === 'double') return 'border-bottom: 3px double #cbd5e1;';
        if (style === 'dotted') return 'border-bottom: 1.5px dotted #cbd5e1;';
        return 'border-bottom: 1.5px dashed #cbd5e1;';
    };

    const fontCss = fontFamily === 'monospace' ? "'Courier New', Courier, monospace" : "Arial, Helvetica, sans-serif";
    const fontMultiplier = fontSizeScale / 100;
    const baseFontSizePx = (size === 'A4' ? 12 : 11) * fontMultiplier;

    previewEl.className = 'receipt-paper-preview';
    if (size === '58mm') {
        previewEl.classList.add('size-58mm');
    } else if (size === 'A4') {
        previewEl.classList.add('size-A4');
    } else {
        previewEl.classList.add('size-80mm');
    }

    previewEl.style.setProperty('font-family', fontCss, 'important');
    previewEl.style.setProperty('font-size', `${baseFontSizePx}px`, 'important');

    const currentTab = window.currentReceiptPreviewTab || 'sale';
    let html = '';
    html += `<div style="${marginLeftCss} ${marginRightCss} padding-top: ${padTop}px; padding-bottom: ${padBottom}px; box-sizing: border-box; width: 100%;">`;

    if (currentTab === 'payment') {
        // --- VERESİYE TAHSİLAT FİŞİ CANLI ÖNİZLEMESİ ---
        html += '<div class="receipt-preview-header">';
        if (showLogo) {
            html += '<div class="receipt-preview-logo">🏪</div>';
        }
        if (showTitle) {
            html += `<div class="receipt-preview-title" style="font-size: ${13 * fontMultiplier}px;">${localStorage.getItem('businessName') || 'MARKET POS'}</div>`;
        }
        if (showAddress) {
            const address = localStorage.getItem('businessAddress') || '';
            if (address) {
                html += `<div class="receipt-preview-address">${address}</div>`;
            }
        }
        html += `<div style="font-size: ${11 * fontMultiplier}px; font-weight: bold; margin-top: 4px; text-transform: uppercase; color: #10b981;">TAHSİLAT MAKBUZU</div>`;
        html += '</div>';

        html += getDivider(lineStyle);

        html += '<div class="receipt-preview-meta">';
        html += `<div class="receipt-preview-meta-row"><span>Tarih:</span><span>${new Date().toLocaleString('tr-TR')}</span></div>`;
        html += `<div class="receipt-preview-meta-row"><span>Müşteri:</span><span>Ahmet Yılmaz</span></div>`;
        if (showCashier) {
            html += `<div class="receipt-preview-meta-row"><span>Tahsil Eden:</span><span>${localStorage.getItem('userName') || 'Kasiyer'}</span></div>`;
        }
        html += `<div class="receipt-preview-meta-row"><span>Ödeme Şekli:</span><span>Nakit</span></div>`;
        html += '</div>';

        html += getDivider(lineStyle);

        html += '<div class="receipt-preview-totals">';
        html += `<div class="receipt-preview-total-row"><span>Önceki Borç:</span><span>1.500,00 ₺</span></div>`;
        html += `<div class="receipt-preview-total-row" style="color:#10b981; font-weight: bold; font-size: ${12 * fontMultiplier}px;"><span>TAHSİL EDİLEN:</span><span>500,00 ₺</span></div>`;
        html += getDivider(lineStyle);
        html += `<div class="receipt-preview-total-row grand-total" style="color:#ef4444;"><span>KALAN GÜNCEL BORÇ:</span><span>1.000,00 ₺</span></div>`;
        html += '</div>';

        html += getDivider(lineStyle);
        html += `<div class="receipt-preview-footer">Ödemeniz Alınmıştır.<br>Teşekkür Ederiz.</div>`;

    } else if (currentTab === 'eod') {
        // --- GÜN SONU RAPORU CANLI ÖNİZLEMESİ ---
        html += '<div class="receipt-preview-header">';
        if (showTitle) {
            html += `<div class="receipt-preview-title" style="font-size: ${13 * fontMultiplier}px;">${localStorage.getItem('businessName') || 'MARKET POS'}</div>`;
        }
        if (showAddress) {
            const address = localStorage.getItem('businessAddress') || '';
            if (address) {
                html += `<div class="receipt-preview-address">${address}</div>`;
            }
        }
        html += `<div style="font-size: ${11 * fontMultiplier}px; font-weight: bold; margin-top: 4px; text-transform: uppercase; color: #ec4899;">GÜN SONU RAPORU</div>`;
        html += '</div>';

        html += getDivider(lineStyle);

        html += '<div class="receipt-preview-meta">';
        html += `<div class="receipt-preview-meta-row"><span>Rapor Tarihi:</span><span>${new Date().toLocaleString('tr-TR')}</span></div>`;
        html += `<div class="receipt-preview-meta-row"><span>Dönem:</span><span>Bugün</span></div>`;
        html += `<div class="receipt-preview-meta-row"><span>Kasiyer Filtresi:</span><span>Tümü</span></div>`;
        html += `<div class="receipt-preview-meta-row"><span>Raporu Alan:</span><span>${localStorage.getItem('userName') || 'Yönetici'}</span></div>`;
        html += '</div>';

        html += `<div style="text-align: center; font-weight: bold; font-size: ${10 * fontMultiplier}px; margin: 8px 0 4px 0; ${getHeaderBorder(lineStyle)} padding-bottom: 2px;">SATIŞ DETAYLARI</div>`;
        html += '<div class="receipt-preview-meta">';
        html += `<div class="receipt-preview-meta-row"><span>Nakit Satış:</span><span>1.250,00 ₺</span></div>`;
        html += `<div class="receipt-preview-meta-row"><span>POS Satış:</span><span>850,00 ₺</span></div>`;
        html += `<div class="receipt-preview-meta-row"><span>Veresiye Satış:</span><span>200,00 ₺</span></div>`;
        html += `<div class="receipt-preview-meta-row" style="font-weight: bold; ${lineStyle === 'none' ? '' : getHeaderBorder(lineStyle)} padding-top: 2px;"><span>BRÜT CİRO:</span><span>2.300,00 ₺</span></div>`;
        html += '</div>';

        if (eodShowRefunds) {
            html += `<div style="text-align: center; font-weight: bold; font-size: ${10 * fontMultiplier}px; margin: 8px 0 4px 0; ${getHeaderBorder(lineStyle)} padding-bottom: 2px;">İADE DETAYLARI</div>`;
            html += '<div class="receipt-preview-meta">';
            html += `<div class="receipt-preview-meta-row"><span>Nakit İade:</span><span>50,00 ₺</span></div>`;
            html += `<div class="receipt-preview-meta-row"><span>POS İade:</span><span>0,00 ₺</span></div>`;
            html += `<div class="receipt-preview-meta-row" style="font-weight: bold; ${lineStyle === 'none' ? '' : getHeaderBorder(lineStyle)} padding-top: 2px;"><span>TOPLAM İADE:</span><span>50,00 ₺</span></div>`;
            html += '</div>';
        }

        if (eodShowNet) {
            html += `<div style="text-align: center; font-weight: bold; font-size: ${10 * fontMultiplier}px; margin: 8px 0 4px 0; ${getHeaderBorder(lineStyle)} padding-bottom: 2px;">NET HESAPLAR</div>`;
            html += '<div class="receipt-preview-meta">';
            html += `<div class="receipt-preview-meta-row"><span>Net Nakit Girişi:</span><span>1.200,00 ₺</span></div>`;
            html += `<div class="receipt-preview-meta-row"><span>Net POS Girişi:</span><span>850,00 ₺</span></div>`;
            html += `<div class="receipt-preview-meta-row"><span>Net Veresiye:</span><span>200,00 ₺</span></div>`;
            html += `<div class="receipt-preview-meta-row" style="font-weight: bold; color: #10b981; font-size: ${12 * fontMultiplier}px; ${lineStyle === 'none' ? '' : getHeaderBorder(lineStyle)} padding-top: 4px;"><span>NET CİRO:</span><span>2.250,00 ₺</span></div>`;
            html += '</div>';
        }

        if (eodShowStats) {
            html += `<div style="text-align: center; font-weight: bold; font-size: ${10 * fontMultiplier}px; margin: 8px 0 4px 0; ${getHeaderBorder(lineStyle)} padding-bottom: 2px;">İŞLEM İSTATİSTİKLERİ</div>`;
            html += '<div class="receipt-preview-meta">';
            html += `<div class="receipt-preview-meta-row"><span>Satış Fişi Adedi:</span><span>42</span></div>`;
            html += `<div class="receipt-preview-meta-row"><span>İade Fişi Adedi:</span><span>2</span></div>`;
            html += `<div class="receipt-preview-meta-row"><span>Toplam Fiş Adedi:</span><span>44</span></div>`;
            html += `<div class="receipt-preview-meta-row"><span>Satılan Ürün Miktarı:</span><span>158 Adet</span></div>`;
            html += '</div>';
        }

        html += getDivider(lineStyle);

        html += `<div class="receipt-preview-footer" style="white-space: pre-wrap;">${eodFooterText}</div>`;

    } else {
        // --- ALIŞVERİŞ FİŞİ CANLI ÖNİZLEMESİ ---
        html += '<div class="receipt-preview-header">';
        if (showLogo) {
            html += '<div class="receipt-preview-logo">🏪</div>';
        }
        if (showTitle) {
            html += `<div class="receipt-preview-title" style="font-size: ${13 * fontMultiplier}px;">${localStorage.getItem('businessName') || 'MARKET POS'}</div>`;
        }
        if (showAddress) {
            const address = localStorage.getItem('businessAddress') || '';
            if (address) {
                html += `<div class="receipt-preview-address">${address}</div>`;
            }
        }
        if (showTaxInfo) {
            const taxOffice = localStorage.getItem('taxOffice') || '';
            const taxNumber = localStorage.getItem('taxNumber') || '';
            if (taxOffice || taxNumber) {
                html += `<div style="font-size: 9px; line-height: 1.2;">V.D: ${taxOffice}<br>V.No: ${taxNumber}</div>`;
            }
        }
        html += '<div style="font-size: 9px; font-weight: bold; margin-top: 2px;">FİŞ / SATIŞ BELGESİ</div>';
        html += '</div>';

        html += getDivider(lineStyle);

        html += '<div class="receipt-preview-meta">';
        if (showDatetime) {
            html += `<div class="receipt-preview-meta-row"><span>Tarih:</span><span>${new Date().toLocaleString('tr-TR')}</span></div>`;
        }
        html += `<div class="receipt-preview-meta-row"><span>Fiş No:</span><span>#123456</span></div>`;
        if (showRegisterNo) {
            html += `<div class="receipt-preview-meta-row"><span>Kasa No:</span><span>${localStorage.getItem('registerNo') || 'Kasa 1'}</span></div>`;
        }
        if (showCashier) {
            html += `<div class="receipt-preview-meta-row"><span>Kasiyer:</span><span>${localStorage.getItem('userName') || 'Kasiyer'}</span></div>`;
        }
        html += `<div class="receipt-preview-meta-row"><span>Ödeme:</span><span>Nakit</span></div>`;
        html += '</div>';

        html += getDivider(lineStyle);

        html += '<div class="receipt-preview-items">';
        html += `
            <div class="receipt-preview-item-row" style="font-weight: 800; ${getHeaderBorder(lineStyle)} padding-bottom: 2px;">
                <span>Ürün Adı</span>
                <span>Tutar</span>
            </div>
            <div class="receipt-preview-item-row">
                <div class="receipt-preview-item-desc">
                    <span style="font-weight: bold;">Sütaş Süt 1L</span>
                    <span style="color:#64748b; font-size: 8px;">1 x 32.50 ₺${showKdv ? ' (%1)' : ''}</span>
                </div>
                <span style="font-weight: bold; align-self: center;">32.50 ₺</span>
            </div>
            <div class="receipt-preview-item-row">
                <div class="receipt-preview-item-desc">
                    <span style="font-weight: bold;">Ekmek 250g</span>
                    <span style="color:#64748b; font-size: 8px;">2 x 10.00 ₺${showKdv ? ' (%1)' : ''}</span>
                </div>
                <span style="font-weight: bold; align-self: center;">20.00 ₺</span>
            </div>
        `;
        html += '</div>';

        html += getDivider(lineStyle);

        html += '<div class="receipt-preview-totals">';
        if (showKdv) {
            html += `
                <div class="receipt-preview-total-row"><span>Ara Toplam:</span><span>44.49 ₺</span></div>
                <div class="receipt-preview-total-row"><span>KDV Toplamı:</span><span>8.01 ₺</span></div>
            `;
        }
        html += `
            <div class="receipt-preview-total-row" style="color:#f59e0b; font-size:11px;">
                <span>İndirim (demo):</span><span>-5.00 ₺</span>
            </div>
            <div class="receipt-preview-total-row grand-total">
                <span>GENEL TOPLAM:</span>
                <span>47.50 ₺</span>
            </div>
        `;
        html += '</div>';

        if (showKdv) {
            html += `
                <div style="${getHeaderBorder(lineStyle)} margin-top: 6px; padding-top: 4px;">
                    <table style="width:100%; font-size: 9px; border-collapse: collapse;">
                        <tr>
                            <th style="text-align: left; ${getHeaderBorder(lineStyle)} padding-bottom: 2px;">KDV Oranı</th>
                            <th style="text-align: right; ${getHeaderBorder(lineStyle)} padding-bottom: 2px;">Matrah</th>
                            <th style="text-align: right; ${getHeaderBorder(lineStyle)} padding-bottom: 2px;">KDV Tutarı</th>
                        </tr>
                        <tr>
                            <td style="text-align: left; font-weight: bold; padding-top: 2px;">%1</td>
                            <td style="text-align: right; padding-top: 2px;">44.49 ₺</td>
                            <td style="text-align: right; padding-top: 2px;">8.01 ₺</td>
                        </tr>
                    </table>
                </div>
            `;
        }

        if (footerText.trim()) {
            html += `<div class="receipt-preview-footer">${footerText.replace(/\\n/g, '<br>').replace(/\n/g, '<br>')}</div>`;
        } else {
            html += `<div class="receipt-preview-footer">Teşekkür Ederiz!<br>Yine Bekleriz.</div>`;
        }

        if (showBarcode) {
            html += `
                <div class="receipt-preview-barcode-container">
                    <svg id="receipt-preview-barcode-svg" class="receipt-preview-barcode-svg"></svg>
                </div>
            `;
        }

        html += `<div style="font-size: 8px; font-weight: normal; text-align: center; margin-top: 6px; color: #64748b;">İadeler için fiş ibrazı gereklidir.</div>`;
    }

    html += `</div>`; // Wrapper div

    previewEl.innerHTML = html;

    if (currentTab === 'sale' && showBarcode && window.JsBarcode) {
        try {
            window.JsBarcode("#receipt-preview-barcode-svg", "123456789012", {
                format: "EAN13",
                width: 1.0,
                height: 25,
                displayValue: true,
                fontSize: 8,
                margin: 0
            });
        } catch(e) {
            console.error("Preview JsBarcode error:", e);
        }
    }
};

// ---------------------------------------------------------
// 5. INITIALIZATION
// ---------------------------------------------------------

function syncDbSettingsToLocalStorage(dbSettings) {
    if (!dbSettings || typeof dbSettings !== 'object') return;
    for (const key of Object.keys(dbSettings)) {
        const val = dbSettings[key];
        if (val !== undefined && val !== null) {
            if (typeof val === 'object') {
                localStorage.setItem(key, JSON.stringify(val));
            } else {
                localStorage.setItem(key, String(val));
            }
        }
    }
}

async function init() {
    try {
        console.log("App starting...");
        try {
            const dbSettings = await ipcRenderer.invoke('get-db-settings') || {};
            syncDbSettingsToLocalStorage(dbSettings);
        } catch (settingsErr) {
            console.error("Failed to load settings from DB:", settingsErr);
        }
        await reloadData();
        
        const settings = uiManager.loadSettingsUI();
        currentKdvRate = settings.kdvRate;
        updateSidebarUI(settings.businessName, settings.userName);

        renderQuickButtons();
        setupEventListeners();
        if (scaleManager) scaleManager.init(ipcRenderer, utils);
        if (virtualKeyboardManager) virtualKeyboardManager.init(utils);
        if (loginUIController) loginUIController.init(ipcRenderer, utils);
        setupTouchRefundMode();
        window.initAutoBackup(true).catch(console.error);
        
        const updateClock = () => {
            const t = document.getElementById('current-time');
            if (t) t.textContent = new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
        };
        updateClock();
        setInterval(updateClock, 1000);
        
        // Initial Theme
        if (localStorage.getItem('theme') === 'light') document.body.classList.add('light-mode');
        
        // Initial Performance Mode
        if (localStorage.getItem('performanceMode') === 'true') document.body.classList.add('performance-mode');
        
        // Apply Touch POS scale
        const touchScale = localStorage.getItem('touchScale') || 'medium';
        applyTouchScale(touchScale);

        const quickImageSize = localStorage.getItem('quickItemImageSize') || '64';
        applyQuickImageSize(quickImageSize);

        // Check if query is mode=touch
        const urlParams = new URLSearchParams(window.location.search);
        const isTouchWindow = urlParams.get('mode') === 'touch';
        
        if (isTouchWindow) {
            document.body.classList.add('touch-window-active');
            const salesView = document.getElementById('sales-view');
            if (salesView) {
                salesView.classList.add('touch-pos-mode');
                salesView.classList.remove('hide-quick-items'); // Dokunmatik ekranda hızlı satışı her zaman varsayılan olarak göster
            }
            
            // Dokunmatik kasa penceresinde hızlı ürün aç/kapat butonunu kaldır
            const toggleQuickBtn = document.getElementById('toggle-quick-items');
            if (toggleQuickBtn) {
                toggleQuickBtn.remove();
            }
            
            // Show close button and bind its click handler
            const closeBtn = document.getElementById('close-touch-window-btn');
            if (closeBtn) {
                closeBtn.style.display = 'flex';
                closeBtn.onclick = () => window.close();
            }
            
            // Hide the toggle mode button since we are already in touch window
            const posToggle = document.getElementById('pos-mode-toggle');
            if (posToggle) {
                posToggle.style.display = 'none';
            }
            
            // Force sales view to be active
            showView('sales-view');
            setupTouchPosFeatures();
        }
        
        // Beklet/Bekleyenler butonları her modda çalışmalı
        setupTouchSuspension();
        updateSuspendedBadge();
        
        // Kasiyer yönetimini başlat
        loadCashiers();
        setupCashierManagement();
        
        
        setupCustomerFeatures();
        setupInvoiceFeatures();
        initSystemResetFeature();
        
        console.log("App ready.");
    } catch (err) {
        alert("Kritik hata: " + err.message + "\n\nStack:\n" + err.stack);
    }
}

async function reloadData(options = { all: true }) {
    if (options.all || options.type === 'products') {
        dbProducts = await invManager.loadAllProducts();
        renderInventory();
        renderQuickButtons();
        const salesView = document.getElementById('sales-view');
        if (salesView && salesView.classList.contains('touch-pos-mode')) {
            setupTouchCategories();
            renderQuickButtonsFiltered();
        }
    }
    
    if (options.all || options.type === 'customers') {
        dbCustomers = await ipcRenderer.invoke('get-customers') || [];
        if (document.getElementById('customers-view') && document.getElementById('customers-view').classList.contains('active')) window.renderCustomersList();
    }
    
    if (options.all || options.type === 'invoices') {
        dbInvoices = await ipcRenderer.invoke('get-invoices') || [];
        if (document.getElementById('invoices-view') && document.getElementById('invoices-view').classList.contains('active')) window.renderInvoicesList();
    }
    
    if (options.all || options.type === 'suppliers') {
        dbSuppliers = await ipcRenderer.invoke('get-suppliers') || [];
        if (document.getElementById('invoices-view') && document.getElementById('invoices-view').classList.contains('active')) window.renderSuppliersList();
    }
    
    if (options.all || options.type === 'reports') {
        if (document.getElementById('reports-view') && document.getElementById('reports-view').classList.contains('active')) {
            if (typeof window.renderReports === 'function') window.renderReports();
        }
    }

    if (options.all) {
        // Ayarları yeniden oku ve uygula
        const touchScale = localStorage.getItem('touchScale') || 'medium';
        applyTouchScale(touchScale);
        const quickImageSize = localStorage.getItem('quickItemImageSize') || '64';
        applyQuickImageSize(quickImageSize);

        try {
            const storedGroups = localStorage.getItem('quickGroups');
            if (storedGroups) {
                quickGroups = JSON.parse(storedGroups);
                if (!quickGroups || typeof quickGroups !== 'object' || Array.isArray(quickGroups)) {
                    quickGroups = { "Genel": [] };
                }
            } else {
                let legacyItems = [];
                try { legacyItems = JSON.parse(localStorage.getItem('quickItems')) || []; } catch(e) { legacyItems = []; }
                if (legacyItems.length > 50) legacyItems = legacyItems.slice(0, 50);
                quickGroups = { "Genel": legacyItems };
                localStorage.setItem('quickGroups', JSON.stringify(quickGroups));
            }
        } catch(e) {
            quickGroups = { "Genel": [] };
        }
        if (!quickGroups || typeof quickGroups !== 'object' || Array.isArray(quickGroups)) {
            quickGroups = { "Genel": [] };
        }
        if (!quickGroups["Genel"]) quickGroups["Genel"] = [];
        
        loadCashiers();
    }
}

function setupEventListeners() {
    // ─── İNDİRİM BUTONLARI ───────────────────────────────────────────────────
    const applyDiscountBtn = document.getElementById('apply-discount-btn');
    const clearDiscountBtn = document.getElementById('clear-discount-btn');

    if (applyDiscountBtn) {
        applyDiscountBtn.onclick = () => {
            const type = document.getElementById('discount-type')?.value || 'amount';
            const value = parseFloat(document.getElementById('discount-value')?.value) || 0;
            if (value <= 0) {
                utils.showToast('Lütfen geçerli bir indirim değeri girin.', 'warning');
                return;
            }
            const totals = cartManager.calculateTotals(currentKdvRate);
            if (type === 'amount' && value >= totals.subtotal + totals.tax) {
                utils.showToast('İndirim tutarı sepet toplamını geçemez.', 'warning');
                return;
            }
            if (type === 'percent' && value > 100) {
                utils.showToast('Yüzde değeri 100\'den büyük olamaz.', 'warning');
                return;
            }
            cartManager.setDiscount(type, value);
            renderCart();
            const label = type === 'percent' ? `%${value}` : `${value.toFixed(2)} ₺`;
            utils.showToast(`İndirim uygulandı: ${label}`, 'success');
        };
    }

    if (clearDiscountBtn) {
        clearDiscountBtn.onclick = () => {
            cartManager.clearDiscount();
            const dvInput = document.getElementById('discount-value');
            if (dvInput) dvInput.value = '';
            renderCart();
            utils.showToast('İndirim kaldırıldı.', 'info');
        };
    }

    // ─── LOGO YÜKLEME BUTONLARI ──────────────────────────────────────────────
    const uploadLogoBtn = document.getElementById('upload-logo-btn');
    const deleteLogoBtn = document.getElementById('delete-logo-btn');
    const logoPreviewImg = document.getElementById('logo-preview-img');
    const logoPreviewEmoji = document.getElementById('logo-preview-emoji');

    const setLogoPreview = (base64) => {
        if (base64 && logoPreviewImg && logoPreviewEmoji) {
            logoPreviewImg.src = base64;
            logoPreviewImg.style.display = 'block';
            logoPreviewEmoji.style.display = 'none';
        } else if (logoPreviewImg && logoPreviewEmoji) {
            logoPreviewImg.style.display = 'none';
            logoPreviewEmoji.style.display = '';
        }
    };

    // Sayfa açılışında mevcut logoyu yükle
    ipcRenderer.invoke('get-business-logo').then(base64 => {
        setLogoPreview(base64);
    }).catch(() => {});

    if (uploadLogoBtn) {
        uploadLogoBtn.onclick = async () => {
            try {
                const result = await ipcRenderer.invoke('upload-business-logo');
                if (result && result.base64) {
                    setLogoPreview(result.base64);
                    utils.showToast('Logo başarıyla yüklendi!', 'success');
                }
            } catch (err) {
                console.error('Logo yükleme hatası:', err);
                utils.showToast('Logo yüklenirken hata oluştu.', 'error');
            }
        };
    }

    if (deleteLogoBtn) {
        deleteLogoBtn.onclick = async () => {
            try {
                await ipcRenderer.invoke('delete-business-logo');
                setLogoPreview(null);
                utils.showToast('Logo silindi.', 'success');
            } catch (err) {
                utils.showToast('Logo silinirken hata oluştu.', 'error');
            }
        };
    }

    // Infinite Scroll for Inventory List (Sentinel Observer)
    const sentinel = document.getElementById('inventory-sentinel');
    if (sentinel) {
        const observer = new IntersectionObserver((entries) => {
            if (entries[0].isIntersecting) {
                const activeView = document.querySelector('.view-container.active');
                if (activeView && activeView.id === 'inventory-view') {
                    const filtered = invManager.filterProducts(currentFilters.query, currentFilters);
                    const maxPage = Math.ceil(filtered.length / 50); // pageSize = 50
                    if (inventoryPage < maxPage) {
                        inventoryPage++;
                        renderInventory(); // Yenilerini de dahil ederek tüm listeyi yeniden çiz
                    }
                }
            }
        }, { root: document.querySelector('#inventory-view .table-container'), threshold: 0.1 });
        observer.observe(sentinel);
    }


    // Navigation
    document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.onclick = () => {
            const targetId = btn.getAttribute('data-target');
            if (showView(targetId) !== false) {
                document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
            }
        };
    });

    // Settings Sub-group Navigation (Big Menu Cards)
    document.querySelectorAll('.settings-menu-card').forEach(card => {
        card.onclick = () => {
            const targetGroup = card.getAttribute('data-target');
            if (!hasSettingsPermission(targetGroup)) {
                utils.showToast("Bu bölüme erişim yetkiniz bulunmamaktadır.", "warning");
                return;
            }
            showSettingsSubGroup(targetGroup);
        };
    });

    // Settings General Header Back Button
    const settingsBackBtn = document.getElementById('btn-settings-back');
    if (settingsBackBtn) {
        settingsBackBtn.onclick = () => {
            showSettingsSubGroup(null);
        };
    }

    // Auto-update event listeners (button clicks)
    const btnCheckUpdates = document.getElementById('btn-check-updates');
    if (btnCheckUpdates) {
        btnCheckUpdates.onclick = () => {
            btnCheckUpdates.disabled = true;
            btnCheckUpdates.innerHTML = `<span class="material-symbols-rounded" style="font-size:16px; animation: spin 1s linear infinite;">sync</span> Denetleniyor...`;
            ipcRenderer.send('check-for-updates');
        };
    }

    const btnInstallUpdate = document.getElementById('btn-install-update');
    if (btnInstallUpdate) {
        btnInstallUpdate.onclick = () => {
            ipcRenderer.send('install-update-now');
        };
    }

    // Settings Group Local Back Buttons
    document.querySelectorAll('.btn-settings-group-back').forEach(btn => {
        btn.onclick = () => {
            showSettingsSubGroup(null);
        };
    });

    // Barcode Search
    const barcodeInput = document.getElementById('barcode-input');
    const clearBarcodeBtn = document.getElementById('clear-barcode-btn');
    if (barcodeInput) {
        barcodeInput.addEventListener('keydown', (e) => {
            if (e.key === '*') {
                const val = barcodeInput.value.trim();
                const parsedQty = parseFloat(val.replace(',', '.'));
                if (!isNaN(parsedQty) && parsedQty > 0) {
                    touchQuantityMultiplier = parsedQty;
                    updateBarcodeMultiplierUI();
                    if (typeof updateNumpadQtyButton === 'function') updateNumpadQtyButton();
                    if (typeof utils !== 'undefined' && utils.showToast) {
                         utils.showToast(`Çarpan: x${parsedQty}`, 'info');
                    }
                    barcodeInput.value = '';
                    if (clearBarcodeBtn) clearBarcodeBtn.style.display = 'none';
                    e.preventDefault();
                }
            }
        });
        barcodeInput.addEventListener('input', (e) => {
            const val = e.target.value;
            if (clearBarcodeBtn) clearBarcodeBtn.style.display = val ? 'block' : 'none';
            handleLiveSearch(val);
        });
        barcodeInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                let val = barcodeInput.value.trim();
                
                // Klavye miktar çarpanı desteği (örn: 5* veya 5*869...)
                if (val.includes('*')) {
                    const parts = val.split('*');
                    const qtyStr = parts[0].trim();
                    const barcodeStr = parts.slice(1).join('*').trim();
                    
                    const parsedQty = parseFloat(qtyStr.replace(',', '.'));
                    if (!isNaN(parsedQty) && parsedQty > 0) {
                        touchQuantityMultiplier = parsedQty;
                        updateBarcodeMultiplierUI();
                        updateNumpadQtyButton();
                    }
                    
                    if (barcodeStr) {
                        handleBarcode(barcodeStr);
                    } else {
                        // Sadece çarpan girildi
                        barcodeInput.value = '';
                        if (clearBarcodeBtn) clearBarcodeBtn.style.display = 'none';
                        return;
                    }
                } else if (val) {
                    handleBarcode(val);
                }
                
                barcodeInput.value = '';
                if (clearBarcodeBtn) clearBarcodeBtn.style.display = 'none';
            }
        });
    }
    if (clearBarcodeBtn && barcodeInput) {
        clearBarcodeBtn.onclick = () => {
            barcodeInput.value = '';
            clearBarcodeBtn.style.display = 'none';
            handleLiveSearch('');
            barcodeInput.focus();
        };
    }

    // POS Satış İşlemi Helper Fonksiyonu
    const triggerPOSSale = (amount, onConfirm, onCancel) => {
        const modal = document.getElementById('pos-payment-modal');
        const titleEl = document.getElementById('pos-modal-title');
        const amountEl = document.getElementById('pos-modal-amount');
        const statusEl = document.getElementById('pos-modal-status');
        const actionsEl = document.getElementById('pos-modal-actions');
        const cancelBtn = document.getElementById('pos-action-cancel');
        const retryBtn = document.getElementById('pos-action-retry');
        const approveBtn = document.getElementById('pos-action-approve');
        const spinnerContainer = document.getElementById('pos-modal-icon-container');

        if (!modal) {
            onConfirm();
            return;
        }

        amountEl.textContent = `${amount.toFixed(2)} ₺`;
        titleEl.textContent = 'POS Cihazına Gönderiliyor';
        statusEl.textContent = 'POS cihazı ile bağlantı kuruluyor. Lütfen bekleyin...';
        actionsEl.style.display = 'none';
        if (spinnerContainer) {
            spinnerContainer.innerHTML = '<div class="pos-spinner" style="width: 60px; height: 60px; border: 4px solid rgba(16, 185, 129, 0.1); border-top: 4px solid var(--primary-color); border-radius: 50%; animation: spin 1s linear infinite; margin: 0 auto;"></div>';
        }

        modal.classList.add('active');

        const connType = localStorage.getItem('posConnType') || 'simulator';
        const host = localStorage.getItem('posIp') || '192.168.1.150';
        const port = parseInt(localStorage.getItem('posPort')) || 4300;
        const comPort = localStorage.getItem('posCom') || 'COM2';

        let isCancelled = false;

        const cleanup = () => {
            modal.classList.remove('active');
        };

        cancelBtn.onclick = () => {
            isCancelled = true;
            cleanup();
            onCancel();
        };

        approveBtn.onclick = () => {
            cleanup();
            onConfirm();
        };

        const runTransaction = async () => {
            if (connType === 'simulator') {
                try {
                    // Adım 1: Bağlanılıyor (800ms)
                    await new Promise((resolve, reject) => {
                        setTimeout(() => {
                            if (isCancelled) reject(new Error('cancelled'));
                            else resolve();
                        }, 800);
                    });

                    // Adım 2: Kart bekleniyor (1800ms)
                    titleEl.textContent = 'Kart Bekleniyor';
                    statusEl.textContent = 'Lütfen kartınızı POS cihazına yaklaştırın veya yerleştirin...';
                    if (spinnerContainer) {
                        spinnerContainer.innerHTML = '<span class="material-symbols-rounded" style="font-size: 56px; color: var(--accent-color); animation: pulseBorder 1s infinite alternate; display: inline-block;">contactless</span>';
                    }

                    await new Promise((resolve, reject) => {
                        setTimeout(() => {
                            if (isCancelled) reject(new Error('cancelled'));
                            else resolve();
                        }, 1800);
                    });

                    // Adım 3: Banka Onayı (800ms)
                    titleEl.textContent = 'İşlem Onaylanıyor';
                    statusEl.textContent = 'Banka ile iletişim kuruluyor, lütfen bekleyin...';
                    if (spinnerContainer) {
                        spinnerContainer.innerHTML = '<div class="pos-spinner" style="width: 60px; height: 60px; border: 4px solid rgba(16, 185, 129, 0.1); border-top: 4px solid var(--primary-color); border-radius: 50%; animation: spin 1s linear infinite; margin: 0 auto;"></div>';
                    }

                    await new Promise((resolve, reject) => {
                        setTimeout(() => {
                            if (isCancelled) reject(new Error('cancelled'));
                            else resolve();
                        }, 800);
                    });

                    // Adım 4: Başarılı
                    titleEl.textContent = 'Ödeme Onaylandı';
                    statusEl.textContent = 'İşlem başarıyla tamamlandı. Fiş yazdırılıyor...';
                    if (spinnerContainer) {
                        spinnerContainer.innerHTML = '<span class="material-symbols-rounded" style="font-size: 56px; color: var(--primary-color);">check_circle</span>';
                    }

                    await new Promise(resolve => setTimeout(resolve, 800));
                    cleanup();
                    onConfirm();

                } catch (err) {
                    if (err.message !== 'cancelled') {
                        showErrorState('Simülasyon işlem hatası.');
                    }
                }
            } else {
                // Fiziki Cihaz Entegrasyonu
                try {
                    const result = await ipcRenderer.invoke('send-to-pos', { amount, config: { type: connType, host, port, comPort } });
                    if (isCancelled) return;

                    if (result.success) {
                        titleEl.textContent = 'Ödeme Onaylandı';
                        statusEl.textContent = 'İşlem başarıyla tamamlandı. Fiş yazdırılıyor...';
                        if (spinnerContainer) {
                            spinnerContainer.innerHTML = '<span class="material-symbols-rounded" style="font-size: 56px; color: var(--primary-color);">check_circle</span>';
                        }
                        await new Promise(resolve => setTimeout(resolve, 800));
                        cleanup();
                        onConfirm();
                    } else {
                        showErrorState(result.message);
                    }
                } catch (err) {
                    if (!isCancelled) {
                        showErrorState(err.message);
                    }
                }
            }
        };

        const showErrorState = (msg) => {
            titleEl.textContent = 'Ödeme Başarısız';
            statusEl.textContent = `Hata: ${msg || 'POS cihazı ile bağlantı kurulamadı.'}`;
            if (spinnerContainer) {
                spinnerContainer.innerHTML = '<span class="material-symbols-rounded" style="font-size: 56px; color: var(--danger);">error</span>';
            }
            actionsEl.style.display = 'flex';
        };

        retryBtn.onclick = () => {
            titleEl.textContent = 'POS Cihazına Gönderiliyor';
            statusEl.textContent = 'POS cihazı ile bağlantı kuruluyor. Lütfen bekleyin...';
            actionsEl.style.display = 'none';
            if (spinnerContainer) {
                spinnerContainer.innerHTML = '<div class="pos-spinner" style="width: 60px; height: 60px; border: 4px solid rgba(16, 185, 129, 0.1); border-top: 4px solid var(--primary-color); border-radius: 50%; animation: spin 1s linear infinite; margin: 0 auto;"></div>';
            }
            runTransaction();
        };

        runTransaction();
    };

    // Checkout
    const finalizeBtn = document.getElementById('finalize-sale');
    if (finalizeBtn) {
        finalizeBtn.onclick = async () => {
            const cart = cartManager.getCart();
            const totalsData = cartManager.calculateTotals(currentKdvRate);
            const total = totalsData.total;
            const discountAmount = totalsData.discountAmount || 0;
            if (cart.length === 0) { utils.showToast("Sepet boş!", "warning"); return; }
            
            // Get active payment method from DOM
            let paymentMethod = 'Nakit';
            let posAmount = 0;
            let cashAmount = total;
            
            const btnPosActive = document.getElementById('btn-pos')?.classList.contains('active');
            const btnMixedActive = document.getElementById('btn-mixed')?.classList.contains('active');
            const btnVeresiyeActive = document.getElementById('btn-veresiye')?.classList.contains('active');
            let customerId = '';
            let customerName = '';
            
            if (btnPosActive) {
                paymentMethod = 'POS';
                posAmount = total;
                cashAmount = 0;
            } else if (btnMixedActive) {
                const mixedCashInput = document.getElementById('mixed-cash-amount');
                const mixedPosInput = document.getElementById('mixed-pos-amount');
                cashAmount = parseFloat(mixedCashInput?.value) || 0;
                posAmount = parseFloat(mixedPosInput?.value) || 0;
                paymentMethod = `Nakit+POS (Nakit: ${cashAmount.toFixed(2)} ₺, POS: ${posAmount.toFixed(2)} ₺)`;
            } else if (btnVeresiyeActive) {
                customerId = document.getElementById('selected-customer-id')?.value;
                if (!customerId) {
                    utils.showToast("Lütfen bir veresiye müşteri seçin!", "warning");
                    return;
                }
                const customer = dbCustomers.find(c => c.id === customerId);
                if (!customer) {
                    utils.showToast("Müşteri bulunamadı!", "error");
                    return;
                }
                customerName = customer.name;
                
                // Limit check
                if (customer.limit > 0 && (customer.balance || 0) + total > customer.limit) {
                    utils.showToast(`Müşteri limiti yetersiz! Limit: ${customer.limit.toFixed(2)} ₺, Borç: ${(customer.balance || 0).toFixed(2)} ₺, Sepet: ${total.toFixed(2)} ₺`, "error");
                    return;
                }
                
                paymentMethod = `Veresiye (${customerName})`;
                cashAmount = 0;
                posAmount = 0;
            }
            
            const finalPaymentMethod = paymentMethod + (isRefundMode ? " (İADE)" : "");
            const cartCopy = JSON.parse(JSON.stringify(cart));
            
            const completeSale = async () => {
                if (btnVeresiyeActive && customerId) {
                    await ipcRenderer.invoke('add-customer-transaction', {
                        customerId: customerId,
                        type: 'borc',
                        amount: total,
                        description: isRefundMode ? `İade Fişi #${Date.now().toString().slice(-6)}` : `Satış Fişi #${Date.now().toString().slice(-6)}`
                    });
                }
                // İndirim bilgisini de actions.checkout'a gönder
                const saleId = await actions.checkout(cart, total, finalPaymentMethod, activeCashierName, discountAmount);
                if (saleId) {
                    if (btnVeresiyeActive) {
                        const clearCustBtn = document.getElementById('clear-selected-customer');
                        if (clearCustBtn) clearCustBtn.click();
                    }
                    
                    // Müşteri ekranında "Teşekkür Ederiz" mesajını göster
                    ipcRenderer.send('customer-display-success');
                    
                    // Check if auto receipt printing is enabled
                    const autoPrint = localStorage.getItem('autoPrint') === 'true' || localStorage.getItem('autoPrint') === null;
                    console.log("Checkout complete. autoPrint =", autoPrint);
                    if (autoPrint) {
                        const saleObj = {
                            id: saleId,
                            timestamp: Date.now(),
                            total_amount: total,
                            items: cartCopy,
                            paymentMethod: finalPaymentMethod,
                            cashier: activeCashierName,
                            discount: discountAmount
                        };
                        window.printThermalReceipt(saleObj);
                    }

                    cartManager.clearCart(); renderCart();
                    // İndirim input alanını temizle
                    const dvInput = document.getElementById('discount-value');
                    if (dvInput) dvInput.value = '';
                    
                    if (isRefundMode) {
                        const refundBtn = document.getElementById('refund-mode-btn');
                        if (refundBtn) refundBtn.click(); // Turn off refund mode
                    }

                    const cInput = document.getElementById('cash-received');
                    const cDisplay = document.getElementById('change-amount');
                    if (cInput) cInput.value = '';
                    if (cDisplay) cDisplay.textContent = '0.00 ₺';
                    if (btnCash) btnCash.click(); // Reset payment method to Cash
                    await reloadData();
                    utils.showToast(isRefundMode ? "İade işlemi tamamlandı." : "Satış tamamlandı.");
                    restoreFocus();
                }
            };

            if (posAmount > 0) {
                triggerPOSSale(posAmount, completeSale, () => {
                    utils.showToast("POS işlemi kullanıcı tarafından iptal edildi.", "warning");
                });
            } else {
                await completeSale();
            }
        };
    }

    // Inventory Filters
    const invSearch = document.getElementById('inventory-search');
    if (invSearch) {
        invSearch.addEventListener('input', utils.debounce((e) => {
            currentFilters.query = e.target.value;
            inventoryPage = 1; renderInventory();
        }, 300));
    }

    const clearInvSearch = document.getElementById('clear-inventory-search');
    if (clearInvSearch) {
        clearInvSearch.onclick = () => {
            if (invSearch) {
                invSearch.value = '';
                currentFilters.query = '';
                inventoryPage = 1;
                renderInventory();
            }
        };
    }

    // --- GELİŞMİŞ ENVANTER FİLTRELERİ & SIRALAMA DİNLEYİCİLERİ ---
    const filterStockStatus = document.getElementById('filter-stock-status');
    if (filterStockStatus) {
        filterStockStatus.onchange = (e) => {
            currentFilters.stockStatus = e.target.value;
            inventoryPage = 1;
            renderInventory();
        };
    }

    const filterDateRange = document.getElementById('filter-date-range');
    if (filterDateRange) {
        filterDateRange.onchange = (e) => {
            currentFilters.dateRange = e.target.value;
            inventoryPage = 1;
            renderInventory();
        };
    }

    const filterCategory = document.getElementById('filter-category');
    if (filterCategory) {
        filterCategory.onchange = (e) => {
            currentFilters.category = e.target.value;
            inventoryPage = 1;
            renderInventory();
        };
    }

    const applyPriceFilterBtn = document.getElementById('apply-price-filter-btn');
    if (applyPriceFilterBtn) {
        applyPriceFilterBtn.onclick = () => {
            const minInput = document.getElementById('filter-min-price');
            const maxInput = document.getElementById('filter-max-price');
            currentFilters.minPrice = minInput ? minInput.value.trim() : '';
            currentFilters.maxPrice = maxInput ? maxInput.value.trim() : '';
            inventoryPage = 1;
            renderInventory();
        };
    }

    const filterSortBy = document.getElementById('filter-sort-by');
    if (filterSortBy) {
        filterSortBy.onchange = (e) => {
            const parts = e.target.value.split('-');
            currentFilters.sortCol = parts[0];
            currentFilters.sortDir = parts[1] || 'asc';
            inventoryPage = 1;
            renderInventory();
        };
    }

    const resetFiltersBtn = document.getElementById('reset-filters-btn');
    if (resetFiltersBtn) {
        resetFiltersBtn.onclick = () => {
            const invSearchInput = document.getElementById('inventory-search');
            if (invSearchInput) invSearchInput.value = '';
            
            if (filterStockStatus) filterStockStatus.value = 'all';
            if (filterDateRange) filterDateRange.value = 'all';
            if (filterCategory) filterCategory.value = 'all';
            
            const minInput = document.getElementById('filter-min-price');
            const maxInput = document.getElementById('filter-max-price');
            if (minInput) minInput.value = '';
            if (maxInput) maxInput.value = '';
            
            if (filterSortBy) filterSortBy.value = 'createdAt-desc';

            currentFilters = { 
                query: '', 
                stockStatus: 'all', 
                category: 'all',
                dateRange: 'all', 
                sortCol: 'createdAt', 
                sortDir: 'desc', 
                minPrice: '', 
                maxPrice: '' 
            };
            
            inventoryPage = 1;
            renderInventory();
        };
    }

    // Tablo başlıklarına tıklayarak sıralama
    document.querySelectorAll('.product-table th.sortable').forEach(th => {
        th.onclick = () => {
            const col = th.getAttribute('data-sort');
            const dir = (currentFilters.sortCol === col && currentFilters.sortDir === 'asc') ? 'desc' : 'asc';
            
            currentFilters.sortCol = col;
            currentFilters.sortDir = dir;
            
            // Sıralama dropdown'ını senkronize et
            if (filterSortBy) {
                const combinedValue = `${col}-${dir}`;
                const optionExists = Array.from(filterSortBy.options).some(opt => opt.value === combinedValue);
                if (optionExists) {
                    filterSortBy.value = combinedValue;
                }
            }
            
            inventoryPage = 1;
            renderInventory();
        };
    });

    // Excel Export (Important!)
    const exportBtn = document.getElementById('export-inventory-btn');
    if (exportBtn) {
        exportBtn.onclick = async () => {
            try {
                const filtered = invManager.filterProducts(currentFilters.query, currentFilters);
                await actions.exportToExcel(filtered);
            } catch(e) {
                utils.showToast("Excel dışa aktarma başarısız: " + e.message, "error");
            }
        };
    }

    const importBtn = document.getElementById('import-excel-btn');
    if (importBtn) {
        importBtn.onclick = async () => {
            if (await actions.importExcel()) await reloadData();
        };
    }

    const clearCartBtn = document.getElementById('clear-cart');
    if (clearCartBtn) {
        clearCartBtn.onclick = () => {
            cartManager.clearCart(); 
            renderCart();
            if (cashInput) cashInput.value = '';
            if (changeDisplay) changeDisplay.textContent = '0.00 ₺';
            if (btnCash) btnCash.click(); // Reset payment method to Cash
            utils.showToast("Sepet temizlendi.");
        };
    }

    // --- PARA ÜSTÜ HESAPLAYICI ---
    const cashInput = document.getElementById('cash-received');
    const changeDisplay = document.getElementById('change-amount');
    
    const updateChange = () => {
        const total = cartManager.calculateTotals(currentKdvRate).total;
        const received = parseFloat(cashInput.value) || 0;
        const change = received - total;
        if (changeDisplay) {
            changeDisplay.textContent = change > 0 ? `${change.toFixed(2)} ₺` : '0.00 ₺';
            changeDisplay.style.color = change >= 0 ? '#f59e0b' : '#ef4444';
        }
    };

    if (cashInput) {
        cashInput.addEventListener('input', updateChange);
    }

    const clearCashBtn = document.getElementById('clear-cash-btn');
    if (clearCashBtn) {
        clearCashBtn.onclick = () => {
            if (cashInput) cashInput.value = '';
            updateChange();
        };
    }

    document.querySelectorAll('.q-cash-btn').forEach(btn => {
        btn.onclick = () => {
            const amount = parseFloat(btn.getAttribute('data-amount'));
            if (cashInput) {
                const current = parseFloat(cashInput.value) || 0;
                cashInput.value = (current + amount).toFixed(0);
                updateChange();
            }
        };
    });

    // Ödeme Yöntemi Değişimi
    const btnCash = document.getElementById('btn-cash');
    const btnPos = document.getElementById('btn-pos');
    const btnMixed = document.getElementById('btn-mixed');
    const btnVeresiye = document.getElementById('btn-veresiye');
    const changeCalc = document.getElementById('change-calculator');
    const mixedCalc = document.getElementById('mixed-payment-calculator');
    const veresiyeSelector = document.getElementById('veresiye-customer-selector');
    
    const setPaymentMethodActive = (activeBtn) => {
        const buttons = [btnCash, btnPos, btnMixed, btnVeresiye];
        buttons.forEach(btn => {
            if (!btn) return;
            if (btn === activeBtn) {
                btn.classList.add('active');
                btn.style.border = '2px solid var(--primary-color)';
                btn.style.background = 'rgba(16, 185, 129, 0.1)';
                btn.style.color = 'var(--primary-color)';
            } else {
                btn.classList.remove('active');
                btn.style.border = '2px solid transparent';
                btn.style.background = 'var(--bg-color)';
                btn.style.color = 'var(--text-muted)';
            }
        });
    };

    if (btnCash) {
        btnCash.onclick = () => {
            setPaymentMethodActive(btnCash);
            if (changeCalc) changeCalc.style.display = 'block';
            if (mixedCalc) mixedCalc.style.display = 'none';
            if (veresiyeSelector) veresiyeSelector.style.display = 'none';
            restoreFocus();
        };
    }

    if (btnPos) {
        btnPos.onclick = () => {
            setPaymentMethodActive(btnPos);
            if (changeCalc) changeCalc.style.display = 'none';
            if (mixedCalc) mixedCalc.style.display = 'none';
            if (veresiyeSelector) veresiyeSelector.style.display = 'none';
            restoreFocus();
        };
    }

    if (btnMixed) {
        btnMixed.onclick = () => {
            setPaymentMethodActive(btnMixed);
            if (changeCalc) changeCalc.style.display = 'none';
            if (mixedCalc) mixedCalc.style.display = 'block';
            if (veresiyeSelector) veresiyeSelector.style.display = 'none';
            
            // Set mixed payment default values
            const total = cartManager.calculateTotals(currentKdvRate).total;
            const cashInput = document.getElementById('mixed-cash-amount');
            const posInput = document.getElementById('mixed-pos-amount');
            if (cashInput && posInput) {
                cashInput.value = total.toFixed(2);
                posInput.value = '0.00';
            }
            restoreFocus();
        };
    }

    if (btnVeresiye) {
        btnVeresiye.onclick = () => {
            setPaymentMethodActive(btnVeresiye);
            if (changeCalc) changeCalc.style.display = 'none';
            if (mixedCalc) mixedCalc.style.display = 'none';
            if (veresiyeSelector) veresiyeSelector.style.display = 'block';
            
            // Focus on customer search or add logic if needed
            const vSearch = document.getElementById('veresiye-customer-search');
            if (vSearch && !document.getElementById('selected-customer-id').value) {
                vSearch.focus();
            }
        };
    }

    // Nakit+POS Bölüşüm Değer Eşitlemesi
    const mixedCashInput = document.getElementById('mixed-cash-amount');
    const mixedPosInput = document.getElementById('mixed-pos-amount');
    if (mixedCashInput && mixedPosInput) {
        mixedCashInput.addEventListener('input', () => {
            const total = cartManager.calculateTotals(currentKdvRate).total;
            let cashVal = parseFloat(mixedCashInput.value) || 0;
            if (cashVal > total) {
                cashVal = total;
                mixedCashInput.value = total.toFixed(2);
            }
            const posVal = total - cashVal;
            mixedPosInput.value = posVal.toFixed(2);
        });

        mixedPosInput.addEventListener('input', () => {
            const total = cartManager.calculateTotals(currentKdvRate).total;
            let posVal = parseFloat(mixedPosInput.value) || 0;
            if (posVal > total) {
                posVal = total;
                mixedPosInput.value = total.toFixed(2);
            }
            const cashVal = total - posVal;
            mixedCashInput.value = cashVal.toFixed(2);
        });
    }

    // POS Bağlantısını Test Et
    const testPosConnBtn = document.getElementById('test-pos-conn-btn');
    if (testPosConnBtn) {
        testPosConnBtn.onclick = async () => {
            const type = document.getElementById('settings-pos-conn-type').value;
            const host = document.getElementById('settings-pos-ip').value;
            const port = parseInt(document.getElementById('settings-pos-port').value) || 4300;
            const comPort = document.getElementById('settings-pos-com').value;

            const statusEl = document.getElementById('pos-connection-status');
            if (statusEl) {
                statusEl.textContent = 'Bağlantı test ediliyor...';
                statusEl.style.color = 'var(--text-muted)';
            }

            try {
                const result = await ipcRenderer.invoke('test-pos-connection', { type, host, port, comPort });
                if (statusEl) {
                    statusEl.textContent = result.message;
                    statusEl.style.color = result.success ? 'var(--primary-color)' : 'var(--danger)';
                }
            } catch (err) {
                if (statusEl) {
                    statusEl.textContent = 'Hata: ' + err.message;
                    statusEl.style.color = 'var(--danger)';
                }
            }
        };
    }

    // Modal Generic
    document.querySelectorAll('.close-modal').forEach(b => b.onclick = () => {
        b.closest('.modal').classList.remove('active');
        restoreFocus();
    });
    
    // --- YARDIMCI: DOM'dan Hızlı Ürün Bilgilerini Topla ---
    function getQuickItemsFromDOM(onlyWithBarcode = false) {
        const items = [];
        const rows = document.querySelectorAll('.quick-item-setting-row');
        rows.forEach(row => {
            const barcode = row.querySelector('.q-setting-barcode')?.value.trim() || '';
            const icon = row.querySelector('.q-setting-icon')?.value || 'inventory_2';
            const image = row.querySelector('.q-setting-image')?.value || '';
            
            const product = dbProducts.find(p => p.barcode === barcode);
            const name = product ? product.name : (row.querySelector('.q-setting-name-display')?.textContent || 'Boş Slot');
            
            if (!onlyWithBarcode || barcode) {
                items.push({ name, barcode, icon, image });
            }
        });
        return items;
    }
    
    const selectBackupPathBtn = document.getElementById('btn-select-backup-path');
    if (selectBackupPathBtn) {
        selectBackupPathBtn.onclick = async () => {
            const folder = await ipcRenderer.invoke('select-folder-dialog');
            if (folder) {
                const pathInput = document.getElementById('settings-backup-path');
                if (pathInput) pathInput.value = folder;
                localStorage.setItem('backupPath', folder);
                if (window.loadSettingsBackupsUI) window.loadSettingsBackupsUI().catch(console.error);
            }
        };
    }

    const saveSettingsBtns = document.querySelectorAll('.save-settings-btn-shared');
    saveSettingsBtns.forEach(btn => {
        btn.onclick = async () => {
            const bn = document.getElementById('settings-business-name').value;
            const ba = document.getElementById('settings-business-address').value;
            const txOffice = document.getElementById('settings-tax-office') ? document.getElementById('settings-tax-office').value : '';
            const txNum = document.getElementById('settings-tax-number') ? document.getElementById('settings-tax-number').value : '';
            const regNo = document.getElementById('settings-register-no') ? document.getElementById('settings-register-no').value : '';
            const un = document.getElementById('settings-user-name').value;
            const kr = document.getElementById('settings-kdv-rate').value;
            const ap = document.getElementById('settings-auto-print') ? document.getElementById('settings-auto-print').checked : true;
            const pm = document.getElementById('settings-performance-mode') ? document.getElementById('settings-performance-mode').checked : false;
            const bi = document.getElementById('settings-backup-interval') ? document.getElementById('settings-backup-interval').value : '24';
            const bp = document.getElementById('settings-backup-path') ? document.getElementById('settings-backup-path').value : '';
            const scalePrefix = document.getElementById('settings-scale-prefix') ? document.getElementById('settings-scale-prefix').value : '27';
            const ts = document.getElementById('settings-touch-scale') ? document.getElementById('settings-touch-scale').value : 'medium';
            const qis = document.getElementById('settings-quick-image-size') ? document.getElementById('settings-quick-image-size').value : '64';
 
            // POS Ayarlarını Oku
            const posConnType = document.getElementById('settings-pos-conn-type') ? document.getElementById('settings-pos-conn-type').value : 'simulator';
            const posIp = document.getElementById('settings-pos-ip') ? document.getElementById('settings-pos-ip').value : '192.168.1.150';
            const posPort = document.getElementById('settings-pos-port') ? document.getElementById('settings-pos-port').value : '4300';
            const posCom = document.getElementById('settings-pos-com') ? document.getElementById('settings-pos-com').value : 'COM2';

            // Müşteri Ekranı Ayarlarını Oku
            const customerDisplayWelcome = document.getElementById('settings-customer-welcome') ? document.getElementById('settings-customer-welcome').value : 'Hoş Geldiniz';
            const customerDisplayThankYou = document.getElementById('settings-customer-thankyou') ? document.getElementById('settings-customer-thankyou').value : 'Bizi Tercih Ettiğiniz İçin Teşekkür Ederiz';
            const customerDisplayColor = document.getElementById('settings-customer-color') ? document.getElementById('settings-customer-color').value : '#10b981';
 
            // Tüm terazi satırlarını oku ve topla
            const scales = [];
            const scaleRows = document.querySelectorAll('.scale-setting-row');
            scaleRows.forEach(row => {
                const name = row.querySelector('.scale-name')?.value || '';
                const type = row.querySelector('.scale-conn-type')?.value || 'ip';
                const ip = row.querySelector('.scale-ip')?.value || '';
                const port = row.querySelector('.scale-port')?.value || '';
                const com = row.querySelector('.scale-com')?.value || '';
                
                scales.push({ name, type, ip, port, com });
            });
 
            localStorage.setItem('businessName', bn);
            localStorage.setItem('businessAddress', ba);
            localStorage.setItem('taxOffice', txOffice);
            localStorage.setItem('taxNumber', txNum);
            localStorage.setItem('registerNo', regNo);
            localStorage.setItem('userName', un);
            localStorage.setItem('kdvRate', kr);
            localStorage.setItem('autoPrint', ap ? 'true' : 'false');
            localStorage.setItem('performanceMode', pm ? 'true' : 'false');
            if (pm) document.body.classList.add('performance-mode'); else document.body.classList.remove('performance-mode');
            localStorage.setItem('backupInterval', bi);
            localStorage.setItem('backupPath', bp);
            localStorage.setItem('touchScale', ts);
            localStorage.setItem('quickItemImageSize', qis);
            localStorage.setItem('scalePrefix', scalePrefix);
            localStorage.setItem('scales', JSON.stringify(scales));
            
            // Masaüstü Kasa Terazisi Ayarlarını Kaydet
            if (scaleManager) scaleManager.saveSettingsFromUI();

            // POS Ayarlarını Kaydet
            localStorage.setItem('posConnType', posConnType);
            localStorage.setItem('posIp', posIp);
            localStorage.setItem('posPort', posPort);
            localStorage.setItem('posCom', posCom);

            // Yazdırma Ayarlarını Oku ve Kaydet
            const printPrinter = document.getElementById('settings-print-printer') ? document.getElementById('settings-print-printer').value : '';
            const printSize = document.getElementById('settings-print-size') ? document.getElementById('settings-print-size').value : '80mm';
            const printShowLogo = document.getElementById('settings-print-show-logo') ? document.getElementById('settings-print-show-logo').checked : true;
            const printShowTitle = document.getElementById('settings-print-show-title') ? document.getElementById('settings-print-show-title').checked : true;
            const printShowAddress = document.getElementById('settings-print-show-address') ? document.getElementById('settings-print-show-address').checked : true;
            const printShowDatetime = document.getElementById('settings-print-show-datetime') ? document.getElementById('settings-print-show-datetime').checked : true;
            const printShowCashier = document.getElementById('settings-print-show-cashier') ? document.getElementById('settings-print-show-cashier').checked : true;
            const printShowKdv = document.getElementById('settings-print-show-kdv') ? document.getElementById('settings-print-show-kdv').checked : true;
            const printShowBarcode = document.getElementById('settings-print-show-barcode') ? document.getElementById('settings-print-show-barcode').checked : true;
            const printShowTaxInfo = document.getElementById('settings-print-show-tax-info') ? document.getElementById('settings-print-show-tax-info').checked : true;
            const printShowRegisterNo = document.getElementById('settings-print-show-register-no') ? document.getElementById('settings-print-show-register-no').checked : true;
            const printMarginLeft = document.getElementById('settings-print-margin-left') ? document.getElementById('settings-print-margin-left').value : '0';
            const printMarginRight = document.getElementById('settings-print-margin-right') ? document.getElementById('settings-print-margin-right').value : '0';
            const printMarginTop = document.getElementById('settings-print-margin-top') ? document.getElementById('settings-print-margin-top').value : '0';
            const printMarginBottom = document.getElementById('settings-print-margin-bottom') ? document.getElementById('settings-print-margin-bottom').value : '0';
            const printFooter = document.getElementById('settings-print-footer') ? document.getElementById('settings-print-footer').value : '';
            const printLineStyle = document.getElementById('settings-print-line-style') ? document.getElementById('settings-print-line-style').value : 'dashed';
            const printFontFamily = document.getElementById('settings-print-font-family') ? document.getElementById('settings-print-font-family').value : 'sans-serif';
            const printFontSizeScale = document.getElementById('settings-print-font-size') ? document.getElementById('settings-print-font-size').value : '100';

            const printEodShowRefunds = document.getElementById('settings-print-eod-show-refunds') ? document.getElementById('settings-print-eod-show-refunds').checked : true;
            const printEodShowNet = document.getElementById('settings-print-eod-show-net') ? document.getElementById('settings-print-eod-show-net').checked : true;
            const printEodShowStats = document.getElementById('settings-print-eod-show-stats') ? document.getElementById('settings-print-eod-show-stats').checked : true;
            const printEodFooter = document.getElementById('settings-print-eod-footer') ? document.getElementById('settings-print-eod-footer').value : '';
            const printAutoPayment = document.getElementById('settings-print-auto-payment') ? document.getElementById('settings-print-auto-payment').checked : true;

            localStorage.setItem('printPrinter', printPrinter);
            localStorage.setItem('printSize', printSize);
            localStorage.setItem('printShowLogo', printShowLogo ? 'true' : 'false');
            localStorage.setItem('printShowTitle', printShowTitle ? 'true' : 'false');
            localStorage.setItem('printShowAddress', printShowAddress ? 'true' : 'false');
            localStorage.setItem('printShowDatetime', printShowDatetime ? 'true' : 'false');
            localStorage.setItem('printShowCashier', printShowCashier ? 'true' : 'false');
            localStorage.setItem('printShowKdv', printShowKdv ? 'true' : 'false');
            localStorage.setItem('printShowBarcode', printShowBarcode ? 'true' : 'false');
            localStorage.setItem('printShowTaxInfo', printShowTaxInfo ? 'true' : 'false');
            localStorage.setItem('printShowRegisterNo', printShowRegisterNo ? 'true' : 'false');
            localStorage.setItem('printMarginLeft', printMarginLeft);
            localStorage.setItem('printMarginRight', printMarginRight);
            localStorage.setItem('printMarginTop', printMarginTop);
            localStorage.setItem('printMarginBottom', printMarginBottom);
            localStorage.setItem('printFooter', printFooter);
            localStorage.setItem('printLineStyle', printLineStyle);
            localStorage.setItem('printFontFamily', printFontFamily);
            localStorage.setItem('printFontSizeScale', printFontSizeScale);
            localStorage.setItem('printEodShowRefunds', printEodShowRefunds ? 'true' : 'false');
            localStorage.setItem('printEodShowNet', printEodShowNet ? 'true' : 'false');
            localStorage.setItem('printEodShowStats', printEodShowStats ? 'true' : 'false');
            localStorage.setItem('printEodFooter', printEodFooter);
            localStorage.setItem('printAutoPayment', printAutoPayment ? 'true' : 'false');
            
            applyTouchScale(ts);
            applyQuickImageSize(qis);
            
            // DOM sırasına göre hızlı ürünleri oku ve kaydet
            const activeGroupItems = getQuickItemsFromDOM(false);
            quickGroups[activeSettingsGroup] = activeGroupItems;
            localStorage.setItem('quickGroups', JSON.stringify(quickGroups));
            // Legacy/backward compatibility
            localStorage.setItem('quickItems', JSON.stringify(quickGroups["Genel"] || []));
            
            currentKdvRate = parseInt(kr);
            updateSidebarUI(bn, un);
            renderCart(); // Refresh cart UI with new KDV label
            renderQuickButtons(); // Refresh quick buttons grid
            
            // Yeni yedekleme sıklığı ayarlarına göre otomatik yedekleme zamanlayıcısını güncelle (ayar kaydetmede zorunlu yedek alma)
            window.initAutoBackup(false).catch(console.error);
            
            const salesView = document.getElementById('sales-view');
            if (salesView && salesView.classList.contains('touch-pos-mode')) {
                setupTouchCategories();
                renderQuickButtonsFiltered();
            }
            
            // Save settings to database
            const settingsObj = {
                businessName: bn,
                businessAddress: ba,
                userName: un,
                kdvRate: kr,
                autoPrint: ap,
                performanceMode: pm,
                backupInterval: bi,
                backupPath: bp,
                touchScale: ts,
                quickItemImageSize: qis,
                scalePrefix: scalePrefix,
                scales: scales,
                posConnType: posConnType,
                posIp: posIp,
                posPort: posPort,
                posCom: posCom,
                printPrinter: printPrinter,
                printSize: printSize,
                printShowLogo: printShowLogo,
                printShowTitle: printShowTitle,
                printShowAddress: printShowAddress,
                printShowDatetime: printShowDatetime,
                printShowCashier: printShowCashier,
                printShowKdv: printShowKdv,
                printShowBarcode: printShowBarcode,
                printFooter: printFooter,
                customerDisplayWelcome: customerDisplayWelcome,
                customerDisplayThankYou: customerDisplayThankYou,
                customerDisplayColor: customerDisplayColor,
                quickGroups: quickGroups,
                quickItems: quickGroups["Genel"] || [],
                theme: localStorage.getItem('theme') || 'dark',
                sidebarCollapsed: localStorage.getItem('sidebarCollapsed') || 'false'
            };
            await ipcRenderer.invoke('save-db-settings', settingsObj).catch(console.error);
            
            utils.showToast("Ayarlar başarıyla kaydedildi.");
            window.loadSettingsBackupsUI().catch(console.error);
            
            // Diğer pencerelere ayarların değiştiğini duyur
            ipcRenderer.send('settings-updated');
        };
    });

    // --- HIZLI ÜRÜN TOPLU SİLME TETİKLEYİCİSİ ---
    const deleteSelectedQuickItemsBtn = document.getElementById('delete-selected-quick-items-btn');
    if (deleteSelectedQuickItemsBtn) {
        deleteSelectedQuickItemsBtn.onclick = () => {
            const checkedBoxes = document.querySelectorAll('.quick-item-checkbox:checked');
            if (checkedBoxes.length === 0) return;
            
            const indicesToDelete = Array.from(checkedBoxes).map(cb => parseInt(cb.getAttribute('data-index'), 10));
            
            // DOM sırasındaki güncel listeyi baz al (drag-drop sonrası doğru silmesi için)
            const currentList = getQuickItemsFromDOM(false);
            
            indicesToDelete.forEach(idx => {
                if (currentList[idx]) {
                    currentList[idx] = { barcode: '', name: '', image: '', icon: 'inventory_2' };
                }
            });
            
            quickGroups[activeSettingsGroup] = currentList.filter(item => item && item.barcode);
            
            const limit = activeSettingsGroup === "Genel" ? 50 : 32;
            uiManager.renderQuickItemsSettings(quickGroups[activeSettingsGroup], dbProducts, limit);
            renderQuickButtons();
            
            const selectAllCb = document.getElementById('select-all-quick-items');
            if (selectAllCb) selectAllCb.checked = false;
            deleteSelectedQuickItemsBtn.style.display = 'none';
            
            utils.showToast("Seçilen hızlı ürünler silindi.", "success");
        };
    }

    // --- HIZLI ÜRÜN GRUP DEĞİŞTİRME VE YÖNETİMİ ---
    const settingsGroupSelect = document.getElementById('settings-quick-group-select');
    if (settingsGroupSelect) {
        settingsGroupSelect.onchange = (e) => {
            // Önce mevcut aktif grubun değişikliklerini topla
            const activeGroupItems = getQuickItemsFromDOM(false);
            quickGroups[activeSettingsGroup] = activeGroupItems;
            
            // Grubu değiştir
            activeSettingsGroup = e.target.value;
            
            // Başlığı güncelle
            const titleEl = document.getElementById('quick-settings-title-text');
            if (titleEl) {
                titleEl.textContent = `Hızlı Ürün Ayarları (${activeSettingsGroup} Grubu - ${activeSettingsGroup === "Genel" ? 50 : 32} Ürün)`;
            }
            
            // Yeni grubu listele
            const limit = activeSettingsGroup === "Genel" ? 50 : 32;
            uiManager.renderQuickItemsSettings(quickGroups[activeSettingsGroup] || [], dbProducts, limit);
            
            const selectAllCb = document.getElementById('select-all-quick-items');
            if (selectAllCb) selectAllCb.checked = false;
            if (deleteSelectedQuickItemsBtn) deleteSelectedQuickItemsBtn.style.display = 'none';
        };
    }

    const addQuickGroupBtn = document.getElementById('add-quick-group-btn');
    if (addQuickGroupBtn) {
        addQuickGroupBtn.onclick = () => {
            const groupModal = document.getElementById('group-modal');
            const groupInput = document.getElementById('new-group-name-input');
            const groupSave = document.getElementById('group-modal-save');
            const groupCancel = document.getElementById('group-modal-cancel');
            
            if (!groupModal || !groupInput || !groupSave || !groupCancel) return;
            
            groupInput.value = '';
            groupModal.classList.add('active');
            groupInput.focus();
            
            groupCancel.onclick = () => {
                groupModal.classList.remove('active');
                restoreFocus();
            };
            
            groupSave.onclick = async () => {
                const groupName = groupInput.value.trim();
                if (!groupName) {
                    utils.showToast("Grup adı boş olamaz.", "warning");
                    return;
                }
                
                if (quickGroups[groupName]) {
                    utils.showToast("Bu isimde bir grup zaten mevcut.", "warning");
                    return;
                }
                
                // Mevcut aktif grubun değişikliklerini kaybolmasın diye topla
                const activeGroupItems = getQuickItemsFromDOM(false);
                quickGroups[activeSettingsGroup] = activeGroupItems;
                
                // Yeni boş grubu oluştur
                quickGroups[groupName] = [];
                localStorage.setItem('quickGroups', JSON.stringify(quickGroups));
                await ipcRenderer.invoke('save-db-settings', { quickGroups }).catch(console.error);
                
                activeSettingsGroup = groupName;
                populateSettingsGroupSelect();
                
                const titleEl = document.getElementById('quick-settings-title-text');
                if (titleEl) {
                    titleEl.textContent = `Hızlı Ürün Ayarları (${activeSettingsGroup} Grubu - 32 Ürün)`;
                }
                
                uiManager.renderQuickItemsSettings([], dbProducts, 32);
                
                const selectAllCb = document.getElementById('select-all-quick-items');
                if (selectAllCb) selectAllCb.checked = false;
                if (deleteSelectedQuickItemsBtn) deleteSelectedQuickItemsBtn.style.display = 'none';
                
                groupModal.classList.remove('active');
                utils.showToast(`"${groupName}" grubu eklendi.`, "success");
            };
            
            // Support enter key in input
            groupInput.onkeypress = (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    groupSave.click();
                }
            };
        };
    }

    const deleteQuickGroupBtn = document.getElementById('delete-quick-group-btn');
    if (deleteQuickGroupBtn) {
        deleteQuickGroupBtn.onclick = async () => {
            if (activeSettingsGroup === "Genel") {
                utils.showToast("Varsayılan 'Genel' grubu silinemez.", "warning");
                return;
            }
            
            if (confirm(`"${activeSettingsGroup}" grubunu silmek istediğinize emin misiniz?`)) {
                delete quickGroups[activeSettingsGroup];
                localStorage.setItem('quickGroups', JSON.stringify(quickGroups));
                await ipcRenderer.invoke('save-db-settings', { quickGroups }).catch(console.error);
                
                activeSettingsGroup = "Genel";
                populateSettingsGroupSelect();
                
                const titleEl = document.getElementById('quick-settings-title-text');
                if (titleEl) {
                    titleEl.textContent = `Hızlı Ürün Ayarları (${activeSettingsGroup} Grubu - 50 Ürün)`;
                }
                
                uiManager.renderQuickItemsSettings(quickGroups["Genel"] || [], dbProducts, 50);
                
                const selectAllCb = document.getElementById('select-all-quick-items');
                if (selectAllCb) selectAllCb.checked = false;
                if (deleteSelectedQuickItemsBtn) deleteSelectedQuickItemsBtn.style.display = 'none';
                
                utils.showToast("Grup silindi.", "success");
            }
        };
    }

    // Fiş yazdırma ayarını anında kaydet
    const autoPrintEl = document.getElementById('settings-auto-print');
    if (autoPrintEl) {
        autoPrintEl.onchange = async (e) => {
            const val = e.target.checked;
            localStorage.setItem('autoPrint', val ? 'true' : 'false');
            await ipcRenderer.invoke('save-db-settings', { autoPrint: val }).catch(console.error);
            utils.showToast(val ? "Otomatik fiş yazdırma AKTİF" : "Otomatik fiş yazdırma DEVRE DIŞI", val ? "success" : "info");
        };
    }

    const perfModeEl = document.getElementById('settings-performance-mode');
    if (perfModeEl) {
        perfModeEl.onchange = async (e) => {
            const val = e.target.checked;
            localStorage.setItem('performanceMode', val ? 'true' : 'false');
            if (val) document.body.classList.add('performance-mode'); else document.body.classList.remove('performance-mode');
            await ipcRenderer.invoke('save-db-settings', { performanceMode: val }).catch(console.error);
            utils.showToast(val ? "Performans modu AKTİF" : "Performans modu DEVRE DIŞI", "info");
        };
    }

    // --- YENİ TERAZİ EKLE PANALİ TETİKLEYİCİSİ ---
    const addNewScaleBtn = document.getElementById('add-new-scale-btn');
    const newScaleForm = document.getElementById('new-scale-form');
    if (addNewScaleBtn && newScaleForm) {
        addNewScaleBtn.onclick = () => {
            newScaleForm.style.display = 'block';
            document.getElementById('new-scale-name').value = '';
            document.getElementById('new-scale-ip').value = '';
            document.getElementById('new-scale-port').value = '9100';
            document.getElementById('new-scale-com').value = '';
            const statusEl = document.getElementById('new-scale-status');
            if (statusEl) {
                statusEl.textContent = "Bağlantı testi bekleniyor.";
                statusEl.style.color = "var(--text-muted)";
            }
        };
    }

    // İptal Butonu
    const cancelNewScaleBtn = document.getElementById('cancel-new-scale-btn');
    if (cancelNewScaleBtn && newScaleForm) {
        cancelNewScaleBtn.onclick = () => {
            newScaleForm.style.display = 'none';
        };
    }

    // Test Et ve Ekle Butonu
    const saveNewScaleBtn = document.getElementById('save-new-scale-btn');
    if (saveNewScaleBtn && newScaleForm) {
        saveNewScaleBtn.onclick = async () => {
            const name = document.getElementById('new-scale-name').value.trim();
            const type = document.getElementById('new-scale-conn-type').value;
            const ip = document.getElementById('new-scale-ip').value.trim();
            const port = parseInt(document.getElementById('new-scale-port').value.trim() || '9100', 10);
            const com = document.getElementById('new-scale-com').value.trim();

            const statusEl = document.getElementById('new-scale-status');

            if (!name) {
                utils.showToast("Lütfen reyon/terazi adı girin.", "warning");
                return;
            }
            if (type === 'ip' && (!ip || !port)) {
                utils.showToast("Lütfen IP adresi ve Port girin.", "warning");
                return;
            }
            if (type === 'serial' && !com) {
                utils.showToast("Lütfen COM portu adını girin.", "warning");
                return;
            }

            if (statusEl) {
                statusEl.textContent = "Test ediliyor...";
                statusEl.style.color = "var(--text-muted)";
            }

            try {
                const res = await ipcRenderer.invoke('test-scale-connection', {
                    type,
                    host: ip,
                    port,
                    comPort: com
                });

                if (statusEl) {
                    statusEl.textContent = res.message;
                    statusEl.style.color = res.success ? "var(--primary-color)" : "var(--danger)";
                }

                if (res.success) {
                    // Test başarılı, listeye ekle
                    let scales = [];
                    try {
                        scales = JSON.parse(localStorage.getItem('scales')) || [];
                    } catch(e) {
                        scales = [];
                    }

                    // Aynı isim veya bağlantı detaylarına sahip cihaz var mı kontrol et
                    const isDuplicate = scales.some(s => s.name === name || (type === 'ip' && s.ip === ip && s.port === port) || (type === 'serial' && s.com === com));
                    if (isDuplicate) {
                        utils.showToast("Bu terazi bilgileri veya adı zaten listede mevcut.", "warning");
                        return;
                    }

                    scales.push({ name, type, ip, port, com });
                    localStorage.setItem('scales', JSON.stringify(scales));
                    await ipcRenderer.invoke('save-db-settings', { scales }).catch(console.error);
                    
                    // Listeyi yeniden çiz
                    uiManager.renderScalesList(scales);
                    
                    // Formu kapat ve temizle
                    newScaleForm.style.display = 'none';
                    utils.showToast(`${name} başarıyla test edildi ve listeye eklendi.`, "success");
                } else {
                    utils.showToast("Bağlantı testi başarısız oldu. Terazi eklenmedi.", "error");
                }
            } catch (err) {
                if (statusEl) {
                    statusEl.textContent = "Test hatası: " + err.message;
                    statusEl.style.color = "var(--danger)";
                }
                utils.showToast("Test sırasında hata oluştu: " + err.message, "error");
            }
        };
    }

    // --- TERAZİ SATIRLARINDAKİ SİL / TEST ET OLAYLARI ---
    const scalesListContainer = document.getElementById('scales-list-container');
    if (scalesListContainer) {
        scalesListContainer.onclick = async (e) => {
            // Silme İşlemi
            const deleteBtn = e.target.closest('.delete-single-scale-btn');
            if (deleteBtn) {
                const row = deleteBtn.closest('.scale-setting-row');
                if (row) {
                    const idx = parseInt(row.getAttribute('data-index'), 10);
                    let scales = [];
                    try {
                        scales = JSON.parse(localStorage.getItem('scales')) || [];
                    } catch(e) {
                        scales = [];
                    }
                    
                    if (idx >= 0 && idx < scales.length) {
                        const removed = scales.splice(idx, 1);
                        localStorage.setItem('scales', JSON.stringify(scales));
                        await ipcRenderer.invoke('save-db-settings', { scales }).catch(console.error);
                        uiManager.renderScalesList(scales);
                        utils.showToast(`${removed[0].name} listeden silindi.`, "info");
                    }
                }
                return;
            }

            // Test Etme İşlemi
            const testBtn = e.target.closest('.test-single-scale-btn');
            if (testBtn) {
                const row = testBtn.closest('.scale-setting-row');
                if (!row) return;

                const idx = parseInt(row.getAttribute('data-index'), 10);
                let scales = [];
                try {
                    scales = JSON.parse(localStorage.getItem('scales')) || [];
                } catch(e) {
                    scales = [];
                }

                const scale = scales[idx];
                if (!scale) return;

                const statusEl = row.querySelector('.scale-status-text');
                if (statusEl) {
                    statusEl.textContent = "Durum: Test ediliyor...";
                    statusEl.style.color = "var(--text-muted)";
                }

                try {
                    const res = await ipcRenderer.invoke('test-scale-connection', {
                        type: scale.type,
                        host: scale.ip,
                        port: parseInt(scale.port, 10),
                        comPort: scale.com
                    });

                    if (statusEl) {
                        statusEl.textContent = `Durum: ${res.message}`;
                        statusEl.style.color = res.success ? "var(--primary-color)" : "var(--danger)";
                    }
                    utils.showToast(`${scale.name}: ${res.message}`, res.success ? "success" : "error");
                } catch (err) {
                    if (statusEl) {
                        statusEl.textContent = `Durum: Test hatası (${err.message})`;
                        statusEl.style.color = "var(--danger)";
                    }
                    utils.showToast(`${scale.name} testi başarısız: ${err.message}`, "error");
                }
            }
        };
    }

    // --- SATIŞ RAPORLARI DİNLEYİCİLERİ ---
    const reportPeriodFilter = document.getElementById('report-period-filter');
    const reportStartDateInput = document.getElementById('report-start-date');
    const reportEndDateInput = document.getElementById('report-end-date');

    if (reportPeriodFilter) {
        reportPeriodFilter.onchange = () => {
            window.renderReports();
        };
    }

    if (reportStartDateInput) {
        reportStartDateInput.onchange = () => {
            if (reportPeriodFilter) reportPeriodFilter.value = 'custom';
            window.renderReports();
        };
    }

    if (reportEndDateInput) {
        reportEndDateInput.onchange = () => {
            if (reportPeriodFilter) reportPeriodFilter.value = 'custom';
            window.renderReports();
        };
    }
    
    const reportCashierFilter = document.getElementById('report-cashier-filter');
    if (reportCashierFilter) {
        reportCashierFilter.onchange = () => {
            window.renderReports();
        };
    }

    const reportPaymentFilter = document.getElementById('report-payment-filter');
    if (reportPaymentFilter) {
        reportPaymentFilter.onchange = () => {
            window.renderReports();
        };
    }

    const exportReportsBtn = document.getElementById('export-reports-btn');
    if (exportReportsBtn) {
        exportReportsBtn.onclick = async () => {
            try {
                const sales = await ipcRenderer.invoke('get-sales') || [];
                const { startDate, endDate } = getReportDateRange();
                const cashierFilterVal = document.getElementById('report-cashier-filter')?.value || 'all';
                const paymentFilterVal = document.getElementById('report-payment-filter')?.value || 'all';
                
                let filtered = sales.filter(x => {
                    if (!x.timestamp) return false;
                    const d = new Date(x.timestamp);
                    return d >= startDate && d <= endDate;
                });

                // Cashier filtering
                if (cashierFilterVal === 'no_cashier') {
                    filtered = filtered.filter(x => !x.cashier);
                } else if (cashierFilterVal !== 'all') {
                    filtered = filtered.filter(x => x.cashier === cashierFilterVal);
                }

                // Payment filtering
                if (paymentFilterVal !== 'all') {
                    filtered = filtered.filter(x => {
                        const method = x.paymentMethod || 'Nakit';
                        if (paymentFilterVal === 'Nakit') {
                            return method === 'Nakit' || method === 'Nakit (İADE)';
                        }
                        if (paymentFilterVal === 'POS') {
                            return method === 'POS' || method === 'POS (İADE)';
                        }
                        if (paymentFilterVal === 'Nakit+POS') {
                            return method.includes('Nakit+POS');
                        }
                        if (paymentFilterVal === 'Veresiye') {
                            return method.includes('Veresiye');
                        }
                        return true;
                    });
                }

                if (filtered.length === 0) {
                    utils.showToast("Dışarı aktarılacak satış kaydı bulunamadı.", "warning");
                    return;
                }

                const exportData = [];
                filtered.forEach(sale => {
                    const dateStr = new Date(sale.timestamp).toLocaleString('tr-TR');
                    sale.items.forEach(item => {
                        exportData.push({
                            'Fiş No': `#${sale.id.toString().slice(-6)}`,
                            'Tarih': dateStr,
                            'Kasiyer': sale.cashier || 'Kasiyersiz İşlem',
                            'Barkod': item.barcode,
                            'Ürün Adı': item.name,
                            'Miktar': item.quantity,
                            'Birim Fiyat': item.price,
                            'KDV Oranı': `%${item.kdv || 0}`,
                            'Toplam Tutar': item.quantity * item.price,
                            'Genel Toplam': sale.total_amount,
                            'Ödeme Yöntemi': sale.paymentMethod || 'Nakit'
                        });
                    });
                });

                const success = await ipcRenderer.invoke('export-excel', { 
                    data: exportData, 
                    fileName: `Satis_Raporu_${filterVal}_${cashierFilterVal}_${paymentFilterVal}_${new Date().toISOString().slice(0,10)}.xlsx`                 });

                if (success) {
                    utils.showToast("Rapor başarıyla Excel'e aktarıldı.");
                }
            } catch (err) {
                console.error("Export error:", err);
                utils.showToast("Excel'e aktarılırken hata oluştu.", "error");
            }
        };
    }

    const printEndOfDayBtn = document.getElementById('print-end-of-day-btn');
    if (printEndOfDayBtn) {
        printEndOfDayBtn.onclick = () => {
            window.printEndOfDayReport();
        };
    }

    // --- FİYAT GÖR VE ŞİMŞEK ---
    const priceCheckBtn = document.getElementById('price-check-btn');
    const toggleQuickBtn = document.getElementById('toggle-quick-items');
    const pcModal = document.getElementById('price-check-modal');
    const pcInput = document.getElementById('pc-barcode-input');

    const showPriceCheck = () => {
        if (pcModal) {
            pcModal.classList.add('active');
            if (pcInput) { pcInput.value = ''; pcInput.focus(); }
            document.getElementById('pc-result').style.display = 'none';
            document.getElementById('pc-not-found').style.display = 'none';
        }
    };

    if (priceCheckBtn) priceCheckBtn.onclick = showPriceCheck;
    
    if (toggleQuickBtn) {
        const salesView = document.getElementById('sales-view');
        // Restore quick items panel state from preference on startup
        if (salesView && localStorage.getItem('hideQuickItems') === 'true') {
            salesView.classList.add('hide-quick-items');
        }

        toggleQuickBtn.onclick = async () => {
            if (salesView) {
                salesView.classList.toggle('hide-quick-items');
                const isHidden = salesView.classList.contains('hide-quick-items');
                localStorage.setItem('hideQuickItems', isHidden ? 'true' : 'false');
                await ipcRenderer.invoke('save-db-settings', { hideQuickItems: isHidden ? 'true' : 'false' }).catch(console.error);
            }
        };
    }

    if (pcInput) {
        pcInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                const bc = pcInput.value.trim();
                const p = dbProducts.find(x => x.barcode === bc || (x.extraBarcodes && x.extraBarcodes.includes(bc)));
                const res = document.getElementById('pc-result');
                const err = document.getElementById('pc-not-found');
                if (p) {
                    document.getElementById('pc-name').textContent = p.name;
                    document.getElementById('pc-price').textContent = `${p.price.toFixed(2)} ₺`;
                    const sEl = document.getElementById('pc-stock');
                    sEl.textContent = `${p.stock} ${p.unit || 'Adet'}`;
                    sEl.style.color = p.stock < 10 ? 'var(--danger)' : 'var(--success)';
                    res.style.display = 'block'; err.style.display = 'none';
                } else {
                    res.style.display = 'none'; err.style.display = 'block';
                }
                pcInput.value = '';
            }
        });
    }

    // Klavye Kısayolları (F1, F2, F10) ve Barkod Yakalama
    window.addEventListener('keydown', (e) => {
        if (e.key === 'F1') { e.preventDefault(); showPriceCheck(); }
        if (e.key === 'F2') { e.preventDefault(); const suspBtn = document.getElementById('suspend-cart-btn'); if (suspBtn) suspBtn.click(); }
        if (e.key === 'Escape') { document.querySelectorAll('.modal').forEach(m => m.classList.remove('active')); restoreFocus(); }
        if (e.key === 'F9') {
            e.preventDefault();
            const modal = document.getElementById('shortcuts-modal');
            if (modal) {
                if (modal.classList.contains('active')) {
                    modal.classList.remove('active');
                    restoreFocus();
                } else {
                    window.openShortcutsModal();
                }
            }
        }
        if (e.key === 'F10' || e.key === 'F12') { 
            const finBtn = document.getElementById('finalize-sale');
            if (finBtn) finBtn.click();
        }

        // Satış ekranındayken ve herhangi bir modül açık değilken tuşları barkod alanına yönlendir
        const isSalesView = document.getElementById('sales-view').classList.contains('active');
        const isModalOpen = Array.from(document.querySelectorAll('.modal')).some(m => m.classList.contains('active'));
        const activeTag = document.activeElement.tagName;
        
        if (isSalesView && !isModalOpen && activeTag !== 'INPUT' && activeTag !== 'TEXTAREA' && activeTag !== 'SELECT') {
            // Sadece karakter basan tuşları yakala (kısayollar, ctrl, alt vb. hariç)
            if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
                const barcodeInput = document.getElementById('barcode-input');
                if (barcodeInput) {
                    barcodeInput.focus();
                }
            }
        }
    });

    // Satış ekranında boş bir yere tıklandığında barkod giriş alanına geri odaklan
    document.addEventListener('click', (e) => {
        const salesView = document.getElementById('sales-view');
        if (salesView && salesView.classList.contains('active')) {
            const isModalOpen = Array.from(document.querySelectorAll('.modal')).some(m => m.classList.contains('active'));
            if (!isModalOpen) {
                const tag = e.target.tagName;
                const isInteractive = tag === 'INPUT' || tag === 'BUTTON' || tag === 'SELECT' || tag === 'TEXTAREA' || 
                                      e.target.closest('button') || e.target.closest('a') || e.target.closest('.nav-btn') || 
                                      e.target.closest('.cart-item') || e.target.closest('.q-cash-btn');
                if (!isInteractive) {
                    const barcodeInput = document.getElementById('barcode-input');
                    if (barcodeInput) barcodeInput.focus();
                }
            }
        }
    });

    // Touch POS Mode Toggle (Ayrı Pencerede Aç)
    const posModeToggleBtn = document.getElementById('pos-mode-toggle');
    if (posModeToggleBtn) {
        posModeToggleBtn.onclick = () => {
            ipcRenderer.send('open-touch-window', window.currentUser?.id);
        };
    }
    
    // Müşteri Ekranı (2. Ekran) Toggle
    const customerDisplayBtn = document.getElementById('toggle-customer-display-btn');
    if (customerDisplayBtn) {
        customerDisplayBtn.onclick = () => {
            ipcRenderer.send('toggle-customer-display');
        };
    }

    // Theme Toggle
    const themeBtn = document.getElementById('theme-toggle');
    if (themeBtn) {
        themeBtn.onclick = async () => {
            document.body.classList.toggle('light-mode');
            const isLight = document.body.classList.contains('light-mode');
            localStorage.setItem('theme', isLight ? 'light' : 'dark');
            await ipcRenderer.invoke('save-db-settings', { theme: isLight ? 'light' : 'dark' }).catch(console.error);
            themeBtn.querySelector('span').textContent = isLight ? 'light_mode' : 'dark_mode';
        };
    }

    // Keyboard Shortcuts Modal Toggle
    window.openShortcutsModal = () => {
        const modal = document.getElementById('shortcuts-modal');
        if (modal) {
            modal.classList.add('active');
        }
    };
    
    const shortcutsBtn = document.getElementById('shortcuts-guide-btn');
    if (shortcutsBtn) {
        shortcutsBtn.onclick = () => {
            window.openShortcutsModal();
        };
    }

    // Sidebar Collapse Toggle
    const toggleSidebarBtn = document.getElementById('toggle-sidebar-btn');
    const sidebarEl = document.querySelector('.sidebar');
    
    if (toggleSidebarBtn && sidebarEl) {
        // Restore sidebar state from preference on startup
        if (localStorage.getItem('sidebarCollapsed') === 'true') {
            sidebarEl.classList.add('collapsed');
            const icon = toggleSidebarBtn.querySelector('.material-symbols-rounded');
            if (icon) icon.textContent = 'menu';
        }

        toggleSidebarBtn.onclick = async () => {
            sidebarEl.classList.toggle('collapsed');
            const isCollapsed = sidebarEl.classList.contains('collapsed');
            const icon = toggleSidebarBtn.querySelector('.material-symbols-rounded');
            if (icon) {
                icon.textContent = isCollapsed ? 'menu' : 'menu_open';
            }
            localStorage.setItem('sidebarCollapsed', isCollapsed ? 'true' : 'false');
            await ipcRenderer.invoke('save-db-settings', { sidebarCollapsed: isCollapsed ? 'true' : 'false' }).catch(console.error);
        };
    }

    // Notifications Toggle & Clear
    const notifBtn = document.getElementById('notification-btn');
    const notifDropdown = document.getElementById('notification-dropdown');
    const clearNotifBtn = document.getElementById('clear-notifications');
    
    if (clearNotifBtn) {
        clearNotifBtn.onclick = () => {
            const list = document.getElementById('notif-list');
            const badge = document.getElementById('notif-badge');
            if (list) list.innerHTML = '<div class="empty-notif">Bildirim yok</div>';
            if (badge) { badge.textContent = '0'; badge.style.display = 'none'; }
            utils.showToast("Bildirimler temizlendi");
        };
    }

    if (notifBtn && notifDropdown) {
        notifBtn.onclick = (e) => { e.stopPropagation(); notifDropdown.classList.toggle('active'); };
        document.addEventListener('click', () => notifDropdown.classList.remove('active'));
        notifDropdown.onclick = (e) => e.stopPropagation();
    }

    // --- ADD PRODUCT ---
    const addProductBtn = document.getElementById('add-product-btn');
    if (addProductBtn) addProductBtn.onclick = () => openProductModal(null);

    // --- BARKOD OLUŞTURMA BUTONLARI ---
    const btnGenNormal = document.getElementById('btn-generate-normal-barcode');
    if (btnGenNormal) {
        btnGenNormal.onclick = () => {
            const bcInput = document.getElementById('p-barcode');
            if (bcInput) {
                bcInput.value = generateEAN13();
                utils.showToast("Rastgele EAN-13 barkodu oluşturuldu.", "info");
            }
        };
    }

    const btnGenPlu = document.getElementById('btn-generate-plu-barcode');
    if (btnGenPlu) {
        btnGenPlu.onclick = () => {
            const bcInput = document.getElementById('p-barcode');
            if (bcInput) {
                const currentVal = bcInput.value.trim();
                const scalePrefixes = (localStorage.getItem('scalePrefix') || '27')
                    .split(',')
                    .map(p => p.trim())
                    .filter(Boolean);
                const prefix = scalePrefixes[0] || '27';
                
                const productForm = document.getElementById('product-form');
                const isEdit = productForm && productForm.hasAttribute('data-original-barcode');
                
                // Eğer düzenleme modundaysa, varolan barkodu biçimlendirmek yerine doğrudan yeni bir tane üret
                if (isEdit) {
                    bcInput.value = generateNextPLUBarcode();
                    utils.showToast("Sıradaki terazi PLU barkodu oluşturuldu.", "info");
                } else if (currentVal && /^\d+$/.test(currentVal) && currentVal.length <= 5) {
                    // Eğer kullanıcı alana kısa ve sayısal bir PLU girmişse (örn: 5 veya 123) bunu terazi barkoduna dönüştür
                    const parsed = parseInt(currentVal, 10);
                    const paddedPlu = String(parsed).padStart(5, '0');
                    bcInput.value = `${prefix}${paddedPlu}`;
                    utils.showToast(`Girilen PLU (${parsed}) terazi barkoduna dönüştürüldü.`, "success");
                } else {
                    // Alan boşsa veya sayısal değilse sıradaki boş PLU barkodunu ata
                    bcInput.value = generateNextPLUBarcode();
                    utils.showToast("Sıradaki terazi PLU barkodu oluşturuldu.", "info");
                }
            }
        };
    }

    const productForm = document.getElementById('product-form');
    if (productForm) {
        productForm.onsubmit = async (e) => {
            e.preventDefault();
            const originalBarcode = productForm.getAttribute('data-original-barcode');
            const barcodeVal = document.getElementById('p-barcode').value.trim();
            const nameVal = document.getElementById('p-name').value.trim();

            if (!barcodeVal) {
                utils.showToast("Barkod alanı boş bırakılamaz!", "warning");
                return;
            }
            if (!nameVal) {
                utils.showToast("Ürün adı boş bırakılamaz!", "warning");
                return;
            }

            // Ana barkod mükerrerlik/çakışma kontrolü
            const conflictingProduct = dbProducts.find(x => {
                const isMatch = x.barcode === barcodeVal || (x.extraBarcodes && x.extraBarcodes.includes(barcodeVal));
                if (originalBarcode) {
                    return isMatch && x.barcode !== originalBarcode;
                } else {
                    return isMatch;
                }
            });

            if (conflictingProduct) {
                utils.showToast(`Bu barkod (${barcodeVal}) zaten "${conflictingProduct.name}" ürününe tanımlı!`, "error");
                return;
            }

            // Ek barkodların 20 limit kontrolü
            const extraBarcodesToSave = (currentExtraBarcodes || []).slice(0, 20);

            const p = {
                barcode: barcodeVal,
                name: nameVal,
                price: parseFloat(document.getElementById('p-price').value) || 0,
                buyPrice: parseFloat(document.getElementById('p-buy-price').value) || 0,
                stock: parseFloat(document.getElementById('p-stock').value) || 0,
                unit: document.getElementById('p-unit').value,
                kdv: parseInt(document.getElementById('p-kdv').value) || 0,
                category: document.getElementById('p-category').value.trim(),
                criticalStock: parseFloat(document.getElementById('p-critical-stock').value) || 10,
                extraBarcodes: extraBarcodesToSave
            };
            if (await actions.saveProduct(p, originalBarcode)) {
                const groupSelect = document.getElementById('p-quick-group-select');
                const selectedGroup = groupSelect ? groupSelect.value : 'none';
                
                // Ürünü ve eski barkodunu tüm hızlı satış gruplarından temizle (yerine boş slot koyarak)
                let oldIcon = 'inventory_2';
                for (const g of Object.keys(quickGroups)) {
                    const found = (quickGroups[g] || []).find(q => q && (q.barcode === originalBarcode || q.barcode === p.barcode));
                    if (found && found.icon) {
                        oldIcon = found.icon;
                    }
                    quickGroups[g] = (quickGroups[g] || []).map(q => {
                        if (q && (q.barcode === originalBarcode || q.barcode === p.barcode)) {
                            return { barcode: '', name: '', image: '', icon: 'inventory_2' };
                        }
                        return q;
                    });
                }

                if (selectedGroup !== 'none') {
                    if (!quickGroups[selectedGroup]) {
                        quickGroups[selectedGroup] = [];
                    }
                    const limit = selectedGroup === "Genel" ? 50 : 32;
                    
                    // Boş slotları da dizide tuttuğumuz için, selectedGroup içinde ilk boş slotu bulup oraya yerleştirelim
                    while (quickGroups[selectedGroup].length < limit) {
                        quickGroups[selectedGroup].push({ barcode: '', name: '', image: '', icon: 'inventory_2' });
                    }
                    
                    const emptySlotIdx = quickGroups[selectedGroup].findIndex(q => !q || !q.barcode);
                    if (emptySlotIdx !== -1) {
                        quickGroups[selectedGroup][emptySlotIdx] = { barcode: p.barcode, name: p.name, icon: oldIcon };
                    } else {
                        utils.showToast(`${selectedGroup} grubundaki limit (${limit} ürün) dolmuştur. Hızlı satışa eklenmedi.`, "warning");
                    }
                }
                localStorage.setItem('quickGroups', JSON.stringify(quickGroups));
                localStorage.setItem('quickItems', JSON.stringify(quickGroups["Genel"] || [])); // Legacy desteği
                await ipcRenderer.invoke('save-db-settings', { quickGroups, quickItems: quickGroups["Genel"] || [] }).catch(console.error);
                document.getElementById('product-modal').classList.remove('active');
                await reloadData();
            }
        };
    }

    const addExtraBcBtn = document.getElementById('add-extra-barcode-btn');
    const extraBcInput = document.getElementById('p-extra-barcode-input');
    if (extraBcInput) {
        extraBcInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault(); // Form gönderilmesini engelle
                if (addExtraBcBtn) addExtraBcBtn.click();
            }
        });
    }

    if (addExtraBcBtn) {
        addExtraBcBtn.onclick = () => {
            const input = document.getElementById('p-extra-barcode-input');
            const val = input.value.trim();
            if (val) {
                if (currentExtraBarcodes.length >= 20) {
                    utils.showToast("Bir ürüne en fazla 20 adet ek barkod tanımlanabilir!", "warning");
                    return;
                }
                if (currentExtraBarcodes.includes(val)) {
                    utils.showToast("Bu barkod zaten bu ürünün ek barkod listesinde!", "warning");
                    return;
                }
                
                // Ana barkod ile çakışma kontrolü
                const currentPrimary = document.getElementById('p-barcode').value.trim();
                if (val === currentPrimary) {
                    utils.showToast("Bu barkod zaten ürünün ana barkodudur!", "warning");
                    return;
                }

                // Sistem genelinde başka bir üründe tanımlı mı kontrolü
                const originalBarcode = document.getElementById('product-form')?.getAttribute('data-original-barcode');
                const conflictingProduct = dbProducts.find(x => 
                    (x.barcode === val && x.barcode !== originalBarcode) || 
                    (x.extraBarcodes && x.extraBarcodes.includes(val) && x.barcode !== originalBarcode)
                );
                if (conflictingProduct) {
                    utils.showToast(`Bu barkod zaten "${conflictingProduct.name}" ürününe kayıtlı!`, "error");
                    return;
                }

                currentExtraBarcodes.push(val);
                window.renderExtraBarcodes();
                input.value = '';
                input.focus();
            }
        };
    }

    // --- BARKOD ETİKET YAZDIRMA & SEÇİM İŞLEMLERİ ---
    const selectAllCheckbox = document.getElementById('select-all-products');
    const printSelectedBtn = document.getElementById('print-selected-labels-btn');
    const deleteSelectedBtn = document.getElementById('delete-selected-btn');
    const inventoryList = document.getElementById('inventory-list');

    if (selectAllCheckbox) {
        selectAllCheckbox.onchange = (e) => {
            const paginated = invManager.getPaginatedProducts(
                invManager.filterProducts(currentFilters.query, currentFilters), 
                inventoryPage
            );
            if (e.target.checked) {
                paginated.forEach(p => selectedProductsForLabel.add(p.barcode));
            } else {
                paginated.forEach(p => selectedProductsForLabel.delete(p.barcode));
            }
            // Re-render inventory checkboxes
            document.querySelectorAll('.product-checkbox').forEach(cb => {
                const bc = cb.getAttribute('data-barcode');
                cb.checked = selectedProductsForLabel.has(bc);
            });
            updateSelectionUI();
        };
    }

    if (inventoryList) {
        inventoryList.addEventListener('change', (e) => {
            if (e.target.classList.contains('product-checkbox')) {
                const bc = e.target.getAttribute('data-barcode');
                if (e.target.checked) {
                    selectedProductsForLabel.add(bc);
                } else {
                    selectedProductsForLabel.delete(bc);
                }
                updateSelectionUI();
            }
        });
    }

    // Modal elements for Label Print
    const labelModal = document.getElementById('label-modal');
    const closeLabelModal = document.getElementById('close-label-modal');
    const cancelLabelBtn = document.getElementById('cancel-label-btn');
    const labelSizeSelect = document.getElementById('label-size-select');
    const labelPaperSelect = document.getElementById('label-paper-select');
    const labelOrientation = document.getElementById('label-orientation');
    const orientationGroup = document.getElementById('orientation-group');
    const a4Info = document.getElementById('a4-info');
    const printLabelBtn = document.getElementById('print-label-btn');
    const savePdfBtn = document.getElementById('save-pdf-btn');

    const openLabelModal = () => {
        if (!labelModal) return;
        
        // Show multi-selection info
        const multiInfo = document.getElementById('label-multi-info');
        const selectedCountText = document.getElementById('selected-count-text');
        if (multiInfo && selectedCountText) {
            selectedCountText.textContent = `${selectedProductsForLabel.size} ürün seçildi`;
            multiInfo.style.display = 'block';
        }
        
        updateLabelPreview();
        updateLabelLayoutInfo();
        labelModal.classList.add('active');
    };

    if (printSelectedBtn) {
        printSelectedBtn.onclick = openLabelModal;
    }

    if (closeLabelModal) closeLabelModal.onclick = () => labelModal.classList.remove('active');
    if (cancelLabelBtn) cancelLabelBtn.onclick = () => labelModal.classList.remove('active');

    if (labelSizeSelect) labelSizeSelect.onchange = () => { updateLabelPreview(); updateLabelLayoutInfo(); };
    if (labelPaperSelect) {
        labelPaperSelect.onchange = (e) => {
            const isA4 = e.target.value === 'a4';
            if (orientationGroup) orientationGroup.style.display = isA4 ? 'block' : 'none';
            if (a4Info) a4Info.style.display = isA4 ? 'block' : 'none';
            if (savePdfBtn) savePdfBtn.style.display = isA4 ? 'inline-flex' : 'none';
            updateLabelLayoutInfo();
        };
    }
    if (labelOrientation) labelOrientation.onchange = () => updateLabelLayoutInfo();

    if (printLabelBtn) {
        printLabelBtn.onclick = async () => {
            if (selectedProductsForLabel.size === 0) return;
            const products = Array.from(selectedProductsForLabel).map(bc => dbProducts.find(p => p.barcode === bc)).filter(Boolean);
            const size = labelSizeSelect.value;
            const paper = labelPaperSelect.value;
            
            let htmlContent = '';
            if (paper === 'a4') {
                const orientation = labelOrientation.value;
                htmlContent = generateA4PrintHtml(products, size, orientation);
            } else {
                htmlContent = generateThermalPrintHtml(products, size);
            }
            
            const printPrinter = localStorage.getItem('printPrinter') || '';
            const printSize = paper === 'a4' ? 'A4' : '80mm';
            utils.showToast("Yazdırılıyor...");
            try {
                await ipcRenderer.invoke('print-label-sheet', { html: htmlContent, silent: false, printerName: printPrinter, printSize: printSize });
                labelModal.classList.remove('active');
            } catch(e) {
                utils.showToast("Yazdırma hatası: " + e.message, "error");
            }
        };
    }

    if (savePdfBtn) {
        savePdfBtn.onclick = async () => {
            if (selectedProductsForLabel.size === 0) return;
            const products = Array.from(selectedProductsForLabel).map(bc => dbProducts.find(p => p.barcode === bc)).filter(Boolean);
            const size = labelSizeSelect.value;
            const orientation = labelOrientation.value;
            const htmlContent = generateA4PrintHtml(products, size, orientation);
            
            const timestamp = new Date().toISOString().split('T')[0];
            const fileName = `Etiketler_${timestamp}.pdf`;
            
            try {
                const success = await ipcRenderer.invoke('save-to-pdf', { 
                    html: htmlContent, 
                    fileName, 
                    landscape: orientation === 'landscape' 
                });
                if (success) {
                    utils.showToast("PDF başarıyla kaydedildi.");
                    labelModal.classList.remove('active');
                }
            } catch(e) {
                utils.showToast("PDF kaydetme hatası: " + e.message, "error");
            }
        };
    }

    if (deleteSelectedBtn) {
        deleteSelectedBtn.onclick = async () => {
            const count = selectedProductsForLabel.size;
            if (count === 0) return;
            
            utils.showCustomConfirm(
                "Toplu Ürün Silme",
                `Seçilen ${count} ürünü silmek istediğinize emin misiniz? Bu işlem geri alınamaz!`,
                async () => {
                    try {
                        let successCount = 0;
                        for (const bc of selectedProductsForLabel) {
                            const res = await ipcRenderer.invoke('delete-product', bc);
                            if (res) successCount++;
                        }
                        selectedProductsForLabel.clear();
                        if (selectAllCheckbox) selectAllCheckbox.checked = false;
                        await reloadData();
                        utils.showToast(`${successCount} ürün başarıyla silindi.`);
                        notifs.addNotification(`${successCount} ürün toplu olarak silindi.`, "delete");
                        updateSelectionUI();
                    } catch(e) {
                        utils.showToast("Silme hatası oluştu: " + e.message, "error");
                    }
                }
            );
        };
    }

    // --- YEDEKLEME BUTON DİNLEYİCİLERİ ---
    const runBackupBtn = document.getElementById('run-backup-btn');
    if (runBackupBtn) {
        runBackupBtn.onclick = () => window.createManualBackup();
    }

    const importBackupBtn = document.getElementById('import-backup-btn');
    if (importBackupBtn) {
        importBackupBtn.onclick = async () => {
            try {
                const data = await ipcRenderer.invoke('restore-backup-file-dialog');
                if (data) {
                    utils.showCustomConfirm(
                        "Veri Geri Yükleme",
                        "Dosyadan veri geri yüklemek istediğinize emin misiniz? Mevcut tüm verileriniz silinecektir!",
                        async () => {
                            try {
                                await window.restoreFromBackupData(data);
                            } catch (e) {
                                utils.showToast("Geri yükleme hatası: " + e.message, "error");
                            }
                        }
                    );
                }
            } catch (err) {
                console.error("Import backup error:", err);
            }
        };
    }

    // --- TERAZİ PLU EXPORT DİNLEYİCİLERİ ---
    const exportScaleExcelBtn = document.getElementById('export-scale-excel-btn');
    if (exportScaleExcelBtn) {
        exportScaleExcelBtn.onclick = async () => {
            const scalePrefixes = (localStorage.getItem('scalePrefix') || '27')
                .split(',')
                .map(p => p.trim())
                .filter(Boolean);
                
            const scaleProducts = dbProducts.filter(p => {
                const isKg = p.unit?.toLowerCase() === 'kg';
                const plu = getPluFromBarcode(p.barcode, scalePrefixes);
                return isKg || plu !== null;
            }).map(p => {
                let plu = getPluFromBarcode(p.barcode, scalePrefixes);
                if (plu === null) {
                    const parsed = parseInt(p.barcode, 10);
                    plu = (!isNaN(parsed) && parsed < 100000) ? parsed : 999;
                }
                
                let fullScaleBarcode = p.barcode;
                if (p.barcode.length <= 5) {
                    const prefix = scalePrefixes[0] || '27';
                    const paddedPlu = String(plu).padStart(5, '0');
                    fullScaleBarcode = `${prefix}${paddedPlu}`;
                }
                
                return {
                    "PLU": plu,
                    "Barkod": fullScaleBarcode,
                    "Urun_Adi": p.name,
                    "Fiyat": parseFloat(p.price) || 0,
                    "Birim": p.unit || "kg"
                };
            });
            
            if (scaleProducts.length === 0) {
                utils.showToast("Terazi için uygun ürün bulunamadı (Birim: kg veya PLU barkodlu ürünler).", "warning");
                return;
            }
            
            scaleProducts.sort((a, b) => a.PLU - b.PLU);
            
            const timestamp = new Date().toISOString().split('T')[0];
            const fileName = `Terazi_PLU_Listesi_${timestamp}.xlsx`;
            
            try {
                const result = await ipcRenderer.invoke('export-excel', { data: scaleProducts, fileName });
                if (result) utils.showToast("Terazi Excel dosyası başarıyla kaydedildi.", "success");
            } catch (err) {
                console.error("Scale excel export error:", err);
                utils.showToast("Dosya kaydedilirken hata oluştu: " + err.message, "error");
            }
        };
    }

    const exportScaleTxtBtn = document.getElementById('export-scale-txt-btn');
    if (exportScaleTxtBtn) {
        exportScaleTxtBtn.onclick = async () => {
            const scalePrefixes = (localStorage.getItem('scalePrefix') || '27')
                .split(',')
                .map(p => p.trim())
                .filter(Boolean);
                
            const scaleProducts = dbProducts.filter(p => {
                const isKg = p.unit?.toLowerCase() === 'kg';
                const plu = getPluFromBarcode(p.barcode, scalePrefixes);
                return isKg || plu !== null;
            }).map(p => {
                let plu = getPluFromBarcode(p.barcode, scalePrefixes);
                if (plu === null) {
                    const parsed = parseInt(p.barcode, 10);
                    plu = (!isNaN(parsed) && parsed < 100000) ? parsed : 999;
                }
                
                let fullScaleBarcode = p.barcode;
                if (p.barcode.length <= 5) {
                    const prefix = scalePrefixes[0] || '27';
                    const paddedPlu = String(plu).padStart(5, '0');
                    fullScaleBarcode = `${prefix}${paddedPlu}`;
                }
                
                return {
                    "PLU": plu,
                    "Barkod": fullScaleBarcode,
                    "Urun_Adi": p.name,
                    "Fiyat": parseFloat(p.price) || 0,
                    "Birim": p.unit || "kg"
                };
            });
            
            if (scaleProducts.length === 0) {
                utils.showToast("Terazi için uygun ürün bulunamadı (Birim: kg veya PLU barkodlu ürünler).", "warning");
                return;
            }
            
            scaleProducts.sort((a, b) => a.PLU - b.PLU);
            
            let txtContent = "PLU\tBarkod\tUrun_Adi\tFiyat\tBirim\n";
            scaleProducts.forEach(sp => {
                txtContent += `${sp.PLU}\t${sp.Barkod}\t${sp.Urun_Adi}\t${sp.Fiyat.toFixed(2)}\t${sp.Birim}\n`;
            });
            
            const timestamp = new Date().toISOString().split('T')[0];
            const fileName = `Terazi_PLU_Listesi_${timestamp}.txt`;
            
            try {
                const result = await ipcRenderer.invoke('save-txt-dialog', { data: txtContent, fileName });
                if (result) utils.showToast("Terazi TXT dosyası başarıyla kaydedildi.", "success");
            } catch (err) {
                console.error("Scale txt export error:", err);
                utils.showToast("Dosya kaydedilirken hata oluştu: " + err.message, "error");
            }
        };
    }
}

// ---------------------------------------------------------
// 6. UI RENDERERS
// ---------------------------------------------------------

function renderQuickButtons(filtered = null) {
    const grid = document.getElementById('quick-items-grid');
    if (!grid) return;
    if (filtered) {
        grid.innerHTML = filtered.map(p => `<button class="quick-item-btn search-result" onclick="window.addByBarcode('${p.barcode}')"><span class="material-symbols-rounded">inventory_2</span><div class="q-name-text">${p.name}</div><div class="q-price-text">${p.price.toFixed(2)} ₺</div></button>`).join('');
    } else {
        const genelGroup = quickGroups["Genel"] || [];
        const validItems = genelGroup.filter(item => item && item.barcode);
        if (validItems.length > 0) uiManager.renderQuickButtons(validItems, dbProducts, 'quick-items-grid');
        else grid.innerHTML = '<div style="padding:20px; color:var(--text-muted); font-size:12px;">Hızlı ürün ayarlanmamış.</div>';
    }
}

function renderInventory(append = false) {
    const list = document.getElementById('inventory-list');
    if (!list) return;
    
    const filtered = invManager.filterProducts(currentFilters.query, currentFilters);

    const varsEl = document.getElementById('inv-total-variants');
    if (varsEl) varsEl.textContent = filtered.length;

    let totalAdet = 0;
    let totalKg = 0;
    filtered.forEach(p => {
        const stockVal = parseFloat(p.stock) || 0;
        const unit = (p.unit || 'adet').toLowerCase().trim();
        if (unit === 'kg') {
            totalKg += stockVal;
        } else {
            totalAdet += stockVal;
        }
    });

    const adetEl = document.getElementById('inv-total-stock-adet');
    const kgEl = document.getElementById('inv-total-stock-kg');
    if (adetEl) adetEl.textContent = `${totalAdet.toLocaleString('tr-TR')} Adet`;
    if (kgEl) kgEl.textContent = `${totalKg.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 3 })} Kg`;

    const paginated = invManager.getPaginatedProducts(filtered, inventoryPage);
    const html = paginated.map((p, idx) => `
        <tr>
            <td style="text-align:center; font-weight:600; color:var(--text-muted);">${idx + 1}</td>
            <td style="text-align:center;">
                <input type="checkbox" class="product-checkbox" data-barcode="${p.barcode}" ${selectedProductsForLabel.has(p.barcode) ? 'checked' : ''}>
            </td>
            <td style="font-family:monospace;">${p.barcode}</td>
            <td style="font-weight:500;">${p.name}</td>
            <td><span class="badge ${p.stock < (p.criticalStock !== undefined ? parseFloat(p.criticalStock) : 10) ? 'badge-warning' : 'badge-success'}">${p.stock}</span></td>
            <td style="font-weight:500;">${(p.unit || 'adet').toUpperCase()}</td>
            <td>%${p.kdv||0}</td>
            <td>
                <span style="font-size:12px; color:var(--text-main); background:rgba(255,255,255,0.08); padding:3px 8px; border-radius:6px; display:inline-block;">
                    ${p.category || 'Diğer'}
                </span>
            </td>
            <td style="font-weight:600; color:var(--text-muted);">${(parseFloat(p.buyPrice) || 0).toFixed(2)} ₺</td>
            <td style="font-weight:600; color:var(--primary-color);">${p.price.toFixed(2)} ₺</td>
            <td>
                <div style="display:flex; gap:5px;">
                    <button onclick="window.editProduct('${p.barcode}')" class="btn-icon" title="Düzenle"><span class="material-symbols-rounded" style="font-size:18px;">edit</span></button>
                    <button onclick="window.deleteProduct('${p.barcode}')" class="btn-icon danger" title="Sil"><span class="material-symbols-rounded" style="font-size:18px;">delete</span></button>
                </div>
            </td>
        </tr>`).join('');
    if (append) list.insertAdjacentHTML('beforeend', html); else list.innerHTML = html;
    updateSelectionUI();
    updateSortHeadersUI();
}

function renderCart() {
    const cart = cartManager.getCart();
    const list = document.getElementById('cart-items-list');
    if (!list) return;
    list.innerHTML = cart.length > 0 ? cart.map((item, idx) => {
        const isKg = (item.unit || 'adet').toLowerCase().trim() === 'kg';
        const qtyStep = isKg ? '0.001' : '1';
        
        let stockBadgeHtml = '';
        if (item.stock !== undefined) {
            const limit = item.criticalStock !== undefined ? item.criticalStock : 10;
            const remainingStock = item.stock - item.quantity;
            if (remainingStock < limit) {
                const formattedStock = Number(remainingStock.toFixed(3));
                stockBadgeHtml = `<span style="display: inline-flex; align-items: center; gap: 2px; padding: 2px 6px; font-size: 10px; font-weight: 700; color: #ef4444; background: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.2); border-radius: 4px; margin-left: 6px; vertical-align: middle; flex-shrink: 0;" title="Kritik Stok Limiti: ${limit}">Düşük Stok (Kalan: ${formattedStock})</span>`;
            }
        }
        
        return `<div class="cart-item"><div class="item-info"><span style="display: flex; align-items: center; flex-wrap: wrap; gap: 4px;">${item.name}${stockBadgeHtml}</span><small>${item.barcode} | KDV: %${item.kdv !== undefined ? item.kdv : currentKdvRate}</small></div><div class="item-qty"><button onclick="window.updateQty(${idx}, -1)">-</button><input type="number" class="cart-qty-input" value="${item.quantity}" step="${qtyStep}" min="0.001" onchange="window.setCartItemQty(${idx}, this.value)" oninput="window.setCartItemQtyLive(${idx}, this.value)"><button onclick="window.updateQty(${idx}, 1)">+</button></div><div class="item-price-details"><span class="unit-price">${item.price.toFixed(2)} ₺</span><span class="total-price">${(item.price * item.quantity).toFixed(2)} ₺</span></div><button onclick="window.deleteFromCart(${idx})" class="delete-btn"><span class="material-symbols-rounded">delete</span></button></div>`;
    }).join('') : '<div class="empty-cart-msg">Sepet Boş</div>';
    const totals = cartManager.calculateTotals(currentKdvRate);
    const subtotalEl = document.getElementById('subtotal');
    const taxEl = document.getElementById('tax');
    const taxLabelEl = document.getElementById('tax-label');
    const totalEl = document.getElementById('total-amount');

    if (subtotalEl) subtotalEl.textContent = `${totals.subtotal.toFixed(2)} ₺`;
    if (taxEl) taxEl.textContent = `${totals.tax.toFixed(2)} ₺`;
    if (taxLabelEl) taxLabelEl.textContent = `KDV Toplamı`;
    if (totalEl) totalEl.textContent = `${totals.total.toFixed(2)} ₺`;

    // İndirim satırını güncelle
    const discountRow = document.getElementById('discount-row');
    const discountAmountDisplay = document.getElementById('discount-amount-display');
    const discountRowLabel = document.getElementById('discount-row-label');
    if (discountRow && discountAmountDisplay) {
        const disc = cartManager.getDiscount();
        if (totals.discountAmount > 0) {
            discountRow.style.display = 'flex';
            discountAmountDisplay.textContent = `-${totals.discountAmount.toFixed(2)} ₺`;
            if (discountRowLabel) {
                discountRowLabel.textContent = disc.type === 'percent'
                    ? `İndirim (%${disc.value})`
                    : `İndirim`;
            }
        } else {
            discountRow.style.display = 'none';
        }
    }
    
    // Nakit+POS aktifse tutarları sepet değişimine göre güncelle
    const btnMixed = document.getElementById('btn-mixed');
    if (btnMixed && btnMixed.classList.contains('active')) {
        const cashInput = document.getElementById('mixed-cash-amount');
        const posInput = document.getElementById('mixed-pos-amount');
        if (cashInput && posInput) {
            let cashVal = parseFloat(cashInput.value) || 0;
            if (cashVal > totals.total) {
                cashVal = totals.total;
            }
            const posVal = totals.total - cashVal;
            cashInput.value = cashVal.toFixed(2);
            posInput.value = posVal.toFixed(2);
        }
    }

    // Müşteri ekranını güncelle
    ipcRenderer.send('update-customer-display', { 
        cart: cart, 
        total: totals.total 
    });
}


// ---------------------------------------------------------
// 7. HELPERS
// ---------------------------------------------------------

window.renderExtraBarcodes = () => {
    const list = document.getElementById('extra-barcodes-list');
    const count = document.getElementById('extra-barcode-count');
    if (!list) return;
    list.innerHTML = currentExtraBarcodes.map((bc, idx) => `
        <span class="pill" style="display:inline-flex; align-items:center; gap:4px; background:rgba(255,255,255,0.1); padding:2px 6px; border-radius:4px; font-size:11px; margin-right:4px; margin-bottom:4px;">
            ${bc} 
            <button type="button" onclick="window.removeExtraBarcode(${idx})" style="background:none; border:none; color:var(--text-muted); cursor:pointer; display:flex; align-items:center; justify-content:center;">
                <span class="material-symbols-rounded" style="font-size:12px;">close</span>
            </button>
        </span>
    `).join('');
    if (count) count.textContent = `(${currentExtraBarcodes.length})`;
};

function openProductModal(barcode = null, forceNew = false) {
    if (!isActiveCashierAdmin()) {
        utils.showToast("Ürün eklemek veya düzenlemek için yönetici yetkisi gerekiyor.", "warning");
        return;
    }
    const modal = document.getElementById('product-modal');
    if (!modal) return;
    const isEdit = !!barcode && !forceNew;
    const titleEl = document.getElementById('modal-title');
    if (titleEl) titleEl.textContent = isEdit ? 'Ürün Düzenle' : 'Yeni Ürün Ekle';
    
    const bcInput = document.getElementById('p-barcode');
    if (bcInput) bcInput.readOnly = false; // Barkod düzenlenebilir olsun

    // Hızlı Satış Grubu seçeneklerini dinamik olarak doldur
    const groupSelect = document.getElementById('p-quick-group-select');
    if (groupSelect) {
        groupSelect.innerHTML = '<option value="none">Hızlı Satışta Yok (Ekleme)</option>';
        const groups = Object.keys(quickGroups || { "Genel": [] });
        groups.forEach(g => {
            const option = document.createElement('option');
            option.value = g;
            option.textContent = g;
            groupSelect.appendChild(option);
        });
    }

    const form = document.getElementById('product-form');
    if (isEdit) {
        if (form) form.setAttribute('data-original-barcode', barcode);
        const p = dbProducts.find(x => x.barcode === barcode);
        if (p) {
            if (bcInput) bcInput.value = p.barcode;
            document.getElementById('p-name').value = p.name;
            document.getElementById('p-price').value = p.price;
            document.getElementById('p-buy-price').value = p.buyPrice !== undefined ? p.buyPrice : 0;
            document.getElementById('p-stock').value = p.stock;
            document.getElementById('p-unit').value = p.unit || 'adet';
            document.getElementById('p-kdv').value = p.kdv || '0';
            document.getElementById('p-category').value = p.category || 'Diğer';
            document.getElementById('p-critical-stock').value = p.criticalStock !== undefined ? p.criticalStock : 10;
            currentExtraBarcodes = p.extraBarcodes ? [...p.extraBarcodes] : [];
            
            // Hızlı satış grubunu seçili yap
            let foundGroup = 'none';
            for (const g of Object.keys(quickGroups)) {
                if ((quickGroups[g] || []).some(q => q.barcode === p.barcode)) {
                    foundGroup = g;
                    break;
                }
            }
            if (groupSelect) groupSelect.value = foundGroup;
        }
    } else {
        if (form) {
            form.reset();
            form.removeAttribute('data-original-barcode');
        }
        currentExtraBarcodes = [];
        if (bcInput) bcInput.value = barcode || '';
        document.getElementById('p-buy-price').value = 0;
        document.getElementById('p-category').value = 'Diğer';
        document.getElementById('p-critical-stock').value = 10;
        if (groupSelect) groupSelect.value = 'none';
    }
    
    window.renderExtraBarcodes();
    modal.classList.add('active');
}

function handleBarcode(barcode) {
    if (!barcode) return;

    // Terazi barkodu kontrolü
    const scalePrefixes = (localStorage.getItem('scalePrefix') || '27')
        .split(',')
        .map(p => p.trim())
        .filter(Boolean);
        
    const isScaleBarcode = barcode.length === 13 && scalePrefixes.some(prefix => barcode.startsWith(prefix));
    
    // Miktar çarpanını al ve sıfırla
    const activeQty = touchQuantityMultiplier;
    numpadBuffer = "";
    touchQuantityMultiplier = 1;
    updateNumpadQtyButton();

    if (isScaleBarcode) {
        // Terazi barkod formatı: PP + PLU(5) + GRAM(5) + CHECKDIGIT(1)
        // Örn: 27 00015 01500 4 (27 prefix, 00015 PLU, 01500 -> 1.5kg, 4 check digit)
        const plu = barcode.substring(2, 7);
        const weightStr = barcode.substring(7, 12);
        const weightKg = parseInt(weightStr, 10) / 1000;
        
        const pluIntStr = parseInt(plu, 10).toString();
        
        const prefix = barcode.substring(0, 2);
        const possibleBarcodes = [plu, pluIntStr, prefix + plu, prefix + pluIntStr];
        
        const p = dbProducts.find(x => 
            possibleBarcodes.includes(x.barcode) || 
            (x.extraBarcodes && x.extraBarcodes.some(b => possibleBarcodes.includes(b)))
        );
        
        if (p) {
            const finalQty = (isRefundMode ? -1 : 1) * weightKg * activeQty;
            cartManager.addToCart(p, finalQty);
            renderCart();
            utils.showToast(p.name + ` x${Math.abs(finalQty).toFixed(3)} Kg ${isRefundMode ? 'iade ' : ''}eklendi.`);
            utils.playBeep('success'); // Başarılı okuma sesi
        } else {
            utils.playBeep('error'); // Hata sesi
            utils.showToast(`Terazi ürünü (PLU: ${pluIntStr}) bulunamadı.`, "error");
        }
    } else {
        // Normal Barkod Okuma / Ürün Tıklama Mantığı
        const p = dbProducts.find(x => x.barcode === barcode || (x.extraBarcodes && x.extraBarcodes.includes(barcode)));
        if (p) { 
            addProductToCartWithScaleCheck(p, activeQty);
        } else {
            utils.playBeep('error'); // Hata sesi
            utils.showToast("Ürün bulunamadı.", "error");
            utils.showCustomConfirm(
                "Ürün Kayıtlı Değil",
                `"${barcode}" barkodlu ürün sistemde kayıtlı değil. Bu ürünü kaydetmek ister misiniz?`,
                () => {
                    openProductModal(barcode, true);
                },
                "Evet, Ekle", // confirmText
                "Hayır",      // cancelText
                false         // isDanger = false (yeşil renk)
            );
        }
    }
}

function addProductToCartWithScaleCheck(p, activeQty = 1) {
    if (scaleManager && scaleManager.isWeighedProduct(p)) {
        const currentWeight = scaleManager.state.weight;
        if (currentWeight > 0.000) {
            const finalQty = (isRefundMode ? -1 : 1) * currentWeight * activeQty;
            cartManager.addToCart(p, finalQty);
            renderCart();
            utils.showToast(p.name + ` x${Math.abs(finalQty).toFixed(3)} Kg ${isRefundMode ? 'iade ' : ''}eklendi.`);
            utils.playBeep('success');

            // Ürün sepete eklendikten sonra terazi ağırlığını sıfırla
            scaleManager.resetWeight();
        } else {
            // Terazide ağırlık algılanmadı -> Manuel ağırlık giriş diyalogunu aç
            scaleManager.openManualWeightModal(p, activeQty, (manualWeight) => {
                const finalQty = (isRefundMode ? -1 : 1) * manualWeight * activeQty;
                cartManager.addToCart(p, finalQty);
                renderCart();
                utils.showToast(p.name + ` x${Math.abs(finalQty).toFixed(3)} Kg ${isRefundMode ? 'iade ' : ''}eklendi.`);
                utils.playBeep('success');

                // Ürün sepete eklendikten sonra terazi ağırlığını sıfırla
                scaleManager.resetWeight();
            });
        }
    } else {
        const finalQty = (isRefundMode ? -1 : 1) * activeQty;
        cartManager.addToCart(p, finalQty); 
        renderCart(); 
        utils.showToast(p.name + ` x${Math.abs(finalQty)} ${isRefundMode ? 'iade ' : ''}eklendi.`); 
        utils.playBeep('success');
    }
}

function handleLiveSearch(query) {
    if (!query) { renderQuickButtons(); return; }
    const q = query.toLocaleLowerCase('tr').trim();
    const filtered = dbProducts.filter(p => 
        p.name.toLocaleLowerCase('tr').includes(q) || 
        p.barcode.includes(q) ||
        (p.extraBarcodes && p.extraBarcodes.some(eb => String(eb).toLocaleLowerCase('tr').includes(q)))
    );
    renderQuickButtons(filtered);
}

function showView(id) {
    if (id === 'inventory-view' || id === 'reports-view' || id === 'invoices-view' || id === 'customers-view') {
        if (!isActiveCashierAdmin() && !hasSettingsPermission(id)) {
            utils.showToast("Bu bölüme erişim yetkiniz bulunmamaktadır.", "warning");
            return false;
        }
    }
    if (id === 'settings-view') {
        if (!isActiveCashierAdmin() && !hasAnySettingsPermission()) {
            utils.showToast("Bu bölüme erişim yetkiniz bulunmamaktadır.", "warning");
            return false;
        }
    }
    document.querySelectorAll('.view-container').forEach(v => v.classList.remove('active'));
    const t = document.getElementById(id);
    if (t) {
        t.classList.add('active');
        
        // Dokunmatik kasa modu butonu sadece satış ekranında görünsün
        const posToggle = document.getElementById('pos-mode-toggle');
        if (posToggle) {
            posToggle.style.display = (id === 'sales-view') ? 'flex' : 'none';
        }
 
        if (id === 'reports-view') window.renderReports();
        if (id === 'customers-view') window.renderCustomersList();
        if (id === 'invoices-view') {
            window.renderInvoicesList();
            window.renderSuppliersList();
        }
        if (id === 'settings-view') {
            showSettingsSubGroup(null);
            populateSettingsGroupSelect();
            const titleEl = document.getElementById('quick-settings-title-text');
            if (titleEl) {
                titleEl.textContent = `Hızlı Ürün Ayarları (${activeSettingsGroup} Grubu - ${activeSettingsGroup === "Genel" ? 50 : 32} Ürün)`;
            }
            uiManager.renderQuickItemsSettings(quickGroups[activeSettingsGroup] || [], dbProducts, activeSettingsGroup === "Genel" ? 50 : 32);
            window.loadSettingsBackupsUI().catch(console.error);
        }
    }
}

function showSettingsSubGroup(groupId) {
    const mainMenu = document.getElementById('settings-main-menu');
    const backBtn = document.getElementById('btn-settings-back');
    const titleEl = document.getElementById('settings-title-heading');
    
    const subGroups = [
        'settings-group-general',
        'settings-group-quick-products',
        'settings-group-scale',
        'settings-group-pos',
        'settings-group-touch',
        'settings-group-cashier',
        'settings-group-backup',
        'settings-group-printing',
        'settings-group-mobile',
        'settings-group-customer-display'
    ];
    
    if (!groupId) {
        if (mainMenu) mainMenu.style.display = 'grid';
        if (backBtn) backBtn.style.display = 'none';
        if (titleEl) titleEl.textContent = 'Uygulama Ayarları';
        subGroups.forEach(gId => {
            const el = document.getElementById(gId);
            if (el) el.style.display = 'none';
        });
    } else {
        if (mainMenu) mainMenu.style.display = 'none';
        if (backBtn) backBtn.style.display = 'flex';
        
        const groupTitles = {
            'settings-group-general': 'Genel Ayarlar',
            'settings-group-quick-products': 'Hızlı Ürün Ayarları',
            'settings-group-scale': 'Terazi Entegrasyonu',
            'settings-group-pos': 'POS Entegrasyonu',
            'settings-group-touch': 'Dokunmatik Ekran Ayarları',
            'settings-group-cashier': 'Kasiyer Yönetimi',
            'settings-group-backup': 'Yedekleme & Veri Yönetimi',
            'settings-group-printing': 'Yazdırma Tercihleri',
            'settings-group-mobile': 'Mobil Senkronizasyon & Cihazlar',
            'settings-group-customer-display': 'Müşteri Ekranı Ayarları'
        };
        if (titleEl) titleEl.textContent = groupTitles[groupId] || 'Ayarlar';
        
        subGroups.forEach(gId => {
            const el = document.getElementById(gId);
            if (el) el.style.display = (gId === groupId) ? 'flex' : 'none';
        });
    }
}

function updateSidebarUI(bn, un) {
    const u = document.getElementById('sidebar-user-name'), l = document.getElementById('app-logo-text');
    if (u) u.textContent = un; if (l) l.innerHTML = `<span>${bn}</span>`;
}

function populateSettingsGroupSelect() {
    const select = document.getElementById('settings-quick-group-select');
    if (!select) return;
    
    const groups = Object.keys(quickGroups);
    const sortedGroups = ["Genel", ...groups.filter(g => g !== "Genel")];
    
    select.innerHTML = sortedGroups.map(g => `<option value="${g}">${g}</option>`).join('');
    select.value = activeSettingsGroup;
}

function applyTouchScale(scale) {
    const salesView = document.getElementById('sales-view');
    if (!salesView) return;
    salesView.classList.remove('touch-scale-small', 'touch-scale-medium', 'touch-scale-large');
    salesView.classList.add(`touch-scale-${scale}`);
}

function applyQuickImageSize(size) {
    document.documentElement.style.setProperty('--quick-item-img-size', size + 'px');
}

function restoreFocus() { 
    const i = document.getElementById('barcode-input'); 
    if(i) { 
        i.value = ''; 
        i.focus(); 
        const c = document.getElementById('clear-barcode-btn'); 
        if(c) c.style.display = 'none'; 
    } 
}

function getPluFromBarcode(barcode, scalePrefixes) {
    if (!barcode) return null;
    
    // Check if it matches PP + PLU format (7 digits or 13 digits)
    for (const prefix of scalePrefixes) {
        if (barcode.startsWith(prefix)) {
            if (barcode.length >= 7) {
                const pluPart = barcode.substring(prefix.length, 7);
                const val = parseInt(pluPart, 10);
                if (!isNaN(val)) return val;
            }
        }
    }
    
    // If it's a purely numeric short barcode (e.g. 15 or 00015)
    if (barcode.length <= 5 && /^\d+$/.test(barcode)) {
        return parseInt(barcode, 10);
    }
    
    return null;
}

function generateEAN13() {
    let code = "869"; // Turkey prefix
    for (let i = 0; i < 9; i++) {
        code += Math.floor(Math.random() * 10);
    }
    // Calculate EAN-13 checksum
    let sum = 0;
    for (let i = 0; i < 12; i++) {
        let val = parseInt(code[i], 10);
        sum += (i % 2 === 0) ? val : val * 3;
    }
    let checksum = (10 - (sum % 10)) % 10;
    return code + checksum;
}

function generateNextPLUBarcode() {
    const scalePrefixes = (localStorage.getItem('scalePrefix') || '27')
        .split(',')
        .map(p => p.trim())
        .filter(Boolean);
    const prefix = scalePrefixes[0] || '27';
    
    let maxPlu = 0;
    dbProducts.forEach(p => {
        // Sadece ayarlardaki terazi prefix'lerinden biriyle başlayan barkodları PLU taramasına dahil et
        const startsWithScalePrefix = scalePrefixes.some(pref => p.barcode && p.barcode.startsWith(pref));
        if (startsWithScalePrefix) {
            const plu = getPluFromBarcode(p.barcode, scalePrefixes);
            if (plu !== null && plu > maxPlu && plu < 100000) {
                maxPlu = plu;
            }
        }
    });
    
    const nextPlu = maxPlu + 1;
    const paddedPlu = String(nextPlu).padStart(5, '0');
    return `${prefix}${paddedPlu}`;
}



// --- SEÇİM & ETİKET DESTEK FONKSİYONLARI ---
function getA4Layout(size, orientation) {
    const [wMm, hMm] = size.split('x').map(Number);
    const gap = 2; // 2mm gap
    const margin = 5; // 5mm margin
    
    const pageW = orientation === 'portrait' ? 210 : 297;
    const pageH = orientation === 'portrait' ? 297 : 210;
    
    const printableW = pageW - 2 * margin;
    const printableH = pageH - 2 * margin;
    
    const cols = Math.floor((printableW + gap) / (wMm + gap));
    const rows = Math.floor((printableH + gap) / (hMm + gap));
    const perPage = cols * rows;
    
    return { cols, rows, perPage };
}

function updateSelectionUI() {
    const selectAllCheckbox = document.getElementById('select-all-products');
    const printSelectedBtn = document.getElementById('print-selected-labels-btn');
    const deleteSelectedBtn = document.getElementById('delete-selected-btn');
    const count = selectedProductsForLabel.size;
    
    if (count > 0) {
        if (printSelectedBtn) printSelectedBtn.style.display = 'inline-flex';
        if (deleteSelectedBtn) deleteSelectedBtn.style.display = 'inline-flex';
    } else {
        if (printSelectedBtn) printSelectedBtn.style.display = 'none';
        if (deleteSelectedBtn) deleteSelectedBtn.style.display = 'none';
    }
    
    if (selectAllCheckbox) {
        const paginated = invManager.getPaginatedProducts(
            invManager.filterProducts(currentFilters.query, currentFilters), 
            inventoryPage
        );
        if (paginated.length > 0 && paginated.every(p => selectedProductsForLabel.has(p.barcode))) {
            selectAllCheckbox.checked = true;
        } else {
            selectAllCheckbox.checked = false;
        }
    }
}

function updateSortHeadersUI() {
    document.querySelectorAll('.product-table th.sortable').forEach(th => {
        const col = th.getAttribute('data-sort');
        const iconSpan = th.querySelector('.material-symbols-rounded');
        if (iconSpan) {
            if (currentFilters.sortCol === col) {
                iconSpan.textContent = currentFilters.sortDir === 'asc' ? 'arrow_upward' : 'arrow_downward';
                th.classList.add('sorted');
            } else {
                iconSpan.textContent = 'unfold_more';
                th.classList.remove('sorted');
            }
        }
    });
}

function updateLabelPreview() {
    if (selectedProductsForLabel.size === 0) return;
    
    const firstBarcode = Array.from(selectedProductsForLabel)[0];
    const product = dbProducts.find(p => p.barcode === firstBarcode);
    if (!product) return;
    
    const size = document.getElementById('label-size-select').value;
    const [wMm, hMm] = size.split('x').map(Number);
    
    const previewContainer = document.getElementById('label-preview');
    if (previewContainer) {
        previewContainer.style.width = (wMm * 4.5) + 'px';
        previewContainer.style.height = (hMm * 4.5) + 'px';
        previewContainer.style.padding = '8px';
        
        document.getElementById('lp-name').textContent = product.name;
        document.getElementById('lp-price').textContent = `${product.price.toFixed(2)} ₺`;
        
        try {
            window.JsBarcode("#barcode-svg", product.barcode, {
                format: "CODE128",
                width: size === '40x20' ? 1.0 : 1.6,
                height: size === '40x20' ? 24 : 36,
                displayValue: true,
                fontSize: 9,
                margin: 0
            });
        } catch (err) {
            console.error("JsBarcode error:", err);
        }
    }
}

function updateLabelLayoutInfo() {
    const labelPaperSelect = document.getElementById('label-paper-select');
    const labelSizeSelect = document.getElementById('label-size-select');
    const labelOrientation = document.getElementById('label-orientation');
    
    if (!labelPaperSelect || labelPaperSelect.value !== 'a4') return;
    const size = labelSizeSelect.value;
    const orientation = labelOrientation.value;
    const layout = getA4Layout(size, orientation);
    
    const labelsPerPageEl = document.getElementById('labels-per-page');
    const totalPagesCountEl = document.getElementById('total-pages-count');
    if (labelsPerPageEl) labelsPerPageEl.textContent = layout.perPage;
    if (totalPagesCountEl) {
        const pages = Math.ceil(selectedProductsForLabel.size / layout.perPage);
        totalPagesCountEl.textContent = pages;
    }
}

function generateThermalPrintHtml(products, size) {
    const [wMm, hMm] = size.split('x').map(Number);

    let html = `
    <!DOCTYPE html>
    <html>
    <head>
        <meta charset="utf-8">
        <script src="https://cdn.jsdelivr.net/npm/jsbarcode@3.11.5/dist/JsBarcode.all.min.js"></script>
        <style>
            @page {
                size: ${wMm}mm ${hMm}mm;
                margin: 0;
            }
            body {
                margin: 0;
                padding: 0;
                font-family: 'Inter', sans-serif;
                background: white;
                color: black;
                width: ${wMm}mm;
                height: ${hMm}mm;
            }
            .label-page {
                width: ${wMm}mm;
                height: ${hMm}mm;
                box-sizing: border-box;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                padding: 2mm;
                page-break-after: always;
                overflow: hidden;
            }
            .label-page:last-child {
                page-break-after: avoid;
            }
            .title {
                font-weight: 700;
                text-align: center;
                font-size: ${size === '40x20' ? '8pt' : '10pt'};
                margin-bottom: 1mm;
                line-height: 1.1;
                max-width: 100%;
                display: -webkit-box;
                -webkit-line-clamp: 2;
                -webkit-box-orient: vertical;
                overflow: hidden;
                word-break: break-word;
            }
            .price {
                font-weight: 900;
                font-size: ${size === '40x20' ? '14pt' : '18pt'};
                margin-top: 1mm;
            }
            svg {
                max-height: 45%;
                max-width: 90%;
            }
        </style>
    </head>
    <body>
    `;

    products.forEach((p, idx) => {
        html += `
        <div class="label-page">
            <div class="title">${p.name}</div>
            <svg id="temp-thermal-bc-${idx}"></svg>
            <div class="price">${p.price.toFixed(2)} ₺</div>
        </div>
        `;
    });

    html += `
    <script>
        const products = ${JSON.stringify(products)};
        window.onload = () => {
            products.forEach((p, idx) => {
                try {
                    JsBarcode("#temp-thermal-bc-" + idx, p.barcode, {
                        format: "CODE128",
                        width: ${size === '40x20' ? 1.1 : 2},
                        height: ${size === '40x20' ? 25 : 35},
                        displayValue: true,
                        fontSize: 9,
                        margin: 0
                    });
                } catch(e) {
                    console.error("JsBarcode error:", e);
                }
            });
        };
    </script>
    </body>
    </html>
    `;
    
    return html;
}

function generateA4PrintHtml(products, size, orientation) {
    const layout = getA4Layout(size, orientation);
    const [wMm, hMm] = size.split('x').map(Number);
    const perPage = layout.cols * layout.rows;
    const margin = 5; // 5mm margin
    
    const pageW = orientation === 'portrait' ? 210 : 297;
    const pageH = orientation === 'portrait' ? 297 : 210;
    
    const printableW = pageW - 2 * margin;
    const printableH = pageH - 2 * margin;

    let html = `
    <!DOCTYPE html>
    <html>
    <head>
        <meta charset="utf-8">
        <script src="https://cdn.jsdelivr.net/npm/jsbarcode@3.11.5/dist/JsBarcode.all.min.js"></script>
        <style>
            @page {
                size: A4 ${orientation};
                margin: ${margin}mm;
            }
            body {
                margin: 0;
                padding: 0;
                font-family: 'Inter', sans-serif;
                background: white;
                color: black;
            }
            .page {
                width: ${printableW}mm;
                height: ${printableH}mm;
                box-sizing: border-box;
                display: grid;
                grid-template-columns: repeat(${layout.cols}, 1fr);
                grid-template-rows: repeat(${layout.rows}, ${hMm}mm);
                gap: 2mm;
                page-break-after: always;
                justify-content: center;
                align-content: center;
                overflow: hidden;
            }
            .page:last-child {
                page-break-after: avoid;
            }
            .label-item {
                width: 100%;
                height: ${hMm}mm;
                box-sizing: border-box;
                border: 1px dashed #ddd;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                padding: 1.5mm;
                overflow: hidden;
            }
            .title {
                font-weight: 700;
                text-align: center;
                font-size: ${size === '40x20' ? '7pt' : '8.5pt'};
                margin-bottom: 0.5mm;
                line-height: 1.1;
                max-width: 100%;
                display: -webkit-box;
                -webkit-line-clamp: 2;
                -webkit-box-orient: vertical;
                overflow: hidden;
                word-break: break-word;
            }
            .price {
                font-weight: 950;
                font-size: ${size === '40x20' ? '12pt' : '15pt'};
                margin-top: 0.5mm;
            }
            svg {
                max-height: 42%;
                max-width: 95%;
            }
        </style>
    </head>
    <body>
    `;

    let totalItems = products.length;
    let pageCount = Math.ceil(totalItems / perPage);

    for (let pageIdx = 0; pageIdx < pageCount; pageIdx++) {
        html += `<div class="page">`;
        for (let cellIdx = 0; cellIdx < perPage; cellIdx++) {
            const productIdx = pageIdx * perPage + cellIdx;
            if (productIdx < totalItems) {
                const p = products[productIdx];
                html += `
                <div class="label-item">
                    <div class="title">${p.name}</div>
                    <svg id="temp-a4-bc-${productIdx}"></svg>
                    <div class="price">${p.price.toFixed(2)} ₺</div>
                </div>
                `;
            } else {
                html += `<div class="label-item" style="border:none; opacity:0;"></div>`;
            }
        }
        html += `</div>`;
    }

    html += `
    <script>
        const products = ${JSON.stringify(products)};
        window.onload = () => {
            products.forEach((p, idx) => {
                try {
                    JsBarcode("#temp-a4-bc-" + idx, p.barcode, {
                        format: "CODE128",
                        width: ${size === '40x20' ? 1.1 : 1.8},
                        height: ${size === '40x20' ? 20 : 28},
                        displayValue: true,
                        fontSize: 8,
                        margin: 0
                    });
                } catch(e) {
                    console.error("JsBarcode error:", e);
                }
            });
        };
    </script>
    </body>
    </html>
    `;
    
    return html;
}

// --- BACKUP & RESTORE UTILITIES ---
window.runBackup = async (isManual = false) => {
    try {
        const allDbData = await ipcRenderer.invoke('get-all-db-data') || {};
        const backupData = {
            db: {
                products: allDbData.products || dbProducts,
                sales: allDbData.sales || [],
                customers: allDbData.customers || [],
                customer_transactions: allDbData.customer_transactions || [],
                invoices: allDbData.invoices || [],
                suppliers: allDbData.suppliers || [],
                supplier_transactions: allDbData.supplier_transactions || [],
                settings: allDbData.settings || {}
            },
            settings: {
                businessName: localStorage.getItem('businessName') || 'Market POS',
                userName: localStorage.getItem('userName') || 'Yusuf Bey',
                kdvRate: localStorage.getItem('kdvRate') || '20',
                autoPrint: localStorage.getItem('autoPrint') === 'true' || localStorage.getItem('autoPrint') === null,
                backupInterval: localStorage.getItem('backupInterval') || '24'
            },
            quickGroups: JSON.parse(localStorage.getItem('quickGroups')) || { "Genel": [] },
            quickItems: JSON.parse(localStorage.getItem('quickItems')) || [],
            timestamp: Date.now()
        };

        const backupStr = JSON.stringify(backupData);
        
        // 1. Local Storage Snapshot History (Keep max 3)
        let localBackups = [];
        try {
            localBackups = JSON.parse(localStorage.getItem('local_backups')) || [];
        } catch (e) {
            localBackups = [];
        }
        
        const dateNow = new Date();
        const dateStr = dateNow.toLocaleString('tr-TR');
        
        localBackups.unshift({
            id: Date.now(),
            date: dateStr,
            type: 'local',
            size: (backupStr.length / 1024).toFixed(2) + ' KB'
            // NOT: 'data' alanı localStorage boyut sınırını (5-10MB) aşabileceğinden
            // burada saklanmıyor. Gerçek yedek dosyaya kaydediliyor (save-backup-file).
        });
        
        if (localBackups.length > 3) {
            localBackups.pop();
        }
        localStorage.setItem('local_backups', JSON.stringify(localBackups));
        
        // 2. Save Backup File
        const pathInput = document.getElementById('settings-backup-path');
        const backupPath = (pathInput && pathInput.value.trim()) ? pathInput.value.trim() : (localStorage.getItem('backupPath') || '');
        await ipcRenderer.invoke('save-backup-file', backupStr, backupPath);
        
        localStorage.setItem('lastBackupTime', Date.now().toString());
        return true;
    } catch (e) {
        console.error('Backup write error:', e);
        return false;
    }
};

let autoBackupIntervalId = null;

window.initAutoBackup = async (isAppStartup = false) => {
    if (autoBackupIntervalId) {
        clearInterval(autoBackupIntervalId);
    }

    const checkAndRunBackup = async (forceRun = false) => {
        const interval = localStorage.getItem('backupInterval') || '24';
        if (interval === 'none') return;
        
        const lastBackup = parseInt(localStorage.getItem('lastBackupTime')) || 0;
        const now = Date.now();
        const intervalMs = parseInt(interval) * 60 * 60 * 1000;
        
        if (forceRun || (now - lastBackup >= intervalMs)) {
            console.log('Otomatik yedekleme tetikleniyor...');
            if (typeof utils !== 'undefined' && utils.showToast) {
                utils.showToast("Otomatik yedekleme arka planda alınıyor...", "info");
            }
            const success = await window.runBackup(false);
            if (success) {
                console.log('Otomatik yedekleme tamamlandı.');
                if (typeof utils !== 'undefined' && utils.showToast) {
                    utils.showToast("Otomatik yedekleme başarıyla tamamlandı.", "success");
                }
                const backupGroupEl = document.getElementById('settings-group-backup');
                if (backupGroupEl && backupGroupEl.style.display !== 'none') {
                    window.loadSettingsBackupsUI().catch(console.error);
                }
            } else {
                if (typeof utils !== 'undefined' && utils.showToast) {
                    utils.showToast("Otomatik yedekleme alınırken hata oluştu!", "error");
                }
            }
        }
    };

    // Uygulama her açıldığında kontrol et ve yedeği al (isAppStartup = true)
    await checkAndRunBackup(isAppStartup);

    // Sonrasında her 10 dakikada bir kontrol et
    autoBackupIntervalId = setInterval(() => checkAndRunBackup(false), 10 * 60 * 1000);
};

window.getAllBackups = async () => {
    let local = [];
    try {
        local = JSON.parse(localStorage.getItem('local_backups')) || [];
    } catch (e) {
        local = [];
    }
    const pathInput = document.getElementById('settings-backup-path');
    const backupPath = (pathInput && pathInput.value.trim()) ? pathInput.value.trim() : (localStorage.getItem('backupPath') || '');
    const files = await ipcRenderer.invoke('get-backups-list', backupPath) || [];
    return [...local, ...files];
};

window.createManualBackup = async () => {
    utils.showToast("Yedek oluşturuluyor...", "info");
    const success = await window.runBackup(true);
    if (success) {
        utils.showToast("Yedek başarıyla oluşturuldu!", "success");
        window.loadSettingsBackupsUI().catch(console.error);
    } else {
        utils.showToast("Yedek oluşturulurken hata oluştu!", "error");
    }
};

window.restoreFromBackupData = async (data) => {
    try {
        if (!data || typeof data !== 'object') {
            throw new Error('Geçersiz yedek verisi.');
        }
        
        // Yedek formatı: { db: {...} } veya { products: [...], ... } veya { dbData: {...} }
        let source = null;
        if (data.db && data.db.products) {
            source = data.db;
        } else if (data.products) {
            source = data;
        } else if (data.dbData && data.dbData.products) {
            source = data.dbData;
        }
        
        if (!source || !source.products) {
            throw new Error('Yedek dosyası gerekli veritabanı tablolarını (ürünler) içermiyor.');
        }
        
        // Tüm tabloları gönder
        const dbPayload = {
            products:               source.products              || [],
            sales:                  source.sales                 || [],
            customers:              source.customers             || [],
            customer_transactions:  source.customer_transactions || [],
            invoices:               source.invoices              || [],
            suppliers:              source.suppliers             || [],
            supplier_transactions:  source.supplier_transactions || [],
            settings:               source.settings              || {}
        };
        
        // Restore database in main process
        const success = await ipcRenderer.invoke('restore-db-data', dbPayload);
        if (!success) {
            throw new Error('Veritabanı geri yüklenirken hata oluştu.');
        }
        
        // Restore renderer settings if present
        if (data.settings) {
            if (data.settings.businessName) localStorage.setItem('businessName', data.settings.businessName);
            if (data.settings.userName) localStorage.setItem('userName', data.settings.userName);
            if (data.settings.kdvRate) localStorage.setItem('kdvRate', data.settings.kdvRate);
            if (data.settings.autoPrint !== undefined) localStorage.setItem('autoPrint', data.settings.autoPrint);
            if (data.settings.backupInterval) localStorage.setItem('backupInterval', data.settings.backupInterval);
        }
        if (data.quickGroups) {
            localStorage.setItem('quickGroups', JSON.stringify(data.quickGroups));
        }
        if (data.quickItems) {
            localStorage.setItem('quickItems', JSON.stringify(data.quickItems));
        }
        
        utils.showToast("Veriler başarıyla geri yüklendi! Uygulama yeniden başlatılıyor...", "success");
        setTimeout(() => {
            window.location.reload();
        }, 2000);
        
        return true;
    } catch (e) {
        console.error("Restore error:", e);
        alert("Geri yükleme hatası: " + e.message);
        return false;
    }
};

window.shareOrDownloadBackup = async (backupItem) => {
    try {
        let success = false;
        if (backupItem.type === 'local') {
            const backupStr = JSON.stringify(backupItem.data);
            const dateStr = new Date(backupItem.id).toISOString().replace(/T/, '_').replace(/:/g, '-').split('.')[0];
            const fileName = `market_data_backup_${dateStr}.json`;
            success = await ipcRenderer.invoke('save-json-dialog', { data: backupStr, fileName });
        } else {
            success = await ipcRenderer.invoke('export-backup-file', { name: backupItem.name, path: backupItem.path });
        }
        if (success) {
            utils.showToast("Yedek başarıyla dışa aktarıldı/indirildi.", "success");
        }
    } catch (e) {
        console.error('Export error:', e);
        utils.showToast('Yedek dışa aktarılamadı!', 'error');
    }
};

window.restoreBackupItem = (backupItem) => {
    utils.showCustomConfirm(
        "Yedek Geri Yükleme",
        "Bu yedeği geri yüklemek istediğinize emin misiniz? Mevcut tüm verileriniz silinecektir!",
        async () => {
            try {
                if (backupItem.type === 'local') {
                    await window.restoreFromBackupData(backupItem.data);
                } else {
                    const fs = require('fs');
                    const fileContent = fs.readFileSync(backupItem.path, 'utf8');
                    const data = JSON.parse(fileContent);
                    await window.restoreFromBackupData(data);
                }
            } catch (e) {
                console.error('Restore item error:', e);
                utils.showToast('Geri yükleme hatası: ' + e.message, 'error');
            }
        }
    );
};

window.deleteBackupItem = async (backupItem) => {
    try {
        if (backupItem.type === 'local') {
            let localBackups = [];
            try {
                localBackups = JSON.parse(localStorage.getItem('local_backups')) || [];
            } catch (e) {
                localBackups = [];
            }
            localBackups = localBackups.filter(b => b.id !== backupItem.id);
            localStorage.setItem('local_backups', JSON.stringify(localBackups));
            utils.showToast('Hızlı yedek silindi.', 'success');
            window.loadSettingsBackupsUI().catch(console.error);
        } else {
            const backupPath = localStorage.getItem('backupPath') || '';
            const success = await ipcRenderer.invoke('delete-backup-file', backupItem.name, backupPath);
            if (success) {
                utils.showToast('Yedek dosyası silindi.', 'success');
                window.loadSettingsBackupsUI().catch(console.error);
            } else {
                utils.showToast('Yedek dosyası silinemedi!', 'error');
            }
        }
    } catch (e) {
        console.error('Delete backup error:', e);
        utils.showToast('Yedek silinemedi!', 'error');
    }
};

window.loadSettingsBackupsUI = async () => {
    const placeholder = document.getElementById('backupsListPlaceholder');
    if (!placeholder) return;
    
    try {
        placeholder.innerHTML = `<div style="text-align:center; padding:10px; color:var(--text-muted); font-size:12px;">Yedek listesi yükleniyor...</div>`;
        const list = await window.getAllBackups();
        
        if (list.length === 0) {
            placeholder.innerHTML = `<div style="text-align:center; padding:10px; color:var(--text-muted); font-size:12px;">Henüz kaydedilmiş yedek bulunamadı.</div>`;
            return;
        }
        
        let html = '<div style="display:flex; flex-direction:column; gap:8px; max-height:220px; overflow-y:auto; padding-right:4px;">';
        list.forEach((item, index) => {
            const isLocal = item.type === 'local';
            const badgeBg = isLocal ? 'rgba(99, 102, 241, 0.15)' : 'rgba(16, 185, 129, 0.15)';
            const badgeColor = isLocal ? 'var(--accent-color)' : 'var(--primary-color)';
            const typeText = isLocal ? 'Hızlı Yedek' : 'Dosya Yedek';
            
            html += `
                <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.05); padding:8px 12px; border-radius:8px; font-size:12px;">
                    <div>
                        <div style="font-weight:600; display:flex; align-items:center; gap:6px;">
                            <span style="background:${badgeBg}; color:${badgeColor}; font-size:10px; padding:1px 5px; border-radius:4px; font-weight:700;">${typeText}</span>
                            <span style="color:var(--text-main);">${item.date}</span>
                        </div>
                        <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">Boyut: ${item.size}</div>
                    </div>
                    <div style="display:flex; gap:6px;">
                        <button type="button" class="btn btn-primary" style="padding:4px 8px; font-size:11px; background-color: var(--primary-color); border:none; border-radius:6px; color:white; display:flex; align-items:center; gap:4px; cursor:pointer;" onclick="window.restoreBackupItemAtIndex(${index})" title="Verileri bu yedeğe geri yükle">
                            <span class="material-symbols-rounded" style="font-size:14px;">settings_backup_restore</span> Geri Yükle
                        </button>
                        <button type="button" class="btn btn-secondary" style="padding:6px; background:rgba(255,255,255,0.05); color:var(--text-main); border:1px solid var(--border-color); border-radius:6px; display:flex; align-items:center; cursor:pointer;" onclick="window.shareBackupItemAtIndex(${index})" title="Yedeği dışa aktar/kaydet">
                            <span class="material-symbols-rounded" style="font-size:14px;">download</span>
                        </button>
                        <button type="button" class="btn" style="padding:6px; background:rgba(239,68,68,0.1); color:var(--danger); border:1px solid var(--danger); border-radius:6px; display:flex; align-items:center; cursor:pointer;" onclick="window.deleteBackupItemAtIndex(${index})" title="Yedeği sil">
                            <span class="material-symbols-rounded" style="font-size:14px;">delete</span>
                        </button>
                    </div>
                </div>
            `;
        });
        html += '</div>';
        placeholder.innerHTML = html;
        
        window.restoreBackupItemAtIndex = (idx) => window.restoreBackupItem(list[idx]);
        window.shareBackupItemAtIndex = (idx) => window.shareOrDownloadBackup(list[idx]);
        window.deleteBackupItemAtIndex = (idx) => window.deleteBackupItem(list[idx]);
    } catch (e) {
        console.error('Error loading backups UI:', e);
        placeholder.innerHTML = `<div style="text-align:center; padding:10px; color:var(--danger); font-size:12px;">Yedekler listelenirken hata oluştu!</div>`;
    }
};

// 8. IPC EVENT LISTENERS (Mobile Sync etc.)
ipcRenderer.on('show-toast', (event, { message, type }) => {
    if (typeof utils !== 'undefined' && typeof utils.showToast === 'function') {
        utils.showToast(message, type || 'info');
    }
});

ipcRenderer.on('sync-server-info', (event, { addresses, port }) => {
    const el = document.getElementById('sync-server-address');
    if (el) {
        if (addresses && addresses.length > 0) {
            el.textContent = addresses.map(ip => `${ip}:${port}`).join(' / ');
        } else {
            el.textContent = "Bağlantı Yok (Yerel Ağ)";
        }
    }
});

ipcRenderer.on('refresh-data', async (event, options = { all: true }) => {
    console.log("Main process requested data refresh. Options:", options);
    
    if (options.all || options.type === 'settings') {
        try {
            const dbSettings = await ipcRenderer.invoke('get-db-settings') || {};
            syncDbSettingsToLocalStorage(dbSettings);
            const settings = uiManager.loadSettingsUI();
            currentKdvRate = settings.kdvRate;
            updateSidebarUI(settings.businessName, settings.userName);
        } catch (settingsErr) {
            console.error("Failed to refresh settings from DB:", settingsErr);
        }
    }
    
    await reloadData(options).catch(console.error);
});

// Güncelleme Olay Dinleyicileri (IPC)
ipcRenderer.on('update-status', (event, data) => {
    const statusText = document.getElementById('update-status-text');
    const btnCheck = document.getElementById('btn-check-updates');
    const btnInstall = document.getElementById('btn-install-update');
    const progressContainer = document.getElementById('update-progress-container');
    
    if (statusText) statusText.textContent = data.message;
    
    const releaseNotesContainer = document.getElementById('update-release-notes');
    const releaseNotesContent = document.getElementById('release-notes-content');
    
    if (data.releaseNotes && releaseNotesContent) {
        releaseNotesContent.innerHTML = data.releaseNotes;
        if (releaseNotesContainer) releaseNotesContainer.style.display = 'block';
    }

    if (data.status === 'checking') {
        if (btnCheck) {
            btnCheck.disabled = true;
            btnCheck.innerHTML = `<span class="material-symbols-rounded" style="font-size:16px; animation: spin 1s linear infinite;">sync</span> Denetleniyor...`;
        }
    } else if (data.status === 'available') {
        if (btnCheck) btnCheck.style.display = 'none';
        if (btnInstall) btnInstall.style.display = 'none';
        if (progressContainer) progressContainer.style.display = 'block';
    } else if (data.status === 'not-available' || data.status === 'error') {
        if (btnCheck) {
            btnCheck.disabled = false;
            btnCheck.style.display = 'flex';
            btnCheck.innerHTML = `<span class="material-symbols-rounded" style="font-size:16px;">sync</span> Güncellemeleri Denetle`;
        }
        if (btnInstall) btnInstall.style.display = 'none';
        if (progressContainer) progressContainer.style.display = 'none';
        
        if (data.status === 'error') {
            utils.showToast(data.message, "danger");
        } else if (data.status === 'not-available') {
            utils.showToast("Yazılımınız güncel durumdadır.", "success");
        }
    } else if (data.status === 'downloaded') {
        if (btnCheck) btnCheck.style.display = 'none';
        if (btnInstall) btnInstall.style.display = 'flex';
        if (progressContainer) progressContainer.style.display = 'none';
        utils.showToast("Güncelleme indirildi! Kuruluma geçmek için 'Yeniden Başlat ve Kur' butonuna basın.", "success");
    }
});

ipcRenderer.on('update-progress', (event, data) => {
    const progressBar = document.getElementById('update-progress-bar');
    const progressPercent = document.getElementById('update-progress-percent');
    const progressSpeed = document.getElementById('update-progress-speed');
    const progressContainer = document.getElementById('update-progress-container');
    
    if (progressContainer) progressContainer.style.display = 'block';
    if (progressBar) progressBar.style.width = `${data.percent}%`;
    if (progressPercent) progressPercent.textContent = `${data.percent}%`;
    if (progressSpeed) progressSpeed.textContent = `Hız: ${data.speed} | Transfer: ${data.transferred} / ${data.total}`;
});

// perform-backup IPC kanalından gelen tetikleyici (actions.js -> main.js -> burası)
ipcRenderer.on('trigger-manual-backup', async () => {
    try {
        if (typeof window.runBackup === 'function') {
            await window.runBackup(true);
        }
    } catch (e) {
        console.error('trigger-manual-backup error:', e);
    }
});


// --- DOKUNMATİK KASA (POS) ÖZELLİKLERİ ---
function setupTouchPosFeatures() {
    setupTouchNumpad();
    setupTouchCategories();
    setupTouchRefundMode();
    setupTouchSuspension();
}

function updateBarcodeMultiplierUI() {
    const badge = document.getElementById('barcode-multiplier-badge');
    if (!badge) return;
    if (touchQuantityMultiplier > 1) {
        badge.textContent = `${touchQuantityMultiplier}x`;
        badge.style.display = 'block';
    } else {
        badge.style.display = 'none';
    }
}

function updateNumpadQtyButton() {
    const qtyBtn = document.getElementById('numpad-qty-btn');
    updateBarcodeMultiplierUI();
    if (!qtyBtn) return;
    if (numpadBuffer) {
        qtyBtn.textContent = `Adet (${numpadBuffer}x)`;
    } else if (touchQuantityMultiplier > 1) {
        qtyBtn.textContent = `Çarpan: ${touchQuantityMultiplier}x`;
    } else {
        qtyBtn.textContent = "Adet (x)";
    }
}

function setupTouchNumpad() {
    const numButtons = document.querySelectorAll('.touch-numpad .numpad-btn');
    numButtons.forEach(btn => {
        btn.onclick = (e) => {
            e.preventDefault();
            const val = btn.getAttribute('data-val');
            
            // Alınan Nakit girdisine odaklanılmış mı?
            const cashInput = document.getElementById('cash-received');
            const isCashFocused = document.activeElement === cashInput;
            
            if (val === 'C') {
                if (isCashFocused) {
                    cashInput.value = "";
                    cashInput.dispatchEvent(new Event('input'));
                } else {
                    numpadBuffer = "";
                    touchQuantityMultiplier = 1;
                    updateNumpadQtyButton();
                    utils.showToast("Çarpan sıfırlandı.");
                }
                return;
            }
            
            if (val === 'x') {
                if (isCashFocused) return;
                if (numpadBuffer) {
                    touchQuantityMultiplier = parseFloat(numpadBuffer.replace(',', '.')) || 1;
                    numpadBuffer = "";
                    updateNumpadQtyButton();
                    utils.showToast(`Miktar çarpanı x${touchQuantityMultiplier} olarak ayarlandı.`);
                } else {
                    utils.showToast("Lütfen önce bir sayı girin (Örn: 5 + Adet).", "warning");
                }
                return;
            }
            
            // Sayılar ve Virgül
            if (isCashFocused) {
                let curVal = cashInput.value;
                if (val === ',' || val === '.') {
                    if (!curVal.includes('.')) cashInput.value += '.';
                } else {
                    cashInput.value += val;
                }
                cashInput.dispatchEvent(new Event('input'));
            } else {
                if (val === ',' || val === '.') {
                    if (!numpadBuffer.includes(',')) numpadBuffer += ',';
                } else {
                    numpadBuffer += val;
                }
                updateNumpadQtyButton();
            }
        };
    });
}

let activeTouchCategory = "Genel";
function setupTouchCategories() {
    const categoriesWrapper = document.getElementById('touch-categories-tabs');
    if (!categoriesWrapper) return;
    
    const groups = Object.keys(quickGroups);
    const sortedGroups = ["Genel", ...groups.filter(g => g !== "Genel")];
    
    if (activeTouchCategory === "all" || !sortedGroups.includes(activeTouchCategory)) {
        activeTouchCategory = "Genel";
    }
    
    let tabsHtml = "";
    sortedGroups.forEach(g => {
        const isActive = activeTouchCategory === g;
        tabsHtml += `<button class="category-tab-btn${isActive ? ' active' : ''}" data-cat="${g}">${g.toUpperCase()}</button>`;
    });
    categoriesWrapper.innerHTML = tabsHtml;
    
    const tabs = categoriesWrapper.querySelectorAll('.category-tab-btn');
    tabs.forEach(tab => {
        tab.onclick = () => {
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            activeTouchCategory = tab.getAttribute('data-cat');
            renderQuickButtonsFiltered();
        };
    });
}

function renderQuickButtonsFiltered() {
    const grid = document.getElementById('quick-items-grid');
    if (!grid) return;
    
    const activeGroup = activeTouchCategory || "Genel";
    const groupItems = quickGroups[activeGroup] || [];
    const validItems = groupItems.filter(item => item && item.barcode);
    
    if (validItems.length > 0) {
        uiManager.renderQuickButtons(validItems, dbProducts, 'quick-items-grid');
    } else {
        grid.innerHTML = '<div style="padding:20px; color:var(--text-muted); font-size:12px;">Bu grupta hızlı ürün bulunmuyor.</div>';
    }
}

function setupTouchRefundMode() {
    const refundBtn = document.getElementById('refund-mode-btn');
    const refundIndicator = document.getElementById('refund-indicator');
    const cartCard = document.querySelector('.cart-card');
    
    if (!refundBtn) return;
    
    refundBtn.onclick = (e) => {
        e.preventDefault();
        isRefundMode = !isRefundMode;
        
        if (isRefundMode) {
            refundBtn.textContent = "İade Modu (AKTİF)";
            refundBtn.style.background = "var(--danger)";
            refundBtn.style.color = "white";
            if (refundIndicator) refundIndicator.style.display = "flex";
            if (cartCard) cartCard.classList.add('refund-active-border');
            utils.showToast("İade Modu Etkin. Sepete eklenecek ürünler iade yazılacaktır.", "warning");
        } else {
            refundBtn.textContent = "İade Modu (Pasif)";
            refundBtn.style.background = "rgba(239, 68, 68, 0.1)";
            refundBtn.style.color = "var(--danger)";
            if (refundIndicator) refundIndicator.style.display = "none";
            if (cartCard) cartCard.classList.remove('refund-active-border');
            utils.showToast("İade Modu Kapatıldı. Satış moduna dönüldü.");
        }
    };
}

function setupTouchSuspension() {
    const suspendBtn = document.getElementById('suspend-cart-btn');
    const viewSuspendedBtn = document.getElementById('view-suspended-btn');
    
    if (suspendBtn) {
        suspendBtn.onclick = (e) => {
            e.preventDefault();
            const cartList = cartManager.getCart();
            if (cartList.length === 0) {
                utils.showToast("Sepet boş, beklemeye alınacak ürün yok.", "warning");
                return;
            }
            
            const cartCopy = JSON.parse(JSON.stringify(cartList));
            const total = cartManager.calculateTotals(currentKdvRate).total;
            
            suspendedCarts.push({
                timestamp: new Date().getTime(),
                items: cartCopy,
                total: total
            });
            localStorage.setItem('suspendedCarts', JSON.stringify(suspendedCarts));
            
            cartManager.clearCart();
            renderCart();
            utils.showToast("Sepet beklemeye alındı.", "success");
            updateSuspendedBadge();
        };
    }
    
    if (viewSuspendedBtn) {
        viewSuspendedBtn.onclick = (e) => {
            e.preventDefault();
            renderSuspendedCarts();
            document.getElementById('suspended-carts-modal').classList.add('active');
        };
    }
}

function renderSuspendedCarts() {
    const listContainer = document.getElementById('suspended-carts-list');
    if (!listContainer) return;
    
    if (suspendedCarts.length === 0) {
        listContainer.innerHTML = `<div style="text-align:center; padding:15px; color:var(--text-muted); font-size:12px;">Bekleyen fiş bulunmuyor.</div>`;
        return;
    }
    
    listContainer.innerHTML = suspendedCarts.map((item, index) => {
        const timeStr = new Date(item.timestamp).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
        const itemsSummary = item.items.slice(0, 3).map(i => i.name).join(', ') + (item.items.length > 3 ? '...' : '');
        return `
            <div class="suspended-cart-row">
                <div style="flex: 1; text-align: left;">
                    <div style="font-weight: 700; color: var(--text-main); font-size: 13px;">Fiş #${index + 1} (${timeStr})</div>
                    <div style="font-size: 11px; color: var(--text-muted); text-overflow: ellipsis; white-space: nowrap; overflow: hidden; max-width: 250px;">${itemsSummary}</div>
                </div>
                <div style="font-weight: 800; color: var(--primary-color); font-size: 15px; margin-right: 12px; align-self: center;">${item.total.toFixed(2)} ₺</div>
                <div style="display: flex; gap: 4px; align-items: center;">
                    <button class="btn btn-primary" onclick="window.resumeCart(${index})" style="padding: 4px 8px; font-size: 12px; height: 28px; border-radius: 6px;">Geri Yükle</button>
                    <button class="btn" onclick="window.deleteSuspendedCart(${index})" style="padding: 0; height: 28px; width: 28px; background: rgba(239,68,68,0.1); color: var(--danger); border: 1px solid var(--danger); border-radius: 6px; display: flex; align-items: center; justify-content: center; cursor: pointer;"><span class="material-symbols-rounded" style="font-size:16px;">delete</span></button>
                </div>
            </div>
        `;
    }).join('');
}

window.resumeCart = (index) => {
    const suspended = suspendedCarts[index];
    if (!suspended) return;
    
    const cartList = cartManager.getCart();
    if (cartList.length > 0) {
        utils.showToast("Lütfen sepeti geri yüklemeden önce mevcut sepeti boşaltın veya beklemeye alın.", "warning");
        return;
    }
    
    suspended.items.forEach(item => {
        const p = dbProducts.find(x => x.barcode === item.barcode);
        if (p) {
            cartManager.addToCart(p, item.quantity);
        } else {
            cartManager.addToCart({
                barcode: item.barcode,
                name: item.name,
                price: item.price,
                unit: item.unit,
                kdv: item.kdv
            }, item.quantity);
        }
    });
    
    suspendedCarts.splice(index, 1);
    localStorage.setItem('suspendedCarts', JSON.stringify(suspendedCarts));
    document.getElementById('suspended-carts-modal').classList.remove('active');
    renderCart();
    utils.showToast("Satış fişi başarıyla geri yüklendi.", "success");
    updateSuspendedBadge();
};

window.deleteSuspendedCart = (index) => {
    suspendedCarts.splice(index, 1);
    localStorage.setItem('suspendedCarts', JSON.stringify(suspendedCarts));
    renderSuspendedCarts();
    utils.showToast("Bekleyen satış fişi silindi.");
    updateSuspendedBadge();
};

// --- BEKLEYENLER BADGE ---
function updateSuspendedBadge() {
    const badge = document.getElementById('suspended-badge');
    if (!badge) return;
    const count = suspendedCarts.length;
    if (count > 0) {
        badge.textContent = count;
        badge.style.display = 'inline-block';
    } else {
        badge.style.display = 'none';
    }
}

// --- KASİYER YÖNETİMİ ---
async function loadCashiers() {
    try {
        cashiers = await ipcRenderer.invoke('get-all-users') || [];
    } catch (e) {
        cashiers = [];
    }
    
    if (window.currentUser) {
        activeCashierName = window.currentUser.name || window.currentUser.username;
    } else if (cashiers.length > 0) {
        activeCashierName = cashiers[0].name || cashiers[0].username;
    } else {
        activeCashierName = '';
    }
    
    updateActiveCashierUI();
    renderCashiersList();
    applyCashierPermissionsUI();
}

function saveCashiers() {
    ipcRenderer.send('settings-updated');
}

function getActiveCashier() {
    return window.currentUser;
}

function isActiveCashierAdmin() {
    return window.currentUser && window.currentUser.role === 'admin';
}

function hasSettingsPermission(groupId) {
    if (cashiers.length === 0) return true;
    const active = getActiveCashier();
    if (!active) return false;
    if (active.role === 'admin') return true;
    return active.permissions && active.permissions.includes(groupId);
}

function hasAnySettingsPermission() {
    if (cashiers.length === 0) return true;
    const active = getActiveCashier();
    if (!active) return false;
    if (active.role === 'admin') return true;
    return active.permissions && active.permissions.length > 0;
}

function applyCashierPermissionsUI() {
    const activeView = document.querySelector('.view-container.active');
    
    // Check settings menu cards access
    const cards = document.querySelectorAll('.settings-menu-card');
    cards.forEach(card => {
        const target = card.getAttribute('data-target');
        const hasPerm = hasSettingsPermission(target);
        
        card.style.pointerEvents = 'auto'; // Clickable to trigger toast
        if (hasPerm) {
            card.classList.remove('disabled');
            card.style.opacity = '1';
            const lockIcon = card.querySelector('.perm-lock-icon');
            if (lockIcon) lockIcon.remove();
        } else {
            card.classList.add('disabled');
            card.style.opacity = '0.4';
            if (!card.querySelector('.perm-lock-icon')) {
                const header = card.querySelector('div[style*="align-items: center"]');
                if (header) {
                    header.insertAdjacentHTML('beforeend', `
                        <span class="perm-lock-icon material-symbols-rounded" style="font-size: 16px; color: var(--danger); margin-left: auto;" title="Yetkiniz Yok">lock</span>
                    `);
                }
            }
        }
    });

    // Check sidebar navigation access
    const navButtons = document.querySelectorAll('#sidebar-nav .nav-btn');
    navButtons.forEach(btn => {
        const target = btn.getAttribute('data-target');
        let hasPerm = true;
        if (target === 'inventory-view' || target === 'reports-view' || target === 'customers-view' || target === 'invoices-view') {
            hasPerm = isActiveCashierAdmin() || hasSettingsPermission(target);
        } else if (target === 'settings-view') {
            hasPerm = isActiveCashierAdmin() || hasAnySettingsPermission();
        }
        
        if (hasPerm) {
            btn.classList.remove('disabled');
            btn.style.opacity = '1';
        } else {
            btn.classList.add('disabled');
            btn.style.opacity = '0.4';
        }
    });

    // Check if user is currently inside a sub-group they don't have permission for
    const subGroups = [
        'settings-group-general',
        'settings-group-quick-products',
        'settings-group-scale',
        'settings-group-pos',
        'settings-group-touch',
        'settings-group-cashier',
        'settings-group-backup'
    ];
    let activeSubGroup = null;
    subGroups.forEach(gId => {
        const el = document.getElementById(gId);
        if (el && el.style.display !== 'none') {
            activeSubGroup = gId;
        }
    });
    if (activeSubGroup && !hasSettingsPermission(activeSubGroup)) {
        utils.showToast("Bu bölüme erişim yetkiniz bulunmamaktadır.", "warning");
        showSettingsSubGroup(null);
    }

    if (activeView) {
        const activeId = activeView.id;
        let isRestricted = false;
        
        if (activeId === 'inventory-view' || activeId === 'reports-view' || activeId === 'customers-view' || activeId === 'invoices-view') {
            isRestricted = !isActiveCashierAdmin() && !hasSettingsPermission(activeId);
        } else if (activeId === 'settings-view') {
            isRestricted = !isActiveCashierAdmin() && !hasAnySettingsPermission();
        }
        
        if (isRestricted) {
            utils.showToast("Bu bölüme erişim yetkiniz bulunmamaktadır. Satış ekranına yönlendiriliyorsunuz.", "warning");
            showView('sales-view');
            document.querySelectorAll('.nav-btn').forEach(b => {
                b.classList.toggle('active', b.getAttribute('data-target') === 'sales-view');
            });
        }
    }
}

function updateActiveCashierUI() {
    const headerName = document.getElementById('active-cashier-name');
    const sidebarName = document.getElementById('sidebar-user-name');
    const pinCurrentEl = document.getElementById('pin-current-cashier');
    
    const displayName = activeCashierName || 'Kasiyer';
    if (headerName) headerName.textContent = displayName;
    if (sidebarName) {
        sidebarName.textContent = activeCashierName || localStorage.getItem('userName') || 'Kasiyer';
    }
    if (pinCurrentEl) {
        pinCurrentEl.textContent = `Aktif: ${activeCashierName || '—'}`;
    }
}

function renderCashiersList() {
    const container = document.getElementById('cashiers-list-container');
    const addBtn = document.getElementById('add-cashier-btn');
    if (!container) return;
    
    const isAdmin = isActiveCashierAdmin();
    
    if (addBtn) {
        addBtn.style.display = isAdmin ? 'flex' : 'none';
    }
    
    if (cashiers.length === 0) {
        container.innerHTML = `<div id="cashiers-empty-msg" style="text-align:center; padding:15px; color:var(--text-muted); font-size:12px;">Henüz kullanıcı eklenmemiş.</div>`;
        return;
    }
    
    container.innerHTML = cashiers.map((c, index) => {
        const isCurrentUser = window.currentUser && c.id === window.currentUser.id;
        const roleLabel = c.role === 'admin' ? 'Yönetici' : 'Personel';
        
        let actionButtons = '';
        
        if (isAdmin || isCurrentUser) {
            actionButtons += `
                <button type="button" class="btn" onclick="window.editCashierName(${index})" style="padding:0; height:24px; width:24px; background:rgba(99,102,241,0.1); color:var(--accent-color); border:1px solid var(--accent-color); border-radius:6px; display:flex; align-items:center; justify-content:center; cursor:pointer;" title="Düzenle">
                    <span class="material-symbols-rounded" style="font-size:14px;">edit</span>
                </button>
            `;
        }

        if (isAdmin && !isCurrentUser) {
            actionButtons += `
                <button type="button" class="btn" onclick="window.deleteCashier(${index})" style="padding:0; height:24px; width:24px; background:rgba(239,68,68,0.1); color:var(--danger); border:1px solid var(--danger); border-radius:6px; display:flex; align-items:center; justify-content:center; cursor:pointer;">
                    <span class="material-symbols-rounded" style="font-size:14px;">delete</span>
                </button>
            `;
        }
        
        return `
            <div class="cashier-row ${isCurrentUser ? 'active-cashier' : ''}">
                <div style="display:flex; align-items:center; gap:8px;">
                    <div style="width:28px; height:28px; background:${isCurrentUser ? 'var(--primary-color)' : 'var(--surface-light)'}; color:${isCurrentUser ? 'white' : 'var(--text-muted)'}; border-radius:50%; display:flex; align-items:center; justify-content:center;">
                        <span class="material-symbols-rounded" style="font-size:16px;">person</span>
                    </div>
                    <div>
                        <div style="font-weight:700; color:var(--text-main); display:flex; align-items:center; gap:4px;">
                            ${c.name || c.username}
                            <span style="font-size:9px; background:${c.role === 'admin' ? 'rgba(245, 158, 11, 0.15)' : 'rgba(255,255,255,0.05)'}; color:${c.role === 'admin' ? '#f59e0b' : 'var(--text-muted)'}; padding:1px 4px; border-radius:4px; font-weight:600;">${roleLabel}</span>
                            ${isCurrentUser ? '<span class="cashier-active-badge">SİZ</span>' : ''}
                        </div>
                        <div style="font-size:10px; color:var(--text-muted);">Kullanıcı Adı: ${c.username}</div>
                    </div>
                </div>
                <div style="display:flex; gap:4px; align-items:center;">
                    ${actionButtons}
                </div>
            </div>
        `;
    }).join('');
}

function setupCashierManagement() {
    const addBtn = document.getElementById('add-cashier-btn');
    const cancelBtn = document.getElementById('cancel-new-cashier-btn');
    const saveBtn = document.getElementById('save-new-cashier-btn');
    const form = document.getElementById('new-cashier-form');
    
    if (addBtn) {
        addBtn.onclick = () => {
            if (form) form.style.display = 'block';
            const nameInput = document.getElementById('new-cashier-name');
            if (nameInput) { nameInput.value = ''; nameInput.focus(); }
            const pinInput = document.getElementById('new-cashier-pin');
            if (pinInput) pinInput.value = '';
              const passInput = document.getElementById('new-cashier-password');
              if (passInput) passInput.value = '';
            
            const roleSelect = document.getElementById('new-cashier-role');
            if (roleSelect) {
                roleSelect.value = cashiers.length === 0 ? 'admin' : 'cashier';
            }
            const pContainer = document.getElementById('new-cashier-permissions-container');
            if (pContainer) {
                pContainer.style.display = cashiers.length === 0 ? 'none' : 'block';
            }
            const checkboxes = document.querySelectorAll('.new-cashier-permission-cb');
            checkboxes.forEach(cb => cb.checked = true);
        };
    }
    
    const newRoleSelect = document.getElementById('new-cashier-role');
    if (newRoleSelect) {
        newRoleSelect.onchange = (e) => {
            const pContainer = document.getElementById('new-cashier-permissions-container');
            if (pContainer) {
                pContainer.style.display = e.target.value === 'admin' ? 'none' : 'block';
            }
        };
    }
    
    if (cancelBtn) {
        cancelBtn.onclick = () => {
            if (form) form.style.display = 'none';
        };
    }
    
    if (saveBtn) {
        saveBtn.onclick = () => {
            if (!isActiveCashierAdmin() && cashiers.length > 0) {
                utils.showToast("Bu işlem için yönetici yetkisi gerekiyor.", "warning");
                return;
            }
            const nameInput = document.getElementById('new-cashier-name'); // Let's use this as Name
            const pinInput = document.getElementById('new-cashier-pin'); // And this as Username
            const passInput = document.getElementById('new-cashier-password');
            const name = nameInput?.value.trim();
            const username = pinInput?.value.trim();
            const password = passInput?.value.trim() || '1234';
            
            if (!username) {
                utils.showToast("Kullanıcı adı boş olamaz.", "warning");
                return;
            }
            if (cashiers.some(c => c.username.toLowerCase() === username.toLowerCase())) {
                utils.showToast("Bu kullanıcı adı başka birisi tarafından kullanılıyor.", "warning");
                return;
            }
            
            const roleSelect = document.getElementById('new-cashier-role');
            const role = cashiers.length === 0 ? 'admin' : (roleSelect ? roleSelect.value : 'cashier');
            
            const permissions = [];
            if (role === 'admin') {
                permissions.push(
                    'settings-group-general',
                    'settings-group-quick-products',
                    'settings-group-scale',
                    'settings-group-pos',
                    'settings-group-touch',
                    'settings-group-cashier',
                    'settings-group-backup',
                    'inventory-view',
                    'reports-view',
                    'customers-view',
                    'invoices-view'
                );
            } else {
                const checkboxes = document.querySelectorAll('.new-cashier-permission-cb');
                checkboxes.forEach(cb => {
                    if (cb.checked) permissions.push(cb.value);
                });
            }
            
            const newUser = {
                username: username,
                password: password,
                role: role,
                name: name || username,
                permissions: permissions
            };
            
            ipcRenderer.invoke('add-update-user', newUser).then(res => {
                loadCashiers();
                if (form) form.style.display = 'none';
                utils.showToast(`Kullanıcı eklendi. (Şifre: ${password})`, "success");
            });
        };
    }
    
    // --- KASİYER DÜZENLEME MODAL DİNLEYİCİLERİ ---
    const cashierEditCancel = document.getElementById('cashier-edit-cancel');
    const cashierEditSave = document.getElementById('cashier-edit-save');
    const cashierEditModal = document.getElementById('cashier-edit-modal');
    
    if (cashierEditCancel && cashierEditModal) {
        cashierEditCancel.onclick = () => {
            cashierEditModal.classList.remove('active');
        };
    }

    const editRoleSelect = document.getElementById('edit-cashier-role-select');
    if (editRoleSelect) {
        editRoleSelect.onchange = (e) => {
            const pContainer = document.getElementById('edit-cashier-permissions-container');
            if (pContainer) {
                pContainer.style.display = e.target.value === 'admin' ? 'none' : 'block';
            }
        };
    }
    
    if (cashierEditSave && cashierEditModal) {
        cashierEditSave.onclick = async () => {
            if (editingCashierIndex === null) return;
            const cashier = cashiers[editingCashierIndex];
            
            const nameInput = document.getElementById('edit-cashier-name-input');
            const usernameInput = document.getElementById('edit-cashier-username-input');
            const passInput = document.getElementById('edit-cashier-password-input');
            
            const newName = nameInput?.value.trim();
            const newUsername = usernameInput?.value.trim();
            const newPass = passInput?.value.trim();
            
            if (!newUsername) {
                utils.showToast("Kullanıcı adı boş olamaz.", "warning");
                return;
            }
            
            if (cashier.username !== newUsername && cashiers.some(c => c.username.toLowerCase() === newUsername.toLowerCase())) {
                utils.showToast("Bu kullanıcı adı başkası tarafından kullanılıyor.", "warning");
                return;
            }
            
            const updatedUser = { ...cashier };
            updatedUser.username = newUsername;
            updatedUser.name = newName || newUsername;
            
            if (newPass) {
                updatedUser.password = newPass;
            }
            
            if (isActiveCashierAdmin()) {
                const editRoleSelect = document.getElementById('edit-cashier-role-select');
                const newRole = editRoleSelect ? editRoleSelect.value : 'cashier';
                updatedUser.role = newRole;
                
                const permissions = [];
                if (newRole === 'admin') {
                    permissions.push('settings-group-general', 'settings-group-quick-products', 'settings-group-scale', 'settings-group-pos', 'settings-group-touch', 'settings-group-cashier', 'settings-group-backup', 'inventory-view', 'reports-view', 'customers-view', 'invoices-view');
                } else {
                    const checkboxes = document.querySelectorAll('.edit-cashier-permission-cb');
                    checkboxes.forEach(cb => {
                        if (cb.checked) permissions.push(cb.value);
                    });
                }
                updatedUser.permissions = permissions;
            }
            
            await ipcRenderer.invoke('add-update-user', updatedUser);
            
            if (window.currentUser && window.currentUser.id === updatedUser.id) {
                window.currentUser.name = updatedUser.name;
                window.currentUser.username = updatedUser.username;
                if (updatedUser.role) window.currentUser.role = updatedUser.role;
                if (updatedUser.permissions) window.currentUser.permissions = updatedUser.permissions;
                activeCashierName = updatedUser.name;
                updateActiveCashierUI();
            }
            
            await loadCashiers();
            cashierEditModal.classList.remove('active');
            utils.showToast("Kullanıcı bilgileri güncellendi.", "success");
        };
    }

    // Kasiyer listesini göster
    renderCashiersList();
    
    // Header kasiyer butonu
    const headerBtn = document.getElementById('cashier-switch-header-btn');
    if (headerBtn) {
        headerBtn.onclick = () => {
            utils.showCustomConfirm("Oturumu Kapat", "Sistemden çıkış yapmak istiyor musunuz?", () => {
                window.currentUser = null;
                activeCashierName = '';
                window.location.reload();
            }, "Evet, Kapat", "İptal", true);
        };
    }
}

let editingCashierIndex = null;
window.editCashierName = (index) => {
    const cashier = cashiers[index];
    if (!cashier) return;
    
    editingCashierIndex = index;
    const modal = document.getElementById('cashier-edit-modal');
    const input = document.getElementById('edit-cashier-name-input');
    const roleSelect = document.getElementById('edit-cashier-role-select');
    const pContainer = document.getElementById('edit-cashier-permissions-container');
    const checkboxes = document.querySelectorAll('.edit-cashier-permission-cb');
    
    const isAdmin = isActiveCashierAdmin();
    
    if (modal && input) {
        input.value = cashier.name;
        const usernameInput = document.getElementById('edit-cashier-username-input');
        if (usernameInput) usernameInput.value = cashier.username;
        const passInput = document.getElementById('edit-cashier-password-input');
        if (passInput) passInput.value = '';
        
        if (roleSelect) {
            roleSelect.value = cashier.role || 'cashier';
            roleSelect.disabled = !isAdmin;
        }
        
        if (pContainer) {
            pContainer.style.display = (cashier.role === 'admin') ? 'none' : 'block';
        }
        
        checkboxes.forEach(cb => {
            cb.checked = !!(cashier.permissions && cashier.permissions.includes(cb.value));
            cb.disabled = !isAdmin;
        });
        
        modal.classList.add('active');
        setTimeout(() => input.focus(), 100);
    }
};

window.deleteCashier = (index) => {
    if (!isActiveCashierAdmin()) {
        utils.showToast("Bu işlem için yönetici yetkisi gerekiyor.", "warning");
        return;
    }
    const cashier = cashiers[index];
    if (!cashier) return;
    
    utils.showCustomConfirm(
        "Kullanıcı Sil",
        `"${cashier.name || cashier.username}" kullanıcısını silmek istediğinize emin misiniz?`,
        async () => {
            await ipcRenderer.invoke('delete-user', cashier.id);
            await loadCashiers();
            utils.showToast("Kullanıcı silindi.");
        }
    );
};

function setupSupplierFeatures() {
    const tabBtns = document.querySelectorAll('#invoices-view .tab-btn');
    const tabContents = document.querySelectorAll('#invoices-view .tab-content-item');

    tabBtns.forEach(btn => {
        btn.onclick = () => {
            tabBtns.forEach(b => {
                b.classList.remove('active');
                b.style.background = 'var(--surface-light)';
                b.style.color = 'var(--text-muted)';
            });
            btn.classList.add('active');
            btn.style.background = 'var(--primary-color)';
            btn.style.color = 'var(--bg-color)';

            const target = btn.dataset.tab;
            tabContents.forEach(content => {
                if (content.id === target + '-content') {
                    content.style.display = 'flex';
                } else {
                    content.style.display = 'none';
                }
            });

            if (target === 'invoices-tab') {
                window.renderInvoicesList();
            } else if (target === 'suppliers-tab') {
                window.renderSuppliersList();
            }
        };
    });

    const supplierSearchInput = document.getElementById('supplier-search-input');
    const clearSupplierBtn = document.getElementById('clear-supplier-search');

    if (supplierSearchInput) {
        supplierSearchInput.addEventListener('input', (e) => {
            const val = e.target.value;
            if (clearSupplierBtn) clearSupplierBtn.style.display = val ? 'block' : 'none';
            window.renderSuppliersList();
        });
    }

    if (clearSupplierBtn && supplierSearchInput) {
        clearSupplierBtn.onclick = () => {
            supplierSearchInput.value = '';
            clearSupplierBtn.style.display = 'none';
            window.renderSuppliersList();
            supplierSearchInput.focus();
        };
    }

    const addSupplierBtn = document.getElementById('add-supplier-btn');
    if (addSupplierBtn) {
        addSupplierBtn.onclick = () => window.openSupplierModal();
    }

    const supplierForm = document.getElementById('supplier-form');
    if (supplierForm) {
        supplierForm.onsubmit = async (e) => {
            e.preventDefault();
            const id = document.getElementById('supplier-id').value;
            const name = document.getElementById('supplier-name').value.trim();
            const contact = document.getElementById('supplier-contact').value.trim();
            const phone = document.getElementById('supplier-phone').value.trim();
            const address = document.getElementById('supplier-address').value.trim();

            if (!name) return;

            const supplierObj = {
                id: id || undefined,
                name,
                contact,
                phone,
                address
            };

            const success = await ipcRenderer.invoke('save-supplier', supplierObj);
            if (success) {
                document.getElementById('supplier-modal').classList.remove('active');
                utils.showToast("Toptancı başarıyla kaydedildi.");
                await reloadData();
            } else {
                utils.showToast("Toptancı kaydedilirken hata oluştu!", "error");
            }
        };
    }

    const supplierPaymentForm = document.getElementById('supplier-payment-form');
    if (supplierPaymentForm) {
        supplierPaymentForm.onsubmit = async (e) => {
            e.preventDefault();
            const supplierId = document.getElementById('supplier-payment-id').value;
            const amount = parseFloat(document.getElementById('sp-amount').value) || 0;
            const description = document.getElementById('sp-description').value.trim();
            const type = document.getElementById('sp-type').value;

            if (amount <= 0 || !supplierId) return;

            const transactionObj = {
                supplierId: supplierId,
                type: 'odeme',
                amount: amount,
                description: description || `Cari Borç Ödemesi (${type})`,
                paymentMethod: type
            };

            const success = await ipcRenderer.invoke('add-supplier-transaction', transactionObj);
            if (success) {
                document.getElementById('supplier-payment-modal').classList.remove('active');
                utils.showToast("Ödeme işlemi başarıyla kaydedildi.");
                await reloadData();
            } else {
                utils.showToast("Ödeme kaydedilirken hata oluştu!", "error");
            }
        };
    }

    const printSuppStatementBtn = document.getElementById('btn-print-supplier-statement');
    if (printSuppStatementBtn) {
        printSuppStatementBtn.onclick = () => {
            const modal = document.getElementById('supplier-history-modal');
            const supplierId = modal.dataset.supplierId;
            if (supplierId) {
                window.printSupplierStatement(supplierId);
            }
        };
    }

    const invSupplierInput = document.getElementById('inv-supplier');
    const invSupplierIdInput = document.getElementById('inv-supplier-id');
    const autocompleteDiv = document.getElementById('invoice-supplier-autocomplete');

    if (invSupplierInput && autocompleteDiv) {
        invSupplierInput.addEventListener('input', async (e) => {
            const val = e.target.value.toLocaleLowerCase('tr').trim();
            invSupplierIdInput.value = '';

            if (!val) {
                autocompleteDiv.innerHTML = '';
                autocompleteDiv.style.display = 'none';
                return;
            }

            dbSuppliers = await ipcRenderer.invoke('get-suppliers') || [];
            const matched = dbSuppliers.filter(s => s.name.toLocaleLowerCase('tr').includes(val));

            if (matched.length === 0) {
                autocompleteDiv.innerHTML = '<div style="padding:10px; color:var(--text-muted); font-size:12px; text-align:center;">Kayıtlı toptancı bulunamadı. Yeni cari isim olarak faturaya eklenecektir.</div>';
            } else {
                autocompleteDiv.innerHTML = matched.map(s => `
                    <div class="veresiye-autocomplete-item supplier-select-item" data-id="${s.id}" data-name="${s.name}">
                        <div style="font-weight:700;">${s.name}</div>
                        <div style="font-size:11px; opacity:0.8;">Bakiye: ${(s.balance || 0).toFixed(2)} ₺ | Telefon: ${s.phone || '—'}</div>
                    </div>
                `).join('');
            }
            autocompleteDiv.style.display = 'block';
        });

        autocompleteDiv.addEventListener('click', (e) => {
            const item = e.target.closest('.supplier-select-item');
            if (item) {
                invSupplierInput.value = item.dataset.name;
                invSupplierIdInput.value = item.dataset.id;
                autocompleteDiv.style.display = 'none';
                autocompleteDiv.innerHTML = '';
            }
        });

        document.addEventListener('click', (e) => {
            if (!e.target.closest('#inv-supplier') && !e.target.closest('#invoice-supplier-autocomplete')) {
                autocompleteDiv.style.display = 'none';
            }
        });
    }
}

// --- MOBİL SENKRONİZASYON VE CANLI BAĞLANTI DURUMU ---
ipcRenderer.on('sync-server-info', (event, { addresses, port }) => {
    const addrEl = document.getElementById('sync-server-address');
    const qrBox = document.getElementById('sync-qr-box');
    const qrCodeEl = document.getElementById('sync-qr-code');

    if (!addresses || addresses.length === 0) {
        if (addrEl) addrEl.innerHTML = '<span style="color: var(--danger);">Wi-Fi Bağlantısı Bulunamadı</span>';
        if (qrBox) qrBox.style.display = 'none';
    } else {
        const fullUrl = `http://${addresses[0]}:${port}`;
        if (addrEl) addrEl.textContent = `${addresses.join(', ')}:${port}`;
        if (qrBox && qrCodeEl && window.QRCodeHelper) {
            qrBox.style.display = 'flex';
            window.QRCodeHelper.render(qrCodeEl, fullUrl, 80);
        }
    }
});

ipcRenderer.on('mobile-clients-count', (event, { count }) => {
    const dot = document.getElementById('pc-mobile-status-dot');
    const text = document.getElementById('pc-mobile-status-text');
    if (!dot || !text) return;

    if (count > 0) {
        dot.style.background = '#10b981';
        dot.style.boxShadow = '0 0 8px rgba(16, 185, 129, 0.6)';
        text.textContent = `Mobil: ${count} Cihaz Bağlı`;
        text.style.color = '#10b981';
    } else {
        dot.style.background = '#f59e0b';
        dot.style.boxShadow = 'none';
        text.textContent = 'Mobil: İstemci Bekleniyor';
        text.style.color = 'var(--text-main)';
    }
});

function setupMobileSyncListeners() {
    const retryBtn = document.getElementById('btn-retry-sync-ip');
    if (retryBtn) {
        retryBtn.onclick = () => {
            const addrEl = document.getElementById('sync-server-address');
            if (addrEl) addrEl.textContent = 'Ağ taranıyor...';
            ipcRenderer.send('get-sync-server-info');
            if (window.utils && window.utils.showToast) {
                window.utils.showToast("Ağ ve IP adresi yeniden taranıyor...", "info");
            }
        };
    }
    const refreshDevsBtn = document.getElementById('btn-refresh-mobile-devices');
    if (refreshDevsBtn) {
        refreshDevsBtn.onclick = () => {
            ipcRenderer.send('get-mobile-devices');
            if (window.utils && window.utils.showToast) {
                window.utils.showToast("Cihaz listesi yenilendi.");
            }
        };
    }
    ipcRenderer.send('get-mobile-clients-count');
    ipcRenderer.send('get-sync-server-info');
    ipcRenderer.send('get-mobile-devices');
}

// Mobil Cihazlar Listesini Render Et
function renderMobileDevicesList(devices) {
    const tbody = document.getElementById('mobile-devices-list-tbody');
    const countEl = document.getElementById('mobile-devices-count');
    if (!tbody) return;

    if (!devices || devices.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="5" style="text-align: center; padding: 20px; color: var(--text-muted);">
                    Henüz kayıtlı mobil cihaz bulunmuyor.
                </td>
            </tr>
        `;
        if (countEl) countEl.textContent = '0';
        return;
    }

    if (countEl) countEl.textContent = devices.length.toString();

    tbody.innerHTML = devices.map(dev => {
        const isOnline = dev.status === 'online' && !dev.blocked;
        const statusBadge = dev.blocked 
            ? `<span style="background: rgba(239, 68, 68, 0.15); color: var(--danger); padding: 3px 8px; border-radius: 12px; font-weight: 600; font-size: 11px;">🚫 Engelli</span>`
            : isOnline 
                ? `<span style="background: rgba(16, 185, 129, 0.15); color: #10b981; padding: 3px 8px; border-radius: 12px; font-weight: 600; font-size: 11px;">🟢 Çevrimiçi</span>`
                : `<span style="background: rgba(148, 163, 184, 0.15); color: var(--text-muted); padding: 3px 8px; border-radius: 12px; font-weight: 500; font-size: 11px;">🔴 Çevrimdışı</span>`;

        const lastSeenStr = dev.lastSeen ? new Date(dev.lastSeen).toLocaleString('tr-TR') : '—';

        return `
            <tr style="border-bottom: 1px solid var(--border-style);">
                <td style="padding: 10px 12px; font-weight: 600; color: var(--text-main);">
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <span class="material-symbols-rounded" style="font-size: 18px; color: var(--accent-color);">smartphone</span>
                        <span>${dev.name || 'İsimsiz Cihaz'}</span>
                    </div>
                </td>
                <td style="padding: 10px 12px; font-family: monospace; color: var(--text-muted); font-size: 11px;">
                    ${dev.deviceId} <br><span style="color:var(--text-main); font-weight:600;">${dev.ip || ''}</span>
                </td>
                <td style="padding: 10px 12px;">${statusBadge}</td>
                <td style="padding: 10px 12px; color: var(--text-muted); font-size: 11px;">${lastSeenStr}</td>
                <td style="padding: 10px 12px; text-align: right;">
                    <div style="display: flex; justify-content: flex-end; gap: 4px;">
                        <button onclick="window.renameMobileDevice('${dev.deviceId}', '${(dev.name || '').replace(/'/g, "\\'")}')" class="btn-icon" title="İsim Değiştir" style="background: rgba(99, 102, 241, 0.1); color: var(--accent-color); padding: 4px 8px; border-radius: 6px; border: none; cursor: pointer; font-size: 11px; display: flex; align-items: center; gap: 2px;">
                            <span class="material-symbols-rounded" style="font-size: 14px;">edit</span> İsim
                        </button>
                        ${isOnline ? `
                        <button onclick="window.disconnectMobileDevice('${dev.deviceId}')" class="btn-icon" title="Bağlantıyı Kes" style="background: rgba(245, 158, 11, 0.15); color: #f59e0b; padding: 4px 8px; border-radius: 6px; border: none; cursor: pointer; font-size: 11px; display: flex; align-items: center; gap: 2px;">
                            <span class="material-symbols-rounded" style="font-size: 14px;">link_off</span> Kes
                        </button>
                        ` : ''}
                        <button onclick="window.toggleBlockMobileDevice('${dev.deviceId}', ${dev.blocked})" class="btn-icon" title="${dev.blocked ? 'Engeli Kaldır' : 'Engelle'}" style="background: ${dev.blocked ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)'}; color: ${dev.blocked ? '#10b981' : 'var(--danger)'}; padding: 4px 8px; border-radius: 6px; border: none; cursor: pointer; font-size: 11px; display: flex; align-items: center; gap: 2px;">
                            <span class="material-symbols-rounded" style="font-size: 14px;">${dev.blocked ? 'check_circle' : 'block'}</span> ${dev.blocked ? 'Engeli Kaldır' : 'Engelle'}
                        </button>
                        <button onclick="window.deleteMobileDevice('${dev.deviceId}')" class="btn-icon" title="Cihazı Sil" style="background: rgba(239, 68, 68, 0.1); color: var(--danger); width: 26px; height: 26px; border-radius: 6px; border: none; cursor: pointer; display: flex; align-items: center; justify-content: center;">
                            <span class="material-symbols-rounded" style="font-size: 14px;">delete</span>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

ipcRenderer.on('mobile-devices-list', (event, { devices }) => {
    renderMobileDevicesList(devices);
});

window.renameMobileDevice = (deviceId, currentName) => {
    if (utils && utils.showCustomPrompt) {
        utils.showCustomPrompt(
            "Cihaz Adı Değiştir",
            "Bu cihaz için kasanızda görünecek özel bir isim girin:",
            currentName || "",
            (newName) => {
                if (newName && newName.trim()) {
                    ipcRenderer.send('rename-mobile-device', { deviceId, name: newName.trim() });
                    if (utils.showToast) utils.showToast("Cihaz ismi güncellendi.");
                }
            }
        );
    }
};

window.disconnectMobileDevice = (deviceId) => {
    if (utils && utils.showCustomConfirm) {
        utils.showCustomConfirm(
            "Bağlantıyı Kes",
            "Bu cihazın anlık bağlantısını kesmek istediğinize emin misiniz?",
            () => {
                ipcRenderer.send('disconnect-mobile-device', { deviceId });
                if (utils.showToast) utils.showToast("Cihazın bağlantısı kesildi.", "info");
            },
            "Evet, Kes",
            "İptal",
            true
        );
    } else {
        ipcRenderer.send('disconnect-mobile-device', { deviceId });
    }
};

window.toggleBlockMobileDevice = (deviceId, currentlyBlocked) => {
    const actionText = currentlyBlocked ? "engeli kaldırmak" : "engellemek";
    if (utils && utils.showCustomConfirm) {
        utils.showCustomConfirm(
            currentlyBlocked ? "Engeli Kaldır" : "Cihazı Engelle",
            `Bu cihazı ${actionText} istediğinize emin misiniz?`,
            () => {
                ipcRenderer.send('toggle-block-mobile-device', { deviceId });
                if (utils.showToast) {
                    utils.showToast(currentlyBlocked ? "Cihaz engeli kaldırıldı." : "Cihaz engellendi.", currentlyBlocked ? "success" : "warning");
                }
            },
            currentlyBlocked ? "Engeli Kaldır" : "Engelle",
            "İptal",
            !currentlyBlocked
        );
    } else {
        ipcRenderer.send('toggle-block-mobile-device', { deviceId });
    }
};

window.deleteMobileDevice = (deviceId) => {
    if (utils && utils.showCustomConfirm) {
        utils.showCustomConfirm(
            "Cihazı Sil",
            "Bu cihazı kayıtlardan silmek istediğinize emin misiniz?",
            () => {
                ipcRenderer.send('delete-mobile-device', { deviceId });
                if (utils.showToast) utils.showToast("Cihaz kaydı silindi.");
            },
            "Evet, Sil",
            "İptal",
            true
        );
    } else {
        ipcRenderer.send('delete-mobile-device', { deviceId });
    }
};

// ---------------------------------------------------------
// ENVANTER SAYIM MODU İŞLEMLERİ
// ---------------------------------------------------------
function setupInventoryCount() {
    const btnOpen = document.getElementById('inventory-count-btn');
    const modal = document.getElementById('inventory-count-modal');
    const btnClose = document.getElementById('close-inventory-count-modal');
    const barcodeInput = document.getElementById('inventory-count-barcode');
    const btnSearch = document.getElementById('inventory-count-search-btn');
    const productInfo = document.getElementById('inventory-count-product-info');
    const inputArea = document.getElementById('inventory-count-input-area');
    const newStockInput = document.getElementById('inventory-count-new-stock');
    const btnSave = document.getElementById('inventory-count-save-btn');
    
    let currentCountProduct = null;

    if (!btnOpen || !modal) return;

    btnOpen.addEventListener('click', () => {
        modal.classList.add('active');
        resetCountModal();
        setTimeout(() => barcodeInput.focus(), 100);
    });

    btnClose.addEventListener('click', () => {
        modal.classList.remove('active');
    });

    function resetCountModal() {
        barcodeInput.value = '';
        currentCountProduct = null;
        productInfo.style.display = 'none';
        inputArea.style.display = 'none';
        btnSave.style.display = 'none';
        newStockInput.value = '';
    }

    async function searchProduct() {
        const barcode = barcodeInput.value.trim();
        if (!barcode) return;
        
        try {
            const products = await ipcRenderer.invoke('get-products') || [];
            const product = products.find(p => p.barcode === barcode);
            
            if (product) {
                currentCountProduct = product;
                document.getElementById('count-product-name').textContent = product.name;
                document.getElementById('count-product-barcode').textContent = product.barcode;
                document.getElementById('count-product-current-stock').textContent = (product.stock || 0) + ' ' + (product.unit || 'adet');
                
                productInfo.style.display = 'block';
                inputArea.style.display = 'block';
                btnSave.style.display = 'block';
                
                newStockInput.value = product.stock || 0;
                setTimeout(() => {
                    newStockInput.focus();
                    newStockInput.select();
                }, 50);
            } else {
                if (typeof utils !== 'undefined' && utils.showToast) {
                    utils.showToast('Ürün bulunamadı!', 'error');
                }
                resetCountModal();
                barcodeInput.focus();
            }
        } catch(err) {
            if (typeof utils !== 'undefined' && utils.showToast) {
                utils.showToast('Arama sırasında bir hata oluştu.', 'error');
            }
            console.error(err);
        }
    }

    if(btnSearch) btnSearch.addEventListener('click', searchProduct);
    if(barcodeInput) barcodeInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') searchProduct();
    });

    async function saveNewStock() {
        if (!currentCountProduct) return;
        const newStock = parseFloat(newStockInput.value);
        if (isNaN(newStock) || newStock < 0) {
            if (typeof utils !== 'undefined' && utils.showToast) utils.showToast('Geçerli bir stok miktarı girin.', 'error');
            return;
        }

        const updatedProduct = { ...currentCountProduct, stock: newStock };
        try {
            // update-product yerine save-product çağrılıyor
            const success = await ipcRenderer.invoke('save-product', updatedProduct, currentCountProduct.barcode);
            if (success) {
                if (typeof utils !== 'undefined' && utils.showToast) utils.showToast('Stok başarıyla güncellendi.', 'success');
                if (window.renderInventory) window.renderInventory();
                resetCountModal();
                barcodeInput.focus();
            } else {
                if (typeof utils !== 'undefined' && utils.showToast) utils.showToast('Stok güncellenirken hata oluştu.', 'error');
            }
        } catch(err) {
            if (typeof utils !== 'undefined' && utils.showToast) utils.showToast('Kayıt sırasında bir hata oluştu.', 'error');
            console.error(err);
        }
    }

    if(btnSave) btnSave.addEventListener('click', saveNewStock);
    if(newStockInput) newStockInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') saveNewStock();
    });
}

// --- SİSTEM SIFIRLAMA MANTIĞI (MATH CAPTCHA & ÇİFT UYARI) ---
let currentMathResult = 0;

function generateResetMathQuestion() {
    const num1 = Math.floor(Math.random() * 15) + 5;
    const num2 = Math.floor(Math.random() * 15) + 5;
    currentMathResult = num1 + num2;
    
    const questionEl = document.getElementById('reset-math-question');
    const answerInput = document.getElementById('reset-math-answer');
    const errorEl = document.getElementById('reset-math-error');
    
    if (questionEl) questionEl.textContent = `${num1} + ${num2} = ?`;
    if (answerInput) answerInput.value = '';
    if (errorEl) errorEl.style.display = 'none';
}

function initSystemResetFeature() {
    const resetBtn = document.getElementById('btn-reset-system');
    const resetModal = document.getElementById('reset-system-modal');
    const submitMathBtn = document.getElementById('btn-submit-math-reset');
    const answerInput = document.getElementById('reset-math-answer');
    const errorEl = document.getElementById('reset-math-error');

    if (resetBtn && resetModal) {
        resetBtn.onclick = () => {
            generateResetMathQuestion();
            resetModal.classList.add('active');
            setTimeout(() => {
                if (answerInput) answerInput.focus();
            }, 200);
        };
    }

    const processResetVerification = async () => {
        if (!answerInput) return;
        const userVal = parseInt(answerInput.value, 10);
        
        if (isNaN(userVal) || userVal !== currentMathResult) {
            if (errorEl) errorEl.style.display = 'block';
            if (typeof utils !== 'undefined' && utils.showToast) {
                utils.showToast("Hatalı matematik cevabı! Lütfen tekrar deneyin.", "error");
            }
            generateResetMathQuestion();
            if (answerInput) answerInput.focus();
            return;
        }

        if (resetModal) resetModal.classList.remove('active');

        try {
            const success = await ipcRenderer.invoke('reset-system-data');
            if (success) {
                if (typeof utils !== 'undefined' && utils.showToast) {
                    utils.showToast("Tüm sistem verileri başarıyla sıfırlandı.", "success");
                }
                await reloadData();
            } else {
                if (typeof utils !== 'undefined' && utils.showToast) {
                    utils.showToast("Sıfırlama sırasında bir hata oluştu!", "error");
                }
            }
        } catch (err) {
            console.error("System reset error:", err);
            if (typeof utils !== 'undefined' && utils.showToast) {
                utils.showToast("Sıfırlama sırasında bir sistem hatası oluştu!", "error");
            }
        }
    };

    if (submitMathBtn) {
        submitMathBtn.onclick = processResetVerification;
    }

    if (answerInput) {
        answerInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                processResetVerification();
            }
        });
    }
}

let dbCustomers = [];
let currentCustomerFilters = { query: '' };
let dbSuppliers = [];
let currentSupplierFilters = { query: '' };

window.renderCustomersList = async () => {
    try {
        dbCustomers = await ipcRenderer.invoke('get-customers') || [];
        const query = (document.getElementById('customer-search-input')?.value || '').toLocaleLowerCase('tr').trim();
        
        const filtered = dbCustomers.filter(c => 
            c.name.toLocaleLowerCase('tr').includes(query) || 
            (c.phone && c.phone.includes(query))
        );

        // Cari Özet Hesaplamaları
        const totalCustomers = dbCustomers.length;
        const totalReceivablesSum = dbCustomers.reduce((sum, c) => sum + (c.balance || 0), 0);
        const limitedCustomers = dbCustomers.filter(c => c.limit > 0).length;

        const totalCustEl = document.getElementById('total-customers-count');
        const totalRecEl = document.getElementById('total-receivables');
        const limCustEl = document.getElementById('limited-customers-count');

        if (totalCustEl) totalCustEl.textContent = `${totalCustomers} Müşteri`;
        if (totalRecEl) totalRecEl.textContent = `${totalReceivablesSum.toFixed(2)} ₺`;
        if (limCustEl) limCustEl.textContent = limitedCustomers;

        const list = document.getElementById('customers-list');
        if (list) {
            if (filtered.length === 0) {
                list.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:16px; color:var(--text-muted);">Müşteri bulunamadı.</td></tr>';
            } else {
                list.innerHTML = filtered.map((cust, idx) => {
                    const balance = cust.balance || 0;
                    const limit = cust.limit || 0;
                    const balanceClass = balance > 0 ? 'bakiye-danger' : 'bakiye-success';
                    return `
                        <tr>
                            <td style="text-align: center; font-weight:600; font-size:12px;">${idx + 1}</td>
                            <td style="font-weight:700; color:var(--text-main); font-size:13px;">${cust.name}</td>
                            <td style="font-size:12px; color:var(--text-muted); font-weight:500;">${cust.phone || '—'}</td>
                            <td style="font-size:12px; color:var(--text-muted); font-weight:500; max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${cust.address || ''}">${cust.address || '—'}</td>
                            <td class="${balanceClass}" style="font-size:13px;">${balance.toFixed(2)} ₺</td>
                            <td style="font-size:12px; color:var(--text-main); font-weight:600;">${limit > 0 ? `${limit.toFixed(2)} ₺` : 'Limitsiz'}</td>
                            <td style="text-align: center;">
                                <div style="display:flex; justify-content:center; gap:6px;">
                                    <button onclick="window.openPaymentModal('${cust.id}')" class="btn-icon" title="Tahsilat Yap" style="background:rgba(16, 185, 129, 0.1); color:var(--primary-color); width:28px; height:28px; border-radius:6px; border:none; cursor:pointer; display:flex; align-items:center; justify-content:center;">
                                        <span class="material-symbols-rounded" style="font-size:16px;">price_check</span>
                                    </button>
                                    <button onclick="window.openShoppingHistoryModal('${cust.id}')" class="btn-icon" title="Alışveriş (Ürün) Geçmişi" style="background:rgba(14, 165, 233, 0.1); color:#0ea5e9; width:28px; height:28px; border-radius:6px; border:none; cursor:pointer; display:flex; align-items:center; justify-content:center;">
                                        <span class="material-symbols-rounded" style="font-size:16px;">shopping_bag</span>
                                    </button>
                                    <button onclick="window.openHistoryModal('${cust.id}')" class="btn-icon" title="Cari Ekstre / Geçmiş" style="background:rgba(99, 102, 241, 0.1); color:var(--accent-color); width:28px; height:28px; border-radius:6px; border:none; cursor:pointer; display:flex; align-items:center; justify-content:center;">
                                        <span class="material-symbols-rounded" style="font-size:16px;">receipt_long</span>
                                    </button>
                                    <button onclick="window.openCustomerModal('${cust.id}')" class="btn-icon" title="Düzenle" style="background:rgba(245, 158, 11, 0.1); color:#f59e0b; width:28px; height:28px; border-radius:6px; border:none; cursor:pointer; display:flex; align-items:center; justify-content:center;">
                                        <span class="material-symbols-rounded" style="font-size:16px;">edit</span>
                                    </button>
                                    <button onclick="window.deleteCustomer('${cust.id}')" class="btn-icon" title="Müşteriyi Sil" style="background:rgba(239, 68, 68, 0.1); color:var(--danger); width:28px; height:28px; border-radius:6px; border:none; cursor:pointer; display:flex; align-items:center; justify-content:center;">
                                        <span class="material-symbols-rounded" style="font-size:16px;">delete</span>
                                    </button>
                                </div>
                            </td>
                        </tr>
                    `;
                }).join('');
            }
        }
    } catch (e) {
        console.error("Customers list render error:", e);
    }
};

window.openCustomerModal = (customerId = '') => {
    const modal = document.getElementById('customer-modal');
    if (!modal) return;
    
    const titleEl = document.getElementById('customer-modal-title');
    const form = document.getElementById('customer-form');
    
    if (form) form.reset();
    document.getElementById('c-id').value = '';

    if (customerId) {
        titleEl.textContent = "Müşteri Bilgilerini Düzenle";
        const initialDebtGroup = document.getElementById('c-initial-debt-group');
        if (initialDebtGroup) initialDebtGroup.style.display = 'none';
        
        const customer = dbCustomers.find(c => c.id === customerId);
        if (customer) {
            document.getElementById('c-id').value = customer.id;
            document.getElementById('c-name').value = customer.name;
            document.getElementById('c-phone').value = customer.phone || '';
            document.getElementById('c-email').value = customer.email || '';
            document.getElementById('c-limit').value = customer.limit || '';
            document.getElementById('c-address').value = customer.address || '';
        }
    } else {
        titleEl.textContent = "Yeni Müşteri Ekle";
        const initialDebtGroup = document.getElementById('c-initial-debt-group');
        if (initialDebtGroup) initialDebtGroup.style.display = 'block';
        const initialDebtInput = document.getElementById('c-initial-debt');
        if (initialDebtInput) initialDebtInput.value = '';
    }

    modal.classList.add('active');
};

window.deleteCustomer = async (id) => {
    const customer = dbCustomers.find(c => c.id === id);
    if (!customer) return;
    
    if (!isActiveCashierAdmin()) {
        utils.showToast("Müşteri silmek için yönetici yetkisi gerekiyor.", "warning");
        return;
    }

    utils.showCustomConfirm(
        "Müşteri Hesabını Sil",
        `"${customer.name}" isimli müşteriyi silmek istediğinize emin misiniz? Cari hareketleri de silinecektir.`,
        async () => {
            const success = await ipcRenderer.invoke('delete-customer', id);
            if (success) {
                utils.showToast("Müşteri hesabı silindi.");
                await reloadData();
                if (document.getElementById('customers-view').classList.contains('active')) {
                    window.renderCustomersList();
                }
            }
        }
    );
};

window.openPaymentModal = (customerId) => {
    const modal = document.getElementById('customer-payment-modal');
    if (!modal) return;

    const customer = dbCustomers.find(c => c.id === customerId);
    if (!customer) return;

    document.getElementById('cp-customer-id').value = customer.id;
    document.getElementById('cp-customer-name').textContent = customer.name;
    document.getElementById('cp-current-balance').textContent = `${(customer.balance || 0).toFixed(2)} ₺`;
    document.getElementById('cp-amount').value = '';
    document.getElementById('cp-description').value = '';

    const btnCash = document.getElementById('btn-cp-cash');
    const btnPos = document.getElementById('btn-cp-pos');
    if (btnCash && btnPos) {
        btnCash.click(); // Reset to cash default
    }

    modal.classList.add('active');
    setTimeout(() => document.getElementById('cp-amount').focus(), 150);
};

window.openHistoryModal = async (customerId) => {
    const modal = document.getElementById('customer-history-modal');
    if (!modal) return;

    const customer = dbCustomers.find(c => c.id === customerId);
    if (!customer) return;

    modal.dataset.customerId = customerId;
    document.getElementById('ch-name').textContent = customer.name;
    document.getElementById('ch-phone').textContent = `Telefon: ${customer.phone || 'Yok'}`;
    document.getElementById('ch-balance').textContent = `${(customer.balance || 0).toFixed(2)} ₺`;

    const list = document.getElementById('ch-transactions-list');
    if (list) {
        list.innerHTML = '<tr><td colspan="4" style="text-align:center; padding:16px;">Yükleniyor...</td></tr>';
        
        try {
            const transactions = await ipcRenderer.invoke('get-customer-transactions', customerId) || [];
            
            if (transactions.length === 0) {
                list.innerHTML = '<tr><td colspan="4" style="text-align:center; padding:16px; color:var(--text-muted);">Henüz hareket bulunmuyor.</td></tr>';
            } else {
                const sorted = [...transactions].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
                list.innerHTML = sorted.map(t => {
                    const dateStr = new Date(t.timestamp).toLocaleString('tr-TR');
                    const isDebt = t.type === 'borc';
                    const typeBadge = isDebt 
                        ? `<span class="badge" style="background:rgba(239, 68, 68, 0.15); color:var(--danger); border: 1px solid rgba(239, 68, 68, 0.25); font-size:11px; padding:2px 6px;">Borç</span>`
                        : `<span class="badge" style="background:rgba(16, 185, 129, 0.15); color:var(--primary-color); border: 1px solid rgba(16, 185, 129, 0.25); font-size:11px; padding:2px 6px;">Ödeme</span>`;
                    return `
                        <tr>
                            <td style="font-size:12px;">${dateStr}</td>
                            <td>${typeBadge}</td>
                            <td style="font-size:12px; color:var(--text-muted); font-weight:500;">${t.description || '—'}</td>
                            <td style="text-align:right; font-weight:700; color:${isDebt ? 'var(--danger)' : 'var(--primary-color)'}; font-size:13px;">${t.amount.toFixed(2)} ₺</td>
                        </tr>
                    `;
                }).join('');
            }
        } catch(err) {
            console.error("Transactions loading error:", err);
            list.innerHTML = '<tr><td colspan="4" style="text-align:center; padding:16px; color:var(--danger);">Hareketler yüklenirken hata oluştu!</td></tr>';
        }
    }

    modal.classList.add('active');
};

window.openShoppingHistoryModal = async (customerId) => {
    const modal = document.getElementById('customer-shopping-modal');
    if (!modal) return;

    const customer = dbCustomers.find(c => c.id === customerId);
    if (!customer) return;

    document.getElementById('cs-name').textContent = customer.name;
    const list = document.getElementById('cs-sales-list');
    
    if (list) {
        list.innerHTML = '<div style="text-align:center; padding:20px; color:var(--text-muted);">Yükleniyor...</div>';
        
        try {
            // Get all sales
            const allSales = await ipcRenderer.invoke('get-sales') || [];
            
            // Filter sales for this customer (Veresiye (Customer Name))
            const customerSales = allSales.filter(s => 
                s.paymentMethod && s.paymentMethod.includes(`Veresiye (${customer.name})`)
            ).sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
            
            if (customerSales.length === 0) {
                list.innerHTML = '<div style="text-align:center; padding:20px; color:var(--text-muted);">Bu müşteriye ait alışveriş (ürün) geçmişi bulunamadı.</div>';
            } else {
                list.innerHTML = customerSales.map(sale => {
                    const dateStr = new Date(sale.timestamp).toLocaleString('tr-TR');
                    const itemsHtml = sale.items.map(item => `
                        <div style="display:flex; justify-content:space-between; padding:4px 0; border-bottom:1px solid var(--border-color); font-size:12px;">
                            <div style="flex:1;">${item.name} <span style="color:var(--text-muted); font-size:11px;">(${item.barcode || 'Barkodsuz'})</span></div>
                            <div style="width:80px; text-align:center;">${item.quantity} ${item.unit || 'Adet'}</div>
                            <div style="width:100px; text-align:right; font-weight:600;">${(item.price * item.quantity).toFixed(2)} ₺</div>
                        </div>
                    `).join('');
                    
                    return `
                        <div style="background:var(--bg-color); border:1px solid var(--border-color); border-radius:8px; margin-bottom:12px; overflow:hidden;">
                            <div style="background:var(--surface-light); padding:8px 12px; display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid var(--border-color);">
                                <div style="font-weight:600; font-size:13px; color:var(--text-main);"><span class="material-symbols-rounded" style="font-size:14px; vertical-align:middle; margin-right:4px;">calendar_today</span>${dateStr}</div>
                                <div style="font-weight:700; font-size:14px; color:var(--primary-color);">Fiş Toplamı: ${sale.total_amount.toFixed(2)} ₺</div>
                            </div>
                            <div style="padding:8px 12px;">
                                <div style="display:flex; justify-content:space-between; padding-bottom:6px; margin-bottom:4px; border-bottom:2px solid var(--border-color); font-size:11px; font-weight:700; color:var(--text-muted);">
                                    <div style="flex:1;">Ürün Adı</div>
                                    <div style="width:80px; text-align:center;">Miktar</div>
                                    <div style="width:100px; text-align:right;">Tutar</div>
                                </div>
                                ${itemsHtml}
                            </div>
                        </div>
                    `;
                }).join('');
            }
        } catch(err) {
            console.error("Shopping history loading error:", err);
            list.innerHTML = '<div style="text-align:center; padding:20px; color:var(--danger);">Geçmiş yüklenirken bir hata oluştu!</div>';
        }
    }

    modal.classList.add('active');
};

window.printCustomerStatement = async (customerId) => {
    try {
        const customer = dbCustomers.find(c => c.id === customerId);
        if (!customer) return;

        const transactions = await ipcRenderer.invoke('get-customer-transactions', customerId) || [];
        const sorted = [...transactions].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

        const printPrinter = localStorage.getItem('printPrinter') || '';
        const printSize = localStorage.getItem('printSize') || '80mm';
        const printMarginLeft = localStorage.getItem('printMarginLeft') || '0';
        const printMarginRight = localStorage.getItem('printMarginRight') || '0';
        const printMarginTop = localStorage.getItem('printMarginTop') || '0';
        const printMarginBottom = localStorage.getItem('printMarginBottom') || '0';
        const printLineStyle = localStorage.getItem('printLineStyle') || 'dashed';
        const printFontFamily = localStorage.getItem('printFontFamily') || 'sans-serif';
        const printFontSizeScale = parseInt(localStorage.getItem('printFontSizeScale') || '100');

        const padLeft = parseInt(printMarginLeft) || 0;
        const padRight = parseInt(printMarginRight) || 0;
        const padTop = Math.max(0, parseInt(printMarginTop) || 0);
        const padBottom = Math.max(0, parseInt(printMarginBottom) || 0);

        const marginLeftCss = padLeft < 0 ? `margin-left: ${padLeft}px !important; padding-left: 0px !important;` : `padding-left: ${padLeft}px !important;`;
        const marginRightCss = padRight < 0 ? `margin-right: ${padRight}px !important; padding-right: 0px !important;` : `padding-right: ${padRight}px !important;`;

        let dividerCss = 'border-top: 2px dashed #000000; margin: 8px 0;';
        let tableHeaderBorder = 'border-bottom: 2px dashed #000000;';
        if (printLineStyle === 'none') {
            dividerCss = 'border-top: none; margin: 8px 0;';
            tableHeaderBorder = 'border-bottom: none;';
        } else if (printLineStyle === 'solid') {
            dividerCss = 'border-top: 2px solid #000000; margin: 8px 0;';
            tableHeaderBorder = 'border-bottom: 2px solid #000000;';
        } else if (printLineStyle === 'double') {
            dividerCss = 'border-top: 3px double #000000; margin: 8px 0;';
            tableHeaderBorder = 'border-bottom: 3px double #000000;';
        } else if (printLineStyle === 'dotted') {
            dividerCss = 'border-top: 2px dotted #000000; margin: 8px 0;';
            tableHeaderBorder = 'border-bottom: 2px dotted #000000;';
        }

        const fontFamilyCss = printFontFamily === 'monospace' ? 'Courier New, Courier, monospace' : 'Arial, Helvetica, sans-serif';
        const baseFontSize = (printSize === 'A4' ? 14 : 11) * (printFontSizeScale / 100);
        const titleFontSize = (printSize === 'A4' ? 18 : 13) * (printFontSizeScale / 100);

        const businessName = localStorage.getItem('businessName') || 'MARKET POS';
        const businessAddress = localStorage.getItem('businessAddress') || '';
        const printDate = new Date().toLocaleString('tr-TR');

        let html = `
        <!DOCTYPE html>
        <html lang="tr" style="color-scheme: light !important; background: #ffffff !important; color: #000000 !important;">
        <head>
            <meta charset="utf-8">
            <style>
                * {
                    color: #000000 !important;
                    background-color: transparent !important;
                    box-sizing: border-box;
                }
                html, body {
                    position: absolute !important;
                    top: 0 !important;
                    left: 0 !important;
                    background: #ffffff !important;
                    color: #000000 !important;
                    margin: 0 !important;
                    padding-top: ${padTop}px !important;
                    padding-bottom: ${padBottom}px !important;
                    ${marginLeftCss}
                    ${marginRightCss}
                    width: ${printSize === '58mm' ? '210px' : (printSize === 'A4' ? '100%' : '290px')} !important;
                    max-width: ${printSize === '58mm' ? '210px' : (printSize === 'A4' ? '100%' : '290px')} !important;
                    font-family: ${fontFamilyCss};
                    font-size: ${baseFontSize}px;
                    font-weight: bold !important;
                    line-height: 1.4;
                    box-sizing: border-box !important;
                }
                @page { size: ${printSize === 'A4' ? 'A4' : 'auto'}; margin: ${printSize === 'A4' ? '10mm' : '0'}; }
                .text-center { text-align: center; }
                .text-right { text-align: right; }
                .bold { font-weight: bold !important; }
                .divider { ${dividerCss} }
                .info-table, .items-table { width: 100%; border-collapse: collapse; }
                .info-table td { font-size: ${baseFontSize - 1}px; padding: 2px 0; font-weight: bold !important; }
                .items-table th { ${tableHeaderBorder} text-align: left; font-size: ${baseFontSize - 2}px; padding-bottom: 4px; font-weight: bold !important; }
                .items-table td { padding: 4px 0; vertical-align: top; font-size: ${baseFontSize - 1}px; font-weight: bold !important; }
            </style>
        </head>
        <body>
            <div class="text-center">
                <div style="font-size: ${titleFontSize}px; text-transform: uppercase;">${businessName}</div>
                ${businessAddress ? `<div style="font-size: ${baseFontSize - 2}px; margin-top: 1px; margin-bottom: 3px; word-break: break-word; line-height: 1.2;">${businessAddress}</div>` : ''}
                <div style="font-size: ${baseFontSize + 1}px; text-transform: uppercase; margin-bottom: 4px;">CARİ HESAP EKSTRESİ</div>
            </div>
            
            <div class="divider"></div>
            
            <table class="info-table">
                <tr><td class="bold">Müşteri:</td><td class="text-right">${customer.name}</td></tr>
                ${customer.phone ? `<tr><td class="bold">Telefon:</td><td class="text-right">${customer.phone}</td></tr>` : ''}
                <tr><td class="bold">Yazdırma Tarihi:</td><td class="text-right">${printDate}</td></tr>
            </table>
            
            <div class="divider"></div>
            
            <table class="items-table">
                <thead>
                    <tr>
                        <th style="width: 50%;">Tarih / Açıklama</th>
                        <th style="width: 20%; text-align: center;">Tür</th>
                        <th style="width: 30%; text-align: right;">Tutar</th>
                    </tr>
                </thead>
                <tbody>
        `;

        sorted.forEach(t => {
            const dateStr = new Date(t.timestamp).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
            const typeStr = t.type === 'borc' ? 'BORÇ' : 'ÖDEME';
            html += `
                <tr>
                    <td style="font-weight: bold !important;">
                        <div>${dateStr}</div>
                        ${t.description ? `<div style="font-size:${baseFontSize - 3}px; font-weight:normal;">${t.description}</div>` : ''}
                    </td>
                    <td style="text-align: center; vertical-align: middle;">${typeStr}</td>
                    <td style="text-align: right; font-weight: bold !important; vertical-align: middle;">${t.type === 'borc' ? '+' : '-'}${t.amount.toFixed(2)} ₺</td>
                </tr>
            `;
        });

        html += `
                </tbody>
            </table>
            
            <div class="divider"></div>

            <div style="display: flex; justify-content: space-between; font-size: ${baseFontSize + 2}px; font-weight: bold !important;">
                <span>TOPLAM BORÇ BAKİYESİ</span>
                <span>${(customer.balance || 0).toFixed(2)} ₺</span>
            </div>
            
            <div class="divider"></div>
            
            <div style="font-size: ${baseFontSize - 2}px; text-align: center; margin-top: 10px;">
                Teşekkür Ederiz.
            </div>
        </body>
        </html>
        `;

        utils.showToast("Ekstre yazdırılıyor...");
        await ipcRenderer.invoke('print-label-sheet', { html, silent: true, printerName: printPrinter, printSize: printSize });
    } catch(err) {
        console.error("Print statement error:", err);
        utils.showToast("Yazdırılırken bir hata oluştu.", "error");
    }
};

window.printCustomerPaymentReceipt = async (paymentData) => {
    try {
        const printPrinter = localStorage.getItem('printPrinter') || '';
        const printSize = localStorage.getItem('printSize') || '80mm';
        const printShowLogo = localStorage.getItem('printShowLogo') !== 'false';
        const printShowTitle = localStorage.getItem('printShowTitle') !== 'false';
        const printShowAddress = localStorage.getItem('printShowAddress') !== 'false';
        const printShowCashier = localStorage.getItem('printShowCashier') !== 'false';
        const printMarginLeft = localStorage.getItem('printMarginLeft') || '0';
        const printMarginRight = localStorage.getItem('printMarginRight') || '0';
        const printMarginTop = localStorage.getItem('printMarginTop') || '0';
        const printMarginBottom = localStorage.getItem('printMarginBottom') || '0';
        const printLineStyle = localStorage.getItem('printLineStyle') || 'dashed';
        const printFontFamily = localStorage.getItem('printFontFamily') || 'sans-serif';
        const printFontSizeScale = parseInt(localStorage.getItem('printFontSizeScale') || '100');

        const padLeft = parseInt(printMarginLeft) || 0;
        const padRight = parseInt(printMarginRight) || 0;
        const padTop = Math.max(0, parseInt(printMarginTop) || 0);
        const padBottom = Math.max(0, parseInt(printMarginBottom) || 0);

        const marginLeftCss = padLeft < 0 ? `margin-left: ${padLeft}px !important; padding-left: 0px !important;` : `padding-left: ${padLeft}px !important;`;
        const marginRightCss = padRight < 0 ? `margin-right: ${padRight}px !important; padding-right: 0px !important;` : `padding-right: ${padRight}px !important;`;

        let dividerCss = 'border-top: 2px dashed #000000; margin: 8px 0;';
        if (printLineStyle === 'none') dividerCss = 'border-top: none; margin: 8px 0;';
        else if (printLineStyle === 'solid') dividerCss = 'border-top: 2px solid #000000; margin: 8px 0;';
        else if (printLineStyle === 'double') dividerCss = 'border-top: 3px double #000000; margin: 8px 0;';
        else if (printLineStyle === 'dotted') dividerCss = 'border-top: 2px dotted #000000; margin: 8px 0;';

        const fontFamilyCss = printFontFamily === 'monospace' ? 'Courier New, Courier, monospace' : 'Arial, Helvetica, sans-serif';
        const baseFontSize = (printSize === 'A4' ? 14 : 11) * (printFontSizeScale / 100);
        const titleFontSize = (printSize === 'A4' ? 18 : 13) * (printFontSizeScale / 100);

        const businessName = localStorage.getItem('businessName') || 'MARKET POS';
        const businessAddress = localStorage.getItem('businessAddress') || '';
        const cashierName = localStorage.getItem('userName') || 'Kasiyer';
        const dateStr = paymentData.timestamp ? new Date(paymentData.timestamp).toLocaleString('tr-TR') : new Date().toLocaleString('tr-TR');

        let logoBase64 = null;
        try { logoBase64 = await ipcRenderer.invoke('get-business-logo'); } catch(e) {}

        let html = `
        <!DOCTYPE html>
        <html lang="tr" style="color-scheme: light !important; background: #ffffff !important; color: #000000 !important;">
        <head>
            <meta charset="utf-8">
            <style>
                * { color: #000000 !important; background-color: transparent !important; box-sizing: border-box; }
                html, body {
                    position: absolute !important;
                    top: 0 !important;
                    left: 0 !important;
                    background: #ffffff !important;
                    color: #000000 !important;
                    margin: 0 !important;
                    padding-top: ${padTop}px !important;
                    padding-bottom: ${padBottom}px !important;
                    ${marginLeftCss}
                    ${marginRightCss}
                    width: ${printSize === '58mm' ? '210px' : (printSize === 'A4' ? '100%' : '290px')} !important;
                    max-width: ${printSize === '58mm' ? '210px' : (printSize === 'A4' ? '100%' : '290px')} !important;
                    font-family: ${fontFamilyCss};
                    font-size: ${baseFontSize}px;
                    font-weight: bold !important;
                    line-height: 1.4;
                    box-sizing: border-box !important;
                }
                @page { size: ${printSize === '58mm' ? '58mm auto' : (printSize === 'A4' ? 'A4' : '80mm auto')}; margin: ${printSize === 'A4' ? '10mm' : '0'}; }
                .text-center { text-align: center; }
                .row { display: flex; justify-content: space-between; }
                .divider { ${dividerCss} }
            </style>
        </head>
        <body>
            <div class="text-center">
                ${printShowLogo && logoBase64 ? `<img src="${logoBase64}" style="max-width: 120px; max-height: 50px; margin-bottom: 4px;">` : ''}
                ${printShowTitle ? `<div style="font-size: ${titleFontSize}px; text-transform: uppercase;">${businessName}</div>` : ''}
                ${printShowAddress && businessAddress ? `<div style="font-size: ${baseFontSize - 2}px; word-break: break-word;">${businessAddress}</div>` : ''}
                <div style="font-size: ${baseFontSize + 1}px; text-transform: uppercase; margin-top: 4px;">TAHSİLAT MAKBUZU</div>
            </div>
            
            <div class="divider"></div>

            <div class="row"><span>Tarih:</span><span>${dateStr}</span></div>
            <div class="row"><span>Müşteri:</span><span>${paymentData.customerName || ''}</span></div>
            ${printShowCashier ? `<div class="row"><span>Tahsil Eden:</span><span>${cashierName}</span></div>` : ''}
            <div class="row"><span>Ödeme Türü:</span><span>${paymentData.paymentType || 'Nakit'}</span></div>
            ${paymentData.description ? `<div class="row"><span>Açıklama:</span><span>${paymentData.description}</span></div>` : ''}

            <div class="divider"></div>

            <div class="row"><span>Önceki Borç:</span><span>${(paymentData.oldBalance || 0).toFixed(2)} ₺</span></div>
            <div class="row" style="font-size: ${baseFontSize + 1}px;"><span>TAHSİL EDİLEN:</span><span>${(paymentData.amount || 0).toFixed(2)} ₺</span></div>
            
            <div class="divider"></div>
            
            <div class="row" style="font-size: ${baseFontSize + 2}px;"><span>KALAN BORÇ:</span><span>${(paymentData.newBalance || 0).toFixed(2)} ₺</span></div>

            <div class="divider"></div>

            <div class="text-center" style="font-size: ${baseFontSize - 1}px; margin-top: 6px;">
                Ödemeniz Alınmıştır.<br>Teşekkür Ederiz.
            </div>
        </body>
        </html>
        `;

        utils.showToast("Tahsilat Fişi Yazdırılıyor...");
        await ipcRenderer.invoke('print-label-sheet', { html, silent: true, printerName: printPrinter, printSize: printSize });
    } catch (err) {
        console.error("Payment receipt print error:", err);
        utils.showToast("Tahsilat fişi yazdırılırken hata oluştu.", "error");
    }
};

function setupCustomerFeatures() {
    const searchInput = document.getElementById('customer-search-input');
    const clearBtn = document.getElementById('clear-customer-search');
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            const val = e.target.value;
            if (clearBtn) clearBtn.style.display = val ? 'block' : 'none';
            window.renderCustomersList();
        });
    }
    if (clearBtn && searchInput) {
        clearBtn.onclick = () => {
            searchInput.value = '';
            clearBtn.style.display = 'none';
            window.renderCustomersList();
            searchInput.focus();
        };
    }

    const addCustBtn = document.getElementById('add-customer-btn');
    if (addCustBtn) {
        addCustBtn.onclick = () => window.openCustomerModal();
    }

    const btnQuickAdd = document.getElementById('btn-quick-add-customer');
    if (btnQuickAdd) {
        btnQuickAdd.onclick = () => window.openCustomerModal();
    }

    const form = document.getElementById('customer-form');
    if (form) {
        form.onsubmit = async (e) => {
            e.preventDefault();
            const id = document.getElementById('c-id').value;
            const name = document.getElementById('c-name').value.trim();
            const phone = document.getElementById('c-phone').value.trim();
            const email = document.getElementById('c-email').value.trim();
            const limitVal = document.getElementById('c-limit').value.trim();
            const initialDebtVal = document.getElementById('c-initial-debt') ? document.getElementById('c-initial-debt').value.trim() : '';
            const address = document.getElementById('c-address').value.trim();

            const limit = limitVal ? parseFloat(limitVal) || 0 : 0;
            const initialDebt = initialDebtVal ? parseFloat(initialDebtVal) || 0 : 0;

            const customerObj = { name, phone, email, limit, address };
            if (id) {
                customerObj.id = id;
            } else if (initialDebt > 0) {
                customerObj.initialDebt = initialDebt;
            }

            const success = await ipcRenderer.invoke('save-customer', customerObj);
            if (success) {
                document.getElementById('customer-modal').classList.remove('active');
                utils.showToast(id ? "Müşteri güncellendi." : "Müşteri eklendi.");
                await reloadData();
                if (document.getElementById('customers-view').classList.contains('active')) {
                    window.renderCustomersList();
                }
            }
        };
    }

    const paymentForm = document.getElementById('customer-payment-form');
    if (paymentForm) {
        paymentForm.onsubmit = async (e) => {
            e.preventDefault();
            const customerId = document.getElementById('cp-customer-id').value;
            const amountVal = document.getElementById('cp-amount').value;
            const desc = document.getElementById('cp-description').value.trim();
            
            const amount = parseFloat(amountVal) || 0;
            if (amount <= 0) {
                utils.showToast("Lütfen geçerli bir tutar girin!", "warning");
                return;
            }

            const isPos = document.getElementById('btn-cp-pos').classList.contains('active');
            const paymentType = isPos ? 'POS' : 'Nakit';

            let shouldPrint = false;
            if (e.submitter && e.submitter.id === 'btn-cp-submit-print') {
                shouldPrint = true;
            } else if (localStorage.getItem('printAutoPayment') !== 'false' && (!e.submitter || e.submitter.id !== 'btn-cp-submit-noprint')) {
                shouldPrint = true;
            }

            const customer = dbCustomers.find(c => c.id === customerId);
            const oldBalance = customer ? (customer.balance || 0) : 0;
            const newBalance = oldBalance - amount;

            const transactionObj = {
                customerId,
                type: 'odeme',
                amount,
                description: desc || `${paymentType} Tahsilat`
            };

            const success = await ipcRenderer.invoke('add-customer-transaction', transactionObj);
            if (success) {
                document.getElementById('customer-payment-modal').classList.remove('active');
                utils.showToast("Tahsilat işlemi kaydedildi.");

                if (shouldPrint && window.printCustomerPaymentReceipt) {
                    window.printCustomerPaymentReceipt({
                        customerName: customer ? customer.name : '',
                        amount: amount,
                        paymentType: paymentType,
                        oldBalance: oldBalance,
                        newBalance: newBalance,
                        description: desc,
                        timestamp: Date.now()
                    });
                }

                await reloadData();
                if (document.getElementById('customers-view').classList.contains('active')) {
                    window.renderCustomersList();
                }
            }
        };
    }

    const btnCpCash = document.getElementById('btn-cp-cash');
    const btnCpPos = document.getElementById('btn-cp-pos');
    if (btnCpCash && btnCpPos) {
        btnCpCash.onclick = () => {
            btnCpCash.classList.add('active');
            btnCpCash.style.borderColor = 'var(--primary-color)';
            btnCpCash.style.background = 'rgba(16, 185, 129, 0.1)';
            btnCpCash.style.color = 'var(--primary-color)';

            btnCpPos.classList.remove('active');
            btnCpPos.style.borderColor = 'var(--border-color)';
            btnCpPos.style.background = 'var(--bg-color)';
            btnCpPos.style.color = 'var(--text-muted)';
        };

        btnCpPos.onclick = () => {
            btnCpPos.classList.add('active');
            btnCpPos.style.borderColor = 'var(--primary-color)';
            btnCpPos.style.background = 'rgba(16, 185, 129, 0.1)';
            btnCpPos.style.color = 'var(--primary-color)';

            btnCpCash.classList.remove('active');
            btnCpCash.style.borderColor = 'var(--border-color)';
            btnCpCash.style.background = 'var(--bg-color)';
            btnCpCash.style.color = 'var(--text-muted)';
        };
    }

    const fillAllBtn = document.getElementById('btn-cp-fill-all');
    if (fillAllBtn) {
        fillAllBtn.onclick = () => {
            const balanceStr = document.getElementById('cp-current-balance').textContent;
            const balance = parseFloat(balanceStr) || 0;
            if (balance > 0) {
                document.getElementById('cp-amount').value = balance.toFixed(2);
            }
        };
    }

    const printStatementBtn = document.getElementById('btn-print-statement');
    if (printStatementBtn) {
        printStatementBtn.onclick = () => {
            const customerId = document.getElementById('customer-history-modal').dataset.customerId;
            if (customerId) window.printCustomerStatement(customerId);
        };
    }

    const vSearchInput = document.getElementById('veresiye-customer-search');
    const vResultsDiv = document.getElementById('veresiye-customer-results');
    const clearSelectedBtn = document.getElementById('clear-selected-customer');

    if (vSearchInput && vResultsDiv) {
        const showCustomerList = async (searchTerm) => {
            if (!searchTerm) {
                vResultsDiv.innerHTML = '';
                vResultsDiv.style.display = 'none';
                return;
            }

            dbCustomers = await ipcRenderer.invoke('get-customers') || [];
            
            const matched = dbCustomers.filter(c => 
                c.name.toLocaleLowerCase('tr').includes(searchTerm) || 
                (c.phone && c.phone.includes(searchTerm))
            );

            if (matched.length === 0) {
                vResultsDiv.innerHTML = '<div style="padding:10px; color:var(--text-muted); font-size:12px; text-align:center;">Müşteri bulunamadı</div>';
            } else {
                // Sadece ilk 100 müşteriyi göster (performans için)
                const limitCount = 100;
                const displayList = matched.slice(0, limitCount);
                
                vResultsDiv.innerHTML = displayList.map(c => {
                    const balance = c.balance || 0;
                    const limit = c.limit || 0;
                    let badgeHtml = '';
                    if (limit > 0) {
                        if (balance >= limit) {
                            badgeHtml = `<span style="display: inline-flex; align-items: center; padding: 2px 6px; font-size: 10px; font-weight: 700; color: #ef4444; background: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.2); border-radius: 4px; margin-left: 6px; vertical-align: middle;">Limit Aşıldı!</span>`;
                        } else if (balance >= limit * 0.9) {
                            badgeHtml = `<span style="display: inline-flex; align-items: center; padding: 2px 6px; font-size: 10px; font-weight: 700; color: #f59e0b; background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.2); border-radius: 4px; margin-left: 6px; vertical-align: middle;">Limit Sınırında</span>`;
                        }
                    }
                    return `
                        <div class="veresiye-autocomplete-item" data-id="${c.id}" data-name="${c.name}" data-balance="${balance}" data-limit="${limit}">
                            <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 4px;">
                                <span style="font-weight:700;">${c.name}</span>
                                ${badgeHtml}
                            </div>
                            <div style="font-size:11px; opacity:0.8;">Borç: ${balance.toFixed(2)} ₺ ${limit > 0 ? `/ Limit: ${limit.toFixed(2)} ₺` : ''}</div>
                        </div>
                    `;
                }).join('');
                
                if (matched.length > limitCount) {
                    vResultsDiv.innerHTML += `<div style="padding:10px; color:var(--text-muted); font-size:11px; text-align:center; font-style:italic;">+ ${matched.length - limitCount} müşteri daha... Aramayı daraltın.</div>`;
                }
            }
            vResultsDiv.style.display = 'block';
        };

        vSearchInput.addEventListener('input', (e) => {
            const val = e.target.value.toLocaleLowerCase('tr').trim();
            showCustomerList(val);
        });

        vResultsDiv.addEventListener('click', (e) => {
            const item = e.target.closest('.veresiye-autocomplete-item');
            if (item) {
                const id = item.dataset.id;
                const name = item.dataset.name;
                const balance = parseFloat(item.dataset.balance) || 0;
                const limit = parseFloat(item.dataset.limit) || 0;

                let badgeHtml = '';
                if (limit > 0) {
                    if (balance >= limit) {
                        badgeHtml = `<span style="display: inline-flex; align-items: center; padding: 2px 6px; font-size: 10px; font-weight: 700; color: #ef4444; background: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.2); border-radius: 4px; margin-left: 6px; vertical-align: middle;">Limit Aşıldı!</span>`;
                    } else if (balance >= limit * 0.9) {
                        badgeHtml = `<span style="display: inline-flex; align-items: center; padding: 2px 6px; font-size: 10px; font-weight: 700; color: #f59e0b; background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.2); border-radius: 4px; margin-left: 6px; vertical-align: middle;">Limit Sınırında</span>`;
                    }
                }

                document.getElementById('selected-customer-id').value = id;
                document.getElementById('selected-customer-info').innerHTML = `Seçilen Müşteri: <strong>${name}</strong>${badgeHtml}<br><span style="font-size:11px; opacity:0.9;">Borç: ${balance.toFixed(2)} ₺ ${limit > 0 ? `/ Limit: ${limit.toFixed(2)} ₺` : ''}</span>`;
                
                document.getElementById('selected-customer-display').style.display = 'flex';
                vSearchInput.style.display = 'none';
                document.getElementById('btn-quick-add-customer').style.display = 'none';
                vResultsDiv.style.display = 'none';
                vResultsDiv.innerHTML = '';
            }
        });
    }

    if (clearSelectedBtn && vSearchInput) {
        clearSelectedBtn.onclick = () => {
            document.getElementById('selected-customer-id').value = '';
            document.getElementById('selected-customer-display').style.display = 'none';
            vSearchInput.value = '';
            vSearchInput.style.display = 'block';
            document.getElementById('btn-quick-add-customer').style.display = 'flex';
            vSearchInput.focus();
        };
    }
}

// --- GELEN ÜRÜN FATURALARI VE STOK GİRİŞ SİSTEMİ ---
window.renderInvoicesList = async () => {
    try {
        dbInvoices = await ipcRenderer.invoke('get-invoices') || [];
        const query = (document.getElementById('invoice-search-input')?.value || '').toLocaleLowerCase('tr').trim();
        
        const filtered = dbInvoices.filter(inv => 
            inv.number.toLocaleLowerCase('tr').includes(query) || 
            inv.supplier.toLocaleLowerCase('tr').includes(query)
        );

        // Fatura Özet Hesaplamaları
        const totalInvoices = dbInvoices.length;
        const totalAmount = dbInvoices.reduce((sum, inv) => sum + (inv.totalAmount || 0), 0);
        const totalItemsCount = dbInvoices.reduce((sum, inv) => {
            return sum + (inv.items || []).reduce((itemSum, item) => itemSum + (parseFloat(item.quantity) || 0), 0);
        }, 0);

        const totalInvoicesCountEl = document.getElementById('total-invoices-count');
        const totalInvoicesAmountEl = document.getElementById('total-invoices-amount');
        const totalInvoiceItemsCountEl = document.getElementById('total-invoice-items-count');

        if (totalInvoicesCountEl) totalInvoicesCountEl.textContent = `${totalInvoices} Fatura`;
        if (totalInvoicesAmountEl) totalInvoicesAmountEl.textContent = `${totalAmount.toFixed(2)} ₺`;
        if (totalInvoiceItemsCountEl) totalInvoiceItemsCountEl.textContent = `${totalItemsCount.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} Adet`;

        const list = document.getElementById('invoices-list');
        if (list) {
            if (filtered.length === 0) {
                list.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:16px; color:var(--text-muted);">Fatura bulunamadı.</td></tr>';
            } else {
                const sorted = [...filtered].sort((a, b) => new Date(b.timestamp || b.id) - new Date(a.timestamp || a.id));
                list.innerHTML = sorted.map((inv, idx) => {
                    const dateStr = inv.date ? new Date(inv.date).toLocaleDateString('tr-TR') : '—';
                    const itemsCount = (inv.items || []).length;
                    const paymentMethodStr = inv.paymentMethod || 'Peşin';
                    const paymentBadge = paymentMethodStr === 'Veresiye' 
                        ? `<span style="background:rgba(239, 68, 68, 0.1); color:var(--danger); padding:2px 6px; border-radius:4px; font-weight:700; font-size:11px;">Veresiye</span>`
                        : `<span style="background:rgba(16, 185, 129, 0.1); color:var(--primary-color); padding:2px 6px; border-radius:4px; font-weight:700; font-size:11px;">Peşin</span>`;

                    return `
                        <tr>
                            <td style="text-align: center; font-weight:600; font-size:12px;">${idx + 1}</td>
                            <td style="font-size:12px; color:var(--text-main); font-weight:500;">${dateStr}</td>
                            <td style="font-weight:700; color:var(--text-main); font-size:13px; font-family:monospace;">${inv.number}</td>
                            <td style="font-size:13px; color:var(--text-main); font-weight:600;">${inv.supplier}</td>
                            <td style="text-align: center;">${paymentBadge}</td>
                            <td style="font-size:12px; color:var(--text-muted); font-weight:500;">${itemsCount} Kalem</td>
                            <td style="font-weight:700; color:var(--primary-color); font-size:13px;">${(inv.totalAmount || 0).toFixed(2)} ₺</td>
                            <td style="text-align: center; white-space: nowrap;">
                                <button onclick="window.viewInvoiceDetails('${inv.id}')" class="btn-icon" title="Detayları Görüntüle" style="background:rgba(99, 102, 241, 0.1); color:var(--accent-color); width:28px; height:28px; border-radius:6px; border:none; cursor:pointer; display:inline-flex; align-items:center; justify-content:center;">
                                    <span class="material-symbols-rounded" style="font-size:16px;">visibility</span>
                                </button>
                                <button onclick="window.openInvoiceModal('${inv.id}')" class="btn-icon" title="Faturayı Düzenle" style="background:rgba(245, 158, 11, 0.1); color:#f59e0b; width:28px; height:28px; border-radius:6px; border:none; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; margin-left: 4px;">
                                    <span class="material-symbols-rounded" style="font-size:16px;">edit</span>
                                </button>
                                <button onclick="window.deleteInvoice('${inv.id}')" class="btn-icon" title="Faturayı Sil" style="background:rgba(239, 68, 68, 0.1); color:var(--danger); width:28px; height:28px; border-radius:6px; border:none; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; margin-left: 4px;">
                                    <span class="material-symbols-rounded" style="font-size:16px;">delete</span>
                                </button>
                            </td>
                        </tr>
                    `;
                }).join('');
            }
        }
    } catch (e) {
        console.error("Invoices list render error:", e);
    }
};

window.openInvoiceModal = async (invoiceId = null) => {
    const modal = document.getElementById('invoice-modal');
    if (!modal) return;

    const titleEl = document.getElementById('invoice-modal-title');

    if (invoiceId) {
        editingInvoiceId = invoiceId;
        dbInvoices = await ipcRenderer.invoke('get-invoices') || [];
        const inv = dbInvoices.find(i => i.id === invoiceId);
        if (!inv) {
            utils.showToast("Fatura bulunamadı!", "error");
            return;
        }

        if (titleEl) titleEl.textContent = `Fatura Düzenle: ${inv.number}`;
        document.getElementById('inv-number').value = inv.number;
        document.getElementById('inv-supplier').value = inv.supplier;
        document.getElementById('inv-supplier-id').value = inv.supplierId || '';
        document.getElementById('inv-payment-method').value = inv.paymentMethod || 'Peşin';
        document.getElementById('inv-date').value = inv.date;
        document.getElementById('inv-description').value = inv.description || '';
        document.getElementById('invoice-product-search').value = '';

        invoiceItems = (inv.items || []).map(item => ({
            barcode: item.barcode,
            name: item.name,
            quantity: item.quantity,
            purchasePrice: item.purchasePrice,
            kdv: item.kdv,
            salePrice: item.salePrice || item.price || 0
        }));
    } else {
        editingInvoiceId = null;
        if (titleEl) titleEl.textContent = 'Yeni Ürün Faturası Girişi';
        document.getElementById('inv-number').value = '';
        document.getElementById('inv-supplier').value = '';
        document.getElementById('inv-supplier-id').value = '';
        document.getElementById('inv-payment-method').value = 'Peşin';
        document.getElementById('inv-date').value = new Date().toISOString().split('T')[0];
        document.getElementById('inv-description').value = '';
        document.getElementById('invoice-product-search').value = '';

        invoiceItems = [];
    }
    
    renderInvoiceItemsTable();

    modal.classList.add('active');
    setTimeout(() => document.getElementById('inv-number').focus(), 150);
};

window.deleteInvoice = async (invoiceId) => {
    try {
        dbInvoices = await ipcRenderer.invoke('get-invoices') || [];
        const inv = dbInvoices.find(i => i.id === invoiceId);
        if (!inv) {
            utils.showToast("Fatura bulunamadı!", "error");
            return;
        }

        // Check if stock will go below zero
        const productsList = await ipcRenderer.invoke('get-products') || [];
        let stockWarning = false;
        let warningProducts = [];
        
        if (inv.items) {
            for (const item of inv.items) {
                const product = productsList.find(p => p.barcode === item.barcode);
                if (product) {
                    const currentStock = parseFloat(product.stock) || 0;
                    const itemQty = parseFloat(item.quantity) || 0;
                    if (currentStock - itemQty < 0) {
                        stockWarning = true;
                        warningProducts.push(`${product.name} (Mevcut Stok: ${currentStock}, Düşülecek: ${itemQty})`);
                    }
                }
            }
        }

        let confirmMsg = `Bu faturayı silmek istediğinize emin misiniz? Faturaya ait stok girişleri geri alınacaktır.`;
        if (stockWarning) {
            confirmMsg = `DİKKAT: Bu faturayı silmek bazı ürünlerin stoklarını sıfırın altına düşürecektir:\n` + 
                         warningProducts.join('\n') + 
                         `\nYine de silmek istiyor musunuz?`;
        }

        utils.showCustomConfirm("Faturayı Sil", confirmMsg, async () => {
            const success = await ipcRenderer.invoke('delete-invoice', invoiceId);
            if (success) {
                utils.showToast("Fatura başarıyla silindi.");
                await reloadData();
                window.renderInvoicesList();
            } else {
                utils.showToast("Fatura silinirken bir hata oluştu!", "error");
            }
        });
    } catch (err) {
        console.error("Fatura silme hatası:", err);
        utils.showToast("Fatura silinirken bir sistem hatası oluştu.", "error");
    }
};

window.viewInvoiceDetails = async (invoiceId) => {
    const modal = document.getElementById('invoice-details-modal');
    if (!modal) return;

    dbInvoices = await ipcRenderer.invoke('get-invoices') || [];
    const inv = dbInvoices.find(i => i.id === invoiceId);
    if (!inv) {
        utils.showToast("Fatura bulunamadı!", "error");
        return;
    }

    document.getElementById('vd-number').textContent = inv.number;
    document.getElementById('vd-supplier').textContent = `${inv.supplier} (${inv.paymentMethod || 'Peşin'})`;
    document.getElementById('vd-date').textContent = inv.date ? new Date(inv.date).toLocaleDateString('tr-TR') : '—';
    document.getElementById('vd-items-count').textContent = `${(inv.items || []).length} Kalem`;
    document.getElementById('vd-total').textContent = `${(inv.totalAmount || 0).toFixed(2)} ₺`;

    const list = document.getElementById('vd-items-list');
    if (list) {
        list.innerHTML = (inv.items || []).map(item => {
            const qty = parseFloat(item.quantity) || 0;
            const purchase = parseFloat(item.purchasePrice) || 0;
            const kdv = parseInt(item.kdv) || 0;
            const sale = parseFloat(item.salePrice || item.price) || 0;
            const baseTotal = qty * purchase;
            const lineTotal = baseTotal * (1 + kdv / 100);
            return `
                <tr>
                    <td style="font-family:monospace; font-size:12px;">${item.barcode}</td>
                    <td style="font-weight:600; font-size:13px; color:var(--text-main);">${item.name}</td>
                    <td style="text-align:center; font-size:13px; font-weight:700;">${qty}</td>
                    <td style="text-align:right; font-size:13px; font-weight:600;">${purchase.toFixed(2)} ₺</td>
                    <td style="text-align:center; font-size:12px;">%${kdv}</td>
                    <td style="text-align:right; font-size:13px; font-weight:600;">${sale > 0 ? `${sale.toFixed(2)} ₺` : '—'}</td>
                    <td style="text-align:right; font-weight:700; color:var(--primary-color); font-size:13px;">${lineTotal.toFixed(2)} ₺</td>
                </tr>
            `;
        }).join('');
    }

    modal.classList.add('active');
};

function renderInvoiceItemsTable() {
    const list = document.getElementById('invoice-items-list');
    if (!list) return;

    if (invoiceItems.length === 0) {
        list.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:16px; color:var(--text-muted);">Henüz ürün eklenmedi. Barkod okutun veya arayın.</td></tr>';
        calculateInvoiceTotals();
        return;
    }

    list.innerHTML = invoiceItems.map((item, idx) => {
        const qty = parseFloat(item.quantity) || 0;
        const purchase = parseFloat(item.purchasePrice) || 0;
        const kdv = parseInt(item.kdv) || 0;
        const sale = parseFloat(item.salePrice) || 0;
        const baseTotal = qty * purchase;
        const lineTotal = baseTotal * (1 + kdv / 100);

        return `
            <tr data-index="${idx}">
                <td style="font-family:monospace; font-size:12px; vertical-align:middle;">${item.barcode}</td>
                <td style="font-weight:600; font-size:13px; color:var(--text-main); vertical-align:middle;">${item.name}</td>
                <td style="text-align:center; vertical-align:middle;">
                    <input type="number" class="item-qty-input" value="${qty}" min="0.01" step="0.01" style="width:70px; text-align:center; padding:4px; border-radius:6px; border:var(--border-style); background:var(--bg-color); color:var(--text-main); font-weight:700;">
                </td>
                <td style="text-align:right; vertical-align:middle;">
                    <input type="number" class="item-purchase-input" value="${purchase.toFixed(2)}" min="0.00" step="0.01" style="width:90px; text-align:right; padding:4px; border-radius:6px; border:var(--border-style); background:var(--bg-color); color:var(--text-main); font-weight:600;">
                </td>
                <td style="text-align:center; vertical-align:middle;">
                    <select class="item-kdv-select" style="padding:4px; border-radius:6px; border:var(--border-style); background:var(--bg-color); color:var(--text-main); font-size:12px;">
                        <option value="0" ${kdv === 0 ? 'selected' : ''}>%0</option>
                        <option value="1" ${kdv === 1 ? 'selected' : ''}>%1</option>
                        <option value="10" ${kdv === 10 ? 'selected' : ''}>%10</option>
                        <option value="20" ${kdv === 20 ? 'selected' : ''}>%20</option>
                    </select>
                </td>
                <td style="text-align:right; vertical-align:middle;">
                    <input type="number" class="item-sale-input" value="${sale > 0 ? sale.toFixed(2) : ''}" placeholder="${(parseFloat(item.currentPrice) || 0).toFixed(2)}" min="0.00" step="0.01" style="width:90px; text-align:right; padding:4px; border-radius:6px; border:var(--border-style); background:var(--bg-color); color:var(--text-main); font-weight:600;">
                </td>
                <td class="item-line-total" style="text-align:right; font-weight:700; color:var(--primary-color); font-size:13px; vertical-align:middle;">${lineTotal.toFixed(2)} ₺</td>
                <td style="text-align:center; vertical-align:middle;">
                    <button class="btn-icon delete-invoice-item-btn" style="background:rgba(239, 68, 68, 0.1); color:var(--danger); width:28px; height:28px; border-radius:6px; border:none; cursor:pointer;">
                        <span class="material-symbols-rounded" style="font-size:16px;">delete</span>
                    </button>
                </td>
            </tr>
        `;
    }).join('');

    calculateInvoiceTotals();
}

function calculateInvoiceTotals() {
    let subtotal = 0;
    let kdvTotal = 0;

    invoiceItems.forEach(item => {
        const qty = parseFloat(item.quantity) || 0;
        const purchase = parseFloat(item.purchasePrice) || 0;
        const kdv = parseInt(item.kdv) || 0;

        const baseTotal = qty * purchase;
        const taxAmount = baseTotal * (kdv / 100);

        subtotal += baseTotal;
        kdvTotal += taxAmount;
    });

    const total = subtotal + kdvTotal;

    const subtotalEl = document.getElementById('inv-subtotal');
    const kdvEl = document.getElementById('inv-kdv');
    const totalEl = document.getElementById('inv-total');

    if (subtotalEl) subtotalEl.textContent = `${subtotal.toFixed(2)} ₺`;
    if (kdvEl) kdvEl.textContent = `${kdvTotal.toFixed(2)} ₺`;
    if (totalEl) totalEl.textContent = `${total.toFixed(2)} ₺`;
}

function addInvoiceItem(p) {
    const existing = invoiceItems.find(item => item.barcode === p.barcode);
    if (existing) {
        existing.quantity += 1;
    } else {
        invoiceItems.push({
            barcode: p.barcode,
            name: p.name,
            quantity: 1,
            purchasePrice: parseFloat(p.purchasePrice) || 0,
            kdv: parseInt(p.kdv) || 0,
            salePrice: parseFloat(p.price) || 0,
            currentPrice: parseFloat(p.price) || 0
        });
    }
    renderInvoiceItemsTable();
}

window.quickAddInvoiceProduct = (barcode) => {
    utils.showCustomConfirm(
        "Yeni Ürün Tanımla",
        `"${barcode}" barkodlu ürün sistemde bulunamadı. Yeni bir ürün kartı oluşturmak ister misiniz?`,
        () => {
            window.openProductModal(barcode, true); // forceNew = true
        }
    );
};

function setupInvoiceFeatures() {
    const searchInput = document.getElementById('invoice-search-input');
    const clearBtn = document.getElementById('clear-invoice-search');
    
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            const val = e.target.value;
            if (clearBtn) clearBtn.style.display = val ? 'block' : 'none';
            window.renderInvoicesList();
        });
    }
    
    if (clearBtn && searchInput) {
        clearBtn.onclick = () => {
            searchInput.value = '';
            clearBtn.style.display = 'none';
            window.renderInvoicesList();
            searchInput.focus();
        };
    }

    const addInvoiceBtn = document.getElementById('add-invoice-btn');
    if (addInvoiceBtn) {
        addInvoiceBtn.onclick = () => window.openInvoiceModal();
    }

    const itemSearchInput = document.getElementById('invoice-product-search');
    const resultsDiv = document.getElementById('invoice-product-results');

    if (itemSearchInput && resultsDiv) {
        itemSearchInput.addEventListener('input', async (e) => {
            const val = e.target.value.toLocaleLowerCase('tr').trim();
            if (!val) {
                resultsDiv.innerHTML = '';
                resultsDiv.style.display = 'none';
                return;
            }

            const matched = dbProducts.filter(p => 
                p.name.toLocaleLowerCase('tr').includes(val) || 
                p.barcode.includes(val) ||
                (p.extraBarcodes && p.extraBarcodes.some(eb => String(eb).toLocaleLowerCase('tr').includes(val)))
            );

            if (matched.length === 0) {
                resultsDiv.innerHTML = '<div style="padding:10px; color:var(--text-muted); font-size:12px; text-align:center;">Ürün bulunamadı. Enter tuşuna basarak yeni ürün oluşturabilirsiniz.</div>';
            } else {
                resultsDiv.innerHTML = matched.map(p => `
                    <div class="veresiye-autocomplete-item" data-barcode="${p.barcode}">
                        <div style="font-weight:700;">${p.name}</div>
                        <div style="font-size:11px; opacity:0.8;">Barkod: ${p.barcode} | Fiyat: ${p.price.toFixed(2)} ₺ | Stok: ${p.stock}</div>
                    </div>
                `).join('');
            }
            resultsDiv.style.display = 'block';
        });

        itemSearchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                const val = itemSearchInput.value.trim();
                if (!val) return;

                // Direct barcode matching
                const p = dbProducts.find(x => x.barcode === val || (x.extraBarcodes && x.extraBarcodes.includes(val)));
                if (p) {
                    addInvoiceItem(p);
                    itemSearchInput.value = '';
                    resultsDiv.style.display = 'none';
                } else {
                    window.quickAddInvoiceProduct(val);
                    itemSearchInput.value = '';
                    resultsDiv.style.display = 'none';
                }
            }
        });

        resultsDiv.addEventListener('click', (e) => {
            const item = e.target.closest('.veresiye-autocomplete-item');
            if (item) {
                const bc = item.dataset.barcode;
                const p = dbProducts.find(x => x.barcode === bc);
                if (p) {
                    addInvoiceItem(p);
                    itemSearchInput.value = '';
                    resultsDiv.style.display = 'none';
                    resultsDiv.innerHTML = '';
                }
            }
        });
    }

    const list = document.getElementById('invoice-items-list');
    if (list) {
        list.addEventListener('input', (e) => {
            const tr = e.target.closest('tr');
            if (!tr) return;
            const idx = parseInt(tr.dataset.index, 10);
            const item = invoiceItems[idx];
            if (!item) return;

            if (e.target.classList.contains('item-qty-input')) {
                item.quantity = parseFloat(e.target.value) || 0;
            } else if (e.target.classList.contains('item-purchase-input')) {
                item.purchasePrice = parseFloat(e.target.value) || 0;
            } else if (e.target.classList.contains('item-sale-input')) {
                item.salePrice = parseFloat(e.target.value) || 0;
            }

            const qty = parseFloat(item.quantity) || 0;
            const purchase = parseFloat(item.purchasePrice) || 0;
            const kdv = parseInt(item.kdv) || 0;
            const lineTotal = (qty * purchase) * (1 + kdv / 100);

            const lineTotalEl = tr.querySelector('.item-line-total');
            if (lineTotalEl) lineTotalEl.textContent = `${lineTotal.toFixed(2)} ₺`;

            calculateInvoiceTotals();
        });

        list.addEventListener('change', (e) => {
            const tr = e.target.closest('tr');
            if (!tr) return;
            const idx = parseInt(tr.dataset.index, 10);
            const item = invoiceItems[idx];
            if (!item) return;

            if (e.target.classList.contains('item-kdv-select')) {
                item.kdv = parseInt(e.target.value) || 0;
                
                const qty = parseFloat(item.quantity) || 0;
                const purchase = parseFloat(item.purchasePrice) || 0;
                const kdv = parseInt(item.kdv) || 0;
                const lineTotal = (qty * purchase) * (1 + kdv / 100);

                const lineTotalEl = tr.querySelector('.item-line-total');
                if (lineTotalEl) lineTotalEl.textContent = `${lineTotal.toFixed(2)} ₺`;

                calculateInvoiceTotals();
                const newUser = {
                    id: Date.now().toString(),
                    name: name,
                    username: username,
                    password: '1234',
                    role: role,
                    permissions: permissions,
                    createdAt: Date.now()
                };
            }
        });

        list.addEventListener('click', (e) => {
            const btn = e.target.closest('.delete-invoice-item-btn');
            if (btn) {
                const tr = btn.closest('tr');
                if (!tr) return;
                const idx = parseInt(tr.dataset.index, 10);
                invoiceItems.splice(idx, 1);
                renderInvoiceItemsTable();
            }
        });
    }

    const saveInvoiceBtn = document.getElementById('btn-save-invoice');
    if (saveInvoiceBtn) {
        saveInvoiceBtn.onclick = async () => {
            const num = document.getElementById('inv-number').value.trim();
            const supplier = document.getElementById('inv-supplier').value.trim();
            const date = document.getElementById('inv-date').value;
            const desc = document.getElementById('inv-description').value.trim();
            const paymentMethod = document.getElementById('inv-payment-method').value;
            const supplierId = document.getElementById('inv-supplier-id').value.trim();

            if (!num || !supplier || !date) {
                utils.showToast("Lütfen fatura no, tedarikçi ve tarihi eksiksiz doldurun!", "warning");
                return;
            }

            if (invoiceItems.length === 0) {
                utils.showToast("Lütfen faturaya en az bir ürün ekleyin!", "warning");
                return;
            }

            let finalSupplierId = supplierId;
            if (!finalSupplierId) {
                dbSuppliers = await ipcRenderer.invoke('get-suppliers') || [];
                const existingSupplier = dbSuppliers.find(s => s.name.toLowerCase() === supplier.toLowerCase());
                if (existingSupplier) {
                    finalSupplierId = existingSupplier.id;
                } else {
                    const newId = Date.now().toString() + '_auto';
                    const newSupplier = {
                        id: newId,
                        name: supplier,
                        createdAt: Date.now(),
                        balance: 0
                    };
                    const saved = await ipcRenderer.invoke('save-supplier', newSupplier);
                    if (saved) {
                        finalSupplierId = newId;
                        dbSuppliers.push(newSupplier);
                    }
                }
            }

            const invoiceObj = {
                id: editingInvoiceId || undefined,
                number: num,
                supplier: supplier,
                supplierId: finalSupplierId || undefined,
                paymentMethod: paymentMethod,
                date: date,
                description: desc,
                items: invoiceItems.map(item => ({
                    barcode: item.barcode,
                    name: item.name,
                    quantity: parseFloat(item.quantity) || 0,
                    purchasePrice: parseFloat(item.purchasePrice) || 0,
                    kdv: parseInt(item.kdv) || 0,
                    salePrice: parseFloat(item.salePrice) || 0
                })),
                totalAmount: parseFloat(document.getElementById('inv-total').textContent.replace(/[^\d.]/g, '')) || 0
            };

            const success = await ipcRenderer.invoke('save-invoice', invoiceObj);
            if (success) {
                document.getElementById('invoice-modal').classList.remove('active');
                utils.showToast("Fatura başarıyla kaydedildi, stok ve fiyatlar güncellendi.");
                await reloadData();
            } else {
                utils.showToast("Fatura kaydedilirken bir hata oluştu!", "error");
            }
        };
    }

    setupSupplierFeatures();
}

// --- TOPTANCI (TEDARİKÇİ) YÖNETİM SİSTEMİ ---
window.renderSuppliersList = async () => {
    try {
        dbSuppliers = await ipcRenderer.invoke('get-suppliers') || [];
        const query = (document.getElementById('supplier-search-input')?.value || '').toLocaleLowerCase('tr').trim();

        const filtered = dbSuppliers.filter(s => 
            s.name.toLocaleLowerCase('tr').includes(query) || 
            (s.contact && s.contact.toLocaleLowerCase('tr').includes(query)) ||
            (s.phone && s.phone.includes(query))
        );

        // Cari Özet Hesaplamaları
        const totalSuppliers = dbSuppliers.length;
        const totalBalance = dbSuppliers.reduce((sum, s) => sum + (s.balance || 0), 0);
        
        // Bu ay yapılan ödemeleri hesapla
        let monthlyPayments = 0;
        const startOfMonth = new Date();
        startOfMonth.setDate(1);
        startOfMonth.setHours(0,0,0,0);

        for (const s of dbSuppliers) {
            const txs = await ipcRenderer.invoke('get-supplier-transactions', s.id) || [];
            const thisMonthOdemeler = txs.filter(t => t.type === 'odeme' && new Date(t.timestamp) >= startOfMonth);
            monthlyPayments += thisMonthOdemeler.reduce((sum, t) => sum + t.amount, 0);
        }

        const totalSuppliersCountEl = document.getElementById('total-suppliers-count');
        const totalSuppliersBalanceEl = document.getElementById('total-suppliers-balance');
        const monthlySuppliersPaymentsEl = document.getElementById('monthly-suppliers-payments');

        if (totalSuppliersCountEl) totalSuppliersCountEl.textContent = `${totalSuppliers} Firma`;
        if (totalSuppliersBalanceEl) totalSuppliersBalanceEl.textContent = `${totalBalance.toFixed(2)} ₺`;
        if (monthlySuppliersPaymentsEl) monthlySuppliersPaymentsEl.textContent = `${monthlyPayments.toFixed(2)} ₺`;

        const list = document.getElementById('suppliers-list');
        if (list) {
            if (filtered.length === 0) {
                list.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:16px; color:var(--text-muted);">Toptancı bulunamadı.</td></tr>';
            } else {
                list.innerHTML = filtered.map((s, idx) => {
                    const balanceClass = s.balance > 0 ? 'bakiye-danger' : (s.balance < 0 ? 'bakiye-success' : '');
                    const contactStr = s.contact || '—';
                    const phoneStr = s.phone || '—';
                    const addressStr = s.address || '—';
                    return `
                        <tr>
                            <td style="text-align: center; font-weight:600; font-size:12px;">${idx + 1}</td>
                            <td style="font-weight:700; color:var(--text-main); font-size:13px;">${s.name}</td>
                            <td style="font-size:13px; color:var(--text-main); font-weight:500;">${contactStr}</td>
                            <td style="font-size:13px; color:var(--text-main); font-family:monospace;">${phoneStr}</td>
                            <td style="font-size:12px; color:var(--text-muted); max-width:200px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${addressStr}">${addressStr}</td>
                            <td class="${balanceClass}" style="font-size:14px;">${(s.balance || 0).toFixed(2)} ₺</td>
                            <td style="text-align: center;">
                                <div style="display:flex; gap:6px; justify-content:center;">
                                    <button onclick="window.openSupplierPaymentModal('${s.id}')" class="btn btn-primary" style="padding:4px 8px; font-size:11px; display:flex; align-items:center; gap:2px; background-color: var(--primary-color);">
                                        <span class="material-symbols-rounded" style="font-size:14px;">payments</span>Ödeme Yap
                                    </button>
                                    <button onclick="window.openSupplierHistoryModal('${s.id}')" class="btn btn-secondary" style="padding:4px 8px; font-size:11px; display:flex; align-items:center; gap:2px;">
                                        <span class="material-symbols-rounded" style="font-size:14px;">history</span>Ekstre
                                    </button>
                                    <button onclick="window.openSupplierModal('${s.id}')" class="btn-icon" title="Düzenle" style="background:rgba(99,102,241,0.1); color:var(--accent-color); width:26px; height:26px; border-radius:6px; border:none; cursor:pointer;">
                                        <span class="material-symbols-rounded" style="font-size:14px;">edit</span>
                                    </button>
                                    <button onclick="window.deleteSupplier('${s.id}')" class="btn-icon" title="Sil" style="background:rgba(239,68,68,0.1); color:var(--danger); width:26px; height:26px; border-radius:6px; border:none; cursor:pointer;">
                                        <span class="material-symbols-rounded" style="font-size:14px;">delete</span>
                                    </button>
                                </div>
                            </td>
                        </tr>
                    `;
                }).join('');
            }
        }
    } catch (e) {
        console.error("Suppliers list render error:", e);
    }
};

window.openSupplierModal = async (supplierId = null) => {
    const modal = document.getElementById('supplier-modal');
    if (!modal) return;

    const title = document.getElementById('supplier-modal-title');
    const form = document.getElementById('supplier-form');

    form.reset();
    document.getElementById('supplier-id').value = '';

    if (supplierId) {
        if (title) title.textContent = "Toptancı Düzenle";
        dbSuppliers = await ipcRenderer.invoke('get-suppliers') || [];
        const s = dbSuppliers.find(x => x.id === supplierId);
        if (s) {
            document.getElementById('supplier-id').value = s.id;
            document.getElementById('supplier-name').value = s.name;
            document.getElementById('supplier-contact').value = s.contact || '';
            document.getElementById('supplier-phone').value = s.phone || '';
            document.getElementById('supplier-address').value = s.address || '';
        }
    } else {
        if (title) title.textContent = "Yeni Toptancı Ekle";
    }

    modal.classList.add('active');
    setTimeout(() => document.getElementById('supplier-name').focus(), 150);
};

window.deleteSupplier = (id) => {
    utils.showCustomConfirm(
        "Toptancıyı Sil",
        "Bu toptancıyı ve bu toptancıya ait tüm hareket geçmişini silmek istediğinize emin misiniz? Bu işlem geri alınamaz!",
        async () => {
            const res = await ipcRenderer.invoke('delete-supplier', id);
            if (res) {
                utils.showToast("Toptancı başarıyla silindi.");
                await reloadData();
            } else {
                utils.showToast("Toptancı silinirken hata oluştu!", "error");
            }
        }
    );
};

window.openSupplierPaymentModal = async (supplierId) => {
    const modal = document.getElementById('supplier-payment-modal');
    if (!modal) return;

    dbSuppliers = await ipcRenderer.invoke('get-suppliers') || [];
    const s = dbSuppliers.find(x => x.id === supplierId);
    if (!s) {
        utils.showToast("Toptancı bulunamadı!", "error");
        return;
    }

    document.getElementById('supplier-payment-id').value = s.id;
    document.getElementById('sp-supplier-name').textContent = s.name;
    document.getElementById('sp-supplier-balance').textContent = `${(s.balance || 0).toFixed(2)} ₺`;
    document.getElementById('sp-amount').value = '';
    document.getElementById('sp-description').value = '';
    document.getElementById('sp-type').value = 'Nakit';

    modal.classList.add('active');
    setTimeout(() => document.getElementById('sp-amount').focus(), 150);
};

window.openSupplierHistoryModal = async (supplierId) => {
    const modal = document.getElementById('supplier-history-modal');
    if (!modal) return;

    dbSuppliers = await ipcRenderer.invoke('get-suppliers') || [];
    const s = dbSuppliers.find(x => x.id === supplierId);
    if (!s) {
        utils.showToast("Toptancı bulunamadı!", "error");
        return;
    }

    document.getElementById('sh-supplier-name').textContent = s.name;
    document.getElementById('sh-supplier-info').textContent = `Yetkili: ${s.contact || '—'} | Tel: ${s.phone || '—'}`;
    document.getElementById('sh-supplier-balance').textContent = `${(s.balance || 0).toFixed(2)} ₺`;

    modal.dataset.supplierId = s.id;

    const txs = await ipcRenderer.invoke('get-supplier-transactions', s.id) || [];
    const list = document.getElementById('supplier-history-list');
    if (list) {
        if (txs.length === 0) {
            list.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:16px; color:var(--text-muted);">Cari hareket bulunamadı.</td></tr>';
        } else {
            const sorted = [...txs].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
            list.innerHTML = sorted.map(t => {
                const dateStr = new Date(t.timestamp).toLocaleString('tr-TR');
                const isBorc = t.type === 'borc';
                const borcAmount = isBorc ? `${t.amount.toFixed(2)} ₺` : '—';
                const odemeAmount = !isBorc ? `${t.amount.toFixed(2)} ₺` : '—';
                const typeText = isBorc ? 'Borç (Fatura)' : `Ödeme (${t.paymentMethod || 'Peşin'})`;
                const typeStyle = isBorc ? 'color:var(--danger); font-weight:600;' : 'color:var(--primary-color); font-weight:600;';

                return `
                    <tr>
                        <td style="font-size:12px; color:var(--text-muted);">${dateStr}</td>
                        <td style="font-weight:600; color:var(--text-main); font-size:13px;">${t.description || '—'}</td>
                        <td style="font-size:12px; ${typeStyle}">${typeText}</td>
                        <td style="text-align:right; font-weight:600; color:var(--danger); font-size:13px;">${borcAmount}</td>
                        <td style="text-align:right; font-weight:600; color:var(--primary-color); font-size:13px;">${odemeAmount}</td>
                        <td style="text-align:center;">
                            <button onclick="window.deleteSupplierTransaction('${s.id}', '${t.id}')" class="btn-icon" title="İşlemi Sil" style="background:rgba(239,68,68,0.1); color:var(--danger); width:24px; height:24px; border-radius:6px; border:none; cursor:pointer;">
                                <span class="material-symbols-rounded" style="font-size:12px;">delete</span>
                            </button>
                        </td>
                    </tr>
                `;
            }).join('');
        }
    }

    modal.classList.add('active');
};

window.deleteSupplierTransaction = async (supplierId, txId) => {
    utils.showCustomConfirm(
        "Hareketi Sil",
        "Bu cari hareketi silmek istediğinize emin misiniz? (Toptancı bakiyesi güncellenecektir)",
        async () => {
            const txs = await ipcRenderer.invoke('get-supplier-transactions', supplierId) || [];
            const tx = txs.find(t => t.id === txId);
            if (!tx) return;

            const correctionTx = {
                id: Date.now().toString() + '_corr',
                supplierId: supplierId,
                type: tx.type === 'borc' ? 'odeme' : 'borc',
                amount: tx.amount,
                description: `Hatalı İşlem İptali (${tx.description || 'Cari Hareket'})`,
                timestamp: new Date().toISOString()
            };

            const success = await ipcRenderer.invoke('add-supplier-transaction', correctionTx);
            if (success) {
                utils.showToast("Cari hareket iptal edildi ve bakiye güncellendi.");
                await reloadData();
                if (document.getElementById('supplier-history-modal').classList.contains('active')) {
                    window.openSupplierHistoryModal(supplierId);
                }
            } else {
                utils.showToast("İşlem iptal edilirken hata oluştu!", "error");
            }
        }
    );
};

window.printSupplierStatement = async (supplierId) => {
    dbSuppliers = await ipcRenderer.invoke('get-suppliers') || [];
    const s = dbSuppliers.find(x => x.id === supplierId);
    if (!s) return;

    const txs = await ipcRenderer.invoke('get-supplier-transactions', s.id) || [];
    const sorted = [...txs].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

    let rowsHtml = sorted.map((t, idx) => {
        const dateStr = new Date(t.timestamp).toLocaleString('tr-TR');
        const isBorc = t.type === 'borc';
        const borcStr = isBorc ? `${t.amount.toFixed(2)} ₺` : '—';
        const odemeStr = !isBorc ? `${t.amount.toFixed(2)} ₺` : '—';
        return `
            <tr>
                <td style="border:1px solid #ddd; padding:6px; font-size:11px;">${dateStr}</td>
                <td style="border:1px solid #ddd; padding:6px; font-size:11px; font-weight:600;">${t.description || '—'}</td>
                <td style="border:1px solid #ddd; padding:6px; font-size:11px; color:${isBorc ? '#ef4444' : '#10b981'}; font-weight:600;">${isBorc ? 'Borç (Alınan Ürün)' : 'Ödeme (Yapılan Ödeme)'}</td>
                <td style="border:1px solid #ddd; padding:6px; font-size:11px; text-align:right;">${borcStr}</td>
                <td style="border:1px solid #ddd; padding:6px; font-size:11px; text-align:right;">${odemeStr}</td>
            </tr>
        `;
    }).join('');

    const htmlContent = `
        <html>
        <head>
            <title>Cari Hesap Ekstresi - ${s.name}</title>
            <style>
                body { font-family: 'Inter', sans-serif; color: #333; padding: 20px; }
                .header { text-align: center; margin-bottom: 20px; border-bottom: 2px solid #10b981; padding-bottom: 10px; }
                .info-table { width: 100%; margin-bottom: 20px; border-collapse: collapse; }
                .info-table td { padding: 4px; font-size: 12px; }
                .main-table { width: 100%; border-collapse: collapse; margin-top: 10px; }
                .main-table th { background: #f3f4f6; border: 1px solid #ddd; padding: 8px; font-size: 11px; text-align: left; }
                .total-box { margin-top: 20px; text-align: right; font-size: 14px; font-weight: 700; border-top: 2px solid #ddd; padding-top: 10px; }
            </style>
        </head>
        <body>
            <div class="header">
                <h2 style="margin:0; color:#10b981;">TOPTANCI CARİ HESAP EKSTRESİ</h2>
                <p style="margin:5px 0 0 0; font-size:12px; color:#666;">Ekstre Tarihi: ${new Date().toLocaleString('tr-TR')}</p>
            </div>
            <table class="info-table">
                <tr>
                    <td style="font-weight:700; width:120px;">Firma Adı:</td>
                    <td>${s.name}</td>
                    <td style="font-weight:700; text-align:right; width:120px;">Net Kalan Borç:</td>
                    <td style="text-align:right; font-weight:700; color:#ef4444; font-size:14px;">${(s.balance || 0).toFixed(2)} ₺</td>
                </tr>
                <tr>
                    <td style="font-weight:700;">Yetkili Kişi:</td>
                    <td>${s.contact || '—'}</td>
                    <td style="font-weight:700; text-align:right;">Telefon:</td>
                    <td style="text-align:right;">${s.phone || '—'}</td>
                </tr>
            </table>
            <table class="main-table">
                <thead>
                    <tr>
                        <th>Tarih</th>
                        <th>Açıklama / Detay</th>
                        <th>İşlem Tipi</th>
                        <th style="text-align:right;">Borç (Giriş)</th>
                        <th style="text-align:right;">Ödeme (Çıkış)</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml || '<tr><td colspan="5" style="text-align:center; padding:10px;">Hareket bulunamadı.</td></tr>'}
                </tbody>
            </table>
            <div class="total-box">
                GÜNCEL TOPLAM BORÇ HESABI: <span style="color:#ef4444; font-size:16px;">${(s.balance || 0).toFixed(2)} ₺</span>
            </div>
        </body>
        </html>
    `;

    await ipcRenderer.invoke('print-label-sheet', { html: htmlContent, silent: false, printSize: 'A4' });
};


// Start
if (document.readyState === 'loading') {
    document.addEventListener('user-logged-in', async (e) => {
    await loadCashiers();
});

document.addEventListener('DOMContentLoaded', () => {
        init();
        setupMobileSyncListeners();
        setupInventoryCount();
    });
} else {
    init();
    setupMobileSyncListeners();
    setupInventoryCount();
}
