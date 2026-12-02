import type { LinkedinKind, SequenceChannel } from "@althius/contracts";
import { t as translate } from "@lingui/core/macro";

export type SequenceTemplateStep = {
  channel: SequenceChannel;
  linkedinKind: LinkedinKind;
  title: string;
  subject: string;
  body: string;
  delayDays: number;
};

export type SequenceTemplate = {
  id: string;
  label: string;
  defaultName: string;
  steps: SequenceTemplateStep[];
};

/** Ready-to-use multi-step B2B outreach templates users can load into NewSequenceDialog in one click. */
export function sequenceTemplates(): SequenceTemplate[] {
  return [
    {
      id: "prospecting-3-steps",
      label: translate`3-step prospecting`,
      defaultName: translate`3-step prospecting`,
      steps: [
        {
          channel: "email",
          linkedinKind: "message",
          title: translate`First touch`,
          subject: translate`Quick question about {{company}}`,
          body: translate`Hi {{first_name}},\n\nI was looking at {{company}} and noticed an opportunity where we usually help similar teams gain speed without adding overhead.\n\nWorth a 10-minute chat this week?`,
          delayDays: 0,
        },
        {
          channel: "email",
          linkedinKind: "message",
          title: translate`Value follow-up`,
          subject: translate`Re: Quick question about {{company}}`,
          body: translate`Hi {{first_name}},\n\nFollowing up briefly — happy to share a 2-minute example of how peers in your segment structured this.\n\nShould I send it over?`,
          delayDays: 2,
        },
        {
          channel: "email",
          linkedinKind: "message",
          title: translate`Closing note`,
          subject: translate`Should I close the loop?`,
          body: translate`Hi {{first_name}},\n\nI won't keep nudging if timing isn't right at {{company}}. Let me know if it makes more sense to revisit next quarter.`,
          delayDays: 4,
        },
      ],
    },
    {
      id: "post-hot-signal",
      label: translate`Post-signal outreach`,
      defaultName: translate`Post-signal outreach`,
      steps: [
        {
          channel: "email",
          linkedinKind: "message",
          title: translate`Signal opener`,
          subject: translate`Saw the recent update at {{company}}`,
          body: translate`Hi {{first_name}},\n\nSaw the recent movement at {{company}} and thought it was worth reaching out now while priorities are fresh.\n\nCan we connect briefly this week?`,
          delayDays: 0,
        },
        {
          channel: "email",
          linkedinKind: "message",
          title: translate`Quick follow-up`,
          subject: translate`Re: Saw the recent update at {{company}}`,
          body: translate`Hi {{first_name}},\n\nJust bumping this to the top of your inbox in case it got buried. Happy to share a concrete recommendation tailored to {{company}}.`,
          delayDays: 2,
        },
      ],
    },
    {
      id: "re-engagement",
      label: translate`Re-engagement`,
      defaultName: translate`Re-engagement`,
      steps: [
        {
          channel: "email",
          linkedinKind: "message",
          title: translate`Check-in`,
          subject: translate`Quick check-in — {{company}}`,
          body: translate`Hi {{first_name}},\n\nWe spoke a while back and I wanted to check if this priority is back on the radar at {{company}}.\n\nIf it helps, I can share what changed on our side in 5 minutes.`,
          delayDays: 0,
        },
        {
          channel: "email",
          linkedinKind: "message",
          title: translate`Final check-in`,
          subject: translate`Re: Quick check-in — {{company}}`,
          body: translate`Hi {{first_name}},\n\nLeaving the door open whenever timing fits {{company}} — feel free to reply here anytime.`,
          delayDays: 3,
        },
      ],
    },
  ];
}
