"""MeshWX bot: answers direct messages on MeshCore with weather map codes.

    python3 bot.py                 finds the radio on USB by itself
    python3 bot.py /dev/ttyACM0    or name it

The radio needs MeshCore's "Companion Radio (USB)" firmware. Only direct messages are answered, never channels,
and only ones that start with map, list or help. Needs: pip install meshcore, and numpy.
"""
import asyncio
import glob
import logging
import sys
import time

from meshcore import EventType, MeshCore

import weather

EACH_HOUR = 20              # most messages sent to one person in an hour
WAITING = 5                 # most requests in the queue; more are turned away
PAUSE = 3                   # seconds between messages, so others can use the air
ADVERT_HOURS = 12           # how often the bot announces itself, so people can find it
HELP = "MeshWX weather maps. Send: map wind sooke, map wind, map wind 6pm, map radar, or list. Paste the codes into MeshWX."
log = logging.getLogger("meshwx")


class Bot:
    def __init__(self, mc):
        self.mc, self.queue, self.sent, self.seen = mc, asyncio.Queue(WAITING), {}, {}

    async def heard(self, event):
        """A direct message came in."""
        p = event.payload
        who, text = p["pubkey_prefix"], (p.get("text") or "").strip()
        words = text.lower().split()
        if p.get("txt_type", 0) != 0 or not words or words[0].lstrip("!/") not in ("map", "list", "help"):
            return                                              # stay quiet: it may be another bot
        now = time.time()
        self.seen = {k: t for k, t in self.seen.items() if now - t < 600}
        key = who, p.get("sender_timestamp"), text
        if key in self.seen:
            return                                              # the same message, sent again by a retry
        self.seen[key] = now
        if self.queue.full():
            log.info("queue full, dropped %s from %s", text, who)
            return
        self.queue.put_nowait((who, " ".join(words).lstrip("!/")))

    def left(self, who):
        now = time.time()
        self.sent = {w: r for w, t in self.sent.items() if (r := [x for x in t if now - x < 3600])}
        return EACH_HOUR - len(self.sent.get(who, []))

    async def answer(self, who, text):
        contact = self.mc.get_contact_by_key_prefix(who)
        if contact is None:
            await self.mc.commands.get_contacts()
            contact = self.mc.get_contact_by_key_prefix(who)
        if contact is None:
            log.warning("%s isn't in the radio's contacts, can't answer", who)
            return
        left = self.left(who)
        if left <= 0:
            log.info("%s is over the hourly limit", who)
            return
        try:
            codes = [HELP] if text.startswith("help") else await asyncio.to_thread(weather.reply, text)
        except Exception:
            log.exception("could not answer %r", text)
            codes = ["Sorry, I can't get the weather right now. Try again in a few minutes."]
        if len(codes) > left:
            codes = [f"That needs {len(codes)} messages and you have {left} left this hour. Name a place to get just 1: map wind sooke"]
        log.info("%s asked %r: %d message(s)", contact.get("adv_name") or who, text, len(codes))
        for n, code in enumerate(codes, 1):
            self.sent.setdefault(who, []).append(time.time())
            if await self.mc.commands.send_msg_with_retry(contact, code) is None:
                log.info("message %d of %d wasn't confirmed, stopping", n, len(codes))
                return                                          # out of reach: don't fill the air
            await asyncio.sleep(PAUSE)

    async def work(self):
        while True:
            who, text = await self.queue.get()
            try:
                await self.answer(who, text)
            except Exception:
                log.exception("failed to answer %s", who)

    async def announce(self):
        while True:
            await self.mc.commands.set_time(int(time.time()))
            await self.mc.commands.send_advert(flood=True)
            await asyncio.sleep(ADVERT_HOURS * 3600)


def find_radio():
    ports = sorted(glob.glob("/dev/serial/by-id/*")) or sorted(glob.glob("/dev/ttyACM*") + glob.glob("/dev/ttyUSB*"))
    if len(ports) != 1:
        sys.exit("No radio found on USB." if not ports else "More than one USB device. Name one:\n  " + "\n  ".join(ports))
    return ports[0]


async def main():
    port = sys.argv[1] if len(sys.argv) > 1 else find_radio()
    mc = await MeshCore.create_serial(port)
    if mc is None:
        sys.exit(f"No answer from {port}. Is it running the Companion Radio (USB) firmware?")
    log.info("connected to %s on %s", (mc.self_info or {}).get("name", "the radio"), port)
    await mc.ensure_contacts()
    bot, gone = Bot(mc), asyncio.Event()

    async def lost(_):
        gone.set()
    mc.subscribe(EventType.CONTACT_MSG_RECV, bot.heard)
    mc.subscribe(EventType.DISCONNECTED, lost)
    await mc.start_auto_message_fetching()
    tasks = [asyncio.create_task(x) for x in (bot.work(), bot.announce(), gone.wait())]
    await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
    sys.exit("Lost the radio.")                                 # the service starts the bot again


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
