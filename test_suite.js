/**
 * Test Suite & System Integrity Checker for Market Barkod Satis
 * Tests core business logic, database operations, calculation accuracy, and data integrity.
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');

// Set test environment path before requiring database
const testDbPath = path.join(__dirname, 'market_data_test_temp.json');
process.env.TEST_DB_PATH = testDbPath;

// Clean up any old test db file
if (fs.existsSync(testDbPath)) {
    fs.unlinkSync(testDbPath);
}

const db = require('./database');

let passedTests = 0;
let failedTests = 0;
const testResults = [];

function test(name, fn) {
    try {
        fn();
        passedTests++;
        testResults.push({ name, status: 'PASS' });
        console.log(`  ✓ ${name}`);
    } catch (err) {
        failedTests++;
        testResults.push({ name, status: 'FAIL', error: err.message });
        console.error(`  ✗ ${name}`);
        console.error(`    Error: ${err.message}`);
    }
}

console.log("==================================================");
console.log("    MARKET POS AUTOMATED SYSTEM TEST SUITE        ");
console.log("==================================================\n");

// --- MODULE 1: DATABASE INITIALIZATION & SELF-HEALING ---
console.log("--> Testing Module 1: Database Init & Self-Healing");
test("Database initializes with valid schema", () => {
    db.initDb(testDbPath);
    const data = db.getAllData();
    assert(Array.isArray(data.products), "products must be an array");
    assert(Array.isArray(data.sales), "sales must be an array");
    assert(Array.isArray(data.customers), "customers must be an array");
    assert(Array.isArray(data.customer_transactions), "customer_transactions must be an array");
    assert(Array.isArray(data.invoices), "invoices must be an array");
    assert(Array.isArray(data.suppliers), "suppliers must be an array");
    assert(Array.isArray(data.supplier_transactions), "supplier_transactions must be an array");
    assert(Array.isArray(data.users), "users must be an array");
    assert(typeof data.settings === 'object', "settings must be an object");
    assert(data.users.length >= 1, "Master admin user should exist");
});

// --- MODULE 2: PRODUCT OPERATIONS & BARCODE INDEXING ---
console.log("\n--> Testing Module 2: Product Operations & Barcode Indexing");
test("Add new product", () => {
    const prod = {
        barcode: "8690000000001",
        name: "Test Elma",
        price: 25.5,
        buyPrice: 15.0,
        stock: 100,
        unit: "kg",
        kdv: 1,
        category: "Meyve",
        criticalStock: 10,
        extraBarcodes: ["8690000000002", "111222"]
    };
    const res = db.productOps.addOrUpdate(prod);
    assert.strictEqual(res, true);
    
    const fetched = db.productOps.getByBarcode("8690000000001");
    assert(fetched !== null, "Product should be fetched by main barcode");
    assert.strictEqual(fetched.name, "Test Elma");
    assert.strictEqual(fetched.price, 25.5);
    assert.strictEqual(fetched.buyPrice, 15.0);
});

test("Barcode type safety & whitespace handling", () => {
    // Numeric lookup for string barcode
    const numericLookup = db.productOps.getByBarcode(8690000000001);
    assert(numericLookup !== null, "Numeric barcode lookup must work");
    assert.strictEqual(numericLookup.name, "Test Elma");

    // Lookup with whitespace
    const spaceLookup = db.productOps.getByBarcode("  8690000000001  ");
    assert(spaceLookup !== null, "Whitespace barcode lookup must work");

    // Extra barcode lookup
    const extraLookup = db.productOps.getByBarcode("8690000000002");
    assert(extraLookup !== null, "Extra barcode lookup must work");
    assert.strictEqual(extraLookup.barcode, "8690000000001");
});

test("Update existing product", () => {
    const updated = {
        barcode: "8690000000001",
        name: "Test Elma (Güncellenmiş)",
        price: 30.0,
        buyPrice: 18.0,
        stock: 120
    };
    db.productOps.addOrUpdate(updated, "8690000000001");
    
    const fetched = db.productOps.getByBarcode("8690000000001");
    assert.strictEqual(fetched.name, "Test Elma (Güncellenmiş)");
    assert.strictEqual(fetched.price, 30.0);
    assert.strictEqual(fetched.buyPrice, 18.0);
    assert.strictEqual(fetched.stock, 120);
});

test("Bulk add/update products", () => {
    const bulkList = [
        { barkod: "8690000000010", "ürün adı": "Test Armut", price: 40, buyPrice: 25, stock: 50 },
        { barcode: "8690000000011", name: "Test Muz", price: 60, buyPrice: 45, stock: 30 }
    ];
    db.productOps.bulkAddOrUpdate(bulkList);
    
    const armut = db.productOps.getByBarcode("8690000000010");
    const muz = db.productOps.getByBarcode("8690000000011");
    assert(armut && armut.name === "Test Armut", "Armut should be imported via bulk");
    assert(muz && muz.name === "Test Muz", "Muz should be imported via bulk");
});

// --- MODULE 3: SALE OPERATIONS & STOCK DECREMENT ---
console.log("\n--> Testing Module 3: Sale Operations");
test("Create sale and verify stock decrement", () => {
    const initialElma = db.productOps.getByBarcode("8690000000001");
    const initialStock = initialElma.stock;

    const cart = [
        { barcode: "8690000000001", name: "Test Elma (Güncellenmiş)", quantity: 5, price: 30.0 }
    ];

    const saleId = db.saleOps.create(150.0, cart, "Nakit", "Kasiyer 1", 0);
    assert(saleId !== undefined && saleId !== null, "Sale ID should be generated");

    const updatedElma = db.productOps.getByBarcode("8690000000001");
    assert.strictEqual(updatedElma.stock, initialStock - 5, "Stock must decrement by 5");

    const sales = db.saleOps.getAll();
    const createdSale = sales.find(s => s.id === saleId);
    assert(createdSale !== undefined, "Sale record should be saved in sales array");
    assert.strictEqual(createdSale.total_amount, 150.0);
});

// --- MODULE 4: CUSTOMER OPERATIONS & TRANSACTIONS ---
console.log("\n--> Testing Module 4: Customer Operations");
test("Add customer and manage debt/payments", () => {
    const cust = {
        id: "cust_test_1",
        name: "Ahmet Yılmaz",
        phone: "05550000000",
        balance: 0
    };
    db.customerOps.addOrUpdate(cust);

    let customer = db.customerOps.getAll().find(c => c.id === "cust_test_1");
    assert(customer !== undefined, "Customer should be added");

    // Add debt transaction (veresiye alışveriş)
    db.customerOps.addTransaction({
        customerId: "cust_test_1",
        type: "borc",
        amount: 200.0,
        description: "Veresiye Satış"
    });

    customer = db.customerOps.getAll().find(c => c.id === "cust_test_1");
    assert.strictEqual(customer.balance, 200.0, "Customer balance should be 200 TL borç");

    // Add payment transaction (tahsilat)
    db.customerOps.addTransaction({
        customerId: "cust_test_1",
        type: "odeme",
        amount: 150.0,
        description: "Borç Ödemesi"
    });

    customer = db.customerOps.getAll().find(c => c.id === "cust_test_1");
    assert.strictEqual(customer.balance, 50.0, "Customer balance should be reduced to 50 TL");

    const txs = db.customerOps.getTransactions("cust_test_1");
    assert.strictEqual(txs.length, 2, "Customer should have 2 transactions");
});

// --- MODULE 5: SUPPLIER OPERATIONS ---
console.log("\n--> Testing Module 5: Supplier Operations");
test("Add supplier and track debt/payments", () => {
    const supp = {
        id: "supp_test_1",
        name: "Toptancı Gıda Ltd.",
        phone: "02120000000",
        balance: 0
    };
    db.supplierOps.addOrUpdate(supp);

    let supplier = db.supplierOps.getAll().find(s => s.id === "supp_test_1");
    assert(supplier !== undefined, "Supplier should be added");

    // Add debt to supplier (mal alımı)
    db.supplierOps.addTransaction({
        supplierId: "supp_test_1",
        type: "borc",
        amount: 1000.0,
        description: "Fatura ile Mal Alımı"
    });

    supplier = db.supplierOps.getAll().find(s => s.id === "supp_test_1");
    assert.strictEqual(supplier.balance, 1000.0, "Supplier balance should be 1000 TL borç");

    // Pay supplier
    db.supplierOps.addTransaction({
        supplierId: "supp_test_1",
        type: "odeme",
        amount: 600.0,
        description: "Toptancıya Ödeme"
    });

    supplier = db.supplierOps.getAll().find(s => s.id === "supp_test_1");
    assert.strictEqual(supplier.balance, 400.0, "Supplier balance should be reduced to 400 TL");
});

// --- MODULE 6: INVOICE OPERATIONS & BUYPRICE SYNC ---
console.log("\n--> Testing Module 6: Invoice Operations & buyPrice Sync");
test("Create invoice, increase stock, and sync buyPrice", () => {
    const elmaBefore = db.productOps.getByBarcode("8690000000001");
    const stockBefore = elmaBefore.stock;

    const invoice = {
        id: "inv_1001",
        invoiceNumber: "FTR2026-001",
        supplierId: "supp_test_1",
        paymentMethod: "Veresiye",
        totalAmount: 500.0,
        items: [
            { barcode: "8690000000001", quantity: 20, purchasePrice: 20.0, salePrice: 35.0 }
        ]
    };

    const invId = db.invoiceOps.create(invoice);
    assert.strictEqual(invId, "inv_1001");

    const elmaAfter = db.productOps.getByBarcode("8690000000001");
    assert.strictEqual(elmaAfter.stock, stockBefore + 20, "Invoice must increase stock by 20");
    assert.strictEqual(elmaAfter.buyPrice, 20.0, "Invoice must update product buyPrice to 20.0");
    assert.strictEqual(elmaAfter.price, 35.0, "Invoice must update product sale price to 35.0");

    // Supplier balance should reflect veresiye invoice (+500 TL borç)
    const supp = db.supplierOps.getAll().find(s => s.id === "supp_test_1");
    assert.strictEqual(supp.balance, 400.0 + 500.0, "Supplier balance should include veresiye invoice");
});

test("Delete invoice reverts stock and supplier balance", () => {
    const elmaBefore = db.productOps.getByBarcode("8690000000001");
    const stockBefore = elmaBefore.stock;

    const deleteRes = db.invoiceOps.delete("inv_1001");
    assert.strictEqual(deleteRes, true);

    const elmaAfter = db.productOps.getByBarcode("8690000000001");
    assert.strictEqual(elmaAfter.stock, stockBefore - 20, "Deleting invoice must revert stock by -20");

    const supp = db.supplierOps.getAll().find(s => s.id === "supp_test_1");
    assert.strictEqual(supp.balance, 400.0, "Deleting veresiye invoice must revert supplier balance");
});

// --- MODULE 7: USER AUTHENTICATION & SECURITY ---
console.log("\n--> Testing Module 7: User Authentication & Security");
test("Add user, hash password, verify login", () => {
    const newUser = {
        id: "user_kasiyer1",
        username: "kasiyer1",
        password: "MySecretPassword123",
        role: "kasiyer",
        name: "Test Kasiyer"
    };

    db.userOps.addOrUpdate(newUser);

    const verified = db.userOps.verifyUser("kasiyer1", "MySecretPassword123");
    assert(verified !== null, "User should verify with correct credentials");
    assert.strictEqual(verified.role, "kasiyer");

    const wrongPass = db.userOps.verifyUser("kasiyer1", "WrongPassword");
    assert.strictEqual(wrongPass, null, "User authentication must fail on wrong password");
});

test("Single admin deletion protection", () => {
    const users = db.userOps.getAll();
    assert.strictEqual(users.length, 2, "There should be 2 users (master_admin & kasiyer1)");

    const deleteKasiyer = db.userOps.delete("user_kasiyer1");
    assert.strictEqual(deleteKasiyer, true, "Should delete secondary user");

    const deleteMaster = db.userOps.delete("master_admin");
    assert.strictEqual(deleteMaster, false, "Must NOT allow deleting the last remaining user");
});

// --- MODULE 8: SETTINGS MANAGEMENT ---
console.log("\n--> Testing Module 8: Settings Management");
test("Save and retrieve application settings", () => {
    db.settingsOps.save({ theme: "dark", printHeader: "DE-JA MARKET" });
    const settings = db.settingsOps.get();
    assert.strictEqual(settings.theme, "dark");
    assert.strictEqual(settings.printHeader, "DE-JA MARKET");
});

// --- MODULE 9: DISASTER RECOVERY & FILE CORRUPTION RESILIENCE ---
console.log("\n--> Testing Module 9: Disaster Recovery & Corrupted JSON Resilience");
test("Corrupted database file triggers self-healing or recovery", () => {
    db.clearCache();
    // Write corrupted JSON into database file
    fs.writeFileSync(testDbPath, "{ INVALID JSON DATA ...", "utf8");

    // loadData should catch JSON error and recover cleanly without throwing crash
    const recoveredData = db.getAllData();
    assert(recoveredData !== null, "Database must recover gracefully from corrupted file");
    assert(Array.isArray(recoveredData.products), "Recovered data must contain valid products array");
});

// --- CLEANUP ---
if (fs.existsSync(testDbPath)) {
    try {
        fs.unlinkSync(testDbPath);
    } catch (e) {}
}

const corruptedBackups = fs.readdirSync(__dirname).filter(f => f.includes('.corrupted_'));
corruptedBackups.forEach(f => {
    try { fs.unlinkSync(path.join(__dirname, f)); } catch (e) {}
});

console.log("\n==================================================");
console.log(`TEST SUMMARY: ${passedTests} PASSED, ${failedTests} FAILED`);
console.log("==================================================");

if (failedTests > 0) {
    process.exit(1);
} else {
    process.exit(0);
}
