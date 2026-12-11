import GroundPlates from './GroundPlates';
import StageMount from './webgl/StageMount';

/**
 * The single background entry point for the site.
 *
 * The static plate is server-rendered and always present, so the page has a
 * finished ground on first paint and on any machine that never runs WebGL.
 * StageMount layers the live canvas over it when the device allows.
 *
 * The ink plates come between the two. All three share one layer (z-index 0),
 * so their order here is their order on screen: bone, then the ink of each
 * ink band, then the canvas over both.
 */
export default function Backdrop() {
  return (
    <>
      <div className="backdrop" aria-hidden="true" />
      <GroundPlates />
      <StageMount />
    </>
  );
}
