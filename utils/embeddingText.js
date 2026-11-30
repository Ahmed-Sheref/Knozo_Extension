export const stripEmbeddingHtml = value => typeof value === "string" ? value.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&(?:nbsp|amp|lt|gt|quot|#39);/g, m => (
{
    "&nbsp;": " ",
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#39;": "'"
} [m])).replace(/\s+/gu, " ").trim() : "";

// No images, markup or credentials are included in Atlas embedding input.
export function embeddingText(content)
{
    return [stripEmbeddingHtml(content.title), stripEmbeddingHtml(content.summary), (content.tags || []).filter(t => typeof t === "string").map(stripEmbeddingHtml).join(" "), stripEmbeddingHtml(content.rawText).slice(0, 2000)].filter(Boolean).join("\n");
}
