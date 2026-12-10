#!/usr/bin/env python3
"""SNAP platform helper for the production iMac.

    python3 snap-helper.py setup URL         # save the platform address and this computer's key
    python3 snap-helper.py run [--dry-run]   # one check: make folders, count, report, then team QA
    python3 snap-helper.py qa [--dry-run]    # only the team folder QA; --dry-run changes and sends nothing
    python3 snap-helper.py teams [--dry-run] # only the Teams board listing; --dry-run sends nothing
    python3 snap-helper.py teams-run         # the listing, then any check a person asked for ("Check now")
    python3 snap-helper.py install [MINUTES] # run every MINUTES (default 5) via launchd, and the listing every minute
    python3 snap-helper.py status
    python3 snap-helper.py uninstall

Each run asks the platform which jobs to look at, then:

1. For each job that started production after this computer was connected,
   makes PHOTO IMPORT/<YY Job>/ from ~Job_Folder_Template with
   Session <Job>/ inside it from ~Session Template (the .cosessiondb renamed
   to match). It never overwrites, moves or deletes anything, and leaves a job
   alone once its folder exists. This takes over job-folders.py.
2. Counts image files: per part folder in the job folder, in the Capture One
   session, and in the NAS copy at /Volumes/SNAP Photo/PHOTOS/<YY Job>/. For
   the NAS copy it also counts the files in each other folder (TEAMS, MAKEUPS
   and so on) and in each folder directly inside those (TEAMS/JPEG, TEAMS/PNG,
   TEAMS/PSD, TEAMS/QA). It keeps counting while the job is in production.
3. Sends the platform those counts with the folder names, whether the session
   and the NAS folder exist, and whether a verify receipt is there.

4. Team folder QA, for each job whose QA step is open on the platform: once
   the cut-outs in <NAS job folder>/TEAMS/PNG/<team>/ have stopped changing
   (the same files at two checks in a row), it looks for duplicated people,
   coaches typed as players, very small or empty teams and file names that do
   not parse; adds TOP_ to the front of coach file names (the only change it
   ever makes on the NAS, and never over an existing file); writes a contact
   sheet (sheetNN.jpg and one PDF) into TEAMS/QA when Pillow is installed; and
   sends the platform the list. It runs again when the files change.

5. Teams board listing, every minute, for each job whose team QA or Team
   composites step is open: how many cut-outs each folder in TEAMS/PNG holds
   and the names of the finished composites in TEAMS/JPEG (a file counts once
   it has not been written to for 15 seconds). It reads only; it changes
   nothing on the NAS. It sends again only when something changed, and
   otherwise every 10 minutes so the board can say the folder was checked.

6. A check someone asked for. The one-minute run also tells the platform
   whether the NAS is mounted, and is told when a person pressed "Check now"
   on a job. It then says "started", checks that job's team folders at once
   (step 4, without waiting for a second look five minutes later: it looks
   twice a few seconds apart instead, since the person has said the download
   is finished), and says how it ended in one line of counts. The Teams board
   listing waits while that check runs.

It never sends passwords or file contents, and never an image, with one
exception Josh approved (2026-12-07): a web-size copy (1,600 pixels) of each
finished team composite in TEAMS/JPEG goes to the platform's private storage,
so the Teams board can show it. Cut-outs, originals and QA contact sheets
never leave the NAS. The QA list carries team
names and the cut-out file names it is about (which hold people's names);
the Teams board listing carries team folder names and composite file names
(team names). Nothing else sends a file name.

A check that is still going after 4 minutes (SNAP_HELPER_TIME_LIMIT seconds) is
stopped, so one stuck check, for example on a NAS that stopped answering, can
never hold up the ones after it. The log and the next report say what it was
doing. Folders are made before anything is counted, for the same reason.

The key: Settings, Integrations, iMac helper, Connect a computer shows it once.
"setup" stores it in the login Keychain (item "snap-platform-helper"). It can
also come from the SNAP_HELPER_KEY environment variable.

Settings (environment variables, all optional):
    SNAP_PLATFORM_URL   overrides the address saved by setup
    SNAP_PHOTO_IMPORT   default ~/PHOTO IMPORT
    SNAP_NAS_PHOTOS     default /Volumes/SNAP Photo/PHOTOS
    SNAP_HELPER_STATE   default ~/Library/Application Support/snap-helper/state.json
    SNAP_HELPER_TIME_LIMIT  seconds one check may take, default 240
    SNAP_HELPER_QA_LIMIT    seconds the team QA may take, default 900
    SNAP_HELPER_SETTLE      seconds between the two looks of a check someone asked for, default 8

Standard library only, so it runs on the python3 that ships with macOS. The
contact sheet alone needs Pillow: /usr/bin/python3 -m pip install --user pillow
"""

import datetime
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

VERSION = "1.7.0"
LABEL = "com.snapphoto.snap-helper"
TEAMS_LABEL = "com.snapphoto.snap-helper-teams"
OLD_LABEL = "com.snapphoto.job-folders"
KEYCHAIN_SERVICE = "snap-platform-helper"
JOB_TEMPLATE = "~Job_Folder_Template"
SESSION_TEMPLATE = "~Session Template"
IMAGE_EXT = {
    ".nef", ".nrw", ".cr2", ".cr3", ".arw", ".raf", ".dng", ".orf", ".rw2",
    ".jpg", ".jpeg", ".tif", ".tiff", ".png", ".heic",
}
# Files macOS and Windows leave in folders; never counted.
JUNK_FILES = {"Thumbs.db", "desktop.ini", "Icon\r"}
# Capture One keeps exports, trash and its own cache inside a session; counting
# them would count the same frame twice.
SESSION_SKIP = {"output", "trash", "captureone", "selects"}

HOME = os.path.expanduser("~")
PHOTO_IMPORT = os.environ.get("SNAP_PHOTO_IMPORT", os.path.join(HOME, "PHOTO IMPORT"))
NAS_PHOTOS = os.environ.get("SNAP_NAS_PHOTOS", "/Volumes/SNAP Photo/PHOTOS")
SUPPORT = os.path.join(HOME, "Library", "Application Support", "snap-helper")
STATE = os.environ.get("SNAP_HELPER_STATE", os.path.join(SUPPORT, "state.json"))
CONFIG = os.path.join(SUPPORT, "config.json")
# What the check is doing right now, so a check that had to be stopped can say where it was.
DOING = os.path.join(os.path.dirname(STATE), "doing.json")
# Left by a check that was stopped, sent with the next report.
STUCK = os.path.join(os.path.dirname(STATE), "stuck.json")
try:
    TIME_LIMIT = max(10, int(os.environ.get("SNAP_HELPER_TIME_LIMIT", "240")))
except ValueError:
    TIME_LIMIT = 240
try:
    QA_LIMIT = max(30, int(os.environ.get("SNAP_HELPER_QA_LIMIT", "900")))
except ValueError:
    QA_LIMIT = 900
LOG_DIR = os.path.join(HOME, "Library", "Logs", "snap-helper")
PLIST = os.path.join(HOME, "Library", "LaunchAgents", LABEL + ".plist")
OLD_PLIST = os.path.join(HOME, "Library", "LaunchAgents", OLD_LABEL + ".plist")
TEAMS_PLIST = os.path.join(HOME, "Library", "LaunchAgents", TEAMS_LABEL + ".plist")
# What the Teams board listing last sent, kept apart from state.json because
# the two scheduled runs can overlap.
TEAMS_STATE = os.path.join(os.path.dirname(STATE), "teams.json")
# Checks a person asked for, left by the one-minute listing for the run that started it.
ASKED = os.path.join(os.path.dirname(STATE), "asked.json")
# How a check someone asked for ended, left by the check for the run that started it.
ASKED_RESULT = os.path.join(os.path.dirname(STATE), "asked-result.json")
# Held while a team QA runs, so the scheduled one and one asked for never work the same folders at once.
QA_LOCK = os.path.join(os.path.dirname(STATE), "qa.lock")


def log(msg):
    line = "%s %s" % (datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"), msg)
    print(line)
    try:
        os.makedirs(LOG_DIR, exist_ok=True)
        with open(os.path.join(LOG_DIR, "snap-helper.log"), "a") as f:
            f.write(line + "\n")
    except OSError:
        pass


def notify(title, msg):
    if shutil.which("osascript"):
        msg = msg.replace('"', "'")
        subprocess.run(["osascript", "-e", 'display notification "%s" with title "%s"' % (msg, title)], capture_output=True)


# ---------- settings ----------

def read_json(path, default=None):
    try:
        with open(path) as f:
            return json.load(f)
    except (FileNotFoundError, ValueError):
        return default


def write_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(data, f, indent=1, sort_keys=True)
    os.replace(tmp, path)


def platform_url():
    url = os.environ.get("SNAP_PLATFORM_URL") or (read_json(CONFIG, {}) or {}).get("url") or ""
    return url.rstrip("/")


def url_ok(url):
    p = urllib.parse.urlparse(url)
    if p.scheme == "https" and p.netloc:
        return True
    return p.scheme == "http" and p.hostname in ("127.0.0.1", "localhost")


_KEY = []


def helper_key():
    # Read once per check: every read can mean a trip to the Keychain.
    if not _KEY:
        _KEY.append(_read_key())
    return _KEY[0]


def _read_key():
    key = os.environ.get("SNAP_HELPER_KEY", "").strip()
    if key:
        return key
    if shutil.which("security"):
        try:
            r = subprocess.run(["security", "find-generic-password", "-s", KEYCHAIN_SERVICE, "-w"], capture_output=True, text=True, timeout=20)
        except subprocess.TimeoutExpired:
            # A locked Keychain, or a box asking whether python3 may read the key, waits for ever.
            log("the Keychain did not hand over the key in 20 seconds; unlock it, or run this once in Terminal and choose Always Allow")
            return ""
        if r.returncode == 0:
            return r.stdout.strip()
    return ""


# ---------- platform ----------

def call(method, path, body=None):
    url = platform_url()
    req = urllib.request.Request(
        url + path,
        data=json.dumps(body).encode() if body is not None else None,
        method=method,
        headers={"Authorization": "Bearer " + helper_key(), "Content-Type": "application/json", "User-Agent": "snap-helper/" + VERSION},
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.load(resp)


def call_bytes(path, data, content_type):
    """POST a file's bytes. The address carries what the file is; the body is the file."""
    req = urllib.request.Request(
        platform_url() + path,
        data=data,
        method="POST",
        headers={"Authorization": "Bearer " + helper_key(), "Content-Type": content_type, "User-Agent": "snap-helper/" + VERSION},
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.load(resp)


# ---------- folders ----------

SAFE = re.compile(r"^[^/:.][^/:]*$")


def safe_name(name):
    return bool(name) and len(name) <= 200 and bool(SAFE.match(name))


def is_image(name):
    return os.path.splitext(name)[1].lower() in IMAGE_EXT and not name.startswith(".")


class Unreadable(Exception):
    """A folder exists but its contents could not be listed (on a Mac, usually
    the privacy setting that keeps background programs out of network drives)."""


def count_images(root, skip=()):
    total = 0
    errors = []
    for dirpath, dirnames, filenames in os.walk(root, onerror=errors.append):
        dirnames[:] = [d for d in dirnames if not d.startswith(".") and d.lower() not in skip]
        total += sum(1 for f in filenames if is_image(f))
    if errors:
        # os.walk skips folders it cannot open; a silent 0 would read as "nothing there".
        raise Unreadable("%s: %s" % (os.path.basename(root), errors[0].strerror or errors[0]))
    return total


def session_dir(job_dir):
    try:
        names = sorted(os.listdir(job_dir))
    except OSError:
        return None
    for n in names:
        if n.startswith("Session ") and os.path.isdir(os.path.join(job_dir, n)):
            return os.path.join(job_dir, n)
    return None


def look_at_import(job_dir):
    if not os.path.isdir(job_dir):
        return {"exists": False, "parts": [], "session_exists": False, "session_images": 0}
    parts = []
    for n in sorted(os.listdir(job_dir)):
        p = os.path.join(job_dir, n)
        if n.startswith(".") or n.startswith("Session ") or not os.path.isdir(p) or not safe_name(n):
            continue
        parts.append({"name": n, "images": count_images(p)})
    ses = session_dir(job_dir)
    has_db = bool(ses) and any(f.endswith(".cosessiondb") for f in os.listdir(ses))
    return {
        "exists": True,
        "parts": parts[:50],
        "session_exists": has_db,
        "session_images": count_images(ses, SESSION_SKIP) if ses else 0,
    }


def find_child(parent, wanted_lower):
    """The first sub-folder whose name, lowercased, is wanted_lower (or starts with it when it ends in a space)."""
    try:
        names = sorted(os.listdir(parent))
    except OSError as e:
        raise Unreadable("%s: %s" % (os.path.basename(parent), e.strerror or e))
    for n in names:
        low = n.lower()
        if (low == wanted_lower or (wanted_lower.endswith(" ") and low.startswith(wanted_lower))) and os.path.isdir(os.path.join(parent, n)):
            return os.path.join(parent, n)
    return None


def look_at_nas(folder):
    d = os.path.join(NAS_PHOTOS, folder)
    if not os.path.isdir(d):
        return {"exists": False, "images": 0, "receipt": False}
    # Josh, 2026-11-30: show the session's originals (what PHOTO IMPORT held)
    # and FINAL JPEGS separately; the total also counts TEAMS, MAKEUPS and so on.
    ses = find_child(d, "session ")
    finals = find_child(d, "final jpegs")
    receipt = False
    for dirpath, dirnames, filenames in os.walk(d):
        dirnames[:] = [x for x in dirnames if not x.startswith(".")]
        if any("receipt" in f.lower() for f in filenames):
            receipt = True
            break
    return {
        "exists": True,
        "images": count_images(d),
        "receipt": receipt,
        "session_exists": ses is not None,
        "session_images": count_images(ses, SESSION_SKIP) if ses else 0,
        "final_images": count_images(finals) if finals else 0,
        "parts": nas_parts(d, skip=(ses, finals)),
    }


def count_files(root):
    """Every file under root that is not hidden: images, PSDs, PDFs, spreadsheets, whatever is kept there."""
    total = 0
    errors = []
    for dirpath, dirnames, filenames in os.walk(root, onerror=errors.append):
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
        total += sum(1 for f in filenames if not f.startswith(".") and f not in JUNK_FILES)
    if errors:
        raise Unreadable("%s: %s" % (os.path.basename(root), errors[0].strerror or errors[0]))
    return total


def nas_parts(job_dir, skip=()):
    """The folders in the NAS copy other than the session and FINAL JPEGS
    (TEAMS, MAKEUPS, DATA and so on): how many files each holds, counting the
    folders inside it, and the same for each folder directly inside it, so
    TEAMS shows JPEG, PNG, PSD and QA apart. Counts only, never a file name."""
    parts = []
    for n in sorted(os.listdir(job_dir)):
        p = os.path.join(job_dir, n)
        if n.startswith(".") or not os.path.isdir(p) or not safe_name(n) or p in skip:
            continue
        subs = []
        for m in sorted(os.listdir(p)):
            q = os.path.join(p, m)
            if m.startswith(".") or not os.path.isdir(q) or not safe_name(m):
                continue
            subs.append({"name": m, "files": count_files(q)})
        parts.append({"name": n, "files": count_files(p), "subs": subs[:30]})
    return parts[:50]


def create_job(root, folder):
    """Copy both templates into root/folder. Returns 'created', 'exists' or raises."""
    dest = os.path.join(root, folder)
    if os.path.exists(dest):
        return "exists"
    job_tpl = os.path.join(root, JOB_TEMPLATE)
    ses_tpl = os.path.join(root, SESSION_TEMPLATE)
    db_tpl = os.path.join(ses_tpl, SESSION_TEMPLATE + ".cosessiondb")
    for p in (job_tpl, ses_tpl, db_tpl):
        if not os.path.exists(p):
            raise FileNotFoundError("template missing: " + p)
    session = "Session " + folder.split(" ", 1)[-1]
    tmp = os.path.join(root, ".creating " + folder)
    if os.path.exists(tmp):
        raise FileExistsError("leftover from an earlier failed run, check and remove it: " + tmp)
    # Build under a hidden name, then rename, so a half-made folder never shows up.
    shutil.copytree(job_tpl, tmp, symlinks=True)
    shutil.copytree(ses_tpl, os.path.join(tmp, session), symlinks=True)
    os.rename(os.path.join(tmp, session, SESSION_TEMPLATE + ".cosessiondb"), os.path.join(tmp, session, session + ".cosessiondb"))
    os.rename(tmp, dest)
    return "created"


# ---------- team folder QA ----------
# The mechanical half of SNAP-OS team_png_qa.py (production step "QA Team png
# folders & rename coach images with TOP_"). Workflow exports each cut-out as
# Last-First-player|coach-FRAME_T.png into TEAMS/PNG/<team>/.

TOP = "TOP_"
QA_DIR = os.path.join("TEAMS", "QA")
QA_PDF = "Team cut-out contact sheet.pdf"
QA_NAME = re.compile(r"^(?P<who>.+)-(?P<type>player|coach)-(?P<frame>.+)$", re.I)
# Finder and Workflow mark a second download "name 1.png" or "FRAME 1_T.png".
QA_TWICE = re.compile(r" \d+(?=(_T)?$)", re.I)
SMALL_TEAM = 3
SHEET_NAME = re.compile(r"^sheet(\d+)\.jpg$")


def qa_parse(filename):
    """One cut-out file name: who it is, coach or player, and what looks off."""
    stem = filename[:-4] if filename.lower().endswith(".png") else filename
    has_top = stem.startswith(TOP)
    if has_top:
        stem = stem[len(TOP):]
    twice = bool(QA_TWICE.search(stem))
    clean = QA_TWICE.sub("", stem)
    m = QA_NAME.match(clean)
    if not m:
        return {"file": filename, "who": clean, "type": "unknown", "has_top": has_top, "twice": twice, "coach_named": False}
    who = m.group("who")
    return {"file": filename, "who": who, "type": m.group("type").lower(), "has_top": has_top,
            "twice": twice, "coach_named": bool(re.search(r"\bcoach\b", who, re.I))}


def qa_key(who):
    """The same person whatever the title: 'Robinson-Coach Gavin' and 'Robinson-Gavin' match."""
    k = re.sub(r"\b(head|asst|assistant|coach)\b\.?", " ", who, flags=re.I)
    return re.sub(r"[^a-z]+", " ", k.lower()).strip()


def qa_is_coach(p):
    return p["type"] == "coach" or p["coach_named"]


def qa_scan(job_dir):
    """The team folders under job_dir/TEAMS/PNG, or None when there is no such folder."""
    teams_dir = find_child(job_dir, "teams")
    root = find_child(teams_dir, "png") if teams_dir else None
    if not root:
        return None
    try:
        names = sorted(os.listdir(root), key=str.lower)
    except OSError as e:
        raise Unreadable("%s: %s" % (os.path.basename(root), e.strerror or e))
    teams = []
    for name in names:
        path = os.path.join(root, name)
        if name.startswith(".") or not os.path.isdir(path):
            continue
        try:
            files = sorted((f for f in os.listdir(path) if f.lower().endswith(".png") and not f.startswith(".")), key=str.lower)
        except OSError as e:
            raise Unreadable("%s: %s" % (name, e.strerror or e))
        teams.append({"name": name, "path": path, "people": [qa_parse(f) for f in files]})
    return teams


def qa_signature(teams):
    """Changes whenever a cut-out is added, removed or renamed (TOP_ left out, so the helper's own rename does not count)."""
    h = hashlib.sha1()
    for t in teams:
        h.update(("\0" + t["name"] + "\0").encode())
        for f in sorted((p["file"][len(TOP):] if p["has_top"] else p["file"]) for p in t["people"]):
            h.update((f + "\n").encode())
    return h.hexdigest()


def qa_findings(teams):
    """(what to look into as [{kind, team, detail}], coach files to rename)."""
    out = []
    rename = []
    where = {}

    def add(kind, team, detail):
        out.append({"kind": kind, "team": team[:200], "detail": detail[:500]})

    for t in teams:
        people = t["people"]
        if not people:
            add("empty", t["name"], "The folder is empty")
            continue
        seen = {}
        for p in people:
            if p["type"] == "unknown":
                add("unparsed", t["name"], "%s does not follow the Last-First-type-frame name" % p["file"])
                continue
            k = qa_key(p["who"])
            if k in seen:
                # A " 1" suffix alone proves nothing (some cameras' frame names
                # carry it); the same person twice in one folder does.
                first = qa_parse(seen[k])
                if qa_is_coach(p) != qa_is_coach(first):
                    why = "the same name on a coach and a player: parent and child, or one person twice"
                elif p["twice"] or first["twice"]:
                    why = "downloaded twice"
                else:
                    why = "two records or two frames"
                add("duplicate", t["name"], "%s is here twice, %s (%s and %s)" % (p["who"], why, seen[k], p["file"]))
            seen.setdefault(k, p["file"])
            where.setdefault((k, qa_is_coach(p)), []).append(t["name"])
            if p["coach_named"] and p["type"] == "player":
                add("typed_wrong", t["name"], "%s is named as a coach but typed as a player in Workflow" % p["who"])
            if qa_is_coach(p) and not p["has_top"]:
                rename.append({"team": t["name"], "dir": t["path"], "from": p["file"], "to": TOP + p["file"]})
        players = [p for p in people if not qa_is_coach(p) and p["type"] != "unknown"]
        if len(players) <= SMALL_TEAM:
            coaches = sum(1 for p in people if qa_is_coach(p))
            add("small", t["name"], "%s player%s, %s coach%s" % (len(players), "" if len(players) == 1 else "s", coaches, "" if coaches == 1 else "es"))
    for (k, coach), names in sorted(where.items()):
        uniq = sorted(set(names))
        if len(uniq) > 1:
            add("coach_two_teams" if coach else "in_two_teams", "", "%s: %s" % (k.title(), ", ".join(uniq)))
    return out, rename


def qa_rename(rename):
    """Add TOP_ to each coach file. Never over an existing file. Returns (renamed, findings for the ones left)."""
    done = 0
    left = []
    for r in rename:
        src, dst = os.path.join(r["dir"], r["from"]), os.path.join(r["dir"], r["to"])
        if os.path.lexists(dst):
            left.append({"kind": "rename_skipped", "team": r["team"][:200], "detail": ("%s: a TOP_ file with that name is already there" % r["from"])[:500]})
            continue
        try:
            os.rename(src, dst)
            done += 1
        except OSError as e:
            left.append({"kind": "rename_skipped", "team": r["team"][:200], "detail": ("%s: %s" % (r["from"], e.strerror or e))[:500]})
    return done, left


def qa_sheets(teams, out_dir, per=5, height=300, across=10):
    """Contact sheets, one band per team, coaches labelled in yellow. Needs Pillow. Returns the page count."""
    from PIL import Image, ImageDraw
    os.makedirs(out_dir, exist_ok=True)
    rows = []
    for t in teams:
        thumbs = []
        for p in t["people"]:
            try:
                im = Image.open(os.path.join(t["path"], p["file"])).convert("RGBA")
                im.thumbnail((height, height))
            except Exception:  # a cut-out that will not open still gets its place and name
                im = Image.new("RGBA", (60, height), (150, 40, 40, 255))
            cell = Image.new("RGB", (max(im.width, 60), height + 16), (120, 120, 120))
            cell.paste(im, (0, height - im.height), im)
            coach = qa_is_coach(p)
            ImageDraw.Draw(cell).text((2, height + 2), p["who"].split("-")[0][:9] + (" C" if coach else ""),
                                      fill=(255, 255, 0) if coach else (255, 255, 255))
            thumbs.append(cell)
        # A big team wraps onto more lines, so a sheet never gets too wide to read.
        lines = [thumbs[i:i + across] for i in range(0, len(thumbs), across)] or [[]]
        width = max([sum(c.width + 4 for c in line) for line in lines] + [300])
        row = Image.new("RGB", (width, 34 + len(lines) * (height + 20)), (60, 60, 60))
        ImageDraw.Draw(row).text((4, 4), "%s  (%s)" % (t["name"], len(t["people"])), fill=(255, 255, 255))
        for n, line in enumerate(lines):
            x = 0
            for c in line:
                row.paste(c, (x, 34 + n * (height + 20)))
                x += c.width + 4
        rows.append(row)
    # Fill each page to about the same height, whatever the team sizes.
    groups, group, tall = [], [], 0
    for r in rows:
        if group and tall + r.height > per * (height + 54):
            groups.append(group)
            group, tall = [], 0
        group.append(r)
        tall += r.height
    if group:
        groups.append(group)
    pages = []
    for i, group in enumerate(groups):
        sheet = Image.new("RGB", (max(r.width for r in group), sum(r.height for r in group)), (60, 60, 60))
        y = 0
        for r in group:
            sheet.paste(r, (0, y))
            y += r.height
        sheet.save(os.path.join(out_dir, "sheet%02d.jpg" % (i + 1)), quality=80)
        pages.append(sheet)
    if pages:
        pages[0].save(os.path.join(out_dir, QA_PDF), save_all=True, append_images=pages[1:], resolution=100)
    # Pages left from an earlier, longer sheet would show people twice.
    for old in os.listdir(out_dir):
        m = SHEET_NAME.match(old)
        if m and int(m.group(1)) > len(pages):
            os.remove(os.path.join(out_dir, old))
    return len(pages)


def qa_report(job, teams, findings, renamed, sheets=None, sheets_problem=None, with_sheets=False):
    body = {
        "id": job["id"],
        "folder": job["folder"],
        "teams": len(teams),
        "cutouts": sum(len(t["people"]) for t in teams),
        "renamed": renamed,
        "findings": findings[:1000],
    }
    if with_sheets:
        body["sheets"] = sheets
        body["sheets_problem"] = sheets_problem[:400] if sheets_problem else None
    return call("POST", "/api/helper/qa", {"version": VERSION, "job": body})


def qa_job(job, memo, dry_run=False):
    """One job's team folders. memo is what earlier checks remembered about this job; returns True when it did something."""
    folder = job["folder"]
    job_dir = os.path.join(NAS_PHOTOS, folder)
    if not os.path.isdir(job_dir):
        return False
    teams = qa_scan(job_dir)
    if not teams or not any(t["people"] for t in teams):
        return False
    sig = qa_signature(teams)
    if dry_run:
        findings, rename = qa_findings(teams)
        print(json.dumps({"folder": folder, "teams": len(teams), "cutouts": sum(len(t["people"]) for t in teams),
                          "would_rename": ["%s/%s" % (r["team"], r["from"]) for r in rename], "findings": findings}, indent=1))
        return True
    if memo.get("seen") != sig:
        # Still copying, perhaps: wait until two checks in a row see the same files.
        memo["seen"] = sig
        log("team QA: %s has new cut-outs; checking them once they stop changing" % folder)
        return True
    findings, rename = None, None
    if memo.get("done") != sig:
        doing("team QA of %s" % folder)
        findings, rename = qa_findings(teams)
        renamed, left = qa_rename(rename)
        if renamed:
            teams = qa_scan(job_dir) or teams
        findings += left
        qa_report(job, teams, findings, renamed)
        memo["done"] = sig
        memo["last"] = {"cutouts": sum(len(t["people"]) for t in teams), "teams": len(teams), "findings": len(findings), "renamed": renamed}
        # "sheets" and "no_pillow" name the files they were about, so a check
        # asked for again over the same files does not draw the sheet again.
        memo.pop("sheet_tries", None)
        log("team QA: %s, %s cut-outs in %s teams, %s to look into, %s coach files renamed" % (
            folder, sum(len(t["people"]) for t in teams), len(teams), len(findings), renamed))
        notify("SNAP team QA ready", "%s: %s to look into" % (folder, len(findings)))
    if memo.get("sheets") == sig:
        if findings is not None:
            memo["last"]["sheet"] = "contact sheet as before"
        return findings is not None
    try:
        import PIL  # noqa: F401
    except ImportError:
        memo.setdefault("last", {})["sheet"] = "no contact sheet (Pillow is not installed on the iMac)"
        if memo.get("no_pillow") == sig:
            return findings is not None
        memo["no_pillow"] = sig
        if findings is None:
            findings, _ = qa_findings(teams)
        qa_report(job, teams, findings, 0, None,
                  "No contact sheet: Pillow is not installed on the iMac. In Terminal: /usr/bin/python3 -m pip install --user pillow", True)
        log("team QA: no contact sheet for %s, Pillow is not installed" % folder)
        return True
    if findings is None:
        findings, _ = qa_findings(teams)
    tries = int(memo.get("sheet_tries", 0))
    if tries >= 2:
        # Stopped twice while drawing it: say so once and leave it.
        memo["sheets"] = sig
        memo.setdefault("last", {})["sheet"] = "the contact sheet could not be finished"
        qa_report(job, teams, findings, 0, None, "The contact sheet could not be finished in %s, twice." % minutes_label(QA_LIMIT), True)
        return True
    memo["sheet_tries"] = tries + 1
    save_qa_memo(job["id"], memo)
    doing("drawing the contact sheet for %s" % folder)
    try:
        pages = qa_sheets(teams, os.path.join(job_dir, QA_DIR))
        problem = None
    except OSError as e:
        pages, problem = None, "The contact sheet could not be written: %s" % (e.strerror or e)
    memo["sheets"] = sig
    memo.pop("sheet_tries", None)
    memo.setdefault("last", {})["sheet"] = "contact sheet %s page%s" % (pages, "" if pages == 1 else "s") if problem is None else "the contact sheet could not be written"
    qa_report(job, teams, findings, 0, pages, problem, True)
    log("team QA: contact sheet for %s, %s" % (folder, "%s pages" % pages if problem is None else problem))
    return True


def save_qa_memo(job_id, memo):
    state = read_json(STATE, {"handled": {}}) or {"handled": {}}
    state.setdefault("qa", {})[job_id] = memo
    write_json(STATE, state)


def pid_alive(pid):
    try:
        os.kill(int(pid), 0)
    except (ProcessLookupError, ValueError, TypeError):
        return False
    except OSError:
        return True  # there, but not ours to signal
    return True


def qa_lock(wait=0):
    """Take the team QA lock, waiting up to `wait` seconds. A lock left by a check that died or was stopped is cleared."""
    deadline = time.time() + wait
    while True:
        try:
            os.makedirs(os.path.dirname(QA_LOCK), exist_ok=True)
            fd = os.open(QA_LOCK, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            with os.fdopen(fd, "w") as f:
                f.write(str(os.getpid()))
            return True
        except FileExistsError:
            try:
                with open(QA_LOCK) as f:
                    holder = f.read().strip()
                old = time.time() - os.stat(QA_LOCK).st_mtime > QA_LIMIT + 120
            except OSError:
                continue  # released just now
            if old or not pid_alive(holder):
                try:
                    os.remove(QA_LOCK)
                except OSError:
                    pass
                continue
        except OSError:
            return True  # no place to keep a lock: better to check than not
        if time.time() >= deadline:
            return False
        time.sleep(2)


def qa_unlock():
    try:
        with open(QA_LOCK) as f:
            if f.read().strip() == str(os.getpid()):
                os.remove(QA_LOCK)
    except OSError:
        pass


def qa(dry_run=False):
    """The team folder QA for every job the platform asks for. Started by "run" after the counts are sent."""
    if not platform_url() or not url_ok(platform_url()) or not helper_key():
        return 1
    if not os.path.isdir(NAS_PHOTOS):
        log("team QA: the NAS is not mounted (%s); nothing checked" % NAS_PHOTOS)
        return 0
    try:
        jobs = [j for j in call("GET", "/api/helper/jobs").get("jobs", []) if j.get("qa") and safe_name(j.get("folder", ""))]
    except (urllib.error.URLError, OSError, ValueError) as e:
        log("team QA: could not reach the platform: %s" % e)
        return 1
    if not dry_run and not qa_lock():
        log("team QA: a check someone asked for is running; left for the next check")
        return 0
    failed = False
    try:
        state = read_json(STATE, {"handled": {}}) or {"handled": {}}
        for j in jobs:
            memo = dict((state.get("qa") or {}).get(j["id"]) or {})
            try:
                if qa_job(j, memo, dry_run) and not dry_run:
                    save_qa_memo(j["id"], memo)
            except (Unreadable, OSError, ValueError) as e:
                # One job that cannot be read or reported never holds up the next.
                failed = True
                log("team QA: could not check %s: %s" % (j["folder"], e))
    finally:
        if not dry_run:
            qa_unlock()
    return 1 if failed else 0


# ---------- a check someone asked for ----------

try:
    # Seconds between the two looks that must show the same files.
    SETTLE_GAP = max(0.0, float(os.environ.get("SNAP_HELPER_SETTLE", "8")))
except ValueError:
    SETTLE_GAP = 8.0
SETTLE_LOOKS = 6  # looks before giving up on files that keep changing
LOCK_WAIT = 150  # seconds to wait for a scheduled team QA that is already running


def qa_summary(last):
    parts = ["%s cut-out%s in %s team%s" % (last.get("cutouts", 0), "" if last.get("cutouts") == 1 else "s", last.get("teams", 0), "" if last.get("teams") == 1 else "s"),
             "%s to look into" % last.get("findings", 0)]
    if last.get("renamed"):
        parts.append("%s coach file%s renamed with TOP_" % (last["renamed"], "" if last["renamed"] == 1 else "s"))
    if last.get("sheet"):
        parts.append(last["sheet"])
    return ", ".join(parts) + "."


def qa_now(job_id, folder, gap=None):
    """One job's team folder QA, now. Returns (ok, one line for the person who asked)."""
    gap = SETTLE_GAP if gap is None else gap
    if not safe_name(folder):
        return False, "The job's folder name is not one the helper will open."
    if not os.path.isdir(NAS_PHOTOS):
        return False, "The NAS is not mounted on the iMac. Open SNAP Photo in Finder there, then ask again."
    job_dir = os.path.join(NAS_PHOTOS, folder)
    if not os.path.isdir(job_dir):
        return False, "There is no folder named %s in PHOTOS on the NAS." % folder
    doing("waiting for the team QA that is already running")
    if not qa_lock(LOCK_WAIT):
        return False, "The iMac was already in the middle of a team folder check. Its result will show here; ask again if it does not."
    try:
        doing("reading the team folders of %s" % folder)
        teams = qa_scan(job_dir)
        if teams is None:
            return False, "There is no TEAMS/PNG folder in %s on the NAS yet." % folder
        if not any(t["people"] for t in teams):
            return False, "TEAMS/PNG in %s holds no cut-outs yet." % folder
        # The person says the download is finished; two looks a few seconds
        # apart catch one that is not.
        sig = qa_signature(teams)
        for _ in range(SETTLE_LOOKS):
            time.sleep(gap)
            again = qa_signature(qa_scan(job_dir) or [])
            if again == sig:
                break
            sig = again
        else:
            return False, "Cut-outs were still arriving in TEAMS/PNG. Ask again when the download has finished."
        state = read_json(STATE, {"handled": {}}) or {"handled": {}}
        memo = dict((state.get("qa") or {}).get(job_id) or {})
        memo["seen"] = sig
        memo.pop("done", None)  # asked for: check and report again even if nothing changed
        memo.pop("last", None)
        qa_job({"id": job_id, "folder": folder}, memo)
        save_qa_memo(job_id, memo)
        if not memo.get("last") or "cutouts" not in memo["last"]:
            return False, "The cut-outs changed while they were being checked. Ask again when the download has finished."
        return True, qa_summary(memo["last"])
    finally:
        qa_unlock()


def asked(job_id, folder):
    """What the one-minute run starts for a check someone asked for; leaves the result for it to send."""
    try:
        ok, line = qa_now(job_id, folder)
    except Unreadable as e:
        ok, line = False, "Could not read %s. Give /usr/bin/python3 Full Disk Access (System Settings, Privacy & Security)." % e
    except urllib.error.URLError as e:
        ok, line = False, "The check ran but could not be sent to the platform: %s" % (getattr(e, "reason", None) or e)
    except (OSError, ValueError) as e:
        ok, line = False, "The check could not finish: %s" % (getattr(e, "strerror", None) or e)
    log("asked-for team QA of %s: %s %s" % (folder, "finished," if ok else "did not finish,", line))
    write_json(ASKED_RESULT, {"ok": ok, "summary": line[:500]})
    return 0 if ok else 1


def run_status(run_id, state, summary=None):
    return call("POST", "/api/helper/run-status", {"version": VERSION, "id": run_id, "state": state, "summary": summary})


def asked_run(r):
    """Takes one request, runs its check with a time limit and tells the platform how it ended."""
    run_id, job_id, folder = r.get("id"), r.get("job_id"), r.get("folder", "")
    if not run_id or not job_id:
        return
    try:
        run_status(run_id, "started")
    except urllib.error.HTTPError as e:
        if e.code != 409:  # 409: another run has it, or it already ended
            log("asked-for check: the platform refused the start (%s)" % e.code)
        return
    except (urllib.error.URLError, OSError, ValueError) as e:
        log("asked-for check: could not reach the platform: %s" % e)
        return
    log("asked-for team QA of %s: started" % folder)
    try:
        os.remove(ASKED_RESULT)
    except OSError:
        pass
    child = subprocess.Popen([sys.executable, os.path.abspath(__file__), "asked", job_id, folder])
    result = None
    try:
        child.wait(timeout=QA_LIMIT)
        result = read_json(ASKED_RESULT)
    except subprocess.TimeoutExpired:
        child.kill()
        step = (read_json(DOING, {}) or {}).get("step") or "working"
        result = {"ok": False, "summary": "Stopped after %s while %s." % (minutes_label(QA_LIMIT), step)}
        log("STOPPED: the asked-for team QA of %s, after %s while %s" % (folder, minutes_label(QA_LIMIT), step))
    except KeyboardInterrupt:
        child.kill()
        result = {"ok": False, "summary": "Stopped by hand on the iMac."}
    if not isinstance(result, dict):
        result = {"ok": False, "summary": "The check stopped without saying why. The log on the iMac has more."}
    try:
        run_status(run_id, "finished" if result.get("ok") else "failed", str(result.get("summary") or "")[:500])
    except (urllib.error.URLError, OSError, ValueError) as e:
        log("asked-for check: could not send how it ended: %s" % e)


# ---------- Teams board listing ----------

JPEG_SETTLE = 15  # seconds without a write before a composite counts as saved
TEAMS_RESEND = 600  # seconds after which an unchanged listing is sent again
TEAMS_LIMIT = 50  # seconds one listing may take, so the next minute's can start


def teams_listing(job_dir, now=None):
    """(cut-outs per team folder or None when there is no TEAMS/PNG, finished composites in TEAMS/JPEG)."""
    now = time.time() if now is None else now
    scanned = qa_scan(job_dir)
    teams = None if scanned is None else [{"name": t["name"], "cutouts": len(t["people"])} for t in scanned if safe_name(t["name"])]
    files = []
    teams_dir = find_child(job_dir, "teams")
    jpeg = find_child(teams_dir, "jpeg") if teams_dir else None
    if jpeg:
        try:
            names = sorted(os.listdir(jpeg), key=str.lower)
        except OSError as e:
            raise Unreadable("%s: %s" % (os.path.basename(jpeg), e.strerror or e))
        for name in names:
            if name.startswith(".") or not name.lower().endswith((".jpg", ".jpeg")) or len(name) > 255:
                continue
            try:
                st = os.stat(os.path.join(jpeg, name))
            except OSError:
                continue
            # Photoshop may still be writing it; it is listed at the next look.
            if st.st_size == 0 or now - st.st_mtime < JPEG_SETTLE:
                continue
            saved = datetime.datetime.fromtimestamp(int(st.st_mtime), datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            files.append({"name": name, "saved_at": saved})
    return teams, files


PICTURE_EDGE = 1600  # longest side of the copy sent to the Teams board, in pixels
PICTURE_MAX = 4 * 1024 * 1024  # the platform refuses anything larger
PICTURE_BUDGET = 35  # seconds of one listing that may go to pictures; the rest wait a minute


def web_copy(path):
    """A web-size JPEG of one finished composite, as bytes. The file on the NAS is only read."""
    try:
        from PIL import Image
    except ImportError:
        Image = None
    for quality in (82, 65, 45):
        if Image is not None:
            import io
            with Image.open(path) as im:
                im = im.convert("RGB")
                im.thumbnail((PICTURE_EDGE, PICTURE_EDGE))
                out = io.BytesIO()
                im.save(out, "JPEG", quality=quality, optimize=True)
                data = out.getvalue()
        else:
            # No Pillow: macOS's own sips writes the copy to a temporary file.
            with tempfile.TemporaryDirectory() as tmp:
                dst = os.path.join(tmp, "copy.jpg")
                r = subprocess.run(["/usr/bin/sips", "-Z", str(PICTURE_EDGE), "-s", "format", "jpeg", "-s", "formatOptions", str(quality), path, "--out", dst],
                                   capture_output=True, text=True, timeout=30)
                if r.returncode != 0 or not os.path.isfile(dst):
                    raise ValueError("sips could not read it")
                with open(dst, "rb") as f:
                    data = f.read()
        if len(data) <= PICTURE_MAX:
            return data
    raise ValueError("still too large at the lowest quality")


def send_pictures(job, job_dir, files, memo, deadline, dry_run=False):
    """Sends a web-size copy of each composite the platform does not have yet. Returns (sent, waiting)."""
    teams_dir = find_child(job_dir, "teams")
    jpeg = find_child(teams_dir, "jpeg") if teams_dir else None
    sent_before = memo.get("pictures") or {}
    # A file gone from the folder is forgotten, so it is sent again if it comes back.
    pictures = {f["name"]: sent_before[f["name"]] for f in files if f["name"] in sent_before}
    memo["pictures"] = pictures
    sent = waiting = 0
    for f in files if jpeg else []:
        path = os.path.join(jpeg, f["name"])
        try:
            st = os.stat(path)
        except OSError:
            continue
        mark = "%s:%s" % (int(st.st_mtime), st.st_size)
        if pictures.get(f["name"]) == mark:
            continue
        if dry_run:
            print("would send a picture of " + f["name"])
            continue
        if time.time() > deadline:
            waiting += 1
            continue
        try:
            data = web_copy(path)
            query = urllib.parse.urlencode({"job": job["id"], "name": f["name"], "saved_at": f["saved_at"]})
            call_bytes("/api/helper/composite?" + query, data, "image/jpeg")
            pictures[f["name"]] = mark
            sent += 1
        except Exception as e:  # one composite that will not open or send never holds up the rest
            log("teams listing: no picture of %s in %s: %s" % (f["name"], job["folder"], e))
            # Not tried again until the file is saved again; a network slip is tried again next minute.
            if not isinstance(e, (urllib.error.URLError, OSError)) or isinstance(e, urllib.error.HTTPError) and e.code in (400, 413, 415):
                pictures[f["name"]] = mark
    return sent, waiting


def teams(dry_run=False):
    """The Teams board listing for every job the platform asks for. Reads only."""
    if not platform_url() or not url_ok(platform_url()) or not helper_key():
        return 1
    nas = os.path.isdir(NAS_PHOTOS)
    try:
        # Asked first, NAS or no NAS: the platform learns whether it is
        # mounted, and says which jobs a person wants checked now.
        answer = call("GET", "/api/helper/jobs?nas=%s" % (1 if nas else 0))
        jobs = [j for j in answer.get("jobs", []) if j.get("teams") and safe_name(j.get("folder", ""))]
    except (urllib.error.URLError, OSError, ValueError) as e:
        log("teams listing: could not reach the platform: %s" % e)
        return 1
    wanted = [r for r in answer.get("runs") or [] if isinstance(r, dict)][:5]
    if wanted and not dry_run:
        try:
            write_json(ASKED, wanted)
        except OSError:
            pass
    elif wanted:
        print("asked for: " + ", ".join(str(r.get("folder")) for r in wanted))
    if not nas:
        return 0
    state = read_json(TEAMS_STATE, {}) or {}
    failed = False
    deadline = time.time() + PICTURE_BUDGET
    for j in jobs:
        job_dir = os.path.join(NAS_PHOTOS, j["folder"])
        if not os.path.isdir(job_dir):
            continue
        try:
            found, files = teams_listing(job_dir)
            if found is None and not files:
                continue
            body = {"id": j["id"], "folder": j["folder"], "teams": found, "files": files}
            memo = state.get(j["id"]) or {}
            if dry_run:
                print(json.dumps(body, indent=1))
                send_pictures(j, job_dir, files, dict(memo), deadline, dry_run=True)
                continue
            sig = hashlib.sha1(json.dumps(body, sort_keys=True).encode()).hexdigest()
            if memo.get("sent") != sig or time.time() - float(memo.get("at", 0)) >= TEAMS_RESEND:
                call("POST", "/api/helper/teams", {"version": VERSION, "job": body})
                if memo.get("sent") != sig:
                    log("teams listing: %s, %s team folders, %s composites" % (j["folder"], len(found or []), len(files)))
                memo.update({"sent": sig, "at": time.time()})
            # The listing goes first, so the board knows the file before its picture arrives.
            sent, waiting = send_pictures(j, job_dir, files, memo, deadline)
            if sent or waiting:
                log("teams listing: %s, sent %s pictures%s" % (j["folder"], sent, ", %s more at the next look" % waiting if waiting else ""))
            state[j["id"]] = memo
            write_json(TEAMS_STATE, state)
        except (Unreadable, OSError, ValueError) as e:
            # One job that cannot be read or sent never holds up the next.
            failed = True
            log("teams listing: could not list %s: %s" % (j["folder"], e))
    return 1 if failed else 0


def teams_run():
    """What launchd starts every minute: one listing, stopped if it is still
    going when the next is due, then any check a person asked for. launchd
    starts no new listing while such a check runs."""
    try:
        os.remove(ASKED)
    except OSError:
        pass
    child = subprocess.Popen([sys.executable, os.path.abspath(__file__), "teams"])
    try:
        code = child.wait(timeout=TEAMS_LIMIT)
    except subprocess.TimeoutExpired:
        child.kill()
        log("STOPPED: the teams listing was still going after %s seconds" % TEAMS_LIMIT)
        code = 1
    except KeyboardInterrupt:
        child.kill()
        return 130
    wanted = read_json(ASKED)
    if isinstance(wanted, list):
        try:
            os.remove(ASKED)
        except OSError:
            pass
        for r in wanted:
            if isinstance(r, dict):
                asked_run(r)
    return code


# ---------- one run ----------

def doing(step):
    try:
        write_json(DOING, {"step": step, "pid": os.getpid()})
    except OSError:
        pass


def minutes_label(seconds):
    m = max(1, round(seconds / 60))
    return "%s minute%s" % (m, "" if m == 1 else "s")


def run(dry_run=False):
    """One check with a time limit, then the team folder QA with its own. Each
    happens in a second copy of this script; one still going after its limit
    is stopped, so launchd is free to start the next check. (launchd never
    starts a check while the last one is still running, so one stuck check
    used to stop them all.)"""
    code = run_part("check", TIME_LIMIT, dry_run, "the last check")
    if code == 130:
        return code
    qa_code = run_part("qa", QA_LIMIT, dry_run, "the team folder QA")
    return code or (130 if qa_code == 130 else 0)


def run_part(command, limit, dry_run, what):
    cmd = [sys.executable, os.path.abspath(__file__), command] + (["--dry-run"] if dry_run else [])
    child = subprocess.Popen(cmd)
    try:
        return child.wait(timeout=limit)
    except subprocess.TimeoutExpired:
        child.kill()
        step = (read_json(DOING, {}) or {}).get("step") or "working"
        msg = "%s was stopped after %s while %s" % (what, minutes_label(limit), step)
        log("STOPPED: " + msg)
        try:
            write_json(STUCK, {"problem": msg, "at": datetime.datetime.now().isoformat(timespec="seconds")})
        except OSError:
            pass
        return 1
    except KeyboardInterrupt:
        child.kill()
        return 130


def check(dry_run=False):
    doing("starting (reading the address and the key)")
    if not platform_url() or not url_ok(platform_url()):
        log("no platform address (run setup first; https only); nothing done")
        return 1
    if not helper_key():
        log("no helper key found (run setup first); nothing done")
        return 1
    doing("asking the platform which jobs to look at")
    try:
        jobs = call("GET", "/api/helper/jobs").get("jobs", [])
    except urllib.error.HTTPError as e:
        log("the platform refused the helper (%s); check the key in Settings, Integrations" % e.code)
        return 1
    except (urllib.error.URLError, OSError, ValueError) as e:
        log("could not reach the platform: %s" % e)
        return 1

    doing("looking for PHOTO IMPORT and the NAS")
    photo_import = os.path.isdir(PHOTO_IMPORT)
    nas = os.path.isdir(NAS_PHOTOS)
    state = read_json(STATE, {"handled": {}}) or {"handled": {}}
    problem = None if photo_import else "PHOTO IMPORT not found at %s" % PHOTO_IMPORT
    stuck = read_json(STUCK)
    if problem is None and isinstance(stuck, dict) and stuck.get("problem"):
        problem = str(stuck["problem"])[:400]
    out = []
    # Folders first, for every job, before anything is counted: counting is
    # the slow part and the part that can get stuck on the NAS.
    for j in jobs:
        folder = j.get("folder", "")
        if not safe_name(folder):
            continue
        entry = {"id": j["id"], "folder": folder}
        out.append(entry)
        if j.get("create") and photo_import and j["id"] not in state["handled"]:
            if dry_run:
                log("would make: %s" % folder)
                continue
            doing("making the folder %s" % folder)
            try:
                result = create_job(PHOTO_IMPORT, folder)
                state["handled"][j["id"]] = {"folder": folder, "result": result, "at": datetime.datetime.now().isoformat(timespec="seconds")}
                if result == "created":
                    entry["created"] = True
                    log("made: %s (with session)" % folder)
                    notify("SNAP job folder ready", folder)
                else:
                    log("already there, left alone: %s" % folder)
            except OSError as e:
                problem = "%s: %s" % (folder, e)
                log("FAILED %s" % problem)
                notify("SNAP job folder not made", problem)
    if not dry_run:
        # Saved now, so a check stopped while counting still remembers what it made.
        write_json(STATE, state)

    wanted = {j["id"]: j for j in jobs}
    for entry in out:
        j = wanted[entry["id"]]
        folder = entry["folder"]
        try:
            if photo_import and (j.get("import") or entry.get("created")):
                doing("counting images in PHOTO IMPORT/%s" % folder)
                entry["import"] = look_at_import(os.path.join(PHOTO_IMPORT, folder))
            if nas and j.get("upload"):
                doing("counting images on the NAS in %s" % folder)
                entry["upload"] = look_at_nas(folder)
        except (Unreadable, OSError) as e:
            # Leave this job's counts as they were rather than report 0.
            entry.pop("import", None)
            entry.pop("upload", None)
            if problem is None:
                problem = "could not read %s; give /usr/bin/python3 Full Disk Access (System Settings, Privacy & Security)" % e
            log("could not read %s" % e)

    if dry_run:
        print(json.dumps(out, indent=1))
        return 0
    doing("sending the report")
    try:
        r = call("POST", "/api/helper/report", {
            "version": VERSION,
            "photo_import_found": photo_import,
            "nas_mounted": nas,
            "problem": problem,
            "jobs": out,
        })
        log("reported %s jobs%s" % (r.get("recorded", 0), "" if nas else " (NAS not mounted)"))
        if stuck is not None:
            try:
                os.remove(STUCK)
            except OSError:
                pass
    except (urllib.error.URLError, OSError, ValueError) as e:
        log("could not send the report: %s" % e)
        return 1
    return 0 if problem is None else 1


# ---------- setup and launchd ----------

def setup(url):
    url = url.rstrip("/")
    if not url_ok(url):
        print("Give the platform's address, starting with https://")
        return 2
    write_json(CONFIG, {"url": url})
    print("Saved the platform address: " + url)
    if not shutil.which("security"):
        print("No Keychain on this computer; set SNAP_HELPER_KEY instead.")
        return 1
    print("Paste the key from Settings, Integrations, iMac helper when asked (twice).")
    # security asks for the key itself, so it never appears in a command line.
    r = subprocess.run(["security", "add-generic-password", "-U", "-a", os.environ.get("USER", "snap"), "-s", KEYCHAIN_SERVICE, "-w"])
    if r.returncode != 0:
        print("The key was not saved.")
        return 1
    print("Saved. Next: python3 %s run, then python3 %s install" % (sys.argv[0], sys.argv[0]))
    return 0


def install(minutes=5):
    script = os.path.abspath(__file__)
    os.makedirs(os.path.dirname(PLIST), exist_ok=True)
    os.makedirs(LOG_DIR, exist_ok=True)
    plist = """<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key><string>{label}</string>
    <key>ProgramArguments</key>
    <array>
        <string>/usr/bin/python3</string>
        <string>{script}</string>
        <string>run</string>
    </array>
    <key>StartInterval</key><integer>{secs}</integer>
    <key>RunAtLoad</key><true/>
    <key>StandardOutPath</key><string>{logs}/launchd.log</string>
    <key>StandardErrorPath</key><string>{logs}/launchd.log</string>
</dict>
</plist>
""".format(label=LABEL, script=script, secs=int(minutes) * 60, logs=LOG_DIR)
    with open(PLIST, "w") as f:
        f.write(plist)
    uid = str(os.getuid())
    # The helper takes over from job-folders.py: stop the old check so two
    # scripts never make folders at once. Its files are left where they are.
    if os.path.exists(OLD_PLIST):
        subprocess.run(["launchctl", "bootout", "gui/%s/%s" % (uid, OLD_LABEL)], capture_output=True)
        os.rename(OLD_PLIST, OLD_PLIST + ".off")
        print("Stopped the old job-folders check (its plist is now %s.off)." % OLD_PLIST)
    subprocess.run(["launchctl", "bootout", "gui/%s/%s" % (uid, LABEL)], capture_output=True)
    r = subprocess.run(["launchctl", "bootstrap", "gui/" + uid, PLIST])
    if r.returncode != 0:
        print("launchctl could not load " + PLIST)
        return 1
    # The Teams board listing has its own, quicker schedule, so a composite
    # shows on the board about a minute after it is saved.
    with open(TEAMS_PLIST, "w") as f:
        f.write(plist.replace(LABEL, TEAMS_LABEL).replace("<string>run</string>", "<string>teams-run</string>")
                .replace("<integer>%s</integer>" % (int(minutes) * 60), "<integer>60</integer>"))
    subprocess.run(["launchctl", "bootout", "gui/%s/%s" % (uid, TEAMS_LABEL)], capture_output=True)
    if subprocess.run(["launchctl", "bootstrap", "gui/" + uid, TEAMS_PLIST]).returncode != 0:
        print("launchctl could not load " + TEAMS_PLIST + " (the Teams board listing will not run by itself)")
    print("Installed: runs every %s minutes while the Mac is awake; the Teams board listing every minute." % minutes)
    print("Log: %s/snap-helper.log" % LOG_DIR)
    return 0


def uninstall():
    subprocess.run(["launchctl", "bootout", "gui/%s/%s" % (os.getuid(), LABEL)], capture_output=True)
    subprocess.run(["launchctl", "bootout", "gui/%s/%s" % (os.getuid(), TEAMS_LABEL)], capture_output=True)
    for path in (PLIST, TEAMS_PLIST):
        if os.path.exists(path):
            os.remove(path)
    print("Removed the scheduled run. No folders were touched.")
    return 0


def status():
    print("Version: " + VERSION)
    print("Scheduled run: %s" % ("installed" if os.path.exists(PLIST) else "not installed"))
    print("Teams board listing: %s" % ("installed, every minute" if os.path.exists(TEAMS_PLIST) else "not installed (run install)"))
    print("Old job-folders check: %s" % ("STILL INSTALLED" if os.path.exists(OLD_PLIST) else "off"))
    print("Platform: %s" % (platform_url() or "NOT set (run setup)"))
    print("Key: %s" % ("found" if helper_key() else "NOT found"))
    print("PHOTO IMPORT: %s" % (PHOTO_IMPORT if os.path.isdir(PHOTO_IMPORT) else "NOT found at " + PHOTO_IMPORT))
    for t in (JOB_TEMPLATE, SESSION_TEMPLATE):
        print("%s: %s" % (t, "found" if os.path.isdir(os.path.join(PHOTO_IMPORT, t)) else "NOT found"))
    print("NAS PHOTOS: %s" % ("mounted" if os.path.isdir(NAS_PHOTOS) else "not mounted (" + NAS_PHOTOS + ")"))
    path = os.path.join(LOG_DIR, "snap-helper.log")
    if os.path.exists(path):
        with open(path) as f:
            tail = f.readlines()[-5:]
        print("Last log lines:")
        sys.stdout.writelines(tail)
    return 0


def main(argv):
    cmd = argv[1] if len(argv) > 1 else ""
    if cmd == "setup" and len(argv) > 2:
        return setup(argv[2])
    if cmd == "run":
        return run(dry_run="--dry-run" in argv)
    if cmd == "check":  # what "run" starts; has no time limit of its own
        return check(dry_run="--dry-run" in argv)
    if cmd == "qa":  # also started by "run", after the check
        return qa(dry_run="--dry-run" in argv)
    if cmd == "teams":  # the Teams board listing, once
        return teams(dry_run="--dry-run" in argv)
    if cmd == "teams-run":  # what launchd starts every minute
        return teams_run()
    if cmd == "asked" and len(argv) > 3:  # what "teams-run" starts for a check someone asked for
        return asked(argv[2], argv[3])
    if cmd == "install":
        return install(argv[2] if len(argv) > 2 else 5)
    if cmd == "uninstall":
        return uninstall()
    if cmd == "status":
        return status()
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
