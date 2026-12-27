"""From the repository to the game in Unreal, in one command: Setup.bat, or python Pipeline/setup.py [step ...].

Only the standard library here: this is what installs the rest. Every step looks at what is already there, so that running it again after a `git pull` only does what has changed.
What is written on the screen is in French, like the game; the full output of each step goes to Saved/Corniche/Setup/<step>.log.
When something stops, all that is needed to repair it goes into one file, Saved/Corniche/Rapport.txt.
"""
import argparse
import hashlib
import json
import os
import pathlib
import platform
import re
import shutil
import subprocess
import sys
import time

# abspath and not resolve(): a drive letter made with `subst`, for folders too deep for the compiler, has to stay what it is.
UNREAL = pathlib.Path(os.path.abspath(__file__)).parents[1]
PROJECT = UNREAL / "Corniche.uproject"
SAVED = UNREAL / "Saved/Corniche"
MEMORY = SAVED / "Setup.json"
REPORT = SAVED / "Rapport.txt"
GAME_LOG = UNREAL / "Saved/Logs/Corniche.log"
MAP = "/Game/Generated/Maps/Corniche"
MAP_FILE = UNREAL / "Content/Generated/Maps/Corniche.umap"
WINDOWS = os.name == "nt"
VENV = UNREAL / "Import/venv"
PYTHON = VENV / ("Scripts/python.exe" if WINDOWS else "bin/python")
SPACE = 25                              # GB: downloads and meshes 4, imported content and shaders the rest
BLENDER = (5, 0)                        # the oldest that opens the compressed models of the web version
DEEPEST = 130                           # longest path the build adds to that of the project, out of the 260 that Windows allows
OURS = "; Written by Pipeline/setup.py, not kept in the repository: the editor and the game start in the generated world."


class Stop(Exception):
    """Something only the person in front of the machine can settle. `log`: the file that tells more, when there is one."""
    log = None


def say(text=""):
    print(text, flush=True)


# ---- memory ----------------------------------------------------------------------------------------------------------------------------------------------

def remembered():
    try:
        return json.loads(MEMORY.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def remember(**values):
    MEMORY.parent.mkdir(parents=True, exist_ok=True)
    MEMORY.write_text(json.dumps({**remembered(), **values}, indent=1), encoding="utf-8")


def fingerprint(*places):
    """Of the content of files and folders, whatever the line endings."""
    out = hashlib.sha256()
    for place in places:
        for path in sorted(p for p in (place.rglob("*") if place.is_dir() else [place]) if p.is_file() and "__pycache__" not in p.parts):
            out.update(path.relative_to(UNREAL).as_posix().encode() + hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).digest())
    return out.hexdigest()


# ---- the engine ------------------------------------------------------------------------------------------------------------------------------------------

def _registry(version):
    if not WINDOWS:
        return []
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, rf"SOFTWARE\EpicGames\Unreal Engine\{version}", 0, winreg.KEY_READ | winreg.KEY_WOW64_64KEY) as key:
            return [winreg.QueryValueEx(key, "InstalledDirectory")[0]]
    except OSError:
        return []


def _launcher(version):
    path = pathlib.Path(os.environ.get("ProgramData", r"C:\ProgramData")) / "Epic/UnrealEngineLauncher/LauncherInstalled.dat"
    try:
        installed = json.loads(path.read_text(encoding="utf-8-sig"))["InstallationList"]
    except (OSError, ValueError, KeyError):
        return []
    return [entry["InstallLocation"] for entry in installed if entry.get("AppName") == f"UE_{version}"]


def engine(given=None):
    """Folder of the engine that the project asks for."""
    version = json.loads(PROJECT.read_text(encoding="utf-8"))["EngineAssociation"]
    for folder in [given] if given else [os.environ.get("UE_ROOT"), *_registry(version), *_launcher(version)]:
        if folder and (pathlib.Path(folder) / "Engine/Build/BatchFiles/Build.bat").exists():
            return pathlib.Path(folder)
    raise Stop(f"Unreal Engine {version} introuvable{f' dans {given}' if given else ''}. Installez-le depuis l'Epic Games Launcher, ou indiquez son dossier : --engine \"C:\\Program Files\\Epic Games\\UE_{version}\"")


def blender(given=None):
    """The newest Blender of this machine, or None."""
    name = "blender.exe" if WINDOWS else "blender"
    if given:
        path = pathlib.Path(given)
        path = path / name if path.is_dir() else path
        if not path.exists():
            raise Stop(f"Pas de Blender ici : {path}")
        return path
    homes = {os.environ[variable] for variable in ("ProgramFiles", "ProgramW6432") if os.environ.get(variable)}
    found = [(tuple(map(int, re.findall(r"\d+", path.parent.name))), path) for home in homes for path in pathlib.Path(home).glob(f"Blender Foundation/Blender */{name}")]
    newest = max(found, default=((), None))
    return newest[1] if newest[0] >= BLENDER else shutil.which("blender")


# ---- running things --------------------------------------------------------------------------------------------------------------------------------------

def call(name, command, show=None, cwd=None):
    """Runs a command, its output in a file and, for the lines that `show` picks, on the screen. Returns its exit code and its output."""
    log = SAVED / f"Setup/{name}.log"
    log.parent.mkdir(parents=True, exist_ok=True)
    lines = []
    with open(log, "w", encoding="utf-8") as out:
        out.write(" ".join(map(str, command)) + "\n\n")
        with subprocess.Popen([str(word) for word in command], cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, encoding="utf-8", errors="replace") as process:
            for line in process.stdout:
                out.write(line)
                line = line.rstrip()
                lines.append(line)
                if line and (show is None or show(line)):
                    say(f"    {line[:200]}")
        out.write(f"\nexit code {process.returncode}\n")
    return process.returncode, lines


def failure(name, what, lines):
    shown = "\n".join(f"    {line[:300]}" for line in lines[:12])
    stop = Stop(f"{what}{chr(10) if shown else ''}{shown}")
    stop.log = SAVED / f"Setup/{name}.log"
    return stop


# ---- one file to send when something stops ---------------------------------------------------------------------------------------------------------------

TROUBLE = re.compile(r"\berror\b[^:]*:|fatal error|Traceback|Assertion failed|Unhandled Exception|^\[Callstack\]|LogCorniche: Warning|LogOutputDevice: Error", re.I)


def machine(options):
    """What this machine is, one line for each thing that can matter."""
    try:
        root = engine(options.engine)
        built = json.loads((root / "Engine/Build/Build.version").read_text(encoding="utf-8"))
        unreal = f"{built['MajorVersion']}.{built['MinorVersion']}.{built['PatchVersion']}, {root}"
    except (Stop, OSError, ValueError, KeyError) as problem:
        unreal = f"version inconnue ({problem})"
    try:
        version = subprocess.run(["git", "rev-parse", "HEAD"], cwd=UNREAL, capture_output=True, text=True, timeout=10).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        version = ""
    free = shutil.disk_usage(UNREAL).free / 1e9
    return [f"Version du jeu : {version or 'inconnue'}", f"Système : {platform.platform()}, {platform.processor()}", f"Python : {sys.version.split()[0]}", f"Unreal : {unreal}", f"Dossier : {UNREAL}, {free:.0f} Go libres"]


def write_report(step, problem, log, options):
    """The message, the machine, every line that looks like a trouble with the two that follow it, and the end of the log. Without the name of the user in the paths."""
    lines = log.read_text(encoding="utf-8", errors="replace").splitlines() if log and log.exists() else []
    wanted = {near for at, line in enumerate(lines) if TROUBLE.search(line) for near in (at, at + 1, at + 2)}
    found = [lines[at][:600] for at in sorted(wanted) if at < len(lines)]
    text = "\n".join([f"Corniche Drive, {time.strftime('%Y-%m-%d %H:%M')}, étape {step}", "", str(problem), "", *machine(options), "", f"---- lignes d'erreur : {len(found)}", *found[:400], "", f"---- fin de {log}", *(line[:600] for line in lines[-150:]), ""])
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    for home in (str(pathlib.Path.home()), pathlib.Path.home().as_posix()):
        text = text.replace(home, "~")
    REPORT.write_text(text, encoding="utf-8")
    return REPORT


# ---- the steps: each returns what to write beside its name -----------------------------------------------------------------------------------------------

def python(options):
    """An environment of its own for the pipelines."""
    wanted = UNREAL / "Pipeline/requirements.txt"
    now = fingerprint(wanted)
    if PYTHON.exists() and remembered().get("python") == now and not options.force:
        return "déjà prêt"
    if sys.version_info < (3, 11):
        raise Stop(f"Python {sys.version.split()[0]} est trop ancien : il faut 3.11 ou plus récent, sur https://www.python.org/downloads/")
    if not PYTHON.exists():
        code, lines = call("python", [sys.executable, "-m", "venv", VENV])
        if code:
            raise failure("python", "Impossible de créer l'environnement Python.", lines[-12:])
    code, lines = call("python", [PYTHON, "-m", "pip", "install", "--disable-pip-version-check", "-r", wanted], lambda line: line.startswith(("Collecting", "Successfully", "ERROR")))
    if code:
        raise failure("python", "Les bibliothèques Python n'ont pas pu être installées.", [line for line in lines if "ERROR" in line] or lines[-12:])
    remember(python=now)
    return "installé"


def world(options):
    """Road, hills, buildings, photographs and textures, from the public surveys."""
    if not PYTHON.exists():
        raise Stop("L'environnement Python manque : lancez d'abord l'étape python.")
    code, lines = call("world", [PYTHON, "-m", "corniche_world", *(["--force"] if options.force else [])], cwd=UNREAL / "Pipeline")
    if code:
        raise failure("world", "La construction du monde s'est arrêtée. Relancez : ce qui est déjà téléchargé est gardé.", lines[-12:])
    done = [line for line in lines if line.endswith("up to date")]
    return "déjà à jour" if done and len(done) == len(lines) else "construit"


def cars(options):
    """The two cars: pictures of their instruments with the Python of the pipelines, meshes with Blender."""
    if not PYTHON.exists():
        raise Stop("L'environnement Python manque : lancez d'abord l'étape python.")
    force = ["--force"] if options.force else []
    code, lines = call("cars-pictures", [PYTHON, "-m", "corniche_cars.pictures", *force], cwd=UNREAL / "Pipeline")
    if code:
        raise failure("cars-pictures", "Les images des voitures n'ont pas pu être faites.", lines[-12:])
    program = blender(options.blender)
    if not program:
        REMINDERS.append(f"Il manque Blender {BLENDER[0]} ou plus récent (https://www.blender.org/download/) : sans lui, des formes simples remplacent les voitures. Installez-le puis relancez Setup.bat.")
        return "Blender introuvable, voitures remplacées par des formes simples"
    command = [program, "--background", "--factory-startup", "--python-exit-code", "1", "--python", UNREAL / "Pipeline/corniche_cars/__main__.py", "--", *force]
    code, lines = call("cars", command, lambda line: re.match(r"\w+: (up to date|\d+ s)$", line))
    done = [line for line in lines if re.match(r"\w+: (up to date|\d+ s)$", line)]
    if code or not done:
        raise failure("cars", "La fabrication des voitures s'est arrêtée.", lines[-12:])
    return "déjà à jour" if all(line.endswith("up to date") for line in done) else "construites"


def compile(options):
    """The C++ of the game and of its editor module. The build tool knows by itself what has changed."""
    if len(str(UNREAL)) > 260 - DEEPEST:
        raise Stop(f"Ce dossier est trop profond pour le compilateur ({len(str(UNREAL))} caractères) : {UNREAL}\n  Donnez-lui une lettre, puis relancez depuis cette lettre : subst U: \"{UNREAL.parent}\"")
    command = [engine(options.engine) / "Engine/Build/BatchFiles/Build.bat", "CornicheEditor", "Win64", "Development", f"-Project={PROJECT}", "-WaitMutex"]
    code, lines = call("compile", command, lambda line: re.match(r"\[\d+/\d+\]|Target|Total|Result", line) or "error" in line.lower())
    if code:
        if any("Live Coding is active" in line for line in lines):
            raise Stop("L'éditeur Unreal est ouvert sur ce projet : fermez-le, puis relancez.")
        errors = list(dict.fromkeys(line for line in lines if re.search(r"\berror\b[^:]*:|fatal error", line, re.I)))
        raise failure("compile", "Le jeu ne compile pas.", errors or lines[-12:])
    return "à jour" if any("Target is up to date" in line for line in lines) else "compilé"


def _import_mark():
    steps = UNREAL / "Import/steps.json"
    return fingerprint(UNREAL / "Shaders", UNREAL / "Content/Python", UNREAL / "Source/CornicheEditor", UNREAL / "Data", *([steps] if steps.exists() else []))


def bring_in(options):
    """Turns the files of the pipelines into assets and a level, inside the editor."""
    now = _import_mark()
    if MAP_FILE.exists() and remembered().get("import") == now and not options.force:
        return "déjà à jour"
    editor, report = engine(options.engine) / "Engine/Binaries/Win64/UnrealEditor-Cmd.exe", SAVED / "Build.json"
    report.unlink(missing_ok=True)
    # An empty map of the engine: the script opens the one it needs.
    command = [editor, PROJECT, "/Engine/Maps/Entry", f"-ExecutePythonScript=build_world.py{' --force' if options.force else ''}", "-unattended", "-nosplash", "-stdout", "-FullStdOutLogOutput"]
    code, lines = call("import", command, lambda line: "Corniche:" in line)
    if not report.exists():
        errors = [line for line in lines if re.search(r"Error:|Fatal|Assertion", line)]
        raise failure("import", f"L'éditeur s'est arrêté sans finir (code {code}).", errors[-12:] or lines[-12:])
    result = json.loads(report.read_text(encoding="utf-8"))
    if result["error"]:
        raise failure("import", "L'import dans Unreal a échoué.", result["error"].strip().splitlines()[-12:])
    if not MAP_FILE.exists():
        raise failure("import", "L'import s'est terminé, mais la carte n'a pas été écrite.", lines[-12:])
    remember(**{"import": now})
    return f"importé en {result['seconds']['all'] / 60:.0f} min"


def start_map(options):
    """Makes the generated world the one that opens, in a file that belongs to this machine only."""
    path = UNREAL / "Config/UserEngine.ini"
    if not MAP_FILE.exists():
        return "pas encore de carte"
    if path.exists() and OURS not in path.read_text(encoding="utf-8", errors="replace"):
        return f"laissé tel quel, il est à vous : {path.name}"
    path.write_text(f"{OURS}\n[/Script/EngineSettings.GameMapsSettings]\nEditorStartupMap={MAP}\nGameDefaultMap={MAP}\n", encoding="utf-8")
    return "carte de départ réglée"


REMINDERS = []                          # what is missing without stopping anything, said once more at the end
STEPS = {"python": (python, "Bibliothèques Python"), "world": (world, "Monde : relevés, route, bâtiments"), "cars": (cars, "Voitures : formes et matières"), "compile": (compile, "Code C++"), "import": (bring_in, "Import dans Unreal"), "map": (start_map, "Carte de départ")}


# ---- once it is all there --------------------------------------------------------------------------------------------------------------------------------

def play(options):
    """Starts the game and waits for its end: a game that stops by itself leaves its reasons."""
    program = engine(options.engine) / "Engine/Binaries/Win64/UnrealEditor.exe"
    if not MAP_FILE.exists():
        raise Stop("Le monde n'est pas encore construit : lancez d'abord Setup.bat et laissez-le aller au bout.")
    say("Le jeu démarre. Sa fenêtre peut rester noire une minute, puis il montre ce qu'il prépare.\nLe premier lancement prépare toutes les matières : comptez plusieurs minutes. Les suivants sont bien plus courts.\nLaissez cette fenêtre ouverte : si le jeu s'arrête tout seul, elle dira pourquoi.")
    before = GAME_LOG.stat().st_mtime if GAME_LOG.exists() else 0
    code = subprocess.call([str(program), str(PROJECT), MAP, "-game", *options.rest])
    fresh = GAME_LOG.exists() and GAME_LOG.stat().st_mtime > before
    lines = GAME_LOG.read_text(encoding="utf-8", errors="replace").splitlines() if fresh else []
    fatal = [line for line in lines if re.search(r"Fatal error|Assertion failed|Unhandled Exception", line)]
    if not code and not fatal:
        say("Le jeu est fermé.")
        return
    stop = Stop("\n".join([f"Le jeu s'est arrêté tout seul (code {code}).", *(f"    {line[:300]}" for line in fatal[:6])]))
    stop.log = GAME_LOG if fresh else None
    raise stop


RUNS = (("rs6", "Straight"), ("svj", "Straight,Lap"))
SHOWN = (("average_fps", "images/s"), ("low_1_percent_fps", "1 % bas"), ("low_01_percent_fps", "0,1 % bas"), ("median_ms", "médiane ms"), ("p95_ms", "p95 ms"), ("p99_ms", "p99 ms"), ("gpu_median_ms", "carte ms"),
         ("game_median_ms", "jeu ms"), ("hitches", "à-coups"))


def measure(options):
    """The measured runs, one car after the other, in windows of their own; then a table of what they have written."""
    editor, before = engine(options.engine) / "Engine/Binaries/Win64/UnrealEditor-Cmd.exe", set(SAVED.glob("*-*.json"))
    if not MAP_FILE.exists():
        raise Stop("Il n'y a pas encore de monde à mesurer : lancez d'abord Setup.bat.")
    for car, runs in RUNS:
        say(f"{car} : {runs}. Ne touchez à rien pendant la mesure.")
        call(f"measure-{car}", [editor, PROJECT, MAP, "-game", "-fullscreen", "-ResX=1920", "-ResY=1080", f"-CornicheCar={car}", f"-CornicheRun={runs}", "-CornicheQuit", "-stdout", "-FullStdOutLogOutput", *options.rest], lambda line: "LogCorniche" in line)
    found = sorted(set(SAVED.glob("*-*.json")) - before, key=lambda path: path.stat().st_mtime)
    if not found:
        raise Stop(f"Aucun résultat : voir {SAVED / 'Setup'}")
    table = ["| essai | " + " | ".join(title for _, title in SHOWN) + " |", "| --- |" + " --- |" * len(SHOWN)]
    for path in found:
        result = json.loads(path.read_text(encoding="utf-8"))
        name = f"{result['run']}, {result['car']}, {result['profile']}"
        times = result.get("frame_times")
        table.append(f"| {name} | " + (" | ".join(f"{times[key]:.1f}" for key, _ in SHOWN) if times else f"{result.get('problem')} |" + " |" * (len(SHOWN) - 2)) + " |")
    text = "\n".join(table)
    (SAVED / "Measures.md").write_text(text + "\n", encoding="utf-8")
    say(text)


def main(words):
    parser = argparse.ArgumentParser(description="Installe Corniche Drive sous Unreal : bibliothèques, monde, code, import. Sans étape, tout ce qui a changé.")
    parser.add_argument("steps", nargs="*", metavar="étape", help=f"{', '.join(STEPS)}, play (lancer le jeu) ou measure (essais mesurés)")
    parser.add_argument("--engine", help="dossier d'Unreal Engine, s'il n'est pas trouvé tout seul")
    parser.add_argument("--blender", help="dossier de Blender, s'il n'est pas trouvé tout seul")
    parser.add_argument("--force", action="store_true", help="tout refaire")
    options, options.rest = parser.parse_known_args(words)
    unknown = [name for name in options.steps if name not in (*STEPS, "play", "measure")]
    if unknown:
        parser.error(f"étape inconnue : {', '.join(unknown)}")
    if options.rest and not {"play", "measure"} & set(options.steps):
        parser.error(f"option inconnue : {' '.join(options.rest)}")
    names, under_way = options.steps or list(STEPS), "début"
    try:
        if not options.steps:
            say(f"Unreal Engine : {engine(options.engine)}")
            free = shutil.disk_usage(UNREAL).free / 1e9
            if free < SPACE and not MAP_FILE.exists():
                raise Stop(f"Il reste {free:.0f} Go sur ce disque, il en faut {SPACE}.")
        for number, name in enumerate(names):
            under_way = name
            if name in ("play", "measure"):
                {"play": play, "measure": measure}[name](options)
                continue
            step, title = STEPS[name]
            say(f"[{number + 1}/{len(names)}] {title}")
            start = time.time()
            say(f"  {step(options)} ({time.time() - start:.0f} s)")
    except Stop as problem:
        say(f"\nARRÊT : {problem}")
        # What the message already settles needs no report.
        if problem.log:
            say(f"  Tout le détail : {problem.log}\n\n  Pour faire réparer, envoyez ce seul fichier à Claude :\n  {write_report(under_way, problem, problem.log, options)}")
        return 1
    for reminder in REMINDERS:
        say(f"\nÀ SAVOIR : {reminder}")
    if not options.steps:
        say("\nTout est prêt. Play.bat lance le jeu ; Corniche.uproject ouvre l'éditeur.")
    return 0


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(errors="replace")
    sys.exit(main(sys.argv[1:]))
