import type { SequenceChannel } from "@althius/contracts";
import { cn } from "@althius/ui-web";
import type { ReactNode } from "react";
import { useId } from "react";
import {
  Colored,
  Ink,
  type Point,
  ring,
  type Tier,
  tierForSize,
} from "../../components/scribble/primitives";

/**
 * Third-party brand colors, kept here and nowhere else: they are other companies' marks, not the product's
 * palette, so they do not belong among the semantic tokens.
 */
const WHATSAPP_GREEN = "#25D366";
const LINKEDIN_BLUE = "#0A66C2";
const GMAIL = { blue: "#4285F4", green: "#34A853", yellow: "#FBBC04", red: "#EA4335" };

const GMAIL_SHAPES: { color: string; angle: number; shape: Point[] }[] = [
  {
    color: GMAIL.blue,
    angle: 70,
    shape: [
      [8, 32],
      [8, 74],
      [12, 80],
      [26, 80],
      [26, 44],
    ],
  },
  {
    color: GMAIL.green,
    angle: 110,
    shape: [
      [92, 32],
      [92, 74],
      [88, 80],
      [74, 80],
      [74, 44],
    ],
  },
  {
    color: GMAIL.red,
    angle: 30,
    shape: [
      [8, 32],
      [9, 24],
      [16, 20],
      [23, 22],
      [50, 43],
      [74, 26],
      [74, 44],
      [50, 61],
      [26, 44],
    ],
  },
  {
    color: GMAIL.yellow,
    angle: -30,
    shape: [
      [74, 26],
      [81, 21],
      [88, 21],
      [92, 26],
      [92, 32],
      [74, 44],
    ],
  },
];

function GmailMark({ id, tier }: { id: string; tier: Tier }) {
  return GMAIL_SHAPES.map(({ color, angle, shape }, index) => (
    <Colored
      key={color}
      id={`${id}-${index}`}
      shape={shape}
      color={color}
      tier={tier}
      seed={11 + index}
      angle={angle}
    />
  ));
}

const LINKEDIN_SQUARE: Point[] = [
  [24, 10],
  [76, 10],
  [86, 13],
  [90, 24],
  [90, 76],
  [86, 87],
  [76, 90],
  [24, 90],
  [14, 87],
  [10, 76],
  [10, 24],
  [14, 13],
];

function LinkedinMark({ id, tier }: { id: string; tier: Tier }) {
  const stem = tier === "sm" ? 12 : 10;
  return (
    <>
      <Colored
        id={id}
        shape={LINKEDIN_SQUARE}
        color={LINKEDIN_BLUE}
        tier={tier}
        seed={23}
        angle={-35}
      />
      <Ink
        points={[
          [31, 31],
          [31.5, 31.5],
        ]}
        tier={tier}
        width={stem * 1.25}
        seed={31}
      />
      <Ink
        points={[
          [31, 46],
          [31, 75],
        ]}
        tier={tier}
        width={stem}
        seed={32}
      />
      <Ink
        points={[
          [49, 46],
          [49, 75],
        ]}
        tier={tier}
        width={stem}
        seed={33}
      />
      <Ink
        points={[
          [49, 58],
          [54, 49],
          [62, 45.5],
          [70, 48],
          [73, 56],
          [73, 75],
        ]}
        tier={tier}
        width={stem}
        seed={34}
      />
    </>
  );
}

/** The bubble: a circle with its tail drawn out at the lower left. */
const WHATSAPP_BUBBLE: Point[] = [...ring(52, 47, 38, 150, 480, 22), [10, 91] as Point];

function WhatsappMark({ id, tier }: { id: string; tier: Tier }) {
  const width = tier === "sm" ? 11 : 9;
  return (
    <>
      <Colored
        id={id}
        shape={WHATSAPP_BUBBLE}
        color={WHATSAPP_GREEN}
        tier={tier}
        seed={41}
        angle={45}
      />
      <Ink
        points={[
          [36, 29],
          [33, 38],
          [36, 49],
          [43, 58],
          [53, 65],
          [63, 67],
          [71, 63],
        ]}
        tier={tier}
        width={width}
        seed={42}
      />
      <Ink
        points={[
          [33, 28],
          [41, 26],
          [45, 35],
          [40, 39],
        ]}
        tier={tier}
        width={width * 0.95}
        seed={43}
      />
      <Ink
        points={[
          [59, 60],
          [64, 55],
          [73, 60],
          [71, 68],
        ]}
        tier={tier}
        width={width * 0.95}
        seed={44}
      />
    </>
  );
}

const DRAW = { email: GmailMark, linkedin: LinkedinMark, whatsapp: WhatsappMark } satisfies Record<
  SequenceChannel,
  (props: { id: string; tier: Tier }) => ReactNode
>;

/**
 * The channel's own logo in its brand colors, drawn as a quick colored-in scribble like the bot
 * avatars, so a row reads by its logo before its name. Decorative: the name sits beside it.
 */
export function ChannelMark({
  channel,
  size = 20,
  className,
}: {
  channel: SequenceChannel;
  size?: number;
  className?: string;
}) {
  const id = `channel-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const Draw = DRAW[channel];
  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden="true"
      data-channel={channel}
      className={cn("shrink-0 overflow-visible select-none", className)}
      // Inline size so a parent's icon sizing cannot shrink it.
      style={{ width: size, height: size }}
    >
      <Draw id={id} tier={tierForSize(size)} />
    </svg>
  );
}
