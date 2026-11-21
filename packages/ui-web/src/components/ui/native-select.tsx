import { cn } from "@althius/ui-web/lib/utils";
import type * as React from "react";
import { Children, Fragment, isValidElement, useState } from "react";
import { OptionSelect, type SelectOption } from "./option-select.js";

type NativeSelectProps = Omit<
  React.ComponentProps<"select">,
  "size" | "value" | "defaultValue" | "onChange"
> & {
  size?: "sm" | "default";
  value?: string | number | readonly string[] | undefined;
  defaultValue?: string | number | readonly string[] | undefined;
  /** Called with an event whose `target.value` is the option chosen, as a native select's is. */
  onChange?: (event: React.ChangeEvent<HTMLSelectElement>) => void;
};

/** The text of an option's label, whatever it is made of. */
function textOf(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: React.ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

/** The options its children declare, in order; groups are flattened and a missing child is skipped. */
function optionsOf(children: React.ReactNode): SelectOption<string>[] {
  const found: SelectOption<string>[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement<React.ComponentProps<"option">>(child)) return;
    if (child.type === Fragment || child.type === NativeSelectOptGroup) {
      found.push(...optionsOf(child.props.children));
      return;
    }
    if (child.type !== NativeSelectOption) return;
    const label = textOf(child.props.children);
    found.push({
      value: child.props.value === undefined ? label : String(child.props.value),
      label,
      ...(child.props.disabled ? { disabled: true } : {}),
    });
  });
  return found;
}

/**
 * The app's dropdown for a choice among a few options. It is written like a browser select, with
 * `NativeSelectOption` children and an `onChange` that reads `event.target.value`, but it opens the app's own menu so
 * every dropdown looks and behaves the same: one highlight gliding between the options, and the label rising in when
 * the choice changes.
 */
function NativeSelect({
  className,
  size = "default",
  children,
  value,
  defaultValue,
  onChange,
  disabled,
  id,
  style,
  "aria-label": ariaLabel,
  "aria-labelledby": labelledBy,
  "aria-describedby": describedBy,
  "data-testid": testId,
}: NativeSelectProps & { "data-testid"?: string; style?: React.CSSProperties }) {
  const options = optionsOf(children);
  const [own, setOwn] = useState(() =>
    String(defaultValue ?? value ?? options.find((option) => !option.disabled)?.value ?? ""),
  );
  const current = value === undefined ? own : String(value);
  const isFull = className?.includes("w-full");
  return (
    <div
      className={cn("w-fit max-w-full", className)}
      data-slot="native-select-wrapper"
      data-size={size}
      // Wide enough for the longest option, so the dropdown does not change size as the choice does.
      style={{
        ...(isFull
          ? { width: "100%", maxWidth: "100%", minWidth: 0 }
          : {
              minWidth: `${Math.min(Math.max(...options.map((option) => option.label.length), 4), 36) + 6}ch`,
              maxWidth: "100%",
            }),
        ...style,
      }}
    >
      <OptionSelect
        className={cn(isFull && "w-full min-w-0 max-w-full")}
        {...(id ? { id } : {})}
        value={options.some((option) => option.value === current) ? current : null}
        options={options}
        size={size}
        {...(disabled ? { disabled: true } : {})}
        {...(ariaLabel ? { "aria-label": ariaLabel } : {})}
        {...(labelledBy ? { "aria-labelledby": labelledBy } : {})}
        {...(describedBy ? { "aria-describedby": describedBy } : {})}
        {...(testId ? { "data-testid": testId } : {})}
        onValueChange={(next) => {
          setOwn(next);
          onChange?.({
            target: { value: next },
            currentTarget: { value: next },
          } as unknown as React.ChangeEvent<HTMLSelectElement>);
        }}
      />
    </div>
  );
}

/** One option of a {@link NativeSelect}; it only declares the value and the label. */
function NativeSelectOption(_props: React.ComponentProps<"option">) {
  return null;
}

/** A group of options; the app's menu lists them in one run. */
function NativeSelectOptGroup(_props: React.ComponentProps<"optgroup">) {
  return null;
}

export { NativeSelect, NativeSelectOptGroup, NativeSelectOption };
