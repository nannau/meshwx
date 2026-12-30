# MeshWX

Weather maps over MeshCore. Ask for a map in a direct message, paste the short code that comes back into the web app,
and it draws the map with no internet.

- `docs/`: the web app, ready to host. It is built from `src/`, so don't edit it by hand.
- `bot/`: the MeshCore bot. `weather.py` answers requests such as `map wind sooke`, and `wx4.py` turns maps into codes.
- `src/`: the web app's source. After a change, run `python3 src/build.py` and push. Phones pick up the new version by themselves.

## Hosting the web app
With GitHub Pages: Settings, Pages, Deploy from a branch, `main`, `/docs`. Any other HTTPS host works too: upload the
contents of `docs/`.

On a phone, open the address with internet. iPhone: in Safari, Share, then Add to Home Screen. Android: in Chrome, menu,
then Add to Home screen. Open it from the new icon once while still online, then try it in airplane mode.

## Running the bot on a Raspberry Pi
You need a Pi with internet, and a radio on USB with MeshCore's "Companion Radio (USB)" firmware. In the Pi's home folder:

    sudo apt update && sudo apt install -y python3-venv python3-numpy unzip
    unzip meshwx.zip && cd meshwx/bot
    python3 -m venv --system-site-packages venv
    venv/bin/pip install meshcore
    venv/bin/python weather.py map wind vic      # real weather, no radio needed
    venv/bin/python bot.py                       # with the radio plugged in; Ctrl+C stops it

To keep it running (change "pi" in meshwx.service first if your user name is different):

    sudo cp meshwx.service /etc/systemd/system/
    sudo systemctl enable --now meshwx
    journalctl -u meshwx -f                      # what it is doing

It answers direct messages only. The limits (20 messages an hour for each person, and so on) are at the top of `bot.py`.

## Requests
| Send | Get |
|---|---|
| `list`, `map wind places` | the map names, the place names |
| `map wind sooke` | all of the next 24 hours, for the piece of the map with Sooke: 1 message |
| `map wind` | all of the next 24 hours, for every piece: up to 8 messages |
| `map wind 6pm` | the whole map at one time: usually 1 message |
| `map wind sooke close` | HRDPS close-up: every 2.5 km cell around Sooke, next 24 hours, up to 6 messages |

Pieces fit together. Ask for another place later and the map fills in.

| Send | Get |
|---|---|
| `map radar`, `map radar vic` | the last hour if it fits, otherwise the newest map |

Close-ups and radar are at most 6 messages and the whole map at most 8 (`MOST` and `WHOLE` in `weather.py`). If an
answer doesn't fit, the bot sends a smaller close-up, then fewer hours. It never averages, smooths or corrects. Times are Pacific and up to 24 hours ahead.
A bot only needs `weather.reply(text)`, which returns the messages to send back.

## What is and isn't raw
- Forecast values are single model cells at every 3rd hour, with Open-Meteo's elevation correction and land-cell
  preference switched off. ECMWF rain is the average of the 3 hours before; HRDPS rain is the hour before.
- The ECMWF cells are its 0.25 degree open data. ECMWF makes those from its finer model, so they are as published,
  not the model's native grid. The top 3 km of the map lies past the last row and shows that row.
- The viewer keeps the two models apart and names the one on screen.
- They are rounded to the step in `variables.json`: 1 knot and 16 directions, 0.5 degrees C, 10% cloud, 0.5 hPa,
  and bands for rain.
- Radar comes as RainViewer's coloured picture, not raw radar data. Each roughly 2 km cell takes the one pixel at its middle.
- The free Open-Meteo service allows 10,000 cells a day and 600 a minute. The whole map is 72 cells and a close-up 432; each is kept until
  the next 3-hour step or model run.

## Adding a variable
Add an entry to `variables.json`, and the same entry to `VARS` in `index.html`. For viewers that don't have it,
send one definition message first: `wx4.define(42, "waves", "Wave height", "m", 0.25)`.

## WX4 format
`WX4.` followed by unpadded base64url, 130 characters at most. Like a puzzle, every message holds one piece of the map
for all of its times, and works in any order and without the others.

| Bytes | Meaning |
|---|---|
| 1 | variable number |
| 3 | first time in 10-minute steps since 2026-01-01 00:00 UTC (high 20 bits), number of times less 1 (low 4 bits) |
| 1 | time between maps (high 4 bits: 10, 20, 30, 60, 120, 180, 360, 720, 1440 minutes), number of pieces (low 4 bits) |
| 1 | bits 0-2: grid (0 = 96x72 latitude/longitude cells, 1 = every 2nd of them, 2 = 90x73 HRDPS cells, 3, 4, 5 = every 2nd, 4th, 8th of them, 6 = 12x6 ECMWF cells of 0.25 degrees, the first centred on 49.25 N, 125 W); bit 3: directions included; bit 4: motion bytes present; bits 5-7: a tag shared by messages sent together |
| 1 | forecast hours for the first time, or 255 for something observed |
| 3 or 2 | which piece: columns and rows as one number (3 bytes for grids 0-3) |
| 2 | signed number added to every value |
| 2 | only with bit 4: speed in km/h, and direction moved towards in 1/256 turns from north, for the last time |
| rest | compressed values, as whole numbers of steps, one time after another |
| 2 | CRC-16/CCITT-FALSE of everything before |

Each time is written the shortest of four ways: fresh, as changes from the time before (two kinds), or "same as before".
The compression loses nothing.

HRDPS cells: rotated pole at 36.0885 N, 65.305 E, 0.0225 degree spacing. `to_cell` and `from_cell` in `wx4.py` convert.

Variable number 0 is a definition: number, step (signed 16-bit), power of ten (signed 8-bit), then `key|name|unit`.
The map is 48.0-49.4 N, 125.0-122.2 W in equal latitude/longitude steps. Directions are where wind blows from, in 16ths.
Codes have a checksum but no signature: anyone can make a valid one.

## Credits
Forecasts: ECMWF open data, and HRDPS from Environment and Climate Change Canada, both via Open-Meteo.com, CC BY 4.0,
free for non-commercial use.
Radar: "Weather data by RainViewer" (rainviewer.com), free for personal, educational and small community use with that
credit. Wind colours follow Windy.com's default scale; not affiliated with Windy. Coastline: Natural Earth 1:10m
(public domain). Label font: Silkscreen (SIL Open Font License).
