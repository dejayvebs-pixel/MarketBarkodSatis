# Market Barkod Satış Programı - Uygulama Planı

Bu proje, yerel (offline) çalışan, hızlı ve modern bir market satış terminali olarak tasarlanmıştır.

## 🛠️ Teknik Altyapı
- **Framework:** Electron (Windows Masaüstü Uygulaması)
- **Arayüz:** HTML5, Modern CSS (Glassmorphism), Vanilla JavaScript
- **Veritabanı:** SQLite (Gelecek aşamada entegre edilecek)
- **Stil:** Dark Mode, Emerald Green vurgulu profesyonel tasarım

## ✅ Yapılanlar
1. Proje klasörü oluşturuldu: `MarketBarkodSatis`
2. `package.json` yapılandırıldı ve **Electron** kurulumu yapıldı.
3. **Veri Yönetimi:** Local-first (JSON) tabanlı, güvenilir bir veritabanı yapısı kuruldu.
4. **Kullanıcı Arayüzü:** Premium satış ekranı ve "Hızlı Ürün" paneli hazırlandı.
5. **Modern Modal Sistemi:** `prompt()` yerine şık bir ürün yönetim modalı eklendi.
6. **Mantık (`renderer.js`):** Barkod okuma, sepet hesaplama ve stok takibi tamamlandı.
7. **Excel Entegrasyonu:** `xlsx` kütüphanesi ile dışarıdan toplu ürün aktarma özelliği eklendi.

## 🚀 Sonraki Adımlar
1. **Barkod Yazdırma:** Fiş ve barkod yazıcı desteği.
2. **Raporlama:** Satışların günlük grafiklerle gösterilmesi.
3. **Kategorizasyon:** Ürünlerin kategorilere göre filtrelenmesi.
4. **Yedekleme:** Veritabanının manuel veya otomatik yedeğinin alınması.

## 💻 Nasıl Çalıştırılır?
Kurulum bittiğinde terminale (klasör içindeyken) şu komutu yazmanız yeterli olacaktır:
```bash
npm start
```
