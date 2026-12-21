/**
 * One JSON-LD graph for a landing page.
 *
 * `<` is escaped so a string in the copy cannot close the script element.
 * The copy is ours, but the escape is the difference between data and markup.
 */
export default function JsonLd({ graph }: { graph: readonly unknown[] }) {
  const json = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': graph,
  }).replace(/</g, '\\u003c');

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: json }}
    />
  );
}
