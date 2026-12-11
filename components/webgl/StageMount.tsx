'use client';

import dynamic from 'next/dynamic';
import {
  Component,
  useEffect,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
} from 'react';
import {
  getDeviceProfile,
  type DeviceProfile,
  type DeviceTier,
} from '@/lib/webgl/capabilities';
import {
  failStage,
  getStageStatus,
  setStageStatus,
  subscribeStageStatus,
  type StageStatus,
} from '@/lib/webgl/stageStatus';

interface StageProps {
  tier: DeviceTier;
  software?: boolean;
}

/* What the Stage is replaced by when its chunk cannot be fetched. */
const NoStage: ComponentType<StageProps> = () => null;

/* The Stage touches window, canvas and WebGL directly, so it must never be
   prerendered. Per the Next 16 lazy-loading guide, ssr:false only works
   inside a Client Component, which is why this wrapper exists.

   The chunk carries three and everything built on it, and it can fail to
   arrive: a flaky connection, or a deploy that replaced it while the page was
   open. That is a failed Stage, not a broken page. */
const Stage = dynamic(
  () =>
    import('./Stage').catch((error: unknown) => {
      failStage('its code could not be loaded', error);
      return { default: NoStage };
    }),
  {
    ssr: false,
    loading: () => null,
  }
);

/**
 * Catches whatever the Stage throws while rendering or in an effect, and
 * renders nothing in its place.
 *
 * R3F's Canvas rethrows anything thrown beneath it, and the root layout sits
 * above every `error.tsx`, so without this a single exception in the canvas
 * tree would replace the whole site with the framework's error screen. A
 * plain class because that is all a boundary needs to be here: there is
 * nothing to retry and nothing to show. It does not see inside the frame
 * loop; the Stage guards that itself.
 */
class StageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    failStage('it threw while rendering', error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const serverStatus = (): StageStatus => 'pending';

/**
 * Decides whether the live WebGL background runs at all, and says so.
 *
 * The tier probe can only run in the browser, so the first client render
 * matches the server (nothing) and the Stage fades in afterwards over the
 * static .backdrop plate. That ordering is deliberate: the page is never
 * blank waiting on WebGL, and a device that reports tier 'none' simply
 * keeps the CSS backdrop forever.
 *
 * The answer is published in two places. `data-stage` on <html> is for CSS:
 * 'high' or 'low' lets an ink section step aside for the plate under the
 * canvas, 'none' collapses the slots that only exist to hold the particle
 * body. Until the probe has run there is no attribute at all, and the page is
 * exactly the server's. The stage status (`lib/webgl/stageStatus.ts`) is for
 * script: whether the canvas is still on its way, drawing, absent or broken.
 */
export default function StageMount() {
  const [profile, setProfile] = useState<DeviceProfile | null>(null);
  const status = useSyncExternalStore(subscribeStageStatus, getStageStatus, serverStatus);

  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');

    const evaluate = () => {
      const next = getDeviceProfile();
      setProfile(next);
      /* 'none' at once: nothing is coming, and nothing should wait for it.
         Otherwise the status is 'pending' already, or has to go back to it
         because the Stage is returning after reduced motion was switched
         off. A failed Stage stays failed. */
      if (next.tier === 'none') setStageStatus('none');
      else if (getStageStatus() === 'none') setStageStatus('pending');
      root.dataset.stage = getStageStatus() === 'failed' ? 'none' : next.tier;
    };

    evaluate();

    /* A Stage that breaks is taken down below, and the CSS that made room for
       it has to give the room back in the same breath. */
    const unsubscribe = subscribeStageStatus((next) => {
      if (next === 'failed') root.dataset.stage = 'none';
    });

    // Respond live if the user flips the OS setting while the page is open.
    media.addEventListener('change', evaluate);
    return () => {
      media.removeEventListener('change', evaluate);
      unsubscribe();
    };
  }, []);

  if (!profile || profile.tier === 'none' || status === 'failed') return null;

  return (
    <StageBoundary>
      <Stage tier={profile.tier} software={profile.software} />
    </StageBoundary>
  );
}
