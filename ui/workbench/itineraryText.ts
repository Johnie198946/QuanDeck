/** Keep note titles and Library excerpts readable when an itinerary contains Markdown escapes. */
export function itineraryDisplayText(text: string) {
  return text.replace(/\[((?:\\.|[^\]\\\n])*)\]\(<https:\/\/maps\.apple\.com\/[^\s>]*#qd-itinerary-v1=[\w-]+>\)/g,
    (_, label: string) => label.replace(/\\([\\*\x60_~\[\]])/g, '$1'));
}
