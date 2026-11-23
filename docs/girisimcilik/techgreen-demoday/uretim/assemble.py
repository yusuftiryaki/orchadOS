# Portal tour video: retimes each recorded segment to its target length and
# writes an ffmpeg concat list and the chapter times used by the deck (index.html).
import json, sys
run = sys.argv[1]
targets = {"Parsel karnesi": 6, "Sağlık haritası": 5, "360° gezi": 7.5, "Aynı nokta, başka denetim": 5,
           "3D dünya (LiDAR)": 11, "Budama analizi": 6.5, "Ağaç karnesi": 7, "Hizmet kanıtı": 5}
segs = json.load(open(f"{run}/segments.json"))
lines, chapters, t = [], [], 0.0
for s in segs:
    fr = sorted(s["frames"], key=lambda f: f["t"])
    real = s["end"] - s["start"]
    k = targets[s["title"]] / real
    chapters.append({"title": s["title"], "start": round(t, 2)})
    for i, f in enumerate(fr):
        nxt = fr[i + 1]["t"] if i + 1 < len(fr) else s["end"]
        d = max(0.0, (nxt - max(f["t"], s["start"])) * k)
        if d < 0.001: continue
        lines.append(f"file 'frames/{f['name']}'\nduration {d:.4f}")
        t += d
lines.append(f"file 'frames/{fr[-1]['name']}'")
open(f"{run}/list.txt", "w").write("\n".join(lines) + "\n")
json.dump({"duration": round(t, 2), "chapters": chapters}, open(f"{run}/chapters.json", "w"), ensure_ascii=False, indent=1)
print(round(t, 2), chapters)
