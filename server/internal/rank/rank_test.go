package rank

import (
	"strings"
	"testing"
	"unicode/utf8"
)

func TestRelevantChunkWins(t *testing.T) {
	chunks := []string{
		"Sourdough bread needs a starter, flour, water and salt. Bake it in a hot oven.",
		"Goroutines are lightweight threads. Channels let goroutines communicate safely.",
		"The weather tomorrow will be sunny with a light breeze in the afternoon.",
	}
	scores := BM25("how do goroutines use channels", chunks)
	if !(scores[1] > scores[0] && scores[1] > scores[2]) {
		t.Fatalf("relevant chunk should win, scores = %v", scores)
	}
	if scores[0] != 0 {
		t.Errorf("unrelated chunk should score 0, got %v", scores[0])
	}

	top := TopChunks("goroutines channels", chunks, 1)
	if len(top) != 1 || top[0] != chunks[1] {
		t.Fatalf("TopChunks = %q", top)
	}
}

func TestTopChunksKeepsDocumentOrder(t *testing.T) {
	chunks := []string{"alpha beta", "nothing here", "beta beta beta"}
	top := TopChunks("beta", chunks, 2)
	if top[0] != chunks[0] || top[1] != chunks[2] {
		t.Fatalf("want document order, got %q", top)
	}
}

func TestChunkNeverExceedsSize(t *testing.T) {
	// Multi-byte runes, a huge unbroken word, long and short paragraphs.
	text := strings.Repeat("Ünïcödé 日本語のテキスト and words. ", 80) + "\n\n" +
		strings.Repeat("x", 1500) + "\n\n" +
		"short para\n\n" + strings.Repeat("medium paragraph text ", 12)

	for _, size := range []int{50, 120, 600} {
		chunks := Chunk(text, size)
		if len(chunks) < 2 {
			t.Fatalf("size %d: expected several chunks, got %d", size, len(chunks))
		}
		for i, c := range chunks {
			if n := utf8.RuneCountInString(c); n > size || n == 0 {
				t.Errorf("size %d: chunk %d has %d runes", size, i, n)
			}
			if !utf8.ValidString(c) {
				t.Errorf("size %d: chunk %d is not valid UTF-8", size, i)
			}
		}
	}
}

func TestChunkPacksShortParagraphs(t *testing.T) {
	chunks := Chunk("one\n\ntwo\n\nthree", 600)
	if len(chunks) != 1 || chunks[0] != "one\n\ntwo\n\nthree" {
		t.Fatalf("got %q", chunks)
	}
}

func TestScore(t *testing.T) {
	if got := Score(1, 0); got != 0.4 {
		t.Errorf("Score(1,0) = %v", got)
	}
	if Prior(0, 10) != 1 || Prior(9, 10) != 0.5 {
		t.Errorf("prior range wrong")
	}
}

func TestPlainLinks(t *testing.T) {
	cases := map[string]string{
		`[England](https://en.wikipedia.org/wiki/England "England team") advanced.[\[7\]](https://e.org/#cite-7)`: "England advanced.",
		`See [Go (language)](https://en.wikipedia.org/wiki/Go_(programming_language)) docs`:                       "See Go (language) docs",
		`![logo](/img/a.png) Title and ![](x.png)text`:                                                            " Title and text",
		`- [Home](/) - [Docs](/docs)`:                     "- Home - Docs",
		"plain [brackets] and (parentheses) stay":         "plain [brackets] and (parentheses) stay",
		`Water boils at 100 °C.\[3\] It freezes at 0 °C.`: "Water boils at 100 °C. It freezes at 0 °C.",
	}
	for in, want := range cases {
		if got := PlainLinks(in); got != want {
			t.Errorf("PlainLinks(%q)\n got %q\nwant %q", in, got, want)
		}
	}
}
