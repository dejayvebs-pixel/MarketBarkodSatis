// Market POS - Cart Management Logic
let cart = [];
let cartDiscount = { type: 'none', value: 0 }; // type: 'none' | 'percent' | 'amount'

function getCart() { return cart; }
function clearCart() { cart = []; cartDiscount = { type: 'none', value: 0 }; }

function getDiscount() { return cartDiscount; }
function setDiscount(type, value) {
    const v = parseFloat(value) || 0;
    if (v <= 0 || type === 'none') {
        cartDiscount = { type: 'none', value: 0 };
    } else {
        cartDiscount = { type, value: v };
    }
}
function clearDiscount() {
    cartDiscount = { type: 'none', value: 0 };
}

function addToCart(product, quantity = 1) {
    const existingItem = cart.find(item => item.barcode === product.barcode);
    const amountToAdd = quantity;
    
    if (existingItem) {
        existingItem.quantity += amountToAdd;
    } else {
        cart.push({
            barcode: product.barcode,
            name: product.name,
            price: product.price,
            buyPrice: product.buyPrice !== undefined ? parseFloat(product.buyPrice) : 0,
            quantity: amountToAdd,
            unit: product.unit || 'adet',
            kdv: product.kdv !== undefined ? product.kdv : undefined,
            stock: product.stock !== undefined ? parseFloat(product.stock) : undefined,
            criticalStock: product.criticalStock !== undefined ? parseFloat(product.criticalStock) : undefined
        });
    }
    return cart;
}

function removeFromCart(index) {
    cart.splice(index, 1);
    return cart;
}

function changeQty(index, delta) {
    cart[index].quantity += delta;
    if (cart[index].quantity < 0.05) {
        cart.splice(index, 1);
    }
    return cart;
}

function setQty(index, value) {
    if (cart[index]) {
        cart[index].quantity = parseFloat(value) || 0;
        if (cart[index].quantity <= 0) {
            cart.splice(index, 1);
        }
    }
    return cart;
}

function calculateTotals(defaultKdvRate) {
    let subtotal = 0;   // KDV Hariç Matrah Toplamı
    let totalTax = 0;   // KDV Tutarı Toplamı
    let grossTotal = 0; // KDV Dahil Toplam
    
    cart.forEach(item => {
        const itemGross = item.price * item.quantity;
        const itemKdvRate = item.kdv !== undefined ? item.kdv : (defaultKdvRate || 20);
        const itemNet = itemGross / (1 + itemKdvRate / 100);
        const itemTax = itemGross - itemNet;
        
        subtotal += itemNet;
        totalTax += itemTax;
        grossTotal += itemGross;
    });

    // İndirim hesaplama (KDV dahil tutar üzerinden)
    let discountAmount = 0;
    if (cartDiscount.type === 'percent') {
        discountAmount = Math.abs(grossTotal) * (cartDiscount.value / 100);
    } else if (cartDiscount.type === 'amount') {
        discountAmount = Math.min(cartDiscount.value, Math.abs(grossTotal));
    }
    discountAmount = Math.max(0, discountAmount);

    const total = grossTotal < 0 ? (grossTotal + discountAmount) : Math.max(0, grossTotal - discountAmount);
    return { subtotal, tax: totalTax, grossTotal, discountAmount, total };
}

module.exports = { 
    getCart, 
    clearCart, 
    addToCart, 
    removeFromCart, 
    changeQty, 
    setQty,
    calculateTotals,
    getDiscount,
    setDiscount,
    clearDiscount
};

