import type { Meta, StoryObj } from '@storybook/react';

import { ActionIcon } from './action-icon';
import { ACTION_ICON_STATES } from './action-icon-svg';
import type { ActionIconState } from './action-icon-svg';

/**
 * The browser toolbar / "action" button — the one that opens the popover.
 *
 * Unlike the rest of the primitives, this icon is theme-INVARIANT: one raster
 * ships to `browser.action.setIcon`, so it must read on both light and dark
 * browser toolbars. The stories therefore pin their own light / dark toolbar
 * backdrops instead of riding `prefers-color-scheme`.
 *
 * `Gallery` is the one to eyeball: the default and every state, on both
 * toolbars, at the three sizes the toolbar draws.
 */
const meta = {
  title: 'Primitives/ActionIcon',
  component: ActionIcon,
  parameters: { layout: 'centered' },
  argTypes: {
    state: {
      control: 'select',
      options: ['default', ...ACTION_ICON_STATES.map((s) => s.key)],
    },
    size: { control: { type: 'number', min: 12, max: 128, step: 1 } },
  },
} satisfies Meta<typeof ActionIcon>;

export default meta;

type Story = StoryObj<typeof meta>;

// The browser's own toolbar fills, not theme tokens: the icon has to survive both,
// whatever the app's theme.
const LIGHT_TOOLBAR = '#f1f3f4';
const DARK_TOOLBAR = '#202124';

const SIZE_1X = 16;
const SIZE_2X = 32;
const SIZE_3X = 48;
const SIZES = [SIZE_1X, SIZE_2X, SIZE_3X] as const;

type Picture = ActionIconState | 'default';

/** The default picture first, then every state, so the list cannot drift from the catalogue. */
const PICTURES: readonly { key: Picture; label: string; summary: string }[] = [
  {
    key: 'default',
    label: 'Default',
    summary:
      'The picture before a state is resolved: a loading tab, or after the worker restarted.',
  },
  ...ACTION_ICON_STATES,
];

/** One icon on a fixed toolbar swatch, with a size caption. */
function Swatch({
  state,
  size,
  toolbar,
}: Readonly<{ state: Picture; size: number; toolbar: string }>) {
  const onDark = toolbar === DARK_TOOLBAR;
  return (
    <div className="flex flex-col items-center gap-2">
      <div
        className="flex items-center justify-center rounded-xl"
        style={{ background: toolbar, padding: 14 }}
      >
        <ActionIcon state={state} size={size} title={`Movar — ${state}`} />
      </div>
      <span className="text-ui-xs" style={{ color: onDark ? '#9aa0a6' : '#5f6368' }}>
        {size}
      </span>
    </div>
  );
}

function makeStateStory(state: Picture): Story {
  return { args: { state, size: 96, title: `Movar — ${state}` } };
}

export const Default = makeStateStory('default');
export const Active = makeStateStory('active');
export const Blocking = makeStateStory('blocking');
export const Paused = makeStateStory('paused');
export const Off = makeStateStory('off');
export const Exempt = makeStateStory('exempt');
export const Attention = makeStateStory('attention');

/**
 * The contact sheet — the default and every state, at 16, 32 and 48 px, on a
 * light and a dark toolbar.
 */
export const Gallery: Story = {
  // `state` is unused (the render iterates every picture) but required by the
  // typed meta, so give it a placeholder.
  args: { state: 'active' },
  parameters: { layout: 'padded' },
  render: () => (
    <div className="flex flex-col gap-5">
      {PICTURES.map(({ key, label, summary }) => (
        <div
          key={key}
          className="border-border flex flex-col gap-3 border-b pb-5 last:border-b-0 md:flex-row md:items-center"
        >
          <div className="md:w-64 md:flex-shrink-0">
            <div className="text-ink-strong text-ui-base font-semibold">{label}</div>
            <code className="text-ink-faint text-ui-xs">{key}</code>
            <p className="text-ink-soft text-ui-sm mt-1">{summary}</p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            {SIZES.flatMap((size) =>
              [LIGHT_TOOLBAR, DARK_TOOLBAR].map((toolbar) => (
                <Swatch key={`${size}-${toolbar}`} state={key} size={size} toolbar={toolbar} />
              )),
            )}
          </div>
        </div>
      ))}
    </div>
  ),
};
