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
| Different people, portraits | Similarity 0.13 or less |
| Different people, one crowd photo | 62 usable faces of 40 pixels or more. The closest two people reached 0.48, and 6 of 1,891 pairs reached 0.40, which shows as "possible". None reached 0.55, "strong" |
| Two people searched in that crowd photo | Both found, similarity 0.90 and 0.95. The search photos were cut from the same picture, so a real search scores lower |
| Portraits and small groups | Exact in 2 of 2 group photos (7 and 5 people). One solo portrait counted as 2 |
| Packed crowds | About 390 people estimated in the Sangam photo. The true count is unknown |
| Fire and smoke | 6 of 6 colour photos with obvious fire. Two fainter smoke photos and one engraving were not flagged |
| Aarti lamps | Not mistaken for fire (highest score 0.12, limit 0.90) |
| Fighting | 1 of 3 riot photos. Experimental, do not rely on it |

### Checks on labelled photos

These photos come from [Open Images](https://storage.googleapis.com/openimages/web/index.html) and were not used to choose
the weapon threshold. They are ordinary web photos, mostly clear and close, so cameras will do worse.

| Check | Photos | Result |
| --- | --- | --- |
| Handguns, rifles and shotguns | 40 with a gun | Flagged in 93% |
| Knives, daggers and swords | 40 with a blade | Flagged in 78% |
| False weapon alarms | 80 without a weapon | 4% |
| People, busy scenes | 40 with 17 to 84 marked people | Wrong by 8.6 people on average, usually too low |
| People, quiet scenes | 20 with few people | Wrong by about 1 |

The density model alone counted 232 people in a photo of a fountain with 21, because leaves and flower beds look like heads to it.
Density now counts only within one body height of a detected person, which brought that photo to 27 and left the packed Sangam photo unchanged.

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
