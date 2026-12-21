# Emek Örgü
Emek Örgü, el emeği örgü modellerini yalnızca fotoğraflarla gösteren, her gece kendini yenileyen bir galeri uygulamasıdır.
Toplayıcı çalışmak için `RAVELRY_USER` ve `RAVELRY_PASS` ortam değişkenlerini ister.
Veriyi toplamak için: `npm run collect` (ilk dolum için `npm run seed`).
Siteyi yerelde açmak için: `npm run serve`.
Testleri çalıştırmak için: `npm test`.
Gece işi: her gün 00:00 UTC'de (GitHub Actions) testleri çalıştırır, `node collector/run.js` ile veriyi toplar ve değişen `site/data` dosyalarını `main` dalına işler.
Ardından `site` klasörü GitHub Pages'e yayınlanır; Ravelry bilgileri depo gizli anahtarlarında (`RAVELRY_USER`, `RAVELRY_PASS`) durur.
Elle çalıştırmak için: `gh workflow run nightly` (isteğe bağlı `-f budget=600 -f seed=3`).
