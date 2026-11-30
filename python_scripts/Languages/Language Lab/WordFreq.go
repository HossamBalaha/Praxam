// WordFreq.go — runs through `go run` (the runtime registry's Go entry).
// Convention: camelCase variables, PascalCase exported names.
package main

import (
	"fmt"
	"sort"
	"strings"
)

// CountWords tallies every word in the text.
func CountWords(text string) map[string]int {
	// The per-word counts.
	counts := make(map[string]int)
	// Split and count.
	for _, word := range strings.Fields(text) {
		counts[strings.ToLower(word)]++
	}
	return counts
}

// The demo entry point.
func main() {
	text := "the quick brown fox jumps over the lazy dog the fox"
	counts := CountWords(text)
	// Sort the words for a stable report.
	words := make([]string, 0, len(counts))
	for word := range counts {
		words = append(words, word)
	}
	sort.Strings(words)
	for _, word := range words {
		fmt.Printf("%s x%d\n", word, counts[word])
	}
}
