/**
 * The switches of the "Point" redesign.
 *
 * The redesign revisits a number of calls the owner had already made and
 * recorded in this repo. None of them is overturned quietly. Each one is a
 * constant here, set to what the redesign proposes, with the value that puts
 * the original call back written beside it. Turning a switch off is meant to
 * be the whole undo, so whatever a revisit adds is scoped to its switch and
 * the rules it replaces are left standing.
 *
 * The ones a stylesheet has to see are mirrored by `app/layout.tsx` as data
 * attributes on <html>. That happens on the server, so a page never paints
 * one way and then the other. Each comment names its attribute; a switch
 * without one is read by script only.
 *
 * One thing is not here because it is not a switch: the lettered sphere
 * cluster the hero used to carry. Its files are gone from the tree. It comes
 * back only by restoring the cluster, its slot component and stylesheet and
 * the Stage that mounted them (all in `components/webgl/`) from 2e9c3a2, and
 * adding the physics package it ran on (cannon) to the dependencies again.
 */

/**
 * The particle body on phones: in the hero it gets a slot of its own above
 * the headline. `data-phone-body`.
 *
 * Revisits "no hero art at or below 720px" (e1cb045). That was decided for
 * the physics cluster, which was the most expensive thing on the page on the
 * hardware least able to afford it and had nowhere to sit but on the
 * headline. The body runs at a small population on a phone and never shares
 * its room with type.
 *
 * false: the centred phone hero of 2e9c3a2, and no anchor registers at that
 * width, so there is no body on a phone anywhere.
 */
export const PHONE_BODY: boolean = true;

/**
 * A drawing above the title of the pages below the homepage, on a phone.
 * `data-phone-masthead`, present only while `PHONE_BODY` is on as well.
 *
 * With the body allowed on phones, every subpage masthead opened there on a
 * block holding its drawing: the windows on capabilities, the mark on the
 * studio page, the sheet on work, the mark without its point on the 404 and
 * the error page. The owner's call on seeing them on a phone (Dec 2026): not
 * needed there. The homepage hero keeps its mark and the footer keeps its
 * own; tablets and wide screens are as they were.
 *
 * A phone is what the process reel takes it to be: 720px wide or less, or a
 * touch screen no more than 500px high, which is a phone on its side.
 *
 * true: the block is back on a phone on every one of those pages.
 */
export const PHONE_MASTHEAD_ART: boolean = false;

/**
 * How much of the first screen the hero's ink band takes from 1100px up.
 * `data-hero-band`, present only when this is below 1.
 *
 * The hero used to be a whole screen of ink. At 0.8 the band stops short of
 * the fold, so the drawing hangs across its edge and the first frame shows it
 * in both inks at once: light on the band, engraved on the page. The headline
 * is sized to the shorter band. The slot and the type are composed for 0.8
 * and for nothing else below 1, which is why the type allows nothing else.
 *
 * 1: the full-height band, with the drawing held inside it and centred in
 * it. The owner's choice on seeing both (Dec 2026): hanging across the edge,
 * the mark read as set too low.
 */
export const HERO_BAND: 0.8 | 1 = 1;

/**
 * A contact pill in the hero at 880px and below. `data-hero-cta`.
 *
 * The navigation folds its own "Discuss a project" into the menu at that
 * width, which left the first screen of a phone with no way in. The pill is
 * the same string (`nav.cta`), so no copy is added, but the hero has not
 * carried a link before.
 *
 * false: no pill.
 */
export const HERO_CTA: boolean = true;

/**
 * The home statement set inside a ring. `data-statement-ring`.
 *
 * The paragraph's measure narrows from 28ch to 13ch so it sets on about four
 * lines and a ring can be drawn round it. That measure was widened once
 * already, from 18ch, because a narrow column read as stranded in its band
 * (the note is in `ScrollStatement.module.css`), so this goes against a
 * recorded preference.
 *
 * false: 28ch as before, and the point alone above the paragraph.
 */
export const STATEMENT_RING: boolean = true;

/**
 * A glass plate under the Approach copy on the homepage.
 * `data-approach-plate`, which carries the value.
 *
 * The ball spray fires in that section at the client's request, and its
 * balls pass behind the heading and the paragraph, where dark balls meet
 * dark type. 'split' gives the copy a small plate of its own, sized to the
 * copy, and leaves the channel between it and the figures open so the balls
 * still cross in the clear. The spray itself is not touched.
 *
 * 'none': no plate under the copy, as before. 'full': one plate across the
 * whole measure. That one lies across the band the spray launches from, and
 * is kept only to show the alternative.
 */
export const APPROACH_PLATE: 'split' | 'none' | 'full' = 'split';

/**
 * The size of the figures in the homepage datasheet.
 * `data-spec-figure`, which carries the value.
 *
 * The owner cut the datasheet to two figures and left them at this size, so
 * the redesign leaves them too. The larger setting exists because two
 * figures alone can carry more, and it is here to be tried, not assumed.
 *
 * 'current': the owner's size. 'large': the raised figures, with their unit
 * and label raised to match.
 */
export const SPEC_FIGURE: 'current' | 'large' = 'current';

/**
 * A title scale of its own for each subpage masthead.
 * `data-masthead="poster"`.
 *
 * Revisits 2e9c3a2, which set every masthead title at one size (`.d-lg`) on
 * one line. Label, title and lead stay one column with the lead under the
 * title, as that commit left them; only the title's size and its line break
 * change by route.
 *
 * false: `.d-lg`, `max-width: 18ch` and the present padding on every route.
 */
export const MASTHEAD_POSTER: boolean = true;

/**
 * The footer's closing headline is itself the link to the contact page.
 * `data-cta-link`.
 *
 * "Discuss a project" stood three times in one screen: in the navigation, as
 * the footer's headline and again on a pill under it. The headline becomes
 * the link, the pill (`cta.button`) is no longer rendered, and `cta.body`,
 * which has been in the deck unused, is rendered for the first time.
 *
 * false: the headline and the pill under it, as before.
 */
export const CTA_HEADLINE_LINK: boolean = true;

/**
 * Whether the footer's call-to-action band shows on /work. `data-work-cta`.
 *
 * The band is already left off /contact, because asking someone to get in
 * touch on the page where they are doing it is noise. The holding page's one
 * action goes to /contact as well, so the band under it asks the same thing
 * twice in one screen.
 *
 * true: the band on /work, as before.
 */
export const WORK_CTA_BAND: boolean = false;

/**
 * The contact form sits on a frosted plate. `data-form-plate`.
 *
 * The inputs are underlined and not boxed for a recorded reason: "a filled
 * box would fight the hairline-rule structure the rest of the page is built
 * from". The fields stay underlined. The plate is one surface under the
 * whole sheet, but it is still a filled shape where the owner chose lines.
 *
 * false: the same ruled sheet straight on the page.
 */
export const FORM_PLATE: boolean = true;

/**
 * Whether the Commitment steps on /studio are numbered 01 to 04.
 *
 * 48b791b dropped the leading zeroes from numbered lists, and the steps kept
 * theirs. Off, they read 1 to 4 like the lists beside them. The mobile menu
 * and the reel keep their zeroes either way.
 *
 * true: 01 to 04, as before.
 */
export const STEP_LEADING_ZERO: boolean = false;

/**
 * The longest trail a point in the process reel may draw behind it during a
 * cut between two shots, in px. Inside a shot the cap stays 9.
 *
 * Trails were held to 9 everywhere, so a cut moved the whole population and
 * left barely a trace of the move. The longer trail is allowed only while a
 * cut is running.
 *
 * 9: one cap everywhere, as before.
 */
export const REEL_CUT_STREAK: number = 24;

/**
 * The reel's Queue and Throughput readouts stay legible through the release
 * shot.
 *
 * They used to fade almost to nothing as the flow widened in that shot.
 *
 * false: the fade, as before.
 */
export const REEL_HOLD_READOUTS: boolean = true;

/**
 * How far a stirred grain of the particle body is tinted toward the accent,
 * 0 to 1.
 *
 * Not a revisit but the guard on one. The site has exactly one accent, "used
 * sparingly enough that it still means something when it appears", and in
 * every drawing that is the point. The engine's prototype tinted whatever
 * the cursor stirred, which painted walnut wherever the cursor went. At 0 a
 * stirred grain gets brighter or larger and never changes hue.
 *
 * Anything above 0 brings the tint back; the prototype ran at 0.9.
 */
export const EXCITE_TINT: number = 0;
