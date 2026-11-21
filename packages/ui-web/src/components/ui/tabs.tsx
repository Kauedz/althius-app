import { cn } from "@althius/ui-web/lib/utils";
import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import type { VariantProps } from "class-variance-authority";
import { cva } from "class-variance-authority";
import * as React from "react";

function Tabs({ className, orientation = "horizontal", ...props }: TabsPrimitive.Root.Props) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      orientation={orientation}
      data-orientation={orientation}
      className={cn("group/tabs flex gap-2 data-horizontal:flex-col", className)}
      {...props}
    />
  );
}

const tabsListVariants = cva(
  "group/tabs-list relative inline-flex w-fit items-center justify-center rounded-lg p-[3px] text-muted-foreground group-data-horizontal/tabs:h-8 group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col data-[variant=line]:rounded-none",
  {
    variants: {
      variant: {
        default: "bg-muted",
        line: "gap-1 bg-transparent",
        segmented: "rounded-full bg-foreground/[0.06] p-1 group-data-horizontal/tabs:h-9",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

type TabIndicator = {
  left: number;
  top: number;
  width: number;
  height: number;
  vertical: boolean;
  animate: boolean;
};

function TabsList({
  className,
  variant = "default",
  children,
  ...props
}: TabsPrimitive.List.Props & VariantProps<typeof tabsListVariants>) {
  const listRef = React.useRef<HTMLDivElement | null>(null);
  const [indicator, setIndicator] = React.useState<TabIndicator | null>(null);

  const measure = React.useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const active = list.querySelector<HTMLElement>(
      "[data-slot='tabs-trigger'][data-active]:not([data-active='false']), [data-slot='tabs-trigger'][aria-selected='true']",
    );
    if (!active || active.offsetWidth === 0 || active.offsetHeight === 0) {
      setIndicator((current) => (current === null ? current : null));
      return;
    }
    const vertical = list.getAttribute("data-orientation") === "vertical";
    const next = {
      left: active.offsetLeft,
      top: active.offsetTop,
      width: active.offsetWidth,
      height: active.offsetHeight,
      vertical,
    };
    setIndicator((current) => {
      if (
        current &&
        current.left === next.left &&
        current.top === next.top &&
        current.width === next.width &&
        current.height === next.height &&
        current.vertical === next.vertical
      ) {
        return current;
      }
      return { ...next, animate: current !== null };
    });
  }, []);

  React.useLayoutEffect(() => {
    measure();
  });

  React.useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const mutationObserver = new MutationObserver(measure);
    mutationObserver.observe(list, {
      attributes: true,
      attributeFilter: ["data-active", "aria-selected", "data-orientation"],
      childList: true,
      subtree: true,
    });
    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    resizeObserver?.observe(list);

    return () => {
      mutationObserver.disconnect();
      resizeObserver?.disconnect();
    };
  }, [measure]);

  const indicatorStyle: React.CSSProperties | undefined = indicator
    ? variant === "line"
      ? indicator.vertical
        ? { transform: `translateY(${indicator.top}px)`, height: indicator.height }
        : { transform: `translateX(${indicator.left}px)`, width: indicator.width }
      : {
          transform: `translate(${indicator.left}px, ${indicator.top}px)`,
          width: indicator.width,
          height: indicator.height,
        }
    : undefined;

  return (
    <TabsPrimitive.List
      ref={listRef}
      data-slot="tabs-list"
      data-variant={variant}
      data-glide-ready={indicator ? "true" : undefined}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    >
      {indicator ? (
        <span
          aria-hidden="true"
          data-slot="tabs-indicator"
          className={cn(
            "pointer-events-none absolute top-0 left-0 motion-reduce:transition-none",
            indicator.animate
              ? "transition-[transform,width,height] duration-200 ease-out-soft"
              : "transition-none",
            variant === "line"
              ? indicator.vertical
                ? "-right-1 left-auto w-0.5 bg-foreground"
                : "top-auto bottom-[-5px] h-0.5 bg-foreground"
              : variant === "segmented"
                ? "rounded-full bg-panel shadow-sm"
                : "rounded-md bg-background shadow-sm dark:border dark:border-input dark:bg-input/30",
          )}
          style={indicatorStyle}
        />
      ) : null}
      {children}
    </TabsPrimitive.List>
  );
}

function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        "relative z-1 inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap text-foreground/60 transition-colors duration-150 ease-out-soft motion-reduce:transition-none group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start hover:text-foreground focus-brand disabled:pointer-events-none disabled:opacity-50 has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 aria-disabled:pointer-events-none aria-disabled:opacity-50 dark:text-muted-foreground dark:hover:text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-sm group-data-[variant=line]/tabs-list:data-active:shadow-none group-data-[variant=segmented]/tabs-list:rounded-full group-data-[variant=segmented]/tabs-list:px-3 group-data-[variant=segmented]/tabs-list:text-[13px] group-data-[variant=segmented]/tabs-list:font-normal group-data-[variant=segmented]/tabs-list:data-active:bg-panel group-data-[variant=segmented]/tabs-list:data-active:shadow-sm [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        "group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-active:bg-transparent dark:group-data-[variant=line]/tabs-list:data-active:border-transparent dark:group-data-[variant=line]/tabs-list:data-active:bg-transparent",
        "data-active:bg-background data-active:text-foreground dark:data-active:border-input dark:data-active:bg-input/30 dark:data-active:text-foreground",
        "group-data-[glide-ready=true]/tabs-list:data-active:bg-transparent group-data-[glide-ready=true]/tabs-list:data-active:shadow-none dark:group-data-[glide-ready=true]/tabs-list:data-active:border-transparent dark:group-data-[glide-ready=true]/tabs-list:data-active:bg-transparent",
        "after:absolute after:bg-foreground after:opacity-0 after:transition-opacity group-data-horizontal/tabs:after:inset-x-0 group-data-horizontal/tabs:after:bottom-[-5px] group-data-horizontal/tabs:after:h-0.5 group-data-vertical/tabs:after:inset-y-0 group-data-vertical/tabs:after:-right-1 group-data-vertical/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-active:after:opacity-100 group-data-[glide-ready=true]/tabs-list:after:hidden",
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={cn("flex-1 text-sm outline-none", className)}
      {...props}
    />
  );
}

export { Tabs, TabsContent, TabsList, TabsTrigger, tabsListVariants };
