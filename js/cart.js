// Market POS - Cart Management Logic
let cart = [];

function getCart() { return cart; }
function clearCart() { cart = []; }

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
            quantity: amountToAdd,
            unit: product.unit || 'adet',
            kdv: product.kdv !== undefined ? product.kdv : undefined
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
    let subtotal = 0;
    let totalTax = 0;
    
    cart.forEach(item => {
        const itemSubtotal = item.price * item.quantity;
        const itemKdv = item.kdv !== undefined ? item.kdv : defaultKdvRate;
        const itemTax = itemSubtotal * (itemKdv / 100);
        
        subtotal += itemSubtotal;
        totalTax += itemTax;
    });

    const total = subtotal + totalTax;
    return { subtotal, tax: totalTax, total };
}

module.exports = { 
    getCart, 
    clearCart, 
    addToCart, 
    removeFromCart, 
    changeQty, 
    setQty,
    calculateTotals 
};
