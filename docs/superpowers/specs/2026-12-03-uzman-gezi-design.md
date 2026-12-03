# Uzman için bahçe gezisi: panorama, 3D dünya, haritadan iniş

3 Aralık 2026 · Durum: uygulandı (`claude/uzman-gezi`; plan: [2026-12-03-uzman-gezi.md](../plans/2026-12-03-uzman-gezi.md))

## Amaç

Uzman, öneride bulunabilmek için sahibin gördüğü her görseli görmeli. Bugün uzman panoramayı yalnız envanter onayında (tek yuva), 3D dünyayı yalnız bir ağacı incelerken açabiliyor. Sahibin 360° gezisi (Street View benzeri gezinme, zaman yolculuğu, ağaç işaretçileri), haritadan iniş, 3D dünyada yürüme ve su akışı uzmanda yok.

Sahip kararı (3 Aralık 2026): uzman bahçe içinde panorama ve 3D gezi yapabilmeli ve geçmişi canlandırabilmeli. Geçmişi canlandırma ayrı iş; bu iş onun açılacağı yeri hazırlar.

## Hedefler

1. **Uzman gezisi:** `/uzman/parsel/[parcelId]/gezi`. Sahibin gezisiyle aynı görüntüleyici: panorama gezinmesi, harita, zaman yolculuğu, ağaç karnesine geçiş, "3D dünya", haritadan iniş, su akışı.
2. **İncelemedeki ziyaretler de görünür.** Uzman onaylamadan önce bakar. Ziyaret seçicide yayımlanmış ve incelemedeki ziyaretler birlikte listelenir; incelemedekiler "İncelemede" etiketiyle ayrılır.
3. **Giriş noktaları:**
   - uzmanın parsel sayfasında "Bahçe gezisi" düğmesi;
   - ziyaret incelemesinde "Bu ziyareti gezide aç";
   - ağaç incelemesinde "Gezide bu ağaca git".
4. **Ops da açabilir.** Aynı sayfa ops için `/operasyon/parsel/[parcelId]/gezi`. Ops parsel sayfasında düğme.

## Hedef dışı

- Sahibe özel eylemler: soru sorma, hizmet talebi, izleyici daveti. Uzman gezisinde görünmez.
- Geçmişi canlandırma (sonraki iş).

## Başarısızlık sayılır

- Sahibin, incelemedeki bir ziyaretten görüntü ya da veri görmesi. Sahip yolu değişmez. Uzman yolu personel yetkisiyle okur.
- Uzman gezisinin, imza kotası ya da görüntü sayısı yüzünden sahibin kotasını tüketmesi. Personel imzası ayrı yoldan gider (`lib/lidar/staff.ts`, [3d-dunya.md](../../3d-dunya.md) §9).

## Yaklaşımlar

1. **Seçilen: aynı `Tour` bileşenini bir "kip" ile kullanmak.**
   - `getTour(supabase, parcelId, { audience: "staff" })`:
     - personelde ziyaret listesi `published` ve inceleme durumlarını içerir; ziyaret satırına bir `inReview` bayrağı eklenir;
     - sahipte bugünkü davranış aynen kalır.
   - İmza `signTourImages` yerine personel imzasıyla (`signStaffTourImages`), mevcut personel imza yolunu kullanarak.
   - `Tour`, `audience` özelliğine göre sahibe özel düğmeleri gizler.
   - Yeni tablo yok. Yetki: personel zaten bu satırları ve dosyaları okuyor; gerekirse en dar migration (`20261206200000_staff_tour`).
2. **Elenen: uzmana ayrı bir görüntüleyici.** İki görüntüleyicinin bakımı ve davranış farkı.
3. **Elenen: uzmanı sahip yoluna "izleyici" olarak eklemek.** Yetki modelini bulandırır, incelemedeki ziyaretleri göstermez.

## Kararlar

- **Rol denetimi:** Sayfa uzman ve ops için `requireSection("uzman")` / `requireSection("operasyon")`. Organizasyon üyeliği satır yetkisiyle denetlenir.
- **İncelemedeki ziyaret:** "İncelemede" etiketi; kart ve bulgu metinleri taslak olabilir. Panelde "Bu ziyaret henüz yayımlanmadı" uyarısı.
- **Personel imzası:** Görüntü başına sınır ve süre, sahibinkiyle aynı değerler. Kayıt `personel` imzası olarak tutulur (§9).
- **Testler:**
  - entegrasyon: uzman incelemedeki ziyaretin panoramasını imzalar; sahip aynı ziyareti göremez; başka org'un uzmanı 42501 alır;
  - birim: kip davranışı, düğme görünürlüğü;
  - tarayıcı: uzman gezisi açılır, 3D dünyaya geçer.
- **Dokümanlar:**
  - [panorama-gezi.md](../../panorama-gezi.md): görüntüleyiciler tablosuna uzman ve ops gezisi;
  - [3d-dunya.md](../../3d-dunya.md) §9: personel gezisi;
  - [kullanim-kilavuzu.md](../../kullanim-kilavuzu.md): uzman bölümü;
  - [haritalar.md](../../haritalar.md).

## Kurucuya kalanlar

Düğme yerleşimi; `Tour` içindeki sahibe özel öğelerin listesini çıkarmak; personel imza yolunun tur görüntülerine genişletilmesi.
