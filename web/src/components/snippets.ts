import type { Snippet } from "./CodeBlock";

/** Code samples for calling the API, used on the landing page and dashboard. */
export function apiSnippets(origin: string, key = "YOUR_API_KEY", body?: object): Snippet[] {
  const payload = body ?? { query: "latest research on retrieval augmented generation", search_depth: "advanced", include_answer: true };
  const json = JSON.stringify(payload, null, 2);
  const indented = (n: number) => json.split("\n").map((l, i) => (i === 0 ? l : " ".repeat(n) + l)).join("\n");
  const py = JSON.stringify(payload, null, 4)
    .replace(/\btrue\b/g, "True").replace(/\bfalse\b/g, "False").replace(/\bnull\b/g, "None");
  return [
    {
      label: "cURL",
      code: `curl -X POST ${origin}/search \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '${json.replace(/'/g, "'\\''")}'`,
    },
    {
      label: "Python",
      code: `import requests

resp = requests.post(
    "${origin}/search",
    headers={"Authorization": "Bearer ${key}"},
    json=${py.split("\n").map((l, i) => (i === 0 ? l : "    " + l)).join("\n")},
    timeout=90,
)
for result in resp.json()["results"]:
    print(result["score"], result["title"], result["url"])`,
    },
    {
      label: "Node.js",
      code: `const resp = await fetch("${origin}/search", {
  method: "POST",
  headers: {
    Authorization: "Bearer ${key}",
    "Content-Type": "application/json",
  },
  body: JSON.stringify(${indented(2)}),
});
const { answer, results } = await resp.json();`,
    },
  ];
}
