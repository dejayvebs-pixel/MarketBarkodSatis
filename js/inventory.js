// Market POS - Inventory Management Logic
const { ipcRenderer } = require('electron');

let allProducts = [];
let displayedProducts = [];
let pageSize = 50;
let currentPage = 1;

async function loadAllProducts() {
    allProducts = await ipcRenderer.invoke('get-products');
    // En yeni eklenen ürün en üstte görünsün
    allProducts.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return allProducts;
}

function filterProducts(query, filters = {}) {
    let filtered = [...allProducts];
    
    if (query) {
        const q = query.toLocaleLowerCase('tr').trim();
        filtered = filtered.filter(p => 
            p.name.toLocaleLowerCase('tr').includes(q) || 
            p.barcode.includes(q) ||
            (p.extraBarcodes && p.extraBarcodes.some(eb => String(eb).toLocaleLowerCase('tr').includes(q)))
        );
    }

    if (filters.stockStatus) {
        if (filters.stockStatus === 'low') {
            filtered = filtered.filter(p => {
                const limit = p.criticalStock !== undefined ? parseFloat(p.criticalStock) : 10;
                return p.stock < limit && p.stock > 0;
            });
        }
        else if (filters.stockStatus === 'out') filtered = filtered.filter(p => p.stock <= 0);
        else if (filters.stockStatus === 'in') filtered = filtered.filter(p => p.stock > 0);
    }

    if (filters.category && filters.category !== 'all') {
        filtered = filtered.filter(p => {
            const cat = p.category || 'Diğer';
            return cat === filters.category;
        });
    }

    if (filters.dateRange && filters.dateRange !== 'all') {
        const now = Date.now();
        const oneDay = 24 * 60 * 60 * 1000;
        if (filters.dateRange === 'today') {
            filtered = filtered.filter(p => (now - (p.createdAt || 0)) < oneDay);
        } else if (filters.dateRange === 'week') {
            filtered = filtered.filter(p => (now - (p.createdAt || 0)) < (oneDay * 7));
        }
    }

    if (filters.minPrice !== undefined && filters.minPrice !== '') {
        const min = parseFloat(filters.minPrice);
        if (!isNaN(min)) filtered = filtered.filter(p => p.price >= min);
    }

    if (filters.maxPrice !== undefined && filters.maxPrice !== '') {
        const max = parseFloat(filters.maxPrice);
        if (!isNaN(max)) filtered = filtered.filter(p => p.price <= max);
    }

    // Sıralama uygula
    if (filters.sortCol) {
        const col = filters.sortCol;
        const dir = filters.sortDir || 'asc';
        filtered.sort((a, b) => {
            let aVal = a[col];
            let bVal = b[col];
            if (aVal === undefined || aVal === null) aVal = '';
            if (bVal === undefined || bVal === null) bVal = '';

            if (col === 'stock' || col === 'price' || col === 'buyPrice' || col === 'createdAt' || col === 'kdv') {
                const aNum = parseFloat(aVal) || 0;
                const bNum = parseFloat(bVal) || 0;
                return dir === 'asc' ? aNum - bNum : bNum - aNum;
            } else {
                const aStr = String(aVal).trim();
                const bStr = String(bVal).trim();
                return dir === 'asc' ? aStr.localeCompare(bStr, 'tr') : bStr.localeCompare(aStr, 'tr');
            }
        });
    } else {
        // Varsayılan: En yeni en üstte
        filtered.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    }

    return filtered;
}

function sortProducts(products, column, direction) {
    const dir = direction || 'asc';
    return [...products].sort((a, b) => {
        let aVal = a[column];
        let bVal = b[column];
        if (aVal === undefined || aVal === null) aVal = '';
        if (bVal === undefined || bVal === null) bVal = '';

        if (column === 'stock' || column === 'price' || column === 'buyPrice' || column === 'createdAt' || column === 'kdv') {
            const aNum = parseFloat(aVal) || 0;
            const bNum = parseFloat(bVal) || 0;
            return dir === 'asc' ? aNum - bNum : bNum - aNum;
        } else {
            const aStr = String(aVal).trim();
            const bStr = String(bVal).trim();
            return dir === 'asc' ? aStr.localeCompare(bStr, 'tr') : bStr.localeCompare(aStr, 'tr');
        }
    });
}

// Performans için sadece bir kısmını render etme (Chunked Rendering)
function getPaginatedProducts(products, page = 1) {
    const start = 0;
    const end = page * pageSize;
    return products.slice(start, end);
}

module.exports = { 
    loadAllProducts, 
    filterProducts, 
    sortProducts, 
    getPaginatedProducts 
};
