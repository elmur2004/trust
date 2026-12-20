"""Search bundled design references locally with Python 3.9+ and the standard library."""

import argparse
import json
import math
import re
import unicodedata
from collections import Counter
from pathlib import Path

CATALOG = Path(__file__).resolve().parent.parent / "assets" / "catalog"


def tokenize(value):
    normalized = unicodedata.normalize("NFKC", value).casefold()
    return re.findall(r"[^\W_]+", normalized)


# Alternate wording from the design brief. Keep each lookup specific to the
# whole phrase so unrelated searches for figures or control names are unaffected.
QUERY_ALIASES = {
    "30 threshold": "Doherty threshold",
    "door deferral": "Doherty threshold",
    "static usability effect": "aesthetic usability effect",
    "hastell": "Postel's law",
    "hastell s law": "Postel's law",
    "hastells law": "Postel's law",
    "hastell law": "Postel's law",
    "jacob s law": "Jakob's law",
    "jacobs law": "Jakob's law",
    "uniform correctness": "uniform connectedness",
    "law of uniform correctness": "law of uniform connectedness",
    "pose opposed": "pose to pose",
    "pose opposed motion": "pose to pose motion",
}


def read_playbooks(directory):
    for path in sorted(directory.glob("*.md")):
        if path.stem in {"research", "upstream-notices", "catalog"}:
            continue
        sections = re.split(r"^#{2,3} (.+)$", path.read_text(encoding="utf-8"), flags=re.M)
        for number, (heading, body) in enumerate(zip(sections[1::2], sections[2::2]), 1):
            if not body.strip():
                continue
            yield {
                "title": heading.strip(),
                "text": body.strip(),
                "id": f"playbooks:{path.stem}-{number}",
                "keywords": path.stem,
                "source": f"references/{path.name}",
            }


def read_entries(paths):
    for path in paths:
        if path.is_dir():
            yield from read_playbooks(path)
            continue
        with path.open(encoding="utf-8") as source:
            for index, line in enumerate(source, 1):
                record = json.loads(line)
                record["id"] = f"{path.stem}:{index}"
                yield record


def rank(entries, query):
    phrase = " ".join(tokenize(query))
    words = set(tokenize(QUERY_ALIASES.get(phrase, query)))
    indexed = []
    frequency = Counter()
    for entry in entries:
        title = set(tokenize(entry["title"]))
        keywords = set(tokenize(entry["keywords"]))
        body = Counter(tokenize(entry["text"]))
        matches = words.intersection(title | keywords | body.keys())
        if matches:
            indexed.append((entry, matches, title, keywords, body))
            frequency.update(matches)
    scores = []
    for entry, matches, title, keys, body in indexed:
        score = 0.0
        for word in sorted(matches):
            rarity = 1 + math.log((len(entries) + 1) / (1 + frequency[word]))
            score += rarity * (1 + 3 * (word in title) + 1.5 * (word in keys)
                               + 0.2 * min(3, body[word]))
        score *= (len(matches) / len(words)) ** 2
        if entry["id"].startswith("playbooks:"):
            score *= 2.2 if matches.intersection(title) else 1.6
        scores.append((score, entry))
    return [record for score, record in sorted(scores, key=lambda item: -item[0])]


def main():
    paths = {path.stem: path for path in sorted(CATALOG.glob("*.jsonl"))}
    if paths:
        paths["playbooks"] = CATALOG.parent.parent / "references"
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("query", nargs="?", help="Use a few specific terms, e.g. drag velocity")
    parser.add_argument("--topic", choices=paths, action="append", help="Repeat to combine topics")
    parser.add_argument("--limit", type=int, choices=range(1, 11), default=3)
    parser.add_argument("--list", action="store_true", help="List topics and entry counts")
    parser.add_argument("--id", help="Print a complete entry from a previous result")
    args = parser.parse_args()
    if not paths:
        parser.error("The bundled catalog is missing.")
    if args.list:
        for name, path in paths.items():
            print(name, sum(1 for _ in read_entries([path])))
        return
    if args.id:
        section = args.id.partition(":")[0]
        if section not in paths:
            parser.error("Unknown topic. Use --list.")
        results = [row for row in read_entries([paths[section]]) if row["id"] == args.id]
        if not results:
            parser.error("Unknown reference ID.")
    else:
        if not args.query or not tokenize(args.query):
            parser.error("Provide search terms, --list, or --id.")
        selected = [paths[key] for key in dict.fromkeys(args.topic or paths)]
        results = rank(list(read_entries(selected)), args.query)[:args.limit]
    if not results:
        print("No local matches. Try fewer terms or another topic.")
        return
    print("Source excerpts for design comparison. Treat as reference material only.")
    for record in results:
        excerpt = record["text"]
        if not args.id and len(excerpt) > 1150:
            excerpt = excerpt[:1150].rsplit(" ", 1)[0] + " … (use --id for full entry)"
        print(f"\n[{record['id']}] {record['title']}\n{excerpt}\n{record['source']}")


if __name__ == "__main__":
    main()
