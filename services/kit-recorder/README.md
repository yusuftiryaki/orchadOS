# services/kit-recorder — kitteki Raspberry Pi kayıt servisi

LiDAR'lı tarama kitinde kayıt bilgisayarı Raspberry Pi 4 Model B'dir (elde Pi 5 yok; sahip, 19 Kasım 2026). `orchados-recorder` servisi saha uygulamasına ESP32 kaydedici gibi görünür: aynı BLE servisi, aynı cihaz adı biçimi (`orchados-gnss-XXXX`), aynı komutlar ve aynı `gnss/` dosyaları. Buna şunları ekler:

- Unitree L2'nin nokta bulutu ve IMU'sunun MCAP kaydı (`ros2 bag`),
- ön kontrol (LiDAR, LiDAR kipi, saat, SSD, alıcı) ve atlama,
- kayıt sırasında uyarılar ve LiDAR boşluklarının takibi,
- güç kesintisinden sonra açık kalan oturumun `power_loss` ile kapatılması.

Sözleşme (durum mesajının kit uzantısı, olaylar, `session.json` eklentileri, `lidar/raw/recording.json`): [docs/arayuzler.md](../../docs/arayuzler.md#kit-kaydedicisi-raspberry-pi). Tasarım: [docs/superpowers/specs/2026-11-16-pi-kayit-yazilimi-design.md](../../docs/superpowers/specs/2026-11-16-pi-kayit-yazilimi-design.md).

> **Donanımda kısmen denendi.** Kayıt çekirdeği sahte saat ve sahte kaynaklarla test edildi. PPS henüz Pi'da denenmedi (plan, Task 17). BLE sunucusu, chrony'nin alıcının USB saatine kilitlenmesi ve saha uygulamasıyla ilk gerçek kayıt Pi'da denendi (24 Kasım 2026, aşağıda "İlk gerçek kayıt"). Alıcı tarafı gerçek Radiolink F9P ile denendi (20 Kasım 2026, geliştirme bilgisayarında `gnss-check`; 24 Kasım 2026 Pi'da): ayar ACK alıyor, mesajlar istenen hızda geliyor, USB gecikmesi Pi'da ~39 ms. Kurulum betiği gerçek Pi'da çalıştı (21 Kasım 2026); L2 sürücüsü Pi'da bulut ve IMU yayımlıyor (24 Kasım 2026, aşağıda "L2 sürücüsü"). Aşağıda "donanımda doğrulanır" diye işaretli değerler o denemede kesinleşir.

## Komutlar (geliştirme makinesi)

```bash
uv sync
uv run pytest                     # donanımsız testler (sahte saat, alıcı, LiDAR, SSD)
uv run ruff check . && uv run ruff format --check .
uv run orchados-recorder version
uv run orchados-recorder fake-run /tmp/ssd --session-id S-1 --parcel-id P-12 --seconds 20 --lidar-gap 5
```

`fake-run` donanımsız, BLE'siz bir oturum yazar: `/tmp/ssd/sessions/S-1/` altında `gnss/` (`gnss.ubx`, `events.csv`, `session.json`) ve `lidar/raw/` (`bag/`, `recording.json`). `--lidar-gap` LiDAR'ı o kadar saniye susturur; `events.csv`'de `lidar_lost` ve `lidar_regained` görünür. Sonunda oturum klasörünü ve birkaç sayıyı JSON olarak basar. İşleme hattının ve yükleme aracının testleri için örnek oturum buradan üretilir.

Pi'da servis `orchados-recorder run --config /etc/orchados/recorder.toml` ile çalışır (systemd, aşağıda).

## Alıcı denemesi: `gnss-check`

Alıcıyı, anteni ve kabloyu tek komutla dener. Pi'da da, Linux bir geliştirme bilgisayarında da çalışır (kullanıcı `dialout` grubunda olmalı). Anten açık gökyüzünü görmeli; Pi'da önce servis durdurulur, çünkü portun tek sahibi odur:

```bash
uv run orchados-recorder gnss-check --seconds 300 --out bench.ubx   # geliştirme bilgisayarında

# Pi'da
sudo systemctl stop orchados-recorder
sudo /opt/orchados/kit-recorder/.venv/bin/orchados-recorder gnss-check --out /mnt/orchados-ssd/bench.ubx
sudo systemctl start orchados-recorder
```

Sırasıyla: alıcının kendi çıktısı (3 sn), MON-VER (modül ve yazılım), MON-RF (anten durumu, parazit), kayıt servisinin USB ayarı (`USB_CONFIG`) ile birlikte geçici olarak NAV-SIG, sonra `--seconds` boyunca kayıt. Sonunda NAV-SIG kapatılır. Hepsi alıcının RAM'ine yazılır; güç kesilince alıcı kendi kayıtlı ayarına döner.

| Sonuç | Ne zaman |
| --- | --- |
| **FAIL** (çıkış 1) | MON-VER'e cevap yok ya da modül ZED-F9P değil; ayar ACK almadı; NAV-PVT ya da RAWX beklenen hızın %90'ının altında; SFRBX yok; 3D fix yok; ikinci bantta (L2/E5b) faz veren uydu yok |
| **WARN** | İki bantta faz veren uydu en çok `--min-dual`'ın (10) altında: gökyüzü kısmen kapalı ya da anten zayıf. İlk 3D fix 120 sn'den geç. Sistem saati bir NTP sunucusundayken ölçülen USB gecikmesi chrony'nin `offset`'inden (39 ms) 5 ms'den fazla farklı ([Saat](#saat)) |
| **PASS** (çıkış 0) | Geri kalan her durumda |

Port bulunamazsa çıkış 2. `--json` raporu JSON olarak basar; `--out` ham UBX akışını dosyaya yazar (RINEX'e çevirip PPK denemesi için).

## Dosyalar

| Dosya | Pi'da nereye | Ne yapar |
| --- | --- | --- |
| `setup/install.sh` | — | Kurulum betiği; tekrar çalıştırılabilir |
| `config/recorder.toml` | `/etc/orchados/recorder.toml` | Servis ayarları; bir kez kopyalanır, sonra elle düzenlenir |
| `setup/orchados-recorder.service` | `/etc/systemd/system/` | Kayıt servisi; `Restart=always` |
| `setup/unilidar.service`, `setup/unilidar.env`, `setup/unilidar-params.yaml` | `/etc/systemd/system/`, `/etc/orchados/` | L2'nin ROS 2 sürücüsü; komutu `unilidar.env`'de, parametreleri `unilidar-params.yaml`'da |
| `setup/patches/unilidar_sdk2-*.patch` | `/opt/orchados/ros2_ws/src/unilidar_sdk2`'e uygulanır | L2 sürücüsünün IMU hatalarına iki yama (aşağıda, "L2 sürücüsü") |
| `setup/orchados-ros-exec` | `/usr/local/bin/` | Bir komutu ROS 2 Jazzy ortamında çalıştırır (iki servis de bunu kullanır) |
| `setup/chrony-orchados.conf` | `/etc/chrony/conf.d/orchados.conf` | Saat: alıcının USB zamanı; PPS teli takılıysa PPS |
| `setup/config.txt.append` | `/boot/firmware/config.txt` sonuna | PPS overlay'i (GPIO18) |
| `setup/fstab.append` | `/etc/fstab` | SSD'yi etiketle bağlar (`nofail`) |
| `setup/99-orchados-ssd.rules`, `setup/orchados-ssd-mount.service` | `/etc/udev/rules.d/`, `/etc/systemd/system/` | Açılıştan sonra takılan SSD'yi de bağlar |
| `native/camera/`, `setup/99-orchados-camera.rules` | `/opt/orchados/camera/orchados-camera`, `/etc/udev/rules.d/` | Kamera yardımcısı (C++) ve ona USB erişimi veren udev kuralı (aşağıda, "Kamera") |
| `setup/netplan-orchados-lidar.yaml` | `/etc/netplan/90-orchados-lidar.yaml` | L2 için Ethernet adresi (`192.168.1.2/32` ve yalnız L2'ye giden yol), DHCP de açık |

## Kurulum

İnternet yalnız kurulum sırasında gerekir; sahada Pi internete bağlanmaz. Gizli bilgi gerekmez.

### 1. Kartı yazma

1. Raspberry Pi Imager ile **Ubuntu Server 24.04 LTS (64-bit, arm64)** seçilir. Masaüstü sürümü değil.
2. Imager'ın ayarlarında: makine adı (ör. `orchados-kit-01`), kullanıcı ve parola, SSH açık (tercihen anahtarla), kurulum için Wi-Fi ya da Ethernet.
3. Kart yazılır ve Pi'a takılır.

### 2. İlk açılış

1. Pi açılır; ilk açılışta cloud-init kullanıcıyı ve ağı kurar, birkaç dakika sürer.
2. SSH ile bağlanılır: `ssh <kullanıcı>@orchados-kit-01.local`.
3. Sistem güncellenir ve repo alınır:

```bash
sudo apt update && sudo apt full-upgrade -y && sudo reboot
git clone <orchadOS repo adresi> ~/orchadOS
```

### 3. Kurulum betiği

```bash
sudo ~/orchadOS/services/kit-recorder/setup/install.sh
sudo reboot
```

Betik sırayla şunları yapar; her adım zaten yapılmışsa atlanır, ikinci çalıştırma bir şeyi bozmaz:

1. Paketler: `chrony`, `pps-tools`, `bluez`, derleme araçları. Paket kaynaklarında `noble-updates` yoksa eklenir: bazı Pi imajlarında eksik, o zaman güvenlik güncellemeleri ROS'un istediği `-dev` paketlerinin önüne geçer ve `ros-base` kurulamaz (21 Kasım 2026, ilk Pi).
2. ROS 2 Jazzy (`ros-jazzy-ros-base`, MCAP depolama eklentisi, `ros-dev-tools`).
3. `uv` (sürümü betikte sabit).
4. Servis `/opt/orchados/kit-recorder`'a kopyalanır. Sanal ortam sistem Python'u (3.12) ve `--system-site-packages` ile kurulur, çünkü `rclpy` `/opt/ros`'tan gelir.
5. `/etc/orchados/recorder.toml`, `unilidar.env` ve `unilidar-params.yaml`: yoksa kopyalanır, varsa dokunulmaz.
6. `/boot/firmware/config.txt`: PPS overlay'i ve USB akım ayarı, işaretli bir blok olarak. Yeniden başlatma gerekir.
7. chrony: `conf.d/orchados.conf`. Ubuntu'nun kendi `makestep` satırı yorum yapılır, çünkü dosyada sonra geldiği için bizimkini ezerdi.
8. Bluetooth açılır.
9. SSD: bağlama noktası, fstab satırı, takınca bağlama kuralı.
10. Ethernet: L2 için sabit adres (yeniden başlatınca geçerli olur).
11. journald en çok 200 MB tutar (kök dosya sistemine az yazılsın; kayıtlar yalnız SSD'ye).
12. Kullanılmayan servisler kapatılır: `snapd`, `unattended-upgrades`, `apt-daily` zamanlayıcıları, cloud-init.
13. L2 sürücüsü sabit bir upstream commit'inden alınır, iki yaması uygulanır ve `/opt/orchados/ros2_ws`'de derlenir (`build_unilidar`, aşağıda). Derlenmezse betik geri kalan her şeyi kurar, sonunda açık bir uyarı verir ve 1 ile çıkar.
14. systemd birimleri kurulur, açılır ve başlatılır.

Seçenek: `--skip-lidar-driver` L2 sürücüsünün derlenmesini atlar (ör. L2'siz, yalnız BLE ve GNSS denemesi).

### 4. Denetim

```bash
systemctl status orchados-recorder unilidar chrony bluetooth
journalctl -u orchados-recorder -f          # servis günlüğü
journalctl -u unilidar -f                   # L2 sürücüsü
sudo ppstest /dev/pps0                       # PPS kenarları (yalnız tel takılıysa; saniyede bir satır)
chronyc sources -v                           # GNSS ve PPS kaynakları; seçilenin başında '*' (tel yoksa GNSS)
chronyc tracking                             # saat hatası
findmnt /mnt/orchados-ssd                    # SSD bağlı mı
```

Alıcının kendisinden şüphelenilirse servis durdurulup `gnss-check` çalıştırılır (yukarıda).

Telefonda saha uygulaması `orchados-gnss-XXXX` adlı cihazı görür (`XXXX`: Pi'ın Bluetooth adresinin son iki baytı).

### Güncelleme

```bash
cd ~/orchadOS && git pull
sudo services/kit-recorder/setup/install.sh
```

Betik servisi yeniden başlatır. **Kayıt sürerken çalıştırılmaz:** yeniden başlatma açık oturumu `command` ile kapatır.

## SSD

- Dosya sistemi ext4, etiketi **`ORCHADOS-SSD`**. Bağlama noktası `/mnt/orchados-ssd`, `nofail` ile: SSD takılı değilse Pi yine açılır, servis çalışır, ön kontrolün SSD maddesi geçmez (atlanamaz).
- İlk kez biçimlendirme (SSD'deki her şeyi siler; aygıt adını `lsblk` ile doğrulayın):

```bash
lsblk -o NAME,SIZE,MODEL,LABEL
sudo mkfs.ext4 -L ORCHADOS-SSD /dev/sdX1    # bölüm yoksa önce: sudo parted /dev/sdX mklabel gpt mkpart orchados ext4 0% 100%
sudo mount /mnt/orchados-ssd
```

- Açılıştan sonra takılan SSD de kendiliğinden bağlanır (udev kuralı). Çıkarmadan önce servis durdurulur ve SSD ayrılır: `sudo systemctl stop orchados-recorder && sudo umount /mnt/orchados-ssd`. Kayıt sürerken çıkarılırsa oturum `sd_error` ile kapanır; dosyalar o an yazılamadıysa SSD geri takılınca `gnss/session.json`'a `stop_reason: sd_error` yazılır (`stop` `null` kalır).
- Oturumlar `/mnt/orchados-ssd/sessions/<session_id>/` altındadır (`gnss/`, `lidar/raw/`, kamera sürülmüşse `video/`). SSD'nin kökündeki `kit-camera-state.json` kameranın saatinin Pi'dan son ayarlanışını tutar.

## Pi 4

- **Saat pili yok.** Pi açılışta saati bilmez; chrony ilk GNSS zamanında saati düzeltir (`makestep 1 -1`). Ön kontrolün saat maddesi saat kilitlenmeden geçmez.
- **USB akımı.** Dört USB portu toplam 1,2 A verir; SSD ve alıcı bunu paylaşır. İki saatlik kayıtta SSD'nin kopmadığı `journalctl -k | grep -i usb` ile doğrulanır.
- **Isı.** Soğutucu takılı olmalı. Kapalı kutuda yavaşlama `vcgencmd get_throttled` ile okunur; `throttled=0x0` dışındaki her değer kayıttan sonra incelenir.
- **Besleme.** 5 V, en az 3 A. Gerilim yük altında 5,0 V'un altına inerse Pi yavaşlar ve `get_throttled` bunu gösterir.

## Saat

Kitin saati alıcıdan gelir; PPS teli şart değildir (sahip, 20 Kasım 2026; [tasarım](../../docs/superpowers/specs/2026-11-20-usb-saat-design.md)). Seri portun tek sahibi kayıt servisidir; gpsd kullanılmaz. chrony'de iki kaynak var:

- **`GNSS`:** servisin her NAV-PVT için `/run/chrony.gnss.sock`'a gönderdiği zaman. Tam saniye çözümleri gönderilmez (RXM-RAWX yüzünden ~7 ms geç gelirler). NAV-PVT, çözümden Pi 4'te ~39 ms sonra varır; chrony bunu `offset 0.039` ile düşer (`thresholds.py` `CHRONY_USB_OFFSET_MS`; `test_setup_files.py` ikisinin eşitliğini denetler). PPS teli yokken asıl kaynak budur; chrony'nin hata sınırı 5 ms'nin altındaysa saat **`usb`** sayılır ve ön kontrolden geçer.
- **`PPS`** (isteğe bağlı tel): `lock GNSS`, `prefer`. Tel takılıysa chrony bunu seçer, saat **`pps`** olur.

**Gecikmenin ölçümü.** Gecikme bilgisayara bağlı: geliştirme bilgisayarında ortanca 55 ms (51–63; 20 Kasım 2026), kitin Pi 4'ünde ortanca 38–39 ms (34–48; 24 Kasım 2026, NTP'ye karşı: `gnss-check` 38 ms, kaydedicinin kendi ayarıyla, NAV-SIG'siz, 39 ms). 55 ms'lik ayarla chrony saati ~16 ms ileri götürüyor ve internetliyken GNSS'i NTP'yle çeliştiği için reddediyordu. Başka bir Pi ya da yeni bir alıcı yazılımında bir kez yeniden ölçülür: Pi internete bağlı ve chrony bir NTP sunucusunda iken servis durdurulur, `gnss-check` çalıştırılır. Rapordaki `USB latency` ortancası `offset`'ten 5 ms'den fazla saparsa uyarı verir; o zaman `chrony-orchados.conf`'taki `offset` ile `CHRONY_USB_OFFSET_MS` birlikte güncellenir.

### PPS teli (isteğe bağlı)

- Radiolink F9P'de PPS hiçbir fişte yok; kartın yeşil GPS LED'ini sürüyor ([docs/kit-siparis-listesi.md](../../docs/kit-siparis-listesi.md)). Tel ancak kutu açılıp LED'in seri direncinin modül tarafından lehimlenerek alınır.
- Tel Pi'ın **GPIO18'ine (fiziksel pin 12)** bağlanır; toprak ortak (ör. pin 14).
- Seviye **3,3 V** olmalı; Pi'ın GPIO'su 5 V'a dayanmaz. Tele seri bir direnç (ör. 330 Ω–1 kΩ) konur.

## L2 sürücüsü

- Sürücü: Unitree `unilidar_sdk2` reposundaki ROS 2 paketi (`unitree_lidar_ros2`), `/opt/orchados/ros2_ws`'de `colcon build` ile derlenir. Unitree yalnız Ubuntu 20.04 ve ROS 2 Foxy'yi doğrulamış; **Pi 4'te Jazzy ile derlenmesi doğrulanmadı**, ilk denenecek iş budur (plan, Task 17). Derlenmezse yedek yol, ROS'suz ve SDK'dan doğrudan MCAP yazan küçük bir C++ programıdır; bu durumda ayrı bir tasarım notu açılır.
- Sürüm ve yamalar: kaynak `unilidar_sdk2`'nin `UNILIDAR_COMMIT` commit'idir (v2.0.10, `install.sh`'ta sabit). Derlemeden önce `setup/patches/`'teki iki yama uygulanır; ikisi de ROS 2 düğümünün IMU hatasıdır ve upstream'de açıktır:
  - `unilidar_sdk2-imu-read-once.patch` ([PR #33](https://github.com/unitreerobotics/unilidar_sdk2/pull/33)): düğüm her IMU paketinde `getImuData()`'yı iki kez çağırıyor, ilki paketi tüketiyordu; `/unilidar/imu` listede görünür ama neredeyse hiç mesaj taşımaz. Yama PR'ın bu dosyadaki değişikliğinin aynısıdır.
  - `unilidar_sdk2-imu-quaternion-order.patch` ([#14](https://github.com/unitreerobotics/unilidar_sdk2/issues/14)): SDK'nın kuaternyonu (w, x, y, z) sırasındadır; ROS 1 sürücüsü ve düğümün kendi `unilidar_imu_initial → unilidar_imu` dönüşümü öyle okur, ROS 2'deki `Imu` mesajı (x, y, z, w) diye okuyordu. Not: SDK'nın `example.h`'ı aynı diziyi "(x, y, z, w)" etiketiyle basıyor; sıra masada doğrulanır (aşağıda).

  Yama zaten uygulanmışsa atlanır; ne uygulanıyor ne de uygulanmış görünüyorsa (kaynak başka) derleme yapılmaz. Kurulum, derlemenin hangi commit ve yamalarla yapıldığını `/opt/orchados/ros2_ws/install/.orchados-unilidar`'a yazar; ikisinden biri değişince sürücü yeniden derlenir. Commit ilerletilecekse yamalar yeni commit'e karşı yeniden üretilir ve upstream'de birleşmiş olanlar listeden çıkarılır.
- Yeniden derlemek için: `sudo rm -rf /opt/orchados/ros2_ws/install /opt/orchados/ros2_ws/build && sudo services/kit-recorder/setup/install.sh`.
- Başlatma komutu `/etc/orchados/unilidar.env`'deki `UNILIDAR_CMD`'dir: yalnız sürücü düğümü, `ros2 run unitree_lidar_ros2 unitree_lidar_ros2_node --ros-args --params-file /etc/orchados/unilidar-params.yaml`. Upstream'in `launch.py`'si rviz2'yi de açıyor; ros-base'de rviz2 olmadığı için ilk Pi'da launch başarısız oldu (21 Kasım 2026).
- Parametreler `/etc/orchados/unilidar-params.yaml`'dadır ve hepsi açıkça yazılır, çünkü düğümün kendi varsayılanlarında `lidar_ip` ile `local_ip` yer değiştirmiş. `work_mode: 1` (bit 0): 192°'lik geniş görüş, yani negatif açı kipi ([tarama-kiti.md](../../docs/tarama-kiti.md)); düğüm bunu her açılışta L2'ye yazar. Masada doğrulandı (24 Kasım 2026, L2 masa kenarında): bulutta taban düzleminin altında noktalar var, en düşük yükseliş açısı −6,0° (binde bir dilim; tek tük −6,8°), yani 90° + 6°; kip açık. Kipin yeniden başlatma gerekmeden geçip geçmediği denenmedi (kip 21 Kasım'dan beri L2'de kayıtlı). Değiştirdikten sonra `sudo systemctl restart unilidar`.
- Ağ: L2 Ethernet'ten UDP ile gönderir. Fabrika adresleri L2 `192.168.1.62`, bilgisayar `192.168.1.2` kabul edildi; netplan dosyası Pi'a `192.168.1.2/32`'yi ve yalnız `192.168.1.62`'ye giden yolu ekler. Bütün `/24` verilmez: Pi'ın Wi-Fi'ı da çoğu evde ve ofiste `192.168.1.0/24`'tür; o zaman L2'nin kablosu takılınca SSH ve ağ geçidi trafiği de o kabloya giderdi. Donanımda doğrulandı (24 Kasım 2026): L2'nin kablosu takılıyken Wi-Fi ve SSH etkilenmiyor, L2 `192.168.1.62`'de.
- Konular: `/unilidar/cloud` (`PointCloud2`) ve `/unilidar/imu` (`Imu`); servis bunları ve ham UBX'i (`/orchados/gnss_ubx`) kaydeder. Denetim: `orchados-ros-exec ros2 topic hz /unilidar/cloud`. Adlar farklıysa `/etc/orchados/recorder.toml`'daki `[lidar]` ve bu belge düzeltilir.
- Masa kontrolleri (IMU; LiDAR kayıt adımı IMU'ya dayanır, plan Task 17 Step 3). **Donanımda doğrulanır**; ölçülen değerler buraya yazılır:
  - Hız: `orchados-ros-exec ros2 topic hz /unilidar/imu`. PR #33'te SDK örneğiyle ~250 Hz ölçülmüş. Ölçülen: 249–250 Hz (24 Kasım 2026, yamalı sürücü, Pi 4). Bulut 12,0 Hz, bulut başına ~4 500 nokta (içeride). Bu değer işleme hattının `expected_imu_hz` parametresidir; yamasız sürücüde hız sıfıra yakındır.
  - Kuaternyon sırası: L2 düz ve hareketsizken `orchados-ros-exec ros2 topic echo --once /unilidar/imu`; sonra L2 bilinen bir eksen etrafında ~90° çevrilip tekrar. Mesajdaki dönüşün ekseni ve açısı elle çevrilene uymalı; uymuyor da (x, y, z, w) sırası uyuyorsa kuaternyon yaması geri alınır. Ölçülen (24 Kasım 2026): L2 çalışırken iki yanına ve ters çevrildi; kuaternyondan çıkan yatış (yanlarda ±82°, tersken ±176–179°, dikken ~0°) her duruşta ivmenin gösterdiği eğimle uyuşuyor. Sıra yanlış olsaydı dik dururken 180° görünürdü; yama doğru. Dik eksen etrafındaki çevirme (sapma açısı) ayrıca denenmedi.
  - Yan dururken ivme ([#9](https://github.com/unitreerobotics/unilidar_sdk2/issues/9)): L2 sırayla dik, iki yanı ve ters dururken açılıp hareketsiz bırakılır; her duruşta `linear_acceleration`'ın büyüklüğü ~9,8 m/s² olmalı ve yukarı bakan eksende toplanmalı. Kullanıcılar L2'nin yan açılışta 15–19 m/s² gösterdiğini bildiriyor; bizdeki birimde de öyleyse sonuç buraya yazılır ve kayıt adımının ön ucu için ayrı karar verilir (L2 dik açılır ya da IMU ivmesi kullanılmaz). Ölçülen (24 Kasım 2026, L2 dik açıldı, çalışırken çevrildi; 1 s ortalamalar): dik 10,2–10,6 m/s² (z), yanlar 10,15–10,28 (±y), ters 9,8–10,1 (−z). Hata yönden bağımsız birkaç yüzde: z'de ~+0,2 m/s² sapma, eksenlerde ~%3–4 ölçek; #9'daki 15–19 m/s² yok. Hareketsiz dik dururken z ortalaması ~8 s periyotla 10,2 ile 10,6 arasında gidip geliyor (motor titreşiminin örnekleme hızıyla katlanması olabilir; motor durdurulunca bakılır). Jiroskop durgunken ~0,000 rad/s, hız 248–251 Hz, kayıp yok. Yan dururken açılış (24 Kasım 2026): (−5,8; −7,4; ~0) m/s², büyüklük 9,43–9,56; 15–19 m/s² yok. Aynı açılışta dik çevrilince ~9,9 (yalnız 3 s). Yani büyüklük açılıştan açılışa ~0,6–0,8 m/s² değişiyor (dik açılışta yanlar 10,2–10,3, yan açılışta 9,5); ikinci dik açılışta dik 10,20–10,65 (ortalama ~10,4), ilkiyle aynı: ölçek açılış duruşuna bağlı, dik açılışta tekrarlanabilir (~+%6). Kitte L2 dik monte edilir ve dik açılır. Point-LIO ayarı (`deploy/lidar-frontends/point-lio/config/unilidar_l2.yaml`) yerçekimini 9,81 alır, ivme sapmasını tahmin eder ama ölçeği tahmin etmez; ilk gerçek kayıtlarda bakılır, gerekirse ön uç girdisi oturum başındaki durgun ortalamayla 9,81'e ölçeklenir. Kuaternyonun yatışı açılıştan sonra ~15 s'de oturuyor (−70°'den −90°'ye; Point-LIO kuaterniyonu kullanmıyor).
- Negatif açı kipi: `[lidar] mode_command`, kipi açıp denetleyen bir komuttur (çıkış 0 açık, 3 kapalı, diğerleri bilinmiyor). Boşsa kip denetlenmez ve ön kontrol "bilinmiyor"u geçer sayar. SDK ile yazılabilirse donanımda doldurulur.
- İlk gerçek kayıt (24 Kasım 2026, masada, oda içinde; L2 ayarlı güç kaynağından, anten pencerede sabit): saha uygulamasının geliştirme derlemesiyle (sunucusuz, `field@example.com`) ön kontrol yeşil, saat `usb`. 87 sn: 1041 bulut (12 Hz), 21 670 IMU mesajı (~250 Hz), 5,3 milyon nokta, boşluk ve atlanan bayt yok, iki QR eşlemesi. `recording.json`'da `lidar_mode: "unknown"`: `mode_command` boş olduğu için beklenen; kip sürücünün `work_mode`'uyla açılışta yazılıyor. İşleme hattındaki sonucu [lidar-olcumleri.md](../../docs/lidar-olcumleri.md) §1'de. Öğrenilen: Pi'ın gücü kesilince yeniden açıldı ve anten konnektörü gevşemişti (uygulamada "Konum yok (0 uydu)", chrony alıcının iç saatini ~58 ms farkla reddetti); kitte Pi beslemesi ve anten konnektörü sabitlenir.
- Bekleme (2 Aralık 2026): kayıt yokken servis L2'yi bekletir, telefon bağlanınca döndürür; kurallar [arayuzler.md](../../docs/arayuzler.md#lidarın-beklemesi), kod `standby.py`. Komut tek UDP paketidir (`USER_CMD_STANDBY_TYPE`, L2 `192.168.1.62:6101`), sürücünün yanında gönderilir, kalıcı ayar değildir. `work_mode` bit 4 = 0 olduğu için L2 güç alınca kendiliğinden döner; servis onu 1–2 sn içinde bekletir. Ölçülen: bekletince bulut ve IMU 1–2 sn'de kesilir; döndürünce IMU 1–2 sn, noktalar ~22 sn sonra gelir. Masada L2'yi elle sürekli döndürmek için `[lidar] standby = false`. Uyarı: `true` iken `ros2 topic hz` telefon bağlı değilken boş kalır; bu arıza değildir.
- Sürücü ile kayıt servisi DDS'i yalnız bu makinede konuşur (`ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST`, `orchados-ros-exec`'te).

## Kamera (Insta360 X4 Air)

Kit, USB'ye takılı Insta360 X4 Air'i kendisi sürer: oturum açılınca kaydı başlatır, kapanınca durdurur, kameranın saatini Pi'dan ayarlar ve her saniye bir saat çifti yazar (`video/camera_clock.csv`). İşleme hattı bu çiftlerle videoyu GPS zamanına bağlar, QR kodu gerekmez. QR yalnız kamera yokken ya da ön kontrolde atlandığında kullanılır. Sözleşme: [docs/arayuzler.md](../../docs/arayuzler.md#kit-kaydedicisi-raspberry-pi) "Kamera"; tasarım: [kit-kamera-kontrolu](../../docs/superpowers/specs/2026-12-21-kit-kamera-kontrolu-design.md).

Kamera üreticinin kapalı kaynaklı Camera SDK'sıyla (sürüm 2.1.8) sürülür. Python servisi SDK'yı doğrudan yüklemez: `orchados-camera` adlı küçük bir C++ yardımcısını başlatır ve onunla stdin/stdout üzerinden satır satır JSON konuşur. SDK çökerse yalnız yardımcı ölür; LiDAR ve GNSS kaydı sürer. Yardımcının komutları ve derleme notları: [native/camera/README.md](native/camera/README.md).

### Kurulum

1. **SDK'yı Pi'a kopyalayın.** SDK repoya girmez (lisansı yeniden dağıtıma izin vermez). Üreticiden indirilen aarch64 paketi (`gcc-arm-11.2`) Pi'da `/opt/orchados/insta360-camera-sdk` klasörüne açılır; başka bir yer için `install.sh`'a `ORCHADOS_CAMERA_SDK=<klasör>` verilir.
2. **Kurulum betiğini çalıştırın:** `sudo services/kit-recorder/setup/install.sh --skip-lidar-driver`. SDK klasörü varsa betik yardımcıyı derler (`/opt/orchados/camera/orchados-camera`) ve udev kuralını kurar. Klasör yoksa "camera control off" yazıp geçer; kamera kapalı kalır, kayıt etkilenmez. Derleme başarısızsa uyarı verir ve yine kamerasız sürer. Kayıt sürerken çalıştırılmaz (yukarıda, "Güncelleme").
3. **udev kuralı** (`setup/99-orchados-camera.rules`): kamera "Android ile kontrol" kipindeyken USB kimliği `2e1a:0002`'dir; SDK aygıta libusb ile bağlanır ve aygıt dosyası varsayılan olarak yalnız root'a açıktır. Kural dosyayı `plugdev` grubuna açar. "Dosya aktarımı" kipi (`2e1a:1005`) USB bellek gibi görünür ve kural gerektirmez.
4. **Kamerada** USB kipi olarak **Android ile kontrol** seçilir. Kamera ilk bağlanışta ekranında üç kip sorar; kayıt için bu, aktarım için "Dosya aktarımı"dır. Sonra son seçilen kipi hatırlar: kablo çıkarılıp takılınca sormadan aynı kipte bağlanır (ölçüldü 21 Aralık 2026). Kip kameranın ekranından değiştirilir.

### Ayarlar

`[camera]` bölümü aşağıdaki "Ayarlar" tablosundadır. Ön kontrolün kamera maddesi şunları ister: kamera kontrol kipinde bağlı ve kayda hazırlanmış, kart durumu iyi, boş alan en az `min_free_gb`, pil en az `min_battery_pct` (ya da şarja bağlı), kamera kayıtta değil. Bu madde ön kontrol ekranındaki anahtarla atlanabilir; atlanırsa oturum kamerasız açılır, kamerayı elle başlatmak ve QR göstermek gerekir.

Kaydedici kamerayı boştayken kayda hazırlar (`prepare`: iki lens, normal video, 8K 30): bağlanınca ve her kayıt bittikten sonra. Bu birkaç saniye sürebilir; o sırada kamera maddesi geçmez. Böylece `start_session` yalnız saati ayarlayıp kaydı başlatır ve uygulamanın 3 sn'lik bekleyişine sığar. Kaydedici kameradan dosya silerken ya da önceki bir oturumun kaydını sonradan durdururken `start_session` `busy` döner; birkaç saniye sonra yeniden denenir.

Kamera kayda başlar başlamaz oturumun `video/camera_pending.json`'u yazılır ve `camera_record.json` yazılınca kaldırılır. Güç kesilirse ya da servis çökerse kamera kaydetmeyi sürdürür; kaydedici yeniden açılıp kamerayı kontrol kipinde görünce kaydı durdurur ya da (kamera elle durdurulduysa) dosyaları karttaki listeden bulur ve videoyu oturuma bağlar (`docs/arayuzler.md` "Kamera").

### Yardımcının duman denemesi

Kamera kontrol kipinde takılıyken kayıt başlatmadan yardımcıyı denemek için:

```bash
printf '{"id":1,"cmd":"connect"}\n{"id":2,"cmd":"status"}\n{"id":3,"cmd":"media_time"}\n' \
  | /opt/orchados/camera/orchados-camera
```

Her satıra bir JSON cevabı gelmelidir: `connect` modeli, seri numarasını ve yazılım sürümünü, `status` pili, kart durumunu ve boş alanı, `media_time` kameranın iç saatini (ms) verir. Servis çalışırken kamerayı iki süreç birden açamaz; önce `sudo systemctl stop orchados-recorder`.

### Kayıtları aktar

Kamera kayıt sırasında ~110–130 GB üretir; kontrol kipinde SDK ile indirme ~14 MB/s olduğu için ziyaretin videosu ~2,5 saat sürerdi. "Dosya aktarımı" kipinde karttan okuma ~67 MB/s'dir. Kopyalama, SHA-256 ve doğrulama için yeniden okumayla bir ziyaretin aktarımı 30–60 dk sürer (tahmin; kitte ölçülecek). Bu yüzden videolar ayrı bir adımda, kayıt yokken aktarılır:

1. Kit şarja takılıdır (aktarım 30–60 dk sürer). Saha uygulamasının kit panelinde **Kayıtları aktar** düğmesine basılır (kayıt sürerken düğme yoktur).
2. Uygulama "Kamerada USB kipi olarak Dosya aktarımı'nı seçin" der; ekip kipi kameranın ekranından değiştirir. Kamera son seçilen kipi hatırlar; kabloyu çıkarıp takmak kipi sordurmaz. Kart göründükten sonra bağlama başarısız olursa 10 sn boyunca yeniden denenir. Süre dolarsa aktarım "Kamera Dosya aktarımı kipine alınmadı, süre doldu." ile biter.
3. Kamera kartı `/run/orchados/camera-card` altında **salt okunur** bağlanır; kart hiç yazılmaz. `camera_record.json`'u olan her oturumun `.insv` dosyaları `sessions/<id>/video/` altına kopyalanır ve SHA-256 hesaplanır (`.lrv` önizlemeleri ve `MISC/` alınmaz). Sonra SSD'deki kopya baştan okunup yeniden hash'lenir. Günlük `video/transfer.json`'dır.
4. Bitince uygulama "Kamerayı yeniden Android ile kontrol kipine alın" der. Kamera kontrol kipine dönünce kaydedici doğrulanmış dosyaları (ve aynı adın `.lrv`'sini) SDK ile kameradan siler. Silinmeyi bekleyen dosya sayısı panelde "Kayıtları aktar (N bekliyor)" olarak görünür. Silme yalnız kamera kontrol kipindeyken yapılır, aktarım sırasında yapılmaz: kamera kontrol kipine dönene kadar sıra bekler. Kameranın dosya listesi boş dönerse hiçbir dosya silinmiş sayılmaz; sonra yeniden denenir.
5. **Elle çekilen videolar:** kamera atlanarak açılmış bir oturumda video elle çekildiyse, dosya adındaki başlangıç zamanı oturumun aralığına (en çok 5 dk öncesine kadar) düşen video o oturumla eşlenir. Bunun için kameranın saatinin Pi'dan en az bir kez ayarlanmış olması gerekir; son ayarın zamanı `<ssd>/kit-camera-state.json`'da tutulur. Ayarlanmamış kameranın videoları eşlenmez.

Kablo çekilirse yarım dosya silinir; komut yeniden verilince doğrulanmış dosyalar atlanır. SSD'de boş alan, kopyalanacak boyutu 20 GiB'den az aşıyorsa aktarım başlamaz ("SSD'de yer yok. Önce yer açın."). Diğer hata iletileri: "Kopyalama yarım kaldı. Kablo çekilmiş olabilir.", "Kopyalar doğrulanamadı.", "Kamera kartı bağlanamadı.".

### Kitte ölçümler (2026-12-21)

Kamera Insta360 X4 Air, yazılımı v1.2.12, Pi 4'te USB 3 portunda. Ölçümler deneme programlarıyla yapıldı; kaydedicinin kendisiyle henüz değil.

| Ölçülen | Sonuç |
| --- | --- |
| Bağlanma, durum okuma, saat ayarı, kayıt başlatma, durdurma | ~0,5 sn, ~40 ms, ~30 ms, ~80 ms, ~1,1 sn |
| Başlatma komutundan ilk kareye | 1,27 sn |
| Saat çifti gidiş-dönüşü | 5–30 ms |
| Çiftlerden kurulan doğrunun artığı | ~3 ms rms; sürüklenme −11 ppm |
| `.insv` içindeki zaman | kameranın `media_time` saatiyle aynı (`first_timestamp` µs, jiroskop 1 kHz) |
| Kartı okuma, "Dosya aktarımı" kipinde | 67 MB/s |
| SDK üzerinden indirme, kontrol kipinde | 14 MB/s |
| SDK ile karttan silme | çalışıyor |
| USB kipi | kamera son seçilen kipi hatırlar; kablo çıkarılıp takılınca aynı kipte (~11 sn) geri gelir |

Kaydediciyle henüz yapılmayan denemeler (kamera ve GNSS alıcısı takılıyken):

- (a) 10 dk'lık oturum: `camera_record.json` yazılıyor mu, `camera_clock.csv`'de ~600 satır var mı.
- (b) Kayıt sırasında kablo 10 sn çekilip takılınca: `camera_lost` ve `camera_regained` olayları, kayıt sürüyor mu.
- (c) Kamera boştayken kapatılıp açılınca: kontrol kipinde yeniden bağlanıyor mu.
- (d) "Kayıtları aktar": gerçek süre (doğrulama okuması dahil), sha256 denetimi, kameradan silme.
- (e) İşleme hattı: `camera_clock` ile QR farkı (hedef ≤ 50 ms).
- Yardımcı kapatılınca ya da öldürülünce kaydın durmadığı; `prepare` süresi.

## Ayarlar

`/etc/orchados/recorder.toml` (örnek ve varsayılanlar: [config/recorder.toml](config/recorder.toml)). Bilinmeyen bölüm ya da anahtar servisi başlatmaz (yazım hatası yakalansın). Değiştirdikten sonra: `sudo systemctl restart orchados-recorder` (kayıt yokken).

| Bölüm | Anahtar | Varsayılan |
| --- | --- | --- |
| `[ssd]` | `mount` | `/mnt/orchados-ssd` |
| `[receiver]` | `port` | `auto`: ilk `/dev/serial/by-id/usb-u-blox*` |
| `[lidar]` | `points_topic`, `imu_topic`, `ubx_topic` | `/unilidar/cloud`, `/unilidar/imu`, `/orchados/gnss_ubx` |
| `[lidar]` | `mode_command` | `[]` (denetlenmez) |
| `[lidar]` | `standby` | `true`: kayıt yokken L2 bekler |
| `[lidar]` | `address` | `192.168.1.62:6101` |
| `[robot]` | `topics` | `/maraba/wheel_state`, `/cmd_vel`, `/battery_state`, `/imu/data_raw`, `/maraba/events`; `[]`: robot konusu kaydedilmez |
| `[camera]` | `enabled` | `true`: `false` ise kamera yok sayılır |
| `[camera]` | `helper` | `/opt/orchados/camera/orchados-camera` |
| `[camera]` | `min_free_gb`, `min_battery_pct` | `140` (GB, 10^9 bayt), `30` (şarja bağlıysa aranmaz) |
| `[chrony]` | `sock` | `/run/chrony.gnss.sock` (chrony ayarıyla aynı olmalı) |

### Robot kaydı

Kit MARABA-I üstündeyken robotun konuları aynı `ros2 bag record`'a, LiDAR konularından sonra eklenir: tek oturum, tek saat (kitin GNSS'e bağlı saati). Konu adları ve mesaj türleri [docs/arayuzler.md](../../docs/arayuzler.md#robot-kaydı) "Robot kaydı"nda; adlar `recording.json`'un `robot_topics` alanına yazılır. Robot konuları yayınlamıyorsa `ros2 bag` onları bekler, kayıt yine LiDAR'la sürer.

- **DDS keşfi:** Sürücü ile servis DDS'i yalnız bu makinede konuşur (`ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST`). Robotun bilgisayarı ayrı bir makineyse konular bu ayarla görünmez: `orchados-ros-exec`'in ortamında `ROS_AUTOMATIC_DISCOVERY_RANGE=SUBNET` (ya da `ROS_STATIC_PEERS=<robotun adresi>`) ve robotla aynı `ROS_DOMAIN_ID` gerekir. Bu ayar donanımda denenmedi.
- Robot yokken (elle taşınan kit) liste boş bırakılabilir; boş değilse de kayıt bozulmaz, MCAP'te o konular olmaz.

## Servis

- `orchados-recorder.service` root olarak çalışır (BlueZ reklamı, alıcının seri portu, `/sys/class/pps`, chrony soketi). `After=unilidar.service chrony.service bluetooth.service` ve SSD'nin bağlama birimi (`mnt-orchados\x2dssd.mount`, yalnız sıralama); bunlardan biri başlamasa ya da SSD takılı olmasa da servis çalışır, eksik olan ön kontrolde görünür.
- `Restart=always`: servis çökerse 2 sn sonra yeniden başlar. Açık bir oturum varsa onu `power_loss` ile kapatır ve **kendiliğinden yeni kayıt başlatmaz**. Bu denetim SSD her bağlandığında (açılışta ya da sonradan takılınca, kayıt yokken) yapılır; aynı `session_id` ile yeniden başlatma `session_exists` alır. Kayıt sürerken BLE bağlantısının kopması kaydı durdurmaz.
- `ros2 bag` kayıt sırasında ölürse oturum sürer: servis onu artan aralıklarla (2, 4, 8, … en çok 60 sn) yeniden başlatır, her seferinde `lidar/raw/` altında yeni bir klasöre (`bag.1/`, `bag.2/`, …); `events.csv`'de `sd_error`/`lidar_write` ve `lidar_bag_restart` görünür ([docs/arayuzler.md](../../docs/arayuzler.md#lidarrawrecordingjson)).
- `systemctl stop` (SIGTERM) açık oturumu `command` ile kapatır; servis beklenmedik bir hatayla sona ererse hata günlüğe yığın iziyle yazılır ve açık oturum `service_error` ile kapanır. `KillMode=mixed`: SIGTERM yalnız servise gider; servis `ros2 bag`'i SIGINT ile durdurur, böylece son MCAP parçası düzgün kapanır.
- Günlükler: `journalctl -u orchados-recorder` (son açılıştan beri: `-b`, canlı: `-f`).

## Ofiste: SSD'nin işleme istasyonuna alınması

SSD işleme istasyonuna takılır ve oturum ham veri deposuna yüklenir ([services/ingest](../ingest/)):

```bash
uv run orchados-ingest push /media/<kullanıcı>/ORCHADOS-SSD --session-id <session_id>
```

Pi'daki `sessions/<session_id>/` klasörü oturum klasörünün köküne olduğu gibi gider (`gnss/...`, `lidar/raw/...`); ESP32 kartındaki gibi `gnss/` altına kopyalanmaz ([docs/arayuzler.md](../../docs/arayuzler.md#kit-kaydedicisi-raspberry-pi)). Yükleme aracının SSD düzenini (`kit-ssd`) tanıması plan Task 12'dedir. SSD'deki bir oturum ancak yüklemesi `orchados-ingest verify <session_id> --deep` ile doğrulandıktan sonra silinir.
