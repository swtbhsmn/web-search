// Package answer generates a cited answer with any OpenAI-compatible LLM.
package answer

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"
)

// Client calls POST {BaseURL}/chat/completions.
type Client struct {
	BaseURL string // e.g. http://localhost:11434/v1
	APIKey  string // optional
	Model   string
	HTTP    *http.Client
}

// Source is one numbered search result given to the model as context.
type Source struct {
	Title, URL, Content string
}

// Enabled reports whether an LLM is configured.
func (c *Client) Enabled() bool { return c != nil && c.BaseURL != "" && c.Model != "" }

const systemPrompt = `You are a search assistant. Answer the question using ONLY the numbered search results provided.
Cite the sources you use inline as [1], [2], etc., matching the result numbers.
If the results do not contain the answer, say so plainly instead of guessing.`

// Generate answers query from sources. advanced asks for a longer answer.
func (c *Client) Generate(ctx context.Context, query string, sources []Source, advanced bool) (string, error) {
	length := "Answer in 2-4 sentences."
	if advanced {
		length = "Answer in a few well-structured paragraphs."
	}

	var ctxText strings.Builder
	for i, s := range sources {
		fmt.Fprintf(&ctxText, "[%d] %s\nURL: %s\n%s\n\n", i+1, s.Title, s.URL, truncate(s.Content, 2000))
	}

	body, err := json.Marshal(map[string]any{
		"model":       c.Model,
		"temperature": 0.2,
		"messages": []map[string]string{
			{"role": "system", "content": systemPrompt + "\n" + length},
			{"role": "user", "content": "Question: " + query + "\n\nSearch results:\n\n" + ctxText.String()},
		},
	})
	if err != nil {
		return "", fmt.Errorf("answer: encode request: %w", err)
	}

	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL+"/chat/completions", bytes.NewReader(body))
	if err != nil {
		return "", fmt.Errorf("answer: build request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	if c.APIKey != "" {
		req.Header.Set("Authorization", "Bearer "+c.APIKey)
	}

	resp, err := c.HTTP.Do(req)
	if err != nil {
		return "", fmt.Errorf("answer: request: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		msg, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return "", fmt.Errorf("answer: status %d: %s", resp.StatusCode, msg)
	}

	var out struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return "", fmt.Errorf("answer: decode response: %w", err)
	}
	if len(out.Choices) == 0 || strings.TrimSpace(out.Choices[0].Message.Content) == "" {
		return "", errors.New("answer: empty completion")
	}
	return strings.TrimSpace(out.Choices[0].Message.Content), nil
}

// truncate shortens s to at most n runes.
func truncate(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n]) + "…"
}
