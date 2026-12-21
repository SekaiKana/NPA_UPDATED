import { Fragment, type ReactNode } from 'react';
import Decode from '@/components/motion/Decode';
import DisplayReveal from '@/components/motion/DisplayReveal';
import Drift from '@/components/motion/Drift';
import Reveal from '@/components/motion/Reveal';
import { TransitionLink } from '@/components/motion/PageTransition';
import MastheadArt from '@/components/particles/MastheadArt';
import IndexRow from '@/components/ui/IndexRow';
import SectionHead from '@/components/ui/SectionHead';
import type { ShapeKey } from '@/lib/webgl/particles/shapes/types';
import shell from '@/app/page-shell.module.css';
import styles from '@/app/ja/ja.module.css';

export type JaRow = {
  title: string;
  body?: ReactNode;
  href?: string;
};

export type JaSection = {
  id?: string;
  label: string;
  title: string;
  rows: readonly JaRow[];
};

/**
 * The subpage masthead and index, shared by the Japanese landing routes.
 *
 * The strings are written here on the server. The motion pieces are the same
 * ones the English routes use; they do not supply the copy, so the Japanese
 * is in the first HTML a crawler receives.
 */
export default function JaLanding({
  artId,
  shape,
  label,
  title,
  lead,
  sections,
  cta,
}: {
  artId: string;
  shape: ShapeKey;
  label: string;
  title: ReactNode;
  lead: string;
  sections: readonly JaSection[];
  cta: { label: string; body: string; link: string };
}) {
  return (
    <>
      <header className={`shell ${shell.masthead} ${styles.masthead}`}>
        <MastheadArt id={artId} shape={shape} />
        <div className={shell.mastheadInner}>
          {/* A shallow drift. The lead under the title does not sink with it. */}
          <Drift className={shell.mastLead} depth={0.05} fade={0.4}>
            <Reveal>
              <Decode className="label" text={label} />
            </Reveal>
            <DisplayReveal as="h1" className={`display d-lg ${shell.title}`}>
              {title}
            </DisplayReveal>
          </Drift>
          <Reveal delay={0.12} className={shell.lead}>
            <p className="body">{lead}</p>
          </Reveal>
        </div>
      </header>

      {sections.map((section, sectionIndex) => (
        <section
          key={section.title}
          id={section.id}
          className={`shell ${sectionIndex === 0 ? shell.sectionTight : shell.section}`}
        >
          <SectionHead label={section.label} title={section.title} />
          <div className={styles.index}>
            {section.rows.map((row, i) => {
              const item = (
                <IndexRow
                  index={String(i + 1)}
                  title={row.title}
                  body={row.body}
                  meta={
                    row.href ? <span aria-hidden="true">&#8594;</span> : undefined
                  }
                />
              );
              /* A link has to wrap the row, so those rows are not siblings and
                 the list's boundary rule does not apply; the 404 index is built
                 the same way. Rows that are only read stay siblings. */
              if (!row.href) return <Fragment key={row.title}>{item}</Fragment>;
              return (
                <TransitionLink
                  key={row.href + row.title}
                  href={row.href}
                  className={styles.indexLink}
                  data-cursor="view"
                >
                  {item}
                </TransitionLink>
              );
            })}
          </div>
        </section>
      ))}

      <section className={`shell ${shell.section} ${shell.endsOnInk} ${styles.close}`}>
        <Reveal>
          <Decode className="label" text={cta.label} />
          <p className={`body ${styles.closeBody}`}>{cta.body}</p>
          <TransitionLink href="/contact" className={styles.action} data-cursor="expand">
            <span className="link-u">{cta.link}</span>
            <span aria-hidden="true"> &#8594;</span>
          </TransitionLink>
        </Reveal>
      </section>
    </>
  );
}
