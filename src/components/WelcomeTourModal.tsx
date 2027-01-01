import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, BookmarkPlus, Gauge, Link2, Sparkles } from 'lucide-react';
import { AppDialog } from './AppDialog';
import { markWelcomeTourSeen } from '../utils/onboarding';

interface WelcomeTourModalProps {
  open: boolean;
  onClose: () => void;
}

interface TourStep {
  id: string;
  label: string;
  title: string;
  description: string;
  icon: React.ReactNode;
  artwork: React.ReactNode;
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'add',
    label: 'Step 1 of 3',
    title: 'Add a video',
    description:
      'Paste a link from YouTube, Vimeo, or a direct stream, or drop a local video file straight into Speed Lab.',
    icon: <Link2 className="h-4 w-4" />,
    artwork: (
      <svg
        viewBox="0 0 360 176"
        className="w-full h-auto rounded-lg"
        role="img"
        aria-label="Illustration of adding a video link into the Velox player"
      >
        <rect
          x="0"
          y="0"
          width="360"
          height="176"
          rx="12"
          fill="var(--vx-bg, #07080D)"
          stroke="var(--vx-border-soft, #23304C)"
        />
        {/* Subtle accent wash */}
        <circle cx="90" cy="40" r="95" fill="var(--vx-accent, #00F0FF)" opacity="0.08" />
        {/* URL bar */}
        <rect
          x="32"
          y="24"
          width="296"
          height="32"
          rx="8"
          fill="var(--vx-surface, #0D111C)"
          stroke="var(--vx-accent, #00F0FF)"
          strokeOpacity="0.55"
        />
        <rect
          x="48"
          y="37"
          width="172"
          height="6"
          rx="3"
          fill="var(--vx-text-soft, #8A9BB8)"
          opacity="0.7"
        />
        <rect
          x="266"
          y="30"
          width="54"
          height="20"
          rx="5"
          fill="var(--vx-accent, #00F0FF)"
        />
        <rect
          x="280"
          y="37"
          width="26"
          height="6"
          rx="3"
          fill="var(--vx-accent-contrast, #07080D)"
        />
        {/* Player preview box */}
        <rect
          x="32"
          y="70"
          width="296"
          height="84"
          rx="10"
          fill="var(--vx-surface-raised, #151B2B)"
          stroke="var(--vx-border-soft, #23304C)"
        />
        <circle
          cx="180"
          cy="112"
          r="21"
          fill="var(--vx-accent, #00F0FF)"
          fillOpacity="0.16"
          stroke="var(--vx-accent, #00F0FF)"
          strokeWidth="2"
        />
        <path
          d="M175 103 L191 112 L175 121 Z"
          fill="var(--vx-accent, #00F0FF)"
        />
        <rect
          x="52"
          y="138"
          width="256"
          height="4"
          rx="2"
          fill="var(--vx-border-soft, #23304C)"
        />
        <rect
          x="52"
          y="138"
          width="88"
          height="4"
          rx="2"
          fill="var(--vx-accent, #00F0FF)"
        />
      </svg>
    ),
  },
  {
    id: 'speed',
    label: 'Step 2 of 3',
    title: 'Pick a speed',
    description:
      'Glide smoothly from 0.25x to 20x with clear pitch lock. Tap preset buttons, drag the slider, or use quick keyboard shortcuts.',
    icon: <Gauge className="h-4 w-4" />,
    artwork: (
      <svg
        viewBox="0 0 360 176"
        className="w-full h-auto rounded-lg"
        role="img"
        aria-label="Illustration of choosing playback speed from 0.25x to 20x"
      >
        <rect
          x="0"
          y="0"
          width="360"
          height="176"
          rx="12"
          fill="var(--vx-bg, #07080D)"
          stroke="var(--vx-border-soft, #23304C)"
        />
        <circle cx="265" cy="52" r="95" fill="var(--vx-accent, #00F0FF)" opacity="0.09" />
        {/* Big readout */}
        <rect
          x="96"
          y="22"
          width="168"
          height="62"
          rx="12"
          fill="var(--vx-surface, #0D111C)"
          stroke="var(--vx-accent, #00F0FF)"
          strokeOpacity="0.6"
        />
        <text
          x="180"
          y="63"
          textAnchor="middle"
          fill="var(--vx-text, #E6F1FF)"
          fontFamily="var(--font-display, system-ui, sans-serif)"
          fontSize="30"
          fontWeight="700"
        >
          2.5x
        </text>
        {/* Slider track */}
        <rect
          x="40"
          y="108"
          width="280"
          height="8"
          rx="4"
          fill="var(--vx-surface-raised, #151B2B)"
          stroke="var(--vx-border-soft, #23304C)"
        />
        <rect
          x="40"
          y="108"
          width="166"
          height="8"
          rx="4"
          fill="var(--vx-accent, #00F0FF)"
        />
        <circle
          cx="206"
          cy="112"
          r="11"
          fill="var(--vx-accent, #00F0FF)"
          stroke="var(--vx-bg, #07080D)"
          strokeWidth="3"
        />
        {/* Scale marks */}
        {[
          { x: 48, t: '0.25x' },
          { x: 120, t: '1x' },
          { x: 206, t: '2.5x' },
          { x: 306, t: '20x' },
        ].map((m) => (
          <text
            key={m.t}
            x={m.x}
            y="144"
            textAnchor="middle"
            fill={m.t === '2.5x' ? 'var(--vx-accent, #00F0FF)' : 'var(--vx-text-soft, #8A9BB8)'}
            fontFamily="var(--font-mono, monospace)"
            fontSize="11"
            fontWeight={m.t === '2.5x' ? '700' : '500'}
          >
            {m.t}
          </text>
        ))}
      </svg>
    ),
  },
  {
    id: 'preset',
    label: 'Step 3 of 3',
    title: 'Save a preset',
    description:
      'Keep your favorite lecture, podcast, or skim speeds one tap away—and choose a look preset anytime from the Theme menu.',
    icon: <BookmarkPlus className="h-4 w-4" />,
    artwork: (
      <svg
        viewBox="0 0 360 176"
        className="w-full h-auto rounded-lg"
        role="img"
        aria-label="Illustration of saved speed preset chips and appearance controls"
      >
        <rect
          x="0"
          y="0"
          width="360"
          height="176"
          rx="12"
          fill="var(--vx-bg, #07080D)"
          stroke="var(--vx-border-soft, #23304C)"
        />
        <circle cx="180" cy="145" r="95" fill="var(--vx-accent, #00F0FF)" opacity="0.08" />
        {/* Panel frame */}
        <rect
          x="32"
          y="24"
          width="296"
          height="128"
          rx="12"
          fill="var(--vx-surface, #0D111C)"
          stroke="var(--vx-border-soft, #23304C)"
        />
        {/* Header bar */}
        <rect
          x="50"
          y="42"
          width="112"
          height="8"
          rx="4"
          fill="var(--vx-text, #E6F1FF)"
          opacity="0.85"
        />
        <rect
          x="262"
          y="37"
          width="48"
          height="18"
          rx="6"
          fill="var(--vx-accent, #00F0FF)"
          fillOpacity="0.2"
          stroke="var(--vx-accent, #00F0FF)"
          strokeOpacity="0.65"
        />
        <text
          x="286"
          y="50"
          textAnchor="middle"
          fill="var(--vx-accent, #00F0FF)"
          fontFamily="var(--font-mono, monospace)"
          fontSize="10"
          fontWeight="700"
        >
          + Add
        </text>
        {/* Preset chips */}
        {[
          { x: 50, w: 60, t: '1.25x', active: false },
          { x: 118, w: 60, t: '1.75x', active: false },
          { x: 186, w: 60, t: '2.5x', active: true },
          { x: 254, w: 56, t: '4x', active: false },
        ].map((chip) => (
          <g key={chip.t}>
            <rect
              x={chip.x}
              y="72"
              width={chip.w}
              height="32"
              rx="8"
              fill={chip.active ? 'var(--vx-accent, #00F0FF)' : 'var(--vx-surface-raised, #151B2B)'}
              stroke={chip.active ? 'var(--vx-accent, #00F0FF)' : 'var(--vx-border-soft, #23304C)'}
            />
            <text
              x={chip.x + chip.w / 2}
              y="92"
              textAnchor="middle"
              fill={chip.active ? 'var(--vx-accent-contrast, #07080D)' : 'var(--vx-text, #E6F1FF)'}
              fontFamily="var(--font-mono, monospace)"
              fontSize="12"
              fontWeight="700"
            >
              {chip.t}
            </text>
          </g>
        ))}
        {/* Saved bar hint */}
        <rect
          x="50"
          y="122"
          width="196"
          height="6"
          rx="3"
          fill="var(--vx-text-soft, #8A9BB8)"
          opacity="0.45"
        />
        <circle cx="298" cy="125" r="5" fill="var(--vx-accent, #00F0FF)" opacity="0.85" />
      </svg>
    ),
  },
];

export const WelcomeTourModal: React.FC<WelcomeTourModalProps> = ({ open, onClose }) => {
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    if (open) setStepIndex(0);
  }, [open]);

  const finishTour = () => {
    markWelcomeTourSeen();
    onClose();
  };

  const step = TOUR_STEPS[stepIndex] || TOUR_STEPS[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TOUR_STEPS.length - 1;

  return (
    <AppDialog
      open={open}
      onClose={finishTour}
      size="md"
      title="Welcome to Velox"
      subtitle="Three quick steps to get the most out of precision playback."
      icon={<Sparkles className="h-4 w-4" />}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <button
            type="button"
            onClick={finishTour}
            className="min-h-[38px] rounded-lg px-3 text-xs font-semibold text-[#8A9BB8] hover:text-[#E6F1FF] hover:bg-[#151B2B] transition"
          >
            Skip
          </button>
          <div className="flex items-center gap-2">
            {!isFirst && (
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3.5 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/55 transition"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (isLast) {
                  finishTour();
                } else {
                  setStepIndex((i) => Math.min(TOUR_STEPS.length - 1, i + 1));
                }
              }}
              className="vx-btn-primary min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#00F0FF] px-4 text-xs font-bold text-[#07080D] hover:opacity-90 transition"
            >
              {isLast ? 'Get Started' : 'Next'}
              {!isLast && <ArrowRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Progress segments */}
        <div className="flex items-center gap-2" aria-label={step.label}>
          {TOUR_STEPS.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStepIndex(idx)}
              aria-label={`Go to ${s.title}`}
              aria-current={idx === stepIndex ? 'step' : undefined}
              className={`h-1.5 flex-1 rounded-full transition-colors ${
                idx <= stepIndex ? 'bg-[#00F0FF]' : 'bg-[#23304C] hover:bg-[#3A4F7A]'
              }`}
            />
          ))}
        </div>

        {/* Theme-colored SVG artwork */}
        <div className="overflow-hidden rounded-xl border border-[#23304C] bg-[#07080D] p-2">
          {step.artwork}
        </div>

        {/* Copy */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#00F0FF]">
            {step.icon}
            <span className="font-mono-tabular">{step.label}</span>
          </div>
          <h3 className="font-display text-lg font-bold text-[#E6F1FF]">{step.title}</h3>
          <p className="text-sm text-[#8A9BB8] leading-relaxed">{step.description}</p>
        </div>
      </div>
    </AppDialog>
  );
};
