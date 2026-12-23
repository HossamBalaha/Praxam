"""DiffParser — reads a unified diff (.diff / .patch) and prints a summary.

The v0.2.0 .diff-support companion: the IDE highlights and edits .diff
files like any other language, and this script processes them — every
touched file, every hunk header, and the +/- line tallies.

Run with the diff path as the single argument (defaults to the Language
Lab's PatchDemo.diff):
    python DiffParser.py "Languages/Language Lab/PatchDemo.diff"
"""
import sys
from pathlib import Path


def ParseDiff(text):
  """Parse one unified diff into per-file hunk records."""
  # The per-file records: {path, oldPath, hunks, added, removed}.
  records = []
  # The current file record being accumulated.
  current = None
  # Walk the diff line by line.
  for line in text.splitlines():
    if (line.startswith("diff --git ")):
      # A new file section starts. Guard the split: a --no-prefix header
      # carries two bare paths with no " b/" separator, and a truncated
      # header must not take the parser down with it.
      headerSplit = line.split(" b/", 1)
      if (len(headerSplit) == 2):
        current = {"path" : headerSplit[1], "oldPath": headerSplit[0].replace("diff --git a/", ""),
                   "hunks": [], "added": 0, "removed": 0}
      else:
        barePathText = line[len("diff --git "):].split()
        fallbackPath = barePathText[-1] if barePathText else ""
        current = {"path" : fallbackPath, "oldPath": fallbackPath,
                   "hunks": [], "added": 0, "removed": 0}
      records.append(current)
    elif (line.startswith("@@")):
      # A hunk header lands on the current file.
      if (current is not None):
        current["hunks"].append(line.strip())
    elif (line.startswith("+") and not (line.startswith("+++"))):
      # An added line.
      if (current is not None):
        current["added"] += 1
    elif (line.startswith("-") and not (line.startswith("---"))):
      # A removed line.
      if (current is not None):
        current["removed"] += 1
  # Return every file record.
  return records


def Main():
  """Read the diff path (or the default) and print the summary."""
  # Resolve the argument or the shipped default.
  diffPath = Path(sys.argv[1]) if (len(sys.argv) > 1) else Path(__file__).resolve().parents[
                                                             2] / "Languages" / "Language Lab" / "PatchDemo.diff"
  # Guard a missing file cleanly.
  if (not diffPath.exists()):
    print(f"File not found: {diffPath}")
    return 1
  # Parse and summarize.
  records = ParseDiff(diffPath.read_text(encoding="utf-8"))
  totalAdded = sum(r["added"] for r in records)
  totalRemoved = sum(r["removed"] for r in records)
  print(f"{diffPath.name}: {len(records)} file(s) changed, +{totalAdded} / -{totalRemoved}")
  for record in records:
    print(f"\n  {record['path']}")
    print(f"    +{record['added']} -{record['removed']} in {len(record['hunks'])} hunk(s)")
    for hunk in record["hunks"][:4]:
      print(f"      {hunk}")
  # Success.
  return 0


if __name__ == "__main__":
  raise SystemExit(Main())
