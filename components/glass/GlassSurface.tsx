'use client';

import type { HTMLAttributes, ReactNode } from 'react';
import { useGlassPanel, type GlassPanelOptions } from './useGlassPanel';

type GlassSurfaceProps = GlassPanelOptions &
  Omit<HTMLAttributes<HTMLDivElement>, 'style'> & {
    children: ReactNode;
    /**
     * Always blur what is behind the panel with `backdrop-filter`, and never
     * hand it to the WebGL glass layer. For a plate that the spray's balls or
     * the particle body pass behind: see `useGlassPanel`.
     */
    frost?: boolean;
  };

/**
 * A glass panel. Always a real DOM element in normal document flow — that is
 * what keeps the layout responsive and the content accessible; the WebGL
 * layer only follows the rect this element reports.
 */
export default function GlassSurface({
  children,
  shape,
  radius,
  tint,
  frost,
  className = '',
  ...rest
}: GlassSurfaceProps) {
  const glass = useGlassPanel<HTMLDivElement>({ shape, radius, tint, frost });

  return (
    <div {...glass} className={`glass-card ${className}`} {...rest}>
      {children}
    </div>
  );
}
