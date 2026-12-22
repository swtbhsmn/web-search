// Package rank splits documents into chunks and scores them with BM25.
package rank

import (
	"math"
	"regexp"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"
)

// BM25 parameters.
const (
	k1 = 1.5
	b  = 0.75
)

// stopwords are ignored when tokenizing: they carry no relevance signal.
var stopwords = map[string]bool{
	"a": true, "an": true, "and": true, "are": true, "as": true, "at": true,
	"be": true, "by": true, "for": true, "from": true, "how": true, "in": true,
	"is": true, "it": true, "of": true, "on": true, "or": true, "that": true,
	"the": true, "this": true, "to": true, "was": true, "what": true,
	"when": true, "where": true, "which": true, "who": true, "why": true,
	"will": true, "with": true, "does": true, "do": true, "can": true,
}

// Tokenize lowercases s and splits it into letter/digit words, minus stopwords.
func Tokenize(s string) []string {
	words := strings.FieldsFunc(strings.ToLower(s), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsDigit(r)
	})
	out := words[:0]
	for _, w := range words {
		if !stopwords[w] {
			out = append(out, w)
		}
	}
	return out
}

// BM25 scores every doc against query, using docs as the corpus.
// idf = ln((N-df+0.5)/(df+0.5) + 1), which is always positive.
func BM25(query string, docs []string) []float64 {
	scores := make([]float64, len(docs))
	terms := unique(Tokenize(query))
	if len(terms) == 0 || len(docs) == 0 {
		return scores
	}

	tfs := make([]map[string]int, len(docs))
	lens := make([]float64, len(docs))
	var total float64
	df := map[string]int{}
	for i, d := range docs {
		toks := Tokenize(d)
		tfs[i] = map[string]int{}
		for _, t := range toks {
			tfs[i][t]++
		}
		for _, t := range terms {
			if tfs[i][t] > 0 {
				df[t]++
			}
		}
		lens[i] = float64(len(toks))
		total += lens[i]
	}
	avgdl := total / float64(len(docs))
	if avgdl == 0 {
		return scores
	}

	n := float64(len(docs))
	for _, t := range terms {
		idf := math.Log((n-float64(df[t])+0.5)/(float64(df[t])+0.5) + 1)
		for i := range docs {
			tf := float64(tfs[i][t])
			if tf == 0 {
				continue
			}
			scores[i] += idf * tf * (k1 + 1) / (tf + k1*(1-b+b*lens[i]/avgdl))
		}
	}
	return scores
}

// Relevance squashes a BM25 score into 0..1.
func Relevance(bm25 float64) float64 { return 1 - math.Exp(-bm25/5) }

// Prior maps a search-engine rank (0-based, out of n) to 1.0 .. 0.5.
func Prior(rank, n int) float64 {
	if n <= 1 {
		return 1
	}
	return 1 - 0.5*float64(rank)/float64(n-1)
}

// Score blends the rank prior with BM25 relevance, rounded to 4 decimals.
func Score(prior, bm25 float64) float64 {
	return math.Round((0.4*prior+0.6*Relevance(bm25))*1e4) / 1e4
}

// TopChunks returns the n chunks that best match query, in document order.
func TopChunks(query string, chunks []string, n int) []string {
	if n >= len(chunks) {
		return chunks
	}
	scores := BM25(query, chunks)
	idx := make([]int, len(chunks))
	for i := range idx {
		idx[i] = i
	}
	// Stable: ties keep document order, so no match at all yields the lead.
	sort.SliceStable(idx, func(a, b int) bool { return scores[idx[a]] > scores[idx[b]] })
	idx = idx[:n]
	sort.Ints(idx)

	out := make([]string, n)
	for i, j := range idx {
		out[i] = chunks[j]
	}
	return out
}

// Chunk splits text into chunks of at most size runes. Paragraphs (separated
// by blank lines) are packed greedily; longer paragraphs are hard-split.
func Chunk(text string, size int) []string {
	var chunks []string
	var cur strings.Builder
	curLen := 0
	flush := func() {
		if curLen > 0 {
			chunks = append(chunks, cur.String())
			cur.Reset()
			curLen = 0
		}
	}

	text = strings.ReplaceAll(text, "\r\n", "\n")
	for _, para := range strings.Split(text, "\n\n") {
		para = strings.TrimSpace(para)
		if para == "" {
			continue
		}
		for _, piece := range hardSplit(para, size) {
			n := utf8.RuneCountInString(piece)
			if curLen > 0 && curLen+2+n > size {
				flush()
			}
			if curLen > 0 {
				cur.WriteString("\n\n")
				curLen += 2
			}
			cur.WriteString(piece)
			curLen += n
		}
	}
	flush()
	return chunks
}

var (
	mdImage    = regexp.MustCompile(`!\[[^\]]*\]\([^)]*\)`)
	mdLink     = regexp.MustCompile(`\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)`)
	mdFootnote = regexp.MustCompile(`\[\\\[\d+\\\]\]\([^)]*\)|\\\[\d+\\\]`) // Wikipedia's [\[7\]](#cite) and \[7\]
	spaces     = regexp.MustCompile(`[ \t]{2,}`)
)

// PlainLinks removes images, link targets and footnote marks from markdown,
// keeping link text. It is a plain text filter: a link inside a code span is
// changed too, which is rare in the prose that passages come from. Passages read better without them and use fewer tokens,
// and URLs no longer count as words when scoring.
func PlainLinks(md string) string {
	md = mdImage.ReplaceAllString(md, "")
	md = mdFootnote.ReplaceAllString(md, "")
	md = mdLink.ReplaceAllString(md, "$1")
	return spaces.ReplaceAllString(md, " ")
}

// hardSplit cuts s into pieces of at most size runes, preferring to cut at
// whitespace in the second half of each window.
func hardSplit(s string, size int) []string {
	r := []rune(s)
	var out []string
	for len(r) > size {
		cut := size
		for i := size; i > size/2; i-- {
			if unicode.IsSpace(r[i]) {
				cut = i
				break
			}
		}
		if piece := strings.TrimSpace(string(r[:cut])); piece != "" {
			out = append(out, piece)
		}
		r = []rune(strings.TrimSpace(string(r[cut:])))
	}
	if len(r) > 0 {
		out = append(out, string(r))
	}
	return out
}

func unique(ss []string) []string {
	seen := map[string]bool{}
	out := ss[:0:0]
	for _, s := range ss {
		if !seen[s] {
			seen[s] = true
			out = append(out, s)
		}
	}
	return out
}
