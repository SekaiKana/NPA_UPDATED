'use client';

/* Pure white, both of them. Every light in the rig is neutral: a coloured
   light is immediately visible as a cast on whatever it falls on, and even a
   barely-warm key stained a white surface cream. */
const KEY = '#ffffff';
const RIM = '#ffffff';

/**
 * The lights the ball spray is seen by.
 *
 * These four were the sphere cluster's rig, declared in the cluster's own
 * component, and the spray was lit by them only because it shared the
 * cluster's scene. The cluster has gone. The spray stays exactly as the
 * client approved it, so its light stays too: the same four lights, the same
 * colours and intensities, moved here unchanged. The notes beside each one
 * are the cluster's, kept because they are why the numbers are what they are.
 *
 * Two things are stated differently from how the cluster had them, and
 * neither changes what the spray looks like:
 *
 *   - The key light used to ride the cluster's centre, light and target
 *     together, so all that ever reached the spray, some nine screens further
 *     down the page, was its direction. It is fixed here at (4, 5, 8) and
 *     aimed at the origin, which is that same direction.
 *
 *   - The key light casts no shadow, and the canvas has shadows off. When the
 *     spray fired, the cluster's key light was some 65 world units up the
 *     page and its shadow frustum never reached a ball: unshadowed is the
 *     look the client approved. A shadow box that followed the spray instead
 *     would lay the balls' shadows on one another for the first time.
 */
export default function SprayRig() {
  return (
    <>
      {/* Fill first, key second. The shadowed side of every sphere is carried
          by the hemisphere and the environment, so it keeps its colour instead
          of dropping to a black silhouette. */}
      {/* Ground colour lifted well off black and ambient roughly doubled:
          together these set how light the shaded side sits, and they are
          the right place to fix it. Dropping the key instead would have
          flattened the highlight the surface depends on. */}
      <hemisphereLight args={[KEY, '#b4b4b4', 0.18]} />
      {/* Flat fill. Its whole job is to put a floor under the darkest pixel on
          the cluster so no part of any sphere approaches black. Eased back a
          little from the fully shadowless pass, so a soft grey returns at the
          contact points and reads as form, without any edge going near
          black, which is what the heavy version got wrong. */}
      <ambientLight intensity={0.1} />

      <directionalLight
        position={[4, 5, 8]}
        /* Very low, and lower than it was. A directional light is a point
           source: however wide the panels around it are, its specular lobe is
           the one thing in the scene that can still put a hard bright pip on
           a sphere, and at 0.62 it did. Kept only for the faint directional
           cue; the modelling was the lightbox's. */
        intensity={0.3}
        color={KEY}
        castShadow={false}
      />
      {/* Counter-rim, neutral: it separates the silhouette from the ground
          without laying a colour cast over a white surface. */}
      {/* Raised. Coming from behind and below, this catches the far edge of
          each sphere so the surface does not fall away to grey just before
          it meets the background. That dip is what reads as a dark outline
          drawn around the silhouette. */}
      <directionalLight position={[-7, -1, -3]} intensity={0.2} color={RIM} />
    </>
  );
}
