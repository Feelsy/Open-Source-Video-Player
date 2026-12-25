import React from 'react';

export interface SkeletonBlockProps {
  className?: string;
  accent?: boolean;
}

export const SkeletonBlock: React.FC<SkeletonBlockProps> = ({
  className = '',
  accent = false,
}) => (
  <div
    aria-hidden="true"
    className={`${accent ? 'vx-skeleton-accent' : 'vx-skeleton'} border border-[#22304A]/70 ${className}`}
  />
);

export const PlayerViewportSkeleton: React.FC<{ label?: string }> = ({
  label = 'Loading video player',
}) => (
  <div
    role="status"
    aria-busy="true"
    aria-label={label}
    className="relative aspect-video w-full rounded-xl vx-skeleton border border-[#22304A]/80 flex items-center justify-center overflow-hidden"
  >
    <span className="sr-only">{label}...</span>
    <div className="w-12 h-12 rounded-full bg-[#07080D]/75 border border-[#00F0FF]/35 flex items-center justify-center shadow-lg">
      <div className="w-5 h-5 rounded-full border-2 border-[#00F0FF]/25 border-t-[#00F0FF] animate-spin" />
    </div>
    <div className="absolute inset-x-4 bottom-3.5 h-1.5 rounded-full vx-skeleton-track" />
  </div>
);

export const TabContentSkeleton: React.FC<{
  variant?: 'default' | 'history' | 'settings' | 'admin' | 'multisync' | 'guide';
  label?: string;
}> = ({ variant = 'default', label = 'Loading section' }) => {
  if (variant === 'history') {
    return (
      <div role="status" aria-label={label} className="space-y-5">
        <span className="sr-only">{label}...</span>
        <div className="vx-stat-card vx-stat-cyan bg-[#0C0F18] p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2.5 flex-1 min-w-[200px]">
            <SkeletonBlock className="h-6 w-48 rounded-md" />
            <SkeletonBlock className="h-4 w-72 max-w-full rounded-md" />
          </div>
          <div className="flex gap-2">
            <SkeletonBlock className="h-10 w-28 rounded-md" />
            <SkeletonBlock className="h-10 w-28 rounded-md" />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={`hist-sk-${idx}`} className="vx-chamfer-sm bg-[#0C0F18] border border-[#202C45] overflow-hidden">
              <SkeletonBlock className="aspect-video w-full border-0" />
              <div className="p-3.5 space-y-2">
                <SkeletonBlock className="h-4 w-4/5 rounded" />
                <SkeletonBlock className="h-3 w-1/2 rounded" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (variant === 'multisync') {
    return (
      <div role="status" aria-label={label} className="space-y-4">
        <span className="sr-only">{label}...</span>
        <div className="vx-stat-card vx-stat-cyan bg-[#0C0F18] p-5 space-y-3">
          <SkeletonBlock className="h-6 w-52 rounded-md" />
          <SkeletonBlock className="h-4 w-80 max-w-full rounded-md" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SkeletonBlock className="aspect-video w-full vx-chamfer-sm" />
          <SkeletonBlock className="aspect-video w-full vx-chamfer-sm" />
        </div>
      </div>
    );
  }

  if (variant === 'admin') {
    return (
      <div role="status" aria-label={label} className="space-y-5">
        <span className="sr-only">{label}...</span>
        <div className="vx-stat-card vx-stat-cyan bg-[#0C0F18] p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2">
            <SkeletonBlock className="h-6 w-56 rounded-md" />
            <SkeletonBlock className="h-4 w-80 max-w-full rounded-md" />
          </div>
          <div className="flex gap-2">
            <SkeletonBlock className="h-10 w-24 rounded-md" />
            <SkeletonBlock className="h-10 w-28 rounded-md" />
          </div>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={`adm-sk-${idx}`} className="vx-chamfer-sm bg-[#0C0F18] border border-[#202C45] p-4 space-y-2">
              <SkeletonBlock className="h-3 w-20 rounded" />
              <SkeletonBlock className="h-7 w-16 rounded" />
            </div>
          ))}
        </div>
        <div className="vx-chamfer-sm bg-[#0C0F18] border border-[#202C45] p-5 space-y-3">
          {Array.from({ length: 5 }).map((_, idx) => (
            <SkeletonBlock key={`adm-row-${idx}`} className="h-11 w-full rounded-md" />
          ))}
        </div>
      </div>
    );
  }

  if (variant === 'settings' || variant === 'guide') {
    return (
      <div role="status" aria-label={label} className="space-y-5">
        <span className="sr-only">{label}...</span>
        <div className="vx-stat-card vx-stat-cyan bg-[#0C0F18] p-5 space-y-2.5">
          <SkeletonBlock className="h-6 w-44 rounded-md" />
          <SkeletonBlock className="h-4 w-96 max-w-full rounded-md" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={`set-sk-${idx}`} className="vx-chamfer-sm bg-[#0C0F18] border border-[#202C45] p-5 space-y-3">
              <SkeletonBlock className="h-5 w-40 rounded" />
              <SkeletonBlock className="h-3.5 w-full rounded" />
              <SkeletonBlock className="h-10 w-full rounded-md" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div role="status" aria-label={label} className="space-y-5">
      <span className="sr-only">{label}...</span>
      <div className="vx-stat-card vx-stat-cyan bg-[#0C0F18] p-5 space-y-3">
        <SkeletonBlock className="h-6 w-48 rounded-md" />
        <SkeletonBlock className="h-4 w-80 max-w-full rounded-md" />
      </div>
      <div className="vx-chamfer-sm bg-[#0C0F18] border border-[#202C45] p-5 space-y-3">
        <SkeletonBlock className="h-12 w-full rounded-md" />
        <SkeletonBlock className="h-12 w-full rounded-md" />
        <SkeletonBlock className="h-12 w-5/6 rounded-md" />
      </div>
    </div>
  );
};
