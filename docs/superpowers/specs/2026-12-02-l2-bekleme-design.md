# L2'nin kayıt yokken beklemesi (kısa tasarım)

Tarih: 2 Aralık 2026. Durum: onaylandı (sahip, 2 Aralık 2026).

## Neden

L2 güç alınca kendiliğinden döner; sürücü onu durdurmaz. Kayıt yokken gürültü, ~10 W tüketim ve motor yıpranması vardır. Sahip, tarama yokken L2'nin durmasını istedi.

**Hedef değil:** L2'nin kalıcı ayarları (`work_mode`, otomatik bekleme) değişmez. Saha uygulaması ve BLE protokolü değişmez.

**Olmaması gereken:** Kayıt sürerken L2'nin durdurulması.

## Ölçüm (2 Aralık 2026, kitin L2'si)

- Bekletme ve döndürme tek UDP paketidir (`USER_CMD_STANDBY_TYPE`, 1 beklet, 0 döndür); SDK'sız gönderilen paket de çalışır, sürücünün yanında gönderilebilir.
- Bekletince bulut ve IMU 1–2 sn içinde kesilir, ağ bağlantısı kalır. Döndürünce IMU 1–2 sn, **noktalar ~22 sn** sonra gelir (bir ölçüm).
- Saha uygulaması bir komutu 3 sn bekler ve ön kontrol canlı LiDAR verisi ister.

## Yollar

- **A. Telefon bağlıyken dönsün (seçildi):** uygulama ve protokol değişmez, ön kontrol çalışır; telefon bağlıyken ses çıkar.
- **B. Uygulamaya "hazırla" komutu:** yalnız ön kontrol ekranında döner; uygulama ve protokol değişir.
- **C. Yalnız kayıt sırasında:** en sessiz; ön kontrol ve başlatma değişmeli, ~22 sn kalkış 3 sn'lik komuta sığmaz.

## Davranış

- Dönme istenen durumlar: kayıt sürüyor; telefon bağlı (durum bildirimine abone); bağlantı kesileli 60 sn olmadı; kayıt biteli, telefon bağlıyken 5 dk, değilken 60 sn olmadı. Servis açılınca istenmez.
- 5 dk dolup durduktan sonra telefon bağlı kaldıysa: `start_session` L2'yi döndürür ve L2 hazır olana kadar `precheck_failed` döner; yeniden bağlanmak da döndürür.
- İsteniyor ve 2 sn'dir veri yoksa `start`, 5 sn'de bir yinelenir. IMU gelip 40 sn'dir nokta gelmiyorsa `start`, 40 sn'de bir yinelenir (kalkış ~22 sn).
- İstenmiyor ve veri geliyorsa `stop`, 5 sn'de bir yinelenir. Kayıt sürerken `stop` gönderilmez.
- `[lidar] standby = false` özelliği kapatır; `[lidar] address` L2'nin adresidir.

Bekletmeden sonraki ilk bulut, bekletmeden önce başlamış bir turun noktalarını ve damgasını taşıyabilir (83 sn eski damga görüldü); kayıt noktalar aktıktan sonra başladığı için bu bulut kayıttan önce kalır.
