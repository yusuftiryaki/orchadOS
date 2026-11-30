# CVAT: salkım etiketleme

Verim tahmininin tespit modeli (İP18 Faz 2) için ağaç kesitlerindeki salkımlar CVAT'ta kutuyla etiketlenir. CVAT açık kaynaklıdır ve kendi makinemizde Docker ile çalışır. Kurallar ve etiketleme protokolü: [docs/verim-tahmini.md](../../docs/verim-tahmini.md) §4, "Etiketleme".

## Kurulum

```bash
deploy/cvat/cvat.sh up          # sabit sürümü (CVAT_VERSION, vars. v2.83.0) ~/.orchados/cvat/ altına indirir ve başlatır
deploy/cvat/cvat.sh superuser   # yönetici hesabı (bir kez)
deploy/cvat/cvat.sh status      # konteynerler
deploy/cvat/cvat.sh down        # durdurur; veriler kalır
```

Arayüz: http://localhost:8080. Başka makineden erişim için `CVAT_HOST=<adres>` ile başlatılır.

CVAT'ın kaynakları repoya girmez (`ORCHADOS_CVAT_DIR`, vars. `~/.orchados/cvat/<sürüm>`). Görüntüler, etiketler ve veritabanı `cvat_*` adlı Docker birimlerinde durur. Saha görüntüsü olduğu için bu birimler ve partiler repoya girmez. Yedekleme: CVAT'ın kendi "Backup" dışa aktarımı ya da birimlerin yedeği.

## Akış

1. **Parti hazırlama** (`services/pipeline/`):

   ```bash
   uv run orchados-pipeline yield labels export <kesit çalıştırması>... --out ~/etiket/parti-01 --limit 300 --prelabel
   ```

   Klasöre üç şey yazılır:
   - `images/`: kesitler, düz ve benzersiz adlarla.
   - `annotations.zip`: CVAT'ın COCO 1.0 biçimi. `--prelabel` verilirse renk tespitinin kutularıyla dolu gelir.
   - `manifest.json`: hangi görüntünün hangi çalıştırma, ağaç ve yön olduğu.

   `--limit` kesitleri ağaçlara yayarak seçer.

2. **CVAT'ta proje ve görev:**
   - Proje bir kez açılır. Tek etiket vardır: `nut_cluster`, tipi dikdörtgen.
   - Her parti bir görevdir. Görev açılırken `images/` içindeki dosyalar yüklenir.
   - Ön etiket isteniyorsa: görev menüsünden "Upload annotations" → "COCO 1.0" → `annotations.zip`.

3. **Etiketleme:** Kurallar [verim-tahmini.md](../../docs/verim-tahmini.md) §4'te. Kısaca: görüntüdeki her görünen salkım kutulanır. Komşu ağacınki de, yarısı yaprak arkasında kalanı da kutulanır. İç içe salkımlar ayırt edilebiliyorsa ayrı ayrı kutulanır.

4. **Dışa aktarma ve içe alma:**
   - CVAT'ta görevden "Export annotations" → "COCO 1.0" ile zip indirilir.
   - Sonra:

   ```bash
   uv run orchados-pipeline yield labels import <indirilen.zip> --batch ~/etiket/parti-01   # labels.json
   uv run orchados-pipeline yield labels eval ~/etiket/parti-01                            # label_eval.json
   ```

   `labels.json` (`orchados.cluster_labels/1`) etiketleri görüntünün SHA-256'sıyla tutar. `eval`, renk tespitinin bu etiketlere göre kesinliğini ve duyarlılığını verir.

Etiketlerin veritabanına yazılması ve tespit modelinin eğitimi Faz 2'nin işidir.

**Durum (23 Kasım 2026):** `cvat.sh` sözdizimi denetlendi ama CVAT bu makinede henüz çalıştırılmadı. COCO dosyaları CVAT'ın dışa aktarım biçimine göre yazıldı ve testlerde bu biçimle sınandı. İlk gerçek parti, CVAT'a yükleme ve CVAT'tan dışa aktarma adımlarını ayrıca doğrulamalı.
