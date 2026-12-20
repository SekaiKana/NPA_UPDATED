/**
 * The Japanese documents.
 *
 * `<html lang>` stays the shell's language: the navigation and the footer
 * follow the visitor's EN/JP preference, which the server does not know, and
 * reading `headers()` here would make every route dynamic. The page itself
 * is Japanese in the HTML, so the language is marked on this element. The
 * type rules that key off `html[lang=ja]` also key off `[lang=ja]`.
 */
export default function JaLayout({ children }: { children: React.ReactNode }) {
  return <div lang="ja">{children}</div>;
}
