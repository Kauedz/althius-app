import type { ReactNode } from "react";

export const SETTINGS_CONTENT_WIDTH = "max-w-2xl";

/** A titled list of settings rows sharing one card (OpenMausBot SettingsPrimitives SIMPLE_CARD + Row). */
export function SettingsGroup({
  title,
  children,
  "data-testid": testId,
}: {
  title?: ReactNode;
  children: ReactNode;
  "data-testid"?: string;
}) {
  return (
    <section data-testid={testId}>
      {title ? (
        <h3 className="mb-2 px-4 text-[13px] leading-[18px] font-medium text-foreground">
          {title}
        </h3>
      ) : null}
      <div className="ui-card-rows ui-card">{children}</div>
    </section>
  );
}

/** One setting: label then control, side by side when they fit, optional detail below. */
export function SettingsRow({
  label,
  control,
  children,
}: {
  label: ReactNode;
  control?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="px-4 py-3">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-2 -my-1.5">
        <div className="min-w-0 text-[14px] leading-5 text-foreground">{label}</div>
        {control ? (
          <div className="flex max-w-full min-w-0 items-center gap-2">{control}</div>
        ) : null}
      </div>
      {children}
    </div>
  );
}
