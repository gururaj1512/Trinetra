# Features

Screenshots come from the running app. People in them are from openly licensed photos
([sources](../backend/tests/fixtures/SOURCES.md)), and all names and phone numbers are invented.
The firearm photo in the footage and monitoring pictures is by Evdpnl,
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0), resized and placed inside a video frame.

## Lost & Found

1. A family reports a missing person, or a camp reports someone found, with up to four photos.
2. The photo is checked at once. If it shows several people, the reporter taps the right face.
3. The face is compared with every open report of the other kind, with uploaded footage and with cameras.
4. Staff see possible matches side by side, and confirm or reject each one.
5. The family follows the report with its reference and private code. They see confirmed matches only.

![Choosing the right face in a group photo](images/faces.webp)
![Reviewing matches](images/review.webp)

Families can withdraw a report at any time, which deletes the photos and face data immediately.

## Map and routes

Search, tap or use your location. Walking and cycling routes that pass zones with recent high crowding are placed lower.
Layers show hospitals, pharmacies, police, toilets, water, temples, ghats and stations from OpenStreetMap,
and medical camps added by staff.

"Save the map" keeps 12 km around the event, the place lists and the last route on the device, about 15 MB.
They then open without a connection. Finding a new route still needs one. The page shows when the map was saved, and can update it.

![Map with a route](images/map.webp)

## Sacred sites

![Sacred sites](images/sites.webp)

## Family tracking

One person creates a group and shares its code. Members who share their location see each other, and get a warning when
someone is farther than the chosen distance. Position error is allowed for, so a weak GPS signal does not raise false warnings.
Sharing works only while the page is open.

![Family group](images/family.webp)

## Conditions

Weather, river flow, recent earthquakes and crowding each get a level. The overall level is the worst of them.
If a source cannot be reached, the page says so or shows the age of the last value. It never fills in a made-up number.

![Conditions](images/disaster.webp)

## SOS and medical dashboard

A request carries a location, a phone number and the kind of help needed. Staff accept it, assign an ambulance and record its progress.
The person sees each step.

![SOS on a phone](images/phone.webp)
![Medical dashboard](images/medical.webp)

## Analyse footage

One upload runs any mix of four checks in a single pass: crowd size, weapons, fire and fighting, and missing people.

![Analysis result](images/analysis.webp)

## Monitoring

Cameras can be the staff member's own device or a network stream. A device sends one still picture every five seconds, not video.
Alerts are not repeated while one is open, and crowd alerts clear themselves when the crowd thins.

![Monitoring](images/monitoring.webp)

The camera picture here is a still photo played as a camera feed.

## Assistant, voice and languages

The assistant answers in English and Hindi from live data. With an optional free Gemini key it can answer in more languages.
Voice navigation and spoken answers use the browser, so they depend on the browser and need microphone permission.
The language menu translates pages with Google Translate, which loads only after a language is chosen.
Names, phone numbers and notes in reports are excluded from translation.

![Assistant](images/assistant.webp)

## Changes from the first version

| Before | Now |
| --- | --- |
| Crowd counts from edges and texture | People detection, plus a density model for dense crowds |
| Random traffic, floods, satellite and weather fallbacks | Real sources, or "not reachable" |
| Gun boxes at fixed places | Boxes from an open detection model |
| Temples and phone numbers made up for another city | OpenStreetMap places around the Sangam |
| One photo against one video | Many photos, reports, footage and cameras together |
| No sign-in | Separate control room and medical roles |
| "Emergency access clear" from an image | Removed, because a picture cannot show it reliably |
