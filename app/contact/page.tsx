'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLang } from '@/components/LangContext';
import Reveal from '@/components/motion/Reveal';
import DisplayReveal from '@/components/motion/DisplayReveal';
import Decode from '@/components/motion/Decode';
import Magnetic from '@/components/motion/Magnetic';
import DrawnRule from '@/components/ui/DrawnRule';
import GlassSurface from '@/components/glass/GlassSurface';
import ParticleAnchor from '@/components/particles/ParticleAnchor';
import { FORM_PLATE } from '@/lib/site/flags';
import { pulse } from '@/lib/webgl/particles/director';
import { ScrollTrigger } from '@/lib/motion/gsap';
import shell from '../page-shell.module.css';
import styles from './contact.module.css';

const EMAIL = 'sekai.kanamori@npanalytica.com';

type Status = 'idle' | 'sending' | 'sent' | 'error';

export default function ContactPage() {
  const { t } = useLang();
  const [status, setStatus] = useState<Status>('idle');
  /* The names of the fields that failed the last attempt to send. The page
     has no words for what is wrong with a field and may not gain any, so a
     failing field is marked and its own "Required" says the rest. */
  const [invalid, setInvalid] = useState<string[]>([]);
  /* The masthead and the form as one box. On a wide screen the masthead is
     stuck beside the form, and a slot that is stuck cannot say when it is in
     place, so the box it rides in speaks for it. */
  const pageRef = useRef<HTMLDivElement>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === 'sending') return;

    const form = event.currentTarget;

    /* `noValidate` keeps the browser's own bubbles away, which speak in the
       browser's language and not the page's. The same check is run by hand. */
    if (!form.checkValidity()) {
      const failing = Array.from(form.elements).filter(
        (el): el is HTMLInputElement | HTMLTextAreaElement =>
          (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
          !el.validity.valid
      );
      setInvalid(failing.map((el) => el.name));
      failing[0]?.focus();
      return;
    }
    setInvalid([]);

    const data = new FormData(form);

    setStatus('sending');
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: data.get('name'),
          email: data.get('email'),
          company: data.get('company'),
          message: data.get('message'),
          website: data.get('website'),
        }),
      });

      if (!res.ok) throw new Error(String(res.status));
      setStatus('sent');
      form.reset();
      // The target beside the form answers a message that got through.
      pulse();
    } catch {
      setStatus('error');
    }
  }

  // A marked field is cleared as soon as what is typed in it passes.
  function onInput(event: FormEvent<HTMLFormElement>) {
    const field = event.target;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
    if (!invalid.includes(field.name) || !field.validity.valid) return;
    setInvalid(invalid.filter((name) => name !== field.name));
  }

  const bad = (name: string) => (invalid.includes(name) ? true : undefined);
  const sending = status === 'sending';
  const sent = status === 'sent';

  /* The fields fold away over 0.9s once a message is through, and everything
     under the form moves up by their height. The scroll reveals measured
     their places before that, so on a phone the address band stood in view
     with its label and address still hidden, waiting for a scroll that was
     no longer needed. They are measured again once the fold is done. */
  useEffect(() => {
    if (!sent) return;
    const id = window.setTimeout(() => ScrollTrigger.refresh(), 1000);
    return () => window.clearTimeout(id);
  }, [sent]);

  const sheet = (
    <Reveal>
      <form className={styles.form} onSubmit={onSubmit} onInput={onInput} noValidate>
        {/* On the plate the plate's own edge is the top of the sheet. */}
        {!FORM_PLATE && <DrawnRule />}
        {/* Honeypot. Hidden from sight and from assistive tech, but a
            bot filling every field will trip it. */}
        <div className={styles.honey} aria-hidden="true">
          <label htmlFor="website">Website</label>
          <input id="website" name="website" tabIndex={-1} autoComplete="off" />
        </div>

        {/* Once a message is through, the fields fold away and the answer
            stands where they were. `inert` keeps the keyboard out of what
            can no longer be seen. */}
        <div className={styles.fields} data-sent={sent ? '' : undefined} inert={sent}>
          <div className={styles.fieldsInner}>
            <div className={styles.field}>
              <label htmlFor="name" className={styles.labelRow}>
                <span className="label">{t('contact.f.name')}</span>
                <span className={styles.req}>{t('contact.f.required')}</span>
              </label>
              <input
                id="name"
                name="name"
                required
                aria-invalid={bad('name')}
                autoComplete="name"
                className={styles.input}
                disabled={sending}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="email" className={styles.labelRow}>
                <span className="label">{t('contact.f.email')}</span>
                <span className={styles.req}>{t('contact.f.required')}</span>
              </label>
              <input
                id="email"
                name="email"
                type="email"
                required
                aria-invalid={bad('email')}
                autoComplete="email"
                className={styles.input}
                disabled={sending}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="company" className={styles.labelRow}>
                <span className="label">{t('contact.f.company')}</span>
              </label>
              <input
                id="company"
                name="company"
                autoComplete="organization"
                className={styles.input}
                disabled={sending}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="message" className={styles.labelRow}>
                <span className="label">{t('contact.f.message')}</span>
                <span className={styles.req}>{t('contact.f.required')}</span>
              </label>
              <textarea
                id="message"
                name="message"
                required
                aria-invalid={bad('message')}
                rows={4}
                className={styles.textarea}
                disabled={sending}
              />
            </div>

            <div className={styles.actions}>
              <Magnetic>
                <button
                  type="submit"
                  className={styles.submit}
                  disabled={sending}
                  data-cursor="expand"
                >
                  {sending ? t('contact.f.sending') : t('contact.f.submit')}
                  <span aria-hidden="true" className={styles.submitArrow}>
                    &#8594;
                  </span>
                </button>
              </Magnetic>
            </div>
          </div>
        </div>

        {/* Announced to screen readers as it changes. The answer to a sent
            message rises in its mask like a heading, in the place the form
            held. */}
        <div
          className={`${styles.status} ${status === 'error' ? styles.statusError : ''}`}
          role="status"
          aria-live="polite"
        >
          {sent && (
            <DisplayReveal as="p" immediate className={`display d-md ${styles.sent}`}>
              {t('contact.f.sent')}
            </DisplayReveal>
          )}
          {status === 'error' && (
            <p>
              {t('contact.f.error')}{' '}
              <a href={`mailto:${EMAIL}`} className="link-u">
                {EMAIL}
              </a>
            </p>
          )}
        </div>
      </form>
    </Reveal>
  );

  return (
    <>
      <div ref={pageRef} className={`shell ${styles.page}`}>
        {/* No Drift on this route: the masthead stays beside the form while
            the form scrolls, and a title that also drifted and faded with the
            scroll would be leaving a place it is meant to hold. */}
        <header className={`${shell.masthead} ${styles.masthead}`}>
          <div className={shell.mastheadInner}>
            <div className={shell.mastLead}>
              <Reveal>
                <Decode className="label" text={t('contact.label')} />
              </Reveal>
              <DisplayReveal as="h1" className={`display d-lg ${shell.title}`}>
                {t('contact.title')}
              </DisplayReveal>
            </div>
            <Reveal delay={0.12} className={shell.lead}>
              <p className="body">{t('contact.desc')}</p>
            </Reveal>
          </div>
          <ParticleAnchor
            id="contact-target"
            shape="target"
            rangeRef={pageRef}
            inflow
            className={styles.art}
          />
        </header>

        <section className={styles.sheet}>
          {/* The reveal is inside the plate and not round it: a plate inside
              something still fading in has nothing behind it to frost. */}
          {FORM_PLATE ? (
            <GlassSurface radius={3} tint={0.84} frost className={styles.plate}>
              {sheet}
            </GlassSurface>
          ) : (
            sheet
          )}
        </section>
      </div>

      <section className="shell">
        <div className={styles.addressInner}>
          {/* A station that draws nothing. Between two stations that both
              draw, the body travels, and from the target down to the mark in
              the footer its way lies across this band, rings over the
              address. Beside a station at presence 0 it does not travel: the
              target fades where it stands and the mark gathers in the footer.
              It takes no room and is laid out only where the target is. */}
          <ParticleAnchor
            id="contact-rest"
            shape="target"
            presence={0}
            span={[0.35, 0.35]}
            className={styles.rest}
          />
          <DrawnRule strong />
          <Reveal>
            <Decode className="label" text={t('contact.direct')} />
          </Reveal>
          <Reveal delay={0.08}>
            <a
              href={`mailto:${EMAIL}`}
              className={`${styles.bigEmail} link-u`}
              data-cursor="expand"
            >
              {EMAIL}
            </a>
          </Reveal>
        </div>
      </section>
    </>
  );
}
