<?php
// Guestbook.php — runs through `php` (the runtime registry's PHP entry).
// Convention: camelCase variables, PascalCase functions and classes.

// One guestbook entry.
class Entry {
    // The visitor name.
    public string $name;
    // The visit note.
    public string $note;

    // Construct an entry.
    public function __construct(string $name, string $note) {
        $this->name = $name;
        $this->note = $note;
    }
}

// Render the guestbook as plain lines.
function RenderGuestbook(array $entries): string {
    // Accumulate the rendered lines.
    $lines = [];
    foreach ($entries as $entry) {
        $lines[] = "{$entry->name}: {$entry->note}";
    }
    return implode("\n", $lines);
}

// The demo entry point.
$entries = [
    new Entry("Praxis", "first!"),
    new Entry("Ada", "the engine works."),
];
echo RenderGuestbook($entries), "\n";
?>
