# Models and measured accuracy

| Task | Model | Licence | Size |
| --- | --- | --- | --- |
| Face detection | YuNet | MIT | under 1 MB |
| Face comparison | SFace | Apache-2.0 | 37 MB |
| Person detection | YOLOX-s | Apache-2.0 | 34 MB |
| Dense crowd counting | DM-Count | MIT | 86 MB |
| Weapons | OWL-ViT, 8-bit | Apache-2.0 | 155 MB |
| Fire and fighting | CLIP image encoder, 8-bit | MIT | 89 MB |

`python -m app.vision.models` downloads them and checks each file's hash.

## What was measured

These are small checks on 48 openly licensed photos, made to choose thresholds. The same photos were used for choosing and checking,
so expect lower accuracy on real cameras. They are not a benchmark.

| Check | Result |
| --- | --- |
| Same person, different photos | Similarity 0.61 to 0.84 (5 photos of 2 people) |
| Different people | Similarity 0.13 or less |
| Portraits and small groups | Exact in 2 of 2 group photos (7 and 5 people). One solo portrait counted as 2 |
| Dense crowds | About 116 to 704 people estimated. True counts are unknown |
| Firearms | Found in all 4 photos, and in all 8 versions shrunk into a wide frame |
| Museum knives | Found in all 3 photos, but not at every size |
| False weapon alarms | None in photos without weapons |
| Fire and smoke | 6 of 6 colour photos with obvious fire. Two fainter smoke photos and one engraving were not flagged |
| Aarti lamps | Not mistaken for fire (highest score 0.12, limit 0.90) |
| Fighting | 1 of 3 riot photos. Experimental, do not rely on it |

## Known limits

- **Faces.** Thresholds are 0.40 for possible and 0.55 for strong. Matching gets worse with small, turned, covered or blurred faces,
  with children's photos that are years old, and between relatives. Error rates also differ between groups of people, and this was not measured here.
  A person must confirm every match.
- **Crowds.** The density model gives less weight to large faces close to the camera. A single camera cannot see hidden people.
  Without a ground area the level depends only on the number of people in view (50, 200 and 500). With an area it uses people per square metre (2, 4 and 5).
  Set the area where you can. The same crowd can be "high" without it and "low" with it.
- **Weapons.** Small, distant or hidden weapons are missed. Sticks, tools and phones may be flagged.
- **Staffing.** Suggested numbers use fixed ratios (1 officer per 100 people, 1 medic per 500). They are not an official standard.
- **River.** GloFAS is a global model with cells of about 5 km. It does not give the water level at a ghat.
