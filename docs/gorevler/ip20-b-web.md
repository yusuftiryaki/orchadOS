# İP20-B Kural motoru ve ops ekranları

Sözleşme: [calisma-takvimi.md](../calisma-takvimi.md) §3 (girdi), §5–6; kurallar [uzman-ajan-onerileri.md](../uzman-ajan-onerileri.md) bölüm 9 (bağlayıcı; formül, eşik, kod ve metinler birebir). Dal `claude/ip20-b-web`, taban `origin/claude/ip20-tahmin`; PR **`claude/ip20-tahmin`'e** (komut A görevindeki gibi). Birleştirme, `main`'e gönderme, force-push yok. Soru sorma, karar ver; kararları PR'da listele.

**Yollar:** `apps/web/**` (`src/lib/database.types.ts` ve `src/lib/forecast-edge/` hariç; onlar A'nın).

1. `src/lib/workability/`: parametreler, gün doğumu ve batımı (bağımlılık eklemeden), saat serisi (`recent` + `steps`), çamur, saat kuralları, güne çevirme, neden metinleri (`i18n/messages/workability.ts`). Her kural için ve sınır değerlerde Vitest; uzman bölümündeki örnekler (25 mm sonrası gün sayıları) birer test. Saat dilimi `Europe/Istanbul`, çalıştığı makinenin saat diliminden bağımsız.
2. `work_forecast` okuyucu (Zod ile doğrula, hata ya da fonksiyon yoksa "Tahmin yok"; sayfa çalışmaya devam eder).
3. Gün şeridi bileşeni, hizmet ve ziyaret sayfalarına; `/operasyon/hava` sayfası, menü ve panodaki sayı. `docs/tasarim-sistemi.md`; klavye, ekran okuyucu, telefon.
4. Entegrasyon ve bir Playwright senaryosu A birleşince (`record_weather_forecast`'ı servis rolüyle çağıran yardımcı, `testing.purge_forecast`). A birleşene kadar yalnız birim testleri; koordinatör A'nın birleştiğini bildirir, o zaman `git merge origin/claude/ip20-tahmin`.

**Doğrulama:** `pnpm web:lint`, `pnpm web:test`, `pnpm web:build`, eklenen e2e. Yerel Supabase A'nındır; A birleşene kadar kullanma, sıfırlama yapma.
