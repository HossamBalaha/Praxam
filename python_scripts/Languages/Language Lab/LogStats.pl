#!/usr/bin/env perl
# LogStats.pl — runs through `perl` (the runtime registry's Perl entry).
# Convention: camelCase variables, PascalCase subroutines.

# Tally the severity levels in the log lines.
sub TallyLevels {
    # The per-level counts.
    my %counts = ();
    foreach my $line (@_) {
        if ($line =~ /(INFO|WARN|ERROR|DEBUG)/) {
            $counts{$1} += 1;
        }
    }
    return \%counts;
}

# The demo entry point.
my @lines = (
    "INFO session started",
    "DEBUG cache warm",
    "ERROR disk full",
    "WARN retry in 4s",
    "ERROR disk still full",
);
my $counts = TallyLevels(@lines);
foreach my $level (sort keys %$counts) {
    printf "%-6s x%d\n", $level, $counts->{$level};
}
